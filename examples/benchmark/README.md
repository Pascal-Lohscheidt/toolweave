# Classic tools vs code-mode benchmark

TypeScript agents (jiti) write JSON → Python notebooks plot. No Deno / tslab.

## Layout

```text
examples/benchmark/
├── agents/                 # classic + code-mode LangGraph
├── tasks/                  # 26 prompts + Zod graders
├── harness.ts / metrics.ts / tools.ts …
├── scripts/
│   ├── run-bench.ts        # jiti entry → results/latest.json
│   └── setup-venv.sh       # Python venv + ipykernel
├── notebooks/
│   ├── compare.ipynb       # Python plots
│   ├── single_task.ipynb
│   └── bench_viz.py
├── requirements.txt
└── results/latest.json     # gitignored run output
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
pnpm bench                         # all tasks, both arms, k=3 → results/latest.json
pnpm bench -- --k 1 --task filter-aggregate
pnpm bench -- --stdout             # JSON on stdout (pipe-friendly)
pnpm bench -- --stdout > results/latest.json
pnpm smoke-graders                   # verify all graders with oracle answers (no LLM)
```

Progress logs go to **stderr**; `--stdout` prints the suite JSON on **stdout**.

By default only `results/latest.json` is kept (old timestamped/html/jsonl cleaned). Pass `--keep` to retain stamped copies.

## Notebooks

Cursor shows two different pickers — use the **Jupyter kernel**, not “Python Environment”:

1. Open `notebooks/compare.ipynb`
2. **Select Kernel** (top right) → **Jupyter Kernel…** → **Python (toolweave benchmark)**

If you only see “Select a Python Environment”, that list skips nested venvs (it shows workspace-root `.venv` only, e.g. `learn-llm`). Either pick **Jupyter Kernel…** as above, or **Enter interpreter path**:

```text
examples/benchmark/.venv/bin/python
```

3. Run the **offline demo** cell (no API key), or run `pnpm bench` first then `load_and_plot()`

`compare.ipynb` shows suite-wide summary charts (avg pass rate, efficiency bars, heatmap with row/column averages, radar profile) plus per-task breakdown.

## Metrics

| Metric | Meaning |
|--------|---------|
| pass@1 / pass@k / pass^k | Deterministic structured-answer grading |
| turns / tokens / latency / host calls | Efficiency |
