import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Anna's delivered order o100: item weight, DE shipping, convert to CHF.
 */
export const deliveredShippingChf: Task = {
  id: 'delivered-shipping-chf',
  title: 'Delivered order shipping in CHF',
  prompt:
    'Look up anna@example.com and find their delivered order. For each line item, get product weightKg and compute total parcel weight. ' +
    'Get standard shipping to country DE for that weight. Convert shipping cost from EUR to CHF. ' +
    'Submit orderId, weightKg, shippingEur, and shippingChf. Call submit_answer.',
  answerSchema: z.object({
    orderId: z.string(),
    weightKg: z.number(),
    shippingEur: z.number(),
    shippingChf: z.number(),
  }),
  grade: (_state, answer) => {
    const catalog = initialCatalog();
    const byId = Object.fromEntries(catalog.map((p) => [p.id, p]));
    const weightKg = 1 * byId.p1!.weightKg + 2 * byId.p8!.weightKg;
    const shippingEur = Math.round((4 + weightKg * 1.5) * 100) / 100;
    const shippingChf = Math.round(shippingEur * 0.94 * 100) / 100;
    if (answer.orderId !== 'o100') {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected orderId o100, got ${answer.orderId}`,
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
    if (Math.abs(answer.shippingChf - shippingChf) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected shippingChf ${shippingChf}, got ${answer.shippingChf}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
