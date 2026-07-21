import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Look up gold customer, validate GOLD15, compute discounted price for Merino Hoodie.
 */
export const goldDiscountQuote: Task = {
  id: 'gold-discount-quote',
  title: 'Gold discount on Merino Hoodie',
  prompt:
    'Look up customer anna@example.com and confirm tier. Check discount code GOLD15. ' +
    'Get product p3 (Merino Hoodie) price and compute the EUR total after applying GOLD15 (single unit, no order). ' +
    'Submit customerTier, discountValid (boolean), and discountedEur. Call submit_answer.',
  answerSchema: z.object({
    customerTier: z.enum(['standard', 'gold']),
    discountValid: z.boolean(),
    discountedEur: z.number(),
  }),
  grade: (_state, answer) => {
    if (answer.customerTier !== 'gold') {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected customerTier gold, got ${answer.customerTier}`,
      };
    }
    if (!answer.discountValid) {
      return { pass: false, tag: 'wrong_answer', detail: 'expected discountValid true' };
    }
    const price = initialCatalog().find((p) => p.id === 'p3')!.price;
    const discountedEur = Math.round(price * 0.85 * 100) / 100;
    if (Math.abs(answer.discountedEur - discountedEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected discountedEur ${discountedEur}, got ${answer.discountedEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
