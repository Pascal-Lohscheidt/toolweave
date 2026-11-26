import type { Domain } from '../types';
import { WAREHOUSE_TASKS } from './tasks';
import { WarehouseWorld } from './tools';

export const WAREHOUSE_CLASSIC_PROMPT = [
  'You are a data analyst for a product-analytics warehouse. Answer every question by calling the',
  'available data tools individually as needed (listEvents, listUsers, listOrders, getExchangeRates).',
  'The tools return RAW, PAGINATED rows and do no aggregation — page through every relevant row with',
  'the cursor and compute the exact answer yourself. Never answer from memory or a partial sample.',
  'When you have the final result, call submit_answer exactly once with the structured answer object.',
  'Do not put the final answer only in chat text.',
].join('\n');

export const WAREHOUSE_CODE_MODE_PROMPT = [
  'You are a data analyst for a product-analytics warehouse. Answer every question by writing a',
  'TypeScript program for the execute_typescript tool. The data tools return RAW, PAGINATED rows',
  '(listEvents, listUsers, listOrders, getExchangeRates) and do no aggregation.',
  'Page through every relevant row in a loop (follow nextCursor until it is absent), then compute',
  'the exact result — funnels, percentiles, joins, dedup — inside your program. Return only the',
  'final answer; never hardcode data or answer from a sample.',
  'When building multi-line strings, use template literals.',
  'After execute_typescript returns the data you need, call submit_answer exactly once with the',
  'structured answer object. Do not put the final answer only in chat text.',
].join('\n');

export const warehouseDomain: Domain = {
  id: 'warehouse',
  makeWorld: () => new WarehouseWorld(),
  tasks: WAREHOUSE_TASKS,
  classicPrompt: WAREHOUSE_CLASSIC_PROMPT,
  codeModePrompt: WAREHOUSE_CODE_MODE_PROMPT,
};
