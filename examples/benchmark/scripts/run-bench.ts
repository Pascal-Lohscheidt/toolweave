/**
 * Run the classic vs code-mode suite for one domain via jiti and write JSON for
 * the Python notebooks. Every run is saved to its own timestamped file and never
 * overwrites a previous run; the compare notebook picks the latest per domain.
 *
 *   pnpm bench
 *   pnpm bench -- --domain fleet
 *   pnpm bench -- --k 1 --task filter-aggregate
 *   pnpm bench -- --stdout          # print SuiteResult JSON to stdout (pipe-friendly)
 *   pnpm bench -- --out path.json   # write this exact path instead of the timestamped default
 */
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDomain } from '../domains';
import { runSuite } from '../harness';
import type { SuiteResult } from '../metrics';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(PKG_ROOT, 'results');

function parseArgs(argv: string[]) {
  const out: {
    k: number;
    domain: string;
    tasks?: string[];
    arms?: Array<'classic' | 'code-mode'>;
    model?: string;
    stdout: boolean;
    out?: string;
  } = { k: 3, domain: 'shop', stdout: false };
  const args = argv.filter((a) => a !== '--');
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--k' && args[i + 1]) out.k = Number(args[++i]);
    else if (a === '--domain' && args[i + 1]) out.domain = args[++i]!;
    else if (a === '--task' && args[i + 1]) {
      out.tasks = (out.tasks ?? []).concat(args[++i]!);
    } else if (a === '--arm' && args[i + 1]) {
      out.arms = (out.arms ?? []).concat(args[++i] as 'classic' | 'code-mode');
    } else if (a === '--model' && args[i + 1]) out.model = args[++i];
    else if (a === '--stdout') out.stdout = true;
    else if (a === '--out' && args[i + 1]) out.out = args[++i];
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: pnpm bench [options]

Options:
  --domain id        benchmark domain: shop (default) | fleet
  --k N              trials per task×arm (default 3)
  --task id          filter to task id (repeatable)
  --arm classic|code-mode
  --model name
  --out path         write this exact SuiteResult path
                     (default: results/<timestamp>__<domain>.json, never overwritten)
  --stdout           also print JSON to stdout (for pipes)

Requires ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
`);
      process.exit(0);
    }
  }
  return out;
}

/** Default per-run path: timestamped + domain-tagged so runs never collide. */
function defaultOutPath(suite: SuiteResult): string {
  const stamp = suite.timestamp.replace(/[:.]/g, '-');
  const domain = suite.domain ?? 'shop';
  return path.join(RESULTS_DIR, `${stamp}__${domain}.json`);
}

async function writeSuite(suite: SuiteResult, outPath: string): Promise<void> {
  await mkdir(RESULTS_DIR, { recursive: true });
  await writeFile(outPath, JSON.stringify(suite, null, 2), 'utf8');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const domain = getDomain(args.domain);
  const tasks = args.tasks
    ? domain.tasks.filter((t) => args.tasks!.includes(t.id))
    : domain.tasks;
  if (tasks.length === 0) throw new Error(`No matching tasks in domain ${domain.id}`);

  console.error(
    `Running suite: domain=${domain.id} tasks=${tasks.map((t) => t.id).join(',')} ` +
      `arms=${(args.arms ?? ['classic', 'code-mode']).join(',')} k=${args.k}`,
  );

  const suite = await runSuite({
    domain,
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

  const outPath = args.out ? path.resolve(PKG_ROOT, args.out) : defaultOutPath(suite);
  await writeSuite(suite, outPath);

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
