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
import { FallbackChecker } from './checker/fallback';
import { InProcessChecker } from './checker/inprocess';
import { NoneChecker } from './checker/none';
import { TsgoChecker } from './checker/tsgo';
import { generateDeclarations } from './tools/codegen';
import type { AnyTool, ToolContext } from './tools/define';
import { stripTypes } from './transpile';
import type {
  Checker,
  CheckerKind,
  ExecutionResult,
  Sandbox,
  SandboxBinding,
  SandboxKind,
  SandboxLimits,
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
}

export interface ExecuteOptions<TCtx = unknown> {
  /** Host cancellation signal; aborting interrupts execution and cancels in-flight `ctx.signal`. */
  signal?: AbortSignal;
  /** Per-execution host context passed to `tool.impl(input, ctx)`. */
  context?: TCtx;
}

export interface SessionOptions<TCtx = unknown> {
  /** Override `maxRepairs` for this session. Defaults to the parent runtime's `maxRepairs`. */
  maxRepairs?: number;
  /** Default host context for every `execute()` call on this session. */
  context?: TCtx;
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
    sessionState: { repairAttempts: number; maxRepairs: number; context: TCtx },
    execOptions?: ExecuteOptions<TCtx>,
  ): Promise<ExecutionResult> {
    if (execOptions?.signal?.aborted) {
      return { ok: false, phase: 'limit', kind: 'timeout', logs: [] };
    }

    const diagnostics = await checker.check(code, decls);
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) {
      sessionState.repairAttempts++;
      return {
        ok: false,
        phase: 'check',
        diagnostics,
        repairsRemaining: Math.max(0, sessionState.maxRepairs - sessionState.repairAttempts),
      };
    }
    sessionState.repairAttempts = 0;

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
    const gate = createRunBindings(
      options.tools,
      limits.maxToolCalls,
      limits.maxConcurrentToolCalls,
      runAbort.signal,
      effectiveContext,
    );
    try {
      const value = await sandbox.run(js, gate.bindings, {
        limits,
        signal: runAbort.signal,
        onLog,
      });
      if (gate.exceededToolCalls()) {
        return { ok: false, phase: 'limit', kind: 'tool-calls', logs };
      }
      return { ok: true, value, logs };
    } catch (error) {
      if (gate.exceededToolCalls()) {
        return { ok: false, phase: 'limit', kind: 'tool-calls', logs };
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
        return { ok: false, phase: 'limit', kind: limitKind, logs };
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
    case 'tsgo':
      return new FallbackChecker(new TsgoChecker(), () => new InProcessChecker(), 'tsgo');
  }
}

function resolveSandbox(choice: SandboxKind | Sandbox): Sandbox {
  if (typeof choice !== 'string') return choice;
  return new QuickJSSandbox();
}

async function invokeTool<TCtx>(
  tool: AnyTool<TCtx>,
  args: readonly unknown[],
  ctx: ToolContext<TCtx>,
): Promise<unknown> {
  let inputData: unknown = undefined;
  if (tool.input === undefined) {
    if (args.length > 0 && args[0] !== undefined) {
      throw new ToolCallError(
        tool.name,
        `Invalid input for tool "${tool.name}": expected no arguments.`,
      );
    }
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
  return output.value;
}

function createRunBindings<TCtx>(
  tools: readonly AnyTool<TCtx>[],
  maxToolCalls: number,
  maxConcurrentToolCalls: number,
  signal: AbortSignal,
  context: TCtx,
): {
  bindings: Record<string, SandboxBinding>;
  exceededToolCalls: () => boolean;
  abortQueued: () => void;
} {
  let totalCalls = 0;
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
      try {
        return await invokeTool(tool, args, { signal, context, callIndex });
      } finally {
        active--;
        waiters.shift()?.();
      }
    };
  }

  return {
    bindings,
    exceededToolCalls: () => exceeded,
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
