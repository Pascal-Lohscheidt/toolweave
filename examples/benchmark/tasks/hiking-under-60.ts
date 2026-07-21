import { z } from 'zod';
import { initialCatalog, initialInventory, stockTotal } from '../tools';
import type { Task } from './types';

/**
 * Hiking-tagged products under €60 that are in stock; fan-out inventory per candidate.
 */
export const hikingUnder60: Task = {
  id: 'hiking-under-60',
  title: 'In-stock hiking gear under €60',
  prompt:
    'Search for products tagged "hiking" priced at most 60 EUR. For each candidate, verify inventory (stock > 0). ' +
    'Submit productIds sorted by price ascending and count (number of matching products). Call submit_answer.',
  answerSchema: z.object({
    productIds: z.array(z.string()),
    count: z.number(),
  }),
  grade: (_state, answer) => {
    const inv = initialInventory();
    const expected = initialCatalog()
      .filter((p) => p.tags.includes('hiking') && p.price <= 60 && stockTotal(p.id, inv) > 0)
      .sort((a, b) => a.price - b.price);
    const expectedIds = expected.map((p) => p.id);
    if (
      answer.productIds.length !== expectedIds.length ||
      answer.productIds.some((id, i) => id !== expectedIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected productIds ${JSON.stringify(expectedIds)}, got ${JSON.stringify(answer.productIds)}`,
      };
    }
    if (answer.count !== expectedIds.length) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected count ${expectedIds.length}, got ${answer.count}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
