import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CheckerUnavailableError } from '../errors';
import { wrapProgram, wrapperDiagnosticMessage } from '../program/wrap';
import type { Checker, Diagnostic } from '../types';
import { CHECK_COMPILER_OPTIONS, DECLS_FILE, MAIN_FILE } from './check-options';

interface WorkerReply {
  id: number;
  ok: boolean;
  diagnostics?: Diagnostic[];
  error?: string;
}

const CHECKER_WORKER_SCRIPT = `(async () => {
  const { parentPort, workerData } = await import('node:worker_threads');
  const mod = await import(workerData.tsUrl);
  const ts = mod.default ?? mod;

  const MAIN = '/toolweave/' + workerData.mainFile;
  const DECLS = '/toolweave/' + workerData.declsFile;
  const files = new Map([
    [MAIN, { text: '', version: 0 }],
    [DECLS, { text: '', version: 0 }],
  ]);
  const libCache = new Map();

  function readLib(fileName) {
    if (libCache.has(fileName)) return libCache.get(fileName);
    let snap = null;
    if (fileName.includes('typescript/lib/') && fileName.endsWith('.d.ts')) {
      const text = ts.sys.readFile(fileName);
      if (text !== undefined) snap = ts.ScriptSnapshot.fromString(text);
    }
    libCache.set(fileName, snap);
    return snap;
  }

  const converted = ts.convertCompilerOptionsFromJson(workerData.compilerOptions, '/');
  const options = converted.options;
  const host = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [DECLS, MAIN],
    getScriptVersion: (fileName) => String(files.get(fileName)?.version ?? 1),
    getScriptSnapshot: (fileName) => {
      const virtual = files.get(fileName);
      if (virtual !== undefined) return ts.ScriptSnapshot.fromString(virtual.text);
      return readLib(fileName) ?? undefined;
    },
    getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
    getCurrentDirectory: () => '/',
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\\n',
    fileExists: (fileName) => files.has(fileName) || readLib(fileName) !== null,
    readFile: (fileName) => files.get(fileName)?.text,
  };
  const service = ts.createLanguageService(host, ts.createDocumentRegistry());

  parentPort.on('message', (msg) => {
    if (!msg || msg.type !== 'check') return;
    try {
      const declsFile = files.get(DECLS);
      if (declsFile.text !== msg.decls) {
        declsFile.text = msg.decls;
        declsFile.version++;
      }
      const mainFile = files.get(MAIN);
      mainFile.text = msg.wrappedText;
      mainFile.version++;

      const raw = [
        ...service.getSyntacticDiagnostics(MAIN),
        ...service.getSemanticDiagnostics(MAIN),
      ];
      const diagnostics = [];
      for (const d of raw) {
        if (d.file !== undefined && d.file.fileName !== MAIN) continue;
        let line = 1;
        let column = 1;
        const message = ts.flattenDiagnosticMessageText(d.messageText, ' ');
        if (d.file !== undefined && d.start !== undefined) {
          const pos = d.file.getLineAndCharacterOfPosition(d.start);
          line = pos.line + 1;
          column = pos.character + 1;
        }
        diagnostics.push({
          message,
          line,
          column,
          code: d.code,
          severity: d.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
        });
      }
      parentPort.postMessage({ id: msg.id, ok: true, diagnostics });
    } catch (err) {
      parentPort.postMessage({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
})();`;

function resolveTypescriptUrl(): string {
  const req = createRequire(import.meta.url);
  let resolved: string;
  try {
    resolved = req.resolve('typescript');
  } catch (cause) {
    /* v8 ignore start -- only reachable when optional typescript peer is absent or >=7 */
    throw new CheckerUnavailableError(
      'The "in-process-worker" checker needs the optional peer dependency "typescript" (>=5.5 <7). ' +
        'Install it, or use checker: "tsgo" or "none".',
      { cause },
    );
    /* v8 ignore stop */
  }
  const pkg = req('typescript/package.json') as { version?: string };
  const major = Number((pkg.version ?? '0').split('.')[0]);
  /* v8 ignore start -- only reachable when typescript >= 7 is installed */
  if (Number.isFinite(major) && major >= 7) {
    throw new CheckerUnavailableError(
      `typescript@${pkg.version} no longer ships the LanguageService API. ` +
        'Install typescript@6 alongside it, or use checker: "tsgo".',
    );
  }
  /* v8 ignore stop */
  return pathToFileURL(resolved).href;
}

/**
 * Off-thread TypeScript `LanguageService` checker backend.
 *
 * Runs the same hermetic virtual-filesystem `LanguageService` as
 * `InProcessChecker` inside a dedicated `.unref()`'d `worker_threads` worker,
 * keeping cold `lib.*.d.ts` parsing (~170ms) and warm type-checks completely
 * off the host Node.js event loop when `tsgo` is not installed.
 */
export class WorkerInProcessChecker implements Checker {
  private worker: Worker | undefined;
  private nextId = 0;
  private disposed = false;
  private readonly pending = new Map<
    number,
    { resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void }
  >();

  async check(source: string, decls: string): Promise<Diagnostic[]> {
    if (this.disposed) {
      throw new CheckerUnavailableError('This checker has been disposed.');
    }
    const worker = this.ensureWorker();
    const wrapped = wrapProgram(source);
    const sourceLineCount = source.split('\n').length;
    const id = ++this.nextId;

    worker.ref();
    let raw: Diagnostic[];
    try {
      raw = await new Promise<Diagnostic[]>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        worker.postMessage({
          type: 'check',
          id,
          wrappedText: wrapped.text,
          decls,
        });
      });
    } finally {
      if (this.pending.size === 0) worker.unref();
    }

    return raw.map((d) => {
      const mapped = d.line - wrapped.lineOffset;
      const friendly = mapped < 1 ? wrapperDiagnosticMessage(d.code) : undefined;
      return {
        message: friendly ?? d.message,
        line: Math.min(Math.max(mapped, 1), sourceLineCount),
        column: friendly !== undefined ? 1 : d.column,
        code: d.code,
        severity: d.severity,
      };
    });
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const worker = this.worker;
    this.worker = undefined;
    for (const [, entry] of this.pending) {
      entry.reject(new CheckerUnavailableError('This checker has been disposed.'));
    }
    this.pending.clear();
    if (worker !== undefined) {
      await worker.terminate();
    }
  }

  private ensureWorker(): Worker {
    if (this.worker !== undefined) return this.worker;
    const tsUrl = resolveTypescriptUrl();
    const worker = new Worker(CHECKER_WORKER_SCRIPT, {
      eval: true,
      workerData: {
        tsUrl,
        compilerOptions: CHECK_COMPILER_OPTIONS,
        mainFile: MAIN_FILE,
        declsFile: DECLS_FILE,
      },
    });
    worker.unref();
    worker.on('message', (reply: WorkerReply) => {
      const entry = this.pending.get(reply.id);
      if (entry === undefined) return;
      this.pending.delete(reply.id);
      if (reply.ok && reply.diagnostics !== undefined) {
        entry.resolve(reply.diagnostics);
      } else {
        /* v8 ignore next -- internal LanguageService failure inside worker */
        entry.reject(new CheckerUnavailableError(reply.error ?? 'Worker check failed.'));
      }
    });
    /* v8 ignore start -- worker crash recovery */
    const failAll = (reason: string) => {
      this.worker = undefined;
      for (const [, entry] of this.pending) {
        entry.reject(new CheckerUnavailableError(reason));
      }
      this.pending.clear();
    };
    worker.on('error', (err) => failAll(`Checker worker crashed: ${err.message}`));
    worker.on('exit', (code) => {
      if (!this.disposed) failAll(`Checker worker exited unexpectedly (code ${code}).`);
    });
    /* v8 ignore stop */
    this.worker = worker;
    return worker;
  }
}
