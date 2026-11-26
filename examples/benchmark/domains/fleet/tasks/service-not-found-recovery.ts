import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { breachesSlo, initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/**
 * Error recovery: a bad getService call fails first; the agent must recover and
 * then answer a normal fan-out over high-tier services.
 */
const answerSchema = z.object({
  serviceIds: z.array(z.string()),
  count: z.number(),
});

export const serviceNotFoundRecovery: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'service-not-found-recovery',
  title: 'Recover from bad service id, then audit high tier',
  prompt:
    'First call getService with id "svc-nope" (it will fail — recover and continue). ' +
    'Then, among high-tier services only, report those breaching their SLO (error rate above SLO ' +
    'error rate OR p99 above SLO p99). Submit serviceIds (sorted ascending by id) and count. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const expected = initialServices()
      .filter((s) => s.tier === 'high' && breachesSlo(s, metrics[s.id]!))
      .map((s) => s.id)
      .sort();
    if (
      answer.serviceIds.length !== expected.length ||
      answer.serviceIds.some((id, i) => id !== expected[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected serviceIds ${JSON.stringify(expected)}, got ${JSON.stringify(answer.serviceIds)}`,
      };
    }
    if (answer.count !== expected.length) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${expected.length}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
