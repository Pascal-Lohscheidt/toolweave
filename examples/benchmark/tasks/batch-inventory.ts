import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * Batch inventory for all nutrition products; report which are OOS and total units in stock.
 * Code-mode can Promise.all; classic must serial-call.
 */
export const batchInventory: Task = {
  id: 'batch-inventory',
  title: 'Batch nutrition inventory',
  prompt:
    'For every nutrition-category product, fetch inventory. Submit outOfStockIds (product ids with total 0, sorted ascending by id) ' +
    'and inStockUnits (sum of total units across all nutrition products). Call submit_answer.',
  answerSchema: z.object({
    outOfStockIds: z.array(z.string()),
    inStockUnits: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const nutrition = initialCatalog().filter((p) => p.category === 'nutrition');
    const outOfStockIds = nutrition
      .filter((p) => stockTotal(p.id, inv) === 0)
      .map((p) => p.id)
      .sort();
    const inStockUnits = nutrition.reduce((s, p) => s + stockTotal(p.id, inv), 0);
    if (
      answer.outOfStockIds.length !== outOfStockIds.length ||
      answer.outOfStockIds.some((id, i) => id !== outOfStockIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected outOfStockIds ${JSON.stringify(outOfStockIds)}, got ${JSON.stringify(answer.outOfStockIds)}`,
      };
    }
    if (answer.inStockUnits !== inStockUnits) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected inStockUnits ${inStockUnits}, got ${answer.inStockUnits}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
