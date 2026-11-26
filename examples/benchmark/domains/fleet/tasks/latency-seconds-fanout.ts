import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/**
 * Fan-out + unit conversion: find services breaching their latency SLO, convert
 * each p99 to seconds, and sum them.
 */
const answerSchema = z.object({
  serviceIds: z.array(z.string()),
  totalP99Seconds: z.number(),
});

export const latencySecondsFanout: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'latency-seconds-fanout',
  title: 'Latency breachers in seconds',
  prompt:
    'For every service whose p99 latency exceeds its SLO p99, convert that p99 from milliseconds to ' +
    'seconds. Submit serviceIds (those services, sorted ascending by id) and totalP99Seconds ' +
    '(sum of their p99 values in seconds). ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const breaching = initialServices()
      .filter((s) => metrics[s.id]!.p99Ms > s.sloP99Ms)
      .sort((a, b) => a.id.localeCompare(b.id));
    const expectedIds = breaching.map((s) => s.id);
    const expectedTotal = breaching.reduce((sum, s) => sum + metrics[s.id]!.p99Ms / 1000, 0);
    if (
      answer.serviceIds.length !== expectedIds.length ||
      answer.serviceIds.some((id, i) => id !== expectedIds[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected serviceIds ${JSON.stringify(expectedIds)}, got ${JSON.stringify(answer.serviceIds)}`,
      };
    }
    if (Math.abs(answer.totalP99Seconds - expectedTotal) > 0.01) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected totalP99Seconds ${expectedTotal}, got ${answer.totalP99Seconds}`,
      };
    }
    return { pass: true, tag: 'ok' };
  },
};
