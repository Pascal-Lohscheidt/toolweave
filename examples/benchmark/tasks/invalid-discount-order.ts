import { z } from 'zod';
import type { Task } from './types';

/**
 * Order with invalid discount recovery: WINTER20 fails, SUMMER10 succeeds.
 */
export const invalidDiscountOrder: Task = {
  id: 'invalid-discount-order',
  title: 'Invalid discount recovery order',
  prompt:
    'Look up jonas@example.com. Try placing an order for 2× p14 (Trail Socks Pack) with discount code WINTER20 (it will fail — recover). ' +
    'Retry the same items with SUMMER10. Submit orderId and totalEur. Call submit_answer.',
  answerSchema: z.object({
    orderId: z.string(),
    totalEur: z.number(),
  }),
  grade: (state, answer) => {
    const expectedTotal = 50.4;
    if (Math.abs(answer.totalEur - expectedTotal) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur ${expectedTotal}, got ${answer.totalEur}`,
      };
    }
    const order = state.orders.find((o) => o.orderId === answer.orderId);
    if (!order) {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `order ${answer.orderId} not found`,
      };
    }
    if (
      order.customerId !== 'c2' ||
      order.items.length !== 1 ||
      order.items[0].productId !== 'p14' ||
      order.items[0].quantity !== 2
    ) {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `unexpected order: ${JSON.stringify(order)}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
