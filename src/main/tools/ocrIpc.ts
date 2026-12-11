import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, stat } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import {
  OCR_DEFAULTS,
  OCR_LANGUAGES,
  type OcrAcceleration,
  type OcrAdvanced,
  type OcrJobSpec,
  type OcrLine,
  type OcrZone,
  type TextPosition,
  type ZoneMode,
} from '../../shared/ocr';
import { TOOLS_IPC, type OcrStatus, type OcrVideoInfo } from '../../shared/tools';
import { grabFrame, probeVideo } from '../ocr/frames';
import type { OcrService } from '../ocr/service';
import type { Caller } from './ipc';
import type { PrefsStore } from './prefs';
import { startRelay } from './whisper';

/**
 * Pont de l'OCR des sous-titres incrustés (reprise de VideOCR) : état, modèles, aperçu d'une
 * image, travaux. Une vidéo d'instance passe par le relais local de Whisper (jeton jamais
 * donné à FFmpeg en clair dans ses arguments).
 */
export interface OcrIpcDeps {
  caller: (e: IpcMainInvokeEvent | IpcMainEvent) => Caller | undefined;
  service: OcrService;
  ffmpeg: () => string | null;
  ffprobe: () => string | null;
  gpuName: () => Promise<string | null>;
  prefs: PrefsStore;
  fetch: typeof fetch;
  modelsSize: () => Promise<number>;
  broadcast: () => void;
  chooseFolder: (e: IpcMainInvokeEvent) => Promise<string | null>;
  /** Dossier par défaut des images de contrôle d'une vidéo d'instance. */
  picturesDir: () => string;
  keepAwake: () => number;
  release: (id: number) => void;
  sleep: () => void;
  /** Gestion des tâches longues de registerToolsIpc (avancement, arrêt). */
  handle: (
    channel: string,
    fn: (caller: Caller, e: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ) => void;
  job: <T>(
    e: IpcMainInvokeEvent,
    id: unknown,
    run: (progress: (v: unknown) => void, signal: AbortSignal) => Promise<T>,
  ) => Promise<T>;
  on: (channel: string, fn: (e: IpcMainEvent, ...args: unknown[]) => void) => void;
  localPath: (v: unknown) => string;
}

/** Relais local vers une vidéo d'instance, gardé quelques minutes (aperçus successifs). */
class Relays {
  private readonly map = new Map<
    string,
    { url: Promise<{ url: string; close: () => Promise<void> }>; timer: NodeJS.Timeout }
  >();

  constructor(private readonly fetcher: typeof fetch) {}

  async get(origin: string, token: string, fileId: number): Promise<string> {
    const key = `${origin}|${fileId}`;
    let entry = this.map.get(key);
    if (entry) clearTimeout(entry.timer);
    else {
      const url = startRelay(`${origin}/api/v1/files/${fileId}/content`, token, this.fetcher);
      entry = { url, timer: setTimeout(() => undefined, 0) };
      this.map.set(key, entry);
      url.catch(() => this.map.delete(key));
    }
    const current = entry;
    current.timer = setTimeout(() => {
      this.map.delete(key);
      void current.url.then((r) => r.close()).catch(() => undefined);
    }, 10 * 60_000);
    current.timer.unref();
    return (await current.url).url;
  }
}

const POSITIONS: TextPosition[] = ['center', 'left', 'right', 'any'];
const MODES: ZoneMode[] = ['one', 'two', 'full'];

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function cleanZones(v: unknown): OcrZone[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 2).map((raw) => {
    const z = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const int = (x: unknown) => Math.round(num(x, 0, 16384, 0));
    const alignment = Number(z.alignment);
    return {
      x: int(z.x),
      y: int(z.y),
      width: Math.max(2, int(z.width)),
      height: Math.max(2, int(z.height)),
      position: POSITIONS.includes(z.position as TextPosition)
        ? (z.position as TextPosition)
        : 'center',
      ...(Number.isInteger(alignment) && alignment >= 1 && alignment <= 9
        ? { alignment: alignment as OcrZone['alignment'] }
        : {}),
    };
  });
}

/** Réglages avancés reçus de l'interface, bornés (mêmes défauts que VideOCR). */
export function cleanAdvanced(v: unknown): OcrAdvanced {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const d = OCR_DEFAULTS;
  const bool = (x: unknown, f: boolean) => (typeof x === 'boolean' ? x : f);
  return {
    framesToSkip: Math.round(num(a.framesToSkip, 0, 600, d.framesToSkip)),
    ssimThreshold: num(a.ssimThreshold, 0, 100, d.ssimThreshold),
    brightnessThreshold:
      a.brightnessThreshold === null || a.brightnessThreshold === undefined
        ? null
        : Math.round(num(a.brightnessThreshold, 0, 255, 0)),
    ocrImageMaxWidth: Math.round(num(a.ocrImageMaxWidth, 0, 7680, d.ocrImageMaxWidth)),
    disableStitching: bool(a.disableStitching, d.disableStitching),
    confThreshold: num(a.confThreshold, 0, 100, d.confThreshold),
    useAngleCls: bool(a.useAngleCls, d.useAngleCls),
    useServerModel: bool(a.useServerModel, d.useServerModel),
    normalizeToSimplifiedChinese: bool(
      a.normalizeToSimplifiedChinese,
      d.normalizeToSimplifiedChinese,
    ),
    simThreshold: num(a.simThreshold, 0, 100, d.simThreshold),
    maxMergeGap: num(a.maxMergeGap, 0, 60, d.maxMergeGap),
    minSubtitleDuration: num(a.minSubtitleDuration, 0, 60, d.minSubtitleDuration),
    snapToFrames: bool(a.snapToFrames, d.snapToFrames),
    saveOcrImages: bool(a.saveOcrImages, d.saveOcrImages),
    ...(typeof a.ocrImagesDir === 'string' && a.ocrImagesDir.length <= 64
      ? { ocrImagesDir: a.ocrImagesDir }
      : {}),
  };
}

/** Nom libre à côté de `file` : « Épisode 12.ass », sinon « Épisode 12 (2).ass »… */
async function freeName(dir: string, base: string, ext: string): Promise<string> {
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? `${base}.${ext}` : `${base} (${i}).${ext}`;
    const exists = await stat(path.join(dir, name)).then(
      () => true,
      () => false,
    );
    if (!exists) return name;
  }
  throw new Error('Aucun nom de fichier libre.');
}

export function registerOcrIpc(deps: OcrIpcDeps): void {
  const relays = new Relays(deps.fetch);
  /** Dossiers choisis pour les images de contrôle (jeton → chemin). */
  const folders = new Map<string, string>();

  /** Entrée de FFmpeg pour une source : chemin local ou adresse du relais local. */
  const inputOf = async (caller: Caller, v: unknown): Promise<{ input: string; file?: string }> => {
    const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    if (src.kind === 'file') {
      const file = deps.localPath(src.path);
      return { input: file, file };
    }
    const fileId = Number(src.fileId);
    if (src.kind !== 'kumolys' || !caller.instance || !Number.isSafeInteger(fileId) || fileId <= 0)
      throw new Error('Source invalide.');
    return {
      input: await relays.get(caller.instance.origin, caller.instance.token, fileId),
    };
  };

  const tools = () => {
    const ffmpeg = deps.ffmpeg();
    const ffprobe = deps.ffprobe();
    if (!ffmpeg || !ffprobe) throw new Error('FFmpeg est introuvable.');
    return { ffmpeg, ffprobe };
  };

  deps.handle(TOOLS_IPC.ocrStatus, async (): Promise<OcrStatus> => {
    const hw = await deps.service.hardware();
    return {
      available: !!deps.ffmpeg() && !!deps.ffprobe(),
      runtime: hw.runtimeVersion,
      accelerations: hw.backends.filter((b) => b !== 'auto'),
      acceleration: deps.prefs.get().ocrAcceleration,
      auto: hw.auto,
      gpuName: await deps.gpuName(),
      cores: cpus().length,
      models: await deps.service.models(),
      modelsSize: await deps.modelsSize(),
    };
  });

  deps.handle(TOOLS_IPC.ocrProbe, async (caller, _e, source): Promise<OcrVideoInfo> => {
    const { input } = await inputOf(caller, source);
    const info = await probeVideo(tools().ffprobe, input);
    return {
      width: Math.round(info.width * info.sar),
      height: info.height,
      durationMs: info.durationMs,
      fps: info.fps,
    };
  });

  deps.handle(TOOLS_IPC.ocrFrame, async (caller, _e, source, timeMs) => {
    const { input } = await inputOf(caller, source);
    const { ffmpeg, ffprobe } = tools();
    const info = await probeVideo(ffprobe, input);
    const jpeg = await grabFrame(ffmpeg, input, info, num(timeMs, 0, 48 * 3_600_000, 0));
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  });

  deps.handle(TOOLS_IPC.ocrRun, (caller, e, id, raw) =>
    deps.job(e, id, async (progress, signal): Promise<OcrLine[]> => {
      const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      if (typeof o.lang !== 'string' || !(o.lang in OCR_LANGUAGES))
        throw new Error('Langue inconnue.');
      const { input, file } = await inputOf(caller, o.source);
      const advanced = cleanAdvanced(o.advanced);
      const accel = ['auto', 'dml', 'coreml', 'cpu'].includes(String(o.acceleration))
        ? (o.acceleration as OcrAcceleration)
        : 'auto';
      const startMs = Math.round(num(o.startMs, 0, 48 * 3_600_000, 0));
      const endMs =
        typeof o.endMs === 'number' && o.endMs > startMs
          ? Math.round(num(o.endMs, 0, 48 * 3_600_000, 0))
          : undefined;
      const name = file ? path.basename(file) : 'video';
      const spec: OcrJobSpec = {
        video: file ? { kind: 'local', token: '', name } : { kind: 'url', url: '', name },
        lang: o.lang,
        mode: MODES.includes(o.mode as ZoneMode) ? (o.mode as ZoneMode) : 'one',
        zones: cleanZones(o.zones),
        start: startMs,
        ...(endMs !== undefined ? { end: endMs } : {}),
        postProcessing: o.postProcessing === true,
        acceleration: accel,
        advanced,
      };
      let imagesDir: string | undefined;
      if (advanced.saveOcrImages) {
        const chosen = advanced.ocrImagesDir ? folders.get(advanced.ocrImagesDir) : undefined;
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const folder = `${name.replace(/\.[^.]+$/, '')} - OCR ${stamp}`;
        imagesDir = chosen
          ? path.join(chosen, folder)
          : file
            ? path.join(path.dirname(file), folder)
            : path.join(deps.picturesDir(), 'Kumolys Substation OCR', folder);
      }
      const result = await deps.service.run(spec, input, { imagesDir }, progress, signal);
      return result.lines;
    }),
  );

  deps.handle(TOOLS_IPC.ocrImages, (_c, e, id, raw) =>
    deps.job(e, id, async (progress, signal) => {
      const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      if (typeof o.lang !== 'string' || !(o.lang in OCR_LANGUAGES))
        throw new Error('Langue inconnue.');
      const accel = ['auto', 'dml', 'coreml', 'cpu'].includes(String(o.acceleration))
        ? (o.acceleration as OcrAcceleration)
        : 'auto';
      const list = Array.isArray(o.images) ? o.images.slice(0, 64) : [];
      const images = list.map((raw) => {
        const img = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const width = Math.round(num(img.width, 1, 8192, 1));
        const height = Math.round(num(img.height, 1, 8192, 1));
        if (!(img.rgba instanceof Uint8Array) || img.rgba.length !== width * height * 4)
          throw new Error('Image invalide.');
        return { width, height, rgba: img.rgba };
      });
      return deps.service.recognizeImages(o.lang, accel, images, progress, signal);
    }),
  );
  deps.handle(TOOLS_IPC.ocrDownload, (_c, e, id, model) =>
    deps.job(e, id, async (progress, signal) => {
      if (typeof model !== 'string') throw new Error('Modèle invalide.');
      await deps.service.download(model, progress, signal);
      deps.broadcast();
    }),
  );
  deps.handle(TOOLS_IPC.ocrRemove, async (_c, _e, model) => {
    if (typeof model !== 'string') throw new Error('Modèle invalide.');
    await deps.service.remove(model);
    deps.broadcast();
  });
  deps.handle(TOOLS_IPC.ocrAccel, async (_c, _e, accel) => {
    if (typeof accel !== 'string') throw new Error('Paramètres invalides.');
    await deps.prefs.update({ ocrAcceleration: accel });
    deps.broadcast();
  });

  deps.handle(TOOLS_IPC.ocrSave, async (_c, _e, video, ext, text) => {
    const file = deps.localPath(video);
    if (ext !== 'ass' && ext !== 'srt') throw new Error('Format invalide.');
    if (typeof text !== 'string' || text.length > 50_000_000) throw new Error('Texte invalide.');
    const dir = path.dirname(file);
    const base = path.basename(file).replace(/\.[^.]+$/, '');
    await mkdir(dir, { recursive: true });
    // O_EXCL : jamais d'écrasement, même si un fichier apparaît entre-temps.
    for (let attempt = 0; attempt < 5; attempt++) {
      const name = await freeName(dir, base, ext);
      try {
        const handle = await open(
          path.join(dir, name),
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
          0o644,
        );
        try {
          await handle.writeFile(ext === 'ass' ? `﻿${text}` : text, 'utf8');
        } finally {
          await handle.close();
        }
        return name;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      }
    }
    throw new Error('Aucun nom de fichier libre.');
  });

  deps.handle(TOOLS_IPC.ocrFolder, async (_c, e) => {
    const dir = await deps.chooseFolder(e);
    if (!dir) return null;
    const token = randomUUID();
    folders.set(token, dir);
    return { token, label: dir };
  });

  deps.handle(TOOLS_IPC.ocrAwake, () => deps.keepAwake());
  deps.on(TOOLS_IPC.ocrRelease, (_e, id) => {
    if (typeof id === 'number') deps.release(id);
  });
  deps.on(TOOLS_IPC.ocrSleep, () => deps.sleep());
}

/** Mise en veille de l'ordinateur (fin de la file d'attente de l'OCR). */
export function sleepComputer(platform: NodeJS.Platform = process.platform): void {
  const [cmd, args] =
    platform === 'win32'
      ? ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']]
      : platform === 'darwin'
        ? ['pmset', ['sleepnow']]
        : ['systemctl', ['suspend']];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true })
      .on('error', () => undefined)
      .unref();
  } catch {
    // Mise en veille refusée par le système : rien d'autre à faire.
  }
}
