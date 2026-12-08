import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { cpus, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { defaultTrack } from '@kumolys/shared';
import type { AppCache } from './cache';
import { whisperAudioArgs, progressSeconds } from './ffmpegArgs';
import { ffmpegError, lines, run, type FfmpegTools, type MediaEngine } from './media';
import type { CustomModel } from './prefs';

/**
 * Transcription par whisper.cpp (MIT), en local avec la puissance de l'ordinateur : jamais
 * dans le cloud. Le programme tourne dans un processus à part ; les modèles sont téléchargés
 * à la demande et vérifiés.
 */

export interface ModelInfo {
  id: string;
  label: string;
  /** Taille du fichier, en octets. */
  size: number;
  /** Empreinte SHA-1 publiée par whisper.cpp (models/README.md). */
  sha1?: string;
  /** Mémoire conseillée, en octets. */
  memory: number;
  custom?: boolean;
}

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

/** Modèles officiels de whisper.cpp (ggml). */
export const MODELS: ModelInfo[] = [
  {
    id: 'tiny',
    label: 'tiny',
    size: 75 * MiB,
    sha1: 'bd577a113a864445d4c299885e0cb97d4ba92b5f',
    memory: 1 * GiB,
  },
  {
    id: 'base',
    label: 'base',
    size: 142 * MiB,
    sha1: '465707469ff3a37a2b9b8d8f89f2f99de7299dac',
    memory: 1 * GiB,
  },
  {
    id: 'small',
    label: 'small',
    size: 466 * MiB,
    sha1: '55356645c2b361a969dfd0ef2c5a50d530afd8d5',
    memory: 2 * GiB,
  },
  {
    id: 'medium',
    label: 'medium',
    size: 1.5 * GiB,
    sha1: 'fd9727b6e1217c2f614f9b698455c4ffd82463b4',
    memory: 5 * GiB,
  },
  {
    id: 'large-v3-turbo',
    label: 'large-v3-turbo',
    size: 1.5 * GiB,
    sha1: '4af2b29d7ec73d781377bfd1758ca957a807e941',
    memory: 6 * GiB,
  },
  {
    id: 'large-v3',
    label: 'large-v3',
    size: 2.9 * GiB,
    sha1: 'ad82bf6a9043ceed055076d0fd39f5f186ff8062',
    memory: 10 * GiB,
  },
];

export const MODEL_URL = (id: string) =>
  `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${id}.bin`;

/** Variantes de whisper.cpp livrées (un dossier par accélération). */
export const ACCELERATIONS = ['metal', 'cuda', 'vulkan', 'cpu'] as const;
export type Acceleration = (typeof ACCELERATIONS)[number];

export interface GpuHint {
  nvidia: boolean;
  /** Carte graphique utilisable (Vulkan, Metal). */
  any: boolean;
}

/** Accélération retenue pour « Automatique ». */
export function autoAcceleration(
  available: Acceleration[],
  platform: string,
  gpu: GpuHint,
): Acceleration | null {
  if (platform === 'darwin' && available.includes('metal')) return 'metal';
  if (gpu.nvidia && available.includes('cuda')) return 'cuda';
  if (gpu.any && available.includes('vulkan')) return 'vulkan';
  if (available.includes('cpu')) return 'cpu';
  return available[0] ?? null;
}

/**
 * Modèle conseillé : le plus précis qui tient dans la mémoire, en restant raisonnable sans
 * carte graphique (le processeur seul est lent avec les grands modèles).
 */
export function recommendedModel(memory: number, accelerated: boolean): string {
  if (!accelerated) return memory >= 8 * GiB ? 'small' : 'base';
  if (memory >= 16 * GiB) return 'large-v3-turbo';
  if (memory >= 8 * GiB) return 'medium';
  return 'small';
}

export interface Segment {
  startMs: number;
  endMs: number;
  text: string;
}

const TS = String.raw`(\d+):(\d{2}):(\d{2})[.,](\d{3})`;
const SEGMENT = new RegExp(String.raw`^\[${TS}\s*-->\s*${TS}\]\s?(.*)$`);

function ms(h: string, m: string, s: string, f: string): number {
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(f);
}

/** Ligne de sortie de whisper-cli : `[00:00:01.000 --> 00:00:03.500]  Bonjour.` */
export function parseSegmentLine(line: string): Segment | null {
  const r = SEGMENT.exec(line.trim());
  if (!r) return null;
  const text = r[9]!.trim();
  return {
    startMs: ms(r[1]!, r[2]!, r[3]!, r[4]!),
    endMs: ms(r[5]!, r[6]!, r[7]!, r[8]!),
    text,
  };
}

/** `whisper_print_progress_callback: progress =  42%` → 0,42. */
export function parseProgress(line: string): number | null {
  const r = /progress\s*=\s*(\d+)%/.exec(line);
  return r ? Math.min(1, Number(r[1]) / 100) : null;
}

/** `auto-detected language: ja (p = 0.98)` → « ja ». */
export function parseLanguage(line: string): string | null {
  return /auto-detected language:\s*([a-z]{2,3}(?:-[A-Za-z]+)?)/.exec(line)?.[1] ?? null;
}

/** Résultat JSON (`-oj`) de whisper-cli. */
export function parseJsonOutput(text: string): Segment[] {
  const data = JSON.parse(text) as {
    transcription?: { offsets?: { from?: number; to?: number }; text?: string }[];
  };
  return (data.transcription ?? [])
    .map((t) => ({
      startMs: Math.max(0, Math.round(t.offsets?.from ?? 0)),
      endMs: Math.max(0, Math.round(t.offsets?.to ?? 0)),
      text: (t.text ?? '').trim(),
    }))
    .filter((s) => s.text !== '' && s.endMs >= s.startMs);
}

export function whisperArgs(opts: {
  model: string;
  wav: string;
  outBase: string;
  language: string | null;
  translate: boolean;
  threads: number;
  gpu: boolean;
}): string[] {
  return [
    '-m',
    opts.model,
    '-f',
    opts.wav,
    '-l',
    opts.language ?? 'auto',
    ...(opts.translate ? ['-tr'] : []),
    '-t',
    String(opts.threads),
    '-pp',
    '-oj',
    '-of',
    opts.outBase,
    ...(opts.gpu ? [] : ['-ng']),
  ];
}

export type WhisperSource = { kind: 'file'; path: string } | { kind: 'url'; url: string };

export interface WhisperRequest {
  source: WhisperSource;
  range?: { startMs: number; endMs: number };
  model: string;
  language: string | null;
  translateToEnglish: boolean;
  acceleration: string;
}

export type WhisperEvent =
  | { stage: 'download'; progress: number }
  | { stage: 'extract'; progress: number; durationMs: number }
  | {
      stage: 'transcribe';
      progress: number;
      remaining: number | null;
      acceleration: string;
      language: string | null;
      count: number;
      last: Segment[];
    };

export interface WhisperModelState {
  id: string;
  label: string;
  size: number;
  downloaded: boolean;
  recommended: boolean;
  custom: boolean;
}

export class WhisperEngine {
  private downloads = new Map<string, Promise<string>>();

  constructor(
    private readonly opts: {
      /** whisper-cli de cette accélération, ou null s'il n'est pas livré. */
      binary: (acceleration: Acceleration) => string | null;
      ffmpeg: () => FfmpegTools | null;
      media: MediaEngine;
      cache: AppCache;
      fetch: typeof fetch;
      gpu: () => Promise<GpuHint>;
      customModels: () => CustomModel[];
      platform?: string;
    },
  ) {}

  accelerations(): Acceleration[] {
    return ACCELERATIONS.filter((a) => this.opts.binary(a) !== null);
  }

  async resolveAcceleration(pref: string): Promise<Acceleration | null> {
    const available = this.accelerations();
    if ((available as string[]).includes(pref)) return pref as Acceleration;
    return autoAcceleration(
      available,
      this.opts.platform ?? process.platform,
      await this.opts.gpu(),
    );
  }

  private async modelPath(id: string): Promise<string> {
    return path.join(await this.opts.cache.dir('models'), `ggml-${id}.bin`);
  }

  async models(): Promise<WhisperModelState[]> {
    const accel = await this.resolveAcceleration('auto');
    const recommended = recommendedModel(totalmem(), accel !== null && accel !== 'cpu');
    const out: WhisperModelState[] = [];
    for (const m of MODELS)
      out.push({
        id: m.id,
        label: m.label,
        size: m.size,
        downloaded: existsSync(await this.modelPath(m.id)),
        recommended: m.id === recommended,
        custom: false,
      });
    for (const c of this.opts.customModels())
      out.push({
        id: c.id,
        label: c.name,
        size: c.size,
        downloaded: existsSync(c.path),
        recommended: false,
        custom: true,
      });
    return out;
  }

  /** Télécharge un modèle officiel et vérifie son empreinte. */
  download(id: string, onProgress: (p: number) => void, signal: AbortSignal): Promise<string> {
    const model = MODELS.find((m) => m.id === id);
    if (!model) return Promise.reject(new Error('Modèle inconnu.'));
    const running = this.downloads.get(id);
    if (running) return running;
    const job = (async () => {
      const target = await this.modelPath(id);
      if (existsSync(target)) return target;
      const part = `${target}.${randomUUID().slice(0, 8)}.part`;
      try {
        const res = await this.opts.fetch(MODEL_URL(id), { signal, redirect: 'follow' });
        if (!res.ok || !res.body)
          throw new Error(`Téléchargement impossible (HTTP ${res.status}).`);
        const total = Number(res.headers.get('content-length')) || model.size;
        const hash = createHash('sha1');
        const out = createWriteStream(part, { mode: 0o600 });
        let received = 0;
        let last = 0;
        const reader = res.body.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            hash.update(value);
            received += value.byteLength;
            if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
            const now = Date.now();
            if (now - last > 200) {
              last = now;
              onProgress(Math.min(1, received / total));
            }
          }
        } finally {
          await new Promise<void>((resolve, reject) =>
            out.end((err?: Error | null) => (err ? reject(err) : resolve())),
          );
        }
        if (model.sha1 && hash.digest('hex') !== model.sha1)
          throw new Error('Le modèle téléchargé est abîmé (empreinte différente) : réessayez.');
        await rename(part, target);
        onProgress(1);
        return target;
      } finally {
        await rm(part, { force: true });
      }
    })().finally(() => this.downloads.delete(id));
    this.downloads.set(id, job);
    return job;
  }

  async remove(id: string): Promise<void> {
    if (!MODELS.some((m) => m.id === id)) throw new Error('Modèle inconnu.');
    await rm(await this.modelPath(id), { force: true });
  }

  /** Vérifie qu'un fichier choisi sur le disque est bien un modèle ggml. */
  static async checkModelFile(file: string): Promise<number> {
    const s = await stat(file);
    if (!s.isFile() || s.size < MiB) throw new Error('Ce fichier n’est pas un modèle Whisper.');
    const fh = await import('node:fs/promises').then((m) => m.open(file, 'r'));
    try {
      const buf = Buffer.alloc(4);
      await fh.read(buf, 0, 4, 0);
      // « lmgg » (ggml), « ggjt » ou GGUF.
      const magic = buf.toString('latin1');
      if (!['lmgg', 'ggjt', 'GGUF', 'ggml'].includes(magic))
        throw new Error('Ce fichier n’est pas un modèle Whisper (ggml).');
    } finally {
      await fh.close();
    }
    return s.size;
  }

  async transcribe(
    req: WhisperRequest,
    onEvent: (e: WhisperEvent) => void,
    signal: AbortSignal,
  ): Promise<{ segments: Segment[]; language: string | null }> {
    const tools = this.opts.ffmpeg();
    if (!tools) throw new Error('FFmpeg est introuvable dans l’app.');
    const acceleration = await this.resolveAcceleration(req.acceleration);
    if (!acceleration) throw new Error('Whisper n’est pas livré avec cette version de l’app.');

    // 1. Modèle.
    const custom = this.opts.customModels().find((c) => c.id === req.model);
    let model: string;
    if (custom) {
      if (!existsSync(custom.path)) throw new Error('Le fichier du modèle a été déplacé.');
      model = custom.path;
    } else {
      model = await this.modelPath(req.model);
      if (!existsSync(model))
        model = await this.download(
          req.model,
          (progress) => onEvent({ stage: 'download', progress }),
          signal,
        );
    }
    if (signal.aborted) throw new Error('Transcription arrêtée.');

    // 2. Son en WAV 16 kHz mono.
    const work = await mkdtemp(path.join(tmpdir(), 'kumolys-whisper-'));
    try {
      const wav = path.join(work, 'audio.wav');
      let audioIndex: number | null = null;
      let durationMs = 0;
      if (req.source.kind === 'file') {
        const info = await this.opts.media.probe(req.source.path);
        if (info.probeError) throw new Error(info.probeError);
        const audio = defaultTrack(info.audio);
        if (!audio) throw new Error('Ce fichier n’a pas de son.');
        audioIndex = audio.index;
        durationMs = info.duration * 1000;
      }
      if (req.range) durationMs = req.range.endMs - req.range.startMs;
      onEvent({ stage: 'extract', progress: 0, durationMs });
      const input = req.source.kind === 'file' ? req.source.path : req.source.url;
      const extract = await run(
        tools.ffmpeg,
        whisperAudioArgs(input, wav, {
          audioIndex,
          range: req.range,
          http: req.source.kind === 'url',
        }),
        {
          signal,
          keepStdout: false,
          onStdout: lines((line) => {
            const s = progressSeconds(line);
            if (s !== null && durationMs > 0)
              onEvent({
                stage: 'extract',
                progress: Math.min(1, (s * 1000) / durationMs),
                durationMs,
              });
          }),
        },
      );
      if (signal.aborted) throw new Error('Transcription arrêtée.');
      if (extract.code !== 0) throw new Error(ffmpegError(extract.stderr));
      if (!durationMs) durationMs = Math.max(0, ((await stat(wav)).size - 44) / 32);
      onEvent({ stage: 'extract', progress: 1, durationMs });

      // 3. Transcription (repli sur le processeur si l'accélération ne démarre pas).
      const tries: Acceleration[] =
        acceleration !== 'cpu' && this.opts.binary('cpu') ? [acceleration, 'cpu'] : [acceleration];
      let lastError = '';
      for (const accel of tries) {
        const result = await this.runWhisper(
          accel,
          model,
          wav,
          work,
          req,
          durationMs,
          onEvent,
          signal,
        );
        if (signal.aborted) throw new Error('Transcription arrêtée.');
        if ('segments' in result) {
          const offset = req.range?.startMs ?? 0;
          return {
            language: result.language,
            segments: result.segments.map((s) => ({
              ...s,
              startMs: s.startMs + offset,
              endMs: s.endMs + offset,
            })),
          };
        }
        lastError = result.error;
        if (result.started) break;
      }
      throw new Error(lastError || 'Whisper s’est arrêté sans résultat.');
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  private async runWhisper(
    accel: Acceleration,
    model: string,
    wav: string,
    work: string,
    req: WhisperRequest,
    durationMs: number,
    onEvent: (e: WhisperEvent) => void,
    signal: AbortSignal,
  ): Promise<
    { segments: Segment[]; language: string | null } | { error: string; started: boolean }
  > {
    const bin = this.opts.binary(accel)!;
    const outBase = path.join(work, 'result');
    const segments: Segment[] = [];
    let language: string | null = req.language;
    let progress = 0;
    const started = Date.now();
    const send = () => {
      const elapsed = (Date.now() - started) / 1000;
      onEvent({
        stage: 'transcribe',
        progress,
        remaining: progress > 0.03 && elapsed > 3 ? (elapsed / progress) * (1 - progress) : null,
        acceleration: accel,
        language,
        count: segments.length,
        last: segments.slice(-3),
      });
    };
    send();
    const threads = Math.max(1, Math.min(8, cpus().length));
    const out = await run(
      bin,
      whisperArgs({
        model,
        wav,
        outBase,
        language: req.language,
        translate: req.translateToEnglish,
        threads,
        gpu: accel !== 'cpu',
      }),
      {
        signal,
        keepStdout: false,
        onStdout: lines((line) => {
          const seg = parseSegmentLine(line);
          if (!seg || !seg.text) return;
          segments.push(seg);
          if (durationMs > 0) progress = Math.max(progress, Math.min(0.99, seg.endMs / durationMs));
          send();
        }),
        onStderr: lines((line) => {
          const p = parseProgress(line);
          const l = parseLanguage(line);
          if (l) language = l;
          if (p !== null) progress = Math.max(progress, Math.min(0.99, p));
          if (p !== null || l) send();
        }),
      },
    );
    if (signal.aborted) return { error: 'Transcription arrêtée.', started: true };
    if (out.code !== 0)
      return {
        error: out.stderr.trim().split('\n').slice(-3).join('\n') || 'Whisper a échoué.',
        started: segments.length > 0,
      };
    let final = segments;
    try {
      final = parseJsonOutput(await readFile(`${outBase}.json`, 'utf8'));
    } catch {
      // Pas de JSON : on garde les lignes lues au fil de l'eau.
    }
    progress = 1;
    send();
    return { segments: final, language };
  }
}

/**
 * Relais local pour lire la vidéo d'une instance avec FFmpeg : 127.0.0.1, port au hasard et
 * adresse secrète ; le jeton d'appareil est ajouté ici et n'apparaît jamais dans les
 * arguments d'un programme.
 */
export async function startRelay(
  target: string,
  token: string,
  fetcher: typeof fetch,
): Promise<{ url: string; close: () => Promise<void> }> {
  const secret = randomUUID();
  const server: Server = createServer((req, res) => {
    if (req.url !== `/${secret}` || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404).end();
      return;
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    void fetcher(target, { method: req.method, headers, signal: abort.signal })
      .then(async (up) => {
        const out: Record<string, string> = {};
        for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
          const v = up.headers.get(h);
          if (v) out[h] = v;
        }
        res.writeHead(up.status, out);
        if (!up.body || req.method === 'HEAD') return res.end();
        const reader = up.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!res.write(value)) await new Promise<void>((r) => res.once('drain', () => r()));
        }
        res.end();
      })
      .catch(() => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/${secret}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
