import { capabilities } from '@kumolys-web/apps/media/caps';
import { setSubstationHost, type HostAiSettings } from '@kumolys-web/apps/substation/hostServices';
import { apiFetch } from '@kumolys-web/apps/substation/ui/lib/http';
import { tNow } from '@kumolys-web/i18n';
import type { EncoderInfo } from '../../shared/tools';

/**
 * Services de l'app donnés à l'éditeur : FFmpeg (copies lisibles et formes d'onde des fichiers
 * de l'ordinateur), Whisper en local et traduction IA avec la clé du trousseau. Dans une
 * fenêtre d'instance, la traduction passe par l'instance si le compte y a une clé et que les
 * préférences le permettent (comme dans le navigateur).
 */
const bridge = window.kumolysDesktop;

/** Nom lisible d'un encodeur FFmpeg. */
export function encoderLabel(e: EncoderInfo | null): string | null {
  if (!e) return null;
  const names: Record<string, string> = {
    h264_videotoolbox: 'VideoToolbox',
    h264_nvenc: 'NVENC',
    h264_qsv: 'Quick Sync',
    h264_amf: 'AMF',
    h264_mf: 'Media Foundation',
    h264_vaapi: 'VA-API',
    libopenh264: 'OpenH264',
    'libvpx-vp9': 'VP9',
  };
  const name = names[e.name] ?? e.name;
  return e.kind === 'gpu'
    ? tNow('{name} (carte graphique)', { name })
    : tNow('{name} (processeur)', { name });
}

interface InstanceAi {
  provider: string | null;
  model: string | null;
  apiKeySet: boolean;
}

async function instanceAi(): Promise<InstanceAi | null> {
  try {
    const res = await apiFetch('/api/me/ai-settings');
    return res.ok ? ((await res.json()) as InstanceAi) : null;
  } catch {
    return null;
  }
}

/** Fonction d'arrêt pour le pont, reliée au signal de l'éditeur. */
function onAbort(signal: AbortSignal) {
  return (cancel: () => void) => {
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  };
}

export function installSubstationHost(options: { instance: boolean }): void {
  // Sélecteur classique pour les vidéos et sons de l'ordinateur : ses fichiers gardent leur
  // chemin, que FFmpeg et Whisper lisent (ceux de l'API File System Access n'en ont pas
  // toujours).
  Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true });

  /** Fenêtre d'instance : la clé du compte est-elle utilisée ? */
  const useInstance = async (): Promise<InstanceAi | null> => {
    if (!options.instance) return null;
    const status = await bridge.aiStatus();
    if (status.keySource !== 'instance') return null;
    const remote = await instanceAi();
    return remote?.apiKeySet && remote.provider && remote.model ? remote : null;
  };

  setSubstationHost({
    media: {
      prepareLocal: (file, onProgress, signal) =>
        bridge.mediaPrepare(
          file,
          capabilities(),
          (p) => onProgress({ ...p, encoder: encoderLabel(p.encoder) }),
          onAbort(signal),
        ),
      peaksLocal: (file, onProgress, signal) =>
        bridge.mediaPeaks(file, onProgress, onAbort(signal)),
    },
    whisper: {
      info: async () => {
        const s = await bridge.whisperStatus();
        if (!s.available)
          throw new Error(tNow('Whisper n’est pas livré avec cette version de l’app.'));
        return {
          models: s.models,
          acceleration: s.acceleration,
          accelerations: [
            {
              id: 'auto',
              label: s.auto
                ? tNow('Automatique : {name}', { name: accelerationLabel(s.auto, s.gpuName) })
                : tNow('Automatique'),
            },
            ...s.accelerations.map((id) => ({ id, label: accelerationLabel(id, s.gpuName) })),
          ],
        };
      },
      transcribe: (request, onEvent, signal) =>
        bridge.whisperTranscribe(
          request,
          (e) =>
            onEvent(
              e.stage === 'transcribe'
                ? { ...e, acceleration: accelerationLabel(e.acceleration, null) }
                : e,
            ),
          onAbort(signal),
        ),
    },
    ai: {
      settings: async (): Promise<HostAiSettings> => {
        const remote = await useInstance();
        if (remote)
          return {
            provider: remote.provider,
            model: remote.model,
            apiKeySet: true,
            source: 'instance',
          };
        const s = await bridge.aiStatus();
        return { provider: s.provider, model: s.model, apiKeySet: s.keySet, source: 'local' };
      },
      translate: async (request, signal) => {
        if (await useInstance()) {
          const res = await apiFetch('/api/ai/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify(request),
          });
          const body = (await res.json().catch(() => null)) as {
            text?: string;
            error?: { message?: string };
          } | null;
          if (res.ok && typeof body?.text === 'string') return body.text;
          const err = new Error(body?.error?.message ?? `HTTP ${res.status}`);
          throw res.status === 409 ? Object.assign(err, { code: 'not_configured' }) : err;
        }
        return bridge.aiTranslate(request, onAbort(signal));
      },
      openSettings: () => bridge.openPreferences('ai'),
    },
  });
}

/** Nom lisible d'une accélération de Whisper. */
export function accelerationLabel(id: string, gpuName: string | null): string {
  switch (id) {
    case 'metal':
      return 'Metal';
    case 'cuda':
      return gpuName ? `CUDA (${gpuName})` : 'CUDA';
    case 'vulkan':
      return gpuName ? `Vulkan (${gpuName})` : 'Vulkan';
    case 'cpu':
      return tNow('Processeur');
    default:
      return id;
  }
}
