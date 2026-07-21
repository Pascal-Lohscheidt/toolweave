import { annaAllOrders } from './anna-all-orders';
import { annaDeliveredSpend } from './anna-delivered-spend';
import { apparelShippingNl } from './apparel-shipping-nl';
import { batchInventory } from './batch-inventory';
import { berlinBeatsMunich } from './berlin-beats-munich';
import { bestsellerStockPrices } from './bestseller-stock-prices';
import { budgetFanout } from './budget-fanout';
import { campingInStockBundle } from './camping-in-stock-bundle';
import { deliveredShippingChf } from './delivered-shipping-chf';
import { expressStandardDelta } from './express-standard-delta';
import { filterAggregate } from './filter-aggregate';
import { goldDiscountQuote } from './gold-discount-quote';
import { heaviestOutdoorExpressFr } from './heaviest-outdoor-express-fr';
import { highRatedProducts } from './high-rated-products';
import { hikingUnder60 } from './hiking-under-60';
import { invalidDiscountOrder } from './invalid-discount-order';
import { jonasPendingOrder } from './jonas-pending-order';
import { lowRatingProducts } from './low-rating-products';
import { maxNutritionOrder } from './max-nutrition-order';
import { merinoInStock } from './merino-in-stock';
import { miraNutritionOrder } from './mira-nutrition-order';
import { orderAndAssert } from './order-and-assert';
import { reviewsAndRecovery } from './reviews-and-recovery';
import { shippingFx } from './shipping-fx';
import { validDiscountAudit } from './valid-discount-audit';
import { watchPanelGbp } from './watch-panel-gbp';
import type { Task } from './types';

export type { Task, GradeResult, FailureTag } from './types';

export const ALL_TASKS: Task[] = [
  filterAggregate,
  budgetFanout,
  orderAndAssert,
  batchInventory,
  reviewsAndRecovery,
  shippingFx,
  apparelShippingNl,
  hikingUnder60,
  goldDiscountQuote,
  annaDeliveredSpend,
  miraNutritionOrder,
  validDiscountAudit,
  highRatedProducts,
  berlinBeatsMunich,
  campingInStockBundle,
  expressStandardDelta,
  watchPanelGbp,
  jonasPendingOrder,
  maxNutritionOrder,
  bestsellerStockPrices,
  merinoInStock,
  heaviestOutdoorExpressFr,
  annaAllOrders,
  invalidDiscountOrder,
  lowRatingProducts,
  deliveredShippingChf,
];

export function getTask(id: string): Task {
  const task = ALL_TASKS.find((t) => t.id === id);
  if (!task) throw new Error(`Unknown task id: ${id}`);
  return task;
}
