import { createReactAgent } from '@langchain/langgraph/prebuilt';
import type { ToolweaveRuntime } from 'toolweave';
import { asLangGraphTool } from 'toolweave/adapters/langgraph';
import { pickModel } from '../model';
import { createAnswerBox, createSubmitAnswerTool, type AnswerBox } from '../submit-answer';
import { ShopWorld } from '../tools';

const CODE_MODE_PROMPT =
  'You are the assistant of a small outdoor shop. Answer every data question by writing a ' +
  'TypeScript program for the execute_typescript tool. Always fetch data through the ' +
  'declared tool functions — never answer from memory or hardcode data. ' +
  'Compose loops, filters, and Promise.all inside one program when useful. ' +
  'When building multi-line strings, use template literals. ' +
  'After execute_typescript returns the data you need, call submit_answer exactly once with the ' +
  'structured answer object. Do not put the final answer only in chat text.';

export interface CodeModeAgentBundle {
  arm: 'code-mode';
  agent: ReturnType<typeof createReactAgent>;
  world: ShopWorld;
  runtime: ToolweaveRuntime;
  answerBox: AnswerBox;
  dispose: () => Promise<void>;
}

export async function buildCodeModeAgent(opts?: {
  temperature?: number;
  model?: string;
}): Promise<CodeModeAgentBundle> {
  const world = new ShopWorld();
  const answerBox = createAnswerBox();
  const runtime = world.createRuntime();
  const llm = await pickModel(opts);
  const agent = createReactAgent({
    llm,
    tools: [asLangGraphTool(runtime), createSubmitAnswerTool(answerBox)],
    prompt: CODE_MODE_PROMPT,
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
