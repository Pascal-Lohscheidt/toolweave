import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * In-stock camping-tagged products: ids, total price, total weight.
 */
export const campingInStockBundle: Task = {
  id: 'camping-in-stock-bundle',
  title: 'In-stock camping bundle totals',
  prompt:
    'Find all products tagged "camping". For each, check inventory and keep in-stock items (total > 0). ' +
    'Submit productIds (sorted by id), totalEur (sum of prices), and totalWeightKg (sum of weights). Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    totalEur: z.number(),
    totalWeightKg: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = initialCatalog()
      .filter((p) => p.tags.includes('camping') && stockTotal(p.id, inv) > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
    const productIds = expected.map((p) => p.id);
    const totalEur = expected.reduce((s, p) => s + p.price, 0);
    const totalWeightKg = expected.reduce((s, p) => s + p.weightKg, 0);
    if (
      answer.productIds.length !== productIds.length ||
      answer.productIds.some((id, i) => id !== productIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected productIds ${JSON.stringify(productIds)}, got ${JSON.stringify(answer.productIds)}`,
      };
    }
    if (Math.abs(answer.totalEur - totalEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalEur ${totalEur}, got ${answer.totalEur}`,
      };
    }
    if (Math.abs(answer.totalWeightKg - totalWeightKg) > 0.001) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalWeightKg ${totalWeightKg}, got ${answer.totalWeightKg}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
