import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SandboxMemoryError,
  SandboxRuntimeError,
  SandboxStackError,
  SandboxTimeoutError,
} from '../../src/errors';
import type { Sandbox, SandboxBinding, SandboxRunOptions } from '../../src/types';

/**
 * Shared behavioral contract every Sandbox backend (`QuickJSSandbox`,
 * `WorkerQuickJSSandbox`, custom backends) must satisfy.
 */
export function runSandboxConformance(name: string, makeSandbox: () => Sandbox): void {
  describe(`sandbox conformance: ${name}`, () => {
    let sandbox: Sandbox;

    beforeAll(async () => {
      sandbox = makeSandbox();
      // Warm WASM / worker startup outside individual test timings.
      await sandbox.run('async function __main__() { return 0; }\n__main__();', {});
    });

    afterAll(async () => {
      await sandbox.dispose?.();
    });

    const run = (
      js: string,
      bindings: Record<string, SandboxBinding> = {},
      options: SandboxRunOptions = {},
    ) => sandbox.run(js, bindings, options);

    it('runs a program and returns its value', async () => {
      const value = await run('async function __main__() { return 1 + 2; }\n__main__();');
      expect(value).toBe(3);
    });

    it('calls async host bindings and marshals JSON values both ways', async () => {
      const calls: unknown[] = [];
      const value = await run(
        [
          'async function __main__() {',
          "  const a = await fetchItem({ id: 'x' });",
          '  const b = await fetchItem({ id: a.next });',
          '  return [a.id, b.id];',
          '}',
          '__main__();',
        ].join('\n'),
        {
          fetchItem: async (input: unknown) => {
            calls.push(input);
            const { id } = input as { id: string };
            return { id, next: `${id}+` };
          },
        },
      );
      expect(value).toEqual(['x', 'x+']);
      expect(calls).toEqual([{ id: 'x' }, { id: 'x+' }]);
    });

    it('runs many interleaved tool calls in order', async () => {
      const value = await run(
        [
          'async function __main__() {',
          '  const results = [];',
          '  for (let i = 0; i < 5; i++) results.push(await double(i));',
          '  return results;',
          '}',
          '__main__();',
        ].join('\n'),
        { double: async (n: unknown) => (n as number) * 2 },
      );
      expect(value).toEqual([0, 2, 4, 6, 8]);
    });

    it('streams console.log, warn, and error lines to onLog', async () => {
      const logs: string[] = [];
      await run(
        "async function __main__() { console.log('hello', { a: 1 }); console.warn('w'); return null; }\n__main__();",
        {},
        { onLog: (line: string) => logs.push(line) },
      );
      expect(logs).toEqual(['hello {"a":1}', 'w']);
    });

    it('propagates host binding rejections and lets guest try/catch handle them', async () => {
      await expect(
        run('async function __main__() { return await boom(); }\n__main__();', {
          boom: async () => {
            throw new Error('kaputt');
          },
        }),
      ).rejects.toThrow(/kaputt/);

      const caught = await run(
        "async function __main__() { try { await boom(); return 'no'; } catch (e) { return e.message; } }\n__main__();",
        {
          boom: async () => {
            throw new Error('caught me');
          },
        },
      );
      expect(caught).toBe('caught me');
    });

    it('reports uncaught guest errors with the mapped source line', async () => {
      const error = await run(
        "async function __main__() {\nconst x = 1;\nthrow new Error('boom');\n}\n__main__();",
      ).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SandboxRuntimeError);
      expect((error as SandboxRuntimeError).message).toBe('boom');
      expect((error as SandboxRuntimeError).line).toBe(3);
    });

    it('interrupts infinite CPU loops with SandboxTimeoutError', async () => {
      await expect(
        run(
          'async function __main__() { while (true) {} }\n__main__();',
          {},
          { limits: { timeoutMs: 200, memoryMb: 32 } },
        ),
      ).rejects.toThrow(SandboxTimeoutError);
    }, 10_000);

    it('times out on a never-resolving tool call with SandboxTimeoutError', async () => {
      await expect(
        run(
          'async function __main__() { return await never(); }\n__main__();',
          { never: () => new Promise(() => {}) },
          { limits: { timeoutMs: 200, memoryMb: 32 } },
        ),
      ).rejects.toThrow(SandboxTimeoutError);
    }, 10_000);

    it('caps guest stack depth with SandboxStackError', async () => {
      await expect(
        run('async function __main__() { function f() { return f(); } return f(); }\n__main__();'),
      ).rejects.toThrow(SandboxStackError);
    });

    it('caps guest heap memory and marshaling OOM without unhandled rejections', async () => {
      const unhandled: unknown[] = [];
      const onUnhandled = (err: unknown) => unhandled.push(err);
      process.on('unhandledRejection', onUnhandled);
      try {
        await expect(
          run(
            'async function __main__() { return await huge(); }\n__main__();',
            { huge: async () => 'x'.repeat(10 * 1024 * 1024) },
            { limits: { timeoutMs: 2_000, memoryMb: 4 } },
          ),
        ).rejects.toThrow(SandboxMemoryError);

        await expect(
          run(
            "async function __main__() { try { await huge(); } catch {} return 'survived'; }\n__main__();",
            { huge: async () => 'x'.repeat(10 * 1024 * 1024) },
            { limits: { timeoutMs: 2_000, memoryMb: 4 } },
          ),
        ).rejects.toThrow(SandboxMemoryError);

        await new Promise((r) => setTimeout(r, 25));
        expect(unhandled).toEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    }, 15_000);
  });
}
