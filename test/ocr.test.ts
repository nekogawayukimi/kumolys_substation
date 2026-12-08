import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { blank, crop, resize, ssim } from '../src/main/ocr/image';
import { chooseModels, MODELS, requiredModels } from '../src/main/ocr/models';
import { readOnnxMetadata } from '../src/main/ocr/onnxMeta';
import {
  batchLimit,
  gridColumns,
  lineRects,
  rectsSimilar,
  unstitch,
} from '../src/main/ocr/pipeline';
import { filterGraph, zoneGeometry, type VideoInfo } from '../src/main/ocr/frames';
import {
  assCentiseconds,
  buildSubtitles,
  closeFrames,
  FrameText,
  levenshteinRatio,
  toSrt,
  type Word,
} from '../src/main/ocr/subtitles';
import { SpacingModel } from '../src/main/ocr/wordninja';
import { encodePng } from '../src/main/ocr/png';
import { dbPostprocess, DET_DEFAULTS } from '../src/main/ocr/engine';
import { OCR_DEFAULTS, OCR_LANGUAGES } from '../src/shared/ocr';

const word = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  text: string,
  confidence = 0.9,
): Word => ({
  box: [x0, y0, x1, y1],
  text,
  confidence,
});

describe('OCR : textes et lignes (portage de VideOCR)', () => {
  it('similarité de Levenshtein comme VideOCR', () => {
    expect(levenshteinRatio('abc', 'abc')).toBe(100);
    expect(levenshteinRatio('', 'abc')).toBe(0);
    expect(levenshteinRatio('bonjour', 'bonjoir')).toBe(86);
    expect(levenshteinRatio('a', 'abcdefgh', 80)).toBe(0);
  });

  it('range les mots en lignes, de haut en bas et de gauche à droite', () => {
    const f = new FrameText(
      0,
      0,
      [
        word(200, 50, 300, 80, 'sac.'),
        word(10, 0, 100, 30, 'Tu'),
        word(110, 2, 190, 31, 'as'),
        word(10, 52, 150, 82, 'mon'),
      ],
      {
        lang: 'fr',
        confThreshold: 0.75,
      },
    );
    expect(f.text).toBe('Tu as\nmon sac.');
  });

  it('droite à gauche pour l’arabe', () => {
    const f = new FrameText(0, 0, [word(0, 0, 50, 20, 'ب'), word(60, 0, 100, 20, 'ا')], {
      lang: 'ar',
      confThreshold: 0,
    });
    expect(f.text).toBe('ا ب');
  });

  it('écarte les mots sous le seuil de confiance', () => {
    const f = new FrameText(0, 0, [word(0, 0, 50, 20, 'bruit', 0.4)], {
      lang: 'fr',
      confThreshold: 0.75,
    });
    expect(f.text).toBe('');
    expect(f.confidence).toBe(0);
  });

  const timeline = (n: number, fps = 25) => ({
    timestamps: new Map(
      Array.from({ length: n }, (_, i) => [i, (i * 1000) / fps] as [number, number]),
    ),
    avgFrameMs: 1000 / fps,
  });
  const opts = {
    simThreshold: 80,
    maxMergeGapSec: 0.1,
    minDurationSec: 0.2,
    alignments: [undefined, undefined],
    zoneMidY: [600, 50],
  };

  it('fusionne les images semblables et coupe sur une image vide', () => {
    const o = { lang: 'fr', confThreshold: 0.75 };
    const frames = closeFrames(
      [
        new FrameText(0, 0, [word(0, 0, 100, 20, 'Bonjour')], o),
        new FrameText(10, 0, [word(0, 0, 100, 20, 'Bonjoir')], o),
        new FrameText(20, 0, [word(0, 0, 100, 20, 'Bonjour')], o),
        new FrameText(30, 0, [], o),
        new FrameText(40, 0, [word(0, 0, 100, 20, 'Au revoir')], o),
      ],
      59,
    );
    const lines = buildSubtitles([frames], timeline(60), opts);
    expect(lines).toEqual([
      { start: 0, end: 1200, text: 'Bonjour', zone: 0 },
      { start: 1600, end: 2400, text: 'Au revoir', zone: 0 },
    ]);
  });

  it('écarte les lignes trop courtes', () => {
    const o = { lang: 'fr', confThreshold: 0 };
    const frames = closeFrames(
      [new FrameText(0, 0, [word(0, 0, 9, 9, 'x')], o), new FrameText(2, 0, [], o)],
      50,
    );
    expect(buildSubtitles([frames], timeline(60), opts)).toEqual([]);
  });

  it('deux zones de même placement : un seul texte, zone du haut d’abord', () => {
    const o = { lang: 'fr', confThreshold: 0 };
    const z1 = closeFrames(
      [new FrameText(0, 0, [word(0, 0, 9, 9, 'Bas')], o), new FrameText(50, 0, [], o)],
      99,
    );
    const z2 = closeFrames(
      [new FrameText(25, 1, [word(0, 0, 9, 9, 'Haut')], o), new FrameText(75, 1, [], o)],
      99,
    );
    const lines = buildSubtitles([z1, z2], timeline(100), opts);
    expect(lines.map((l) => [l.start, l.end, l.text])).toEqual([
      [0, 1000, 'Bas'],
      [1000, 2000, 'Haut\nBas'],
      [2000, 3000, 'Haut'],
    ]);
  });

  it('deux zones de placements différents : lignes séparées et balises SRT', () => {
    const o = { lang: 'fr', confThreshold: 0 };
    const z1 = closeFrames(
      [new FrameText(0, 0, [word(0, 0, 9, 9, 'Bas')], o), new FrameText(50, 0, [], o)],
      99,
    );
    const z2 = closeFrames(
      [new FrameText(25, 1, [word(0, 0, 9, 9, 'Haut')], o), new FrameText(75, 1, [], o)],
      99,
    );
    const lines = buildSubtitles([z1, z2], timeline(100), { ...opts, alignments: [2, 8] });
    expect(lines.map((l) => l.text)).toEqual(['Bas', 'Haut']);
    expect(toSrt(lines, [2, 8])).toBe(
      '1\n00:00:00,000 --> 00:00:02,000\n{\\an2}Bas\n\n2\n00:00:01,000 --> 00:00:03,000\n{\\an8}Haut\n',
    );
  });

  it('temps ASS calés sur les images', () => {
    expect(assCentiseconds(1001, true)).toBe(101);
    expect(assCentiseconds(1001, false)).toBe(100);
    expect(assCentiseconds(1000, true)).toBe(100);
  });
});

describe('OCR : espaces manquants (wordninja-enhanced)', () => {
  const model = new SpacingModel('the\nquick\nbrown\nfox\njumps\nover\nlazy\ndog\nmon\nsac', 'fr');
  it('recoupe les mots collés', () => {
    expect(model.rejoin('The quick brown foxjumps over the lazydog')).toBe(
      'The quick brown fox jumps over the lazy dog',
    );
  });
  it('garde la typographie française (espace avant !)', () => {
    expect(model.rejoin('monsac !')).toBe('mon sac !');
  });
  it('garde les retours à la ligne', () => {
    expect(model.rejoin('monsac\nthefox')).toBe('mon sac\nthe fox');
  });
});

describe('OCR : modèles', () => {
  it('même choix que VideOCR', () => {
    expect(chooseModels('fr', false)).toMatchObject({ det: 'det-v6-small', rec: 'rec-v6-small' });
    expect(chooseModels('japan', true)).toMatchObject({
      det: 'det-v6-medium',
      rec: 'rec-v6-medium',
    });
    expect(chooseModels('ru', false)).toMatchObject({ det: 'det-v5-mobile', rec: 'rec-v5-eslav' });
    expect(chooseModels('bg', false).rec).toBe('rec-v5-cyrillic');
    expect(chooseModels('korean', false).rec).toBe('rec-v5-korean');
    expect(chooseModels('ar', false).rec).toBe('rec-v5-arabic');
    expect(chooseModels('hi', false).rec).toBe('rec-v5-devanagari');
    expect(chooseModels('pi', false).rec).toBe('rec-v5-latin');
    expect(chooseModels('ka', false)).toMatchObject({ det: 'det-v3-multi', rec: 'rec-v4-ka' });
  });
  it('toutes les langues proposées ont un modèle', () => {
    for (const lang of Object.keys(OCR_LANGUAGES)) {
      const c = chooseModels(lang, false);
      expect(MODELS.some((m) => m.id === c.rec)).toBe(true);
      expect(MODELS.some((m) => m.id === c.det)).toBe(true);
    }
  });
  it('modèles demandés selon les options', () => {
    expect(requiredModels('fr', false, true, true)).toEqual([
      'det-v6-small',
      'rec-v6-small',
      'cls',
      'spacing-fr',
    ]);
    expect(requiredModels('german', false, false, true)).toContain('spacing-de');
    expect(requiredModels('ru', false, false, true)).toEqual(['det-v5-mobile', 'rec-v5-eslav']);
  });
  it('chaque fichier a une empreinte SHA-256', () => {
    for (const m of MODELS) expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(MODELS.map((m) => m.file)).size).toBe(MODELS.length);
  });
  it('lit le dictionnaire dans les métadonnées ONNX', () => {
    const enc = (field: number, payload: Uint8Array) => {
      const len: number[] = [];
      let n = payload.length;
      do {
        len.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
        n >>= 7;
      } while (n);
      return Uint8Array.from([(field << 3) | 2, ...len, ...payload]);
    };
    const t = new TextEncoder();
    const entry = Uint8Array.from([
      ...enc(1, t.encode('character')),
      ...enc(2, t.encode('a\nb\nc')),
    ]);
    const model = Uint8Array.from([0x08, 0x07, ...enc(7, new Uint8Array(300)), ...enc(14, entry)]);
    expect(readOnnxMetadata(model)).toEqual({ character: 'a\nb\nc' });
  });
});

describe('OCR : images et détection', () => {
  it('SSIM : 1 pour deux images identiques, moins sinon', () => {
    const a = blank(40, 20);
    for (let i = 0; i < a.data.length; i++) a.data[i] = (i * 37) % 255;
    const b = { ...a, data: new Uint8Array(a.data) };
    expect(ssim(a, b)).toBeCloseTo(1, 5);
    b.data.fill(0);
    expect(ssim(a, b)).toBeLessThan(0.5);
  });
  it('découpe et redimensionne', () => {
    const a = blank(10, 10);
    expect(crop(a, 2, 3, 8, 7)).toMatchObject({ width: 6, height: 4 });
    expect(resize(a, 20, 5)).toMatchObject({ width: 20, height: 5 });
  });
  it('post-traitement DBNet : une boîte par zone, élargie', () => {
    const w = 64;
    const h = 32;
    const map = new Float32Array(w * h);
    for (let y = 10; y < 20; y++) for (let x = 5; x < 40; x++) map[y * w + x] = 0.9;
    const boxes = dbPostprocess(map, w, h, DET_DEFAULTS);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]!.x0).toBeLessThan(5);
    expect(boxes[0]!.x1).toBeGreaterThan(40);
  });
  it('assemblage en grille et retour dans chaque image', () => {
    expect(gridColumns(720)).toBe(2);
    expect(batchLimit(2, 100)).toBe(20);
    const cells = [
      { x: 0, y: 0, w: 100, h: 50 },
      { x: 110, y: 0, w: 100, h: 50 },
    ];
    expect(unstitch({ x0: 120, y0: 10, x1: 190, y1: 40, score: 1 }, cells)).toEqual([
      { cell: 1, box: { x0: 10, y0: 10, x1: 80, y1: 40, score: 1 } },
    ]);
  });
  it('lignes et ressemblance des rectangles', () => {
    const rects = lineRects([
      { x0: 0, y0: 0, x1: 10, y1: 10, score: 1 },
      { x0: 20, y0: 2, x1: 30, y1: 12, score: 1 },
      { x0: 0, y0: 20, x1: 10, y1: 30, score: 1 },
    ]);
    expect(rects).toEqual([
      [0, 0, 30, 12],
      [0, 20, 10, 30],
    ]);
    expect(rectsSimilar(rects, rects, 0.05)).toBe(true);
    expect(rectsSimilar(rects, [rects[0]!], 0.05)).toBe(false);
  });
  it('PNG valide', () => {
    expect(encodePng(blank(2, 2)).subarray(1, 4).toString()).toBe('PNG');
  });
});

describe('OCR : zones et FFmpeg', () => {
  const info: VideoInfo = {
    width: 1920,
    height: 1080,
    sar: 1,
    startMs: 0,
    durationMs: 60000,
    fps: 24,
  };
  it('tiers bas par défaut, réduit à 720 px de large', () => {
    const [g] = zoneGeometry([], info, false, 720);
    expect(g).toMatchObject({ x: 0, y: 720, w: 1920, h: 360, outW: 720, outH: 134 });
  });
  it('petite zone agrandie à 64 px minimum', () => {
    const [g] = zoneGeometry(
      [{ x: 101, y: 1000, width: 400, height: 32, position: 'center' }],
      info,
      false,
      720,
    );
    expect(g).toMatchObject({ x: 100, y: 1000, w: 400, h: 32, outH: 64, outW: 800 });
  });
  it('deux zones empilées', () => {
    const geo = zoneGeometry(
      [
        { x: 0, y: 900, width: 1920, height: 180, position: 'center' },
        { x: 600, y: 0, width: 720, height: 100, position: 'center' },
      ],
      info,
      false,
      720,
    );
    const g = filterGraph(geo, info, 1);
    expect(g.graph).toContain("select='not(mod(n\\,2))'");
    expect(g.graph).toContain('vstack=inputs=2');
    expect(g.width).toBe(720);
    expect(g.height).toBe(geo[0]!.outH + geo[1]!.outH);
  });
  it('refuse une zone hors de l’image', () => {
    expect(() =>
      zoneGeometry([{ x: 5000, y: 0, width: 10, height: 10, position: 'any' }], info, false, 720),
    ).toThrow();
  });
  it('mêmes réglages par défaut que VideOCR', () => {
    expect(OCR_DEFAULTS).toMatchObject({
      confThreshold: 75,
      simThreshold: 80,
      ssimThreshold: 94,
      framesToSkip: 1,
      ocrImageMaxWidth: 720,
      maxMergeGap: 0.1,
      minSubtitleDuration: 0.2,
    });
  });
});

/**
 * Essai bout à bout sur une vraie vidéo : seulement si les modèles sont dans KS_OCR_MODELS
 * et que FFmpeg (avec libass) est installé.
 */
const modelsDir = process.env.KS_OCR_MODELS;
const haveFfmpeg = (() => {
  try {
    return execFileSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }).includes(
      'subtitles',
    );
  } catch {
    return false;
  }
})();
describe.runIf(
  modelsDir && existsSync(path.join(modelsDir, 'PP-OCRv6_rec_small.onnx')) && haveFfmpeg,
)('OCR : vidéo réelle', () => {
  it('lit les sous-titres incrustés de deux zones', async () => {
    const { runJob } = await import('../src/main/ocr/job');
    const { ModelStore } = await import('../src/main/ocr/models');
    const dir = mkdtempSync(path.join(tmpdir(), 'ks-ocr-'));
    writeFileSync(
      path.join(dir, 'a.srt'),
      '1\n00:00:01,000 --> 00:00:03,000\nAttends-moi, grand frère !\n\n2\n00:00:03,500 --> 00:00:06,000\nTu as pris les billets ?\nOui, dans mon sac.\n',
    );
    writeFileSync(
      path.join(dir, 'b.srt'),
      '1\n00:00:02,000 --> 00:00:05,000\n{\\an8}Gare de Kumogaoka\n',
    );
    const video = path.join(dir, 'v.mp4');
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=25:duration=7',
      '-vf',
      `subtitles=${path.join(dir, 'a.srt')}:force_style='FontSize=24,Outline=2',subtitles=${path.join(dir, 'b.srt')}:force_style='FontSize=18'`,
      '-pix_fmt',
      'yuv420p',
      video,
    ]);
    const r = await runJob(
      {
        video: { kind: 'local', token: 't', name: 'v.mp4' },
        lang: 'fr',
        mode: 'two',
        zones: [
          { x: 0, y: 540, width: 1280, height: 180, position: 'center', alignment: 2 },
          { x: 300, y: 10, width: 680, height: 80, position: 'center', alignment: 8 },
        ],
        start: 0,
        postProcessing: false,
        acceleration: 'cpu',
        advanced: { ...OCR_DEFAULTS, framesToSkip: 0 },
      },
      {
        ffmpeg: 'ffmpeg',
        ffprobe: 'ffprobe',
        models: new ModelStore(modelsDir!),
        input: video,
        autoBackend: 'cpu',
      },
      () => {},
      new AbortController().signal,
    );
    const texts = r.lines.map((l) => l.text.replaceAll(' ', ''));
    expect(texts).toContain('Attends-moi,grandfrère!');
    expect(texts).toContain('GaredeKumogaoka');
    expect(texts).toContain('Tuasprislesbillets?\nOui,dansmonsac.');
    const first = r.lines.find((l) => l.text.startsWith('Attends'))!;
    expect(first.start).toBe(1000);
    expect(first.end).toBe(3000);
  }, 120_000);
});
