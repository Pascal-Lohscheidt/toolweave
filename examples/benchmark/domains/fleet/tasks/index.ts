import type { Task } from '../../../tasks/types';
import { ackCriticalAlert } from './ack-critical-alert';
import { checkoutVersionOncall } from './checkout-version-oncall';
import { criticalFiringAlerts } from './critical-firing-alerts';
import { errorBudgetFanout } from './error-budget-fanout';
import { highestCpuService } from './highest-cpu-service';
import { latencySecondsFanout } from './latency-seconds-fanout';
import { oncallForFiringCriticals } from './oncall-for-firing-criticals';
import { regionRpsAggregate } from './region-rps-aggregate';
import { rollbackCheckoutDeploy } from './rollback-checkout-deploy';
import { serviceNotFoundRecovery } from './service-not-found-recovery';
import { sloBreachFanout } from './slo-breach-fanout';

export const FLEET_TASKS: Task[] = [
  sloBreachFanout,
  criticalFiringAlerts,
  checkoutVersionOncall,
  ackCriticalAlert,
  rollbackCheckoutDeploy,
  latencySecondsFanout,
  serviceNotFoundRecovery,
  oncallForFiringCriticals,
  regionRpsAggregate,
  highestCpuService,
  errorBudgetFanout,
];

export function getFleetTask(id: string): Task {
  const task = FLEET_TASKS.find((t) => t.id === id);
  if (!task) throw new Error(`Unknown fleet task id: ${id}`);
  return task;
}
