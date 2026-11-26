import { HumanMessage, AIMessage, isBaseMessage } from '@langchain/core/messages';
import type { BaseMessage } from '@langchain/core/messages';
import { buildClassicAgent, type ClassicAgentBundle } from './agents/classic';
import { buildCodeModeAgent, type CodeModeAgentBundle } from './agents/code-mode';
import {
  buildSuiteResult,
  type Arm,
  type SuiteResult,
  type TrialResult,
} from './metrics';
import { ALL_TASKS, getTask, type Task } from './tasks';
import type { FailureTag } from './tasks/types';
import { shopDomain } from './domains/shop';
import type { Domain } from './domains/types';

export type AgentBundle = ClassicAgentBundle | CodeModeAgentBundle;

const DEFAULT_RECURSION_LIMIT = 40;

export interface RunTrialOptions {
  task: Task;
  arm: Arm;
  trial: number;
  bundle: AgentBundle;
  recursionLimit?: number;
}

function asMessages(raw: unknown): BaseMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((m): m is BaseMessage => isBaseMessage(m));
}

function countToolCalls(messages: BaseMessage[]): number {
  let n = 0;
  for (const m of messages) {
    if (AIMessage.isInstance(m) && Array.isArray(m.tool_calls)) {
      n += m.tool_calls.length;
    }
  }
  return n;
}

function countTurns(messages: BaseMessage[]): number {
  return messages.filter((m) => AIMessage.isInstance(m)).length;
}

function sumTokens(messages: BaseMessage[]): { in: number; out: number } {
  let tokensIn = 0;
  let tokensOut = 0;
  for (const m of messages) {
    const meta = (m as { usage_metadata?: { input_tokens?: number; output_tokens?: number } })
      .usage_metadata;
    if (meta?.input_tokens) tokensIn += meta.input_tokens;
    if (meta?.output_tokens) tokensOut += meta.output_tokens;
    const rm = (
      m as {
        response_metadata?: { usage?: { prompt_tokens?: number; completion_tokens?: number } };
      }
    ).response_metadata;
    if (rm?.usage?.prompt_tokens) tokensIn += rm.usage.prompt_tokens;
    if (rm?.usage?.completion_tokens) tokensOut += rm.usage.completion_tokens;
  }
  return { in: tokensIn, out: tokensOut };
}

function resetBundle(bundle: AgentBundle): void {
  bundle.world.reset();
  bundle.answerBox.answer = undefined;
  bundle.answerBox.submitted = false;
  if (bundle.arm === 'code-mode') {
    bundle.runtime.resetRepairs();
  }
}

export async function runTrial(opts: RunTrialOptions): Promise<TrialResult> {
  const { task, arm, trial, bundle } = opts;
  resetBundle(bundle);

  const started = Date.now();
  let messages: BaseMessage[] = [];
  let agentError: string | undefined;

  try {
    const result = await bundle.agent.invoke(
      { messages: [new HumanMessage(task.prompt)] },
      { recursionLimit: opts.recursionLimit ?? DEFAULT_RECURSION_LIMIT },
    );
    messages = asMessages(result.messages);
  } catch (err) {
    agentError = err instanceof Error ? err.message : String(err);
    const hitLimit =
      /recursion|GRAPH_RECURSION|limit/i.test(agentError) ||
      agentError.includes('Recursion limit');
    const tag: FailureTag = hitLimit ? 'step_limit' : 'agent_error';
    return {
      taskId: task.id,
      arm,
      trial,
      pass: false,
      tag,
      detail: agentError,
      turns: countTurns(messages),
      toolCalls: countToolCalls(messages),
      hostCalls: bundle.world.hostCalls,
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - started,
      callLog: bundle.world.getCallLog(),
    };
  }

  const latencyMs = Date.now() - started;
  const tokens = sumTokens(messages);
  const hostCalls = bundle.world.hostCalls;
  const callLog = bundle.world.getCallLog();
  const turns = countTurns(messages);
  const toolCalls = countToolCalls(messages);

  if (!bundle.answerBox.submitted) {
    return {
      taskId: task.id,
      arm,
      trial,
      pass: false,
      tag: 'no_submit',
      detail: 'Agent did not call submit_answer',
      turns,
      toolCalls,
      hostCalls,
      tokensIn: tokens.in,
      tokensOut: tokens.out,
      latencyMs,
      callLog,
    };
  }

  const parsed = task.answerSchema.safeParse(bundle.answerBox.answer);
  if (!parsed.success) {
    return {
      taskId: task.id,
      arm,
      trial,
      pass: false,
      tag: 'schema_invalid',
      detail: parsed.error.message,
      turns,
      toolCalls,
      hostCalls,
      tokensIn: tokens.in,
      tokensOut: tokens.out,
      latencyMs,
      submittedAnswer: bundle.answerBox.answer,
      callLog,
    };
  }

  const grade = task.grade(bundle.world.snapshot(), parsed.data);
  return {
    taskId: task.id,
    arm,
    trial,
    pass: grade.pass,
    tag: grade.tag,
    detail: grade.detail,
    turns,
    toolCalls,
    hostCalls,
    tokensIn: tokens.in,
    tokensOut: tokens.out,
    latencyMs,
    submittedAnswer: parsed.data,
    callLog,
  };
}

export interface RunSuiteOptions {
  domain?: Domain;
  tasks?: Task[];
  arms?: Arm[];
  k?: number;
  temperature?: number;
  model?: string;
  recursionLimit?: number;
  onTrial?: (result: TrialResult) => void;
}

export async function runSuite(opts: RunSuiteOptions = {}): Promise<SuiteResult> {
  const domain = opts.domain ?? shopDomain;
  const tasks = opts.tasks ?? domain.tasks;
  const arms = opts.arms ?? (['classic', 'code-mode'] as Arm[]);
  const k = opts.k ?? 3;
  const trials: TrialResult[] = [];

  const bundles = new Map<Arm, AgentBundle>();
  try {
    for (const arm of arms) {
      bundles.set(
        arm,
        arm === 'classic'
          ? await buildClassicAgent({ domain, temperature: opts.temperature, model: opts.model })
          : await buildCodeModeAgent({ domain, temperature: opts.temperature, model: opts.model }),
      );
    }

    for (const task of tasks) {
      for (const arm of arms) {
        const bundle = bundles.get(arm)!;
        for (let trial = 0; trial < k; trial++) {
          const result = await runTrial({
            task,
            arm,
            trial,
            bundle,
            recursionLimit: opts.recursionLimit,
          });
          trials.push(result);
          opts.onTrial?.(result);
        }
      }
    }
  } finally {
    for (const bundle of bundles.values()) {
      await bundle.dispose();
    }
  }

  return buildSuiteResult(trials, k, opts.model ?? process.env.BENCH_MODEL, domain.id);
}

export async function runSingleTask(opts: {
  taskId: string;
  arm: Arm;
  domain?: Domain;
  k?: number;
  temperature?: number;
  model?: string;
  recursionLimit?: number;
  onTrial?: (result: TrialResult) => void;
}): Promise<SuiteResult> {
  const domain = opts.domain ?? shopDomain;
  const task = domain.tasks.find((t) => t.id === opts.taskId);
  if (!task) throw new Error(`Unknown task id in domain ${domain.id}: ${opts.taskId}`);
  return runSuite({
    domain,
    tasks: [task],
    arms: [opts.arm],
    k: opts.k ?? 3,
    temperature: opts.temperature,
    model: opts.model,
    recursionLimit: opts.recursionLimit,
    onTrial: opts.onTrial,
  });
}

// Re-export for notebooks
export { ALL_TASKS, getTask };
export type { Task };
export type { SuiteResult, TrialResult, Arm };
