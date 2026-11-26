# Classic tools vs code-mode benchmark

TypeScript agents (jiti) write JSON → Python notebooks plot. No Deno / tslab.

Three **domains** exercise the same harness:

- **shop** (default) — an outdoor shop: 10 tools, 26 tasks (catalog / inventory / orders).
- **fleet** — an on-call SRE assistant: 11 monitoring tools, 11 tasks (services / metrics / deploys / alerts / on-call). Fan-out-heavy.
- **warehouse** — a product-analytics warehouse: 4 **primitive, paginated, bulk** tools + 8 tasks (funnels, percentiles, joins, dedup, retention) over a fixed ~2,600-event dataset. Built to expose code-mode's decisive wins — it pages/aggregates inside the sandbox and returns one small value, while classic mode must pull every raw row into context (huge tokens) and compute exact stats by hand (wrong), often hitting the step limit paging.

## Layout

```text
examples/benchmark/
├── agents/                 # classic + code-mode LangGraph (domain-injected)
├── domains/                # the domain abstraction + registry
│   ├── types.ts            # BenchWorld + Domain contracts
│   ├── index.ts            # DOMAINS registry + getDomain()
│   ├── shop.ts             # shop world + prompts → Domain
│   ├── shop.oracles.ts     # shop oracle answers (smoke-graders)
│   ├── fleet/              # fleet world, tools, 11 tasks, prompts, oracle
│   └── warehouse/         # analytics world (generated seed), 4 bulk tools, 8 tasks, oracle
├── tasks/                  # 26 shop prompts + Zod graders
├── harness.ts / metrics.ts / tools.ts …
├── scripts/
│   ├── run-bench.ts        # jiti entry → results/<timestamp>__<domain>.json
│   ├── smoke-graders.ts    # verify every grader (all domains) with oracle answers
│   └── setup-venv.sh       # Python venv + ipykernel
├── notebooks/
│   ├── compare.ipynb       # per-domain + global Python plots
│   ├── single_task.ipynb
│   └── bench_viz.py
├── requirements.txt
└── results/                # gitignored, one timestamped file per run (never overwritten)
```

## Setup

```bash
cd examples/benchmark
pnpm install
cp .env.example .env          # ANTHROPIC_API_KEY or OPENAI_API_KEY
./scripts/setup-venv.sh       # or: pnpm venv
```

## Run agents

```bash
pnpm bench                              # shop (default), both arms, k=3
pnpm bench -- --domain fleet            # the SRE fleet domain
pnpm bench -- --domain warehouse        # the analytics warehouse domain
pnpm bench -- --domain warehouse --k 1 --task p95-session-ms
pnpm bench -- --stdout                  # also print suite JSON on stdout (pipe-friendly)
pnpm smoke-graders                      # verify EVERY grader (all domains) with oracle answers (no LLM)
```

Progress logs go to **stderr**; `--stdout` prints the suite JSON on **stdout**.

Each run is written to its own **timestamped, domain-tagged** file
(`results/<timestamp>__<domain>.json`) and **never overwrites** a previous run,
so shop and fleet baselines and reruns all accumulate side by side. `--out path`
forces an explicit path. `smoke-graders` (no API key) is the fast gate that every
domain's tasks + graders are internally consistent.

## Notebooks

Cursor shows two different pickers — use the **Jupyter kernel**, not “Python Environment”:

1. Open `notebooks/compare.ipynb`
2. **Select Kernel** (top right) → **Jupyter Kernel…** → **Python (toolweave benchmark)**

If you only see “Select a Python Environment”, that list skips nested venvs (it shows workspace-root `.venv` only, e.g. `learn-llm`). Either pick **Jupyter Kernel…** as above, or **Enter interpreter path**:

```text
examples/benchmark/.venv/bin/python
```

3. No API key? Run the **offline demo** cell (`write_demo_runs()`). Otherwise run
   `pnpm bench` / `pnpm bench -- --domain fleet` first.

`compare.ipynb` auto-selects the **latest run per domain** and shows a **global
scoreboard** (one row per domain + a `GLOBAL` macro-average row), a per-domain +
`GLOBAL` pass@k bar chart, then a full **per-domain** dashboard each (summary
cards, per-task pass@k heatmap, radar, trial matrix). To pin a specific run
instead of the latest, set `SELECT` in the first cell (or `PINNED_RUN` in
`bench_viz.py`) to a timestamp substring.

## Metrics

| Metric | Meaning |
|--------|---------|
| pass@1 / pass@k / pass^k | Deterministic structured-answer grading |
| turns / tokens / latency / host calls | Efficiency |
