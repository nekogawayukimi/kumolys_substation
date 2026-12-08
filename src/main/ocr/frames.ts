/**
 * Images de la vidéo pour l'OCR, décodées par FFmpeg (celui inclus dans l'app) : seules les
 * zones choisies sont découpées, réduites (largeur maximale de VideOCR) puis empilées dans
 * une seule image RVB par image de la vidéo. Les instants de toutes les images, y compris
 * celles sautées, viennent du filtre showinfo.
 */
import { spawn } from 'node:child_process';
import type { OcrZone } from '../../shared/ocr';
import type { Rgb } from './image';

export interface VideoInfo {
  width: number;
  height: number;
  /** Rapport d'aspect des pixels (1 : carrés). */
  sar: number;
  /** Début du conteneur, en ms (soustrait de tous les instants). */
  startMs: number;
  durationMs: number;
  fps: number;
}

export interface ZoneGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Taille envoyée à l'OCR. */
  outW: number;
  outH: number;
  midY: number;
}

/** Calcul des découpes et réductions (Video.run_ocr de VideOCR). */
export function zoneGeometry(
  zones: OcrZone[],
  info: VideoInfo,
  full: boolean,
  maxWidth: number,
): ZoneGeometry[] {
  const W = Math.round(info.width * info.sar);
  const H = info.height;
  let rects: { x: number; y: number; w: number; h: number }[];
  if (full) rects = [{ x: 0, y: 0, w: W, h: H }];
  else if (!zones.length)
    rects = [{ x: 0, y: Math.floor((2 * H) / 3), w: W, h: H - Math.floor((2 * H) / 3) }];
  else {
    rects = zones.map((z) => {
      if (z.x >= W || z.y >= H) throw new Error('La zone est en dehors de l’image.');
      return { x: z.x, y: z.y, w: z.width, h: z.height };
    });
  }
  return rects.map((r) => {
    const x = Math.max(0, r.x) & ~1;
    const y = Math.max(0, r.y) & ~1;
    const w = Math.max(2, (Math.min(W, r.x + r.w) - Math.max(0, r.x)) & ~1);
    const h = Math.max(2, (Math.min(H, r.y + r.h) - Math.max(0, r.y)) & ~1);
    let ratio = maxWidth && w > maxWidth ? maxWidth / w : 1;
    const minRatio = 64 / Math.min(w, h);
    if (ratio < minRatio) ratio = minRatio;
    return {
      x,
      y,
      w,
      h,
      outW: Math.max(2, Math.floor(w * ratio) & ~1),
      outH: Math.max(2, Math.floor(h * ratio) & ~1),
      midY: r.y + r.h / 2,
    };
  });
}

/** Graphe de filtres : sélection des images, découpe, réduction, empilement. */
export function filterGraph(
  geo: ZoneGeometry[],
  info: VideoInfo,
  skip: number,
): { graph: string; width: number; height: number } {
  const width = Math.max(...geo.map((g) => g.outW));
  const height = geo.reduce((s, g) => s + g.outH, 0);
  const pre = [
    'showinfo',
    ...(skip > 0 ? [`select='not(mod(n\\,${skip + 1}))'`] : []),
    ...(Math.abs(info.sar - 1) > 1e-3
      ? ['scale=trunc(iw*sar/2)*2:ih:flags=bicubic', 'setsar=1']
      : []),
  ].join(',');
  const parts: string[] = [];
  if (geo.length === 1) {
    const g = geo[0]!;
    parts.push(
      `[0:v]${pre},crop=${g.w}:${g.h}:${g.x}:${g.y},scale=${g.outW}:${g.outH}:flags=area,format=rgb24[out]`,
    );
  } else {
    parts.push(`[0:v]${pre},split=${geo.length}${geo.map((_, i) => `[s${i}]`).join('')}`);
    geo.forEach((g, i) => {
      parts.push(
        `[s${i}]crop=${g.w}:${g.h}:${g.x}:${g.y},scale=${g.outW}:${g.outH}:flags=area,pad=${width}:${g.outH}:0:0:black[z${i}]`,
      );
    });
    parts.push(
      `${geo.map((_, i) => `[z${i}]`).join('')}vstack=inputs=${geo.length},format=rgb24[out]`,
    );
  }
  return { graph: parts.join(';'), width, height };
}

export interface DecodedFrame {
  /** Indice de l'image depuis le début de la plage lue. */
  index: number;
  zones: Rgb[];
}

export interface FrameSource {
  frames(): AsyncIterable<DecodedFrame>;
  /** Instants (ms depuis le début de la vidéo) de toutes les images lues, sautées comprises. */
  readonly timestamps: Map<number, number>;
  /** Dernier instant atteint (progression). */
  readonly position: number;
  stop(): void;
}

const SHOWINFO = /\bn:\s*(\d+)\b.*?\bpts_time:\s*(-?[\d.]+)/;

/** Lit la vidéo avec FFmpeg. `input` : chemin de fichier ou adresse http(s). */
export function ffmpegFrames(
  ffmpeg: string,
  input: string,
  info: VideoInfo,
  geo: ZoneGeometry[],
  options: { skip: number; startMs: number; endMs?: number; headers?: string },
): FrameSource {
  const { graph, width, height } = filterGraph(geo, info, options.skip);
  const seek = (options.startMs + info.startMs) / 1000;
  const args = [
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'info',
    ...(options.headers ? ['-headers', options.headers] : []),
    ...(options.startMs > 0 ? ['-ss', seek.toFixed(3)] : []),
    ...(options.endMs !== undefined
      ? ['-t', ((options.endMs - options.startMs) / 1000).toFixed(3)]
      : []),
    '-copyts',
    '-i',
    input,
    '-filter_complex',
    graph,
    '-map',
    '[out]',
    '-an',
    '-sn',
    '-dn',
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    'pipe:1',
  ];
  const timestamps = new Map<number, number>();
  let position = options.startMs;
  let stopped = false;
  const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let errTail = '';
  let pending = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? '';
    for (const line of lines) {
      const m = SHOWINFO.exec(line);
      if (m && line.includes('showinfo')) {
        const ms = Number(m[2]) * 1000 - info.startMs;
        timestamps.set(Number(m[1]), ms);
        position = ms;
      } else if (line.trim()) {
        errTail = (errTail + '\n' + line).slice(-2000);
      }
    }
  });
  const exited = new Promise<number | null>((resolve) =>
    child.on('close', (code) => resolve(code)),
  );
  const frameBytes = width * height * 3;

  async function* frames(): AsyncIterable<DecodedFrame> {
    let buffer: Buffer = Buffer.alloc(0);
    let k = 0;
    try {
      for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
        buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
        while (buffer.length >= frameBytes) {
          const frame = new Uint8Array(buffer.subarray(0, frameBytes));
          buffer = buffer.subarray(frameBytes);
          yield { index: k * (options.skip + 1), zones: unstack(frame, width, geo) };
          k++;
        }
      }
      const code = await exited;
      if (code !== 0 && !stopped) {
        throw new Error(`FFmpeg n'a pas pu lire la vidéo.${errTail ? `\n${errTail.trim()}` : ''}`);
      }
    } finally {
      if (child.exitCode === null) child.kill();
    }
  }

  return {
    frames,
    timestamps,
    get position() {
      return position;
    },
    stop() {
      stopped = true;
      child.kill();
    },
  };
}

function unstack(frame: Uint8Array, width: number, geo: ZoneGeometry[]): Rgb[] {
  const out: Rgb[] = [];
  let row = 0;
  for (const g of geo) {
    const data = new Uint8Array(g.outW * g.outH * 3);
    for (let y = 0; y < g.outH; y++) {
      const from = (row + y) * width * 3;
      data.set(frame.subarray(from, from + g.outW * 3), y * g.outW * 3);
    }
    out.push({ width: g.outW, height: g.outH, data });
    row += g.outH;
  }
  return out;
}

/** Infos de la vidéo par ffprobe. */
export async function probeVideo(
  ffprobe: string,
  input: string,
  headers?: string,
): Promise<VideoInfo> {
  const args = [
    '-v',
    'error',
    ...(headers ? ['-headers', headers] : []),
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height,sample_aspect_ratio,avg_frame_rate,r_frame_rate,start_time,duration:format=start_time,duration',
    '-of',
    'json',
    input,
  ];
  const text = await new Promise<string>((resolve, reject) => {
    const child = spawn(ffprobe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => (out += c));
    child.stderr.setEncoding('utf8').on('data', (c: string) => (err += c));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve(out) : reject(new Error(err.trim() || 'ffprobe a échoué.')),
    );
  });
  const j = JSON.parse(text) as {
    streams?: Record<string, string | number>[];
    format?: Record<string, string>;
  };
  const s = j.streams?.[0];
  if (!s) throw new Error('Aucune image dans ce fichier.');
  const rate = (v: unknown) => {
    const [a, b] = String(v ?? '0/1')
      .split('/')
      .map(Number);
    return b ? a! / b : 0;
  };
  const sarText = String(s.sample_aspect_ratio ?? '1:1');
  const [sn, sd] = sarText.split(':').map(Number);
  const sar = sn && sd ? sn / sd : 1;
  const start = Number(j.format?.start_time ?? s.start_time ?? 0) || 0;
  const duration = Number(j.format?.duration ?? s.duration ?? 0) || 0;
  return {
    width: Number(s.width),
    height: Number(s.height),
    sar,
    startMs: start * 1000,
    durationMs: duration * 1000,
    fps: rate(s.avg_frame_rate) || rate(s.r_frame_rate) || 25,
  };
}

/**
 * Une image de la vidéo à un instant (aperçu de la fenêtre OCR, pour dessiner la zone) : JPEG
 * en pixels carrés, au plus 1280 px de large. `timeMs` compte depuis le début de la vidéo.
 */
export async function grabFrame(
  ffmpeg: string,
  input: string,
  info: VideoInfo,
  timeMs: number,
  headers?: string,
): Promise<Buffer> {
  const w = Math.round(info.width * info.sar);
  const outW = Math.min(1280, w - (w % 2));
  const outH = Math.max(2, Math.round((outW * info.height) / w / 2) * 2);
  const t = Math.max(0, Math.min(timeMs, Math.max(0, info.durationMs - 1)) + info.startMs) / 1000;
  const args = [
    '-v',
    'error',
    ...(headers ? ['-headers', headers] : []),
    '-ss',
    t.toFixed(3),
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    `scale=${outW}:${outH},setsar=1`,
    '-q:v',
    '3',
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    'pipe:1',
  ];
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const chunks: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.stderr.setEncoding('utf8').on('data', (c: string) => (err += c));
    child.on('error', reject);
    child.on('close', (code) => {
      const out = Buffer.concat(chunks);
      if (code === 0 && out.length > 0) resolve(out);
      else reject(new Error(err.trim() || 'FFmpeg n’a pas pu lire cette image.'));
    });
  });
}
