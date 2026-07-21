import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * Merino-tagged products that are in stock.
 */
export const merinoInStock: Task = {
  id: 'merino-in-stock',
  title: 'In-stock merino products',
  prompt:
    'Search for products tagged "merino". For each, verify inventory (stock > 0). ' +
    'Submit productIds sorted by id and totalEur (sum of their prices). Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    totalEur: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = initialCatalog()
      .filter((p) => p.tags.includes('merino') && stockTotal(p.id, inv) > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
    const expectedIds = expected.map((p) => p.id);
    const totalEur = expected.reduce((s, p) => s + p.price, 0);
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
    if (Math.abs(answer.totalEur - totalEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur ${totalEur}, got ${answer.totalEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
