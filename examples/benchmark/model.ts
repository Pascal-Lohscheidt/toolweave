import type { BaseChatModel } from '@langchain/core/language_models/chat_models';

/** Pick a chat model from whichever API key is configured. */
export async function pickModel(opts?: {
  temperature?: number;
  model?: string;
}): Promise<BaseChatModel> {
  const temperature = opts?.temperature ?? 0;
  if (process.env.ANTHROPIC_API_KEY) {
    const { ChatAnthropic } = await import('@langchain/anthropic');
    return new ChatAnthropic({
      model: opts?.model ?? process.env.BENCH_MODEL ?? 'claude-sonnet-5',
      temperature,
    });
  }
  if (process.env.OPENAI_API_KEY) {
    const { ChatOpenAI } = await import('@langchain/openai');
    return new ChatOpenAI({
      model: opts?.model ?? process.env.BENCH_MODEL ?? 'gpt-4o-mini',
      temperature,
    });
  }
  throw new Error('Set ANTHROPIC_API_KEY or OPENAI_API_KEY (see .env.example).');
}
