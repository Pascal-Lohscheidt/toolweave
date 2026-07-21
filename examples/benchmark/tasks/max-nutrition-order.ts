import { z } from 'zod';
import type { Task } from './types';

/**
 * Jonas orders one of each in-stock nutrition product.
 */
export const maxNutritionOrder: Task = {
  id: 'max-nutrition-order',
  title: 'Jonas one-of-each nutrition order',
  prompt:
    'Look up jonas@example.com. Find all nutrition-category products with stock > 0 (check inventory for each). ' +
    'Place one order with quantity 1 for every such product. Submit orderId and totalEur. Call submit_answer.',
  answerSchema: z.object({
    orderId: z.string(),
    totalEur: z.number(),
  }),
  grade: (state, answer) => {
    const expectedTotal = 46;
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
    if (order.customerId !== 'c2' || order.items.length !== 3) {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `unexpected order: ${JSON.stringify(order)}`,
      };
    }
    const ids = order.items.map((i) => i.productId).sort();
    if (ids.join(',') !== 'p15,p8,p9') {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `expected items p8,p9,p15 got ${ids.join(',')}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
