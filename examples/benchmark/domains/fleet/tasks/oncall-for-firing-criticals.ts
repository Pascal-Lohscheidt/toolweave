import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialAlerts, initialOncall, initialServices, type FleetSnapshot } from '../tools';

/**
 * Fan-out + lookup: for each firing critical alert, resolve the affected
 * service's team and its primary on-call, then report the unique primaries.
 */
const answerSchema = z.object({
  primaryOncalls: z.array(z.string()),
  count: z.number(),
});

export const oncallForFiringCriticals: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'oncall-for-firing-criticals',
  title: 'On-call for firing critical alerts',
  prompt:
    'For every alert that is currently firing with critical severity, find the affected service, its ' +
    'team, and that team\'s primary on-call. Submit primaryOncalls (the unique primary names, sorted ' +
    'alphabetically) and count. ' +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const services = initialServices();
    const oncall = initialOncall();
    const primaries = new Set<string>();
    for (const alert of initialAlerts()) {
      if (alert.severity === 'critical' && alert.state === 'firing') {
        const team = services.find((s) => s.id === alert.service)!.team;
        primaries.add(oncall[team]!.primary);
      }
    }
    const expected = [...primaries].sort();
    if (
      answer.primaryOncalls.length !== expected.length ||
      answer.primaryOncalls.some((p, i) => p !== expected[i])
    ) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected primaryOncalls ${JSON.stringify(expected)}, got ${JSON.stringify(answer.primaryOncalls)}`,
      };
    }
    if (answer.count !== expected.length) {
      return { pass: false, tag: 'wrong_answer', detail: `expected count ${expected.length}, got ${answer.count}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
