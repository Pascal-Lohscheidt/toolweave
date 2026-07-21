import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Sum p7 + p12 EUR prices and convert total to GBP.
 */
export const watchPanelGbp: Task = {
  id: 'watch-panel-gbp',
  title: 'GPS watch + solar panel in GBP',
  prompt:
    'Get products p7 (GPS Watch Terra) and p12 (Solar Charger 20W). Sum their EUR prices. ' +
    'Convert that total from EUR to GBP. Submit productIds (sorted by id), totalEur, and totalGbp. Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    totalEur: z.number(),
    totalGbp: z.number(),
  }),
  grade: (_state, answer) => {
    const productIds = ['p12', 'p7'];
    const totalEur = 249 + 65;
    const totalGbp = Math.round(totalEur * 0.85 * 100) / 100;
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
    if (Math.abs(answer.totalGbp - totalGbp) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalGbp ${totalGbp}, got ${answer.totalGbp}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
