import { computeLocalWaveform } from '../ui/lib/localWaveform';
import { t } from '../ui/lib/i18n';
import { substationHost } from '../hostServices';
import type { WorkerReply, WorkerRequest } from './compute.worker';
import { kumolysIdOfContentUrl, type MediaInput } from './media';
import { decodePeaks, fromMinMaxPairs, joinSegments, type PeakSegment, type Peaks } from './peaks';

/** Calcul de Moetomo (fil principal) : seulement pour un fichier de l'appareil. */
function fallback(media: MediaInput) {
  return typeof media === 'string'
    ? Promise.reject(new Error(t('waveform.error.localCodecUnsupported')))
    : computeLocalWaveform(media);
}

const ERROR_KEYS = {
  codec: 'waveform.error.localCodecUnsupported',
  noAudio: 'waveform.error.localNoAudioTrack',
  read: 'waveform.error.localReadFailed',
} as const;

class NoAudioError extends Error {}

/** Workers lancés en même temps : un par cœur libre, au plus quatre. */
function workerCount(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(4, cores - 1));
}

/**
 * Vidéo choisie dans Kumolys : le serveur calcule la forme d'onde avec FFmpeg, directement sur
 * le disque, sans faire télécharger toute la vidéo au navigateur. Rend null si le serveur ne
 * peut pas (FFmpeg absent, occupé…) : le navigateur prend alors le relais.
 */
async function serverPeaks(
  fileId: number,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<Peaks | null> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/substation/media-peaks/${fileId}`, {
      credentials: 'same-origin',
      signal,
    });
  } catch {
    return null;
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (body?.error?.code === 'no_audio') throw new NoAudioError();
    return null;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      const msg = JSON.parse(line) as { progress?: number; peaks?: string; error?: string };
      if (msg.progress !== undefined) onProgress(msg.progress);
      else if (msg.peaks !== undefined)
        return decodePeaks(Uint8Array.from(atob(msg.peaks), (c) => c.charCodeAt(0)));
      else if (msg.error === 'no_audio') throw new NoAudioError();
      else return null;
    }
    if (done) return null;
  }
}

/**
 * Calcul dans le navigateur, partagé entre plusieurs workers qui décodent chacun une partie du
 * film en même temps. Sans WebCodecs dans les workers, repli sur le calcul de Moetomo (fil
 * principal, fichier chargé en entier).
 */
function browserPeaks(
  media: MediaInput,
  onProgress: (ratio: number) => void,
): { promise: Promise<Peaks>; cancel: () => void } {
  const parts = workerCount();
  const workers: Worker[] = [];
  const ratios = new Array<number>(parts).fill(0);
  const segments: PeakSegment[] = [];
  let settled = false;
  const stopAll = () => {
    settled = true;
    for (const w of workers) w.terminate();
  };
  const promise = new Promise<Peaks>((resolve, reject) => {
    const toFallback = () => {
      stopAll();
      fallback(media).then(
        (w) => resolve(fromMinMaxPairs(w.bucketMs, w.durationMs, w.peaks)),
        reject,
      );
    };
    for (let part = 0; part < parts; part++) {
      const worker = new Worker(new URL('./compute.worker.ts', import.meta.url), {
        type: 'module',
      });
      workers.push(worker);
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        if (settled) return;
        const msg = e.data;
        if (msg.type === 'progress') {
          ratios[part] = msg.ratio;
          return onProgress(ratios.reduce((a, b) => a + b, 0) / parts);
        }
        if (msg.type === 'done') {
          worker.terminate();
          segments.push(msg.segment);
          ratios[part] = 1;
          if (segments.length < parts) return;
          settled = true;
          return resolve(joinSegments(segments));
        }
        if (msg.code === 'unsupported') return toFallback();
        stopAll();
        reject(new Error(t(ERROR_KEYS[msg.code])));
      };
      // Worker impossible à lancer : calcul de Moetomo.
      worker.onerror = () => {
        if (!settled) toFallback();
      };
      worker.postMessage({ media, part, parts } satisfies WorkerRequest);
    }
  });
  return {
    promise,
    cancel: () => {
      if (!settled) stopAll();
    },
  };
}

/**
 * Forme d'onde d'une vidéo ou d'un son : par le serveur pour une vidéo de Kumolys, sinon dans
 * le navigateur.
 */
export function computePeaks(
  media: MediaInput,
  onProgress: (ratio: number) => void,
): { promise: Promise<Peaks>; cancel: () => void } {
  const abort = new AbortController();
  let browser: { cancel: () => void } | null = null;
  const fileId = typeof media === 'string' ? kumolysIdOfContentUrl(media) : null;
  const promise = (async () => {
    if (fileId !== null) {
      try {
        const peaks = await serverPeaks(fileId, onProgress, abort.signal);
        if (peaks) return peaks;
      } catch (err) {
        if (err instanceof NoAudioError) throw new Error(t(ERROR_KEYS.noAudio), { cause: err });
        // Réponse illisible : le navigateur prend le relais.
      }
      if (abort.signal.aborted) throw new Error('Calcul arrêté.');
      onProgress(0);
    }
    // App pour ordinateur : FFmpeg de l'app lit aussi les sons AC-3, E-AC-3 et DTS, sur
    // plusieurs cœurs.
    const host = substationHost().media;
    if (typeof media !== 'string' && host) {
      try {
        return decodePeaks(new Uint8Array(await host.peaksLocal(media, onProgress, abort.signal)));
      } catch (err) {
        if (abort.signal.aborted) throw new Error('Calcul arrêté.', { cause: err });
        onProgress(0);
      }
    }
    const job = browserPeaks(media, onProgress);
    browser = job;
    return job.promise;
  })();
  return {
    promise,
    cancel: () => {
      abort.abort();
      browser?.cancel();
    },
  };
}

/** Empreinte d'un fichier local : la même vidéo chez deux personnes donne la même clé. */
export { mediaKey } from './media';
