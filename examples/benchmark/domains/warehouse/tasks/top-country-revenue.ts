import { z } from 'zod';
import type { Task } from '../../../tasks/types';
import { refTopCountryRevenue, type WarehouseSnapshot } from '../tools';

const answerSchema = z.object({
  countries: z.array(z.object({ country: z.string(), usd: z.number() })),
});

/** Join orders↔users↔rates, currency-normalize, group, sort, top-N. */
export const topCountryRevenue: Task<WarehouseSnapshot, typeof answerSchema> = {
  id: 'top-country-revenue',
  title: 'Top 3 countries by USD revenue',
  prompt:
    "For orders with status 'completed', convert amountCents to USD as " +
    '(amountCents / 100) × rate[currency] using getExchangeRates, and group by the ordering ' +
    "user's country (join each order to its user). Return the top 3 countries by total USD " +
    'revenue as { countries: [{ country, usd }] }, sorted by usd descending (ties broken by ' +
    'country ascending), with usd rounded to 2 decimals. Page through all users and all completed ' +
    'orders first. Call submit_answer with your final result.',
  answerSchema,
  grade: (_state, answer) => {
    const expected = refTopCountryRevenue().countries;
    if (answer.countries.length !== expected.length) {
      return {
        pass: false,
        tag: 'wrong_answer',
        detail: `expected ${expected.length} countries, got ${answer.countries.length}`,
      };
    }
    for (let i = 0; i < expected.length; i++) {
      if (answer.countries[i]!.country !== expected[i]!.country) {
        return {
          pass: false,
          tag: 'wrong_answer',
          detail: `position ${i}: expected ${expected[i]!.country}, got ${answer.countries[i]!.country}`,
        };
      }
      if (Math.abs(answer.countries[i]!.usd - expected[i]!.usd) > 0.01) {
        return {
          pass: false,
          tag: 'wrong_answer',
          detail: `${expected[i]!.country}: expected usd ${expected[i]!.usd}, got ${answer.countries[i]!.usd}`,
        };
      }
    }
    return { pass: true, tag: 'ok' };
  },
};
