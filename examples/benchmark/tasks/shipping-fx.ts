import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Shipping quote for a parcel of all ultralight outdoor items to AT express,
 * plus convert that shipping cost to USD.
 */
export const shippingFx: Task = {
  id: 'shipping-fx',
  title: 'Ultralight parcel shipping in USD',
  prompt:
    'Find all outdoor products tagged "ultralight". Sum their weightKg. ' +
    'Get an express shipping quote to country AT for that total weight. ' +
    'Convert the shipping cost from EUR to USD. ' +
    'Submit productIds (sorted by id), weightKg, shippingEur, shippingUsd. Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    weightKg: z.number(),
    shippingEur: z.number(),
    shippingUsd: z.number(),
  }),
  grade: (_state, answer) => {
    const items = initialCatalog()
      .filter((p) => p.category === 'outdoor' && p.tags.includes('ultralight'))
      .sort((a, b) => a.id.localeCompare(b.id));
    const productIds = items.map((p) => p.id);
    const weightKg = items.reduce((s, p) => s + p.weightKg, 0);
    // base AT 6 + weight * 1.5, express * 2.2
    const shippingEur = Math.round((6 + weightKg * 1.5) * 2.2 * 100) / 100;
    const shippingUsd = Math.round(shippingEur * 1.08 * 100) / 100;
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
    if (Math.abs(answer.shippingUsd - shippingUsd) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected shippingUsd ${shippingUsd}, got ${answer.shippingUsd}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
