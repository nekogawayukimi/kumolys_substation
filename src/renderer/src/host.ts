import { capabilities } from '@kumolys-web/apps/media/caps';
import {
  setSubstationHost,
  type HostAiSettings,
  type HostOcr,
  type HostOcrSource,
} from '@kumolys-web/apps/substation/hostServices';
import { apiFetch } from '@kumolys-web/apps/substation/ui/lib/http';
import { tNow } from '@kumolys-web/i18n';
import { excludeBuiltinFonts } from '@kumolys-web/fonts/library';
import { makeZip } from '@kumolys-web/apps/substation/fonts/zip';
import type { FontPrefs } from '../../shared/fonts';
import { OCR_LANGUAGES, SPACING_LANGUAGES } from '../../shared/ocr';
import { MODELS, requiredModels } from '../../shared/ocrModels';
import type { EncoderInfo } from '../../shared/tools';
import { HOST_FILE_TYPE } from '../../shared/ipc';
import { desktopScripts } from './scriptsHost';

/**
 * Services de l'app donnés à l'éditeur : FFmpeg (copies lisibles et formes d'onde des fichiers
 * de l'ordinateur), Whisper en local et traduction IA avec la clé du trousseau. Dans une
 * fenêtre d'instance, la traduction passe par l'instance si le compte y a une clé et que les
 * préférences le permettent (comme dans le navigateur).
 */
const bridge = window.kumolysDesktop;

/** Jeton du fichier de l'ordinateur ouvert, par identifiant local (section projet des .ass). */
const documentTokens = new Map<number, string>();

export function setDocumentToken(fileId: number, token: string | null): void {
  if (token) documentTokens.set(fileId, token);
  else documentTokens.delete(fileId);
}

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

  // Kozuka Gothic n'est pas livrée avec l'app (police commerciale, dépôt public) : elle est
  // cherchée dans Kumolys Polices puis sur l'ordinateur.
  excludeBuiltinFonts(['kozuka']);
  let fontPrefs: FontPrefs | null = null;
  const loadFontPrefs = () =>
    void bridge
      .fontsStatus()
      .then((s) => {
        fontPrefs = s.prefs;
      })
      .catch(() => undefined);
  loadFontPrefs();
  bridge.onToolsChange(loadFontPrefs);

  setSubstationHost({
    // Correcteur livré avec l'app, hors ligne ; s'il ne peut pas servir (Android, Java
    // absent), lib/grammar.ts passe par l'instance connectée.
    grammar: {
      check: async (request, signal) => {
        signal?.throwIfAborted();
        return bridge.grammarCheck(request);
      },
    },
    project: {
      openBeside: async (fileId, relative) => {
        const token = documentTokens.get(fileId);
        if (!token) return { file: null, searchedIn: null };
        const found = await bridge.projectOpenBeside(token, relative);
        return {
          searchedIn: found.searchedIn,
          // `File` vide que le pont sait retrouver (voir HOST_FILE_TYPE).
          file: found.id
            ? new File([], found.name, {
                type: HOST_FILE_TYPE + found.id,
                lastModified: found.lastModified,
              })
            : null,
        };
      },
      relativePath: async (fileId, file) => {
        const token = documentTokens.get(fileId);
        return token ? bridge.projectRelativePath(token, file) : null;
      },
    },
    fonts: {
      list: () => bridge.fontsList(),
      read: (key) => bridge.fontsRead(key),
      preferLocal: () => fontPrefs?.preferLocal ?? false,
      sources: () => ({
        attached: fontPrefs?.attached ?? true,
        cloud: fontPrefs?.cloud ?? true,
        builtin: fontPrefs?.builtin ?? true,
      }),
      saveFiles: (files, zipName) =>
        zipName ? bridge.fontsSaveZip(zipName, makeZip(files)) : bridge.fontsSaveFolder(files),
      openSettings: () => bridge.openPreferences('fonts'),
    },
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
    ...(bridge.ocrSupported ? { ocr: ocrHost() } : {}),
    // Scripts Lua du dossier des scripts de l'ordinateur (Préférences › Scripts).
    scripts: desktopScripts,
    tracks: {
      list: (file) => bridge.tracksList(file),
      extract: (file, index, format) => bridge.tracksExtract(file, index, format),
      share: (file) => bridge.tracksShare(file),
      // `File` vide que le pont sait retrouver (voir HOST_FILE_TYPE).
      fileFor: (id, name) => new File([], name, { type: HOST_FILE_TYPE + id }),
      chooseFolder: (near) => bridge.tracksChooseFolder(near),
      folderOf: (file) => bridge.tracksFolderOf(file),
      write: (folder, name, data, conflict) => bridge.tracksWrite(folder, name, data, conflict),
      showFolder: (folder) => bridge.tracksShowFolder(folder),
      openDocument: (name, text) => bridge.openDocument(name, text),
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

/** Nom lisible d'une accélération de l'OCR (ONNX Runtime). */
export function ocrAccelerationLabel(id: string, gpuName: string | null): string {
  switch (id) {
    case 'dml':
      return gpuName ? `DirectML (${gpuName})` : 'DirectML';
    case 'coreml':
      return 'Core ML';
    case 'cpu':
      return tNow('Processeur');
    default:
      return id;
  }
}

/** Requêtes vers l'instance de la fenêtre (relayées avec le jeton de l'appareil). */
async function instanceJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.method && init.method !== 'GET') headers.set('X-Kumolys-Request', '1');
  const res = await fetch(url, { ...init, headers });
  const body = (await res.json().catch(() => null)) as
    (T & { error?: { message?: string } }) | null;
  if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body as T;
}

/**
 * Nouveau sous-titre à côté d'une vidéo de l'instance : dossier de la vidéo (pour qui la
 * voit), fichier créé sans écraser (« Épisode 12 (2).ass »), puis son contenu.
 */
async function saveBesideOnInstance(
  fileId: number,
  extension: 'ass' | 'srt',
  text: string,
): Promise<string> {
  const place = await instanceJson<{ space: string; folder: string; name: string }>(
    `/api/v1/files/${fileId}/place`,
  );
  const base = place.name.replace(/\.[^.]+$/, '');
  const folder = place.folder.endsWith('/') ? place.folder : `${place.folder}/`;
  const entry = await instanceJson<{ id: number; name: string }>('/api/v1/files/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      space: place.space,
      path: `${folder}${base}.${extension}`,
      kind: extension,
    }),
  });
  await instanceJson(`/api/v1/files/${entry.id}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: text,
  });
  return entry.name;
}

function ocrHost(): HostOcr {
  const languages: Record<string, string> = { ...OCR_LANGUAGES };
  const sizes = new Map(MODELS.map((m) => [m.id, m.size]));
  const toInput = (source: HostOcrSource) => source;
  return {
    info: async () => {
      const s = await bridge.ocrStatus();
      if (!s.available) throw new Error(tNow('FFmpeg est introuvable.'));
      const installed = s.models.filter((m) => m.installed).map((m) => m.id);
      return {
        languages,
        accelerations: [
          {
            id: 'auto',
            label: tNow('Automatique : {name}', {
              name: ocrAccelerationLabel(s.auto, s.gpuName),
            }),
          },
          ...s.accelerations.map((id) => ({ id, label: ocrAccelerationLabel(id, s.gpuName) })),
        ],
        acceleration: s.acceleration,
        installed,
        modelsFor: (lang, o) => {
          try {
            return requiredModels(lang, o.server, o.angle, o.spacing).map((id) => ({
              id,
              size: sizes.get(id) ?? 0,
            }));
          } catch {
            return [];
          }
        },
        spacingLanguages: Object.keys(SPACING_LANGUAGES),
      };
    },
    probe: (source) => bridge.ocrProbe(toInput(source)),
    frame: (source, timeMs) => bridge.ocrFrame(toInput(source), timeMs),
    run: async (request, onProgress, signal) => {
      const lines = await bridge.ocrRun(
        {
          source: toInput(request.source),
          lang: request.lang,
          mode: request.mode,
          zones: request.zones.map((z) => ({
            x: z.x,
            y: z.y,
            width: z.width,
            height: z.height,
            position: z.position,
            ...(z.alignment ? { alignment: z.alignment as never } : {}),
          })),
          startMs: request.startMs,
          ...(request.endMs !== undefined ? { endMs: request.endMs } : {}),
          postProcessing: request.postProcessing,
          acceleration: request.acceleration,
          advanced: request.advanced,
        },
        (p) =>
          onProgress({
            stage: p.stage,
            ratio: p.ratio,
            positionMs: p.position,
            durationMs: p.duration,
            framesRead: p.framesRead,
            framesKept: p.framesKept,
            lines: p.lines,
            backend: p.backend ? ocrAccelerationLabel(p.backend, null) : undefined,
            etaSeconds: p.etaSeconds,
            preview: p.preview?.map((x) => ({
              startMs: x.line.start,
              text: x.line.text,
              zone: x.line.zone,
              thumbnail: x.thumbnail ? `data:image/png;base64,${x.thumbnail}` : undefined,
            })),
          }),
        onAbort(signal),
      );
      return lines.map((l) => ({ startMs: l.start, endMs: l.end, text: l.text, zone: l.zone }));
    },
    recognize: (request, onProgress, signal) =>
      bridge.ocrImages(
        { lang: request.lang, acceleration: request.acceleration, images: request.images },
        () => onProgress(0, request.images.length),
        onAbort(signal),
      ),
    saveBeside: (source, extension, text) =>
      source.kind === 'file'
        ? bridge.ocrSaveBeside(source.file, extension, text)
        : saveBesideOnInstance(source.fileId, extension, text),
    chooseFolder: () => bridge.ocrChooseFolder(),
    keepAwake: () => {
      const id = bridge.ocrKeepAwake();
      return () => void id.then((n) => bridge.ocrRelease(n));
    },
    sleep: () => bridge.ocrSleep(),
    openSettings: () => bridge.openPreferences('ocr'),
  };
}
