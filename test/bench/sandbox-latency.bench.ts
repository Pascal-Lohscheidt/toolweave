/**
 * Warm execution latency per sandbox backend. Run with `pnpm bench`.
 */
import { afterAll, type BenchRegistration, describe, test } from 'vitest';
import { QuickJSSandbox } from '../../src/sandbox/quickjs';
import { WorkerQuickJSSandbox } from '../../src/sandbox/quickjs-worker';

const PURE_JS =
  'async function __main__() { let s = 0; for (let i = 0; i < 100; i++) s += i; return s; }\n__main__();';
const TOOL_JS = 'async function __main__() { return await add({ a: 20, b: 22 }); }\n__main__();';
const BINDINGS = {
  add: async (input: unknown) => {
    const { a, b } = input as { a: number; b: number };
    return a + b;
  },
};

const inThread = new QuickJSSandbox();
const workerPool = new WorkerQuickJSSandbox({ poolSize: 2 });

await inThread.run(TOOL_JS, BINDINGS);
await workerPool.run(TOOL_JS, BINDINGS);
afterAll(() => workerPool.dispose());

describe('warm sandbox latency', () => {
  test('pure compute program', async ({ bench }) => {
    const entries: BenchRegistration<string>[] = [
      bench('quickjs (in-thread) / pure compute', async () => {
        await inThread.run(PURE_JS, {});
      }),
      bench('quickjs-worker / pure compute', async () => {
        await workerPool.run(PURE_JS, {});
      }),
    ];
    await bench.compare(...entries);
  });

  test('program with 1 async host tool call', async ({ bench }) => {
    const entries: BenchRegistration<string>[] = [
      bench('quickjs (in-thread) / 1 tool call', async () => {
        await inThread.run(TOOL_JS, BINDINGS);
      }),
      bench('quickjs-worker / 1 tool call', async () => {
        await workerPool.run(TOOL_JS, BINDINGS);
      }),
    ];
    await bench.compare(...entries);
  });
});
