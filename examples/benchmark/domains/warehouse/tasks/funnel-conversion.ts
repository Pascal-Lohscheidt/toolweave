import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refFunnel, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({
  viewers: z.number(),
  converted: z.number(),
  rate: z.number(),
});

/** Ordered per-user funnel: view → add_to_cart → purchase, each strictly later. */
export const funnelConversion: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'funnel-conversion',
  title: 'View→cart→purchase funnel',
  prompt:
    'For each user, sort their events by ts. A user CONVERTS if, scanning in time order, you can ' +
    "find a 'view', then later an 'add_to_cart', then later a 'purchase' (a standard ordered " +
    "funnel — each step strictly after the previous). Among users with at least one 'view' event " +
    '(the viewers), submit { viewers, converted, rate } where rate = converted / viewers rounded ' +
    'to 4 decimals. Page through every event first. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const e = refFunnel();
    if (answer.viewers !== e.viewers) {
      return { pass: false, tag: 'wrong_answer', detail: `expected viewers ${e.viewers}, got ${answer.viewers}` };
    }
    if (answer.converted !== e.converted) {
      return { pass: false, tag: 'wrong_answer', detail: `expected converted ${e.converted}, got ${answer.converted}` };
    }
    if (Math.abs(answer.rate - e.rate) > 1e-6) {
      return { pass: false, tag: 'wrong_answer', detail: `expected rate ${e.rate}, got ${answer.rate}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
