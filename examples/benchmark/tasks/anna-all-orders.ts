import { z } from 'zod';
import type { Task } from './types';

/**
 * Anna's full order history: spend and order count across all statuses.
 */
export const annaAllOrders: Task = {
  id: 'anna-all-orders',
  title: 'Anna full order history',
  prompt:
    'Look up anna@example.com. List all their orders (any status). ' +
    'Submit totalSpendEur (sum of order totals) and orderCount. Call submit_answer.',
  answerSchema: z.object({
    totalSpendEur: z.number(),
    orderCount: z.number(),
  }),
  grade: (_state, answer) => {
    const expectedSpend = 176;
    const expectedCount = 2;
    if (Math.abs(answer.totalSpendEur - expectedSpend) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalSpendEur ${expectedSpend}, got ${answer.totalSpendEur}`,
      };
    }
    if (answer.orderCount !== expectedCount) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected orderCount ${expectedCount}, got ${answer.orderCount}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
