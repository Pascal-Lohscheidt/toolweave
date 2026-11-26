import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialMetrics, initialServices, type FleetSnapshot } from '../tools';

/** Argmax lookup: the service with the highest current CPU utilization. */
const answerSchema = z.object({
  serviceId: z.string(),
  cpuPct: z.number(),
});

export const highestCpuService: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'highest-cpu-service',
  title: 'Highest CPU service',
  prompt:
    'Which service currently has the highest CPU utilization, and what is it? ' +
    'Submit serviceId and cpuPct. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const metrics = initialMetrics();
    const top = initialServices().reduce((best, s) =>
      metrics[s.id]!.cpuPct > metrics[best.id]!.cpuPct ? s : best,
    );
    const topCpu = metrics[top.id]!.cpuPct;
    if (answer.serviceId !== top.id) {
      return { pass: false, tag: 'wrong_answer', detail: `expected serviceId ${top.id}, got ${answer.serviceId}` };
    }
    if (Math.abs(answer.cpuPct - topCpu) > 0.01) {
      return { pass: false, tag: 'wrong_answer', detail: `expected cpuPct ${topCpu}, got ${answer.cpuPct}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
