import {
  SandboxMemoryError,
  SandboxRuntimeError,
  SandboxStackError,
  SandboxTimeoutError,
  SandboxToolCallLimitError,
  ToolCallError,
} from './errors';
import type { StandardSchemaV1 } from './tools/standard-schema';
import { EXECUTE_SUFFIX, wrapProgram } from './program/wrap';
import { QuickJSSandbox } from './sandbox/quickjs';
import { getSharedWorkerQuickJSSandbox } from './sandbox/quickjs-worker';
import { FallbackChecker } from './checker/fallback';
import { InProcessChecker } from './checker/inprocess';
import { WorkerInProcessChecker } from './checker/inprocess-worker';
import { NoneChecker } from './checker/none';
import { TsgoChecker } from './checker/tsgo';
import { generateDeclarations } from './tools/codegen';
import type { AnyTool, ToolContext } from './tools/define';
import { stripTypes } from './transpile';
import type {
  Checker,
  CheckerKind,
  ExecutionResult,
  ExecutionStats,
  Sandbox,
  SandboxBinding,
  SandboxKind,
  SandboxLimits,
  ToolCallEvent,
} from './types';

export interface RuntimeOptions<TCtx = unknown> {
  tools: readonly AnyTool<TCtx>[];
  /**
   * Type-check backend, routeable without touching agent code:
   * 'tsgo' (native, fastest), 'in-process' (typescript peer), 'none'
   * (trust the model), or any custom Checker instance.
   * @default 'tsgo' with automatic fallback to 'in-process'
   */
  checker?: CheckerKind | Checker;
  /** @default 'quickjs' */
  sandbox?: SandboxKind | Sandbox;
  /** How many check-failure round-trips asTool() invites before telling the model to stop. */
  maxRepairs?: number;
  limits?: Partial<SandboxLimits>;
  /** Default host context passed to every `tool.impl(input, ctx)` unless overridden per session/call. */
  context?: TCtx;
  /** Observer invoked after every host tool call inside a sandbox run. */
  onToolCall?: (event: ToolCallEvent) => void;
}

export interface ExecuteOptions<TCtx = unknown> {
  /** Host cancellation signal; aborting interrupts execution and cancels in-flight `ctx.signal`. */
  signal?: AbortSignal;
  /** Per-execution host context passed to `tool.impl(input, ctx)`. */
  context?: TCtx;
  /** Per-execution observer invoked after every host tool call. */
  onToolCall?: (event: ToolCallEvent) => void;
}

export interface SessionOptions<TCtx = unknown> {
  /** Override `maxRepairs` for this session. Defaults to the parent runtime's `maxRepairs`. */
  maxRepairs?: number;
  /** Default host context for every `execute()` call on this session. */
  context?: TCtx;
  /** Session-scoped observer invoked after every host tool call. */
  onToolCall?: (event: ToolCallEvent) => void;
}

export interface ToolweaveSession<TCtx = unknown> {
  /** The generated tool declarations — hand this to the model in its prompt. */
  declarations(): string;
  /** Check → transpile → run one generated program. Never calls an LLM. */
  execute(code: string, options?: ExecuteOptions<TCtx>): Promise<ExecutionResult>;
  /** Reset this session's repair counter, e.g. when a new conversation turn starts. */
  resetRepairs(): void;
}

export interface ToolweaveRuntime<TCtx = unknown> extends ToolweaveSession<TCtx> {
  /**
   * Create an isolated per-request / per-conversation session with its own
   * repair budget (and optional bound `context`) while sharing this runtime's
   * warm checker and sandbox.
   */
  session(options?: SessionOptions<TCtx>): ToolweaveSession<TCtx>;
  dispose(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

const DEFAULT_LIMITS: Required<SandboxLimits> = {
  timeoutMs: 10_000,
  cpuTimeoutMs: 500,
  memoryMb: 64,
  maxToolCalls: 100,
  maxConcurrentToolCalls: 16,
  maxLogs: 200,
  maxLogLineChars: 4_096,
};

export function createRuntime<TCtx = unknown>(
  options: RuntimeOptions<TCtx>,
): ToolweaveRuntime<TCtx> {
  const decls = generateDeclarations(options.tools);
  const checker = resolveChecker(options.checker ?? 'tsgo');
  const sandbox = resolveSandbox(options.sandbox ?? 'quickjs');
  const limits: Required<SandboxLimits> = { ...DEFAULT_LIMITS, ...options.limits };
  const maxRepairs = options.maxRepairs ?? 2;

  async function executeForSession(
    code: string,
    sessionState: {
      repairAttempts: number;
      maxRepairs: number;
      context: TCtx;
      onToolCall: ((event: ToolCallEvent) => void) | undefined;
    },
    execOptions?: ExecuteOptions<TCtx>,
  ): Promise<ExecutionResult> {
    if (execOptions?.signal?.aborted) {
      return {
        ok: false,
        phase: 'limit',
        kind: 'timeout',
        logs: [],
        stats: { checkMs: 0, runMs: 0, toolCalls: 0 },
      };
    }

    const checkStart = performance.now();
    const diagnostics = await checker.check(code, decls);
    const checkMs = performance.now() - checkStart;
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) {
      sessionState.repairAttempts++;
      return {
        ok: false,
        phase: 'check',
        diagnostics,
        repairsRemaining: Math.max(0, sessionState.maxRepairs - sessionState.repairAttempts),
        stats: { checkMs, runMs: 0, toolCalls: 0 },
      };
    }
    sessionState.repairAttempts = 0;

    const runStart = performance.now();
    const wrapped = wrapProgram(code);
    const js = stripTypes(wrapped.text) + EXECUTE_SUFFIX;
    const logs: string[] = [];
    let logsTruncated = false;
    const onLog = (line: string) => {
      if (logs.length >= limits.maxLogs) {
        if (!logsTruncated) {
          logsTruncated = true;
          logs.push(`... (truncated after ${limits.maxLogs} log lines)`);
        }
        return;
      }
      logs.push(
        line.length > limits.maxLogLineChars
          ? `${line.slice(0, limits.maxLogLineChars)}... (truncated)`
          : line,
      );
    };

    const runAbort = new AbortController();
    const callerSignal = execOptions?.signal;
    const onCallerAbort = () => runAbort.abort(callerSignal?.reason);
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    /* v8 ignore next -- race when caller aborts while async checker is in flight */
    if (callerSignal?.aborted) runAbort.abort(callerSignal.reason);

    const effectiveContext =
      execOptions?.context !== undefined ? execOptions.context : sessionState.context;
    const listeners = [options.onToolCall, sessionState.onToolCall, execOptions?.onToolCall].filter(
      (fn): fn is (event: ToolCallEvent) => void => fn !== undefined,
    );
    const emitToolCall = (event: ToolCallEvent) => {
      for (const listener of listeners) {
        try {
          listener(event);
        } catch {
          // Never let a telemetry observer break sandbox execution.
        }
      }
    };

    const gate = createRunBindings(
      options.tools,
      limits.maxToolCalls,
      limits.maxConcurrentToolCalls,
      runAbort.signal,
      effectiveContext,
      emitToolCall,
    );
    const buildStats = (): ExecutionStats => ({
      checkMs,
      runMs: performance.now() - runStart,
      toolCalls: gate.toolCalls(),
    });
    try {
      const value = await sandbox.run(js, gate.bindings, {
        limits,
        signal: runAbort.signal,
        onLog,
      });
      if (gate.exceededToolCalls()) {
        return { ok: false, phase: 'limit', kind: 'tool-calls', logs, stats: buildStats() };
      }
      return { ok: true, value, logs, stats: buildStats() };
    } catch (error) {
      if (gate.exceededToolCalls()) {
        return { ok: false, phase: 'limit', kind: 'tool-calls', logs, stats: buildStats() };
      }
      const limitKind =
        error instanceof SandboxTimeoutError
          ? 'timeout'
          : error instanceof SandboxMemoryError
            ? 'memory'
            : error instanceof SandboxStackError
              ? 'stack'
              : undefined;
      if (limitKind !== undefined) {
        return { ok: false, phase: 'limit', kind: limitKind, logs, stats: buildStats() };
      }
      if (error instanceof SandboxRuntimeError) {
        return {
          ok: false,
          phase: 'runtime',
          error: {
            name: error.guestName,
            message: error.message,
            line:
              error.line === undefined ? undefined : Math.max(1, error.line - wrapped.lineOffset),
            guestStack: error.guestStack,
          },
          logs,
          stats: buildStats(),
        };
      }
      throw error;
    } finally {
      callerSignal?.removeEventListener('abort', onCallerAbort);
      runAbort.abort();
      gate.abortQueued();
    }
  }

  function session(sessionOptions?: SessionOptions<TCtx>): ToolweaveSession<TCtx> {
    const state = {
      repairAttempts: 0,
      maxRepairs: sessionOptions?.maxRepairs ?? maxRepairs,
      context: (sessionOptions?.context !== undefined
        ? sessionOptions.context
        : options.context) as TCtx,
      onToolCall: sessionOptions?.onToolCall,
    };
    return {
      declarations: () => decls,
      execute: (code, execOptions) => executeForSession(code, state, execOptions),
      resetRepairs: () => {
        state.repairAttempts = 0;
      },
    };
  }

  const defaultSession = session();
  const dispose = async () => {
    await checker.dispose?.();
    await sandbox.dispose?.();
  };

  return {
    declarations: defaultSession.declarations,
    execute: defaultSession.execute,
    resetRepairs: defaultSession.resetRepairs,
    session,
    dispose,
    [Symbol.asyncDispose]: dispose,
  };
}

function resolveChecker(choice: CheckerKind | Checker): Checker {
  if (typeof choice !== 'string') return choice;
  switch (choice) {
    case 'none':
      return new NoneChecker();
    case 'in-process':
      return new InProcessChecker();
    case 'in-process-worker':
      return new WorkerInProcessChecker();
    case 'tsgo':
      return new FallbackChecker(new TsgoChecker(), () => new InProcessChecker(), 'tsgo');
  }
}

function resolveSandbox(choice: SandboxKind | Sandbox): Sandbox {
  if (typeof choice !== 'string') return choice;
  switch (choice) {
    case 'quickjs':
      return new QuickJSSandbox();
    case 'quickjs-worker':
      return getSharedWorkerQuickJSSandbox();
  }
}

async function invokeTool<TCtx>(
  tool: AnyTool<TCtx>,
  args: readonly unknown[],
  ctx: ToolContext<TCtx>,
  emitToolCall: (event: ToolCallEvent) => void,
): Promise<unknown> {
  const start = performance.now();
  let inputData: unknown = args[0];
  try {
    if (tool.input === undefined) {
      if (args.length > 0 && args[0] !== undefined) {
        throw new ToolCallError(
          tool.name,
          `Invalid input for tool "${tool.name}": expected no arguments.`,
        );
      }
      inputData = undefined;
    } else {
      const parsed = await tool.input['~standard'].validate(args[0] ?? {});
      if (parsed.issues) {
        throw new ToolCallError(
          tool.name,
          `Invalid input for tool "${tool.name}": ${formatSchemaIssues(parsed.issues)}`,
        );
      }
      inputData = parsed.value;
    }
    let result: unknown;
    try {
      result = await (tool.impl as (input: unknown, ctx: ToolContext<TCtx>) => unknown)(
        inputData,
        ctx,
      );
    } catch (cause) {
      throw new ToolCallError(
        tool.name,
        `Tool "${tool.name}" failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
    const output = await tool.output['~standard'].validate(result);
    if (output.issues) {
      throw new ToolCallError(
        tool.name,
        `Tool "${tool.name}" returned a value that does not match its output schema: ` +
          formatSchemaIssues(output.issues),
      );
    }
    emitToolCall({
      name: tool.name,
      input: inputData,
      output: output.value,
      ok: true,
      durationMs: performance.now() - start,
      callIndex: ctx.callIndex,
    });
    return output.value;
  } catch (error) {
    emitToolCall({
      name: tool.name,
      input: inputData,
      /* v8 ignore next -- invokeTool only throws ToolCallError instances */
      error: error instanceof Error ? error.message : String(error),
      ok: false,
      durationMs: performance.now() - start,
      callIndex: ctx.callIndex,
    });
    throw error;
  }
}

function createRunBindings<TCtx>(
  tools: readonly AnyTool<TCtx>[],
  maxToolCalls: number,
  maxConcurrentToolCalls: number,
  signal: AbortSignal,
  context: TCtx,
  emitToolCall: (event: ToolCallEvent) => void,
): {
  bindings: Record<string, SandboxBinding>;
  exceededToolCalls: () => boolean;
  toolCalls: () => number;
  abortQueued: () => void;
} {
  let totalCalls = 0;
  let completedOrStarted = 0;
  let exceeded = false;
  let active = 0;
  let aborted = false;
  const waiters: Array<() => void> = [];

  const bindings: Record<string, SandboxBinding> = {};
  for (const tool of tools) {
    bindings[tool.name] = async (...args: unknown[]) => {
      const callIndex = ++totalCalls;
      if (callIndex > maxToolCalls) {
        exceeded = true;
        throw new SandboxToolCallLimitError(
          `Program exceeded the maximum of ${maxToolCalls} tool calls per run.`,
        );
      }
      if (active >= maxConcurrentToolCalls) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      if (aborted || signal.aborted) {
        throw new SandboxTimeoutError('Execution cancelled.');
      }
      active++;
      completedOrStarted++;
      try {
        return await invokeTool(tool, args, { signal, context, callIndex }, emitToolCall);
      } finally {
        active--;
        waiters.shift()?.();
      }
    };
  }

  return {
    bindings,
    exceededToolCalls: () => exceeded,
    toolCalls: () => completedOrStarted,
    abortQueued: () => {
      aborted = true;
      while (waiters.length > 0) waiters.shift()?.();
    },
  };
}

function formatSchemaIssues(issues: readonly StandardSchemaV1.Issue[]): string {
  return issues
    .map((i) => {
      const path = (i.path ?? []).map((seg) =>
        typeof seg === 'object' && seg !== null && 'key' in seg ? String(seg.key) : String(seg),
      );
      return path.length > 0 ? `${path.join('.')}: ${i.message}` : i.message;
    })
    .join('; ');
}
