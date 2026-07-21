/**
 * Verify every task grader accepts a deterministic oracle answer (no LLM).
 */
import { ALL_TASKS } from '../tasks';
import { initialCatalog, initialInventory, ShopWorld, stockTotal } from '../tools';
import type { ShopSnapshot } from '../tools';

type Oracle = { state: ShopSnapshot; answer: Record<string, unknown> };

async function toolImpl(world: ShopWorld, name: string, input: Record<string, unknown>) {
  const tool = world.createTools().find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} not found`);
  return tool.impl(input as never);
}

async function oracleFor(taskId: string): Promise<Oracle> {
  const world = new ShopWorld();
  const state = () => world.snapshot();

  switch (taskId) {
    case 'filter-aggregate': {
      const expected = initialCatalog()
        .filter((p) => p.category === 'outdoor' && p.price <= 100)
        .sort((a, b) => a.price - b.price);
      return {
        state: state(),
        answer: {
          productIds: expected.map((p) => p.id),
          totalEur: expected.reduce((s, p) => s + p.price, 0),
        },
      };
    }
    case 'budget-fanout': {
      const inv = initialInventory();
      const expected = initialCatalog()
        .filter((p) => p.tags.includes('hiking') && stockTotal(p.id, inv) > 0)
        .sort((a, b) => a.price - b.price)
        .slice(0, 3);
      return {
        state: state(),
        answer: {
          productIds: expected.map((p) => p.id),
          totalEur: expected.reduce((s, p) => s + p.price, 0),
        },
      };
    }
    case 'order-and-assert': {
      const result = await toolImpl(world, 'createOrder', {
        customerId: 'c1',
        items: [{ productId: 'p11', quantity: 1 }],
        discountCode: 'SUMMER10',
      });
      return {
        state: state(),
        answer: { orderId: result.orderId, totalEur: result.total, customerId: 'c1' },
      };
    }
    case 'batch-inventory': {
      const inv = initialInventory();
      const nutrition = initialCatalog().filter((p) => p.category === 'nutrition');
      return {
        state: state(),
        answer: {
          outOfStockIds: nutrition
            .filter((p) => stockTotal(p.id, inv) === 0)
            .map((p) => p.id)
            .sort(),
          inStockUnits: nutrition.reduce((s, p) => s + stockTotal(p.id, inv), 0),
        },
      };
    }
    case 'reviews-and-recovery': {
      const bestsellers = initialCatalog().filter((p) => p.tags.includes('bestseller'));
      const rated = bestsellers
        .filter((p) => (state().reviews[p.id]?.length ?? 0) > 0)
        .map((p) => p.id)
        .sort();
      const allRatings = rated.flatMap((id) => state().reviews[id]!.map((r) => r.rating));
      const averageRating =
        Math.round((allRatings.reduce((s, n) => s + n, 0) / allRatings.length) * 100) / 100;
      return { state: state(), answer: { ratedProductIds: rated, averageRating } };
    }
    case 'shipping-fx': {
      const items = initialCatalog()
        .filter((p) => p.category === 'outdoor' && p.tags.includes('ultralight'))
        .sort((a, b) => a.id.localeCompare(b.id));
      const weightKg = items.reduce((s, p) => s + p.weightKg, 0);
      const shippingEur = Math.round((6 + weightKg * 1.5) * 2.2 * 100) / 100;
      const shippingUsd = Math.round(shippingEur * 1.08 * 100) / 100;
      return {
        state: state(),
        answer: {
          productIds: items.map((p) => p.id),
          weightKg,
          shippingEur,
          shippingUsd,
        },
      };
    }
    case 'apparel-shipping-nl': {
      const inv = initialInventory();
      const inStock = initialCatalog()
        .filter((p) => p.category === 'apparel' && stockTotal(p.id, inv) > 0)
        .sort((a, b) => a.id.localeCompare(b.id));
      const weightKg = inStock.reduce((s, p) => s + p.weightKg, 0);
      return {
        state: state(),
        answer: {
          inStockIds: inStock.map((p) => p.id),
          weightKg,
          shippingEur: Math.round((6 + weightKg * 1.5) * 100) / 100,
        },
      };
    }
    case 'hiking-under-60': {
      const inv = initialInventory();
      const expected = initialCatalog()
        .filter((p) => p.tags.includes('hiking') && p.price <= 60 && stockTotal(p.id, inv) > 0)
        .sort((a, b) => a.price - b.price);
      return {
        state: state(),
        answer: { productIds: expected.map((p) => p.id), count: expected.length },
      };
    }
    case 'gold-discount-quote': {
      const price = initialCatalog().find((p) => p.id === 'p3')!.price;
      return {
        state: state(),
        answer: {
          customerTier: 'gold',
          discountValid: true,
          discountedEur: Math.round(price * 0.85 * 100) / 100,
        },
      };
    }
    case 'anna-delivered-spend':
      return { state: state(), answer: { totalEur: 131, itemCount: 3 } };
    case 'mira-nutrition-order': {
      const result = await toolImpl(world, 'createOrder', {
        customerId: 'c3',
        items: [
          { productId: 'p8', quantity: 2 },
          { productId: 'p15', quantity: 1 },
        ],
      });
      return {
        state: state(),
        answer: { orderId: result.orderId, customerId: 'c3', totalEur: result.total },
      };
    }
    case 'valid-discount-audit':
      return { state: state(), answer: { validCodes: ['GOLD15', 'SUMMER10'], maxPercent: 15 } };
    case 'high-rated-products': {
      const snap = state();
      const productIds = Object.entries(snap.reviews)
        .filter(([, reviews]) => reviews.length > 0)
        .filter(([, reviews]) => {
          const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
          return avg >= 4.0;
        })
        .map(([id]) => id)
        .sort();
      return { state: snap, answer: { productIds, count: productIds.length } };
    }
    case 'berlin-beats-munich': {
      const inv = initialInventory();
      const productIds = Object.keys(inv)
        .filter((id) => (inv[id]?.berlin ?? 0) > (inv[id]?.munich ?? 0))
        .sort();
      return { state: state(), answer: { productIds, count: productIds.length } };
    }
    case 'camping-in-stock-bundle': {
      const inv = initialInventory();
      const expected = initialCatalog()
        .filter((p) => p.tags.includes('camping') && stockTotal(p.id, inv) > 0)
        .sort((a, b) => a.id.localeCompare(b.id));
      return {
        state: state(),
        answer: {
          productIds: expected.map((p) => p.id),
          totalEur: expected.reduce((s, p) => s + p.price, 0),
          totalWeightKg: expected.reduce((s, p) => s + p.weightKg, 0),
        },
      };
    }
    case 'express-standard-delta': {
      const weightKg = 0.06;
      const standardEur = Math.round((6 + weightKg * 1.5) * 100) / 100;
      const expressEur = Math.round(standardEur * 2.2 * 100) / 100;
      return {
        state: state(),
        answer: {
          weightKg,
          standardEur,
          expressEur,
          deltaEur: Math.round((expressEur - standardEur) * 100) / 100,
        },
      };
    }
    case 'watch-panel-gbp':
      return {
        state: state(),
        answer: { productIds: ['p12', 'p7'], totalEur: 314, totalGbp: 266.9 },
      };
    case 'jonas-pending-order':
      return { state: state(), answer: { orderId: 'o102', totalEur: 189 } };
    case 'max-nutrition-order': {
      const result = await toolImpl(world, 'createOrder', {
        customerId: 'c2',
        items: [
          { productId: 'p8', quantity: 1 },
          { productId: 'p9', quantity: 1 },
          { productId: 'p15', quantity: 1 },
        ],
      });
      return { state: state(), answer: { orderId: result.orderId, totalEur: result.total } };
    }
    case 'bestseller-stock-prices': {
      const inv = initialInventory();
      const expected = initialCatalog()
        .filter((p) => p.tags.includes('bestseller') && stockTotal(p.id, inv) > 0)
        .sort((a, b) => b.price - a.price);
      return {
        state: state(),
        answer: {
          productIds: expected.map((p) => p.id),
          topPriceEur: expected[0]?.price ?? 0,
        },
      };
    }
    case 'merino-in-stock': {
      const inv = initialInventory();
      const expected = initialCatalog()
        .filter((p) => p.tags.includes('merino') && stockTotal(p.id, inv) > 0)
        .sort((a, b) => a.id.localeCompare(b.id));
      return {
        state: state(),
        answer: {
          productIds: expected.map((p) => p.id),
          totalEur: expected.reduce((s, p) => s + p.price, 0),
        },
      };
    }
    case 'heaviest-outdoor-express-fr': {
      const heaviest = initialCatalog()
        .filter((p) => p.category === 'outdoor')
        .reduce((best, p) => (p.weightKg > best.weightKg ? p : best));
      return {
        state: state(),
        answer: {
          productId: heaviest.id,
          weightKg: heaviest.weightKg,
          shippingEur: Math.round((7 + heaviest.weightKg * 1.5) * 2.2 * 100) / 100,
        },
      };
    }
    case 'anna-all-orders':
      return { state: state(), answer: { totalSpendEur: 176, orderCount: 2 } };
    case 'invalid-discount-order': {
      try {
        await toolImpl(world, 'createOrder', {
          customerId: 'c2',
          items: [{ productId: 'p14', quantity: 2 }],
          discountCode: 'WINTER20',
        });
      } catch {
        /* expected */
      }
      const result = await toolImpl(world, 'createOrder', {
        customerId: 'c2',
        items: [{ productId: 'p14', quantity: 2 }],
        discountCode: 'SUMMER10',
      });
      return { state: state(), answer: { orderId: result.orderId, totalEur: result.total } };
    }
    case 'low-rating-products': {
      const snap = state();
      const productIds = Object.entries(snap.reviews)
        .filter(([, reviews]) => reviews.some((r) => r.rating <= 2))
        .map(([id]) => id)
        .sort();
      const lowestRating = productIds.length
        ? Math.min(...productIds.flatMap((id) => snap.reviews[id]!.map((r) => r.rating)))
        : 0;
      return { state: snap, answer: { productIds, lowestRating } };
    }
    case 'delivered-shipping-chf': {
      const catalog = initialCatalog();
      const byId = Object.fromEntries(catalog.map((p) => [p.id, p]));
      const weightKg = 1 * byId.p1!.weightKg + 2 * byId.p8!.weightKg;
      const shippingEur = Math.round((4 + weightKg * 1.5) * 100) / 100;
      return {
        state: state(),
        answer: {
          orderId: 'o100',
          weightKg,
          shippingEur,
          shippingChf: Math.round(shippingEur * 0.94 * 100) / 100,
        },
      };
    }
    default:
      throw new Error(`no oracle for ${taskId}`);
  }
}

async function main(): Promise<void> {
  let failed = 0;
  for (const task of ALL_TASKS) {
    const { state, answer } = await oracleFor(task.id);
    const parsed = task.answerSchema.safeParse(answer);
    if (!parsed.success) {
      console.error(`✗ ${task.id}: oracle fails schema — ${parsed.error.message}`);
      failed += 1;
      continue;
    }
    const grade = task.grade(state, parsed.data);
    if (grade.pass) {
      console.log(`✓ ${task.id}`);
    } else {
      console.error(`✗ ${task.id}: ${grade.tag} — ${grade.detail ?? ''}`);
      failed += 1;
    }
  }
  if (failed > 0) {
    process.exitCode = 1;
    console.error(`\n${failed} grader(s) failed`);
  } else {
    console.log(`\nAll ${ALL_TASKS.length} graders passed`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
