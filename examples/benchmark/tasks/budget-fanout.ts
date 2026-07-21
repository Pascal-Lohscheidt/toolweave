import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * Among hiking-tagged products that are in stock, pick the three cheapest
 * and report ids + combined price. Forces per-product inventory fan-out.
 */
export const budgetFanout: Task = {
  id: 'budget-fanout',
  title: 'Cheapest in-stock hiking trio',
  prompt:
    'Consider products tagged "hiking". For each, check inventory. Keep only those with total stock > 0. ' +
    'From that set, pick the three cheapest by EUR price. Submit productIds sorted by price ascending ' +
    'and totalEur as the sum of those three prices. Call submit_answer with the result.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    totalEur: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = initialCatalog()
      .filter((p) => p.tags.includes('hiking') && stockTotal(p.id, inv) > 0)
      .sort((a, b) => a.price - b.price)
      .slice(0, 3);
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
