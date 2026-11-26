# toolweave for agents

A quick, dense orientation for an AI coding agent asked to **integrate toolweave** into a
codebase. Read this top to bottom once; it is enough to wire it up correctly without reading the
source. For the human-facing pitch and benchmarks, see [`README.md`](./README.md).

## The one idea

Instead of exposing many tools to a model and paying a round-trip per call, you expose **one**
tool — `execute_typescript`. The model writes a small TypeScript program that composes your real
tools (loops, `Promise.all`, conditionals, reshaping), and only its `return` value comes back.
The program is **type-checked against declarations generated from your Zod schemas before it
runs**, so mistakes come back as repairable diagnostics through the agent loop you already have,
and intermediate data never enters the context window.

toolweave **never calls an LLM**. It is a runtime, not a framework. You own the loop.

## The pipeline (what happens on every `execute`)

```
your Zod tools ──generate──▶ .d.ts declarations
model writes a TS program  ──▶ check (tsgo / in-process / none)
   ├─ type errors ──▶ Diagnostic[] returned as tool output ──▶ agent repairs, retries
   └─ clean       ──▶ strip types (positions preserved) ──▶ QuickJS wasm sandbox (time/mem/stack limits)
                                                              └─▶ only the returned value reaches the agent
```

Tool calls made by the guest program cross the sandbox boundary as host-settled promises, and
**every tool input and output is re-validated with Zod on the host** — a program that lies to the
type checker still cannot call a tool with bad data.

## Minimal integration (copy this shape)

```ts
import { z } from 'zod';
import { createRuntime, defineTool, asTool } from 'toolweave';

// 1. Wrap each real capability as a typed tool. `impl` receives parsed input;
//    its return value is validated against `output` before it leaves the sandbox.
const searchDocs = defineTool({
  name: 'searchDocs',
  description: 'Full-text search over the knowledge base', // becomes JSDoc the model sees
  input: z.object({ query: z.string(), limit: z.number().default(5) }),
  output: z.array(z.object({ id: z.string(), text: z.string() })),
  impl: async ({ query, limit }) => db.search(query, limit),
});

// 2. Build the runtime. Every option has a working default.
const runtime = createRuntime({
  tools: [searchDocs],
  checker: 'tsgo',    // 'tsgo' (default) | 'in-process' | 'in-process-worker' | 'none' | custom Checker
  sandbox: 'quickjs', // 'quickjs' | 'quickjs-worker' (off-thread worker pool for servers) | custom Sandbox
  maxRepairs: 2,
  limits: { timeoutMs: 10_000, memoryMb: 64 },
});

// 3a. Hand the model ONE tool. The descriptor's `description` already embeds the
//     generated declarations, so the model knows exactly what it can call.
const codeTool = asTool(runtime);
// → { name: 'execute_typescript', description, inputSchema, inputJsonSchema, execute }

// 3b. …or drive it directly:
const result = await runtime.execute(modelWrittenCode);
```

For LangGraph or the Vercel AI SDK, skip `asTool` and use the built-in adapters:

```ts
import { asLangGraphTool } from 'toolweave/adapters/langgraph';
const agent = createReactAgent({ llm, tools: [asLangGraphTool(runtime)] });

import { asAiTools } from 'toolweave/adapters/ai';
const result = await generateText({ model, tools: asAiTools(runtime), prompt });
```

## Wiring it into an agent loop (the important part)

1. Rely on `asTool(runtime).description` (which embeds `runtime.declarations()` by default), **or**
   put `runtime.declarations()` in a prompt-cached system prompt and pass
   `{ includeDeclarations: false }` to `asTool` / `asLangGraphTool` / `asAiTools`.
2. Register the single `execute_typescript` tool. When the model calls it, run `execute(...)`.
3. `execute()` **never throws** for program-level problems — every outcome is a value you route on:

   ```ts
   type ExecutionResult =
     | { ok: true; value: unknown; logs: string[]; stats: ExecutionStats }
     | { ok: false; phase: 'check'; diagnostics: Diagnostic[]; repairsRemaining: number; stats: ExecutionStats }
     | { ok: false; phase: 'runtime'; error: { name; message; line? }; logs: string[]; stats: ExecutionStats }
     | { ok: false; phase: 'limit'; kind: 'timeout' | 'memory' | 'stack' | 'tool-calls'; logs: string[]; stats: ExecutionStats };
   ```

   When you use `asTool`/`asLangGraphTool`/`asAiTools`, this is already rendered into model-friendly text
   (numbered diagnostics with a repair countdown, runtime errors with the mapped source line, a
   hard stop once the budget is spent) — just feed that string back as the tool result and let the
   model try again.
4. For concurrent multi-user servers, call **`const session = runtime.session({ context })`** per
   user request (shares the warm `tsgo` checker with isolated repair budget and tenant context);
   for single-user scripts, call `runtime.resetRepairs()` once per user request.
5. Call `await runtime.dispose()` (or `await using runtime = createRuntime(...)`) on shutdown to
   tear down the checker subprocess and sandbox.

## What the model can and cannot write

- Program body only: top-level `await` works, the result is produced with `return`.
- `import` / `export` are syntax errors. No DOM, no Node globals — only what you declared.
- Checked under `strict`, ES2023 lib, `erasableSyntaxOnly` (nothing the strip-only transpiler
  can't handle reaches the sandbox; it surfaces as a repairable type error instead).

## Choosing a checker

| Backend          | Warm check | Needs                        | Use when                          |
| ---------------- | ---------- | ---------------------------- | --------------------------------- |
| `tsgo` (default) | ~0.4ms     | `@typescript/native-preview` | production; fastest               |
| `in-process`     | ~1.2ms     | `typescript` (>=5.5 <7)      | no native-preview available       |
| `none`           | —          | nothing                      | trusted input only; skips checks  |

`tsgo` falls back to `in-process` automatically (one-time warning) if the binary is missing —
your code never changes. Install `@typescript/native-preview` alongside `toolweave zod` to get
the fast path.

## Gotchas

- **`name` in `defineTool` is the callable identifier** the model uses in its program — keep it a
  valid JS identifier.
- **`.describe()` on Zod fields becomes JSDoc**, and `.default()` makes a field optional in the
  declaration. Both are how you steer the model — use them.
- Tool inputs/outputs are Zod-validated on the host on **every** call; a schema that's stricter
  than reality will reject valid data at runtime, surfacing as `phase: 'runtime'`.
- Sandbox limits produce `phase: 'limit'`, never a hung process — but a too-low `timeoutMs`
  starves legitimate `Promise.all` fan-out. Size it to your slowest tool.

## Where to look next

- [`examples/basic-weather`](./examples/basic-weather) — framework-free: print declarations,
  run a program, watch a broken one repair.
- [`examples/langgraph-agent`](./examples/langgraph-agent) — full ReAct agent + chat UI showing
  every generated program and the live repair loop.
- [`README.md`](./README.md) — full API table, design principles, sandbox internals.
