import { z } from 'zod';
import type { Task } from './types';

/**
 * Express minus standard shipping for GPS Watch to Austria.
 */
export const expressStandardDelta: Task = {
  id: 'express-standard-delta',
  title: 'Express vs standard shipping delta',
  prompt:
    'Get product p7 (GPS Watch Terra) weightKg. Request standard and express shipping quotes to country AT for that weight. ' +
    'Submit weightKg, standardEur, expressEur, and deltaEur (express minus standard). Call submit_answer.',
  answerSchema: z.object({
    weightKg: z.number(),
    standardEur: z.number(),
    expressEur: z.number(),
    deltaEur: z.number(),
  }),
  grade: (_state, answer) => {
    const weightKg = 0.06;
    const standardEur = Math.round((6 + weightKg * 1.5) * 100) / 100;
    const expressEur = Math.round(standardEur * 2.2 * 100) / 100;
    const deltaEur = Math.round((expressEur - standardEur) * 100) / 100;
    if (Math.abs(answer.weightKg - weightKg) > 0.001) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected weightKg ${weightKg}, got ${answer.weightKg}`,
      };
    }
    if (Math.abs(answer.standardEur - standardEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected standardEur ${standardEur}, got ${answer.standardEur}`,
      };
    }
    if (Math.abs(answer.expressEur - expressEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected expressEur ${expressEur}, got ${answer.expressEur}`,
      };
    }
    if (Math.abs(answer.deltaEur - deltaEur) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected deltaEur ${deltaEur}, got ${answer.deltaEur}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
