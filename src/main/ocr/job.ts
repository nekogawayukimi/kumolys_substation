/**
 * Un travail d'OCR complet : modèles, lecture de la vidéo, pipeline, lignes finales.
 * Tourne dans un fil de travail (worker.ts) pour ne pas bloquer l'app.
 */
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import {
  SPACING_LANGUAGES,
  type OcrAcceleration,
  type OcrJobSpec,
  type OcrLine,
  type OcrProgress,
} from '../../shared/ocr';
import { AngleClassifier, Detector, openSession, Recognizer } from './engine';
import { ffmpegFrames, probeVideo, zoneGeometry, type FrameSource, type VideoInfo } from './frames';
import { encodePng, drawBoxes } from './png';
import { chooseModels, ModelStore, requiredModels } from './models';
import { readOnnxMetadata } from './onnxMeta';
import { runPipeline } from './pipeline';
import { resize, type Rgb } from './image';
import { buildSubtitles, closeFrames } from './subtitles';
import { rejoinNonChinese, SpacingModel } from './wordninja';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface JobEnv {
  ffmpeg: string;
  ffprobe: string;
  models: ModelStore;
  /** Chemin local ou adresse de la vidéo. */
  input: string;
  /** En-têtes HTTP (vidéo d'une instance). */
  headers?: string;
  /** Dossier choisi pour les images de contrôle. */
  imagesDir?: string;
  /** Accélération retenue quand la personne laisse « Automatique ». */
  autoBackend: Exclude<OcrAcceleration, 'auto'>;
}

export interface JobResult {
  lines: OcrLine[];
  info: VideoInfo;
  backend: string;
  framesRead: number;
  framesKept: number;
}

/** Petite vignette (aperçu de la progression) en PNG base64. */
function thumbnail(img: Rgb): string {
  const w = Math.min(img.width, 240);
  return encodePng(resize(img, w, Math.max(1, Math.round((img.height * w) / img.width)))).toString(
    'base64',
  );
}

export async function runJob(
  spec: OcrJobSpec,
  env: JobEnv,
  onProgress: (p: OcrProgress) => void,
  signal: AbortSignal,
  makeSource: typeof ffmpegFrames = ffmpegFrames,
): Promise<JobResult> {
  const adv = spec.advanced;
  const spacing = spec.postProcessing;
  // 1. Modèles.
  const ids = requiredModels(spec.lang, adv.useServerModel, adv.useAngleCls, spacing);
  for (let i = 0; i < ids.length; i++) {
    await env.models.ensure(
      ids[i]!,
      (done, total) => onProgress({ stage: 'models', ratio: (i + done / total) / ids.length }),
      signal,
    );
  }
  const choice = chooseModels(spec.lang, adv.useServerModel);
  const backend = spec.acceleration === 'auto' ? env.autoBackend : spec.acceleration;
  const det = await openSession(env.models.pathOf(choice.det), backend);
  const recPath = env.models.pathOf(choice.rec);
  const rec = await openSession(recPath, backend);
  const dictionary = readOnnxMetadata(await readFile(recPath)).character;
  if (!dictionary) throw new Error('Modèle de reconnaissance sans dictionnaire.');
  const classifier = adv.useAngleCls
    ? new AngleClassifier((await openSession(env.models.pathOf('cls'), backend)).session)
    : undefined;

  let spacingFn: ((t: string) => string) | undefined;
  if (spacing) {
    const code = SPACING_LANGUAGES[spec.lang] ?? (spec.lang === 'ch' ? 'en' : null);
    if (code) {
      const words = gunzipSync(await readFile(env.models.pathOf(`spacing-${code}`))).toString(
        'utf8',
      );
      const model = new SpacingModel(words, code);
      spacingFn = spec.lang === 'ch' ? (t) => rejoinNonChinese(t, model) : (t) => model.rejoin(t);
    }
  }
  let toSimplified: ((t: string) => string) | undefined;
  if (spec.lang === 'ch' && adv.normalizeToSimplifiedChinese) {
    const opencc = await import('opencc-js/t2cn');
    toSimplified = opencc.Converter({ from: 'tw', to: 'cn' });
  }

  // 2. Vidéo.
  const info = await probeVideo(env.ffprobe, env.input, env.headers);
  const full = spec.mode === 'full';
  const zones = full ? [] : spec.mode === 'one' ? spec.zones.slice(0, 1) : spec.zones.slice(0, 2);
  const geo = zoneGeometry(zones, info, full, adv.ocrImageMaxWidth);
  const source: FrameSource = makeSource(env.ffmpeg, env.input, info, geo, {
    skip: adv.framesToSkip,
    startMs: spec.start,
    endMs: spec.end,
    headers: env.headers,
  });
  const onAbort = () => source.stop();
  signal.addEventListener('abort', onAbort, { once: true });

  const endMs = spec.end ?? info.durationMs;
  const span = Math.max(1, endMs - spec.start);
  const begun = Date.now();
  const preview: NonNullable<OcrProgress['preview']> = [];
  let framesRead = 0;
  let framesKept = 0;
  let lastText = '';
  /** Textes différents vus jusqu'ici (estimation des lignes avant la fusion finale). */
  let texts = 0;
  let lastEmit = 0;
  const emit = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 250) return;
    lastEmit = now;
    const ratio = Math.min(1, Math.max(0, (source.position - spec.start) / span));
    const elapsed = (now - begun) / 1000;
    onProgress({
      stage: 'frames',
      ratio,
      position: source.position,
      duration: endMs,
      framesRead,
      framesKept,
      lines: texts,
      backend: det.backend,
      preview: preview.slice(-3),
      etaSeconds: ratio > 0.02 ? Math.round((elapsed / ratio) * (1 - ratio)) : undefined,
    });
  };

  if (env.imagesDir) await mkdir(env.imagesDir, { recursive: true });
  let saved = 0;

  try {
    const result = await runPipeline(
      source,
      {
        detector: new Detector(det.session),
        recognizer: new Recognizer(rec.session, dictionary),
        classifier,
      },
      {
        zones:
          full || !zones.length
            ? [{ position: 'any' }]
            : zones.map((z) => ({ position: z.position })),
        ssimThreshold: adv.ssimThreshold / 100,
        brightnessThreshold: adv.brightnessThreshold,
        disableStitching: adv.disableStitching,
        text: { lang: spec.lang, confThreshold: adv.confThreshold / 100, toSimplified },
        signal,
        onKept: () => {
          framesKept++;
          emit();
        },
        onRecognized: (e) => {
          framesRead = Math.max(framesRead, e.index + 1);
          const text = e.words
            .filter((w) => w.confidence >= adv.confThreshold / 100)
            .map((w) => w.text)
            .join(' ');
          if (text && text !== lastText) {
            lastText = text;
            texts++;
            const at = source.timestamps.get(e.index) ?? source.position;
            preview.push({
              line: { start: at, end: at, text, zone: e.zone },
              thumbnail: thumbnail(e.image),
            });
            if (preview.length > 3) preview.shift();
          }
          if (env.imagesDir) {
            const name = `${String(++saved).padStart(6, '0')}_zone${e.zone + 1}_image${e.index}`;
            void writeFile(
              path.join(env.imagesDir, `${name}.png`),
              encodePng(drawBoxes(e.image, e.boxes)),
            );
            void writeFile(
              path.join(env.imagesDir, `${name}.txt`),
              e.words.map((w) => `${(w.confidence * 100).toFixed(1)}\t${w.text}`).join('\n'),
            );
          }
          emit();
        },
      },
    );
    framesRead = result.framesRead;
    const lastIndex = Math.max(result.lastIndex, ...source.timestamps.keys());
    const keys = [...source.timestamps.keys()];
    let avgFrameMs = 1000 / info.fps;
    if (keys.length > 1) {
      const min = Math.min(...keys);
      const max = Math.max(...keys);
      if (max > min)
        avgFrameMs = (source.timestamps.get(max)! - source.timestamps.get(min)!) / (max - min);
    }
    const closed = result.frames.map((f) => closeFrames(f, lastIndex));
    const lines = buildSubtitles(
      closed,
      { timestamps: source.timestamps, avgFrameMs },
      {
        simThreshold: adv.simThreshold,
        maxMergeGapSec: adv.maxMergeGap,
        minDurationSec: adv.minSubtitleDuration,
        alignments: zones.map((z) => z.alignment),
        zoneMidY: geo.map((g) => g.midY),
        spacing: spacingFn,
      },
    );
    onProgress({
      stage: 'done',
      ratio: 1,
      lines: lines.length,
      framesRead,
      framesKept: result.framesKept,
      backend: det.backend,
    });
    return { lines, info, backend: det.backend, framesRead, framesKept: result.framesKept };
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
