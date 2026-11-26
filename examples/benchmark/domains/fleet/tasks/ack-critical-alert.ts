import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { type FleetSnapshot } from '../tools';

/**
 * Mutation-with-assert: acknowledge the critical firing alert for svc-inventory
 * and verify the alert's state changed in the backend.
 */
const answerSchema = z.object({
  alertId: z.string(),
  newState: z.string(),
});

export const ackCriticalAlert: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'ack-critical-alert',
  title: 'Acknowledge inventory critical alert',
  prompt:
    'svc-inventory has a critical alert that is currently firing. Acknowledge it. ' +
    'Submit alertId and newState (its state after acknowledging). ' +
    'Use tools — do not guess from memory. Call submit_answer when done.',
  answerSchema,
  grade: (state, answer) => {
    // a4 is svc-inventory's critical firing alert.
    if (answer.alertId !== 'a4') {
      return { pass: false, tag: 'wrong_answer', detail: `expected alertId a4, got ${answer.alertId}` };
    }
    if (answer.newState !== 'acked') {
      return { pass: false, tag: 'wrong_answer', detail: `expected newState acked, got ${answer.newState}` };
    }
    const alert = state.alerts.find((a) => a.id === 'a4');
    if (!alert) {
      return { pass: false, tag: 'state_mismatch', detail: 'alert a4 not found in fleet state' };
    }
    if (alert.state !== 'acked') {
      return { pass: false, tag: 'state_mismatch', detail: `alert a4 state is ${alert.state}, expected acked` };
    }
    return { pass: true, tag: 'ok' };
  },
};
