import type { z } from 'zod';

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

/**
 * A benchmark task. `TState` is the domain's snapshot type passed to `grade`
 * (the shop's `ShopSnapshot`, the fleet's `FleetSnapshot`, …). It defaults to
 * `any` — not `unknown` — on purpose: existing task files annotate `: Task`
 * with an untyped `grade`, and `any` in the state position keeps them
 * compiling AND stays assignable to `Task[]` across domains (a `Task<unknown>`
 * registry would reject them, since `grade`'s parameter is contravariant).
 */
export interface Task<TState = any, T extends z.ZodType = z.ZodType> {
  id: string;
  title: string;
  /** User prompt shown to the agent. */
  prompt: string;
  /** Structured answer the agent must submit via submit_answer. */
  answerSchema: T;
  grade: (state: TState, answer: z.infer<T>) => GradeResult;
}
