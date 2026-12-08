/// <reference lib="webworker" />
import { ALL_FORMATS, AudioSampleSink, Input } from 'mediabunny';
import { mediaSource, type MediaInput } from './media';
import { BUCKET_MS, SegmentBuilder, type PeakSegment } from './peaks';

/**
 * Calcul de la forme d'onde d'un fichier hors du fil principal : l'interface reste fluide même
 * pendant le décodage d'un film entier. Le fichier est lu par morceaux (mediabunny + WebCodecs),
 * jamais chargé entièrement en mémoire.
 *
 * Plusieurs workers se partagent le film : chacun décode sa part (`part` sur `parts`) et rend
 * les tranches de 10 ms qui tombent dedans, rangées par leur position dans le film.
 */
export type WorkerReply =
  | { type: 'progress'; ratio: number }
  | { type: 'done'; segment: PeakSegment }
  | { type: 'error'; code: 'unsupported' | 'read' | 'noAudio' | 'codec' };

export interface WorkerRequest {
  media: MediaInput;
  part: number;
  parts: number;
}

/** En dessous, un seul worker : lancer les autres coûterait plus que le calcul. */
const MIN_SPLIT_SECONDS = 60;

const post = (msg: WorkerReply, transfer: Transferable[] = []) =>
  (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  void run(e.data);
};

async function run({ media, part, parts: wanted }: WorkerRequest): Promise<void> {
  if (typeof AudioDecoder === 'undefined') return post({ type: 'error', code: 'unsupported' });
  const input = new Input({ formats: ALL_FORMATS, source: mediaSource(media) });
  try {
    const track = await input.getPrimaryAudioTrack().catch(() => undefined);
    if (track === undefined) return post({ type: 'error', code: 'read' });
    if (!track) return post({ type: 'error', code: 'noAudio' });
    if (!(await track.canDecode().catch(() => false)))
      return post({ type: 'error', code: 'codec' });
    const duration = await track.computeDuration().catch(() => 0);
    const parts = duration >= MIN_SPLIT_SECONDS ? wanted : 1;
    const rate = track.sampleRate;
    const perBucket = Math.max(1, Math.round((rate * BUCKET_MS) / 1000));
    const totalBuckets = Math.ceil((duration * rate) / perBucket);
    const first = part === 0 ? 0 : Math.floor((part * totalBuckets) / parts);
    const last = part >= parts - 1 ? Infinity : Math.floor(((part + 1) * totalBuckets) / parts);
    const builder = new SegmentBuilder(
      perBucket,
      first,
      last,
      Number.isFinite(last) ? last - first : totalBuckets - first,
    );
    if (part >= parts) {
      // Film trop court pour être partagé : cette part est vide.
      const segment = builder.finish(0);
      return post({ type: 'done', segment }, transferOf(segment));
    }
    const start = (first * perBucket) / rate;
    const end = Number.isFinite(last) ? (last * perBucket) / rate : undefined;
    const span = (end ?? duration) - start;
    // AudioBuffer (Web Audio) n'existe pas dans un worker : on lit les échantillons bruts.
    const sink = new AudioSampleSink(track);
    let endMs = 0;
    let lastPost = 0;
    let channels: Float32Array[] = [];
    for await (const sample of sink.samples(start, end)) {
      const frames = sample.numberOfFrames;
      if (channels.length !== sample.numberOfChannels || channels[0].length < frames)
        channels = Array.from({ length: sample.numberOfChannels }, () => new Float32Array(frames));
      for (let c = 0; c < sample.numberOfChannels; c++)
        sample.copyTo(channels[c], { planeIndex: c, format: 'f32-planar' });
      builder.pushChannels(channels, frames, Math.round(sample.timestamp * rate));
      endMs = (sample.timestamp + sample.duration) * 1000;
      sample.close();
      const now = Date.now();
      if (span > 0 && now - lastPost > 150) {
        lastPost = now;
        post({ type: 'progress', ratio: Math.min(1, (endMs / 1000 - start) / span) });
      }
    }
    const segment = builder.finish(endMs);
    post({ type: 'done', segment }, transferOf(segment));
  } catch {
    post({ type: 'error', code: 'read' });
  } finally {
    input.dispose();
  }
}

function transferOf(s: PeakSegment): Transferable[] {
  return [s.min.buffer, s.max.buffer, s.rms.buffer];
}
