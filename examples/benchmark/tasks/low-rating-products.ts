import { z } from 'zod';
import type { Task } from './types';

/**
 * Products with at least one review rating <= 2.
 */
export const lowRatingProducts: Task = {
  id: 'low-rating-products',
  title: 'Products with low reviews',
  prompt:
    'For every product that has reviews, fetch them and find products with at least one rating <= 2. ' +
    'Submit productIds sorted by id and lowestRating (minimum rating found across those products). Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    lowestRating: z.number(),
  }),
  grade: (state, answer) => {
    const expected = Object.entries(state.reviews)
      .filter(([, reviews]) => reviews.some((r) => r.rating <= 2))
      .map(([id]) => id)
      .sort();
    const lowestRating = expected.length
      ? Math.min(...expected.flatMap((id) => state.reviews[id]!.map((r) => r.rating)))
      : 0;
    if (
      answer.productIds.length !== expected.length ||
      answer.productIds.some((id, i) => id !== expected[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected productIds ${JSON.stringify(expected)}, got ${JSON.stringify(answer.productIds)}`,
      };
    }
    if (answer.lowestRating !== lowestRating) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected lowestRating ${lowestRating}, got ${answer.lowestRating}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
