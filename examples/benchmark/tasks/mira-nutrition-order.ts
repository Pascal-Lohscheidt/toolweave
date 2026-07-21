import { z } from 'zod';
import type { Task } from './types';

/**
 * Place a multi-line nutrition order for Mira and assert state.
 */
export const miraNutritionOrder: Task = {
  id: 'mira-nutrition-order',
  title: 'Mira nutrition bundle order',
  prompt:
    'Look up customer mira@example.com. Place an order for 2× p8 (Energy Bar Box) and 1× p15 (Protein Trail Mix). ' +
    'Submit orderId, customerId, and totalEur. Call submit_answer.',
  answerSchema: z.object({
    orderId: z.string(),
    customerId: z.string(),
    totalEur: z.number(),
  }),
  grade: (state, answer) => {
    if (answer.customerId !== 'c3') {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected customerId c3, got ${answer.customerId}`,
      };
    }
    const expectedTotal = 53;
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
    if (order.customerId !== 'c3' || order.items.length !== 2) {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `unexpected order: ${JSON.stringify(order)}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
