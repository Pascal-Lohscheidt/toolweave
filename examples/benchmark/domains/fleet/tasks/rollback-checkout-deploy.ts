import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { type FleetSnapshot } from '../tools';

/**
 * Mutation-with-assert: roll back svc-checkout's latest deploy and verify the
 * deploy is marked rolled_back in the backend.
 */
const answerSchema = z.object({
  deployId: z.string(),
  version: z.string(),
});

export const rollbackCheckoutDeploy: Task<FleetSnapshot, typeof answerSchema> = {
  id: 'rollback-checkout-deploy',
  title: 'Roll back checkout deploy',
  prompt:
    'svc-checkout is breaching its SLO after its latest deploy. Trigger a rollback for svc-checkout. ' +
    'Submit deployId and version of the deploy that was rolled back. ' +
    'Use tools — do not guess from memory. Call submit_answer when done.',
  answerSchema,
  grade: (state, answer) => {
    // d2 (v2.4.0) is checkout's latest successful deploy.
    if (answer.deployId !== 'd2') {
      return { pass: false, tag: 'wrong_answer', detail: `expected deployId d2, got ${answer.deployId}` };
    }
    if (answer.version !== 'v2.4.0') {
      return { pass: false, tag: 'wrong_answer', detail: `expected version v2.4.0, got ${answer.version}` };
    }
    const deploy = state.deploys.find((d) => d.id === 'd2');
    if (!deploy) {
      return { pass: false, tag: 'state_mismatch', detail: 'deploy d2 not found in fleet state' };
    }
    if (deploy.status !== 'rolled_back') {
      return { pass: false, tag: 'state_mismatch', detail: `deploy d2 status is ${deploy.status}, expected rolled_back` };
    }
    return { pass: true, tag: 'ok' };
  },
};
