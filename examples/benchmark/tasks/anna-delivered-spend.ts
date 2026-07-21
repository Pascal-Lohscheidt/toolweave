import { z } from 'zod';
import type { Task } from './types';

/**
 * Anna's delivered orders: total spend and line-item count.
 */
export const annaDeliveredSpend: Task = {
  id: 'anna-delivered-spend',
  title: 'Anna delivered order spend',
  prompt:
    'Look up customer anna@example.com. List their orders with status "delivered". ' +
    'Submit totalEur (sum of delivered order totals) and itemCount (sum of item quantities across those orders). ' +
    'Call submit_answer.',
  answerSchema: z.object({
    totalEur: z.number(),
    itemCount: z.number(),
  }),
  grade: (_state, answer) => {
    const expectedTotal = 131;
    const expectedItems = 3;
    if (Math.abs(answer.totalEur - expectedTotal) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur ${expectedTotal}, got ${answer.totalEur}`,
      };
    }
    if (answer.itemCount !== expectedItems) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected itemCount ${expectedItems}, got ${answer.itemCount}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
