/**
 * Deterministic oracle answers for the warehouse suite — recomputed from the
 * fixed generated dataset via the shared reference helpers, so `smoke-graders`
 * can verify every grader accepts its ground truth without an LLM.
 */
import {
  refBusiestHour,
  refDistinctActiveUsers,
  refDuplicateCharges,
  refEventTypeBreakdown,
  refFunnel,
  refP95SessionMs,
  refRetention7d,
  refTopCountryRevenue,
  WarehouseWorld,
  type WarehouseSnapshot,
} from './tools';

export interface WarehouseOracle {
  state: WarehouseSnapshot;
  answer: Record<string, unknown>;
}

export async function oracleFor(taskId: string): Promise<WarehouseOracle> {
  const state = new WarehouseWorld().snapshot();
  switch (taskId) {
    case 'distinct-active-users':
      return { state, answer: { count: refDistinctActiveUsers() } };
    case 'p95-session-ms':
      return { state, answer: { p95Ms: refP95SessionMs() } };
    case 'funnel-conversion':
      return { state, answer: refFunnel() };
    case 'top-country-revenue':
      return { state, answer: refTopCountryRevenue() };
    case 'duplicate-charges':
      return { state, answer: refDuplicateCharges() };
    case 'retention-7day':
      return { state, answer: refRetention7d() };
    case 'busiest-hour':
      return { state, answer: refBusiestHour() };
    case 'event-type-breakdown':
      return { state, answer: refEventTypeBreakdown() };
    default:
      throw new Error(`no warehouse oracle for ${taskId}`);
  }
}
