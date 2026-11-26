/**
 * Deterministic oracle answers for the fleet suite — computed without an LLM so
 * `smoke-graders` can verify every grader accepts its ground truth.
 */
import {
  breachesSlo,
  FleetWorld,
  initialAlerts,
  initialDeploys,
  initialMetrics,
  initialOncall,
  initialServices,
  type FleetSnapshot,
} from './tools';

export interface FleetOracle {
  state: FleetSnapshot;
  answer: Record<string, unknown>;
}

async function toolImpl(world: FleetWorld, name: string, input: Record<string, unknown>) {
  const tool = world.createTools().find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} not found`);
  return tool.impl(input as never);
}

export async function oracleFor(taskId: string): Promise<FleetOracle> {
  const world = new FleetWorld();
  const state = () => world.snapshot();
  const metrics = initialMetrics();

  switch (taskId) {
    case 'slo-breach-fanout': {
      const ids = initialServices()
        .filter((s) => breachesSlo(s, metrics[s.id]!))
        .map((s) => s.id)
        .sort();
      return { state: state(), answer: { serviceIds: ids, count: ids.length } };
    }
    case 'critical-firing-alerts': {
      const ids = initialAlerts()
        .filter((a) => a.severity === 'critical' && a.state === 'firing')
        .map((a) => a.id)
        .sort();
      return { state: state(), answer: { alertIds: ids, count: ids.length } };
    }
    case 'checkout-version-oncall': {
      const latest = initialDeploys()
        .filter((d) => d.service === 'svc-checkout' && d.status === 'success')
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]!;
      const team = initialServices().find((s) => s.id === 'svc-checkout')!.team;
      return {
        state: state(),
        answer: { version: latest.version, primaryOncall: initialOncall()[team]!.primary },
      };
    }
    case 'ack-critical-alert': {
      const result = (await toolImpl(world, 'ackAlert', { alertId: 'a4' })) as {
        alertId: string;
        state: string;
      };
      return { state: state(), answer: { alertId: result.alertId, newState: result.state } };
    }
    case 'rollback-checkout-deploy': {
      const result = (await toolImpl(world, 'triggerRollback', { serviceId: 'svc-checkout' })) as {
        deployId: string;
        version: string;
      };
      return { state: state(), answer: { deployId: result.deployId, version: result.version } };
    }
    case 'latency-seconds-fanout': {
      const breaching = initialServices()
        .filter((s) => metrics[s.id]!.p99Ms > s.sloP99Ms)
        .sort((a, b) => a.id.localeCompare(b.id));
      return {
        state: state(),
        answer: {
          serviceIds: breaching.map((s) => s.id),
          totalP99Seconds: breaching.reduce((sum, s) => sum + metrics[s.id]!.p99Ms / 1000, 0),
        },
      };
    }
    case 'service-not-found-recovery': {
      try {
        await toolImpl(world, 'getService', { id: 'svc-nope' });
      } catch {
        /* expected */
      }
      const ids = initialServices()
        .filter((s) => s.tier === 'high' && breachesSlo(s, metrics[s.id]!))
        .map((s) => s.id)
        .sort();
      return { state: state(), answer: { serviceIds: ids, count: ids.length } };
    }
    case 'oncall-for-firing-criticals': {
      const services = initialServices();
      const oncall = initialOncall();
      const primaries = new Set<string>();
      for (const alert of initialAlerts()) {
        if (alert.severity === 'critical' && alert.state === 'firing') {
          const team = services.find((s) => s.id === alert.service)!.team;
          primaries.add(oncall[team]!.primary);
        }
      }
      const sorted = [...primaries].sort();
      return { state: state(), answer: { primaryOncalls: sorted, count: sorted.length } };
    }
    case 'region-rps-aggregate': {
      const inRegion = initialServices().filter((s) => s.region === 'us-east');
      return {
        state: state(),
        answer: {
          region: 'us-east',
          totalRps: inRegion.reduce((sum, s) => sum + metrics[s.id]!.rps, 0),
          serviceCount: inRegion.length,
        },
      };
    }
    case 'highest-cpu-service': {
      const top = initialServices().reduce((best, s) =>
        metrics[s.id]!.cpuPct > metrics[best.id]!.cpuPct ? s : best,
      );
      return { state: state(), answer: { serviceId: top.id, cpuPct: metrics[top.id]!.cpuPct } };
    }
    case 'error-budget-fanout': {
      const budget = (id: string, slo: number) =>
        Math.max(0, Math.round((1 - metrics[id]!.errorRatePct / slo) * 100 * 100) / 100);
      const critical = initialServices().filter((s) => s.tier === 'critical');
      const lowest = critical.reduce((best, s) =>
        budget(s.id, s.sloErrorRatePct) < budget(best.id, best.sloErrorRatePct) ? s : best,
      );
      return {
        state: state(),
        answer: { serviceId: lowest.id, remainingPct: budget(lowest.id, lowest.sloErrorRatePct) },
      };
    }
    default:
      throw new Error(`no fleet oracle for ${taskId}`);
  }
}
