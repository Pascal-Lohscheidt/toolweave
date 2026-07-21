/**
 * Run the classic vs code-mode suite via jiti and write JSON for Python notebooks.
 *
 *   pnpm bench
 *   pnpm bench -- --k 1 --task filter-aggregate
 *   pnpm bench -- --stdout          # print SuiteResult JSON to stdout (pipe-friendly)
 *   pnpm bench -- --out path.json   # also write this path (default: results/latest.json)
 */
import 'dotenv/config';
import { mkdir, writeFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_TASKS, runSuite } from '../harness';
import type { SuiteResult } from '../metrics';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(PKG_ROOT, 'results');

function parseArgs(argv: string[]) {
  const out: {
    k: number;
    tasks?: string[];
    arms?: Array<'classic' | 'code-mode'>;
    model?: string;
    stdout: boolean;
    out?: string;
    keep: boolean;
  } = { k: 3, stdout: false, keep: false };
  const args = argv.filter((a) => a !== '--');
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--k' && args[i + 1]) out.k = Number(args[++i]);
    else if (a === '--task' && args[i + 1]) {
      out.tasks = (out.tasks ?? []).concat(args[++i]!);
    } else if (a === '--arm' && args[i + 1]) {
      out.arms = (out.arms ?? []).concat(args[++i] as 'classic' | 'code-mode');
    } else if (a === '--model' && args[i + 1]) out.model = args[++i];
    else if (a === '--stdout') out.stdout = true;
    else if (a === '--out' && args[i + 1]) out.out = args[++i];
    else if (a === '--keep') out.keep = true;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: pnpm bench [options]

Options:
  --k N              trials per task×arm (default 3)
  --task id          filter to task id (repeatable)
  --arm classic|code-mode
  --model name
  --out path         write SuiteResult JSON (default results/latest.json)
  --stdout           also print JSON to stdout (for pipes)
  --keep             keep previous timestamped copies (default: only latest.json)

Requires ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
`);
      process.exit(0);
    }
  }
  return out;
}

async function writeSuite(suite: SuiteResult, outPath: string, keep: boolean): Promise<void> {
  await mkdir(RESULTS_DIR, { recursive: true });
  const json = JSON.stringify(suite, null, 2);
  await writeFile(outPath, json, 'utf8');

  if (keep) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await writeFile(path.join(RESULTS_DIR, `${stamp}.json`), json, 'utf8');
  } else {
    // Drop old timestamped artifacts so notebooks always use latest.json
    const files = await readdir(RESULTS_DIR);
    await Promise.all(
      files
        .filter((f) => f.endsWith('.json') && f !== 'latest.json' && f !== path.basename(outPath))
        .map((f) => unlink(path.join(RESULTS_DIR, f)).catch(() => {})),
    );
    // also clear leftover html/jsonl from the old harness
    await Promise.all(
      files
        .filter((f) => f.endsWith('.html') || f.endsWith('.jsonl'))
        .map((f) => unlink(path.join(RESULTS_DIR, f)).catch(() => {})),
    );
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tasks = args.tasks
    ? ALL_TASKS.filter((t) => args.tasks!.includes(t.id))
    : ALL_TASKS;
  if (tasks.length === 0) throw new Error('No matching tasks');

  console.error(
    `Running suite: tasks=${tasks.map((t) => t.id).join(',')} arms=${(args.arms ?? ['classic', 'code-mode']).join(',')} k=${args.k}`,
  );

  const suite = await runSuite({
    tasks,
    arms: args.arms,
    k: args.k,
    model: args.model,
    onTrial: (r) => {
      const mark = r.pass ? 'PASS' : 'FAIL';
      console.error(
        `  [${mark}] ${r.arm} ${r.taskId} trial=${r.trial} turns=${r.turns} host=${r.hostCalls} tag=${r.tag}`,
      );
    },
  });

  const outPath = path.resolve(PKG_ROOT, args.out ?? path.join('results', 'latest.json'));
  await writeSuite(suite, outPath, args.keep);

  console.error('\nDelta (code-mode − classic):', suite.delta);
  console.error(`Wrote ${outPath}`);

  if (args.stdout) {
    process.stdout.write(JSON.stringify(suite) + '\n');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
