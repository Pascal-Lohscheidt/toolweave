import { z } from 'zod';
import type { Task } from './types';

/**
 * Products whose average review rating is at least 4.0.
 */
export const highRatedProducts: Task = {
  id: 'high-rated-products',
  title: 'Products averaging 4+ stars',
  prompt:
    'For every product that has at least one review, fetch reviews and compute the average rating. ' +
    'Keep products with average rating >= 4.0. Submit productIds sorted by id and count. Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    count: z.number(),
  }),
  grade: (state, answer) => {
    const expected = Object.entries(state.reviews)
      .filter(([, reviews]) => reviews.length > 0)
      .filter(([, reviews]) => {
        const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
        return avg >= 4.0;
      })
      .map(([id]) => id)
      .sort();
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
    if (answer.count !== expected.length) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected count ${expected.length}, got ${answer.count}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
