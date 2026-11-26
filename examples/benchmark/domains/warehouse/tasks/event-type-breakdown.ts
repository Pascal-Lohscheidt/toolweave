import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refEventTypeBreakdown, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({
  counts: z.record(z.string(), z.number()),
  total: z.number(),
});

/**
 * Full-scan group-by with an error-recovery preamble — forces paging the ENTIRE
 * event log (maximal context cost for classic mode).
 */
export const eventTypeBreakdown: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'event-type-breakdown',
  title: 'Event counts by type',
  prompt:
    "First call listEvents with type 'nope' (it will fail — recover and continue). Then tally the " +
    'total number of events of each type across the ENTIRE log. Submit { counts, total } where ' +
    'counts maps each event type to its number of events and total is the grand total. Page ' +
    'through every event. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const e = refEventTypeBreakdown();
    if (answer.total !== e.total) {
      return { pass: false, tag: 'wrong_answer', detail: `expected total ${e.total}, got ${answer.total}` };
    }
    const keys = new Set([...Object.keys(e.counts), ...Object.keys(answer.counts)]);
    for (const k of keys) {
      if ((answer.counts[k] ?? 0) !== (e.counts[k] ?? 0)) {
        return {
          pass: false,
          tag: 'wrong_answer',
          detail: `count for ${k}: expected ${e.counts[k] ?? 0}, got ${answer.counts[k] ?? 0}`,
        };
      }
    }
    return { pass: true, tag: 'ok' };
  },
};
