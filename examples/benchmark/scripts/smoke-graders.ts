/**
 * Verify every task grader (all domains) accepts a deterministic oracle answer
 * (no LLM). This is the primary gate that a domain's tasks + graders are
 * internally consistent and runnable.
 */
import { DOMAINS } from '../domains';
import { oracleFor as fleetOracleFor } from '../domains/fleet/oracle';
import { oracleFor as shopOracleFor } from '../domains/shop.oracles';
import { oracleFor as warehouseOracleFor } from '../domains/warehouse/oracle';

type OracleFn = (taskId: string) => Promise<{ state: unknown; answer: Record<string, unknown> }>;

const ORACLES: Record<string, OracleFn> = {
  shop: shopOracleFor,
  fleet: fleetOracleFor,
  warehouse: warehouseOracleFor,
};

async function main(): Promise<void> {
  let failed = 0;
  let total = 0;
  for (const domain of Object.values(DOMAINS)) {
    const oracleFn = ORACLES[domain.id];
    if (!oracleFn) {
      console.error(`✗ ${domain.id}: no oracle module registered`);
      failed += domain.tasks.length;
      total += domain.tasks.length;
      continue;
    }
    for (const task of domain.tasks) {
      total += 1;
      const { state, answer } = await oracleFn(task.id);
      const parsed = task.answerSchema.safeParse(answer);
      if (!parsed.success) {
        console.error(`✗ ${domain.id}/${task.id}: oracle fails schema — ${parsed.error.message}`);
        failed += 1;
        continue;
      }
      const grade = task.grade(state, parsed.data);
      if (grade.pass) {
        console.log(`✓ ${domain.id}/${task.id}`);
      } else {
        console.error(`✗ ${domain.id}/${task.id}: ${grade.tag} — ${grade.detail ?? ''}`);
        failed += 1;
      }
    }
  }
  if (failed > 0) {
    process.exitCode = 1;
    console.error(`\n${failed} grader(s) failed`);
  } else {
    console.log(`\nAll ${total} graders passed`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
