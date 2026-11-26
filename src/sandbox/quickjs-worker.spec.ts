import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SandboxError, SandboxTimeoutError } from '../errors';
import { createRuntime } from '../runtime';
import { defineTool } from '../tools/define';
import { WorkerQuickJSSandbox } from './quickjs-worker';

describe('WorkerQuickJSSandbox', () => {
  it('keeps the host event loop responsive while guest programs busy-loop and interleave awaits', async () => {
    const pool = new WorkerQuickJSSandbox({ poolSize: 1 });
    try {
      // Warm up worker before measuring event-loop responsiveness.
      await pool.run('async function __main__() { return 0; }\n__main__();', {});

      let ticks = 0;
      let lastTick = performance.now();
      let maxGapMs = 0;
      const timer = setInterval(() => {
        const now = performance.now();
        maxGapMs = Math.max(maxGapMs, now - lastTick);
        lastTick = now;
        ticks++;
      }, 15);

      try {
        // 1) Pure busy-loop (would block main thread for ~300ms on in-thread QuickJS).
        await expect(
          pool.run(
            'async function __main__() { while (true) {} }\n__main__();',
            {},
            { limits: { timeoutMs: 300, cpuTimeoutMs: 300, memoryMb: 32 } },
          ),
        ).rejects.toThrow(SandboxTimeoutError);

        // 2) Interleaved 80ms CPU bursts separated by async tool calls (~320ms total CPU).
        const interleaved = await pool.run(
          [
            'async function __main__() {',
            '  for (let round = 0; round < 4; round++) {',
            '    const end = Date.now() + 80;',
            '    while (Date.now() < end) {}',
            '    await yieldHost();',
            '  }',
            '  return 4;',
            '}',
            '__main__();',
          ].join('\n'),
          { yieldHost: () => new Promise((r) => setTimeout(() => r(null), 5)) },
          { limits: { timeoutMs: 3_000, cpuTimeoutMs: 250, memoryMb: 32 } },
        );
        expect(interleaved).toBe(4);
      } finally {
        clearInterval(timer);
      }

      // Main-thread 15ms heartbeat kept ticking throughout ~620ms of guest CPU spin.
      expect(ticks).toBeGreaterThanOrEqual(20);
      expect(maxGapMs).toBeLessThan(120);
    } finally {
      await pool.dispose();
    }
  }, 15_000);

  it('hard-terminates the worker on signal abort and hard timeout, then recovers on the next run', async () => {
    const pool = new WorkerQuickJSSandbox({ poolSize: 1 });
    try {
      await pool.run('async function __main__() { return 1; }\n__main__();', {});

      // 1) Signal abort mid-busy-loop while a second job is queued:
      //    terminates the wedged worker and dispatches a fresh worker to the queued job.
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 60);
      const startAbort = Date.now();
      const abortedJob = expect(
        pool.run(
          'async function __main__() { while (true) {} }\n__main__();',
          {},
          {
            signal: controller.signal,
            limits: { timeoutMs: 10_000, cpuTimeoutMs: 10_000, memoryMb: 32 },
          },
        ),
      ).rejects.toThrow(SandboxTimeoutError);
      const queuedFollower = pool.run('async function __main__() { return 99; }\n__main__();', {});

      await abortedJob;
      expect(Date.now() - startAbort).toBeLessThan(1_000);
      expect(await queuedFollower).toBe(99);

      // 2) Pre-aborted signal rejects immediately.
      const preAborted = new AbortController();
      preAborted.abort();
      await expect(
        pool.run(
          'async function __main__() { return 1; }\n__main__();',
          {},
          { signal: preAborted.signal },
        ),
      ).rejects.toThrow(SandboxTimeoutError);
    } finally {
      await pool.dispose();
    }
  }, 15_000);

  it('queues runs FIFO when all workers are busy without charging queue time against timeoutMs', async () => {
    const pool = new WorkerQuickJSSandbox({ poolSize: 1 });
    try {
      await pool.run('async function __main__() { return 0; }\n__main__();', {});

      // Run 1 holds the single worker for ~180ms; Run 2 has a 150ms execution timeoutMs.
      // If queue wait counted against Run 2's timeoutMs, Run 2 would time out before starting.
      const [r1, r2] = await Promise.all([
        pool.run(
          'async function __main__() { await sleep(); return "first"; }\n__main__();',
          { sleep: () => new Promise((r) => setTimeout(() => r(null), 180)) },
          { limits: { timeoutMs: 1_000, memoryMb: 32 } },
        ),
        pool.run(
          'async function __main__() { return "second"; }\n__main__();',
          {},
          { limits: { timeoutMs: 150, memoryMb: 32 } },
        ),
      ]);
      expect([r1, r2]).toEqual(['first', 'second']);

      // Aborting a queued waiter rejects it immediately without breaking the active run.
      const qAbort = new AbortController();
      const firstPromise = pool.run(
        'async function __main__() { await sleep(); return "active"; }\n__main__();',
        { sleep: () => new Promise((r) => setTimeout(() => r(null), 120)) },
      );
      const queuedPromise = pool.run(
        'async function __main__() { return "queued"; }\n__main__();',
        {},
        {
          signal: qAbort.signal,
        },
      );
      setTimeout(() => qAbort.abort(), 20);

      await expect(queuedPromise).rejects.toThrow(SandboxTimeoutError);
      expect(await firstPromise).toBe('active');
    } finally {
      await pool.dispose();
    }
  }, 15_000);

  it('reaps idle workers after idleTimeoutMs and terminates busy/queued work on dispose()', async () => {
    const shortIdle = new WorkerQuickJSSandbox({ poolSize: 1, idleTimeoutMs: 40 });
    expect(await shortIdle.run('async function __main__() { return 1; }\n__main__();', {})).toBe(1);
    // Let the idle reaper terminate the worker, then verify a subsequent run respawns cleanly.
    await new Promise((r) => setTimeout(r, 80));
    expect(await shortIdle.run('async function __main__() { return 2; }\n__main__();', {})).toBe(2);
    await shortIdle.dispose();

    const pool = new WorkerQuickJSSandbox({ poolSize: 2 });
    // Warm two workers so one stays idle while the other is busy during dispose().
    await Promise.all([
      pool.run('async function __main__() { await s(); return 0; }\n__main__();', {
        s: () => new Promise((r) => setTimeout(() => r(null), 20)),
      }),
      pool.run('async function __main__() { await s(); return 0; }\n__main__();', {
        s: () => new Promise((r) => setTimeout(() => r(null), 20)),
      }),
    ]);

    const busyPool = new WorkerQuickJSSandbox({ poolSize: 1 });
    await busyPool.run('async function __main__() { return 0; }\n__main__();', {});

    const busyAssertion = expect(
      busyPool.run('async function __main__() { return await never(); }\n__main__();', {
        never: () => new Promise(() => {}),
      }),
    ).rejects.toThrow(SandboxError);
    const queuedAssertion = expect(
      busyPool.run('async function __main__() { return 1; }\n__main__();', {}),
    ).rejects.toThrow(SandboxError);

    await new Promise((r) => setTimeout(r, 30));
    await pool.dispose();
    await busyPool.dispose();
    await busyPool.dispose(); // idempotent

    await Promise.all([busyAssertion, queuedAssertion]);
    await expect(
      busyPool.run('async function __main__() { return 1; }\n__main__();', {}),
    ).rejects.toThrow(/disposed/);
  }, 15_000);

  it('wires sandbox: "quickjs-worker" and checker: "in-process-worker" through createRuntime()', async () => {
    const add = defineTool({
      name: 'add',
      description: 'Add two numbers',
      input: z.object({ a: z.number(), b: z.number() }),
      output: z.number(),
      impl: async ({ a, b }) => a + b,
    });

    await using rt = createRuntime({
      tools: [add],
      checker: 'in-process-worker',
      sandbox: 'quickjs-worker',
    });

    const bad = await rt.execute("return await add({ a: 'nope', b: 2 });");
    expect(bad).toMatchObject({ ok: false, phase: 'check' });

    const ok = await rt.execute('return await add({ a: 20, b: 22 });');
    expect(ok).toMatchObject({ ok: true, value: 42, stats: { toolCalls: 1 } });
  }, 30_000);
});
