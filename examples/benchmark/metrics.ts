import type { FailureTag } from './tasks/types';

export type Arm = 'classic' | 'code-mode';

export interface TrialResult {
  taskId: string;
  arm: Arm;
  trial: number;
  pass: boolean;
  tag: FailureTag;
  detail?: string;
  turns: number;
  toolCalls: number;
  hostCalls: number;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  submittedAnswer?: unknown;
  callLog: string[];
}

export interface TaskArmAggregate {
  taskId: string;
  arm: Arm;
  trials: number;
  passAt1: number;
  passAtK: number;
  passHatK: boolean;
  medianTurns: number;
  medianToolCalls: number;
  medianHostCalls: number;
  medianTokens: number;
  medianLatencyMs: number;
}

export interface SuiteDelta {
  passRateDelta: number;
  medianTurnsDelta: number;
  medianTokensDelta: number;
  medianHostCallsDelta: number;
}

export interface SuiteResult {
  model?: string;
  /** Domain this suite ran against (e.g. 'shop', 'fleet'). */
  domain?: string;
  /** ISO timestamp of when the suite was built. */
  timestamp: string;
  k: number;
  trials: TrialResult[];
  aggregates: TaskArmAggregate[];
  delta: SuiteDelta;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export function aggregateTrials(trials: TrialResult[], k: number): TaskArmAggregate[] {
  const keys = new Map<string, TrialResult[]>();
  for (const t of trials) {
    const key = `${t.taskId}::${t.arm}`;
    const list = keys.get(key) ?? [];
    list.push(t);
    keys.set(key, list);
  }
  const out: TaskArmAggregate[] = [];
  for (const [, group] of keys) {
    const sorted = [...group].sort((a, b) => a.trial - b.trial);
    const passes = sorted.map((t) => t.pass);
    const passCount = passes.filter(Boolean).length;
    out.push({
      taskId: sorted[0]!.taskId,
      arm: sorted[0]!.arm,
      trials: sorted.length,
      passAt1: passes[0] ? 1 : 0,
      passAtK: passCount / sorted.length,
      passHatK: passes.length >= k && passes.every(Boolean),
      medianTurns: median(sorted.map((t) => t.turns)),
      medianToolCalls: median(sorted.map((t) => t.toolCalls)),
      medianHostCalls: median(sorted.map((t) => t.hostCalls)),
      medianTokens: median(sorted.map((t) => t.tokensIn + t.tokensOut)),
      medianLatencyMs: median(sorted.map((t) => t.latencyMs)),
    });
  }
  return out.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.arm.localeCompare(b.arm));
}

export function computeDelta(aggregates: TaskArmAggregate[]): SuiteDelta {
  const classic = aggregates.filter((a) => a.arm === 'classic');
  const code = aggregates.filter((a) => a.arm === 'code-mode');
  const avg = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((s, n) => s + n, 0) / xs.length);
  return {
    passRateDelta: avg(code.map((a) => a.passAtK)) - avg(classic.map((a) => a.passAtK)),
    medianTurnsDelta: avg(code.map((a) => a.medianTurns)) - avg(classic.map((a) => a.medianTurns)),
    medianTokensDelta:
      avg(code.map((a) => a.medianTokens)) - avg(classic.map((a) => a.medianTokens)),
    medianHostCallsDelta:
      avg(code.map((a) => a.medianHostCalls)) - avg(classic.map((a) => a.medianHostCalls)),
  };
}

export function buildSuiteResult(
  trials: TrialResult[],
  k: number,
  model?: string,
  domain?: string,
): SuiteResult {
  const aggregates = aggregateTrials(trials, k);
  return {
    model,
    domain,
    timestamp: new Date().toISOString(),
    k,
    trials,
    aggregates,
    delta: computeDelta(aggregates),
  };
}
