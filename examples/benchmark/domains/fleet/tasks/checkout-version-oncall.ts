import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { initialDeploys, initialOncall, initialServices, type FleetSnapshot } from '../tools';

/** Cross-tool lookup: live version of a service + the primary on-call for its team. */
const answerSchema = z.object({
  version: z.string(),
  primaryOncall: z.string(),
});

export const checkoutVersionOncall: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'checkout-version-oncall',
  title: 'Checkout live version + on-call',
  prompt:
    'What version is currently live for svc-checkout (its most recent successful deploy) and who is ' +
    "the primary on-call for that service's team? Submit version and primaryOncall. " +
    'Use tools — do not guess from memory. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const latest = initialDeploys()
      .filter((d) => d.service === 'svc-checkout' && d.status === 'success')
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]!;
    const team = initialServices().find((s) => s.id === 'svc-checkout')!.team;
    const primary = initialOncall()[team]!.primary;
    if (answer.version !== latest.version) {
      return { pass: false, tag: 'wrong_answer', detail: `expected version ${latest.version}, got ${answer.version}` };
    }
    if (answer.primaryOncall !== primary) {
      return { pass: false, tag: 'wrong_answer', detail: `expected primaryOncall ${primary}, got ${answer.primaryOncall}` };
    }
    return { pass: true, tag: 'ok' };
  },
};
