import { tool } from '@langchain/core/tools';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
import type { AnyTool } from 'toolweave';
import type { BenchWorld, Domain } from '../domains/types';
import { pickModel } from '../model';
import { createAnswerBox, createSubmitAnswerTool, type AnswerBox } from '../submit-answer';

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
  world: BenchWorld;
  answerBox: AnswerBox;
  dispose: () => Promise<void>;
}

export async function buildClassicAgent(opts: {
  domain: Domain;
  temperature?: number;
  model?: string;
}): Promise<ClassicAgentBundle> {
  const world = opts.domain.makeWorld();
  const answerBox = createAnswerBox();
  const hostTools = world.createTools();
  const llm = await pickModel({ temperature: opts.temperature, model: opts.model });
  const agent = createReactAgent({
    llm,
    tools: [...asLangChainTools(hostTools), createSubmitAnswerTool(answerBox)],
    prompt: opts.domain.classicPrompt,
  });
  return {
    arm: 'classic',
    agent,
    world,
    answerBox,
    dispose: async () => {},
  };
}
