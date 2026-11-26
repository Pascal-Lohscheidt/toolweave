import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { breachesSlo, initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/**
 * Fan out over every service, fetch metrics + SLO, and report the services
 * breaching either their error-rate or latency SLO.
 */
const answerSchema = z.object({
  serviceIds: z.array(z.string()),
  count: z.number(),
});

export const sloBreachFanout: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'slo-breach-fanout',
  title: 'Services breaching SLO',
  prompt:
    'For every service in the fleet, fetch its current metrics and its SLO. A service is breaching ' +
    'if its error rate exceeds its SLO error rate OR its p99 latency exceeds its SLO p99. ' +
    'Submit serviceIds (breaching services, sorted ascending by id) and count. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const expected = initialServices()
      .filter((s) => breachesSlo(s, metrics[s.id]!))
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
