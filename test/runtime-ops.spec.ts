import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createRuntime, defineTool } from '../src/index';
import type { ChildProcess } from 'node:child_process';
import { TsgoChecker } from '../src/checker/tsgo';

const noop = defineTool({
  name: 'noop',
  description: 'Do nothing',
  input: z.object({}),
  output: z.null(),
  impl: async () => null,
});

const slow = defineTool({
  name: 'slow',
  description: 'Never finishes',
  input: z.object({}),
  output: z.null(),
  impl: () => new Promise<null>(() => {}),
});

describe('limits', () => {
  const runtime = createRuntime({
    tools: [noop, slow],
    checker: 'none',
    limits: { timeoutMs: 300, memoryMb: 8 },
  });
  afterAll(() => runtime.dispose());

  it('interrupts a busy loop within ~2x the budget', async () => {
    const start = Date.now();
    const result = await runtime.execute('while (true) {}');
    const elapsed = Date.now() - start;
    expect(result).toMatchObject({ ok: false, phase: 'limit', kind: 'timeout' });
    expect(elapsed).toBeLessThan(300 * 2 + 250);
  }, 10_000);

  it('times out a hung tool call within ~2x the budget', async () => {
    const start = Date.now();
    const result = await runtime.execute('await slow({});\nreturn null;');
    const elapsed = Date.now() - start;
    expect(result).toMatchObject({ ok: false, phase: 'limit', kind: 'timeout' });
    expect(elapsed).toBeLessThan(300 * 2 + 250);
  }, 10_000);

  it('caps memory', async () => {
    const result = await runtime.execute(
      'const a: unknown[] = [];\nwhile (true) a.push(new Array(65536).fill(1));',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.phase === 'limit' || result.phase === 'runtime').toBe(true);
  }, 10_000);

  it('caps guest stack depth', async () => {
    const result = await runtime.execute(
      'function recurse(n: number): number { return recurse(n + 1); }\nreturn recurse(0);',
    );
    expect(result).toMatchObject({ ok: false, phase: 'limit', kind: 'stack' });
  }, 10_000);

  it('enforces maxToolCalls even when guest code swallows rejections', async () => {
    let calls = 0;
    const counted = defineTool({
      name: 'counted',
      description: 'Count invocations',
      input: z.object({}),
      output: z.number(),
      impl: async () => ++calls,
    });
    const capped = createRuntime({
      tools: [counted],
      checker: 'none',
      limits: { timeoutMs: 2_000, memoryMb: 16, maxToolCalls: 3 },
    });

    const uncaught = await capped.execute(
      'for (let i = 0; i < 10; i++) await counted({});\nreturn null;',
    );
    expect(uncaught).toMatchObject({ ok: false, phase: 'limit', kind: 'tool-calls' });
    expect(calls).toBe(3);

    calls = 0;
    const swallowed = await capped.execute(
      'for (let i = 0; i < 10; i++) { try { await counted({}); } catch {} }\nreturn "done";',
    );
    expect(swallowed).toMatchObject({ ok: false, phase: 'limit', kind: 'tool-calls' });
    expect(calls).toBe(3);

    await capped.dispose();
  }, 10_000);

  it('throttles in-flight calls to maxConcurrentToolCalls and aborts queued calls on timeout', async () => {
    let inFlight = 0;
    let peak = 0;
    const gated = defineTool({
      name: 'gated',
      description: 'Short async work',
      input: z.object({ ms: z.number() }),
      output: z.number(),
      impl: async ({ ms }) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, ms));
        inFlight--;
        return ms;
      },
    });
    const throttled = createRuntime({
      tools: [gated],
      checker: 'none',
      limits: { timeoutMs: 2_000, memoryMb: 16, maxConcurrentToolCalls: 2 },
    });
    const ok = await throttled.execute(
      'return await Promise.all([1, 2, 3, 4, 5, 6].map(() => gated({ ms: 20 })));',
    );
    expect(ok).toMatchObject({ ok: true, value: [20, 20, 20, 20, 20, 20] });
    expect(peak).toBe(2);
    await throttled.dispose();

    // Queued waiters are drained cleanly when a run hits its wall-clock timeout.
    let started = 0;
    const hung = defineTool({
      name: 'hung',
      description: 'Slow call',
      input: z.object({}),
      output: z.null(),
      impl: async () => {
        started++;
        await new Promise((r) => setTimeout(r, 500));
        return null;
      },
    });
    const timedOut = createRuntime({
      tools: [hung],
      checker: 'none',
      limits: { timeoutMs: 80, memoryMb: 16, maxConcurrentToolCalls: 1 },
    });
    const res = await timedOut.execute('return await Promise.all([hung({}), hung({}), hung({})]);');
    await new Promise((r) => setTimeout(r, 20));
    expect(res).toMatchObject({ ok: false, phase: 'limit', kind: 'timeout' });
    expect(started).toBe(1);
    await timedOut.dispose();
  }, 10_000);

  it('bounds console log count and per-line length', async () => {
    const noisy = createRuntime({
      tools: [noop],
      checker: 'none',
      limits: { timeoutMs: 2_000, memoryMb: 16, maxLogs: 3, maxLogLineChars: 5 },
    });
    const res = await noisy.execute(
      'console.log("abcdefghij");\nfor (let i = 0; i < 10; i++) console.log(String(i));\nreturn 1;',
    );
    expect(res).toMatchObject({
      ok: true,
      value: 1,
      logs: ['abcde... (truncated)', '0', '1', '... (truncated after 3 log lines)'],
      stats: { toolCalls: 0 },
    });
    await noisy.dispose();
  }, 10_000);
});

describe('concurrency', () => {
  it('handles 10 parallel execute() calls on one runtime', async () => {
    const runtime = createRuntime({
      tools: [noop],
      checker: 'in-process',
      limits: { timeoutMs: 5_000, memoryMb: 32 },
    });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => runtime.execute(`await noop({});\nreturn ${i};`)),
    );
    results.forEach((result, i) => {
      expect(result).toMatchObject({ ok: true, value: i });
    });
    await runtime.dispose();
  }, 30_000);

  it('serializes parallel checks on the tsgo backend', async () => {
    const checker = new TsgoChecker();
    const decls = 'declare function ping(input: { n: number }): Promise<number>;';
    try {
      const results = await Promise.all([
        checker.check('return await ping({ n: 1 });', decls),
        checker.check('return await ping({ n: "x" });', decls),
        checker.check('return await ping({ n: 3 });', decls),
        checker.check('return nope();', decls),
      ]);
      expect(results[0]).toEqual([]);
      expect(results[1]!.length).toBeGreaterThan(0);
      expect(results[2]).toEqual([]);
      expect(results[3]!.length).toBeGreaterThan(0);
    } finally {
      await checker.dispose();
    }
  }, 30_000);
});

describe('disposal', () => {
  it('dispose is idempotent and blocks further checks', async () => {
    const checker = new TsgoChecker();
    const decls = 'declare function f(): Promise<void>;';
    await checker.check('return null;', decls);
    await checker.dispose();
    await checker.dispose();
    await expect(checker.check('return null;', decls)).rejects.toThrow(/disposed/);
  }, 20_000);

  it('tsgo restarts after its process is killed mid-session', async () => {
    const checker = new TsgoChecker();
    const decls = 'declare function f(): Promise<void>;';
    expect(await checker.check('return null;', decls)).toEqual([]);

    // Reach into the live session and kill the subprocess.
    const session = await (checker as unknown as { session: Promise<{ child: ChildProcess }> })
      .session;
    session.child.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 200));

    // Next check must respawn transparently.
    expect(await checker.check('return null;', decls)).toEqual([]);
    await checker.dispose();
  }, 30_000);
});
