import { z } from 'zod';
import type { Task } from './types';

/**
 * Audit all three discount codes; report valid ones and max percent.
 */
export const validDiscountAudit: Task = {
  id: 'valid-discount-audit',
  title: 'Discount code audit',
  prompt:
    'Check discount codes SUMMER10, GOLD15, and WINTER20. ' +
    'Submit validCodes (codes that are valid, sorted alphabetically) and maxPercent (highest percent among valid codes, or 0 if none). ' +
    'Call submit_answer.',
  answerSchema: z.object({
    validCodes: z.array(z.string()),
    maxPercent: z.number(),
  }),
  grade: (_state, answer) => {
    const expectedCodes = ['GOLD15', 'SUMMER10'];
    const expectedMax = 15;
    if (
      answer.validCodes.length !== expectedCodes.length ||
      answer.validCodes.some((c, i) => c !== expectedCodes[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected validCodes ${JSON.stringify(expectedCodes)}, got ${JSON.stringify(answer.validCodes)}`,
      };
    }
    if (answer.maxPercent !== expectedMax) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected maxPercent ${expectedMax}, got ${answer.maxPercent}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
