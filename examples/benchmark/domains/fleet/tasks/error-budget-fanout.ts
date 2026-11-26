import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/**
 * Fan-out + numeric: compute error budget remaining for every critical-tier
 * service and report the one with the least budget left.
 */
const answerSchema = z.object({
  serviceId: z.string(),
  remainingPct: z.number(),
});

export const errorBudgetFanout: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'error-budget-fanout',
  title: 'Lowest error budget (critical tier)',
  prompt:
    'For every critical-tier service, compute its error budget remaining as a percentage. ' +
    'Report the service with the LOWEST remaining budget and its value. ' +
    'Submit serviceId and remainingPct. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const budget = (id: string, sloErrorRatePct: number) =>
      Math.max(0, Math.round((1 - metrics[id]!.errorRatePct / sloErrorRatePct) * 100 * 100) / 100);
    const critical = initialServices().filter((s) => s.tier === 'critical');
    const lowest = critical.reduce((best, s) =>
      budget(s.id, s.sloErrorRatePct) < budget(best.id, best.sloErrorRatePct) ? s : best,
    );
    const expectedPct = budget(lowest.id, lowest.sloErrorRatePct);
    if (answer.serviceId !== lowest.id) {
      return { pass: false, tag: 'wrong_answer', detail: `expected serviceId ${lowest.id}, got ${answer.serviceId}` };
    }
    if (Math.abs(answer.remainingPct - expectedPct) > 0.01) {
      return { pass: false, tag: 'wrong_answer', detail: `expected remainingPct ${expectedPct}, got ${answer.remainingPct}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
