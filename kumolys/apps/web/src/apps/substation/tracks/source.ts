import {
  subtitleTrackExtension,
  type MediaInfo,
  type MediaSubtitleTrack,
  type SubtitleTrackFormat,
} from '@kumolys/shared';
import { substationHost } from '../hostServices';
import {
  API,
  TrackError,
  type ExtractedTrack,
  type SourceRef,
  type TrackList,
  type TrackSource,
  decodeText,
} from './tracks';
import { convertTtml } from './ttml';

/** Lecture des pistes : serveur de Kumolys, ou FFmpeg de l'app pour ordinateur. */

/** Message d'erreur du serveur (« Extraction des sous-titres impossible. »), sinon le code. */
async function errorOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `HTTP ${res.status}`;
}

/** Les pistes d'une vidéo de l'ordinateur ne se lisent qu'avec l'app pour ordinateur. */
export function canReadSource(source: TrackSource): boolean {
  return source.kind === 'kumolys' || Boolean(substationHost().tracks);
}

export async function listTracks(source: TrackSource, signal?: AbortSignal): Promise<TrackList> {
  if (source.kind === 'file') {
    const host = substationHost().tracks;
    if (!host) throw new TrackError('unavailable', 'local');
    return host.list(source.file);
  }
  const res = await fetch(`${API}/media-info/${source.fileId}`, {
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
  });
  if (!res.ok)
    throw new TrackError(res.status === 404 ? 'not_found' : 'failed', await errorOf(res));
  const info = (await res.json()) as MediaInfo;
  if (info.probeError) throw new TrackError('failed', info.probeError);
  return { durationMs: Math.round(info.duration * 1000), tracks: info.subtitles };
}

/**
 * Piste extraite au format demandé. FFmpeg ne convertit pas le TTML (pistes « stpp » des MP4) :
 * la piste est lue telle quelle, puis convertie ici en ASS ou SRT.
 */
export async function extractTrack(
  source: TrackSource,
  track: MediaSubtitleTrack,
  format: SubtitleTrackFormat,
  signal?: AbortSignal,
): Promise<ExtractedTrack> {
  if (track.codec !== 'ttml' || format === 'original')
    return readTrack(source, track, format, signal);
  if (format === 'sup') throw new TrackError('failed', 'TTML');
  const ttml = await readTrack(source, track, 'original', signal);
  return {
    data: new TextEncoder().encode(convertTtml(decodeText(ttml.data), format)),
    extension: format,
  };
}

async function readTrack(
  source: TrackSource,
  track: MediaSubtitleTrack,
  format: SubtitleTrackFormat,
  signal?: AbortSignal,
): Promise<ExtractedTrack> {
  if (source.kind === 'file') {
    const host = substationHost().tracks;
    if (!host) throw new TrackError('unavailable', 'local');
    return host.extract(source.file, track.index, format);
  }
  const q = new URLSearchParams({ index: String(track.index), format });
  const res = await fetch(`${API}/subtitle-track/${source.fileId}?${q.toString()}`, {
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new TrackError('failed', await errorOf(res));
  const ext = res.headers.get('X-Subtitle-Extension');
  return {
    data: new Uint8Array(await res.arrayBuffer()),
    extension:
      ext === 'ass' || ext === 'srt' || ext === 'vtt' || ext === 'ttml' || ext === 'sup'
        ? ext
        : subtitleTrackExtension(track, format),
  };
}

export async function refOf(source: TrackSource): Promise<SourceRef | null> {
  if (source.kind === 'kumolys')
    return { kind: 'kumolys', fileId: source.fileId, name: source.name };
  const host = substationHost().tracks;
  if (!host) return null;
  return { kind: 'host', id: await host.share(source.file), name: source.name };
}

export function sourceOf(ref: SourceRef): TrackSource | null {
  if (ref.kind === 'kumolys') return { kind: 'kumolys', fileId: ref.fileId, name: ref.name };
  const host = substationHost().tracks;
  if (!host) return null;
  return { kind: 'file', file: host.fileFor(ref.id, ref.name), name: ref.name };
}
