import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Heaviest outdoor product; express shipping quote to France.
 */
export const heaviestOutdoorExpressFr: Task = {
  id: 'heaviest-outdoor-express-fr',
  title: 'Heaviest outdoor express to FR',
  prompt:
    'Among outdoor-category products, find the one with the highest weightKg (fetch details if needed). ' +
    'Get an express shipping quote to country FR for that product weight. ' +
    'Submit productId, weightKg, and shippingEur. Call submit_answer.',
  answerSchema: z.object({
    productId: z.string(),
    weightKg: z.number(),
    shippingEur: z.number(),
  }),
  grade: (_state, answer) => {
    const heaviest = initialCatalog()
      .filter((p) => p.category === 'outdoor')
      .reduce((best, p) => (p.weightKg > best.weightKg ? p : best));
    const shippingEur = Math.round((7 + heaviest.weightKg * 1.5) * 2.2 * 100) / 100;
    if (answer.productId !== heaviest.id) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected productId ${heaviest.id}, got ${answer.productId}`,
      };
    }
    if (Math.abs(answer.weightKg - heaviest.weightKg) > 0.001) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected weightKg ${heaviest.weightKg}, got ${answer.weightKg}`,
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
