import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { defineTool, type ToolContext } from './define';
import type { ToolSchema } from './standard-schema';

describe('defineTool type inference', () => {
  it('types impl input from the input schema, with defaults applied', () => {
    defineTool({
      name: 'searchDocs',
      description: 'search',
      input: z.object({ query: z.string(), limit: z.number().default(5) }),
      output: z.array(z.object({ id: z.string() })),
      impl: async (input) => {
        // .default() means the parsed input always carries the property.
        expectTypeOf(input).toEqualTypeOf<{ query: string; limit: number }>();
        return [{ id: input.query }];
      },
    });
  });

  it('requires impl to return the output schema type', () => {
    defineTool({
      name: 'count',
      description: 'count',
      input: z.object({}),
      output: z.number(),
      // @ts-expect-error - string is not assignable to the number output schema
      impl: async () => 'not a number',
    });
  });

  it('allows sync impls', () => {
    const tool = defineTool({
      name: 'now',
      description: 'now',
      input: z.object({}),
      output: z.number(),
      impl: () => 42,
    });
    expectTypeOf(tool.name).toEqualTypeOf<string>();
  });

  it('allows omitting input and types the impl parameter as undefined', () => {
    defineTool({
      name: 'ping',
      description: 'ping',
      output: z.string(),
      impl: (input) => {
        expectTypeOf(input).toEqualTypeOf<undefined>();
        return 'pong';
      },
    });
  });

  it('infers input/output types from any Standard Schema v1 ToolSchema', () => {
    const inSchema = {} as ToolSchema<{ count?: number }, { count: number }>;
    const outSchema = {} as ToolSchema<string[], string[]>;
    defineTool({
      name: 'repeat',
      description: 'repeat',
      input: inSchema,
      output: outSchema,
      impl: (input) => {
        expectTypeOf(input).toEqualTypeOf<{ count: number }>();
        return ['ok'];
      },
    });
  });

  it('passes typed ToolContext as the second impl parameter', () => {
    defineTool<undefined, z.ZodString, { userId: string }>({
      name: 'currentUser',
      description: 'current user',
      output: z.string(),
      impl: (_input, ctx) => {
        expectTypeOf(ctx).toEqualTypeOf<ToolContext<{ userId: string }>>();
        return ctx.context.userId;
      },
    });
  });
});
