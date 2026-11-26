import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refDistinctActiveUsers, WINDOW_END, WINDOW_START, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({ count: z.number() });

/** Pagination + dedup: distinct users with a 'view' in a time window. */
export const distinctActiveUsers: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'distinct-active-users',
  title: 'Distinct active users in window',
  prompt:
    "Count the DISTINCT userIds that have at least one 'view' event with ts in " +
    `[${WINDOW_START}, ${WINDOW_END}) (epoch ms; lower bound inclusive, upper exclusive). ` +
    'Page through the events with the cursor until nextCursor is absent — do not answer from a ' +
    'sample. Submit { count }. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const expected = refDistinctActiveUsers();
    if (answer.count !== expected) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${expected}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
