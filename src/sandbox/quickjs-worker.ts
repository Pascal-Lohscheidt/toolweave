import { createRequire } from 'node:module';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { MessageChannel, type MessagePort, Worker } from 'node:worker_threads';
import {
  SandboxError,
  SandboxMemoryError,
  SandboxRuntimeError,
  SandboxStackError,
  SandboxTimeoutError,
} from '../errors';
import type { Sandbox, SandboxBinding, SandboxLimits, SandboxRunOptions } from '../types';

const DEFAULT_LIMITS: SandboxLimits = { timeoutMs: 10_000, cpuTimeoutMs: 500, memoryMb: 64 };
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;

export interface WorkerQuickJSSandboxOptions {
  /**
   * Maximum number of concurrent worker threads in this pool. Runs beyond
   * `poolSize` wait in a FIFO queue until a worker frees up.
   * @default Math.min(2, os.availableParallelism())
   */
  poolSize?: number;
  /**
   * Terminate idle workers after this many milliseconds (`0` disables idle
   * reaping). Idle workers and timers are `.unref()`'d so they never keep the
   * Node.js process alive on their own.
   * @default 60_000
   */
  idleTimeoutMs?: number;
  /**
   * Module specifier for the QuickJS sync WASM variant loaded inside each
   * worker (e.g. `@jitl/quickjs-singlefile-mjs-debug-sync` in leak tests).
   * @default '@jitl/quickjs-singlefile-mjs-release-sync'
   */
  variantSpecifier?: string;
  defaultLimits?: Partial<SandboxLimits>;
}

interface PooledWorker {
  worker: Worker;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  alive: boolean;
  onUnexpectedExit: ((err: Error) => void) | undefined;
}

interface QueuedWaiter {
  resolve: (slot: PooledWorker) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

type WorkerToHostMessage =
  | { type: 'log'; line: string }
  | { type: 'call'; id: number; name: string; args: unknown[] }
  | { type: 'done'; ok: true; value: unknown }
  | {
      type: 'done';
      ok: false;
      kind: 'timeout' | 'memory' | 'stack' | 'runtime';
      message: string;
      guestName?: string;
      guestStack?: string;
      line?: number;
    };

/**
 * Inline worker script using dynamic `import()` inside an async IIFE so it
 * executes identically regardless of whether the host package runs in ESM or
 * CommonJS mode, and without requiring a separate worker file in bundlers.
 */
const WORKER_SCRIPT = `(async () => {
  const { parentPort, workerData } = await import('node:worker_threads');
  const core = await import(workerData.coreUrl);
  const variant = (await import(workerData.variantUrl)).default;
  const modulePromise = core.newQuickJSWASMModuleFromVariant(variant);

  function marshalToHandle(context, value) {
    if (value === undefined) return context.undefined;
    const json = JSON.stringify(value);
    if (json === undefined) return context.undefined;
    const source = '(' + json.replace(/\\u2028/g, '\\\\u2028').replace(/\\u2029/g, '\\\\u2029') + ')';
    return context.unwrapResult(context.evalCode(source));
  }

  function errorToHandle(context, err) {
    const name = err && typeof err.name === 'string' ? err.name : 'Error';
    const message = err && typeof err.message === 'string' ? err.message : String(err);
    const handle = context.newError(message);
    context.newString(name).consume((n) => context.setProp(handle, 'name', n));
    return handle;
  }

  function formatLogLine(args) {
    return args.map((a) => (typeof a === 'string' ? a : (JSON.stringify(a) ?? String(a)))).join(' ');
  }

  function parseGuestLine(stack) {
    const match = typeof stack === 'string' ? stack.match(/program\\.js:(\\d+)/) : null;
    return match ? Number(match[1]) : undefined;
  }

  function classifyError(context, errorHandle, interrupted, memoryExceeded) {
    const dumped = context.dump(errorHandle);
    errorHandle.dispose();
    const err =
      typeof dumped === 'object' && dumped !== null
        ? dumped
        : { name: 'Error', message: String(dumped) };
    const message = err.message ?? 'Unknown guest error';
    if (memoryExceeded) {
      return { ok: false, kind: 'memory', message: 'Program exceeded its memory limit.' };
    }
    if (interrupted || /interrupted/i.test(message)) {
      return { ok: false, kind: 'timeout', message: 'Program exceeded its time budget and was interrupted.' };
    }
    if (/stack overflow/i.test(message)) {
      return { ok: false, kind: 'stack', message: 'Program exceeded the guest stack size.' };
    }
    if (/out of memory/i.test(message) || err.name === 'InternalError') {
      return { ok: false, kind: 'memory', message: 'Program exceeded its memory limit.' };
    }
    return {
      ok: false,
      kind: 'runtime',
      message,
      guestName: err.name ?? 'Error',
      guestStack: err.stack,
      line: parseGuestLine(err.stack),
    };
  }

  async function executeRun(msg) {
    const { port, js, bindingNames, limits } = msg;
    const mod = await modulePromise;
    const runtime = mod.newRuntime();
    runtime.setMemoryLimit(limits.memoryMb * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);

    const deadline = Date.now() + limits.timeoutMs;
    const cpuBudgetMs = Math.min(limits.timeoutMs, limits.cpuTimeoutMs ?? 500);
    let sliceDeadline = Date.now() + cpuBudgetMs;
    const resetSlice = () => {
      sliceDeadline = Date.now() + cpuBudgetMs;
    };
    let interrupted = false;
    let memoryExceeded = false;
    runtime.setInterruptHandler(() => {
      const now = Date.now();
      if (now > deadline || now > sliceDeadline) {
        interrupted = true;
        return true;
      }
      return false;
    });

    const context = runtime.newContext();
    let alive = true;
    let nextCallId = 0;
    const pending = new Map();
    let settled;
    let settledConsumed = false;

    function rejectSafely(deferred, error) {
      const text = error && typeof error.message === 'string' ? error.message : String(error);
      if (/out of memory/i.test(text)) memoryExceeded = true;
      try {
        errorToHandle(context, error).consume((h) => deferred.reject(h));
      } catch {
        memoryExceeded = true;
        try {
          deferred.reject(context.undefined);
        } catch {}
      }
    }

    port.on('message', (reply) => {
      if (!reply || reply.type !== 'settle') return;
      const deferred = pending.get(reply.id);
      if (!deferred || !alive) return;
      if (reply.ok) {
        try {
          marshalToHandle(context, reply.value).consume((h) => deferred.resolve(h));
        } catch (marshalErr) {
          rejectSafely(deferred, marshalErr);
        }
      } else {
        rejectSafely(deferred, reply.error);
      }
    });

    try {
      const consoleHandle = context.newObject();
      for (const method of ['log', 'warn', 'error']) {
        context
          .newFunction(method, (...argHandles) => {
            const args = argHandles.map((h) => context.dump(h));
            port.postMessage({ type: 'log', line: formatLogLine(args) });
            return context.undefined;
          })
          .consume((fn) => context.setProp(consoleHandle, method, fn));
      }
      consoleHandle.consume((c) => context.setProp(context.global, 'console', c));

      for (const name of bindingNames) {
        context
          .newFunction(name, (...argHandles) => {
            const args = argHandles.map((h) => context.dump(h));
            const id = ++nextCallId;
            const deferred = context.newPromise();
            pending.set(id, deferred);
            deferred.settled.then(() => {
              pending.delete(id);
              if (alive) {
                resetSlice();
                try {
                  context.runtime.executePendingJobs();
                } catch {}
              }
            });
            port.postMessage({ type: 'call', id, name, args });
            return deferred.handle;
          })
          .consume((f) => context.setProp(context.global, name, f));
      }

      resetSlice();
      const evalResult = context.evalCode(js, 'program.js');
      if ('error' in evalResult && evalResult.error !== undefined) {
        port.postMessage({ type: 'done', ...classifyError(context, evalResult.error, interrupted, memoryExceeded) });
        return;
      }
      const promiseHandle = context.unwrapResult(evalResult);
      settled = context.resolvePromise(promiseHandle);
      promiseHandle.dispose();
      runtime.executePendingJobs();

      const TIMED_OUT = Symbol('timeout');
      const outcome = await Promise.race([
        settled,
        new Promise((resolve) => {
          const t = setTimeout(() => resolve(TIMED_OUT), Math.max(0, deadline - Date.now()) + 50);
          if (typeof t === 'object' && 'unref' in t) t.unref();
        }),
      ]);

      if (outcome === TIMED_OUT) {
        interrupted = true;
        port.postMessage({
          type: 'done',
          ok: false,
          kind: 'timeout',
          message: 'Program exceeded the ' + limits.timeoutMs + 'ms time budget while awaiting a tool call.',
        });
        return;
      }
      settledConsumed = true;
      if ('error' in outcome && outcome.error !== undefined) {
        port.postMessage({ type: 'done', ...classifyError(context, outcome.error, interrupted, memoryExceeded) });
        return;
      }
      const valueHandle = context.unwrapResult(outcome);
      const value = context.dump(valueHandle);
      valueHandle.dispose();
      if (memoryExceeded) {
        port.postMessage({ type: 'done', ok: false, kind: 'memory', message: 'Program exceeded its memory limit.' });
        return;
      }
      port.postMessage({ type: 'done', ok: true, value });
    } finally {
      for (let round = 0; round < 10 && pending.size > 0; round++) {
        for (const [id, deferred] of [...pending.entries()]) {
          pending.delete(id);
          try {
            errorToHandle(context, { name: 'SandboxTimeoutError', message: 'Execution cancelled.' }).consume((h) =>
              deferred.reject(h),
            );
          } catch {
            try {
              deferred.dispose();
            } catch {}
          }
        }
        try {
          runtime.executePendingJobs();
        } catch {
          break;
        }
      }
      if (settled !== undefined && !settledConsumed) {
        const drained = await Promise.race([
          settled,
          new Promise((resolve) => setTimeout(() => resolve(undefined), 20)),
        ]);
        if (drained !== undefined) {
          const handle = 'error' in drained ? drained.error : drained.value;
          try {
            handle?.dispose();
          } catch {}
        }
      }
      alive = false;
      context.dispose();
      runtime.dispose();
      port.close();
    }
  }

  parentPort.on('message', (msg) => {
    if (msg && msg.type === 'run') {
      executeRun(msg).catch((err) => {
        try {
          msg.port.postMessage({
            type: 'done',
            ok: false,
            kind: 'runtime',
            message: err instanceof Error ? err.message : String(err),
            guestName: err instanceof Error ? err.name : 'Error',
          });
          msg.port.close();
        } catch {}
      });
    }
  });
})();`;

function resolveWorkerModuleUrls(variantSpecifier: string): {
  coreUrl: string;
  variantUrl: string;
} {
  const req = createRequire(import.meta.url);
  return {
    coreUrl: pathToFileURL(req.resolve('quickjs-emscripten-core')).href,
    variantUrl: pathToFileURL(req.resolve(variantSpecifier)).href,
  };
}

/**
 * Worker-thread QuickJS sandbox pool.
 *
 * Guest JavaScript runs inside a pooled `node:worker_threads` worker so CPU
 * loops and large synchronous computations never block the host Node.js event
 * loop. Host tool bindings execute on the main thread and settle promises over
 * a per-run `MessageChannel`. On `timeoutMs` or `AbortSignal` abort, the busy
 * worker is terminated immediately (`worker.terminate()`) and replaced on
 * demand.
 */
export class WorkerQuickJSSandbox implements Sandbox {
  private readonly poolSize: number;
  private readonly idleTimeoutMs: number;
  private readonly variantSpecifier: string;
  private readonly defaults: SandboxLimits;
  private workerUrls: { coreUrl: string; variantUrl: string } | undefined;
  private readonly idle: PooledWorker[] = [];
  private readonly busy = new Set<PooledWorker>();
  private readonly waiters: QueuedWaiter[] = [];
  private disposed = false;

  constructor(options: WorkerQuickJSSandboxOptions = {}) {
    const defaultPoolSize = Math.max(1, Math.min(2, os.availableParallelism()));
    this.poolSize = Math.max(1, options.poolSize ?? defaultPoolSize);
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.variantSpecifier = options.variantSpecifier ?? '@jitl/quickjs-singlefile-mjs-release-sync';
    this.defaults = { ...DEFAULT_LIMITS, ...options.defaultLimits };
  }

  async run(
    js: string,
    bindings: Record<string, SandboxBinding>,
    options?: SandboxRunOptions,
  ): Promise<unknown> {
    if (this.disposed) {
      throw new SandboxError('This worker sandbox has been disposed.');
    }
    if (options?.signal?.aborted) {
      throw new SandboxTimeoutError('Program exceeded its time budget and was interrupted.');
    }

    const limits = { ...this.defaults, ...options?.limits };
    const slot = await this.acquireWorker(options?.signal);

    return this.runOnWorker(slot, js, bindings, limits, options);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift()!;
      waiter.cleanup();
      waiter.reject(new SandboxError('This worker sandbox has been disposed.'));
    }

    const toTerminate: Promise<number>[] = [];
    while (this.idle.length > 0) {
      const slot = this.idle.pop()!;
      this.clearIdleTimer(slot);
      slot.alive = false;
      toTerminate.push(slot.worker.terminate());
    }
    for (const slot of [...this.busy]) {
      this.busy.delete(slot);
      slot.alive = false;
      slot.onUnexpectedExit?.(new SandboxError('This worker sandbox has been disposed.'));
      toTerminate.push(slot.worker.terminate());
    }
    await Promise.allSettled(toTerminate);
  }

  private runOnWorker(
    slot: PooledWorker,
    js: string,
    bindings: Record<string, SandboxBinding>,
    limits: SandboxLimits,
    options: SandboxRunOptions | undefined,
  ): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const { port1: hostPort, port2: workerPort } = new MessageChannel();
      let finished = false;

      const finish = (evictWorker: boolean, outcome: () => void) => {
        if (finished) return;
        finished = true;
        clearTimeout(hardTimer);
        options?.signal?.removeEventListener('abort', onAbort);
        slot.onUnexpectedExit = undefined;
        hostPort.close();
        if (evictWorker) {
          this.evictWorker(slot);
        } else {
          this.releaseWorker(slot);
        }
        outcome();
      };

      const onAbort = () => {
        finish(true, () => {
          reject(new SandboxTimeoutError('Program exceeded its time budget and was interrupted.'));
        });
      };

      // Backstop if the worker's internal QuickJS interrupt is wedged in a C builtin.
      const hardTimeoutMs = limits.timeoutMs + 100;
      /* v8 ignore start -- backstop only reached if in-worker QuickJS interrupt fails to fire */
      const hardTimer = setTimeout(() => {
        finish(true, () => {
          reject(
            new SandboxTimeoutError(
              `Program exceeded the ${limits.timeoutMs}ms time budget and its worker was terminated.`,
            ),
          );
        });
      }, hardTimeoutMs);
      /* v8 ignore stop */
      if (typeof hardTimer === 'object' && 'unref' in hardTimer) hardTimer.unref();

      if (options?.signal !== undefined) {
        /* v8 ignore start -- race when signal aborts during worker acquisition microtask */
        if (options.signal.aborted) {
          onAbort();
          return;
        }
        /* v8 ignore stop */
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      slot.onUnexpectedExit = (err) => {
        finish(true, () => reject(err));
      };

      hostPort.on('message', (msg: WorkerToHostMessage) => {
        if (finished) return;
        if (msg.type === 'log') {
          options?.onLog?.(msg.line);
          return;
        }
        if (msg.type === 'call') {
          this.handleBindingCall(hostPort, bindings, msg, () => finished);
          return;
        }
        if (msg.type === 'done') {
          if (msg.ok) {
            finish(false, () => resolve(msg.value));
          } else {
            const err = toHostSandboxError(msg);
            finish(false, () => reject(err));
          }
        }
      });

      slot.worker.postMessage(
        {
          type: 'run',
          port: workerPort,
          js,
          bindingNames: Object.keys(bindings),
          limits,
        },
        [workerPort],
      );
    });
  }

  private handleBindingCall(
    hostPort: MessagePort,
    bindings: Record<string, SandboxBinding>,
    msg: { id: number; name: string; args: unknown[] },
    isFinished: () => boolean,
  ): void {
    const fn = bindings[msg.name];
    /* v8 ignore start -- defensive: worker only installs bindings listed in bindingNames */
    if (fn === undefined) {
      hostPort.postMessage({
        type: 'settle',
        id: msg.id,
        ok: false,
        error: { name: 'Error', message: `Unknown binding: ${msg.name}` },
      });
      return;
    }
    /* v8 ignore stop */
    fn(...msg.args).then(
      (value) => {
        if (isFinished()) return;
        hostPort.postMessage({ type: 'settle', id: msg.id, ok: true, value });
      },
      (error: unknown) => {
        if (isFinished()) return;
        const name = error instanceof Error ? error.name : 'Error';
        const message = error instanceof Error ? error.message : String(error);
        hostPort.postMessage({ type: 'settle', id: msg.id, ok: false, error: { name, message } });
      },
    );
  }

  private acquireWorker(signal?: AbortSignal): Promise<PooledWorker> {
    while (this.idle.length > 0) {
      const slot = this.idle.pop()!;
      this.clearIdleTimer(slot);
      if (slot.alive) {
        slot.worker.ref();
        this.busy.add(slot);
        return Promise.resolve(slot);
      }
    }

    if (this.busy.size < this.poolSize) {
      const slot = this.spawnWorker();
      slot.worker.ref();
      this.busy.add(slot);
      return Promise.resolve(slot);
    }

    return new Promise<PooledWorker>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.waiters.indexOf(waiter);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new SandboxTimeoutError('Program exceeded its time budget while queued.'));
      };
      const waiter: QueuedWaiter = {
        resolve,
        reject,
        cleanup: () => signal?.removeEventListener('abort', onAbort),
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(waiter);
    });
  }

  private releaseWorker(slot: PooledWorker): void {
    this.busy.delete(slot);
    /* v8 ignore start -- race if pool disposes or worker dies between done message and release */
    if (this.disposed || !slot.alive) {
      void slot.worker.terminate();
      this.dispatchNextWaiter();
      return;
    }
    /* v8 ignore stop */
    if (this.waiters.length > 0) {
      const waiter = this.waiters.shift()!;
      waiter.cleanup();
      this.busy.add(slot);
      waiter.resolve(slot);
      return;
    }
    slot.worker.unref();
    if (this.idleTimeoutMs > 0) {
      slot.idleTimer = setTimeout(() => {
        const idx = this.idle.indexOf(slot);
        if (idx !== -1) this.idle.splice(idx, 1);
        slot.alive = false;
        void slot.worker.terminate();
      }, this.idleTimeoutMs);
      if (typeof slot.idleTimer === 'object' && 'unref' in slot.idleTimer) {
        slot.idleTimer.unref();
      }
    }
    this.idle.push(slot);
  }

  private evictWorker(slot: PooledWorker): void {
    this.busy.delete(slot);
    this.clearIdleTimer(slot);
    slot.alive = false;
    void slot.worker.terminate();
    this.dispatchNextWaiter();
  }

  private dispatchNextWaiter(): void {
    if (this.disposed || this.waiters.length === 0 || this.busy.size >= this.poolSize) return;
    const waiter = this.waiters.shift()!;
    waiter.cleanup();
    try {
      const replacement = this.spawnWorker();
      replacement.worker.ref();
      this.busy.add(replacement);
      waiter.resolve(replacement);
    } catch (error) {
      /* v8 ignore next -- spawn failure only under OS resource exhaustion */
      waiter.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private spawnWorker(): PooledWorker {
    this.workerUrls ??= resolveWorkerModuleUrls(this.variantSpecifier);
    const worker = new Worker(WORKER_SCRIPT, {
      eval: true,
      workerData: this.workerUrls,
    });
    const slot: PooledWorker = {
      worker,
      idleTimer: undefined,
      alive: true,
      onUnexpectedExit: undefined,
    };
    /* v8 ignore start -- unexpected worker crash recovery */
    worker.on('error', (err) => {
      slot.alive = false;
      const idx = this.idle.indexOf(slot);
      if (idx !== -1) this.idle.splice(idx, 1);
      slot.onUnexpectedExit?.(
        new SandboxError(
          `Worker sandbox crashed: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    });
    worker.on('exit', (code) => {
      slot.alive = false;
      const idx = this.idle.indexOf(slot);
      if (idx !== -1) this.idle.splice(idx, 1);
      if (slot.onUnexpectedExit !== undefined) {
        slot.onUnexpectedExit(
          new SandboxError(`Worker sandbox exited unexpectedly (code ${code}).`),
        );
      }
    });
    /* v8 ignore stop */
    return slot;
  }

  private clearIdleTimer(slot: PooledWorker): void {
    if (slot.idleTimer !== undefined) {
      clearTimeout(slot.idleTimer);
      slot.idleTimer = undefined;
    }
  }
}

function toHostSandboxError(
  msg: Extract<WorkerToHostMessage, { type: 'done'; ok: false }>,
): SandboxError {
  switch (msg.kind) {
    case 'timeout':
      return new SandboxTimeoutError(msg.message);
    case 'memory':
      return new SandboxMemoryError(msg.message);
    case 'stack':
      return new SandboxStackError(msg.message);
    case 'runtime':
      return new SandboxRuntimeError(
        msg.message,
        msg.guestName ?? 'Error',
        msg.guestStack,
        msg.line,
      );
  }
}

let sharedWorkerSandbox: WorkerQuickJSSandbox | undefined;

/**
 * Shared process-wide worker pool backing `sandbox: 'quickjs-worker'`.
 * Individual `runtime.dispose()` calls leave the shared pool intact for other
 * runtimes; idle workers `.unref()` and reap themselves automatically.
 */
export function getSharedWorkerQuickJSSandbox(): Sandbox {
  sharedWorkerSandbox ??= new WorkerQuickJSSandbox();
  const pool = sharedWorkerSandbox;
  return {
    run: (js, bindings, options) => pool.run(js, bindings, options),
  };
}
