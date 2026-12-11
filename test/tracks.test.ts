import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupLines, recognizeImage, rgbaToRgb } from '../src/main/ocr/images';
import type { TextBox } from '../src/main/ocr/engine';
import { trackArgs } from '../src/main/tools/ffmpegArgs';
import { cleanName, registerTracksIpc } from '../src/main/tools/tracksIpc';
import { MediaEngine } from '../src/main/tools/media';
import { TOOLS_IPC } from '../src/shared/tools';
import { encodePgs } from '../kumolys/packages/subtitle-formats/src/testing/pgsEncode';

const box = (x0: number, y0: number, x1: number, y1: number): TextBox => ({
  x0,
  y0,
  x1,
  y1,
  score: 1,
});

describe('pistes de sous-titres (app pour ordinateur)', () => {
  it('extrait une piste avec la même liste blanche que les autres entrées', () => {
    const args = trackArgs('/v/a.mkv', 3, 'copy', 'sup');
    expect(args).toContain('-format_whitelist');
    expect(args.slice(args.indexOf('-map'), args.indexOf('-map') + 2)).toEqual(['-map', '0:3']);
    expect(args.slice(-3)).toEqual(['-f', 'sup', 'pipe:1']);
  });

  it('refuse les noms de fichier avec un chemin', () => {
    expect(cleanName('Épisode.2.fr.ass')).toBe('Épisode.2.fr.ass');
    expect(cleanName('../x.ass')).toBe('.. x.ass');
    expect(() => cleanName('..')).toThrow();
    expect(() => cleanName('')).toThrow();
  });

  it('range les mots lus en lignes, de haut en bas', () => {
    const lines = groupLines([box(120, 52, 200, 80), box(10, 50, 100, 82), box(15, 100, 90, 130)]);
    expect(lines.map((l) => l.map((b) => b.x0))).toEqual([[10, 120], [15]]);
  });

  it('assemble texte et confiance d’une image', async () => {
    const img = rgbaToRgb(2, 1, new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]));
    expect([...img.data]).toEqual([1, 2, 3, 4, 5, 6]);
    const result = await recognizeImage(
      {
        detector: { detect: async () => [box(0, 0, 1, 1), box(0, 5, 1, 6)] },
        recognizer: {
          recognize: async () => [
            { text: 'Bonjour', confidence: 1 },
            { text: 'toi', confidence: 0.5 },
          ],
        },
      },
      { width: 10, height: 10, data: new Uint8Array(300) },
    );
    expect(result.text).toBe('Bonjour\ntoi');
    expect(result.confidence).toBeCloseTo((7 + 1.5) / 10);
  });

  const ffmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!ffmpeg)('liste et extrait les pistes d’un MKV avec FFmpeg', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kumolys-tracks-'));
    const srt = path.join(dir, 'fr.srt');
    writeFileSync(srt, '1\n00:00:00,500 --> 00:00:01,500\nBonjour\n');
    const sup = path.join(dir, 'pgs.sup');
    writeFileSync(
      sup,
      encodePgs([
        {
          startMs: 200,
          endMs: 900,
          width: 40,
          height: 12,
          x: 300,
          y: 400,
          pixels: new Uint8Array(480).fill(1),
        },
        {
          startMs: 1000,
          endMs: 1800,
          width: 30,
          height: 10,
          x: 300,
          y: 50,
          pixels: new Uint8Array(300).fill(2),
        },
      ]),
    );
    const mkv = path.join(dir, 'pistes.mkv');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=160x90:rate=5:duration=2',
      '-i',
      srt,
      '-i',
      sup,
      '-map',
      '0',
      '-map',
      '1',
      '-map',
      '2',
      '-c:v',
      'mpeg4',
      '-c:s:0',
      'copy',
      '-c:s:1',
      'copy',
      '-metadata:s:s:0',
      'language=fre',
      mkv,
    ]);
    expect(existsSync(mkv)).toBe(true);
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerTracksIpc({
      media: new MediaEngine(
        () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }),
        undefined as never,
        () => 'auto',
      ),
      ffmpeg: () => 'ffmpeg',
      localPath: (v) => String(v),
      chooseFolder: async () => dir,
      showFolder: () => undefined,
      handle: (channel, fn) =>
        handlers.set(channel, (...a) => fn({ pageHost: 'x' }, {} as never, ...a)),
    });
    const list = (await handlers.get(TOOLS_IPC.tracksList)!(mkv)) as {
      tracks: { index: number; codec: string; language?: string }[];
    };
    expect(list.tracks.map((t) => t.codec)).toEqual(['subrip', 'hdmv_pgs_subtitle']);
    const text = (await handlers.get(TOOLS_IPC.tracksExtract)!(mkv, 1, 'ass')) as {
      data: Uint8Array;
      extension: string;
    };
    expect(text.extension).toBe('ass');
    expect(Buffer.from(text.data).toString('utf8')).toContain('Bonjour');
    const pgs = (await handlers.get(TOOLS_IPC.tracksExtract)!(mkv, 2, 'original')) as {
      data: Uint8Array;
      extension: string;
    };
    expect(pgs.extension).toBe('sup');
    expect(Buffer.from(pgs.data.subarray(0, 2)).toString('latin1')).toBe('PG');
    expect(pgs.data.length).toBeGreaterThan(400);
    const folder = (await handlers.get(TOOLS_IPC.tracksFolder)!()) as { token: string };
    const write = handlers.get(TOOLS_IPC.tracksWrite)!;
    expect(await write(folder.token, 'a.sup', pgs.data, 'rename')).toBe('a.sup');
    expect(await write(folder.token, 'a.sup', pgs.data, 'rename')).toBe('a (2).sup');
    await expect(write('inconnu', 'a.sup', pgs.data, 'rename')).rejects.toThrow();
    // MP4 avec une piste TTML (stpp) : sortie telle quelle, conversion laissée à l'éditeur.
    const mp4 = path.join(dir, 'ttml.mp4');
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=5:duration=2'],
      ...['-i', srt, '-map', '0', '-map', '1', '-c:v', 'mpeg4', '-c:s', 'ttml', mp4],
    ]);
    const mp4List = (await handlers.get(TOOLS_IPC.tracksList)!(mp4)) as {
      tracks: { index: number; codec: string }[];
    };
    expect(mp4List.tracks.map((t) => t.codec)).toEqual(['ttml']);
    const ttml = (await handlers.get(TOOLS_IPC.tracksExtract)!(mp4, 1, 'original')) as {
      data: Uint8Array;
      extension: string;
    };
    expect(ttml.extension).toBe('ttml');
    expect(Buffer.from(ttml.data).toString('utf8')).toContain('Bonjour');
    await expect(handlers.get(TOOLS_IPC.tracksExtract)!(mp4, 1, 'srt')).rejects.toThrow();
  });
});
