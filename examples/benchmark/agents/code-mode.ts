import { createReactAgent } from '@langchain/langgraph/prebuilt';
import type { ToolweaveRuntime } from 'toolweave';
import { asLangGraphTool } from 'toolweave/adapters/langgraph';
import type { BenchWorld, Domain } from '../domains/types';
import { pickModel } from '../model';
import { createAnswerBox, createSubmitAnswerTool, type AnswerBox } from '../submit-answer';

export interface CodeModeAgentBundle {
  arm: 'code-mode';
  agent: ReturnType<typeof createReactAgent>;
  world: BenchWorld;
  runtime: ToolweaveRuntime;
  answerBox: AnswerBox;
  dispose: () => Promise<void>;
}

export async function buildCodeModeAgent(opts: {
  domain: Domain;
  temperature?: number;
  model?: string;
}): Promise<CodeModeAgentBundle> {
  const world = opts.domain.makeWorld();
  const answerBox = createAnswerBox();
  const runtime = world.createRuntime();
  const llm = await pickModel({ temperature: opts.temperature, model: opts.model });
  const agent = createReactAgent({
    llm,
    tools: [asLangGraphTool(runtime), createSubmitAnswerTool(answerBox)],
    prompt: opts.domain.codeModePrompt,
  });
  return {
    arm: 'code-mode',
    agent,
    world,
    runtime,
    answerBox,
    dispose: async () => {
      await runtime.dispose();
    },
  };
}
