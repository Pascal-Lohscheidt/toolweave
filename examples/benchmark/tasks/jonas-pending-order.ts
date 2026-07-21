import { z } from 'zod';
import type { Task } from './types';

/**
 * Jonas Weber's pending order details.
 */
export const jonasPendingOrder: Task = {
  id: 'jonas-pending-order',
  title: 'Jonas pending order lookup',
  prompt:
    'Look up customer jonas@example.com. List their orders with status "pending". ' +
    'Submit orderId and totalEur for the pending order (there is exactly one). Call submit_answer.',
  answerSchema: z.object({
    orderId: z.string(),
    totalEur: z.number(),
  }),
  grade: (_state, answer) => {
    if (answer.orderId !== 'o102') {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected orderId o102, got ${answer.orderId}`,
      };
    }
    if (Math.abs(answer.totalEur - 189) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur 189, got ${answer.totalEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
