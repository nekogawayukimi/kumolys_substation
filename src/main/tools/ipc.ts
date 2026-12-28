import { HOST_PREFIX, hostFilePath } from '../hostFiles';
import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import {
  TOOLS_IPC,
  type AiStatus,
  type MediaStatus,
  type PlayerCaps,
  type PreferencesSection,
  type WhisperStatus,
} from '../../shared/tools';
import {
  cleanTranslateInput,
  NotConfiguredError,
  testKey,
  translateWith,
  type AiKeyStore,
} from './ai';
import { CACHE_LIMIT_CHOICES, type PrefsStore } from './prefs';
import type { AppCache } from './cache';
import type { MediaEngine } from './media';
import { MODELS, startRelay, WhisperEngine, type WhisperRequest } from './whisper';

/** Fenêtre appelante, telle que la voit le processus principal. */
export interface Caller {
  /** Hôte de la page dans `kumolys-app://` (copies servies sous la même origine). */
  pageHost: string;
  /** Instance de la fenêtre, avec son jeton, pour une fenêtre d'instance. */
  instance?: { origin: string; token: string };
}

type Handler = (caller: Caller, e: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

export interface ToolsDeps {
  /** Appels acceptés seulement de nos fenêtres (`guard('any', …)` du processus principal). */
  caller: (e: IpcMainInvokeEvent | IpcMainEvent) => Caller | undefined;
  media: MediaEngine;
  whisper: WhisperEngine;
  whisperVersion: () => string | null;
  gpuName: () => Promise<string | null>;
  prefs: PrefsStore;
  cache: AppCache;
  keys: AiKeyStore;
  /** Identifiant du trousseau : macos, windows, gnome, kwallet, none. */
  keychain: () => string;
  fetch: typeof fetch;
  openPreferences: (section?: PreferencesSection) => void;
  openFolder: (dir: string) => void;
  chooseModelFile: (e: IpcMainInvokeEvent) => Promise<string | null>;
  /** Prévient toutes les fenêtres (préférences changées). */
  broadcast: () => void;
}

/** Copies lisibles servies sous `/__media/<jeton>` (jetons propres à chaque hôte). */
export class MediaTokens {
  private readonly map = new Map<string, { file: string; type: string; host: string }>();

  add(file: string, type: string, host: string): string {
    for (const [token, v] of this.map) if (v.file === file && v.host === host) return token;
    const token = randomUUID();
    this.map.set(token, { file, type, host });
    return token;
  }

  get(token: string, host: string): { file: string; type: string } | undefined {
    const v = this.map.get(token);
    return v && v.host === host && existsSync(v.file) ? v : undefined;
  }
}

/** Chemin d'un fichier de l'ordinateur passé par le pont (tiré d'un `File` choisi). */
/** Type donné au lecteur pour un original lu tel quel (même choix que l'éditeur). */
function playerType(file: string): string {
  const ext = path.extname(file).slice(1).toLowerCase();
  const audio: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/mp4',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
  };
  if (audio[ext]) return audio[ext];
  return ext === 'webm' ? 'video/webm' : 'video/mp4';
}

export function localPath(v: unknown): string {
  // Média trouvé à côté d'un sous-titre (section projet des .ass), voir hostFiles.ts.
  if (typeof v === 'string' && v.startsWith(HOST_PREFIX)) {
    const file = hostFilePath(v);
    if (!file) throw new Error('Fichier introuvable.');
    return file;
  }
  if (typeof v !== 'string' || !path.isAbsolute(v) || v.length > 4096)
    throw new Error('Fichier invalide.');
  const s = statSync(v, { throwIfNoEntry: false });
  if (!s?.isFile()) throw new Error('Fichier introuvable.');
  return v;
}

function cleanCaps(v: unknown): PlayerCaps {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const list = (x: unknown) =>
    Array.isArray(x)
      ? x
          .filter((c): c is string => typeof c === 'string' && /^[a-z0-9_]{1,20}$/.test(c))
          .slice(0, 40)
      : [];
  return { video: list(o.video), audio: list(o.audio), video10: list(o.video10) };
}

function cleanRange(v: unknown): WhisperRequest['range'] {
  if (!v || typeof v !== 'object') return undefined;
  const { startMs, endMs } = v as Record<string, unknown>;
  if (typeof startMs !== 'number' || typeof endMs !== 'number') return undefined;
  if (!(startMs >= 0) || !(endMs > startMs) || endMs > 48 * 3_600_000) return undefined;
  return { startMs: Math.round(startMs), endMs: Math.round(endMs) };
}

/** Outils de registerToolsIpc repris par d'autres ponts (OCR). */
export interface ToolsIpcApi {
  handle: (channel: string, fn: Handler) => void;
  job: <T>(
    e: IpcMainInvokeEvent,
    id: unknown,
    run: (progress: (v: unknown) => void, signal: AbortSignal) => Promise<T>,
  ) => Promise<T>;
}

export function registerToolsIpc(deps: ToolsDeps, tokens: MediaTokens): ToolsIpcApi {
  /** Tâches en cours (copie, forme d'onde, Whisper…), par fenêtre et identifiant. */
  const jobs = new Map<string, AbortController>();
  const watched = new WeakSet<WebContents>();

  const handle = (channel: string, fn: Handler) =>
    ipcMain.handle(channel, async (e, ...args: unknown[]) => {
      const caller = deps.caller(e);
      if (!caller) throw new Error('Appel refusé.');
      return fn(caller, e, ...args);
    });

  /** Tâche longue : avancement envoyé à la fenêtre, arrêt par `cancel` ou à sa fermeture. */
  const job = async <T>(
    e: IpcMainInvokeEvent,
    id: unknown,
    run: (progress: (v: unknown) => void, signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    if (typeof id !== 'string' || id.length > 64) throw new Error('Paramètres invalides.');
    const key = `${e.sender.id}:${id}`;
    const abort = new AbortController();
    jobs.set(key, abort);
    if (!watched.has(e.sender)) {
      watched.add(e.sender);
      const id0 = e.sender.id;
      e.sender.once('destroyed', () => {
        for (const [k, a] of jobs) if (k.startsWith(`${id0}:`)) a.abort();
      });
    }
    const sender = e.sender;
    try {
      return await run((v) => {
        if (!sender.isDestroyed()) sender.send(TOOLS_IPC.progress, id, v);
      }, abort.signal);
    } finally {
      jobs.delete(key);
    }
  };

  ipcMain.on(TOOLS_IPC.cancel, (e, id: unknown) => {
    if (!deps.caller(e) || typeof id !== 'string') return;
    jobs.get(`${e.sender.id}:${id}`)?.abort();
  });

  // ---- Vidéo et FFmpeg ----
  handle(TOOLS_IPC.mediaStatus, async (): Promise<MediaStatus> => {
    const prefs = deps.prefs.get();
    const available = deps.media.available();
    const [version, gpl, encoders, auto, usage] = await Promise.all([
      deps.media.version(),
      deps.media.gpl(),
      available ? deps.media.usableEncoders() : Promise.resolve([]),
      available ? deps.media.encoder() : Promise.resolve(null),
      deps.cache.usage(),
    ]);
    return {
      available,
      version,
      gpl,
      encoders,
      encoder: prefs.copyEncoder,
      auto: prefs.copyEncoder === 'auto' ? auto : (encoders[0] ?? null),
      cacheLimit: prefs.cacheLimit,
      cacheLimits: CACHE_LIMIT_CHOICES,
      usage,
    };
  });
  handle(TOOLS_IPC.mediaPrepare, (caller, e, id, file, caps) =>
    job(e, id, async (progress, signal) => {
      const original = localPath(file);
      const out = await deps.media.prepare(original, cleanCaps(caps), progress, signal);
      if (!out) {
        // La page n'a qu'un `File` vide pour un média trouvé à côté du sous-titre : elle lit
        // alors l'original servi par l'app.
        if (typeof file !== 'string' || !file.startsWith(HOST_PREFIX)) return null;
        const type = playerType(original);
        return {
          src: `kumolys-app://${caller.pageHost}/__media/${tokens.add(original, type, caller.pageHost)}`,
          type,
        };
      }
      const type = out.container === 'webm' ? 'video/webm' : 'video/mp4';
      const token = tokens.add(out.file, type, caller.pageHost);
      return { src: `kumolys-app://${caller.pageHost}/__media/${token}`, type };
    }),
  );
  handle(TOOLS_IPC.mediaPeaks, (_c, e, id, file) =>
    job(e, id, async (progress, signal) => {
      const data = await deps.media.peaks(localPath(file), progress, signal);
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }),
  );
  handle(TOOLS_IPC.mediaPrefs, async (_c, _e, v) => {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    await deps.prefs.update({
      ...(typeof o.encoder === 'string' ? { copyEncoder: o.encoder } : {}),
      ...(typeof o.cacheLimit === 'number' ? { cacheLimit: o.cacheLimit } : {}),
    });
    await deps.cache.prune([], deps.media.writing).catch(() => undefined);
    deps.broadcast();
  });
  handle(TOOLS_IPC.clearCache, async () => {
    await deps.cache.clear(deps.media.writing);
    deps.broadcast();
  });
  ipcMain.on(TOOLS_IPC.openCache, (e) => {
    if (deps.caller(e)) deps.openFolder(deps.cache.root);
  });

  // ---- Whisper ----
  handle(TOOLS_IPC.whisperStatus, async (): Promise<WhisperStatus> => {
    const prefs = deps.prefs.get();
    const models = await deps.whisper.models();
    const usage = await deps.cache.usage();
    return {
      available: deps.whisper.accelerations().length > 0,
      version: deps.whisperVersion(),
      models: models.map((m) => ({
        ...m,
        memory: MODELS.find((x) => x.id === m.id && !m.custom)?.memory,
      })),
      accelerations: deps.whisper.accelerations(),
      acceleration: prefs.whisperAcceleration,
      auto: await deps.whisper.resolveAcceleration('auto'),
      gpuName: await deps.gpuName(),
      cores: cpus().length,
      modelsSize: usage.models,
    };
  });
  handle(TOOLS_IPC.whisperTranscribe, (caller, e, id, input) =>
    job(e, id, async (progress, signal) => {
      const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
      const src = (o.source && typeof o.source === 'object' ? o.source : {}) as Record<
        string,
        unknown
      >;
      if (typeof o.model !== 'string' || o.model.length > 100) throw new Error('Modèle invalide.');
      const language =
        typeof o.language === 'string' && /^[a-z]{2,3}$/.test(o.language) ? o.language : null;
      const base = {
        range: cleanRange(o.range),
        model: o.model,
        language,
        translateToEnglish: o.translateToEnglish === true,
        acceleration: typeof o.acceleration === 'string' ? o.acceleration : 'auto',
      };
      if (src.kind === 'file') {
        const r = await deps.whisper.transcribe(
          { ...base, source: { kind: 'file', path: localPath(src.path) } },
          progress,
          signal,
        );
        return r.segments;
      }
      // Vidéo d'une instance : seulement depuis une fenêtre de cette instance.
      const fileId = Number(src.fileId);
      if (
        src.kind !== 'kumolys' ||
        !caller.instance ||
        !Number.isSafeInteger(fileId) ||
        fileId <= 0
      )
        throw new Error('Source invalide.');
      const relay = await startRelay(
        `${caller.instance.origin}/api/v1/files/${fileId}/content`,
        caller.instance.token,
        deps.fetch,
      );
      try {
        const r = await deps.whisper.transcribe(
          { ...base, source: { kind: 'url', url: relay.url } },
          progress,
          signal,
        );
        return r.segments;
      } finally {
        await relay.close();
      }
    }),
  );
  handle(TOOLS_IPC.whisperDownload, (_c, e, id, model) =>
    job(e, id, async (progress, signal) => {
      if (typeof model !== 'string') throw new Error('Modèle invalide.');
      await deps.whisper.download(model, progress, signal);
      deps.broadcast();
    }),
  );
  handle(TOOLS_IPC.whisperRemove, async (_c, _e, model) => {
    if (typeof model !== 'string') throw new Error('Modèle invalide.');
    const prefs = deps.prefs.get();
    if (prefs.customModels.some((m) => m.id === model))
      await deps.prefs.update({ customModels: prefs.customModels.filter((m) => m.id !== model) });
    else await deps.whisper.remove(model);
    deps.broadcast();
  });
  handle(TOOLS_IPC.whisperAdd, async (_c, e) => {
    const file = await deps.chooseModelFile(e);
    if (!file) return;
    const size = await WhisperEngine.checkModelFile(file);
    const prefs = deps.prefs.get();
    if (prefs.customModels.some((m) => m.path === file)) return;
    await deps.prefs.update({
      customModels: [
        ...prefs.customModels,
        { id: `file-${randomUUID().slice(0, 8)}`, path: file, name: path.basename(file), size },
      ],
    });
    deps.broadcast();
  });
  handle(TOOLS_IPC.whisperAccel, async (_c, _e, accel) => {
    if (typeof accel !== 'string') throw new Error('Paramètres invalides.');
    await deps.prefs.update({ whisperAcceleration: accel });
    deps.broadcast();
  });

  // ---- Traduction IA ----
  handle(TOOLS_IPC.aiStatus, async (): Promise<AiStatus> => {
    const prefs = deps.prefs.get();
    const key = await deps.keys.read();
    return {
      provider: prefs.aiProvider,
      model: prefs.aiModel,
      keySet: key !== null,
      keyEnd: key ? key.slice(-4) : null,
      keychain: deps.keys.available(),
      keychainName: deps.keychain(),
      keySource: prefs.aiKeySource,
    };
  });
  handle(TOOLS_IPC.aiPrefs, async (_c, _e, v) => {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    await deps.prefs.update({
      ...('provider' in o ? { aiProvider: o.provider as never } : {}),
      ...('model' in o ? { aiModel: typeof o.model === 'string' ? o.model : null } : {}),
      ...(o.keySource === 'local' || o.keySource === 'instance'
        ? { aiKeySource: o.keySource }
        : {}),
    });
    deps.broadcast();
  });
  handle(TOOLS_IPC.aiKey, async (_c, _e, key) => {
    if (typeof key !== 'string') throw new Error('Clé d’API invalide.');
    await deps.keys.set(key);
    deps.broadcast();
  });
  handle(TOOLS_IPC.aiClear, async () => {
    await deps.keys.clear();
    deps.broadcast();
  });
  handle(TOOLS_IPC.aiTest, async () => {
    const prefs = deps.prefs.get();
    return testKey(deps.keys, prefs.aiProvider, prefs.aiModel, deps.fetch);
  });
  handle(TOOLS_IPC.aiTranslate, (_c, e, id, input) =>
    job(e, id, async (_progress, signal) => {
      const prefs = deps.prefs.get();
      const clean = cleanTranslateInput(input);
      const out = await Promise.race([
        translateWith(deps.keys, prefs.aiProvider, prefs.aiModel, clean, deps.fetch),
        new Promise<never>((_r, reject) =>
          signal.addEventListener('abort', () => reject(new Error('Traduction arrêtée.')), {
            once: true,
          }),
        ),
      ]).catch((err: unknown) => {
        // Le code d'erreur ne passe pas par IPC : on le renvoie dans la réponse.
        if (err instanceof NotConfiguredError) return { code: err.code, message: err.message };
        throw err;
      });
      return typeof out === 'string' ? { text: out } : out;
    }),
  );

  ipcMain.on(TOOLS_IPC.preferences, (e, section: unknown) => {
    if (!deps.caller(e)) return;
    const ok = [
      'general',
      'instances',
      'fonts',
      'project',
      'lines',
      'video',
      'whisper',
      'ocr',
      'ai',
      'grammar',
      'scripts',
      'updates',
    ] as const;
    deps.openPreferences(
      ok.includes(section as (typeof ok)[number]) ? (section as PreferencesSection) : undefined,
    );
  });
  return { handle, job };
}
