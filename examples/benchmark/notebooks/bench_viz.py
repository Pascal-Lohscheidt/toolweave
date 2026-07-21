"""Load SuiteResult JSON and build comparison charts for the Python notebooks."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

PKG_ROOT = Path(__file__).resolve().parents[1]
RESULTS_DIR = PKG_ROOT / "results"
LATEST = RESULTS_DIR / "latest.json"

CLASSIC_COLOR = "#5b7c99"
CODE_COLOR = "#2a9d8f"


def _show(obj: Any) -> None:
    try:
        from IPython.display import display as ipy_display

        ipy_display(obj)
    except Exception:
        print(obj)


def load_suite(path: Path | str | None = None, *, allow_demo: bool = False) -> dict[str, Any]:
    p = Path(path) if path else LATEST
    if not p.exists():
        raise FileNotFoundError(
            f"No results at {p}. Run from examples/benchmark:\n"
            "  pnpm bench -- --k 1\n"
            "or: pnpm bench -- --stdout > results/latest.json"
        )
    suite = json.loads(p.read_text())
    model = suite.get("model")
    if model == "demo" and not allow_demo:
        raise ValueError(
            f"{p} still contains synthetic demo data (model={model!r}).\n"
            "Run a real suite first:\n"
            "  cd examples/benchmark && pnpm bench -- --k 1\n"
            "Or pass allow_demo=True to plot the offline demo intentionally."
        )
    return suite


def aggregates_frame(suite: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame(suite["aggregates"])


def trials_frame(suite: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame(suite["trials"])


def suite_averages(suite: dict[str, Any]) -> pd.DataFrame:
    """Per-arm averages across all tasks in the suite."""
    agg = aggregates_frame(suite)
    if agg.empty:
        return pd.DataFrame()
    rows = []
    for arm in ("classic", "code-mode"):
        sub = agg[agg.arm == arm]
        if sub.empty:
            continue
        rows.append(
            {
                "arm": arm,
                "avgPassAtK": sub["passAtK"].mean(),
                "avgMedianTurns": sub["medianTurns"].mean(),
                "avgMedianTokens": sub["medianTokens"].mean(),
                "avgMedianHostCalls": sub["medianHostCalls"].mean(),
                "taskCount": len(sub),
            }
        )
    return pd.DataFrame(rows)


def print_delta(suite: dict[str, Any]) -> None:
    d = suite.get("delta", {})
    avgs = suite_averages(suite)
    print("Suite Δ (code-mode − classic)")
    print(f"  pass rate:         {d.get('passRateDelta', 0):+.2%}")
    print(f"  median turns:      {d.get('medianTurnsDelta', 0):+.1f}")
    print(f"  median tokens:     {d.get('medianTokensDelta', 0):+.0f}")
    print(f"  median host calls: {d.get('medianHostCallsDelta', 0):+.1f}")
    if not avgs.empty and len(avgs) == 2:
        classic = avgs[avgs.arm == "classic"].iloc[0]
        code = avgs[avgs.arm == "code-mode"].iloc[0]
        print("\nSuite-wide averages (mean across tasks)")
        print(f"  tasks:             {int(classic.taskCount)}")
        print(f"  classic pass@k:    {classic.avgPassAtK:.1%}")
        print(f"  code-mode pass@k:  {code.avgPassAtK:.1%}")


def plot_suite_summary(suite: dict[str, Any]) -> None:
    """Metric cards + grouped suite-wide efficiency bars."""
    avgs = suite_averages(suite)
    if avgs.empty:
        return

    fig = plt.figure(figsize=(12, 4))
    gs = fig.add_gridspec(1, 5, width_ratios=[1, 1, 1.2, 1.2, 1.2])
    arms = list(avgs.arm)
    colors = [CLASSIC_COLOR if a == "classic" else CODE_COLOR for a in arms]

    # Pass rate cards
    ax0 = fig.add_subplot(gs[0, 0])
    ax0.axis("off")
    for i, (_, row) in enumerate(avgs.iterrows()):
        ax0.text(
            0.5,
            0.72 - i * 0.38,
            f"{row.arm}\n{row.avgPassAtK:.0%}",
            ha="center",
            va="center",
            fontsize=13,
            fontweight="bold",
            color=colors[i],
            transform=ax0.transAxes,
        )
    ax0.set_title("Avg pass@k", fontsize=10)

    # Delta card
    ax1 = fig.add_subplot(gs[0, 1])
    ax1.axis("off")
    delta = suite.get("delta", {}).get("passRateDelta", 0)
    sign = "+" if delta >= 0 else ""
    ax1.text(
        0.5,
        0.55,
        f"Δ pass@k\n{sign}{delta:.1%}",
        ha="center",
        va="center",
        fontsize=14,
        fontweight="bold",
        color=CODE_COLOR if delta >= 0 else "#c0392b",
        transform=ax1.transAxes,
    )
    ax1.set_title("Code-mode gain", fontsize=10)

    metrics = [
        ("avgMedianTurns", "Avg median turns"),
        ("avgMedianTokens", "Avg median tokens"),
        ("avgMedianHostCalls", "Avg median host calls"),
    ]
    for col_idx, (col, title) in enumerate(metrics, start=2):
        ax = fig.add_subplot(gs[0, col_idx])
        vals = [float(avgs[avgs.arm == a][col].iloc[0]) for a in ("classic", "code-mode")]
        bars = ax.bar(["classic", "code-mode"], vals, color=[CLASSIC_COLOR, CODE_COLOR], width=0.55)
        ax.set_title(title, fontsize=10)
        ax.tick_params(axis="x", labelsize=8)
        for bar, v in zip(bars, vals):
            fmt = f"{v:.0f}" if col != "avgMedianTurns" else f"{v:.1f}"
            ax.text(
                bar.get_x() + bar.get_width() / 2,
                bar.get_height(),
                fmt,
                ha="center",
                va="bottom",
                fontsize=8,
            )

    fig.suptitle(
        f"Suite summary · model={suite.get('model') or 'default'} · k={suite.get('k')} · "
        f"{int(avgs.iloc[0].taskCount)} tasks",
        fontsize=11,
    )
    fig.tight_layout()
    plt.show()


def plot_pass_heatmap(suite: dict[str, Any]) -> None:
    """Per-task pass@k heatmap with row/column averages."""
    agg = aggregates_frame(suite)
    if agg.empty:
        return

    task_ids = list(dict.fromkeys(agg["taskId"]))
    arms = ["classic", "code-mode"]
    data = np.zeros((len(arms), len(task_ids)))
    for i, arm in enumerate(arms):
        for j, tid in enumerate(task_ids):
            sub = agg[(agg.taskId == tid) & (agg.arm == arm)]
            data[i, j] = float(sub["passAtK"].iloc[0]) if not sub.empty else 0.0

    col_avg = data.mean(axis=0)
    row_avg = data.mean(axis=1)
    padded = np.zeros((len(arms) + 1, len(task_ids) + 1))
    padded[: len(arms), : len(task_ids)] = data
    padded[: len(arms), -1] = row_avg
    padded[-1, : len(task_ids)] = col_avg
    padded[-1, -1] = data.mean()

    labels_x = task_ids + ["avg"]
    labels_y = arms + ["avg"]

    fig, ax = plt.subplots(figsize=(max(10, len(task_ids) * 0.45), 3.2))
    im = ax.imshow(padded, aspect="auto", cmap="RdYlGn", vmin=0, vmax=1)
    ax.set_xticks(range(len(labels_x)))
    ax.set_yticks(range(len(labels_y)))
    ax.set_xticklabels(labels_x, rotation=45, ha="right", fontsize=7)
    ax.set_yticklabels(labels_y, fontsize=9)
    for i in range(padded.shape[0]):
        for j in range(padded.shape[1]):
            val = padded[i, j]
            ax.text(
                j,
                i,
                f"{val:.0%}",
                ha="center",
                va="center",
                fontsize=7,
                color="white" if val < 0.45 else "black",
            )
    ax.set_title("Pass@k by task (row/column averages)")
    fig.colorbar(im, ax=ax, fraction=0.03, pad=0.02)
    fig.tight_layout()
    plt.show()


def plot_radar(suite: dict[str, Any]) -> None:
    """Normalized radar comparing classic vs code-mode suite averages."""
    avgs = suite_averages(suite)
    if avgs.empty or len(avgs) < 2:
        return

    classic = avgs[avgs.arm == "classic"].iloc[0]
    code = avgs[avgs.arm == "code-mode"].iloc[0]

    labels = ["pass@k", "turns⁻¹", "tokens⁻¹", "host⁻¹"]
    raw_classic = [
        classic.avgPassAtK,
        1 / max(classic.avgMedianTurns, 0.1),
        1 / max(classic.avgMedianTokens, 1),
        1 / max(classic.avgMedianHostCalls, 0.1),
    ]
    raw_code = [
        code.avgPassAtK,
        1 / max(code.avgMedianTurns, 0.1),
        1 / max(code.avgMedianTokens, 1),
        1 / max(code.avgMedianHostCalls, 0.1),
    ]
    maxes = [max(raw_classic[i], raw_code[i]) for i in range(4)]
    c_norm = [raw_classic[i] / maxes[i] for i in range(4)]
    m_norm = [raw_code[i] / maxes[i] for i in range(4)]

    angles = np.linspace(0, 2 * np.pi, len(labels), endpoint=False).tolist()
    c_norm += c_norm[:1]
    m_norm += m_norm[:1]
    angles += angles[:1]

    fig, ax = plt.subplots(figsize=(5, 5), subplot_kw={"polar": True})
    ax.plot(angles, c_norm, "o-", color=CLASSIC_COLOR, label="classic", linewidth=2)
    ax.fill(angles, c_norm, alpha=0.15, color=CLASSIC_COLOR)
    ax.plot(angles, m_norm, "o-", color=CODE_COLOR, label="code-mode", linewidth=2)
    ax.fill(angles, m_norm, alpha=0.15, color=CODE_COLOR)
    ax.set_xticks(angles[:-1])
    ax.set_xticklabels(labels, fontsize=9)
    ax.set_ylim(0, 1.05)
    ax.set_title("Suite profile (higher = better)", fontsize=10, pad=16)
    ax.legend(loc="upper right", bbox_to_anchor=(1.25, 1.1), fontsize=8)
    fig.tight_layout()
    plt.show()


def plot_suite(suite: dict[str, Any]) -> None:
    """Summary dashboard + per-task grouped bars + trial matrix."""
    agg = aggregates_frame(suite)
    trials = trials_frame(suite)
    print_delta(suite)
    _show(suite_averages(suite))

    plot_suite_summary(suite)
    plot_pass_heatmap(suite)
    plot_radar(suite)

    cols = [
        "taskId",
        "arm",
        "passAt1",
        "passAtK",
        "passHatK",
        "medianTurns",
        "medianTokens",
        "medianLatencyMs",
        "medianHostCalls",
    ]
    _show(agg[[c for c in cols if c in agg.columns]])

    task_ids = list(dict.fromkeys(agg["taskId"]))
    metrics = [
        ("passAtK", "Pass rate (pass@k)", True),
        ("medianTurns", "Median LLM turns", False),
        ("medianTokens", "Median tokens", False),
    ]

    fig, axes = plt.subplots(1, 3, figsize=(14, max(4, len(task_ids) * 0.12 + 2)))
    xs = list(range(len(task_ids)))
    width = 0.35
    for ax, (col, title, is_rate) in zip(axes, metrics):
        classic, code = [], []
        for t in task_ids:
            c = agg[(agg.taskId == t) & (agg.arm == "classic")]
            m = agg[(agg.taskId == t) & (agg.arm == "code-mode")]
            classic.append(float(c[col].iloc[0]) if not c.empty else 0.0)
            code.append(float(m[col].iloc[0]) if not m.empty else 0.0)
        ax.bar([i - width / 2 for i in xs], classic, width, label="classic", color=CLASSIC_COLOR)
        ax.bar([i + width / 2 for i in xs], code, width, label="code-mode", color=CODE_COLOR)
        ax.set_xticks(xs)
        ax.set_xticklabels(task_ids, rotation=45, ha="right", fontsize=7)
        ax.set_title(title)
        if is_rate:
            ax.set_ylim(0, 1.05)
        ax.legend(fontsize=8)
    fig.suptitle(
        f"Per-task breakdown · model={suite.get('model') or 'default'} · k={suite.get('k')}"
    )
    fig.tight_layout()
    plt.show()

    if not trials.empty:
        for arm in ("classic", "code-mode"):
            sub = trials[trials.arm == arm]
            if sub.empty:
                continue
            pivot = sub.pivot_table(
                index="taskId", columns="trial", values="pass", aggfunc="first"
            )
            print(f"\n{arm} trial pass matrix:")
            _show(pivot.map(lambda v: "✓" if bool(v) else "✗"))


def load_and_plot(
    path: Path | str | None = None,
    *,
    allow_demo: bool = False,
) -> dict[str, Any]:
    suite = load_suite(path, allow_demo=allow_demo)
    print(
        f"Loaded {path or LATEST}\n"
        f"  model={suite.get('model')!r}  k={suite.get('k')}  "
        f"trials={len(suite.get('trials', []))}  "
        f"tasks={len({t['taskId'] for t in suite.get('trials', [])})}"
    )
    plot_suite(suite)
    return suite


def write_demo_latest() -> Path:
    """Synthetic SuiteResult for offline chart smoke (no LLM)."""
    demo_tasks = [
        "filter-aggregate",
        "budget-fanout",
        "batch-inventory",
        "order-and-assert",
        "shipping-fx",
        "hiking-under-60",
        "gold-discount-quote",
        "valid-discount-audit",
        "high-rated-products",
        "camping-in-stock-bundle",
    ]
    trials = []
    for task_id in demo_tasks:
        for arm in ("classic", "code-mode"):
            for trial in range(3):
                passed = arm == "code-mode" or trial == 0
                trials.append(
                    {
                        "taskId": task_id,
                        "arm": arm,
                        "trial": trial,
                        "pass": passed,
                        "tag": "ok" if passed else "wrong_answer",
                        "turns": (8 + trial) if arm == "classic" else (3 + trial),
                        "toolCalls": (12 + trial) if arm == "classic" else 2,
                        "hostCalls": (12 + trial) if arm == "classic" else (4 + trial),
                        "tokensIn": 4000 if arm == "classic" else 2500,
                        "tokensOut": 800 if arm == "classic" else 400,
                        "latencyMs": 12000 if arm == "classic" else 7000,
                        "callLog": ["searchProducts"],
                    }
                )
    from collections import defaultdict

    groups: dict[tuple[str, str], list] = defaultdict(list)
    for t in trials:
        groups[(t["taskId"], t["arm"])].append(t)

    def median(xs: list[float]) -> float:
        s = sorted(xs)
        n = len(s)
        if n == 0:
            return 0.0
        mid = n // 2
        return (s[mid - 1] + s[mid]) / 2 if n % 2 == 0 else float(s[mid])

    aggregates = []
    for (task_id, arm), group in sorted(groups.items()):
        passes = [g["pass"] for g in sorted(group, key=lambda x: x["trial"])]
        aggregates.append(
            {
                "taskId": task_id,
                "arm": arm,
                "trials": len(group),
                "passAt1": 1 if passes[0] else 0,
                "passAtK": sum(passes) / len(passes),
                "passHatK": all(passes),
                "medianTurns": median([g["turns"] for g in group]),
                "medianToolCalls": median([g["toolCalls"] for g in group]),
                "medianHostCalls": median([g["hostCalls"] for g in group]),
                "medianTokens": median([g["tokensIn"] + g["tokensOut"] for g in group]),
                "medianLatencyMs": median([g["latencyMs"] for g in group]),
            }
        )

    classic = [a for a in aggregates if a["arm"] == "classic"]
    code = [a for a in aggregates if a["arm"] == "code-mode"]

    def avg(key: str, rows: list) -> float:
        return sum(r[key] for r in rows) / len(rows) if rows else 0.0

    suite = {
        "model": "demo",
        "k": 3,
        "trials": trials,
        "aggregates": aggregates,
        "delta": {
            "passRateDelta": avg("passAtK", code) - avg("passAtK", classic),
            "medianTurnsDelta": avg("medianTurns", code) - avg("medianTurns", classic),
            "medianTokensDelta": avg("medianTokens", code) - avg("medianTokens", classic),
            "medianHostCallsDelta": avg("medianHostCalls", code)
            - avg("medianHostCalls", classic),
        },
    }
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    LATEST.write_text(json.dumps(suite, indent=2))
    return LATEST
