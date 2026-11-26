/**
 * Product-analytics event-warehouse backend for the classic vs code-mode
 * benchmark. Unlike the shop/fleet worlds, the tools here are deliberately
 * "dumb": they return RAW, PAGINATED rows and do no server-side aggregation.
 * The model must page through thousands of events/orders and compute funnels,
 * percentiles, joins, and dedup itself — work classic mode does in-context
 * (expensive + error-prone) and code-mode does inside the sandbox (cheap +
 * exact). The dataset is generated once from a fixed seed so oracles are exact.
 */
import { z } from 'zod';
import { createRuntime, defineTool, type AnyTool, type ToolweaveRuntime } from 'toolweave';
import type { BenchWorld } from '../types';

export type Country = 'US' | 'DE' | 'GB' | 'FR' | 'JP';
export type Plan = 'free' | 'pro' | 'enterprise';
export type Currency = 'USD' | 'EUR' | 'GBP' | 'JPY';
export type EventType = 'view' | 'add_to_cart' | 'purchase' | 'session';
export type OrderStatus = 'completed' | 'refunded' | 'pending';

export interface User {
  id: string;
  country: Country;
  plan: Plan;
  signupTs: number;
}

export interface WEvent {
  id: string;
  userId: string;
  ts: number;
  type: EventType;
  props: { durationMs?: number };
}

export interface Order {
  id: string;
  userId: string;
  ts: number;
  amountCents: number;
  currency: Currency;
  status: OrderStatus;
}

export interface WarehouseSnapshot {
  users: User[];
  events: WEvent[];
  orders: Order[];
  rates: Record<Currency, number>;
}

export const EVENT_TYPES: EventType[] = ['view', 'add_to_cart', 'purchase', 'session'];
export const PAGE_SIZE = 100;

const DAY = 86_400_000;
const START = Date.UTC(2026, 5, 1); // 2026-06-01T00:00:00Z

/** Windows referenced by the tasks (epoch ms), derived from the fixed base. */
export const WINDOW_START = START + 7 * DAY;
export const WINDOW_END = START + 21 * DAY;
export const COHORT_START = START;
export const COHORT_SIGNUP_END = START + 7 * DAY;
export const RETAIN_START = START + 7 * DAY;
export const RETAIN_END = START + 14 * DAY;

// Deterministic PRNG (mulberry32) so the generated warehouse is identical every
// run — the tools and the graders/oracles then reduce over the same data.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES: Country[] = ['US', 'DE', 'GB', 'FR', 'JP'];
const PLANS: Plan[] = ['free', 'pro', 'enterprise'];
const CURRENCY_BY_COUNTRY: Record<Country, Currency> = {
  US: 'USD',
  DE: 'EUR',
  FR: 'EUR',
  GB: 'GBP',
  JP: 'JPY',
};

function generate(): WarehouseSnapshot {
  const rnd = mulberry32(0x9e3779b9);
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]!;
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));

  const users: User[] = [];
  for (let i = 0; i < 90; i++) {
    const country = pick(COUNTRIES);
    users.push({
      id: `u${i + 1}`,
      country,
      plan: pick(PLANS),
      signupTs: START + int(0, 27) * DAY + int(0, DAY - 1),
    });
  }

  const events: WEvent[] = [];
  const orders: Order[] = [];
  let eventCounter = 0;
  let orderCounter = 0;

  for (const user of users) {
    const currency = CURRENCY_BY_COUNTRY[user.country];
    const sessions = int(4, 18);
    for (let s = 0; s < sessions; s++) {
      const sessionStart = user.signupTs + int(0, 25) * DAY + int(0, DAY - 1);
      const durationMs = int(30_000, 1_800_000);
      events.push({ id: `e${++eventCounter}`, userId: user.id, ts: sessionStart, type: 'view', props: {} });

      if (rnd() < 0.55) {
        const cartTs = sessionStart + int(1_000, 60_000);
        events.push({ id: `e${++eventCounter}`, userId: user.id, ts: cartTs, type: 'add_to_cart', props: {} });

        if (rnd() < 0.45) {
          const purchaseTs = cartTs + int(1_000, 120_000);
          events.push({ id: `e${++eventCounter}`, userId: user.id, ts: purchaseTs, type: 'purchase', props: {} });
          const amountCents = int(500, 50_000);
          const status: OrderStatus = rnd() < 0.8 ? 'completed' : rnd() < 0.5 ? 'pending' : 'refunded';
          orders.push({ id: `o${++orderCounter}`, userId: user.id, ts: purchaseTs, amountCents, currency, status });
        }
      }

      events.push({
        id: `e${++eventCounter}`,
        userId: user.id,
        ts: sessionStart + durationMs,
        type: 'session',
        props: { durationMs },
      });
    }
  }

  // Inject a few duplicate charges (same user + amount within 60s) so the
  // duplicate-detection task has a non-trivial, exact answer.
  const completed = orders.filter((o) => o.status === 'completed');
  for (let d = 0; d < 6 && d < completed.length; d++) {
    const base = completed[Math.floor(rnd() * completed.length)]!;
    orders.push({
      id: `o${++orderCounter}`,
      userId: base.userId,
      ts: base.ts + int(1_000, 55_000),
      amountCents: base.amountCents,
      currency: base.currency,
      status: 'completed',
    });
  }

  events.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  orders.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));

  return {
    users,
    events,
    orders,
    rates: { USD: 1, EUR: 1.08, GBP: 1.27, JPY: 0.0067 },
  };
}

const INITIAL: WarehouseSnapshot = generate();

function cloneSnapshot(s: WarehouseSnapshot): WarehouseSnapshot {
  return structuredClone(s);
}

/** Read-only analytics world: primitive paginated data access, host calls counted. */
export class WarehouseWorld implements BenchWorld<WarehouseSnapshot> {
  private callLog: string[] = [];
  hostCalls = 0;

  reset(): void {
    this.callLog = [];
    this.hostCalls = 0;
  }

  snapshot(): WarehouseSnapshot {
    return cloneSnapshot(INITIAL);
  }

  getCallLog(): string[] {
    return [...this.callLog];
  }

  private track(name: string): void {
    this.hostCalls += 1;
    this.callLog.push(name);
  }

  createTools(): AnyTool[] {
    const world = this;
    const eventOut = z.object({
      id: z.string(),
      userId: z.string(),
      ts: z.number().describe('Epoch milliseconds'),
      type: z.enum(EVENT_TYPES),
      props: z.object({ durationMs: z.number().optional() }),
    });

    const listEvents = defineTool({
      name: 'listEvents',
      description:
        `Page through raw events, oldest first, ${PAGE_SIZE} per page. Optional filters narrow ` +
        'rows (they do NOT aggregate). Pass the returned nextCursor to get the next page; when ' +
        'nextCursor is absent you have all matching events.',
      input: z.object({
        type: z.string().optional().describe("Event type filter, e.g. 'view' | 'add_to_cart' | 'purchase' | 'session'"),
        sinceTs: z.number().optional().describe('Keep events with ts >= sinceTs (epoch ms)'),
        untilTs: z.number().optional().describe('Keep events with ts < untilTs (epoch ms)'),
        cursor: z.string().optional().describe('Opaque page cursor from the previous call'),
      }),
      output: z.object({ events: z.array(eventOut), nextCursor: z.string().optional() }),
      impl: async ({ type, sinceTs, untilTs, cursor }) => {
        world.track('listEvents');
        if (type !== undefined && !EVENT_TYPES.includes(type as EventType)) {
          throw new Error(`Unknown event type: ${type}`);
        }
        let rows = INITIAL.events;
        if (type !== undefined) rows = rows.filter((e) => e.type === type);
        if (sinceTs !== undefined) rows = rows.filter((e) => e.ts >= sinceTs);
        if (untilTs !== undefined) rows = rows.filter((e) => e.ts < untilTs);
        const offset = cursor ? Number(cursor) : 0;
        const page = rows.slice(offset, offset + PAGE_SIZE);
        const next = offset + PAGE_SIZE;
        return { events: page, nextCursor: next < rows.length ? String(next) : undefined };
      },
    });

    const listUsers = defineTool({
      name: 'listUsers',
      description: `Page through all users, ${PAGE_SIZE} per page. Pass nextCursor for the next page.`,
      input: z.object({ cursor: z.string().optional() }),
      output: z.object({
        users: z.array(
          z.object({
            id: z.string(),
            country: z.enum(COUNTRIES),
            plan: z.enum(PLANS),
            signupTs: z.number().describe('Epoch milliseconds'),
          }),
        ),
        nextCursor: z.string().optional(),
      }),
      impl: async ({ cursor }) => {
        world.track('listUsers');
        const offset = cursor ? Number(cursor) : 0;
        const page = INITIAL.users.slice(offset, offset + PAGE_SIZE);
        const next = offset + PAGE_SIZE;
        return { users: page, nextCursor: next < INITIAL.users.length ? String(next) : undefined };
      },
    });

    const listOrders = defineTool({
      name: 'listOrders',
      description:
        `Page through raw orders, oldest first, ${PAGE_SIZE} per page. Optional status filter. ` +
        'Pass nextCursor for the next page.',
      input: z.object({
        status: z.enum(['completed', 'refunded', 'pending']).optional(),
        cursor: z.string().optional(),
      }),
      output: z.object({
        orders: z.array(
          z.object({
            id: z.string(),
            userId: z.string(),
            ts: z.number().describe('Epoch milliseconds'),
            amountCents: z.number(),
            currency: z.enum(['USD', 'EUR', 'GBP', 'JPY']),
            status: z.enum(['completed', 'refunded', 'pending']),
          }),
        ),
        nextCursor: z.string().optional(),
      }),
      impl: async ({ status, cursor }) => {
        world.track('listOrders');
        let rows = INITIAL.orders;
        if (status !== undefined) rows = rows.filter((o) => o.status === status);
        const offset = cursor ? Number(cursor) : 0;
        const page = rows.slice(offset, offset + PAGE_SIZE);
        const next = offset + PAGE_SIZE;
        return { orders: page, nextCursor: next < rows.length ? String(next) : undefined };
      },
    });

    const getExchangeRates = defineTool({
      name: 'getExchangeRates',
      description: 'Multiplier from each currency to USD (usd = amount_in_currency * rate).',
      input: z.object({}),
      output: z.object({ USD: z.number(), EUR: z.number(), GBP: z.number(), JPY: z.number() }),
      impl: async () => {
        world.track('getExchangeRates');
        return INITIAL.rates;
      },
    });

    return [listEvents, listUsers, listOrders, getExchangeRates];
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

// ---- Reference computations (shared by graders and the smoke oracle) --------
// Each reduces over the fixed INITIAL dataset, so every task has one exact
// answer that a correct agent program must reproduce.

export function refDistinctActiveUsers(): number {
  const s = new Set<string>();
  for (const e of INITIAL.events) {
    if (e.type === 'view' && e.ts >= WINDOW_START && e.ts < WINDOW_END) s.add(e.userId);
  }
  return s.size;
}

export function refP95SessionMs(): number {
  const durs = INITIAL.events
    .filter((e) => e.type === 'session')
    .map((e) => e.props.durationMs!)
    .sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * durs.length); // 1-based nearest-rank
  return durs[rank - 1]!;
}

export function refFunnel(): { viewers: number; converted: number; rate: number } {
  const byUser = new Map<string, WEvent[]>();
  for (const e of INITIAL.events) {
    const list = byUser.get(e.userId);
    if (list) list.push(e);
    else byUser.set(e.userId, [e]);
  }
  let viewers = 0;
  let converted = 0;
  for (const evs of byUser.values()) {
    const sorted = [...evs].sort((a, b) => a.ts - b.ts);
    if (!sorted.some((e) => e.type === 'view')) continue;
    viewers += 1;
    let stage = 0;
    for (const e of sorted) {
      if (stage === 0 && e.type === 'view') stage = 1;
      else if (stage === 1 && e.type === 'add_to_cart') stage = 2;
      else if (stage === 2 && e.type === 'purchase') {
        stage = 3;
        break;
      }
    }
    if (stage === 3) converted += 1;
  }
  return { viewers, converted, rate: Math.round((converted / viewers) * 10000) / 10000 };
}

export function refTopCountryRevenue(): { countries: Array<{ country: Country; usd: number }> } {
  const country = new Map(INITIAL.users.map((u) => [u.id, u.country]));
  const totals = new Map<Country, number>();
  for (const o of INITIAL.orders) {
    if (o.status !== 'completed') continue;
    const c = country.get(o.userId)!;
    totals.set(c, (totals.get(c) ?? 0) + (o.amountCents / 100) * INITIAL.rates[o.currency]);
  }
  const ranked = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([c, usd]) => ({ country: c, usd: Math.round(usd * 100) / 100 }));
  return { countries: ranked };
}

export function refDuplicateCharges(): { orderIds: string[]; count: number } {
  const completed = INITIAL.orders.filter((o) => o.status === 'completed');
  const dup = new Set<string>();
  for (let i = 0; i < completed.length; i++) {
    for (let j = 0; j < completed.length; j++) {
      if (i === j) continue;
      const a = completed[i]!;
      const b = completed[j]!;
      if (a.userId === b.userId && a.amountCents === b.amountCents && Math.abs(a.ts - b.ts) <= 60_000) {
        dup.add(a.id);
      }
    }
  }
  const orderIds = [...dup].sort();
  return { orderIds, count: orderIds.length };
}

export function refRetention7d(): { cohortSize: number; retained: number; rate: number } {
  const cohort = INITIAL.users.filter(
    (u) => u.signupTs >= COHORT_START && u.signupTs < COHORT_SIGNUP_END,
  );
  const cohortIds = new Set(cohort.map((u) => u.id));
  const retainedIds = new Set<string>();
  for (const e of INITIAL.events) {
    if (cohortIds.has(e.userId) && e.ts >= RETAIN_START && e.ts < RETAIN_END) retainedIds.add(e.userId);
  }
  const cohortSize = cohort.length;
  const retained = retainedIds.size;
  return { cohortSize, retained, rate: cohortSize ? Math.round((retained / cohortSize) * 10000) / 10000 : 0 };
}

export function refBusiestHour(): { hour: number; count: number } {
  const counts = new Array(24).fill(0);
  for (const e of INITIAL.events) {
    if (e.type === 'view') counts[Math.floor((e.ts % DAY) / 3_600_000)] += 1;
  }
  let hour = 0;
  for (let h = 1; h < 24; h++) if (counts[h] > counts[hour]) hour = h;
  return { hour, count: counts[hour] };
}

export function refEventTypeBreakdown(): { counts: Record<string, number>; total: number } {
  const counts: Record<string, number> = {};
  for (const e of INITIAL.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
  return { counts, total: INITIAL.events.length };
}
