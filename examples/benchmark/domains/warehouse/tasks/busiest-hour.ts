import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refBusiestHour, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({
  hour: z.number(),
  count: z.number(),
});

/** Group-by + argmax: bucket views by UTC hour-of-day. */
export const busiestHour: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'busiest-hour',
  title: 'Busiest view hour (UTC)',
  prompt:
    "Bucket every 'view' event by UTC hour-of-day (0–23), computed as " +
    'floor((ts mod 86400000) / 3600000). Return { hour, count } for the hour with the most views ' +
    '(ties broken by the smaller hour). Page through every view event first. Call submit_answer.',
  answerSchema,
  grade: (_state, answer) => {
    const e = refBusiestHour();
    if (answer.hour !== e.hour) {
      return { pass: false, tag: 'wrong_answer', detail: `expected hour ${e.hour}, got ${answer.hour}` };
    }
    if (answer.count !== e.count) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${e.count}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
