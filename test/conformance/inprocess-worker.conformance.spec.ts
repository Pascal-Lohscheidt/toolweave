import { describe, expect, it } from 'vitest';
import { WorkerInProcessChecker } from '../../src/checker/inprocess-worker';
import { runCheckerConformance } from './checker-conformance';

runCheckerConformance('in-process-worker', () => new WorkerInProcessChecker());

describe('WorkerInProcessChecker lifecycle', () => {
  it('cancels in-flight checks on dispose() and rejects subsequent calls', async () => {
    const checker = new WorkerInProcessChecker();
    const inFlight = expect(
      checker.check('return 1;', 'declare function f(): Promise<void>;'),
    ).rejects.toThrow(/disposed/);
    await checker.dispose();
    await inFlight;
    await expect(checker.check('return 1;', '')).rejects.toThrow(/disposed/);
  }, 20_000);
});
