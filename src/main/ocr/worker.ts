/**
 * Fil de travail de l'OCR : ONNX Runtime et le décodage tournent ici, pas dans le processus
 * principal de l'app. Messages : { type: 'run', spec, env } puis { type: 'cancel' }.
 */
import { parentPort } from 'node:worker_threads';
import type { OcrJobSpec } from '../../shared/ocr';
import { openImageEngines, recognizeImage, rgbaToRgb, type ImageEngines } from './images';
import { runJob } from './job';
import { ModelStore } from './models';
import type { ImagesRequest, WorkerEnv, WorkerMessage } from './workerTypes';

const port = parentPort;
if (!port) throw new Error('À lancer comme fil de travail.');
const abort = new AbortController();

/** Modèles ouverts pour les images (une langue, une accélération). */
let engines: { key: string; engines: Promise<ImageEngines> } | null = null;

async function readImages(msg: ImagesRequest) {
  const key = `${msg.modelsDir}|${msg.lang}|${msg.backend}`;
  if (engines?.key !== key)
    engines = {
      key,
      engines: openImageEngines(new ModelStore(msg.modelsDir), msg.lang, msg.backend),
    };
  const e = await engines.engines;
  const texts = [];
  for (const img of msg.images)
    texts.push(await recognizeImage(e, rgbaToRgb(img.width, img.height, img.rgba)));
  return texts;
}

port.on(
  'message',
  (msg: { type: 'run'; spec: OcrJobSpec; env: WorkerEnv } | { type: 'cancel' } | ImagesRequest) => {
    if (msg.type === 'cancel') {
      abort.abort();
      return;
    }
    if (msg.type === 'images') {
      readImages(msg).then(
        (texts) => port.postMessage({ type: 'images', id: msg.id, texts } satisfies WorkerMessage),
        (err: unknown) => {
          engines = null;
          port.postMessage({
            type: 'images-error',
            id: msg.id,
            message: err instanceof Error ? err.message : String(err),
          } satisfies WorkerMessage);
        },
      );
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
