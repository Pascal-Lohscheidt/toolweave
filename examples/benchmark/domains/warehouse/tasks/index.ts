import type { Task } from '../../../tasks/types';
import { busiestHour } from './busiest-hour';
import { distinctActiveUsers } from './distinct-active-users';
import { duplicateCharges } from './duplicate-charges';
import { eventTypeBreakdown } from './event-type-breakdown';
import { funnelConversion } from './funnel-conversion';
import { p95SessionMs } from './p95-session-ms';
import { retention7day } from './retention-7day';
import { topCountryRevenue } from './top-country-revenue';

export const WAREHOUSE_TASKS: Task[] = [
  distinctActiveUsers,
  p95SessionMs,
  funnelConversion,
  topCountryRevenue,
  duplicateCharges,
  retention7day,
  busiestHour,
  eventTypeBreakdown,
];

export function getWarehouseTask(id: string): Task {
  const task = WAREHOUSE_TASKS.find((t) => t.id === id);
  if (!task) throw new Error(`Unknown warehouse task id: ${id}`);
  return task;
}
