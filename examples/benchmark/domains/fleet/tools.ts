/**
 * SRE / fleet-monitoring backend for the classic vs code-mode benchmark.
 * Mirrors the shop world: the same defineTool impls back both arms, state can
 * be reset between trials, and host invocations are counted for efficiency
 * metrics. An on-call assistant answers questions over services, live metrics,
 * deploys, alerts, and the on-call rota.
 */
import { z } from 'zod';
import { createRuntime, defineTool, type AnyTool, type ToolweaveRuntime } from 'toolweave';
import type { BenchWorld } from '../types';

export type Tier = 'critical' | 'high' | 'standard';
export type Region = 'us-east' | 'us-west' | 'eu-west' | 'eu-central';
export type Team = 'core' | 'commerce' | 'platform';
export type DeployStatus = 'success' | 'failed' | 'rolled_back' | 'in_progress';
export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertState = 'firing' | 'acked' | 'resolved';
export type MetricName = 'errorRatePct' | 'p99Ms' | 'cpuPct' | 'rps';

export interface Service {
  id: string;
  name: string;
  tier: Tier;
  region: Region;
  team: Team;
  sloErrorRatePct: number;
  sloP99Ms: number;
}

export interface Metrics {
  errorRatePct: number;
  p99Ms: number;
  cpuPct: number;
  rps: number;
}

export interface Deploy {
  id: string;
  service: string;
  version: string;
  timestamp: string;
  status: DeployStatus;
}

export interface Alert {
  id: string;
  service: string;
  severity: AlertSeverity;
  state: AlertState;
  metric: MetricName;
}

export interface FleetSnapshot {
  services: Service[];
  metrics: Record<string, Metrics>;
  deploys: Deploy[];
  alerts: Alert[];
  oncall: Record<string, { primary: string; secondary: string }>;
  nextDeployId: number;
}

const INITIAL: FleetSnapshot = {
  services: [
    { id: 'svc-auth', name: 'Auth API', tier: 'critical', region: 'us-east', team: 'core', sloErrorRatePct: 0.5, sloP99Ms: 300 },
    { id: 'svc-payments', name: 'Payments API', tier: 'critical', region: 'us-east', team: 'core', sloErrorRatePct: 0.1, sloP99Ms: 400 },
    { id: 'svc-checkout', name: 'Checkout', tier: 'critical', region: 'eu-west', team: 'commerce', sloErrorRatePct: 0.5, sloP99Ms: 500 },
    { id: 'svc-gateway', name: 'API Gateway', tier: 'critical', region: 'us-east', team: 'core', sloErrorRatePct: 0.5, sloP99Ms: 250 },
    { id: 'svc-search', name: 'Search', tier: 'high', region: 'us-west', team: 'commerce', sloErrorRatePct: 1.0, sloP99Ms: 350 },
    { id: 'svc-catalog', name: 'Catalog', tier: 'high', region: 'eu-west', team: 'commerce', sloErrorRatePct: 1.0, sloP99Ms: 300 },
    { id: 'svc-inventory', name: 'Inventory', tier: 'high', region: 'eu-west', team: 'commerce', sloErrorRatePct: 1.0, sloP99Ms: 400 },
    { id: 'svc-recommend', name: 'Recommendations', tier: 'standard', region: 'us-west', team: 'commerce', sloErrorRatePct: 2.0, sloP99Ms: 600 },
    { id: 'svc-email', name: 'Notifications', tier: 'standard', region: 'eu-central', team: 'platform', sloErrorRatePct: 3.0, sloP99Ms: 800 },
    { id: 'svc-analytics', name: 'Analytics', tier: 'standard', region: 'us-east', team: 'platform', sloErrorRatePct: 5.0, sloP99Ms: 1000 },
  ],
  metrics: {
    'svc-auth': { errorRatePct: 0.2, p99Ms: 280, cpuPct: 45, rps: 1200 },
    'svc-payments': { errorRatePct: 0.05, p99Ms: 390, cpuPct: 55, rps: 800 },
    'svc-checkout': { errorRatePct: 1.2, p99Ms: 620, cpuPct: 78, rps: 950 },
    'svc-gateway': { errorRatePct: 0.3, p99Ms: 240, cpuPct: 50, rps: 3000 },
    'svc-search': { errorRatePct: 0.8, p99Ms: 410, cpuPct: 60, rps: 2000 },
    'svc-catalog': { errorRatePct: 0.5, p99Ms: 290, cpuPct: 40, rps: 1500 },
    'svc-inventory': { errorRatePct: 1.5, p99Ms: 380, cpuPct: 70, rps: 700 },
    'svc-recommend': { errorRatePct: 2.5, p99Ms: 550, cpuPct: 82, rps: 600 },
    'svc-email': { errorRatePct: 1.0, p99Ms: 700, cpuPct: 30, rps: 200 },
    'svc-analytics': { errorRatePct: 4.0, p99Ms: 1200, cpuPct: 25, rps: 150 },
  },
  deploys: [
    { id: 'd1', service: 'svc-checkout', version: 'v2.3.1', timestamp: '2026-07-20T09:00:00Z', status: 'success' },
    { id: 'd2', service: 'svc-checkout', version: 'v2.4.0', timestamp: '2026-07-20T14:30:00Z', status: 'success' },
    { id: 'd3', service: 'svc-search', version: 'v5.1.0', timestamp: '2026-07-20T11:00:00Z', status: 'success' },
    { id: 'd4', service: 'svc-recommend', version: 'v1.9.2', timestamp: '2026-07-19T22:00:00Z', status: 'success' },
    { id: 'd5', service: 'svc-recommend', version: 'v2.0.0', timestamp: '2026-07-20T13:15:00Z', status: 'failed' },
    { id: 'd6', service: 'svc-inventory', version: 'v3.2.0', timestamp: '2026-07-20T08:45:00Z', status: 'success' },
    { id: 'd7', service: 'svc-analytics', version: 'v0.9.9', timestamp: '2026-07-18T10:00:00Z', status: 'success' },
    { id: 'd8', service: 'svc-payments', version: 'v4.0.1', timestamp: '2026-07-20T12:00:00Z', status: 'success' },
    { id: 'd9', service: 'svc-auth', version: 'v6.1.0', timestamp: '2026-07-20T07:30:00Z', status: 'success' },
    { id: 'd10', service: 'svc-gateway', version: 'v8.0.0', timestamp: '2026-07-20T06:00:00Z', status: 'success' },
  ],
  alerts: [
    { id: 'a1', service: 'svc-checkout', severity: 'critical', state: 'firing', metric: 'p99Ms' },
    { id: 'a2', service: 'svc-checkout', severity: 'warning', state: 'firing', metric: 'errorRatePct' },
    { id: 'a3', service: 'svc-recommend', severity: 'warning', state: 'firing', metric: 'errorRatePct' },
    { id: 'a4', service: 'svc-inventory', severity: 'critical', state: 'firing', metric: 'errorRatePct' },
    { id: 'a5', service: 'svc-analytics', severity: 'critical', state: 'firing', metric: 'p99Ms' },
    { id: 'a6', service: 'svc-search', severity: 'warning', state: 'firing', metric: 'p99Ms' },
    { id: 'a7', service: 'svc-email', severity: 'info', state: 'resolved', metric: 'p99Ms' },
    { id: 'a8', service: 'svc-payments', severity: 'warning', state: 'acked', metric: 'errorRatePct' },
  ],
  oncall: {
    core: { primary: 'Alice Chen', secondary: 'Bob Diaz' },
    commerce: { primary: 'Carol Fox', secondary: 'Dan Green' },
    platform: { primary: 'Eve Ho', secondary: 'Frank Ives' },
  },
  nextDeployId: 11,
};

const TIERS = ['critical', 'high', 'standard'] as const;
const REGIONS = ['us-east', 'us-west', 'eu-west', 'eu-central'] as const;
const TEAMS = ['core', 'commerce', 'platform'] as const;
const DEPLOY_STATUSES = ['success', 'failed', 'rolled_back', 'in_progress'] as const;
const ALERT_SEVERITIES = ['critical', 'warning', 'info'] as const;
const ALERT_STATES = ['firing', 'acked', 'resolved'] as const;
const METRIC_NAMES = ['errorRatePct', 'p99Ms', 'cpuPct', 'rps'] as const;

function cloneSnapshot(s: FleetSnapshot): FleetSnapshot {
  return structuredClone(s);
}

/** Mutable fleet world shared by all host tools for one trial. */
export class FleetWorld implements BenchWorld<FleetSnapshot> {
  private state: FleetSnapshot;
  private callLog: string[] = [];
  hostCalls = 0;

  constructor() {
    this.state = cloneSnapshot(INITIAL);
  }

  reset(): void {
    this.state = cloneSnapshot(INITIAL);
    this.callLog = [];
    this.hostCalls = 0;
  }

  snapshot(): FleetSnapshot {
    return cloneSnapshot(this.state);
  }

  getCallLog(): string[] {
    return [...this.callLog];
  }

  private track(name: string): void {
    this.hostCalls += 1;
    this.callLog.push(name);
  }

  private requireService(id: string): Service {
    const service = this.state.services.find((s) => s.id === id);
    if (!service) throw new Error(`Unknown service id: ${id}`);
    return service;
  }

  createTools(): AnyTool[] {
    const world = this;

    const listServices = defineTool({
      name: 'listServices',
      description:
        'List services in the fleet. All filters are optional and combined with AND; ' +
        'call it without arguments to list every service.',
      input: z.object({
        tier: z.enum(TIERS).optional(),
        region: z.enum(REGIONS).optional(),
        team: z.enum(TEAMS).optional(),
      }),
      output: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          tier: z.enum(TIERS),
          region: z.enum(REGIONS),
          team: z.enum(TEAMS),
        }),
      ),
      impl: async ({ tier, region, team }) => {
        world.track('listServices');
        return world.state.services
          .filter((s) => !tier || s.tier === tier)
          .filter((s) => !region || s.region === region)
          .filter((s) => !team || s.team === team)
          .map(({ id, name, tier: t, region: r, team: tm }) => ({
            id,
            name,
            tier: t,
            region: r,
            team: tm,
          }));
      },
    });

    const getService = defineTool({
      name: 'getService',
      description: 'Get full details for one service, including its SLO targets. Throws if the id is unknown.',
      input: z.object({ id: z.string() }),
      output: z.object({
        id: z.string(),
        name: z.string(),
        tier: z.enum(TIERS),
        region: z.enum(REGIONS),
        team: z.enum(TEAMS),
        sloErrorRatePct: z.number(),
        sloP99Ms: z.number(),
      }),
      impl: async ({ id }) => {
        world.track('getService');
        return world.requireService(id);
      },
    });

    const getMetrics = defineTool({
      name: 'getMetrics',
      description: 'Current live metrics for a service (error rate %, p99 latency ms, CPU %, requests/sec).',
      input: z.object({ serviceId: z.string() }),
      output: z.object({
        errorRatePct: z.number(),
        p99Ms: z.number(),
        cpuPct: z.number(),
        rps: z.number(),
      }),
      impl: async ({ serviceId }) => {
        world.track('getMetrics');
        world.requireService(serviceId);
        return world.state.metrics[serviceId]!;
      },
    });

    const getSlo = defineTool({
      name: 'getSlo',
      description: 'SLO targets for a service (max error rate %, max p99 latency ms).',
      input: z.object({ serviceId: z.string() }),
      output: z.object({ sloErrorRatePct: z.number(), sloP99Ms: z.number() }),
      impl: async ({ serviceId }) => {
        world.track('getSlo');
        const svc = world.requireService(serviceId);
        return { sloErrorRatePct: svc.sloErrorRatePct, sloP99Ms: svc.sloP99Ms };
      },
    });

    const getDeploys = defineTool({
      name: 'getDeploys',
      description: 'Deploy history for a service, optionally filtered by status. Newest first.',
      input: z.object({
        serviceId: z.string(),
        status: z.enum(DEPLOY_STATUSES).optional(),
      }),
      output: z.array(
        z.object({
          id: z.string(),
          service: z.string(),
          version: z.string(),
          timestamp: z.string(),
          status: z.enum(DEPLOY_STATUSES),
        }),
      ),
      impl: async ({ serviceId, status }) => {
        world.track('getDeploys');
        return world.state.deploys
          .filter((d) => d.service === serviceId)
          .filter((d) => !status || d.status === status)
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      },
    });

    const listAlerts = defineTool({
      name: 'listAlerts',
      description:
        'List alerts. All filters are optional and combined with AND; call it without arguments to list every alert.',
      input: z.object({
        service: z.string().optional(),
        severity: z.enum(ALERT_SEVERITIES).optional(),
        state: z.enum(ALERT_STATES).optional(),
      }),
      output: z.array(
        z.object({
          id: z.string(),
          service: z.string(),
          severity: z.enum(ALERT_SEVERITIES),
          state: z.enum(ALERT_STATES),
          metric: z.enum(METRIC_NAMES),
        }),
      ),
      impl: async ({ service, severity, state }) => {
        world.track('listAlerts');
        return world.state.alerts
          .filter((a) => !service || a.service === service)
          .filter((a) => !severity || a.severity === severity)
          .filter((a) => !state || a.state === state);
      },
    });

    const getOncall = defineTool({
      name: 'getOncall',
      description: 'Current on-call responders (primary and secondary) for a team. Throws if the team is unknown.',
      input: z.object({ team: z.enum(TEAMS) }),
      output: z.object({ primary: z.string(), secondary: z.string() }),
      impl: async ({ team }) => {
        world.track('getOncall');
        const entry = world.state.oncall[team];
        if (!entry) throw new Error(`Unknown team: ${team}`);
        return entry;
      },
    });

    const ackAlert = defineTool({
      name: 'ackAlert',
      description: 'Acknowledge a firing alert. Sets its state to "acked". Throws if the alert is unknown or already resolved.',
      input: z.object({ alertId: z.string() }),
      output: z.object({ alertId: z.string(), state: z.enum(ALERT_STATES) }),
      impl: async ({ alertId }) => {
        world.track('ackAlert');
        const alert = world.state.alerts.find((a) => a.id === alertId);
        if (!alert) throw new Error(`Unknown alert id: ${alertId}`);
        if (alert.state === 'resolved') throw new Error(`Alert ${alertId} is already resolved`);
        alert.state = 'acked';
        return { alertId: alert.id, state: alert.state };
      },
    });

    const triggerRollback = defineTool({
      name: 'triggerRollback',
      description:
        'Roll back a service to the deploy before its latest successful one — marks that latest successful deploy as "rolled_back". Throws if the service is unknown or has no successful deploy to roll back.',
      input: z.object({ serviceId: z.string() }),
      output: z.object({
        serviceId: z.string(),
        deployId: z.string(),
        version: z.string(),
        status: z.enum(DEPLOY_STATUSES),
      }),
      impl: async ({ serviceId }) => {
        world.track('triggerRollback');
        world.requireService(serviceId);
        const candidate = world.state.deploys
          .filter((d) => d.service === serviceId && d.status === 'success')
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
        if (!candidate) throw new Error(`No successful deploy to roll back for ${serviceId}`);
        candidate.status = 'rolled_back';
        return {
          serviceId,
          deployId: candidate.id,
          version: candidate.version,
          status: candidate.status,
        };
      },
    });

    const errorBudgetRemaining = defineTool({
      name: 'errorBudgetRemaining',
      description:
        'Remaining error budget for a service as a percentage: (1 − errorRate / sloErrorRate) × 100, floored at 0.',
      input: z.object({ serviceId: z.string() }),
      output: z.number(),
      impl: async ({ serviceId }) => {
        world.track('errorBudgetRemaining');
        const svc = world.requireService(serviceId);
        const m = world.state.metrics[serviceId]!;
        return Math.max(0, Math.round((1 - m.errorRatePct / svc.sloErrorRatePct) * 100 * 100) / 100);
      },
    });

    const convertUnit = defineTool({
      name: 'convertUnit',
      description: 'Convert a time value between milliseconds and seconds.',
      input: z.object({
        value: z.number(),
        from: z.enum(['ms', 's']),
        to: z.enum(['ms', 's']),
      }),
      output: z.number(),
      impl: async ({ value, from, to }) => {
        world.track('convertUnit');
        if (from === to) return value;
        return from === 'ms' ? value / 1000 : value * 1000;
      },
    });

    return [
      listServices,
      getService,
      getMetrics,
      getSlo,
      getDeploys,
      listAlerts,
      getOncall,
      ackAlert,
      triggerRollback,
      errorBudgetRemaining,
      convertUnit,
    ];
  }

  createRuntime(): ToolweaveRuntime {
    return createRuntime({
      tools: this.createTools(),
      checker: 'tsgo',
      maxRepairs: 2,
      limits: { timeoutMs: 5_000, memoryMb: 32 },
    });
  }
}

/** Reference snapshots computed from INITIAL for deterministic graders. */
export function initialServices(): Service[] {
  return cloneSnapshot(INITIAL).services;
}

export function initialMetrics(): Record<string, Metrics> {
  return cloneSnapshot(INITIAL).metrics;
}

export function initialAlerts(): Alert[] {
  return cloneSnapshot(INITIAL).alerts;
}

export function initialDeploys(): Deploy[] {
  return cloneSnapshot(INITIAL).deploys;
}

export function initialOncall(): Record<string, { primary: string; secondary: string }> {
  return cloneSnapshot(INITIAL).oncall;
}

/** True when a service is breaching either its error-rate or its latency SLO. */
export function breachesSlo(svc: Service, m: Metrics): boolean {
  return m.errorRatePct > svc.sloErrorRatePct || m.p99Ms > svc.sloP99Ms;
}
