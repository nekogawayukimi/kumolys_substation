import type {
  MediaAudioTrack,
  MediaChapter,
  MediaFontAttachment,
  MediaInfo,
  MediaSubtitleTrack,
  MediaVideoTrack,
} from '@kumolys/shared';

/** Sous-titres dessinés (images) : seulement incrustés au réencodage. */
const BITMAP_SUBTITLES = new Set([
  'hdmv_pgs_subtitle',
  'dvd_subtitle',
  'dvb_subtitle',
  'xsub',
  'dvb_teletext',
]);
/** Sous-titres texte qu'on sait extraire. */
const TEXT_SUBTITLES = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'webvtt',
  'ttml',
  'mov_text',
  'text',
  'microdvd',
  'subviewer',
  'subviewer1',
  'sami',
  'realtext',
  'jacosub',
  'mpl2',
  'pjs',
  'vplayer',
  'stl',
  'eia_608',
]);

interface RawStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  level?: number;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  pix_fmt?: string;
  field_order?: string;
  channels?: number;
  channel_layout?: string;
  sample_rate?: string;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
}

interface RawProbe {
  streams?: RawStream[];
  format?: {
    format_name?: string;
    duration?: string;
    bit_rate?: string;
    tags?: Record<string, string>;
  };
  chapters?: { start_time?: string; end_time?: string; tags?: Record<string, string> }[];
}

/** Tags insensibles à la casse (MKV : « TITLE », MP3 : « title »). */
function tagsOf(raw: Record<string, string> | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of Object.entries(raw ?? {})) if (v) m.set(k.toLowerCase(), v.slice(0, 500));
  return m;
}

function rate(value: string | undefined): number {
  const m = /^(\d+)\/(\d+)$/.exec(value ?? '');
  if (!m || Number(m[2]) === 0) return 0;
  return Math.round((Number(m[1]) / Number(m[2])) * 1000) / 1000;
}

function num(value: string | number | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function language(tags: Map<string, string>): string | undefined {
  const l = tags.get('language');
  return l && l !== 'und' ? l.slice(0, 16) : undefined;
}

/** Statistiques de mkvmerge (« NUMBER_OF_FRAMES » ou « NUMBER_OF_FRAMES-eng »). */
function countOf(tags: Map<string, string>): number | undefined {
  for (const [k, v] of tags)
    if (k === 'number_of_frames' || k.startsWith('number_of_frames-')) {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0) return n;
    }
  return undefined;
}

const FONT_EXT = /\.(ttf|otf|ttc|woff2?)$/i;

/** Lit la sortie JSON de ffprobe (fonction pure, testée). */
export function parseProbe(
  json: string,
): Pick<
  MediaInfo,
  | 'container'
  | 'duration'
  | 'bitRate'
  | 'tags'
  | 'video'
  | 'audio'
  | 'subtitles'
  | 'fonts'
  | 'chapters'
> & { coverIndex: number | null } {
  const raw = JSON.parse(json) as RawProbe;
  const video: MediaVideoTrack[] = [];
  const audio: MediaAudioTrack[] = [];
  const subtitles: MediaSubtitleTrack[] = [];
  const fonts: MediaFontAttachment[] = [];
  let coverIndex: number | null = null;
  for (const s of raw.streams ?? []) {
    if (typeof s.index !== 'number') continue;
    const tags = tagsOf(s.tags);
    const d = s.disposition ?? {};
    const common = {
      index: s.index,
      ...(language(tags) ? { language: language(tags) } : {}),
      ...(tags.get('title') ? { title: tags.get('title') } : {}),
      default: d.default === 1,
    };
    const codec = s.codec_name ?? 'inconnu';
    if (s.codec_type === 'video') {
      if (d.attached_pic === 1) {
        coverIndex ??= s.index;
        continue;
      }
      video.push({
        ...common,
        codec,
        ...(s.profile ? { profile: s.profile } : {}),
        ...(typeof s.level === 'number' && s.level > 0 ? { level: s.level } : {}),
        width: s.width ?? 0,
        height: s.height ?? 0,
        fps: rate(s.avg_frame_rate) || rate(s.r_frame_rate),
        ...(s.pix_fmt ? { pixFmt: s.pix_fmt } : {}),
        interlaced: ['tt', 'bb', 'tb', 'bt'].includes(s.field_order ?? ''),
      });
    } else if (s.codec_type === 'audio') {
      audio.push({
        ...common,
        codec,
        ...(s.profile ? { profile: s.profile } : {}),
        channels: s.channels ?? 0,
        ...(s.channel_layout ? { layout: s.channel_layout } : {}),
        sampleRate: num(s.sample_rate),
      });
    } else if (s.codec_type === 'subtitle') {
      if (!BITMAP_SUBTITLES.has(codec) && !TEXT_SUBTITLES.has(codec)) continue;
      subtitles.push({
        ...common,
        codec,
        bitmap: BITMAP_SUBTITLES.has(codec),
        forced: d.forced === 1,
        ...(countOf(tags) ? { count: countOf(tags) } : {}),
      });
    } else if (s.codec_type === 'attachment') {
      const name = tags.get('filename') ?? '';
      const mime = tags.get('mimetype') ?? '';
      if (/font|truetype|opentype/i.test(mime) || FONT_EXT.test(name))
        fonts.push({ index: s.index, name: name.slice(0, 200) || `police-${s.index}` });
    }
  }
  const f = tagsOf(raw.format?.tags);
  const tags: MediaInfo['tags'] = {};
  const keys: [keyof MediaInfo['tags'], string[]][] = [
    ['title', ['title']],
    ['artist', ['artist', 'author']],
    ['album', ['album']],
    ['albumArtist', ['album_artist', 'albumartist']],
    ['date', ['date', 'year', 'creation_time']],
    ['genre', ['genre']],
    ['track', ['track']],
    ['comment', ['comment', 'description']],
  ];
  for (const [key, names] of keys) {
    const v = names.map((n) => f.get(n)).find(Boolean);
    if (v) tags[key] = v;
  }
  const chapters: MediaChapter[] = (raw.chapters ?? [])
    .map((c, i) => ({
      start: num(c.start_time),
      end: num(c.end_time),
      title: tagsOf(c.tags).get('title') ?? `Chapitre ${i + 1}`,
    }))
    .slice(0, 500);
  return {
    container: (raw.format?.format_name ?? '').slice(0, 100),
    duration: num(raw.format?.duration),
    bitRate: num(raw.format?.bit_rate),
    tags,
    video,
    audio,
    subtitles: subtitles.slice(0, 100),
    fonts: fonts.slice(0, 200),
    chapters,
    coverIndex,
  };
}

/** Langue devinée d'un sous-titre à côté de la vidéo (« Film.fr.srt », « Film.eng.forced.ass »). */
export function sidecarLanguage(videoName: string, subName: string): string | undefined {
  const base = videoName.replace(/\.[^.]+$/, '');
  const rest = subName.slice(base.length).replace(/\.[^.]+$/, '');
  const parts = rest.split(/[.\-_ ]/).filter(Boolean);
  const lang = parts.find((p) => /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(p) && !/^(sdh|cc)$/i.test(p));
  return lang?.toLowerCase();
}

/** Ce fichier est-il un sous-titre de cette vidéo (même nom, puis langue ou étiquette) ? */
export function isSidecarOf(videoName: string, subName: string, exts: string[]): boolean {
  const ext = /\.([^.]+)$/.exec(subName)?.[1]?.toLowerCase();
  if (!ext || !exts.includes(ext)) return false;
  const base = videoName.replace(/\.[^.]+$/, '').toLowerCase();
  const s = subName.toLowerCase();
  return s.startsWith(`${base}.`) || s.startsWith(`${base}_`);
}

/** Dernière image clé avant `t` dans la sortie CSV de ffprobe. */
export function lastKeyframe(csv: string, t: number): number | null {
  let best: number | null = null;
  for (const line of csv.split('\n')) {
    const values = line
      .split(',')
      .filter((v) => v.trim() !== '')
      .map(Number)
      .filter((n) => Number.isFinite(n));
    const v = values[0];
    if (v === undefined) continue;
    if (v <= t + 0.001 && (best === null || v > best)) best = v;
  }
  return best;
}
