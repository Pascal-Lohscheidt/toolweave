import type { Domain } from '../types';
import { FLEET_TASKS } from './tasks';
import { FleetWorld } from './tools';

export const FLEET_CLASSIC_PROMPT = [
  'You are an on-call SRE assistant for a service fleet. Answer every data question by calling the',
  'available monitoring tools individually as needed (services, metrics, deploys, alerts, on-call, SLOs).',
  'Never answer from memory or hardcode fleet data — metrics, alerts, and deploys change constantly.',
  'When you have the final result, call submit_answer exactly once with the structured answer object.',
  'Do not put the final answer only in chat text.',
].join('\n');

export const FLEET_CODE_MODE_PROMPT = [
  'You are an on-call SRE assistant for a service fleet. Answer every data question by writing a',
  'TypeScript program for the execute_typescript tool. Always fetch data through the declared tool',
  'functions — never answer from memory or hardcode data.',
  'Compose loops, filters, and Promise.all inside one program when useful (e.g. fan out getMetrics',
  'over every service).',
  'When building multi-line strings, use template literals.',
  'After execute_typescript returns the data you need, call submit_answer exactly once with the',
  'structured answer object. Do not put the final answer only in chat text.',
].join('\n');

export const fleetDomain: Domain = {
  id: 'fleet',
  makeWorld: () => new FleetWorld(),
  tasks: FLEET_TASKS,
  classicPrompt: FLEET_CLASSIC_PROMPT,
  codeModePrompt: FLEET_CODE_MODE_PROMPT,
};
