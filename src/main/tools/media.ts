import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { rename, rm, stat } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import {
  codecLabel,
  defaultTrack,
  isHighBitDepth,
  readableCopyPlan,
  type MediaCapabilities,
  type MediaInfo,
} from '@kumolys/shared';
import { parseProbe } from '../../../kumolys/apps/server/src/media/probe';
import {
  encodePeaks,
  PEAKS_BUCKET_MS,
  PEAKS_SAMPLE_RATE,
  ServerPeakBuilder,
} from '../../../kumolys/apps/server/src/media/peaks';
import type { AppCache } from './cache';
import {
  copyArgs,
  copyContainer,
  encoderCandidates,
  encoderKind,
  encoderTestArgs,
  parseEncoders,
  peaksArgs,
  probeArgs,
  progressSeconds,
} from './ffmpegArgs';

export interface FfmpegTools {
  ffmpeg: string;
  ffprobe: string;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Lance un programme sans shell, arguments en liste (cahier des charges, « Sécurité »). */
export function run(
  bin: string,
  args: string[],
  opts: {
    signal?: AbortSignal;
    timeoutMs?: number;
    onStdout?: (chunk: Buffer) => void;
    onStderr?: (chunk: Buffer) => void;
    keepStdout?: boolean;
  } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err) });
      return;
    }
    let stdout = '';
    let stderr = '';
    const stop = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', stop);
    const timer = opts.timeoutMs ? setTimeout(stop, opts.timeoutMs) : null;
    child.stdout?.on('data', (c: Buffer) => {
      opts.onStdout?.(c);
      if (opts.keepStdout !== false && stdout.length < 16 * 2 ** 20) stdout += c.toString('utf8');
    });
    child.stderr?.on('data', (c: Buffer) => {
      opts.onStderr?.(c);
      if (stderr.length < 64 * 1024) stderr += c.toString('utf8');
    });
    const done = (code: number | null) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', stop);
      resolve({ code, stdout, stderr });
    };
    child.on('error', (err) => {
      stderr += String(err);
      done(-1);
    });
    child.on('close', done);
  });
}

/** Lignes d'un flux de texte, au fil de l'eau. */
export function lines(onLine: (line: string) => void): (chunk: Buffer) => void {
  let pending = '';
  return (chunk) => {
    pending += chunk.toString('utf8');
    let nl: number;
    while ((nl = pending.search(/\r?\n|\r/)) >= 0) {
      const line = pending.slice(0, nl);
      pending = pending.slice(nl + (pending[nl] === '\r' && pending[nl + 1] === '\n' ? 2 : 1));
      onLine(line);
    }
  };
}

/** Dernière ligne utile des erreurs de FFmpeg (message lisible, sans chemin complet). */
export function ffmpegError(stderr: string, file?: string): string {
  const last =
    stderr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .pop() ?? 'erreur inconnue';
  return (file ? last.split(file).join(path.basename(file)) : last).slice(0, 300);
}

export interface EncoderChoice {
  name: string;
  kind: 'gpu' | 'cpu';
}

export interface CopyProgress {
  progress: number;
  remaining: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  encoder: EncoderChoice | null;
}

interface CopyJob {
  listeners: Set<(p: CopyProgress) => void>;
  promise: Promise<string>;
  abort: AbortController;
  waiting: number;
}

const PROBE_TIMEOUT_MS = 30_000;
const PEAKS_TIMEOUT_MS = 20 * 60_000;
const MIN_SPLIT_SECONDS = 60;

/**
 * Moteur média de l'app (cahier des charges, « Moteur média ») : FFmpeg livré avec l'app
 * décrit les fichiers de l'ordinateur, en prépare des copies lisibles quand le lecteur ne sait
 * pas les lire, et calcule leurs formes d'onde sur plusieurs cœurs.
 */
export class MediaEngine {
  private readonly probes = new Map<string, MediaInfo>();
  private readonly jobs = new Map<string, CopyJob>();
  private encodersPromise: Promise<Set<string>> | null = null;
  private readonly tested = new Map<string, Promise<boolean>>();
  private versionPromise: Promise<{ version: string | null; gpl: boolean }> | null = null;
  /** Fichiers en cours d'écriture (jamais retirés par le nettoyage du cache). */
  readonly writing = new Set<string>();

  constructor(
    private readonly tools: () => FfmpegTools | null,
    private readonly cache: AppCache,
    private readonly encoderPref: () => string,
    private readonly platform: string = process.platform,
  ) {}

  available(): boolean {
    return this.tools() !== null;
  }

  private need(): FfmpegTools {
    const t = this.tools();
    if (!t) throw new Error('FFmpeg est introuvable dans l’app.');
    return t;
  }

  private versionInfo(): Promise<{ version: string | null; gpl: boolean }> {
    this.versionPromise ??= (async () => {
      const t = this.tools();
      if (!t) return { version: null, gpl: false };
      const out = await run(t.ffmpeg, ['-hide_banner', '-version'], { timeoutMs: 10_000 });
      return {
        version: /ffmpeg version (\S+)/.exec(out.stdout)?.[1] ?? null,
        // FFmpeg du système (développement) : souvent compilé avec --enable-gpl.
        gpl: /--enable-gpl/.test(out.stdout),
      };
    })();
    return this.versionPromise;
  }

  async version(): Promise<string | null> {
    return (await this.versionInfo()).version;
  }

  async gpl(): Promise<boolean> {
    return (await this.versionInfo()).gpl;
  }

  /** Clé d'un fichier : chemin, taille et date (une modification donne une nouvelle copie). */
  private async key(file: string): Promise<string> {
    const s = await stat(file);
    if (!s.isFile()) throw new Error('Ce n’est pas un fichier.');
    return createHash('sha256')
      .update(`${file}\0${s.size}\0${s.mtimeMs}`)
      .digest('hex')
      .slice(0, 24);
  }

  async probe(file: string): Promise<MediaInfo> {
    const key = await this.key(file);
    const cached = this.probes.get(key);
    if (cached) return cached;
    const s = await stat(file);
    const base: MediaInfo = {
      fileId: 0,
      name: path.basename(file),
      etag: key,
      size: s.size,
      mime: '',
      container: '',
      duration: 0,
      bitRate: 0,
      tags: {},
      video: [],
      audio: [],
      subtitles: [],
      fonts: [],
      chapters: [],
      cover: false,
      sidecars: [],
      ffmpeg: true,
    };
    const out = await run(this.need().ffprobe, probeArgs(file), { timeoutMs: PROBE_TIMEOUT_MS });
    let info: MediaInfo;
    if (out.code !== 0) info = { ...base, probeError: ffmpegError(out.stderr, file) };
    else {
      try {
        const { coverIndex, ...parsed } = parseProbe(out.stdout);
        info = { ...base, ...parsed, cover: coverIndex !== null };
      } catch {
        info = { ...base, probeError: 'Format non reconnu ou fichier abîmé.' };
      }
    }
    this.probes.set(key, info);
    return info;
  }

  private encoders(): Promise<Set<string>> {
    this.encodersPromise ??= (async () => {
      const out = await run(this.need().ffmpeg, ['-hide_banner', '-encoders'], {
        timeoutMs: 15_000,
      });
      return parseEncoders(out.stdout);
    })();
    return this.encodersPromise;
  }

  /** Vrai si l'encodeur marche vraiment ici (pilote, carte graphique présents). */
  private works(encoder: string): Promise<boolean> {
    let p = this.tested.get(encoder);
    if (!p) {
      p = run(this.need().ffmpeg, encoderTestArgs(encoder), { timeoutMs: 20_000 }).then(
        (r) => r.code === 0,
      );
      this.tested.set(encoder, p);
    }
    return p;
  }

  /** Encodeurs utilisables ici, du préféré au dernier recours. */
  async usableEncoders(): Promise<EncoderChoice[]> {
    const out: EncoderChoice[] = [];
    for (const name of encoderCandidates(this.platform, await this.encoders()))
      if (await this.works(name)) out.push({ name, kind: encoderKind(name) });
    return out;
  }

  /** Encodeur des copies : celui des préférences s'il marche, sinon le premier qui marche. */
  async encoder(): Promise<EncoderChoice | null> {
    const usable = await this.usableEncoders();
    const pref = this.encoderPref();
    return usable.find((e) => e.name === pref) ?? usable[0] ?? null;
  }

  /**
   * Copie lisible d'un fichier de l'ordinateur pour ce lecteur, ou null s'il lit l'original.
   * `caps` : codecs que le lecteur de l'interface décode.
   */
  async prepare(
    file: string,
    caps: MediaCapabilities & { video10?: string[] },
    onProgress: (p: CopyProgress) => void,
    signal: AbortSignal,
  ): Promise<{ file: string; container: 'mp4' | 'webm' } | null> {
    const info = await this.probe(file);
    if (info.probeError) throw new Error(info.probeError);
    const plan = readableCopyPlan(info, caps);
    if (!plan) return null;
    const video = defaultTrack(info.video)!;
    const encoders = await this.encoders();
    const chosen = plan.video === 'h264' ? await this.encoder() : null;
    if (plan.video === 'h264' && !chosen)
      throw new Error('Aucun encodeur vidéo utilisable dans FFmpeg.');
    const params = {
      plan,
      videoIndex: video.index,
      interlaced: video.interlaced,
      videoCodec: video.codec,
      encoder: chosen?.name ?? '',
      opus: encoders.has('libopus'),
    };
    const container = copyContainer(params);
    const name = `${await this.key(file)}-${plan.video}-${chosen?.name ?? 'copy'}-${plan.audio}-${plan.audioIndex ?? 'x'}.${container}`;
    const dir = await this.cache.dir('copies');
    const target = path.join(dir, name);
    if (await stat(target).catch(() => null)) {
      await this.cache.touch(target);
      return { file: target, container };
    }
    const deep = isHighBitDepth(video);
    const progressBase = {
      videoCodec: plan.videoCodec ?? (plan.video === 'h264' ? codecLabel(video.codec, deep) : null),
      audioCodec: plan.audioCodec,
      encoder: chosen,
    };
    let job = this.jobs.get(name);
    if (!job) {
      const listeners = new Set<(p: CopyProgress) => void>();
      const abort = new AbortController();
      const started = Date.now();
      const part = `${target}.${randomUUID().slice(0, 8)}.part`;
      this.writing.add(part);
      const promise = (async () => {
        const out = await run(this.need().ffmpeg, copyArgs(file, part, params), {
          signal: abort.signal,
          onStdout: lines((line) => {
            const s = progressSeconds(line);
            if (s === null || info.duration <= 0) return;
            const progress = Math.min(1, s / info.duration);
            const elapsed = (Date.now() - started) / 1000;
            const remaining =
              progress > 0.02 && elapsed > 2 ? (elapsed / progress) * (1 - progress) : null;
            for (const l of listeners) l({ ...progressBase, progress, remaining });
          }),
          keepStdout: false,
        });
        this.writing.delete(part);
        if (abort.signal.aborted) {
          await rm(part, { force: true });
          throw new Error('Préparation arrêtée.');
        }
        if (out.code !== 0) {
          await rm(part, { force: true });
          throw new Error(ffmpegError(out.stderr, file));
        }
        await rename(part, target);
        await this.cache.prune([target], this.writing).catch(() => undefined);
        return target;
      })().finally(() => this.jobs.delete(name));
      job = { listeners, promise, abort, waiting: 0 };
      this.jobs.set(name, job);
    }
    const current = job;
    current.listeners.add(onProgress);
    current.waiting++;
    onProgress({ ...progressBase, progress: 0, remaining: null });
    // Plus personne n'attend la copie : on l'arrête.
    const leave = () => {
      current.listeners.delete(onProgress);
      if (--current.waiting === 0) current.abort.abort();
    };
    signal.addEventListener('abort', leave, { once: true });
    try {
      return { file: await current.promise, container };
    } finally {
      if (!signal.aborted) {
        signal.removeEventListener('abort', leave);
        current.listeners.delete(onProgress);
        current.waiting--;
      }
    }
  }

  /**
   * Forme d'onde (KWF1) : plusieurs FFmpeg en même temps, chacun sur une partie du film,
   * gardée en cache pour les ouvertures suivantes.
   */
  async peaks(
    file: string,
    onProgress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<Buffer> {
    const info = await this.probe(file);
    if (info.probeError) throw new Error(info.probeError);
    const audio = defaultTrack(info.audio);
    if (!audio) throw new Error('Ce fichier n’a pas de son.');
    const dir = await this.cache.dir('peaks');
    const target = path.join(dir, `${info.etag}-${audio.index}.kwf`);
    try {
      const { readFile } = await import('node:fs/promises');
      const data = await readFile(target);
      await this.cache.touch(target);
      return data;
    } catch {
      // Pas encore calculée.
    }
    const duration = info.duration;
    const count = duration >= MIN_SPLIT_SECONDS ? Math.min(4, Math.max(1, cpus().length)) : 1;
    const buckets = Math.ceil((duration * 1000) / PEAKS_BUCKET_MS);
    const firsts = Array.from({ length: count }, (_, i) => Math.floor((i * buckets) / count));
    const total = duration > 0 ? duration * PEAKS_SAMPLE_RATE : 0;
    const builders = firsts.map(() => new ServerPeakBuilder());
    let lastReport = 0;
    const report = () => {
      const now = Date.now();
      if (total <= 0 || now - lastReport < 200) return;
      lastReport = now;
      onProgress(Math.min(1, builders.reduce((s, b) => s + b.samples, 0) / total));
    };
    const ffmpeg = this.need().ffmpeg;
    const results = await Promise.all(
      firsts.map((first, i) => {
        const next = firsts[i + 1];
        const start = (first * PEAKS_BUCKET_MS) / 1000;
        const length =
          next === undefined ? undefined : ((next - first) * PEAKS_BUCKET_MS) / 1000 + 0.1;
        return run(ffmpeg, peaksArgs(file, audio.index, PEAKS_SAMPLE_RATE, { start, length }), {
          signal,
          timeoutMs: PEAKS_TIMEOUT_MS,
          keepStdout: false,
          onStdout: (chunk) => {
            builders[i]!.push(chunk);
            report();
          },
        });
      }),
    );
    if (signal.aborted) throw new Error('Calcul arrêté.');
    const failed = results.find((r) => r.code !== 0);
    if (failed || builders.every((b) => b.samples === 0))
      throw new Error(
        failed ? ffmpegError(failed.stderr, file) : 'Le son de ce fichier n’a pas pu être lu.',
      );
    const data = encodePeaks(
      builders.map((b, i) => ({ first: firsts[i]!, ...b.done() })),
      builders.reduce((s, b) => s + b.samples, 0),
    );
    const { writeFile } = await import('node:fs/promises');
    await writeFile(target, data).catch(() => undefined);
    await this.cache.prune([target], this.writing).catch(() => undefined);
    return data;
  }

  /** Arrête toutes les copies en cours (fermeture de l'app). */
  stopAll(): void {
    for (const job of this.jobs.values()) job.abort.abort();
  }
}
