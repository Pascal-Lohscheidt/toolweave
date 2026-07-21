/**
 * Shared outdoor-shop backend for the classic vs code-mode benchmark.
 * Same defineTool impls for both arms; state can be reset between trials
 * and host invocations are counted for efficiency metrics.
 */
import { z } from 'zod';
import { createRuntime, defineTool, type AnyTool, type ToolweaveRuntime } from 'toolweave';

export type Category = 'outdoor' | 'apparel' | 'electronics' | 'nutrition';

export interface Product {
  id: string;
  name: string;
  category: Category;
  price: number;
  weightKg: number;
  tags: string[];
  description: string;
}

export interface Order {
  orderId: string;
  customerId: string;
  status: 'pending' | 'shipped' | 'delivered' | 'cancelled';
  items: Array<{ productId: string; quantity: number; unitPrice: number }>;
  total: number;
}

export interface ShopSnapshot {
  catalog: Product[];
  inventory: Record<string, Record<string, number>>;
  reviews: Record<string, Array<{ author: string; rating: number; text: string }>>;
  customers: Array<{
    id: string;
    name: string;
    email: string;
    tier: 'standard' | 'gold';
    address: { city: string; country: 'DE' | 'AT' | 'CH' | 'FR' | 'NL' };
  }>;
  orders: Order[];
  discountCodes: Record<string, { percent: number; expired: boolean }>;
  nextOrderId: number;
}

const INITIAL: ShopSnapshot = {
  catalog: [
    {
      id: 'p1',
      name: 'Trail Backpack 30L',
      category: 'outdoor',
      price: 89,
      weightKg: 1.1,
      tags: ['hiking', 'bestseller'],
      description: 'Lightweight 30L pack with rain cover.',
    },
    {
      id: 'p2',
      name: 'Titanium Mug',
      category: 'outdoor',
      price: 24,
      weightKg: 0.12,
      tags: ['camping', 'ultralight'],
      description: 'Single-wall titanium mug, 450ml.',
    },
    {
      id: 'p3',
      name: 'Merino Hoodie',
      category: 'apparel',
      price: 120,
      weightKg: 0.4,
      tags: ['merino', 'bestseller'],
      description: 'Midweight merino hoodie for shoulder seasons.',
    },
    {
      id: 'p4',
      name: 'Headlamp Pro',
      category: 'electronics',
      price: 45,
      weightKg: 0.09,
      tags: ['hiking', 'night'],
      description: '600-lumen rechargeable headlamp, IPX7.',
    },
    {
      id: 'p5',
      name: 'Rain Shell',
      category: 'apparel',
      price: 99,
      weightKg: 0.3,
      tags: ['rain', 'packable'],
      description: '2.5-layer packable rain jacket.',
    },
    {
      id: 'p6',
      name: 'Trekking Poles',
      category: 'outdoor',
      price: 59,
      weightKg: 0.5,
      tags: ['hiking'],
      description: 'Carbon telescopic poles, pair.',
    },
    {
      id: 'p7',
      name: 'GPS Watch Terra',
      category: 'electronics',
      price: 249,
      weightKg: 0.06,
      tags: ['navigation', 'bestseller'],
      description: 'Multi-band GPS watch, 40h battery.',
    },
    {
      id: 'p8',
      name: 'Energy Bar Box (12)',
      category: 'nutrition',
      price: 21,
      weightKg: 0.7,
      tags: ['snack'],
      description: 'A dozen oat-date energy bars.',
    },
    {
      id: 'p9',
      name: 'Electrolyte Mix',
      category: 'nutrition',
      price: 14,
      weightKg: 0.3,
      tags: ['hydration'],
      description: 'Citrus electrolyte drink mix, 20 servings.',
    },
    {
      id: 'p10',
      name: 'Down Jacket 700',
      category: 'apparel',
      price: 189,
      weightKg: 0.45,
      tags: ['insulation', 'packable'],
      description: '700-fill down jacket with stuff sack.',
    },
    {
      id: 'p11',
      name: 'Camp Stove Mini',
      category: 'outdoor',
      price: 39,
      weightKg: 0.11,
      tags: ['camping', 'ultralight'],
      description: 'Pocket-size canister stove, 3000W.',
    },
    {
      id: 'p12',
      name: 'Solar Charger 20W',
      category: 'electronics',
      price: 65,
      weightKg: 0.55,
      tags: ['camping', 'power'],
      description: 'Foldable 20W solar panel with dual USB.',
    },
    {
      id: 'p13',
      name: 'Ultralight Tent 2P',
      category: 'outdoor',
      price: 329,
      weightKg: 1.2,
      tags: ['camping', 'ultralight', 'bestseller'],
      description: 'Two-person freestanding tent, 1.2kg.',
    },
    {
      id: 'p14',
      name: 'Trail Socks Pack',
      category: 'apparel',
      price: 28,
      weightKg: 0.15,
      tags: ['hiking', 'merino'],
      description: 'Three-pair merino hiking socks.',
    },
    {
      id: 'p15',
      name: 'Protein Trail Mix',
      category: 'nutrition',
      price: 11,
      weightKg: 0.4,
      tags: ['snack', 'hiking'],
      description: 'Nuts, seeds, and dark chocolate bites.',
    },
    {
      id: 'p16',
      name: 'Power Bank 20k',
      category: 'electronics',
      price: 49,
      weightKg: 0.35,
      tags: ['power', 'camping'],
      description: '20000mAh USB-C PD power bank.',
    },
  ],
  inventory: {
    p1: { berlin: 3, munich: 0 },
    p2: { berlin: 0, munich: 0 },
    p3: { berlin: 8, munich: 4 },
    p4: { berlin: 5, munich: 2 },
    p5: { berlin: 0, munich: 0 },
    p6: { berlin: 2, munich: 3 },
    p7: { berlin: 1, munich: 1 },
    p8: { berlin: 40, munich: 25 },
    p9: { berlin: 0, munich: 18 },
    p10: { berlin: 6, munich: 0 },
    p11: { berlin: 9, munich: 7 },
    p12: { berlin: 0, munich: 2 },
    p13: { berlin: 2, munich: 1 },
    p14: { berlin: 20, munich: 12 },
    p15: { berlin: 15, munich: 10 },
    p16: { berlin: 4, munich: 0 },
  },
  reviews: {
    p1: [
      { author: 'anna', rating: 5, text: 'Carried it across the Alps, zero complaints.' },
      { author: 'jonas', rating: 4, text: 'Great pack, hip belt could be softer.' },
    ],
    p3: [{ author: 'mira', rating: 5, text: 'Warm, no itch, wear it daily.' }],
    p4: [
      { author: 'tom', rating: 4, text: 'Bright and light.' },
      { author: 'lea', rating: 2, text: 'Battery indicator is confusing.' },
      { author: 'sam', rating: 5, text: 'Survived a rainstorm, still perfect.' },
    ],
    p7: [{ author: 'nils', rating: 5, text: 'Locks GPS in seconds, battery claim holds.' }],
    p8: [{ author: 'anna', rating: 3, text: 'Tasty but a bit dry.' }],
    p10: [
      { author: 'kim', rating: 5, text: 'Unreasonably warm for the weight.' },
      { author: 'jonas', rating: 4, text: 'Packs tiny. Zipper feels delicate.' },
    ],
    p13: [{ author: 'lea', rating: 5, text: 'Storm-proof and tiny packed.' }],
    p16: [{ author: 'tom', rating: 4, text: 'Charges the watch twice over.' }],
  },
  customers: [
    {
      id: 'c1',
      name: 'Anna Keller',
      email: 'anna@example.com',
      tier: 'gold',
      address: { city: 'Berlin', country: 'DE' },
    },
    {
      id: 'c2',
      name: 'Jonas Weber',
      email: 'jonas@example.com',
      tier: 'standard',
      address: { city: 'Vienna', country: 'AT' },
    },
    {
      id: 'c3',
      name: 'Mira Sato',
      email: 'mira@example.com',
      tier: 'standard',
      address: { city: 'Zurich', country: 'CH' },
    },
  ],
  orders: [
    {
      orderId: 'o100',
      customerId: 'c1',
      status: 'delivered',
      items: [
        { productId: 'p1', quantity: 1, unitPrice: 89 },
        { productId: 'p8', quantity: 2, unitPrice: 21 },
      ],
      total: 131,
    },
    {
      orderId: 'o101',
      customerId: 'c1',
      status: 'shipped',
      items: [{ productId: 'p4', quantity: 1, unitPrice: 45 }],
      total: 45,
    },
    {
      orderId: 'o102',
      customerId: 'c2',
      status: 'pending',
      items: [{ productId: 'p10', quantity: 1, unitPrice: 189 }],
      total: 189,
    },
  ],
  discountCodes: {
    SUMMER10: { percent: 10, expired: false },
    GOLD15: { percent: 15, expired: false },
    WINTER20: { percent: 20, expired: true },
  },
  nextOrderId: 103,
};

const fxRates = { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.94 } as const;
const shipping = {
  base: { DE: 4, AT: 6, CH: 9, FR: 7, NL: 6 },
  perKg: 1.5,
  express: { multiplier: 2.2, etaDays: 1 },
  standardEtaDays: { DE: 2, AT: 3, CH: 5, FR: 4, NL: 3 },
};

function cloneSnapshot(s: ShopSnapshot): ShopSnapshot {
  return structuredClone(s);
}

/** Mutable shop world shared by all host tools for one trial. */
export class ShopWorld {
  private state: ShopSnapshot;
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

  snapshot(): ShopSnapshot {
    return cloneSnapshot(this.state);
  }

  getCallLog(): string[] {
    return [...this.callLog];
  }

  private track(name: string): void {
    this.hostCalls += 1;
    this.callLog.push(name);
  }

  private requireProduct(id: string): Product {
    const product = this.state.catalog.find((p) => p.id === id);
    if (!product) throw new Error(`Unknown product id: ${id}`);
    return product;
  }

  createTools(): AnyTool[] {
    const world = this;
    const productSummary = z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      price: z.number().describe('Price in EUR'),
    });

    const searchProducts = defineTool({
      name: 'searchProducts',
      description:
        'Search the product catalog. All filters are optional and combined with AND; ' +
        'call it without arguments to list the entire catalog.',
      input: z.object({
        query: z.string().optional().describe('Substring match on name and description'),
        category: z.enum(['outdoor', 'apparel', 'electronics', 'nutrition']).optional(),
        tag: z.string().optional(),
        maxPrice: z.number().optional().describe('Maximum price in EUR'),
        sortBy: z.enum(['price', 'name']).default('price'),
        limit: z.number().int().positive().default(50),
      }),
      output: z.array(productSummary),
      impl: async ({ query, category, tag, maxPrice, sortBy, limit }) => {
        world.track('searchProducts');
        const q = query?.toLowerCase();
        return world.state.catalog
          .filter(
            (p) =>
              !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
          )
          .filter((p) => !category || p.category === category)
          .filter((p) => !tag || p.tags.includes(tag))
          .filter((p) => maxPrice === undefined || p.price <= maxPrice)
          .sort((a, b) => (sortBy === 'price' ? a.price - b.price : a.name.localeCompare(b.name)))
          .slice(0, limit);
      },
    });

    const getProduct = defineTool({
      name: 'getProduct',
      description: 'Get full details for one product. Throws if the id is unknown.',
      input: z.object({ id: z.string() }),
      output: z.object({
        id: z.string(),
        name: z.string(),
        category: z.enum(['outdoor', 'apparel', 'electronics', 'nutrition']),
        price: z.number().describe('Price in EUR'),
        weightKg: z.number(),
        tags: z.array(z.string()),
        description: z.string(),
      }),
      impl: async ({ id }) => {
        world.track('getProduct');
        return world.requireProduct(id);
      },
    });

    const getInventory = defineTool({
      name: 'getInventory',
      description: 'Units in stock for a product, total and per warehouse',
      input: z.object({ id: z.string() }),
      output: z.object({
        total: z.number(),
        byWarehouse: z.record(z.string(), z.number()),
      }),
      impl: async ({ id }) => {
        world.track('getInventory');
        world.requireProduct(id);
        const byWarehouse = world.state.inventory[id] ?? {};
        return {
          total: Object.values(byWarehouse).reduce((sum, n) => sum + n, 0),
          byWarehouse,
        };
      },
    });

    const getReviews = defineTool({
      name: 'getReviews',
      description: 'Customer reviews for a product (may be empty)',
      input: z.object({
        productId: z.string(),
        minRating: z.number().int().min(1).max(5).optional(),
      }),
      output: z.array(z.object({ author: z.string(), rating: z.number(), text: z.string() })),
      impl: async ({ productId, minRating }) => {
        world.track('getReviews');
        return (world.state.reviews[productId] ?? []).filter(
          (r) => minRating === undefined || r.rating >= minRating,
        );
      },
    });

    const getCustomer = defineTool({
      name: 'getCustomer',
      description: 'Look up a customer by email. Throws if no customer matches.',
      input: z.object({ email: z.string() }),
      output: z.object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
        tier: z.enum(['standard', 'gold']),
        address: z.object({ city: z.string(), country: z.enum(['DE', 'AT', 'CH', 'FR', 'NL']) }),
      }),
      impl: async ({ email }) => {
        world.track('getCustomer');
        const customer = world.state.customers.find((c) => c.email === email);
        if (!customer) throw new Error(`No customer with email ${email}`);
        return customer;
      },
    });

    const listOrders = defineTool({
      name: 'listOrders',
      description: 'List orders of a customer, optionally filtered by status',
      input: z.object({
        customerId: z.string(),
        status: z.enum(['pending', 'shipped', 'delivered', 'cancelled']).optional(),
      }),
      output: z.array(
        z.object({
          orderId: z.string(),
          status: z.enum(['pending', 'shipped', 'delivered', 'cancelled']),
          items: z.array(
            z.object({ productId: z.string(), quantity: z.number(), unitPrice: z.number() }),
          ),
          total: z.number().describe('Order total in EUR'),
        }),
      ),
      impl: async ({ customerId, status }) => {
        world.track('listOrders');
        return world.state.orders
          .filter((o) => o.customerId === customerId)
          .filter((o) => !status || o.status === status);
      },
    });

    const createOrder = defineTool({
      name: 'createOrder',
      description:
        'Place a new order. Fails if any item exceeds total stock. Stock is decremented; an optional discount code is applied to the total.',
      input: z.object({
        customerId: z.string(),
        items: z
          .array(z.object({ productId: z.string(), quantity: z.number().int().positive() }))
          .min(1),
        discountCode: z.string().optional(),
      }),
      output: z.object({
        orderId: z.string(),
        status: z.enum(['pending', 'shipped', 'delivered', 'cancelled']),
        total: z.number().describe('Total in EUR after discount'),
        discountPercent: z.number(),
      }),
      impl: async ({ customerId, items, discountCode }) => {
        world.track('createOrder');
        if (!world.state.customers.some((c) => c.id === customerId)) {
          throw new Error(`Unknown customer id: ${customerId}`);
        }
        let discountPercent = 0;
        if (discountCode !== undefined) {
          const code = world.state.discountCodes[discountCode];
          if (!code || code.expired) throw new Error(`Discount code ${discountCode} is not valid`);
          discountPercent = code.percent;
        }
        const lines = items.map(({ productId, quantity }) => {
          const product = world.requireProduct(productId);
          const byWarehouse = world.state.inventory[productId] ?? {};
          const available = Object.values(byWarehouse).reduce((sum, n) => sum + n, 0);
          if (quantity > available) {
            throw new Error(
              `Not enough stock for ${productId}: want ${quantity}, have ${available}`,
            );
          }
          return { productId, quantity, unitPrice: product.price };
        });
        for (const { productId, quantity } of lines) {
          const byWarehouse = world.state.inventory[productId]!;
          let remaining = quantity;
          for (const warehouse of Object.keys(byWarehouse)) {
            const take = Math.min(byWarehouse[warehouse], remaining);
            byWarehouse[warehouse] -= take;
            remaining -= take;
            if (remaining === 0) break;
          }
        }
        const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
        const total = Math.round(subtotal * (1 - discountPercent / 100) * 100) / 100;
        const order: Order = {
          orderId: `o${world.state.nextOrderId++}`,
          customerId,
          status: 'pending',
          items: lines,
          total,
        };
        world.state.orders.push(order);
        return { orderId: order.orderId, status: order.status, total, discountPercent };
      },
    });

    const checkDiscountCode = defineTool({
      name: 'checkDiscountCode',
      description: 'Check whether a discount code can be used',
      input: z.object({ code: z.string() }),
      output: z.union([
        z.object({ valid: z.literal(true), percent: z.number() }),
        z.object({ valid: z.literal(false), reason: z.string() }),
      ]),
      impl: async ({ code }) => {
        world.track('checkDiscountCode');
        const entry = world.state.discountCodes[code];
        if (!entry) return { valid: false as const, reason: 'unknown code' };
        if (entry.expired) return { valid: false as const, reason: 'expired' };
        return { valid: true as const, percent: entry.percent };
      },
    });

    const getShippingQuote = defineTool({
      name: 'getShippingQuote',
      description: 'Shipping cost and delivery estimate for a parcel',
      input: z.object({
        weightKg: z.number().positive(),
        country: z.enum(['DE', 'AT', 'CH', 'FR', 'NL']),
        speed: z.enum(['standard', 'express']).default('standard'),
      }),
      output: z.object({
        cost: z.number().describe('Cost in EUR'),
        etaDays: z.number(),
      }),
      impl: async ({ weightKg, country, speed }) => {
        world.track('getShippingQuote');
        const raw = shipping.base[country] + weightKg * shipping.perKg;
        const cost =
          Math.round((speed === 'express' ? raw * shipping.express.multiplier : raw) * 100) / 100;
        const etaDays =
          speed === 'express' ? shipping.express.etaDays : shipping.standardEtaDays[country];
        return { cost, etaDays };
      },
    });

    const convertCurrency = defineTool({
      name: 'convertCurrency',
      description: 'Convert an amount between currencies at the current rate',
      input: z.object({
        amount: z.number(),
        from: z.enum(['EUR', 'USD', 'GBP', 'CHF']),
        to: z.enum(['EUR', 'USD', 'GBP', 'CHF']),
      }),
      output: z.number(),
      impl: async ({ amount, from, to }) => {
        world.track('convertCurrency');
        return Math.round((amount / fxRates[from]) * fxRates[to] * 100) / 100;
      },
    });

    return [
      searchProducts,
      getProduct,
      getInventory,
      getReviews,
      getCustomer,
      listOrders,
      createOrder,
      checkDiscountCode,
      getShippingQuote,
      convertCurrency,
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

/** Reference answers computed from INITIAL for deterministic graders. */
export function initialCatalog(): Product[] {
  return cloneSnapshot(INITIAL).catalog;
}

export function initialInventory(): Record<string, Record<string, number>> {
  return cloneSnapshot(INITIAL).inventory;
}

export function stockTotal(productId: string, inv = INITIAL.inventory): number {
  const byWarehouse = inv[productId] ?? {};
  return Object.values(byWarehouse).reduce((sum, n) => sum + n, 0);
}
