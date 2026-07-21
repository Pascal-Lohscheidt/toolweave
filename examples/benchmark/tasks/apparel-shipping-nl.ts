import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * In-stock apparel parcel: sum weight, standard shipping quote to NL.
 */
export const apparelShippingNl: Task = {
  id: 'apparel-shipping-nl',
  title: 'In-stock apparel shipping to NL',
  prompt:
    'Find all apparel-category products. For each, check inventory and keep only those with total stock > 0. ' +
    'Sum their weightKg. Get a standard shipping quote to country NL for that total weight. ' +
    'Submit inStockIds (sorted by id), weightKg, and shippingEur. Call submit_answer.',
  answerSchema: z.object({
    inStockIds: z.array(z.string()),
    weightKg: z.number(),
    shippingEur: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const inStock = initialCatalog()
      .filter((p) => p.category === 'apparel' && stockTotal(p.id, inv) > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
    const inStockIds = inStock.map((p) => p.id);
    const weightKg = inStock.reduce((s, p) => s + p.weightKg, 0);
    const shippingEur = Math.round((6 + weightKg * 1.5) * 100) / 100;
    if (
      answer.inStockIds.length !== inStockIds.length ||
      answer.inStockIds.some((id, i) => id !== inStockIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected inStockIds ${JSON.stringify(inStockIds)}, got ${JSON.stringify(answer.inStockIds)}`,
      };
    }
    if (Math.abs(answer.weightKg - weightKg) > 0.001) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected weightKg ${weightKg}, got ${answer.weightKg}`,
      };
    }
    if (Math.abs(answer.shippingEur - shippingEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected shippingEur ${shippingEur}, got ${answer.shippingEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
