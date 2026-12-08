/// <reference lib="webworker" />
import { ALL_FORMATS, AudioSampleSink, Input, type InputAudioTrack } from 'mediabunny';
import { mediaSource, type MediaInput } from './media';
import { FFT_SIZE, spectrumColumn } from './fft';

/**
 * Spectrogramme d'une portion du fichier local, calculé à la demande pour la partie visible
 * de la timeline : seule cette portion est décodée, le fichier n'est jamais chargé en entier.
 */
export interface SpectrumRequest {
  id: number;
  media: MediaInput;
  startMs: number;
  endMs: number;
  columns: number;
}

export type SpectrumReply =
  | { id: number; type: 'done'; startMs: number; endMs: number; columns: number; data: Uint8Array }
  | { id: number; type: 'error' };

let current: { media: MediaInput; input: Input; track: InputAudioTrack | null } | null = null;

async function trackFor(media: MediaInput): Promise<InputAudioTrack | null> {
  if (current?.media !== media) {
    current?.input.dispose();
    const input = new Input({ formats: ALL_FORMATS, source: mediaSource(media) });
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    current = { media, input, track: track && (await track.canDecode()) ? track : null };
  }
  return current.track;
}

let latest = 0;

self.onmessage = (e: MessageEvent<SpectrumRequest>) => {
  latest = e.data.id;
  void run(e.data);
};

const post = (msg: SpectrumReply, transfer: Transferable[] = []) =>
  (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

async function run(req: SpectrumRequest): Promise<void> {
  try {
    const track = await trackFor(req.media);
    if (!track) return post({ id: req.id, type: 'error' });
    const rate = track.sampleRate;
    const pad = FFT_SIZE / 2 / rate;
    const from = Math.max(0, req.startMs / 1000 - pad);
    const to = req.endMs / 1000 + pad;
    const mono = new Float32Array(Math.ceil((to - from) * rate) + FFT_SIZE);
    let plane = new Float32Array(0);
    for await (const sample of new AudioSampleSink(track).samples(from, to)) {
      // Une requête plus récente est arrivée : on abandonne celle-ci.
      if (req.id !== latest) {
        sample.close();
        return;
      }
      const frames = sample.numberOfFrames;
      if (plane.length < frames) plane = new Float32Array(frames);
      const offset = Math.round((sample.timestamp - from) * rate);
      const k = 1 / sample.numberOfChannels;
      for (let c = 0; c < sample.numberOfChannels; c++) {
        sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
        for (let i = 0; i < frames; i++) {
          const j = offset + i;
          if (j >= 0 && j < mono.length) mono[j] += plane[i] * k;
        }
      }
      sample.close();
    }
    const data = new Uint8Array(req.columns * spectrumColumn.bins);
    const stepMs = (req.endMs - req.startMs) / req.columns;
    for (let x = 0; x < req.columns; x++) {
      const centerSec = (req.startMs + (x + 0.5) * stepMs) / 1000;
      const start = Math.round((centerSec - from) * rate) - FFT_SIZE / 2;
      spectrumColumn(mono, start, rate, data, x * spectrumColumn.bins);
    }
    post(
      {
        id: req.id,
        type: 'done',
        startMs: req.startMs,
        endMs: req.endMs,
        columns: req.columns,
        data,
      },
      [data.buffer],
    );
  } catch {
    post({ id: req.id, type: 'error' });
  }
}
