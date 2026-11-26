import { WorkerQuickJSSandbox } from '../../src/sandbox/quickjs-worker';
import { runSandboxConformance } from './sandbox-conformance';

runSandboxConformance('quickjs-worker', () => new WorkerQuickJSSandbox({ poolSize: 2 }));
