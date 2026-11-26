import { fleetDomain } from './fleet';
import { shopDomain } from './shop';
import type { Domain } from './types';
import { warehouseDomain } from './warehouse';

export const DEFAULT_DOMAIN = 'shop';

export const DOMAINS: Record<string, Domain> = {
  shop: shopDomain,
  fleet: fleetDomain,
  warehouse: warehouseDomain,
};

export function getDomain(id: string = DEFAULT_DOMAIN): Domain {
  const domain = DOMAINS[id];
  if (!domain) {
    throw new Error(`Unknown domain: ${id} (have ${Object.keys(DOMAINS).join(', ')})`);
  }
  return domain;
}

export type { Domain, BenchWorld } from './types';
