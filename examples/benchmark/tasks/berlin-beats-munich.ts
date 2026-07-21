import { z } from 'zod';
import { initialInventory } from '../tools';
import type { Task } from './types';

/**
 * Count products where Berlin warehouse stock exceeds Munich.
 */
export const berlinBeatsMunich: Task = {
  id: 'berlin-beats-munich',
  title: 'Berlin beats Munich inventory',
  prompt:
    'For every product in the catalog, fetch inventory and compare berlin vs munich warehouse counts. ' +
    'Count products where berlin stock is strictly greater than munich stock. ' +
    'Submit productIds (those products, sorted by id) and count. Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    count: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = Object.keys(inv)
      .filter((id) => (inv[id]?.berlin ?? 0) > (inv[id]?.munich ?? 0))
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
