import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * List outdoor products under €100, sorted by price ascending,
 * and report their ids plus the sum of prices.
 */
export const filterAggregate: Task = {
  id: 'filter-aggregate',
  title: 'Filter outdoor under €100 and sum prices',
  prompt:
    'Find all outdoor-category products priced at most 100 EUR. Sort them by price ascending. ' +
    'Submit productIds (in that order) and totalEur (sum of their EUR prices). ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    totalEur: z.number(),
  }),
  grade: (_state, answer) => {
    const expected = initialCatalog()
      .filter((p) => p.category === 'outdoor' && p.price <= 100)
      .sort((a, b) => a.price - b.price);
    const expectedIds = expected.map((p) => p.id);
    const expectedTotal = expected.reduce((s, p) => s + p.price, 0);
    if (
      answer.productIds.length !== expectedIds.length ||
      answer.productIds.some((id, i) => id !== expectedIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected productIds ${JSON.stringify(expectedIds)}, got ${JSON.stringify(answer.productIds)}`,
      };
    }
    if (Math.abs(answer.totalEur - expectedTotal) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur ${expectedTotal}, got ${answer.totalEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
