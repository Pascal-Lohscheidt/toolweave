import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refDuplicateCharges, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({
  orderIds: z.array(z.string()),
  count: z.number(),
});

/** Windowed self-join over orders: same user + amount within 60s. */
export const duplicateCharges: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'duplicate-charges',
  title: 'Suspected duplicate charges',
  prompt:
    "Among 'completed' orders, an order is a SUSPECTED DUPLICATE if there exists another " +
    "'completed' order with the same userId and the same amountCents whose ts is within 60000 ms " +
    '(inclusive absolute difference) and a different id. Submit { orderIds, count } where orderIds ' +
    'is the ascending (default string sort) list of all such orders and count is its length. Page ' +
    'through all completed orders first. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const expected = refDuplicateCharges();
    if (
      answer.orderIds.length !== expected.orderIds.length ||
      answer.orderIds.some((id, i) => id !== expected.orderIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected orderIds ${JSON.stringify(expected.orderIds)}, got ${JSON.stringify(answer.orderIds)}`,
      };
    }
    if (answer.count !== expected.count) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${expected.count}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
