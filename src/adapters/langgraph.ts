import type { RunnableConfig } from '@langchain/core/runnables';
import { tool } from '@langchain/core/tools';
import type { ToolweaveSession } from '../runtime';
import { type AsToolOptions, asTool } from './descriptor';

/**
 * Expose a toolweave runtime or session as a LangChain/LangGraph structured tool.
 *
 * Bind the returned tool to any LangGraph agent (e.g. createReactAgent):
 * the agent's own tool loop delivers type-check diagnostics back to the
 * model and re-invokes the tool with the repaired program — toolweave never
 * talks to the LLM itself. `RunnableConfig.signal` and `configurable` flow
 * through to `runtime.execute()` automatically.
 */
export function asLangGraphTool<TCtx = unknown>(
  runtime: ToolweaveSession<TCtx>,
  options?: AsToolOptions,
) {
  const descriptor = asTool(runtime, options);
  return tool(
    async (input, config?: RunnableConfig) =>
      descriptor.execute(input as { code: string }, {
        signal: config?.signal,
        context: config?.configurable as TCtx | undefined,
      }),
    {
      name: descriptor.name,
      description: descriptor.description,
      schema: descriptor.inputSchema,
    },
  );
}
