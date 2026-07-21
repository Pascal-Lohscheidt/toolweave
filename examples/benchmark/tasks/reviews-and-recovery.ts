import { z } from 'zod';
import { initialCatalog } from '../tools';
import type { Task } from './types';

/**
 * Average review rating for bestsellers that have reviews; skip products with none.
 * Also handle a deliberate bad id attempt before continuing (error recovery).
 */
export const reviewsAndRecovery: Task = {
  id: 'reviews-and-recovery',
  title: 'Bestseller ratings with bad-id recovery',
  prompt:
    'First try getProduct with id "p999" (it will fail — recover and continue). ' +
    'Then for every product tagged "bestseller", fetch reviews. ' +
    'Submit ratedProductIds (bestsellers that have at least one review, sorted by id) ' +
    'and averageRating (mean of all review ratings across those products, rounded to 2 decimals). ' +
    'Call submit_answer.',
  answerSchema: z.object({
    ratedProductIds: z.array(z.string()),
    averageRating: z.number(),
  }),
  grade: (state, answer) => {
    const bestsellers = initialCatalog().filter((p) => p.tags.includes('bestseller'));
    const rated = bestsellers
      .filter((p) => (state.reviews[p.id]?.length ?? 0) > 0)
      .map((p) => p.id)
      .sort();
    const allRatings = rated.flatMap((id) => state.reviews[id]!.map((r) => r.rating));
    const avg = Math.round((allRatings.reduce((s, n) => s + n, 0) / allRatings.length) * 100) / 100;
    if (
      answer.ratedProductIds.length !== rated.length ||
      answer.ratedProductIds.some((id, i) => id !== rated[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected ratedProductIds ${JSON.stringify(rated)}, got ${JSON.stringify(answer.ratedProductIds)}`,
      };
    }
    if (Math.abs(answer.averageRating - avg) > 0.011) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected averageRating ${avg}, got ${answer.averageRating}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
