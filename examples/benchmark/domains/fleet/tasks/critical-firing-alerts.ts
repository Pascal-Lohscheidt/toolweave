import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialAlerts, type FleetSnapshot } from '../tools';

/** Filter alerts down to the critical ones that are currently firing. */
const answerSchema = z.object({
  alertIds: z.array(z.string()),
  count: z.number(),
});

export const criticalFiringAlerts: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'critical-firing-alerts',
  title: 'Critical firing alerts',
  prompt:
    'List all alerts that are currently firing with critical severity. ' +
    'Submit alertIds (sorted ascending by id) and count. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const expected = initialAlerts()
      .filter((a) => a.severity === 'critical' && a.state === 'firing')
      .map((a) => a.id)
      .sort();
    if (
      answer.alertIds.length !== expected.length ||
      answer.alertIds.some((id, i) => id !== expected[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected alertIds ${JSON.stringify(expected)}, got ${JSON.stringify(answer.alertIds)}`,
      };
    }
    if (answer.count !== expected.length) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${expected.length}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
