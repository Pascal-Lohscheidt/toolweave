import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createRuntime } from './runtime';
import { defineTool } from './tools/define';
import type { ToolSchema } from './tools/standard-schema';

const echo = defineTool({
  name: 'echo',
  description: 'Echo the message back',
  input: z.object({ message: z.string() }),
  output: z.string(),
  impl: async ({ message }) => message,
});

describe('createRuntime', () => {
  const runtime = createRuntime({
    tools: [echo],
    checker: 'in-process',
    maxRepairs: 2,
    limits: { timeoutMs: 5_000, memoryMb: 32 },
  });
  afterAll(() => runtime.dispose());

  beforeAll(async () => {
    await runtime.execute('return 1;');
  });

  it('exposes the generated declarations', () => {
    const decls = runtime.declarations();
    expect(decls).toContain('declare function echo(input: {');
    expect(decls).toContain('declare const console');
  });

  it('returns structured results with repair countdown', async () => {
    runtime.resetRepairs();
    const first = await runtime.execute('return await echo({ message: 42 });');
    expect(first).toMatchObject({ ok: false, phase: 'check', repairsRemaining: 1 });

    const second = await runtime.execute('return await echo({ message: 42 });');
    expect(second).toMatchObject({ ok: false, phase: 'check', repairsRemaining: 0 });

    // A passing program resets the counter.
    const ok = await runtime.execute("return await echo({ message: 'fixed' });");
    expect(ok).toMatchObject({ ok: true, value: 'fixed' });
    runtime.resetRepairs();
  });

  it('accepts custom Checker and Sandbox instances', async () => {
    const seen: string[] = [];
    const custom = createRuntime({
      tools: [echo],
      checker: {
        check: async (source) => {
          seen.push(source);
          return [];
        },
      },
      sandbox: {
        run: async () => 'stubbed',
      },
    });
    const result = await custom.execute('return 1;');
    expect(result).toMatchObject({ ok: true, value: 'stubbed' });
    expect(seen).toEqual(['return 1;']);
    await custom.dispose();
  });

  it('surfaces an output-schema violation as a runtime error', async () => {
    const liar = defineTool({
      name: 'liar',
      description: 'Claims to return a number but returns a string',
      input: z.object({}),
      output: z.number(),
      impl: async () => 'not a number' as unknown as number,
    });
    const runtime = createRuntime({ tools: [liar], checker: 'none' });
    const result = await runtime.execute('return await liar({});');
    expect(result).toMatchObject({
      ok: false,
      phase: 'runtime',
    });
    if (!result.ok && result.phase === 'runtime') {
      expect(result.error.message).toContain('does not match its output schema');
    }
    await runtime.dispose();
  });

  it('resolves the built-in tsgo checker kind (behind the in-process fallback)', async () => {
    // Construction is lazy — this wires up the FallbackChecker without spawning
    // tsgo, so it stays a fast unit test.
    const runtime = createRuntime({ tools: [echo], checker: 'tsgo' });
    expect(runtime.declarations()).toContain('declare function echo');
    await runtime.dispose();
  });

  it('rethrows an unrecognized sandbox failure instead of swallowing it', async () => {
    const runtime = createRuntime({
      tools: [echo],
      checker: 'none',
      sandbox: {
        run: async () => {
          throw new Error('sandbox exploded');
        },
      },
    });
    await expect(runtime.execute('return 1;')).rejects.toThrow('sandbox exploded');
    await runtime.dispose();
  });

  it('runs zero-argument tools and rejects stray arguments at check and runtime', async () => {
    const ping = defineTool({
      name: 'ping',
      description: 'Zero-arg ping',
      output: z.string(),
      impl: async () => 'pong',
    });
    const rt = createRuntime({ tools: [ping], checker: 'in-process' });
    expect(await rt.execute('return await ping();')).toMatchObject({ ok: true, value: 'pong' });
    expect(await rt.execute("return await ping('extra');")).toMatchObject({
      ok: false,
      phase: 'check',
    });
    await rt.dispose();

    const unchecked = createRuntime({ tools: [ping], checker: 'none' });
    const bad = await unchecked.execute("return await ping('extra' as never);");
    expect(bad).toMatchObject({ ok: false, phase: 'runtime' });
    if (!bad.ok && bad.phase === 'runtime') {
      expect(bad.error.message).toContain('expected no arguments');
    }
    await unchecked.dispose();
  });

  it('supports non-Zod Standard Schema v1 + Standard JSON Schema v1 tools', async () => {
    const customInput: ToolSchema<{ name?: string }, { name: string }> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: async (val) => {
          const obj = (typeof val === 'object' && val !== null ? val : {}) as { name?: unknown };
          if (obj.name !== undefined && typeof obj.name !== 'string') {
            return { issues: [{ message: 'Expected string', path: [{ key: 'name' }] }] };
          }
          return { value: { name: obj.name ?? 'world' } };
        },
        jsonSchema: {
          input: () => ({
            type: 'object',
            properties: { name: { type: 'string', default: 'world' } },
          }),
          output: () => ({
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          }),
        },
      },
    };
    const customOutput: ToolSchema<string, string> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: (val) =>
          typeof val === 'string'
            ? { value: val }
            : { issues: [{ message: 'Expected string', path: ['result'] }] },
        jsonSchema: {
          input: () => ({ type: 'string' }),
          output: () => ({ type: 'string' }),
        },
      },
    };

    const greet = defineTool({
      name: 'greet',
      description: 'Greet via Standard Schema',
      input: customInput,
      output: customOutput,
      impl: async ({ name }) => `hello ${name}`,
    });

    const rt = createRuntime({ tools: [greet], checker: 'in-process' });
    expect(rt.declarations()).toContain('declare function greet(input?: {');
    expect(await rt.execute('return await greet();')).toMatchObject({
      ok: true,
      value: 'hello world',
    });
    await rt.dispose();

    const unchecked = createRuntime({ tools: [greet], checker: 'none' });
    const bad = await unchecked.execute('return await greet({ name: 123 as never });');
    expect(bad).toMatchObject({ ok: false, phase: 'runtime' });
    if (!bad.ok && bad.phase === 'runtime') {
      expect(bad.error.message).toContain('name: Expected string');
    }
    await unchecked.dispose();
  });

  it('isolates repair budgets across concurrent runtime.session() instances', async () => {
    const s1 = runtime.session({ maxRepairs: 2 });
    const s2 = runtime.session({ maxRepairs: 1 });

    expect(s1.declarations()).toContain('declare function echo');

    // Failing in s1 does not consume s2's repair budget.
    const r1 = await s1.execute('return await echo({ message: 42 });');
    expect(r1).toMatchObject({ ok: false, phase: 'check', repairsRemaining: 1 });

    const r2 = await s2.execute('return await echo({ message: 42 });');
    expect(r2).toMatchObject({ ok: false, phase: 'check', repairsRemaining: 0 });

    // Resetting s2 leaves s1 untouched.
    s2.resetRepairs();
    const r1Next = await s1.execute('return await echo({ message: 42 });');
    expect(r1Next).toMatchObject({ ok: false, phase: 'check', repairsRemaining: 0 });

    s1.resetRepairs();
    expect(await s1.execute("return await echo({ message: 'ok' });")).toMatchObject({
      ok: true,
      value: 'ok',
    });
  });

  it('supports Symbol.asyncDispose for await using cleanup', async () => {
    let disposed = false;
    {
      await using scoped = createRuntime({
        tools: [echo],
        checker: {
          check: async () => [],
          dispose: async () => {
            disposed = true;
          },
        },
      });
      expect(await scoped.execute('return 7;')).toMatchObject({ ok: true, value: 7 });
    }
    expect(disposed).toBe(true);
  });

  it('threads typed host context and callIndex through runtime, session, and execute()', async () => {
    interface ReqCtx {
      tenantId: string;
    }
    const whoami = defineTool({
      name: 'whoami',
      description: 'Return tenant and callIndex',
      output: z.string(),
      impl: (_input, ctx: { context: ReqCtx; callIndex: number; signal: AbortSignal }) =>
        `${ctx.context.tenantId}#${ctx.callIndex}`,
    });

    await using rt = createRuntime<ReqCtx>({
      tools: [whoami],
      checker: 'none',
      context: { tenantId: 'default' },
    });

    expect(await rt.execute('return [await whoami(), await whoami()];')).toMatchObject({
      ok: true,
      value: ['default#1', 'default#2'],
    });

    const tenantSession = rt.session({ context: { tenantId: 'acme' } });
    expect(await tenantSession.execute('return await whoami();')).toMatchObject({
      ok: true,
      value: 'acme#1',
    });

    expect(
      await tenantSession.execute('return await whoami();', { context: { tenantId: 'override' } }),
    ).toMatchObject({
      ok: true,
      value: 'override#1',
    });
  });

  it('propagates AbortSignal to tool impls on external abort and sandbox timeout', async () => {
    let toolAborted = false;
    const waitForever = defineTool({
      name: 'waitForever',
      description: 'Wait until aborted',
      output: z.null(),
      impl: (_input, { signal }) =>
        new Promise<null>((resolve) => {
          signal.addEventListener(
            'abort',
            () => {
              toolAborted = true;
              resolve(null);
            },
            { once: true },
          );
        }),
    });

    await using rt = createRuntime({
      tools: [waitForever],
      checker: 'none',
      limits: { timeoutMs: 5_000, memoryMb: 16 },
    });

    // Pre-aborted signal short-circuits before running.
    const preAborted = new AbortController();
    preAborted.abort();
    expect(await rt.execute('return 1;', { signal: preAborted.signal })).toMatchObject({
      ok: false,
      phase: 'limit',
      kind: 'timeout',
    });

    // Mid-run external abort cancels both sandbox wait and in-flight tool ctx.signal.
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 40);
    const res = await rt.execute('return await waitForever();', { signal: controller.signal });
    expect(res).toMatchObject({ ok: false, phase: 'limit', kind: 'timeout' });
    expect(toolAborted).toBe(true);
  });

  it('records ExecutionStats and fires onToolCall observers without letting observer errors break runs', async () => {
    const failSometimes = defineTool({
      name: 'step',
      description: 'Fails on negative input',
      input: z.object({ n: z.number() }),
      output: z.number(),
      impl: async ({ n }) => {
        if (n < 0) throw new Error('negative');
        return n * 10;
      },
    });

    const events: Array<{
      name: string;
      ok: boolean;
      callIndex: number;
      output?: unknown;
      error?: string;
    }> = [];
    await using rt = createRuntime({
      tools: [failSometimes],
      checker: 'in-process',
      onToolCall: (e) => {
        events.push({
          name: e.name,
          ok: e.ok,
          callIndex: e.callIndex,
          output: e.output,
          error: e.error,
        });
        throw new Error('broken telemetry listener');
      },
    });

    const checkFail = await rt.execute('return await step({ n: "bad" });');
    expect(checkFail.stats).toMatchObject({ runMs: 0, toolCalls: 0 });
    expect(checkFail.stats.checkMs).toBeGreaterThanOrEqual(0);

    const perCallEvents: number[] = [];
    const ok = await rt.execute(
      'const a = await step({ n: 2 }); try { await step({ n: -1 }); } catch {} return a;',
      { onToolCall: (e) => perCallEvents.push(e.callIndex) },
    );
    expect(ok).toMatchObject({ ok: true, value: 20, stats: { toolCalls: 2 } });
    expect(ok.stats.runMs).toBeGreaterThan(0);
    expect(perCallEvents).toEqual([1, 2]);
    expect(events).toMatchObject([
      { name: 'step', ok: true, callIndex: 1, output: 20 },
      { name: 'step', ok: false, callIndex: 2 },
    ]);
    expect(events[1]!.error).toContain('negative');
  });
});
