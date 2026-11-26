import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createRuntime } from '../runtime';
import { defineTool } from '../tools/define';
import { asAiTool, asAiTools } from './ai';

const multiply = defineTool({
  name: 'multiply',
  description: 'Multiply two numbers',
  input: z.object({ a: z.number(), b: z.number() }),
  output: z.number(),
  impl: async ({ a, b }) => a * b,
});

const runtime = createRuntime({ tools: [multiply], checker: 'in-process' });
afterAll(() => runtime.dispose());

describe('asAiTool / asAiTools', () => {
  const tools = asAiTools(runtime);
  const aiTool = tools.execute_typescript;

  beforeAll(async () => {
    await runtime.execute('return 1;');
  });

  it('produces an AI SDK tool map keyed by execute_typescript', () => {
    expect(aiTool.description).toContain('declare function multiply');
    expect(typeof aiTool.execute).toBe('function');
  });

  it('executes a program and returns formatted results and diagnostics', async () => {
    const ok = await aiTool.execute!(
      { code: 'return await multiply({ a: 6, b: 7 });' },
      { toolCallId: 'c1', messages: [], context: {} },
    );
    expect(ok).toContain('Result:\n42');

    runtime.resetRepairs();
    const bad = await aiTool.execute!(
      { code: "return await multiply({ a: 'x', b: 7 });" },
      { toolCallId: 'c2', messages: [], context: {} },
    );
    expect(bad).toContain('Type errors:');
    runtime.resetRepairs();
  });

  it('forwards AI SDK abortSignal and context into tool impls', async () => {
    const who = defineTool({
      name: 'who',
      description: 'Read user id from AI SDK context',
      output: z.string(),
      impl: (_input, ctx: { context: { userId?: string } | undefined }) =>
        ctx.context?.userId ?? 'anon',
    });
    await using ctxRuntime = createRuntime<{ userId?: string }>({
      tools: [who],
      checker: 'none',
    });
    const ctxTool = asAiTool(ctxRuntime, { includeDeclarations: false });
    expect(ctxTool.description).not.toContain('declare function who');

    const out = await ctxTool.execute!(
      { code: 'return await who();' },
      {
        toolCallId: 'c3',
        messages: [],
        context: { userId: 'u-99' },
      },
    );
    expect(out).toContain('"u-99"');
  });
});
