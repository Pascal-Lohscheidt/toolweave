import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refP95SessionMs, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({ p95Ms: z.number() });

/** Exact percentile over raw durations — classic mode eyeballs this and misses. */
export const p95SessionMs: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'p95-session-ms',
  title: 'p95 session duration (ms)',
  prompt:
    "Across ALL 'session' events, compute the p95 of props.durationMs using the nearest-rank " +
    'method: collect every durationMs, sort ascending, let rank = ceil(0.95 × N), and return the ' +
    'value at that 1-based rank. Page through every session event first. Submit { p95Ms }. ' +
    'Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const expected = refP95SessionMs();
    if (answer.p95Ms !== expected) {
      return { pass: false, tag: 'wrong_answer', detail: `expected p95Ms ${expected}, got ${answer.p95Ms}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
