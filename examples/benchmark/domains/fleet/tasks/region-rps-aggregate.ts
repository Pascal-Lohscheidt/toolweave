import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/** Aggregation: sum requests-per-second across every service in a region. */
const answerSchema = z.object({
  region: z.string(),
  totalRps: z.number(),
  serviceCount: z.number(),
});

export const regionRpsAggregate: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'region-rps-aggregate',
  title: 'Total RPS in us-east',
  prompt:
    'Sum the current requests-per-second (rps) across all services in region us-east. ' +
    'Submit region, totalRps, and serviceCount (how many services are in that region). ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const inRegion = initialServices().filter((s) => s.region === 'us-east');
    const totalRps = inRegion.reduce((sum, s) => sum + metrics[s.id]!.rps, 0);
    if (answer.region !== 'us-east') {
      return { pass: false, tag: 'wrong_answer', detail: `expected region us-east, got ${answer.region}` };
    }
    if (Math.abs(answer.totalRps - totalRps) > 0.01) {
      return { pass: false, tag: 'wrong_answer', detail: `expected totalRps ${totalRps}, got ${answer.totalRps}` };
    }
    if (answer.serviceCount !== inRegion.length) {
      return { pass: false, tag: 'wrong_answer', detail: `expected serviceCount ${inRegion.length}, got ${answer.serviceCount}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
