import { afterAll, describe, expect, it } from 'vitest';
import type { QuickJSSyncVariant } from 'quickjs-emscripten-core';
import debugVariant from '@jitl/quickjs-singlefile-mjs-debug-sync';
import { SandboxMemoryError, SandboxRuntimeError, SandboxTimeoutError } from '../src/errors';
import { QuickJSSandbox } from '../src/sandbox/quickjs';
import { WorkerQuickJSSandbox } from '../src/sandbox/quickjs-worker';
import type { Sandbox } from '../src/types';

// The debug wasm build asserts on leaked handles and GC objects at dispose
// time, so simply completing each scenario without an abort IS the assertion.
function runLeakSuite(label: string, makeSandbox: () => Sandbox): void {
  describe(`handle-leak checks (${label}, debug variant)`, () => {
    const sandbox = makeSandbox();
    afterAll(async () => {
      await sandbox.dispose?.();
    });

    it('leaks nothing on the success path', async () => {
      const value = await sandbox.run(
        'async function __main__() { return await add({ a: 1, b: 2 }); }\n__main__();',
        {
          add: async (input: unknown) =>
            (input as { a: number; b: number }).a + (input as { a: number; b: number }).b,
        },
      );
      expect(value).toBe(3);
    });

    it('leaks nothing on the guest-error path', async () => {
      await expect(
        sandbox.run("async function __main__() { throw new Error('x'); }\n__main__();", {}),
      ).rejects.toThrow(SandboxRuntimeError);
    });

    it('leaks nothing on the timeout path with a pending tool call', async () => {
      await expect(
        sandbox.run(
          'async function __main__() { return await never(); }\n__main__();',
          { never: () => new Promise(() => {}) },
          { limits: { timeoutMs: 150, memoryMb: 64 } },
        ),
      ).rejects.toThrow(SandboxTimeoutError);
    }, 10_000);

    it('leaks nothing when marshaling a tool return value hits guest OOM', async () => {
      await expect(
        sandbox.run(
          'async function __main__() { return await huge(); }\n__main__();',
          { huge: async () => 'x'.repeat(10 * 1024 * 1024) },
          { limits: { timeoutMs: 2_000, memoryMb: 4 } },
        ),
      ).rejects.toThrow(SandboxMemoryError);
    }, 10_000);

    it('leaks nothing across repeated runs', async () => {
      for (let i = 0; i < 5; i++) {
        const value = await sandbox.run(
          `async function __main__() { return ${i}; }\n__main__();`,
          {},
        );
        expect(value).toBe(i);
      }
    });
  });
}

runLeakSuite(
  'QuickJSSandbox',
  () => new QuickJSSandbox({ variant: debugVariant as QuickJSSyncVariant }),
);
runLeakSuite(
  'WorkerQuickJSSandbox',
  () =>
    new WorkerQuickJSSandbox({
      poolSize: 1,
      variantSpecifier: '@jitl/quickjs-singlefile-mjs-debug-sync',
    }),
);
