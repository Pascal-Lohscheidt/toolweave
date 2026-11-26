import { QuickJSSandbox } from '../../src/sandbox/quickjs';
import { runSandboxConformance } from './sandbox-conformance';

runSandboxConformance('quickjs', () => new QuickJSSandbox());
