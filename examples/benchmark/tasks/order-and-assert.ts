import { z } from 'zod';
import type { Task } from './types';

/**
 * Look up Anna, place an order for one Camp Stove Mini with SUMMER10,
 * and report orderId + discounted total. Assert order exists in state.
 */
export const orderAndAssert: Task = {
  id: 'order-and-assert',
  title: 'Create discounted order for Anna',
  prompt:
    'Look up customer anna@example.com. Place an order for 1× product p11 (Camp Stove Mini) ' +
    'using discount code SUMMER10. Submit orderId, totalEur (after discount), and customerId. ' +
    'Call submit_answer when done.',
  answerSchema: z.object({
    orderId: z.string(),
    totalEur: z.number(),
    customerId: z.string(),
  }),
  grade: (state, answer) => {
    if (answer.customerId !== 'c1') {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected customerId c1, got ${answer.customerId}`,
      };
    }
    // 39 * 0.9 = 35.1
    const expectedTotal = 35.1;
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
        detail: `order ${answer.orderId} not found in shop state`,
      };
    }
    if (order.customerId !== 'c1' || order.items.length !== 1 || order.items[0].productId !== 'p11') {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `order contents mismatch: ${JSON.stringify(order)}`,
      };
    }
    if (Math.abs(order.total - expectedTotal) > 0.01) {
      return {
        pass: false,
        tag: 'state_mismatch',
        detail: `order.total ${order.total} !== ${expectedTotal}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
