import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import {
  COHORT_SIGNUP_END,
  COHORT_START,
  refRetention7d,
  RETAIN_END,
  RETAIN_START,
  type WarehouseSnapshot,
} from '../tools';

const answerSchema = z.object({
  cohortSize: z.number(),
  retained: z.number(),
  rate: z.number(),
});

/** Cohort retention: signup-window join against next-week activity. */
export const retention7day: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'retention-7day',
  title: '7-day cohort retention',
  prompt:
    `The cohort is users whose signupTs is in [${COHORT_START}, ${COHORT_SIGNUP_END}) (epoch ms). ` +
    `A cohort user is RETAINED if they have at least one event with ts in [${RETAIN_START}, ` +
    `${RETAIN_END}). Submit { cohortSize, retained, rate } where rate = retained / cohortSize ` +
    'rounded to 4 decimals. Page through all users and all events first. Call submit_answer.',
  answerSchema,
  grade: (_state, answer) => {
    const e = refRetention7d();
    if (answer.cohortSize !== e.cohortSize) {
      return { pass: false, tag: 'wrong_answer', detail: `expected cohortSize ${e.cohortSize}, got ${answer.cohortSize}` };
    }
    if (answer.retained !== e.retained) {
      return { pass: false, tag: 'wrong_answer', detail: `expected retained ${e.retained}, got ${answer.retained}` };
    }
    if (Math.abs(answer.rate - e.rate) > 1e-6) {
      return { pass: false, tag: 'wrong_answer', detail: `expected rate ${e.rate}, got ${answer.rate}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
