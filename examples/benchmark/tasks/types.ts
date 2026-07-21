import type { z } from 'zod';
import type { ShopSnapshot } from '../tools';

export type FailureTag =
  | 'no_submit'
  | 'schema_invalid'
  | 'wrong_answer'
  | 'state_mismatch'
  | 'agent_error'
  | 'step_limit'
  | 'ok';

export interface GradeResult {
  pass: boolean;
  tag: FailureTag;
  detail?: string;
}

export interface Task<T extends z.ZodType = z.ZodType> {
  id: string;
  title: string;
  /** User prompt shown to the agent. */
  prompt: string;
  /** Structured answer the agent must submit via submit_answer. */
  answerSchema: T;
  grade: (state: ShopSnapshot, answer: z.infer<T>) => GradeResult;
}
