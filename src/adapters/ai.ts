import { type Tool, tool } from 'ai';
import type { ToolweaveSession } from '../runtime';
import { type AsToolOptions, asTool } from './descriptor';

/**
 * Expose a toolweave runtime or session as a Vercel AI SDK `tool()`.
 *
 * `abortSignal` and `context` (or v5/v6 `experimental_context`) from AI SDK
 * tool execution options flow into `runtime.execute()` automatically.
 */
export function asAiTool<TCtx = unknown>(
  runtime: ToolweaveSession<TCtx>,
  options?: AsToolOptions,
): Tool<{ code: string }, string> {
  const descriptor = asTool(runtime, options);
  return tool({
    description: descriptor.description,
    inputSchema: descriptor.inputSchema,
    execute: async (input, callOptions) => {
      const legacyCtx = (callOptions as { experimental_context?: unknown }).experimental_context;
      const ctx = (callOptions.context ?? legacyCtx) as TCtx | undefined;
      return descriptor.execute(input, {
        signal: callOptions.abortSignal,
        context: ctx,
      });
    },
  });
}

/**
 * Convenience `{ execute_typescript: asAiTool(runtime, options) }` toolset map
 * ready to pass directly as `tools: asAiTools(runtime)` in `generateText` / `streamText`.
 */
export function asAiTools<TCtx = unknown>(
  runtime: ToolweaveSession<TCtx>,
  options?: AsToolOptions,
): { execute_typescript: Tool<{ code: string }, string> } {
  return {
    execute_typescript: asAiTool(runtime, options),
  };
}
