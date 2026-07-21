import { tool } from '@langchain/core/tools';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
import type { AnyTool } from 'toolweave';
import { pickModel } from '../model';
import { createAnswerBox, createSubmitAnswerTool, type AnswerBox } from '../submit-answer';
import { ShopWorld } from '../tools';

const CLASSIC_PROMPT =
  'You are the assistant of a small outdoor shop. Answer every data question by calling the ' +
  'available shop tools individually as needed (search, inventory, orders, etc.). ' +
  'Never answer from memory or hardcode catalog data — stock, orders, and prices change. ' +
  'When you have the final result, call submit_answer exactly once with the structured answer object. ' +
  'Do not put the final answer only in chat text.';

function asLangChainTools(hostTools: AnyTool[]) {
  return hostTools.map((t) =>
    tool(async (input: Record<string, unknown>) => {
      try {
        const parsed = t.input.parse(input);
        const raw = await t.impl(parsed);
        const out = t.output.parse(raw);
        return JSON.stringify(out);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return `Error: ${message}`;
      }
    }, {
      name: t.name,
      description: t.description,
      schema: t.input,
    }),
  );
}

export interface ClassicAgentBundle {
  arm: 'classic';
  agent: ReturnType<typeof createReactAgent>;
  world: ShopWorld;
  answerBox: AnswerBox;
  dispose: () => Promise<void>;
}

export async function buildClassicAgent(opts?: {
  temperature?: number;
  model?: string;
}): Promise<ClassicAgentBundle> {
  const world = new ShopWorld();
  const answerBox = createAnswerBox();
  const hostTools = world.createTools();
  const llm = await pickModel(opts);
  const agent = createReactAgent({
    llm,
    tools: [...asLangChainTools(hostTools), createSubmitAnswerTool(answerBox)],
    prompt: CLASSIC_PROMPT,
  });
  return {
    arm: 'classic',
    agent,
    world,
    answerBox,
    dispose: async () => {},
  };
}
