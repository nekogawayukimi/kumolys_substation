import { useCallback, useEffect, useRef, useState } from 'react';
import { readableCopyPlan, type MediaInfo, type ReadableCopyPlan } from '@kumolys/shared';
import { capabilities } from '../media/caps';
import { substationHost } from './hostServices';

/**
 * Vidéo d'un projet Substation que le navigateur ne sait pas lire (image HEVC 10 bits, son
 * AC-3…) : le serveur en prépare une copie lisible (MP4, H.264 et AAC), gardée pour les
 * ouvertures suivantes. Les temps restent ceux de l'original, et la forme d'onde est toujours
 * calculée sur l'original.
 */
export type ReadableMedia =
  /** Le navigateur lit l'original (ou on ne sait pas encore qu'il ne peut pas). */
  | { kind: 'direct' }
  /** Description du fichier demandée au serveur (court). */
  | { kind: 'checking' }
  | {
      kind: 'preparing';
      progress: number;
      /** Secondes restantes estimées, ou null au début. */
      remaining: number | null;
      videoCodec: string | null;
      audioCodec: string | null;
      /** Copie préparée sur cet ordinateur par l'app (FFmpeg de l'app), pas par le serveur. */
      local?: boolean;
      /** Encodeur de l'image (copie locale), ou null. */
      encoder?: string | null;
    }
  | { kind: 'copy'; src: string }
  | {
      kind: 'error';
      reason: 'noFfmpeg' | 'failed' | 'busy' | 'local' | 'cancelled' | 'localFailed';
      videoCodec: string | null;
      audioCodec: string | null;
      /** Message de FFmpeg (copie locale en échec). */
      detail?: string;
    };

const API = '/api/v1/substation';

function copyQuery(plan: ReadableCopyPlan): string {
  const q = new URLSearchParams({ video: plan.video, audio: plan.audio });
  if (plan.audioIndex !== null) q.set('ai', String(plan.audioIndex));
  return q.toString();
}

/** Plan de secours quand la lecture directe a échoué sans qu'on sache pourquoi. */
function fallbackPlan(info: MediaInfo): ReadableCopyPlan | null {
  const audio = info.audio.find((a) => a.default) ?? info.audio[0];
  if (info.video.length === 0) return null;
  return {
    video: 'h264',
    audio: audio ? 'aac' : 'none',
    audioIndex: audio?.index ?? null,
    videoCodec: null,
    audioCodec: null,
  };
}

async function prepare(
  fileId: number,
  plan: ReadableCopyPlan,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<'ready' | 'busy' | 'failed'> {
  const res = await fetch(`${API}/readable-copy/${fileId}?${copyQuery(plan)}`, {
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    return body?.error?.code === 'media_busy' ? 'busy' : 'failed';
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
      const msg = JSON.parse(line) as { progress?: number; ready?: boolean; error?: string };
      if (msg.progress !== undefined) onProgress(msg.progress);
      else if (msg.ready) return 'ready';
      else return msg.error === 'media_busy' ? 'busy' : 'failed';
    }
    if (done) return 'failed';
  }
}

/**
 * Choisit comment lire la vidéo Kumolys d'un projet (`fileId`, null pour un fichier de
 * l'appareil ou un lien). `failed()` signale que le lecteur n'a pas su lire ce qu'on lui a
 * donné : on passe alors à une copie lisible (ou à un message si ce n'est pas possible).
 * `localKey` désigne le fichier de l'appareil en cours (null : aucun).
 */
export function useReadableMedia(
  fileId: number | null,
  audioOnly: boolean,
  localKey: string | null,
): { media: ReadableMedia; failed: () => void } {
  // Lecture directe en échec : pour quelle vidéo de Kumolys, quel fichier de l'appareil, et
  // quelle copie lisible.
  const [forcedFor, setForcedFor] = useState<number | null>(null);
  const [localFailedFor, setLocalFailedFor] = useState<string | null>(null);
  const [copyFailedFor, setCopyFailedFor] = useState<string | null>(null);
  const forced = fileId !== null && forcedFor === fileId;
  const key = fileId === null || audioOnly ? null : `${fileId}|${forced ? 1 : 0}`;
  const [result, setResult] = useState<{ key: string; media: ReadableMedia } | null>(null);
  const info = useRef<{ id: number; info: MediaInfo | null } | null>(null);

  useEffect(() => {
    if (key === null || fileId === null) return;
    const abort = new AbortController();
    const set = (media: ReadableMedia) => {
      if (!abort.signal.aborted) setResult({ key, media });
    };
    void (async () => {
      let described = info.current?.id === fileId ? info.current.info : undefined;
      if (described === undefined) {
        try {
          const res = await fetch(`${API}/media-info/${fileId}`, {
            credentials: 'same-origin',
            signal: abort.signal,
          });
          described = res.ok ? ((await res.json()) as MediaInfo) : null;
        } catch {
          described = null;
        }
        if (abort.signal.aborted) return;
        info.current = { id: fileId, info: described };
      }
      if (!described) return set({ kind: 'direct' });
      const plan = forced ? fallbackPlan(described) : readableCopyPlan(described, capabilities());
      if (!plan)
        return set(
          forced
            ? { kind: 'error', reason: 'failed', videoCodec: null, audioCodec: null }
            : { kind: 'direct' },
        );
      const codecs = { videoCodec: plan.videoCodec, audioCodec: plan.audioCodec };
      if (!described.ffmpeg) return set({ kind: 'error', reason: 'noFfmpeg', ...codecs });
      const started = Date.now();
      set({ kind: 'preparing', progress: 0, remaining: null, ...codecs });
      try {
        const outcome = await prepare(
          fileId,
          plan,
          (progress) => {
            const elapsed = (Date.now() - started) / 1000;
            const remaining =
              progress > 0.03 && elapsed > 2 ? (elapsed / progress) * (1 - progress) : null;
            set({ kind: 'preparing', progress, remaining, ...codecs });
          },
          abort.signal,
        );
        set(
          outcome === 'ready'
            ? { kind: 'copy', src: `${API}/readable-copy/${fileId}/file?${copyQuery(plan)}` }
            : { kind: 'error', reason: outcome, ...codecs },
        );
      } catch {
        set({ kind: 'error', reason: 'failed', ...codecs });
      }
    })();
    return () => abort.abort();
  }, [key, fileId, forced]);

  let media: ReadableMedia;
  if (key === null)
    media = localKey !== null && localFailedFor === localKey ? localError : { kind: 'direct' };
  else if (result?.key !== key) media = { kind: 'checking' };
  else if (result.media.kind === 'copy' && copyFailedFor === result.media.src)
    media = { kind: 'error', reason: 'failed', videoCodec: null, audioCodec: null };
  else media = result.media;

  const failed = useCallback(() => {
    if (media.kind === 'copy') setCopyFailedFor(media.src);
    else if (key === null) {
      if (localKey !== null) setLocalFailedFor(localKey);
    } else if (media.kind === 'direct' && fileId !== null) setForcedFor(fileId);
  }, [media, key, localKey, fileId]);

  return { media, failed };
}

const localError: ReadableMedia = {
  kind: 'error',
  reason: 'local',
  videoCodec: null,
  audioCodec: null,
};

/**
 * Fichier de l'appareil ouvert dans l'app pour ordinateur : FFmpeg de l'app dit tout de suite
 * si le lecteur le lit tel quel, sinon en prépare une copie lisible sur l'ordinateur. Inactif
 * (`active` faux) dans le navigateur ou sans fichier.
 */
export function useLocalReadable(file: File | null): {
  active: boolean;
  media: ReadableMedia;
  failed: () => void;
  cancel: () => void;
  retry: () => void;
} {
  const host = substationHost().media;
  const active = Boolean(host && file);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ file: File; attempt: number; media: ReadableMedia } | null>(
    null,
  );
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!host || !file) return;
    const abort = new AbortController();
    abortRef.current = abort;
    const set = (media: ReadableMedia) => {
      if (!abort.signal.aborted || media.kind === 'error') setState({ file, attempt, media });
    };
    const started = Date.now();
    void host
      .prepareLocal(
        file,
        (p) => {
          const elapsed = (Date.now() - started) / 1000;
          const remaining =
            p.remaining ??
            (p.progress > 0.03 && elapsed > 2 ? (elapsed / p.progress) * (1 - p.progress) : null);
          set({
            kind: 'preparing',
            progress: p.progress,
            remaining,
            videoCodec: p.videoCodec,
            audioCodec: p.audioCodec,
            local: true,
            encoder: p.encoder,
          });
        },
        abort.signal,
      )
      .then(
        (copy) => set(copy ? { kind: 'copy', src: copy.src } : { kind: 'direct' }),
        (err: unknown) =>
          set(
            abort.signal.aborted
              ? { kind: 'error', reason: 'cancelled', videoCodec: null, audioCodec: null }
              : {
                  kind: 'error',
                  reason: 'localFailed',
                  videoCodec: null,
                  audioCodec: null,
                  detail: err instanceof Error ? err.message : String(err),
                },
          ),
      );
    return () => abort.abort();
  }, [host, file, attempt]);

  const media: ReadableMedia =
    !active || !state || state.file !== file || state.attempt !== attempt
      ? { kind: 'checking' }
      : state.media;
  const failed = useCallback(() => {
    if (file)
      setState({
        file,
        attempt,
        media: { kind: 'error', reason: 'localFailed', videoCodec: null, audioCodec: null },
      });
  }, [file, attempt]);
  const cancel = useCallback(() => abortRef.current?.abort(), []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { active, media, failed, cancel, retry };
}
