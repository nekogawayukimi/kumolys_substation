import type { MediaCapabilities } from '@kumolys/shared';

/** Codecs (noms FFmpeg) et un type MIME pour demander au navigateur s'il les décode. */
const VIDEO: [string, string[]][] = [
  ['h264', ['video/mp4; codecs="avc1.640028"', 'video/mp4; codecs="avc1.42E01E"']],
  ['hevc', ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"']],
  ['av1', ['video/mp4; codecs="av01.0.08M.08"']],
  ['vp9', ['video/webm; codecs="vp9"', 'video/mp4; codecs="vp09.00.10.08"']],
  ['vp8', ['video/webm; codecs="vp8"']],
  ['theora', ['video/ogg; codecs="theora"']],
];

const AUDIO: [string, string[]][] = [
  ['aac', ['audio/mp4; codecs="mp4a.40.2"']],
  ['mp3', ['audio/mpeg']],
  ['opus', ['audio/webm; codecs="opus"', 'audio/ogg; codecs="opus"']],
  ['vorbis', ['audio/webm; codecs="vorbis"', 'audio/ogg; codecs="vorbis"']],
  ['flac', ['audio/flac', 'audio/mp4; codecs="flac"']],
  ['alac', ['audio/mp4; codecs="alac"']],
  ['ac3', ['audio/mp4; codecs="ac-3"']],
  ['eac3', ['audio/mp4; codecs="ec-3"']],
  ['pcm_s16le', ['audio/wav; codecs="1"']],
  ['pcm_s24le', ['audio/wav; codecs="1"']],
  ['pcm_u8', ['audio/wav; codecs="1"']],
  ['pcm_f32le', ['audio/wav; codecs="3"']],
];

/** Les mêmes codecs en 10 bits (HEVC Main 10, H.264 High 10…), souvent non décodés. */
const VIDEO_10: [string, string[]][] = [
  ['h264', ['video/mp4; codecs="avc1.6E0028"']],
  ['hevc', ['video/mp4; codecs="hvc1.2.4.L120.90"', 'video/mp4; codecs="hev1.2.4.L120.90"']],
  ['av1', ['video/mp4; codecs="av01.0.08M.10"']],
  ['vp9', ['video/mp4; codecs="vp09.02.10.10"']],
];

let cached: (MediaCapabilities & { video10: string[] }) | null = null;

/** Ce que ce navigateur décode (demandé une fois). */
export function capabilities(): MediaCapabilities & { video10: string[] } {
  if (cached) return cached;
  const el = typeof document !== 'undefined' ? document.createElement('video') : null;
  const can = (types: string[]) =>
    !!el &&
    types.some((t) => {
      try {
        return el.canPlayType(t) !== '';
      } catch {
        return false;
      }
    });
  cached = {
    video: VIDEO.filter(([, t]) => can(t)).map(([c]) => c),
    audio: AUDIO.filter(([, t]) => can(t)).map(([c]) => c),
    video10: VIDEO_10.filter(([, t]) => can(t)).map(([c]) => c),
  };
  return cached;
}
