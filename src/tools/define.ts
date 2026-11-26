import { ToolDefinitionError } from '../errors';
import type { InferSchemaInput, InferSchemaOutput, ToolSchema } from './standard-schema';

export interface ToolContext<TCtx = unknown> {
  /** Aborted when the sandbox run finishes, hits a limit, or the caller's `signal` aborts. */
  signal: AbortSignal;
  /** Per-execution / per-session host context (e.g. `{ userId, tenantId }`). */
  context: TCtx;
  /** 1-based index of this tool call within the current program run. */
  callIndex: number;
}

export interface ToolConfig<
  TIn extends ToolSchema | undefined = undefined,
  TOut extends ToolSchema = ToolSchema,
  TCtx = unknown,
> {
  /**
   * The tool's name as the model will call it. Becomes a global function in
   * the generated program, so it must be a valid JavaScript identifier.
   */
  name: string;
  /** Shown to the model as JSDoc above the generated declaration. */
  description: string;
  /** Schema (Zod v4 or any Standard Schema v1 + JSON Schema) for the input object. Omit for zero-argument tools. */
  input?: TIn;
  /** Schema (Zod v4 or any Standard Schema v1 + JSON Schema) for the tool's resolved value. */
  output: TOut;
  /** The host-side implementation. Receives parsed input (or undefined) and per-run `ToolContext`. */
  impl: (
    input: TIn extends ToolSchema ? InferSchemaOutput<TIn> : undefined,
    ctx: ToolContext<TCtx>,
  ) => Promise<InferSchemaInput<TOut>> | InferSchemaInput<TOut>;
}

export interface Tool<
  TIn extends ToolSchema | undefined = ToolSchema | undefined,
  TOut extends ToolSchema = ToolSchema,
  TCtx = unknown,
> extends ToolConfig<TIn, TOut, TCtx> {
  readonly kind: 'toolweave.tool';
}

/** A tool with its schema type parameters erased, as stored by the runtime. */
export type AnyTool<TCtx = unknown> = Tool<ToolSchema | undefined, ToolSchema, TCtx>;

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// Words that are illegal as function names in strict-mode ES2022, plus the
// globals toolweave itself injects into the program environment.
const RESERVED = new Set([
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'let',
  'static',
  'implements',
  'interface',
  'package',
  'private',
  'protected',
  'public',
  'await',
  'arguments',
  'eval',
  'console',
  '__main__',
]);

/**
 * Define a tool the model can call from its generated program.
 *
 * The schemas serve three purposes: they are compiled into the TypeScript
 * declarations handed to the model, they validate every call crossing the
 * sandbox boundary at runtime, and they type `impl` for the tool author.
 */
export function defineTool<
  TIn extends ToolSchema | undefined = undefined,
  TOut extends ToolSchema = ToolSchema,
  TCtx = unknown,
>(config: ToolConfig<TIn, TOut, TCtx>): Tool<TIn, TOut, TCtx> {
  if (!IDENTIFIER_RE.test(config.name)) {
    throw new ToolDefinitionError(
      `Tool name "${config.name}" is not a valid JavaScript identifier. ` +
        'It becomes a global function in the generated program.',
    );
  }
  if (RESERVED.has(config.name)) {
    throw new ToolDefinitionError(`Tool name "${config.name}" is a reserved word.`);
  }
  if (!config.description.trim()) {
    throw new ToolDefinitionError(
      `Tool "${config.name}" needs a non-empty description — it is the model's only ` +
        'documentation for what the tool does.',
    );
  }
  return { ...config, kind: 'toolweave.tool' };
}
