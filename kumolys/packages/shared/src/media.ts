/**
 * Kumolys Media Player : lecteur audio et vidéo (fonctions de référence : VLC).
 *
 * Le navigateur lit lui-même ce qu'il sait lire (lecture directe). Pour le reste, le serveur
 * passe le fichier dans FFmpeg : il change seulement l'enveloppe (MKV → MP4, sans réencoder)
 * quand le navigateur connaît les codecs, et ne réencode que ce qu'il faut (vidéo en H.264,
 * son en AAC). Ces décisions sont prises ici, sans DOM ni serveur, pour être testées.
 */

/** Vidéos ouvertes par le lecteur (`ts` et `mts` restent à Kumolys Code : TypeScript). */
export const MEDIA_VIDEO_EXTENSIONS: string[] = [
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'mov',
  'avi',
  'wmv',
  'asf',
  'flv',
  'f4v',
  'mpg',
  'mpeg',
  'm1v',
  'm2v',
  'vob',
  'm2ts',
  'mxf',
  'ogv',
  '3gp',
  '3g2',
  'divx',
  'xvid',
  'rm',
  'rmvb',
  'nut',
  'y4m',
  'dv',
  'mjpeg',
  'h264',
  'hevc',
];

/** Sons ouverts par le lecteur. */
export const MEDIA_AUDIO_EXTENSIONS: string[] = [
  'mp3',
  'm4a',
  'm4b',
  'aac',
  'flac',
  'wav',
  'ogg',
  'oga',
  'opus',
  'wma',
  'ape',
  'alac',
  'aif',
  'aiff',
  'aifc',
  'ac3',
  'eac3',
  'dts',
  'mka',
  'wv',
  'tta',
  'mpc',
  'amr',
  'au',
  'snd',
  'caf',
  'spx',
  'mp2',
  'mod',
  'xm',
  's3m',
  'it',
];

/** Listes de lecture. */
export const MEDIA_PLAYLIST_EXTENSIONS: string[] = ['m3u', 'm3u8', 'pls', 'xspf'];

export const MEDIA_EXTENSIONS: string[] = [
  ...MEDIA_VIDEO_EXTENSIONS,
  ...MEDIA_AUDIO_EXTENSIONS,
  ...MEDIA_PLAYLIST_EXTENSIONS,
];

/** Sous-titres cherchés à côté d'une vidéo (même nom, éventuellement suivi d'une langue). */
export const MEDIA_SUBTITLE_EXTENSIONS: string[] = ['srt', 'vtt', 'ass', 'ssa'];

function extensionOf(name: string): string {
  return /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
}

export function isPlaylistName(name: string): boolean {
  return MEDIA_PLAYLIST_EXTENSIONS.includes(extensionOf(name));
}

export function isMediaName(name: string): boolean {
  const ext = extensionOf(name);
  return MEDIA_VIDEO_EXTENSIONS.includes(ext) || MEDIA_AUDIO_EXTENSIONS.includes(ext);
}

// ---------------------------------------------------------------- description d'un fichier

export interface MediaVideoTrack {
  /** Index du flux dans le fichier (tous types confondus). */
  index: number;
  codec: string;
  profile?: string;
  /** Niveau du codec (H.264 : 31 pour 3.1), pour décrire le flux au navigateur. */
  level?: number;
  width: number;
  height: number;
  /** Images par seconde (0 si inconnu). */
  fps: number;
  pixFmt?: string;
  /** Entrelacée (tt, bb, tb, bt) : désentrelacée au réencodage. */
  interlaced: boolean;
  language?: string;
  title?: string;
  default: boolean;
}

export interface MediaAudioTrack {
  index: number;
  codec: string;
  profile?: string;
  channels: number;
  layout?: string;
  sampleRate: number;
  language?: string;
  title?: string;
  default: boolean;
}

export interface MediaSubtitleTrack {
  index: number;
  codec: string;
  /** Image (PGS, VobSub, DVB) : seulement incrusté dans l'image au réencodage. */
  bitmap: boolean;
  language?: string;
  title?: string;
  default: boolean;
  forced: boolean;
  /** Nombre de sous-titres (images pour un PGS) quand le conteneur l'indique (MKV). */
  count?: number;
}

/** Format de sortie d'une piste de sous-titres extraite. */
export type SubtitleTrackFormat = 'original' | 'ass' | 'srt' | 'sup';

export type SubtitleTrackExtension = 'ass' | 'srt' | 'vtt' | 'ttml' | 'sup';

/** Extension du fichier d'une piste extraite « au format d'origine ». */
export function subtitleTrackExtension(
  track: Pick<MediaSubtitleTrack, 'codec' | 'bitmap'>,
  format: SubtitleTrackFormat,
): SubtitleTrackExtension {
  if (format === 'ass' || format === 'srt' || format === 'sup') return format;
  if (track.codec === 'hdmv_pgs_subtitle') return 'sup';
  if (track.codec === 'ttml') return 'ttml';
  if (track.codec === 'ass' || track.codec === 'ssa') return 'ass';
  if (track.codec === 'webvtt') return 'vtt';
  return 'srt';
}

export interface MediaFontAttachment {
  index: number;
  name: string;
}

export interface MediaChapter {
  start: number;
  end: number;
  title: string;
}

/** Fichier de sous-titres trouvé à côté de la vidéo. */
export interface MediaSidecar {
  space: string;
  path: string;
  name: string;
  fileId: number;
  /** Langue devinée du nom (« film.fr.srt » → « fr »). */
  language?: string;
}

/** Réponse de `GET /media/probe`. */
export interface MediaInfo {
  fileId: number;
  name: string;
  etag: string;
  size: number;
  mime: string;
  /** Nom d'enveloppe donné par FFmpeg (« matroska,webm », « mov,mp4,m4a… »). */
  container: string;
  /** Secondes ; 0 si inconnue (flux). */
  duration: number;
  bitRate: number;
  tags: Partial<
    Record<
      'title' | 'artist' | 'album' | 'albumArtist' | 'date' | 'genre' | 'track' | 'comment',
      string
    >
  >;
  video: MediaVideoTrack[];
  audio: MediaAudioTrack[];
  subtitles: MediaSubtitleTrack[];
  fonts: MediaFontAttachment[];
  chapters: MediaChapter[];
  /** Pochette intégrée au fichier (`GET /media/cover`). */
  cover: boolean;
  /** Pochette à côté du fichier (« cover.jpg », « folder.jpg »…), lue dans Fichiers. */
  coverFileId?: number;
  sidecars: MediaSidecar[];
  /** FFmpeg est installé sur le serveur (sinon : lecture directe seulement). */
  ffmpeg: boolean;
  /** Le fichier n'a pas pu être analysé (abîmé, format inconnu, FFmpeg absent). */
  probeError?: string;
}

// ---------------------------------------------------------------- choix du mode de lecture

/** Codecs (noms FFmpeg) que ce navigateur sait décoder. */
export interface MediaCapabilities {
  video: string[];
  audio: string[];
}

/** Codecs qu'une enveloppe MP4 fragmentée peut transporter tels quels. */
const MP4_VIDEO = new Set(['h264', 'hevc', 'av1', 'vp9']);
const MP4_AUDIO = new Set(['aac', 'mp3', 'opus', 'flac', 'ac3', 'eac3', 'alac']);

/** Enveloppes que les navigateurs ouvrent eux-mêmes (selon l'extension du fichier). */
const NATIVE_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'm4a',
  'm4b',
  'mov',
  'webm',
  'ogg',
  'oga',
  'ogv',
  'opus',
  'mp3',
  'aac',
  'flac',
  'wav',
]);

export type MediaVideoMode = 'copy' | 'h264' | 'none';
export type MediaAudioMode = 'copy' | 'aac' | 'none';

/** Hauteur maximale de l'image réencodée ; `0` = celle de la source (1080 au plus). */
export const MEDIA_QUALITIES = [0, 1080, 720, 480, 360] as const;
export type MediaQuality = (typeof MEDIA_QUALITIES)[number];

export interface PlaybackPlan {
  /** `direct` : le navigateur lit le fichier ; `stream` : FFmpeg le prépare à la volée. */
  mode: 'direct' | 'stream';
  video: MediaVideoMode;
  audio: MediaAudioMode;
  /** Piste son choisie (index du flux), ou null. */
  audioIndex: number | null;
  /** Sous-titre image incrusté (index du flux), ou null. */
  burnIndex: number | null;
  /** Le flux préparé ne commence qu'à une image clé (vidéo copiée) : position à demander. */
  keyframeSeek: boolean;
  /** Pourquoi, en une phrase (fenêtre « Informations »). */
  reason: string;
}

export interface PlanOptions {
  /** Piste son voulue (index du flux) ; par défaut, celle marquée par défaut. */
  audioIndex?: number | null;
  /** Sous-titre image à incruster (index du flux). */
  burnIndex?: number | null;
  /** Forcer le réencodage de l'image (lecture saccadée, codec mal pris en charge). */
  forceTranscode?: boolean;
}

/** Piste par défaut d'une liste (marquée « défaut », sinon la première). */
export function defaultTrack<T extends { default: boolean }>(tracks: T[]): T | undefined {
  return tracks.find((t) => t.default) ?? tracks[0];
}

/**
 * Choisit comment lire un fichier dans ce navigateur : directement si possible, sinon en
 * changeant d'enveloppe, et en dernier recours en réencodant (image et/ou son).
 */
export function planPlayback(
  info: MediaInfo,
  caps: MediaCapabilities,
  options: PlanOptions = {},
): PlaybackPlan {
  const video = defaultTrack(info.video);
  const audioDefault = defaultTrack(info.audio);
  const audio =
    options.audioIndex !== undefined && options.audioIndex !== null
      ? (info.audio.find((a) => a.index === options.audioIndex) ?? audioDefault)
      : audioDefault;
  const burn =
    options.burnIndex !== undefined && options.burnIndex !== null
      ? info.subtitles.find((s) => s.index === options.burnIndex && s.bitmap)
      : undefined;
  const videoOk = !video || caps.video.includes(video.codec);
  const audioOk = !audio || caps.audio.includes(audio.codec);
  const otherAudio = audio !== undefined && audio !== audioDefault;
  const ext = extensionOf(info.name);

  if (
    !info.ffmpeg ||
    (info.probeError !== undefined && NATIVE_EXTENSIONS.has(ext)) ||
    (NATIVE_EXTENSIONS.has(ext) &&
      videoOk &&
      audioOk &&
      !otherAudio &&
      !burn &&
      !options.forceTranscode &&
      (info.video.length > 0 || info.audio.length > 0))
  ) {
    return {
      mode: 'direct',
      video: video ? 'copy' : 'none',
      audio: audio ? 'copy' : 'none',
      audioIndex: audio?.index ?? null,
      burnIndex: null,
      keyframeSeek: false,
      reason: info.ffmpeg
        ? 'Lu directement par le navigateur.'
        : 'Lu directement par le navigateur (FFmpeg absent du serveur).',
    };
  }

  const reencodeVideo =
    !!video && (!videoOk || !MP4_VIDEO.has(video.codec) || !!burn || !!options.forceTranscode);
  const videoMode: MediaVideoMode = !video ? 'none' : reencodeVideo ? 'h264' : 'copy';
  const audioMode: MediaAudioMode = !audio
    ? 'none'
    : audioOk && MP4_AUDIO.has(audio.codec)
      ? 'copy'
      : 'aac';
  const parts: string[] = [];
  if (videoMode === 'copy' && audioMode !== 'aac') parts.push('Enveloppe changée sans réencodage');
  else {
    if (videoMode === 'h264')
      parts.push(
        burn
          ? 'Image réencodée en H.264 pour incruster les sous-titres'
          : `Image réencodée en H.264 (${video!.codec} non lu par ce navigateur)`,
      );
    if (videoMode === 'copy') parts.push('Image copiée telle quelle');
    if (audioMode === 'aac') parts.push(`son converti en AAC (${audio!.codec})`);
  }
  return {
    mode: 'stream',
    video: videoMode,
    audio: audioMode,
    audioIndex: audio?.index ?? null,
    burnIndex: burn?.index ?? null,
    keyframeSeek: videoMode === 'copy',
    reason: `${parts.join(', ')}.`.replace(/^./, (c) => c.toUpperCase()),
  };
}

// ---------------------------------------------------------------- copie lisible (Substation)

/** Image en 10 ou 12 bits (HEVC Main 10, H.264 High 10…) : souvent illisible par le navigateur. */
export function isHighBitDepth(track: Pick<MediaVideoTrack, 'pixFmt' | 'profile'>): boolean {
  return /p1[02]/.test(track.pixFmt ?? '') || /\b1[02]\b/.test(track.profile ?? '');
}

/** Enveloppes que l'éditeur de Substation ouvre directement (Matroska compris). */
const SUBSTATION_DIRECT = new Set([...NATIVE_EXTENSIONS, 'mkv']);

export interface ReadableCopyPlan {
  video: Exclude<MediaVideoMode, 'none'>;
  audio: MediaAudioMode;
  /** Piste son gardée (index du flux), ou null. */
  audioIndex: number | null;
  /** Pourquoi le navigateur ne lit pas l'original (noms lisibles des codecs). */
  videoCodec: string | null;
  audioCodec: string | null;
}

/** Nom lisible d'un codec FFmpeg, pour les messages. */
export function codecLabel(codec: string, highBitDepth = false): string {
  const name =
    {
      hevc: 'HEVC',
      h264: 'H.264',
      av1: 'AV1',
      vp9: 'VP9',
      vp8: 'VP8',
      mpeg4: 'MPEG-4',
      mpeg2video: 'MPEG-2',
      ac3: 'AC-3',
      eac3: 'E-AC-3',
      dts: 'DTS',
      truehd: 'TrueHD',
      flac: 'FLAC',
      aac: 'AAC',
      opus: 'Opus',
      mp3: 'MP3',
    }[codec] ?? codec.toUpperCase();
  return highBitDepth ? `${name} 10 bits` : name;
}

/**
 * Vidéo de Kumolys ouverte dans Substation : null si le navigateur la lit telle quelle, sinon
 * ce que FFmpeg doit faire pour en préparer une copie lisible (MP4, image H.264 8 bits et son
 * AAC si besoin). `caps.video10` : codecs que le navigateur décode aussi en 10 bits.
 */
export function readableCopyPlan(
  info: MediaInfo,
  caps: MediaCapabilities & { video10?: string[] },
): ReadableCopyPlan | null {
  if (info.probeError !== undefined || !info.ffmpeg) return null;
  const video = defaultTrack(info.video);
  if (!video) return null;
  const audio = defaultTrack(info.audio);
  const deep = isHighBitDepth(video);
  const videoOk =
    caps.video.includes(video.codec) && (!deep || !!caps.video10?.includes(video.codec));
  const audioOk = !audio || caps.audio.includes(audio.codec);
  if (videoOk && audioOk && SUBSTATION_DIRECT.has(extensionOf(info.name))) return null;
  return {
    video: videoOk && MP4_VIDEO.has(video.codec) ? 'copy' : 'h264',
    audio: !audio ? 'none' : audioOk && MP4_AUDIO.has(audio.codec) ? 'copy' : 'aac',
    audioIndex: audio?.index ?? null,
    videoCodec: videoOk ? null : codecLabel(video.codec, deep),
    audioCodec: audioOk || !audio ? null : codecLabel(audio.codec),
  };
}

// ---------------------------------------------------------------- listes de lecture

export interface PlaylistEntry {
  /** Chemin dans l'espace de la liste (résolu depuis son dossier), ou adresse http(s). */
  path: string;
  title?: string;
  /** Durée annoncée en secondes. */
  duration?: number;
}

/** Résout un chemin relatif de liste de lecture depuis le dossier de la liste. */
export function resolvePlaylistPath(dir: string, ref: string): string | null {
  let p = ref.trim().replace(/\\/g, '/');
  if (!p) return null;
  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(p.replace(/^file:\/\/[^/]*/i, ''));
    } catch {
      return null;
    }
  }
  // Adresses web, chemins Windows (« C:/… ») : hors de Kumolys.
  if (/^[a-z][a-z0-9+.-]*:/i.test(p)) return null;
  const parts = (p.startsWith('/') ? [] : dir.split('/')).concat(p.split('/'));
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.length ? `/${out.join('/')}` : null;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

function encodeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Lit une liste M3U/M3U8, PLS ou XSPF. Les chemins sont résolus depuis `dir` (dossier de la
 * liste, dans son espace) ; les adresses web et les chemins qui sortent de l'espace sont
 * ignorés : le lecteur ne lit que des fichiers de Kumolys.
 */
export function parsePlaylist(name: string, text: string, dir: string): PlaylistEntry[] {
  const ext = extensionOf(name);
  const out: PlaylistEntry[] = [];
  const push = (ref: string, title?: string, duration?: number) => {
    const path = resolvePlaylistPath(dir, ref);
    if (!path || out.length >= 10_000) return;
    out.push({
      path,
      ...(title ? { title } : {}),
      ...(duration && duration > 0 ? { duration } : {}),
    });
  };
  if (ext === 'xspf') {
    for (const m of text.matchAll(/<track\b[^>]*>([\s\S]*?)<\/track>/gi)) {
      const body = m[1]!;
      const loc = /<location>([\s\S]*?)<\/location>/i.exec(body)?.[1];
      if (!loc) continue;
      const title = /<title>([\s\S]*?)<\/title>/i.exec(body)?.[1];
      const ms = Number(/<duration>(\d+)<\/duration>/i.exec(body)?.[1]);
      let ref = decodeXml(loc.trim());
      if (/^file:/i.test(ref)) ref = ref.replace(/^file:\/\/(localhost)?/i, '');
      try {
        ref = decodeURIComponent(ref);
      } catch {
        /* chemin laissé tel quel */
      }
      push(ref, title ? decodeXml(title.trim()) : undefined, ms ? ms / 1000 : undefined);
    }
    return out;
  }
  if (ext === 'pls') {
    const files = new Map<number, { file?: string; title?: string; length?: number }>();
    for (const line of text.split(/\r?\n/)) {
      const m = /^(File|Title|Length)(\d+)\s*=\s*(.*)$/i.exec(line.trim());
      if (!m) continue;
      const n = Number(m[2]);
      const entry = files.get(n) ?? {};
      const key = m[1]!.toLowerCase();
      if (key === 'file') entry.file = m[3];
      else if (key === 'title') entry.title = m[3];
      else entry.length = Number(m[3]);
      files.set(n, entry);
    }
    for (const [, e] of [...files].sort((a, b) => a[0] - b[0]))
      if (e.file) push(e.file, e.title, e.length);
    return out;
  }
  // M3U / M3U8
  let pending: { title?: string; duration?: number } = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const m = /^#EXTINF:\s*(-?[\d.]+)\s*(?:[^,]*),(.*)$/i.exec(line);
      if (m) pending = { duration: Number(m[1]), title: m[2]!.trim() || undefined };
      continue;
    }
    push(line, pending.title, pending.duration);
    pending = {};
  }
  return out;
}

/** Chemin relatif de `to` depuis le dossier `fromDir` (même espace). */
export function relativePath(fromDir: string, to: string): string {
  const a = fromDir.split('/').filter(Boolean);
  const b = to.split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** Écrit une liste de lecture (chemins relatifs au dossier de la liste). */
export function serializePlaylist(
  name: string,
  dir: string,
  entries: { path: string; title?: string; duration?: number }[],
): string {
  const ext = extensionOf(name);
  if (ext === 'xspf') {
    const tracks = entries
      .map((e) => {
        const loc = relativePath(dir, e.path).split('/').map(encodeURIComponent).join('/');
        return [
          '    <track>',
          `      <location>${encodeXml(loc)}</location>`,
          ...(e.title ? [`      <title>${encodeXml(e.title)}</title>`] : []),
          ...(e.duration ? [`      <duration>${Math.round(e.duration * 1000)}</duration>`] : []),
          '    </track>',
        ].join('\n');
      })
      .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<playlist version="1" xmlns="http://xspf.org/ns/0/">\n  <trackList>\n${tracks}\n  </trackList>\n</playlist>\n`;
  }
  if (ext === 'pls') {
    const rows = ['[playlist]'];
    entries.forEach((e, i) => {
      rows.push(`File${i + 1}=${relativePath(dir, e.path)}`);
      if (e.title) rows.push(`Title${i + 1}=${e.title}`);
      rows.push(`Length${i + 1}=${e.duration ? Math.round(e.duration) : -1}`);
    });
    rows.push(`NumberOfEntries=${entries.length}`, 'Version=2');
    return `${rows.join('\n')}\n`;
  }
  const rows = ['#EXTM3U'];
  for (const e of entries) {
    rows.push(
      `#EXTINF:${e.duration ? Math.round(e.duration) : -1},${e.title ?? e.path.split('/').pop()}`,
    );
    rows.push(relativePath(dir, e.path));
  }
  return `${rows.join('\n')}\n`;
}

// ---------------------------------------------------------------- visionnage synchronisé

/**
 * « Regarder ensemble » : les personnes qui ont le même fichier ouvert peuvent lier leurs
 * lecteurs. Le serveur garde l'état commun (lecture/pause, position, vitesse) ; chacun peut
 * le changer. Événements (après `file:join`) :
 *
 * - `media:clock` → `{ now }` (horloge du serveur, pour corriger le décalage) ;
 * - `media:join` `{ fileId, state }` → {@link MediaSessionReply} (l'état du premier venu
 *   devient l'état commun) ; `media:leave` `{ fileId }` ;
 * - `media:control` `{ fileId, playing, position, rate }` (participants) ;
 * - reçus : `media:sync` ({@link MediaSyncEvent}) et `media:session`
 *   ({@link MediaSessionEvent}, aussi envoyé à ceux qui n'ont pas rejoint : invitation).
 */
export interface MediaSyncState {
  playing: boolean;
  /** Position (s) à l'instant `at`. */
  position: number;
  rate: number;
  /** Horloge du serveur (ms) au moment du dernier changement. */
  at: number;
  /** Qui a fait le dernier changement. */
  by: { id: number; name: string } | null;
}

export interface MediaSyncEvent {
  fileId: number;
  state: MediaSyncState;
}

export interface MediaSessionEvent {
  fileId: number;
  /** Participants (vide : plus de séance). */
  participants: { id: number; name: string }[];
}

export interface MediaSessionReply {
  ok?: true;
  error?: string;
  state?: MediaSyncState;
  participants?: { id: number; name: string }[];
  now?: number;
}

/** Position attendue au temps serveur `now` (ms). */
export function syncPosition(state: MediaSyncState, now: number): number {
  if (!state.playing) return state.position;
  return state.position + (Math.max(0, now - state.at) / 1000) * state.rate;
}

/** Correction à appliquer à un lecteur en retard ou en avance de `drift` secondes. */
export function syncCorrection(
  drift: number,
  rate: number,
): { kind: 'none' } | { kind: 'seek' } | { kind: 'rate'; rate: number } {
  const abs = Math.abs(drift);
  if (abs < 0.12) return { kind: 'none' };
  if (abs > 1) return { kind: 'seek' };
  // En retard (drift < 0) : accélère un peu ; en avance : ralentit, jusqu'à rattraper.
  const factor = Math.min(0.1, abs / 4);
  return { kind: 'rate', rate: rate * (drift < 0 ? 1 + factor : 1 - factor) };
}

export const MEDIA_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4] as const;

// ---------------------------------------------------------------- flux pour Media Source

const H264_PROFILES: Record<string, string> = {
  'Constrained Baseline': '42E0',
  Baseline: '4200',
  Main: '4D40',
  Extended: '5800',
  High: '6400',
  'High 10': '6E00',
  'High 4:2:2': '7A00',
  'High 4:4:4 Predictive': 'F400',
};

/** Codecs MP4 transportés tels quels dans un flux lu par Media Source. */
export const MSE_AUDIO_COPY = new Set(['aac', 'mp3', 'opus', 'flac']);

/**
 * Type MIME du flux MP4 fragmenté préparé par le serveur (Media Source en a besoin avant
 * le premier octet). Les valeurs exactes (profil, niveau) viennent de l'analyse du fichier.
 */
export function streamMime(info: MediaInfo, plan: PlaybackPlan): string {
  const codecs: string[] = [];
  const video = info.video.find((v) => v.default) ?? info.video[0];
  if (plan.video === 'h264') codecs.push('avc1.640028');
  else if (plan.video === 'copy' && video) {
    if (video.codec === 'h264') {
      const level = (video.level && video.level > 0 ? video.level : 40)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
      codecs.push(`avc1.${H264_PROFILES[video.profile ?? ''] ?? '6400'}${level}`);
    } else if (video.codec === 'hevc') codecs.push('hvc1.1.6.L120.90');
    else if (video.codec === 'av1') codecs.push('av01.0.08M.08');
    else if (video.codec === 'vp9') codecs.push('vp09.00.40.08');
  }
  const audio = info.audio.find((a) => a.index === plan.audioIndex);
  if (plan.audio === 'aac') codecs.push('mp4a.40.2');
  else if (plan.audio === 'copy' && audio) {
    const map: Record<string, string> = {
      aac: audio.profile === 'HE-AAC' ? 'mp4a.40.5' : 'mp4a.40.2',
      mp3: 'mp4a.6B',
      opus: 'opus',
      flac: 'flac',
      ac3: 'ac-3',
      eac3: 'ec-3',
      alac: 'alac',
    };
    codecs.push(map[audio.codec] ?? 'mp4a.40.2');
  }
  return `${plan.video === 'none' ? 'audio' : 'video'}/mp4; codecs="${codecs.join(',')}"`;
}
