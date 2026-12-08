import { readFileSync } from 'node:fs';
import path from 'node:path';
import { app, dialog, shell, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { PreferencesSection } from '../../shared/tools';
import { tr } from '../texts';
import { AiKeyStore, type Crypt } from './ai';
import { binDirs, findBinary, type BinaryDirs } from './binaries';
import { AppCache } from './cache';
import { MediaEngine, type FfmpegTools } from './media';
import { PrefsStore } from './prefs';
import { MediaTokens, registerToolsIpc, type Caller } from './ipc';
import { WhisperEngine, type Acceleration, type GpuHint } from './whisper';

/**
 * Mise en place des outils (FFmpeg, Whisper, traduction IA) dans le processus principal.
 * Appelé une fois l'app prête ; rend ce dont le reste de l'app a besoin.
 */
export async function setupTools(opts: {
  caller: (e: IpcMainInvokeEvent | Electron.IpcMainEvent) => Caller | undefined;
  fetch: typeof fetch;
  crypt: Crypt;
  /** Identifiant du trousseau : macos, windows, gnome, kwallet, none, other. */
  keychain: () => string;
  openPreferences: (section?: PreferencesSection) => void;
}): Promise<{ tokens: MediaTokens; stop: () => void }> {
  const data = app.getPath('userData');
  const bins: BinaryDirs = app.isPackaged
    ? { packaged: path.join(process.resourcesPath, 'bin') }
    : { repo: app.getAppPath() };
  const prefs = new PrefsStore(path.join(data, 'tools.json'));
  await prefs.load();
  const cache = new AppCache(
    path.join(app.getPath('userData'), 'cache'),
    () => prefs.get().cacheLimit,
  );

  let tools: FfmpegTools | null | undefined;
  const ffmpeg = () => {
    if (tools === undefined) {
      const f = findBinary('ffmpeg', bins);
      const p = findBinary('ffprobe', bins);
      tools = f && p ? { ffmpeg: f, ffprobe: p } : null;
    }
    return tools;
  };
  const media = new MediaEngine(ffmpeg, cache, () => prefs.get().copyEncoder);

  let gpu: Promise<{ hint: GpuHint; name: string | null }> | null = null;
  const gpuInfo = () =>
    (gpu ??= (async () => {
      try {
        const info = (await app.getGPUInfo('complete')) as {
          gpuDevice?: { vendorId?: number; active?: boolean }[];
          auxAttributes?: { glRenderer?: string };
        };
        const devices = info.gpuDevice ?? [];
        const renderer = info.auxAttributes?.glRenderer ?? null;
        const software = !renderer || /swiftshader|llvmpipe|software/i.test(renderer);
        return {
          hint: { nvidia: devices.some((d) => d.vendorId === 0x10de), any: !software },
          name: software ? null : renderer.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 120),
        };
      } catch {
        return { hint: { nvidia: false, any: false }, name: null };
      }
    })());
  const whisperBinary = (accel: Acceleration) =>
    findBinary('whisper-cli', bins, path.join('whisper', accel));
  const whisper = new WhisperEngine({
    binary: whisperBinary,
    ffmpeg,
    media,
    cache,
    fetch: opts.fetch,
    gpu: async () => (await gpuInfo()).hint,
    customModels: () => prefs.get().customModels,
  });
  const whisperVersion = () => {
    for (const dir of binDirs(bins))
      try {
        return readFileSync(path.join(dir, 'whisper', 'VERSION'), 'utf8')
          .trim()
          .slice(0, 40);
      } catch {
        // Pas dans ce dossier.
      }
    return null;
  };

  const keys = new AiKeyStore(path.join(data, 'ai-key.bin'), opts.crypt);
  const tokens = new MediaTokens();
  const broadcast = () => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('tools:changed');
  };
  registerToolsIpc(
    {
      caller: opts.caller,
      media,
      whisper,
      whisperVersion,
      gpuName: async () => (await gpuInfo()).name,
      prefs,
      cache,
      keys,
      keychain: opts.keychain,
      fetch: opts.fetch,
      openPreferences: opts.openPreferences,
      openFolder: (dir) => void cache.dir('copies').then(() => shell.openPath(dir)),
      chooseModelFile: async (e) => {
        const win = BrowserWindow.fromWebContents(e.sender);
        const options: Electron.OpenDialogOptions = {
          title: tr('Ajouter un modèle GGML'),
          properties: ['openFile'],
          filters: [{ name: tr('Modèle Whisper (GGML)'), extensions: ['bin', 'gguf'] }],
        };
        const res = win
          ? await dialog.showOpenDialog(win, options)
          : await dialog.showOpenDialog(options);
        return res.canceled ? null : (res.filePaths[0] ?? null);
      },
      broadcast,
    },
    tokens,
  );
  // Restes d'une préparation interrompue, limite du cache.
  void cache.prune([], media.writing).catch(() => undefined);
  return { tokens, stop: () => media.stopAll() };
}
