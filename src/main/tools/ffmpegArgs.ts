import type { ReadableCopyPlan } from '@kumolys/shared';

/**
 * Arguments de FFmpeg (fonctions pures, testées). Un fichier choisi par la personne reste une
 * entrée à traiter avec prudence : enveloppes connues seulement (pas de liste HLS ni de
 * « concat » cachée dans un .avi pour lire un autre fichier) et protocole `file` seul, comme
 * sur le serveur Kumolys (apps/server/src/media/ffmpeg.ts).
 */
export const DEMUXERS = [
  'mov',
  'matroska',
  'webm',
  'avi',
  'asf',
  'flv',
  'live_flv',
  'mpeg',
  'mpegts',
  'mpegvideo',
  'm4v',
  'h264',
  'hevc',
  'vc1',
  'ivf',
  'mxf',
  'ogg',
  'rm',
  'nut',
  'yuv4mpegpipe',
  'dv',
  'mjpeg',
  'mp3',
  'aac',
  'flac',
  'wav',
  'w64',
  'aiff',
  'ape',
  'ac3',
  'eac3',
  'dts',
  'truehd',
  'mlp',
  'wv',
  'tta',
  'tak',
  'mpc',
  'mpc8',
  'amr',
  'amrnb',
  'amrwb',
  'au',
  'caf',
  'dsf',
  'libopenmpt',
  'libmodplug',
  'xwma',
  'loas',
].join(',');

export const SAFE_INPUT = ['-format_whitelist', DEMUXERS, '-protocol_whitelist', 'file'];
/** Entrée lue par le relais local d'une instance (vidéo d'un fichier de Kumolys). */
export const SAFE_HTTP_INPUT = ['-format_whitelist', DEMUXERS, '-protocol_whitelist', 'http,tcp'];

export function probeArgs(input: string, safe = SAFE_INPUT): string[] {
  return [
    '-v',
    'error',
    ...safe,
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    '-show_chapters',
    input,
  ];
}

/** Encodeurs de l'image d'une copie, du préféré au dernier recours (aucun sous licence GPL). */
export const H264_ENCODERS: Record<string, string[]> = {
  darwin: ['h264_videotoolbox'],
  win32: ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf'],
  linux: ['h264_nvenc', 'h264_vaapi', 'h264_qsv'],
};
/** Encodeurs logiciels : OpenH264 (BSD), puis VP9 (libvpx, BSD) dans une enveloppe WebM. */
export const SOFTWARE_ENCODERS = ['libopenh264', 'libvpx-vp9'];

export function encoderCandidates(platform: string, available: Set<string>): string[] {
  return [...(H264_ENCODERS[platform] ?? []), ...SOFTWARE_ENCODERS].filter((e) => available.has(e));
}

/** Noms des encodeurs dans la sortie de `ffmpeg -encoders`. */
export function parseEncoders(text: string): Set<string> {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*[VAS][.A-Z]{5}\s+(\S+)/.exec(line);
    if (m?.[1]) out.add(m[1]);
  }
  return out;
}

/** Le matériel passe par la carte graphique ; les autres par le processeur. */
export function encoderKind(name: string): 'gpu' | 'cpu' {
  return /^h264_(videotoolbox|nvenc|qsv|amf|mf|vaapi)$/.test(name) ? 'gpu' : 'cpu';
}

export const VAAPI_DEVICE = '/dev/dri/renderD128';

/** Essai d'un encodeur sur quelques images de synthèse (le matériel peut manquer). */
export function encoderTestArgs(encoder: string): string[] {
  const vaapi = encoder === 'h264_vaapi';
  return [
    '-v',
    'error',
    '-nostdin',
    ...(vaapi ? ['-vaapi_device', VAAPI_DEVICE] : []),
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x240:rate=25',
    '-frames:v',
    '5',
    ...(vaapi ? ['-vf', 'format=nv12,hwupload'] : ['-pix_fmt', 'yuv420p']),
    '-c:v',
    encoder,
    '-f',
    'null',
    '-',
  ];
}

/** Hauteur de l'image d'une copie réencodée (assez pour placer les sous-titres). */
export const COPY_HEIGHT = 720;

export interface CopyParams {
  plan: ReadableCopyPlan;
  videoIndex: number;
  interlaced: boolean;
  videoCodec: string;
  /** Encodeur de l'image quand `plan.video` vaut « h264 ». */
  encoder: string;
  /** Son converti en Opus (sinon AAC). */
  opus: boolean;
}

/** Enveloppe de la copie : WebM pour VP9, sinon MP4. */
export function copyContainer(p: Pick<CopyParams, 'plan' | 'encoder'>): 'mp4' | 'webm' {
  return p.plan.video === 'h264' && p.encoder === 'libvpx-vp9' ? 'webm' : 'mp4';
}

function encoderOptions(encoder: string): string[] {
  switch (encoder) {
    case 'h264_videotoolbox':
      return ['-b:v', '5M', '-profile:v', 'high'];
    case 'h264_nvenc':
      return ['-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0', '-profile:v', 'high'];
    case 'h264_qsv':
      return ['-global_quality', '23', '-profile:v', 'high'];
    case 'h264_amf':
      return ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '24'];
    case 'h264_mf':
      return ['-b:v', '5M', '-hw_encoding', '1'];
    case 'h264_vaapi':
      return ['-qp', '23', '-profile:v', 'high'];
    case 'libopenh264':
      return ['-b:v', '5M', '-profile:v', 'high'];
    case 'libvpx-vp9':
      return ['-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-b:v', '3M'];
    default:
      return [];
  }
}

/**
 * Copie lisible d'un fichier de l'ordinateur : seulement ce qui manque est refait (son AC-3 ou
 * DTS en Opus, image recopiée telle quelle si le lecteur la lit). Les temps de l'original sont
 * gardés. L'avancement part sur la sortie standard (`-progress`).
 */
export function copyArgs(input: string, output: string, p: CopyParams): string[] {
  const vaapi = p.plan.video === 'h264' && p.encoder === 'h264_vaapi';
  const container = copyContainer(p);
  const args = [
    '-v',
    'error',
    '-nostdin',
    ...(vaapi ? ['-vaapi_device', VAAPI_DEVICE] : []),
    ...SAFE_INPUT,
    '-i',
    input,
    '-map',
    `0:${p.videoIndex}`,
  ];
  if (p.plan.video === 'copy') {
    args.push('-c:v', 'copy');
    if (p.videoCodec === 'hevc' && container === 'mp4') args.push('-tag:v', 'hvc1');
  } else {
    const filters = [
      ...(p.interlaced ? ['yadif=deint=interlaced'] : []),
      `scale=-2:'min(ih,${COPY_HEIGHT})'`,
      vaapi ? 'format=nv12,hwupload' : 'format=yuv420p',
    ].join(',');
    args.push('-vf', filters, '-c:v', p.encoder, ...encoderOptions(p.encoder));
  }
  if (p.plan.audio !== 'none' && p.plan.audioIndex !== null) {
    args.push('-map', `0:${p.plan.audioIndex}`);
    if (p.plan.audio === 'copy' && container === 'mp4') args.push('-c:a', 'copy');
    else if (p.opus || container === 'webm')
      args.push('-c:a', 'libopus', '-b:a', '160k', '-ac', '2');
    else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  }
  args.push(
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-avoid_negative_ts',
    'make_zero',
    ...(container === 'mp4' ? ['-movflags', '+faststart'] : []),
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    container,
    '-y',
    output,
  );
  return args;
}

/** Son d'une piste décodé seul, en mono 16 bits, pour la forme d'onde (comme le serveur). */
export function peaksArgs(
  input: string,
  audioIndex: number,
  sampleRate: number,
  part: { start: number; length?: number } = { start: 0 },
): string[] {
  return [
    '-v',
    'error',
    '-nostdin',
    ...SAFE_INPUT,
    ...(part.start > 0 ? ['-ss', part.start.toFixed(3)] : []),
    ...(part.length !== undefined ? ['-t', part.length.toFixed(3)] : []),
    '-i',
    input,
    '-map',
    `0:${audioIndex}`,
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    '1',
    '-ar',
    String(sampleRate),
    '-f',
    's16le',
    'pipe:1',
  ];
}

/** Son pour Whisper : WAV mono 16 kHz, éventuellement une partie seulement. */
export function whisperAudioArgs(
  input: string,
  output: string,
  opts: { audioIndex: number | null; range?: { startMs: number; endMs: number }; http?: boolean },
): string[] {
  return [
    '-v',
    'error',
    '-nostdin',
    ...(opts.http ? SAFE_HTTP_INPUT : SAFE_INPUT),
    ...(opts.range ? ['-ss', (opts.range.startMs / 1000).toFixed(3)] : []),
    ...(opts.range ? ['-t', ((opts.range.endMs - opts.range.startMs) / 1000).toFixed(3)] : []),
    '-i',
    input,
    ...(opts.audioIndex !== null ? ['-map', `0:${opts.audioIndex}`] : ['-map', '0:a:0']),
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'pcm_s16le',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    'wav',
    '-y',
    output,
  ];
}

/** `out_time_us=…` de `-progress`, en secondes, ou null. */
export function progressSeconds(line: string): number | null {
  const m = /^out_time_(?:us|ms)=(\d+)$/.exec(line.trim());
  return m ? Number(m[1]) / 1e6 : null;
}

/**
 * Piste de sous-titres extraite telle quelle ou convertie (mêmes arguments que le serveur
 * Kumolys) : « copy » garde la piste d'origine (ASS, SRT, WebVTT, PGS en .sup), « ass » et
 * « srt » convertissent une piste texte.
 */
export function trackArgs(
  input: string,
  index: number,
  codec: 'copy' | 'ass' | 'srt',
  muxer: 'ass' | 'srt' | 'webvtt' | 'ttml' | 'sup',
): string[] {
  return [
    '-v',
    'error',
    '-nostdin',
    ...SAFE_INPUT,
    '-i',
    input,
    '-map',
    `0:${index}`,
    '-c:s',
    codec,
    '-f',
    muxer,
    'pipe:1',
  ];
}
