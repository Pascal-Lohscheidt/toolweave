import type { AnyTool, ToolweaveRuntime } from 'toolweave';
import type { Task } from '../tasks/types';

/**
 * The world contract the harness and both agent arms rely on. `ShopWorld` and
 * `FleetWorld` implement it structurally: state can be reset between trials,
 * snapshotted for graders, and every host tool call is counted for the
 * efficiency metrics.
 */
export interface BenchWorld<TState = unknown> {
  reset(): void;
  snapshot(): TState;
  hostCalls: number;
  getCallLog(): string[];
  createTools(): AnyTool[];
  createRuntime(): ToolweaveRuntime;
}

/**
 * A benchmark domain: a world factory, its task suite, and the two arm prompts.
 * The harness stays domain-neutral by taking one of these.
 */
export interface Domain {
  id: string;
  makeWorld: () => BenchWorld;
  tasks: Task[];
  classicPrompt: string;
  codeModePrompt: string;
}
