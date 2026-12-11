// Lancement des scripts Lua depuis l'éditeur : un Worker par exécution (voir worker.ts).
// Lecture d'un script sans l'exécuter : inspect.ts.

import { spawn, wasmUri } from './inspect';
export { inspectScript, staticCompatNotes } from './inspect';
import type { LuaDoc } from './doc';
import type { DialogRequest, DialogResponse } from './engine';
import type { FromWorker, RunEnv, ToWorker } from './protocol';

export interface RunCallbacks {
  onLog(level: number, text: string): void;
  /** Message bref du script (`aegisub.kumolys.notify`). */
  onNotice?(text: string): void;
  onProgress(p: { percent?: number; task?: string; title?: string }): void;
  onDialog(request: DialogRequest): Promise<DialogResponse>;
}

export type RunOutcome =
  | {
      kind: 'done';
      doc: LuaDoc;
      modified: boolean;
      selection?: number[];
      active?: number;
      undoPoints: string[];
    }
  | { kind: 'cancelled' }
  | { kind: 'stopped' }
  | { kind: 'timeout' }
  | { kind: 'not-applicable' }
  | { kind: 'error'; message: string; trace?: string };

export interface RunRequest {
  source: string;
  fileName: string;
  macro: number;
  doc: LuaDoc;
  selection: number[];
  active: number;
  env: RunEnv;
  /** Durée maximale d'exécution (le temps passé dans les fenêtres du script ne compte pas). */
  timeoutMs: number;
}

export interface RunningScript {
  done: Promise<RunOutcome>;
  /** Arrête le script tout de suite : rien n'est appliqué. */
  stop(): void;
}

export function runScript(req: RunRequest, cb: RunCallbacks): RunningScript {
  const worker = spawn();
  let finish!: (o: RunOutcome) => void;
  const done = new Promise<RunOutcome>((resolve) => (finish = resolve));
  let settled = false;
  let remaining = req.timeoutMs;
  let startedAt = Date.now();
  let timer: number | undefined;

  const end = (o: RunOutcome) => {
    if (settled) return;
    settled = true;
    if (timer !== undefined) window.clearTimeout(timer);
    worker.terminate();
    finish(o);
  };
  const arm = () => {
    startedAt = Date.now();
    timer = window.setTimeout(() => end({ kind: 'timeout' }), Math.max(0, remaining));
  };
  const pause = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    remaining -= Date.now() - startedAt;
  };

  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const msg = e.data;
    switch (msg.type) {
      case 'log':
        cb.onLog(msg.level, msg.text);
        break;
      case 'notice':
        cb.onNotice?.(msg.text);
        break;
      case 'progress':
        cb.onProgress(msg);
        break;
      case 'dialog':
        pause();
        void cb
          .onDialog(msg.request)
          .catch((): DialogResponse => ({ button: null, values: {} }))
          .then((response) => {
            if (settled) return;
            arm();
            worker.postMessage({
              type: 'dialog-response',
              id: msg.id,
              response,
            } satisfies ToWorker);
          });
        break;
      case 'not-applicable':
        end({ kind: 'not-applicable' });
        break;
      case 'result':
        end(
          msg.cancelled
            ? { kind: 'cancelled' }
            : {
                kind: 'done',
                doc: msg.doc,
                modified: msg.modified,
                selection: msg.selection,
                active: msg.active,
                undoPoints: msg.undoPoints,
              },
        );
        break;
      case 'error':
        end({ kind: 'error', message: msg.message, trace: msg.trace });
        break;
      case 'inspected':
        break;
    }
  };
  worker.onerror = (e) =>
    end({ kind: 'error', message: e.message || 'Erreur du moteur de scripts' });
  arm();
  worker.postMessage({
    type: 'run',
    wasmUri: wasmUri(),
    source: req.source,
    fileName: req.fileName,
    macro: req.macro,
    doc: req.doc,
    selection: req.selection,
    active: req.active,
    env: req.env,
  } satisfies ToWorker);

  return { done, stop: () => end({ kind: 'stopped' }) };
}
