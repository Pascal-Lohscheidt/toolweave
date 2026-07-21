import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * In-stock bestsellers sorted by price descending.
 */
export const bestsellerStockPrices: Task = {
  id: 'bestseller-stock-prices',
  title: 'In-stock bestsellers by price',
  prompt:
    'Find all products tagged "bestseller". For each, check inventory and keep in-stock items. ' +
    'Submit productIds sorted by price descending (highest first) and topPriceEur (price of the first id). Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    topPriceEur: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = initialCatalog()
      .filter((p) => p.tags.includes('bestseller') && stockTotal(p.id, inv) > 0)
      .sort((a, b) => b.price - a.price);
    const expectedIds = expected.map((p) => p.id);
    const topPriceEur = expected[0]?.price ?? 0;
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
    if (Math.abs(answer.topPriceEur - topPriceEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected topPriceEur ${topPriceEur}, got ${answer.topPriceEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
