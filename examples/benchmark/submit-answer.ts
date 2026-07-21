import { tool } from '@langchain/core/tools';
import { z } from 'zod';

/**
 * Shared exit ramp for both arms. The harness reads `box.answer` after the
 * agent finishes; graders never parse free-text assistant messages.
 */
export interface AnswerBox {
  answer: unknown | undefined;
  submitted: boolean;
}

export function createAnswerBox(): AnswerBox {
  return { answer: undefined, submitted: false };
}

export function createSubmitAnswerTool(box: AnswerBox) {
  return tool(
    async (input: { answer: Record<string, unknown> }) => {
      box.answer = input.answer;
      box.submitted = true;
      return 'Answer submitted. You are done — do not call more tools.';
    },
    {
      name: 'submit_answer',
      description:
        'Submit the final structured answer for this task. Call exactly once when you have the result. ' +
        'Pass the answer object matching the fields requested in the user message.',
      schema: z.object({
        answer: z
          .record(z.string(), z.unknown())
          .describe('Final answer object with the fields requested in the task'),
      }),
    },
  );
}
