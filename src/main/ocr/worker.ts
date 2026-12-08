/**
 * Fil de travail de l'OCR : ONNX Runtime et le décodage tournent ici, pas dans le processus
 * principal de l'app. Messages : { type: 'run', spec, env } puis { type: 'cancel' }.
 */
import { parentPort } from 'node:worker_threads';
import type { OcrJobSpec } from '../../shared/ocr';
import { runJob } from './job';
import { ModelStore } from './models';
import type { WorkerEnv, WorkerMessage } from './workerTypes';

const port = parentPort;
if (!port) throw new Error('À lancer comme fil de travail.');
const abort = new AbortController();

port.on(
  'message',
  (msg: { type: 'run'; spec: OcrJobSpec; env: WorkerEnv } | { type: 'cancel' }) => {
    if (msg.type === 'cancel') {
      abort.abort();
      return;
    }
    const { spec, env } = msg;
    const send = (m: WorkerMessage) => port.postMessage(m);
    runJob(
      spec,
      { ...env, models: new ModelStore(env.modelsDir) },
      (progress) => send({ type: 'progress', progress }),
      abort.signal,
    ).then(
      (result) => send({ type: 'result', result }),
      (err: unknown) =>
        send({
          type: 'error',
          message: abort.signal.aborted
            ? 'Arrêté.'
            : err instanceof Error
              ? err.message
              : String(err),
          aborted: abort.signal.aborted,
        }),
    );
  },
);
