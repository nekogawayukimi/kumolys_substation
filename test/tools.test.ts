import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppCache } from '../src/main/tools/cache';
import {
  copyArgs,
  copyContainer,
  encoderCandidates,
  parseEncoders,
  progressSeconds,
  whisperAudioArgs,
} from '../src/main/tools/ffmpegArgs';
import { cleanPrefs, DEFAULT_PREFS, PrefsStore } from '../src/main/tools/prefs';
import { AiKeyStore, cleanTranslateInput, translateWith } from '../src/main/tools/ai';
import {
  autoAcceleration,
  parseJsonOutput,
  parseLanguage,
  parseProgress,
  parseSegmentLine,
  recommendedModel,
  whisperArgs,
} from '../src/main/tools/whisper';

const dirs: string[] = [];
async function tmp(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), 'kumolys-tools-'));
  dirs.push(d);
  return d;
}
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('arguments de FFmpeg', () => {
  const plan = {
    video: 'copy' as const,
    audio: 'transcode' as const,
    audioIndex: 1,
    videoCodec: null,
    audioCodec: 'AC-3',
  };

  it('aucun encodeur GPL, le matériel avant le logiciel', () => {
    const all = new Set(['libx264', 'h264_vaapi', 'libopenh264', 'libvpx-vp9', 'h264_nvenc']);
    expect(encoderCandidates('linux', all)).toEqual([
      'h264_nvenc',
      'h264_vaapi',
      'libopenh264',
      'libvpx-vp9',
    ]);
    expect(encoderCandidates('darwin', all)).not.toContain('libx264');
  });

  it('lit la liste des encodeurs', () => {
    const text = ' V....D libvpx-vp9           libvpx VP9 (codec vp9)\n A....D libopus  Opus\n';
    expect([...parseEncoders(text)]).toEqual(['libvpx-vp9', 'libopus']);
  });

  it('son AC-3 en Opus, image recopiée, entrée limitée aux fichiers', () => {
    const args = copyArgs('/v/film.mkv', '/c/out.mp4', {
      plan: plan as never,
      videoIndex: 0,
      interlaced: false,
      videoCodec: 'hevc',
      encoder: '',
      opus: true,
    });
    expect(args).toContain('-protocol_whitelist');
    expect(args[args.indexOf('-protocol_whitelist') + 1]).toBe('file');
    expect(args.join(' ')).toContain('-c:v copy -tag:v hvc1');
    expect(args.join(' ')).toContain('-c:a libopus');
    expect(args.at(-1)).toBe('/c/out.mp4');
  });

  it('VP9 en WebM quand aucun encodeur H.264 ne marche', () => {
    const p = { plan: { ...plan, video: 'h264' } as never, encoder: 'libvpx-vp9' };
    expect(copyContainer(p)).toBe('webm');
    const args = copyArgs('/v/a.mkv', '/c/a.webm', {
      ...p,
      videoIndex: 0,
      interlaced: true,
      videoCodec: 'hevc',
      opus: true,
    });
    expect(args.join(' ')).toContain('yadif');
    expect(args).toContain('webm');
    expect(args).not.toContain('+faststart');
  });

  it('son pour Whisper : 16 kHz mono, partie choisie', () => {
    const args = whisperAudioArgs('/v/a.mkv', '/t/a.wav', {
      audioIndex: 2,
      range: { startMs: 61_000, endMs: 91_500 },
    });
    expect(args.join(' ')).toContain('-ss 61.000 -t 30.500 -i /v/a.mkv -map 0:2');
    expect(args.join(' ')).toContain('-ac 1 -ar 16000');
    const http = whisperAudioArgs('http://127.0.0.1:1/x', '/t/a.wav', {
      audioIndex: null,
      http: true,
    });
    expect(http[http.indexOf('-protocol_whitelist') + 1]).toBe('http,tcp');
  });

  it('avancement', () => {
    expect(progressSeconds('out_time_us=2500000')).toBe(2.5);
    expect(progressSeconds('frame=10')).toBeNull();
  });
});

describe('Whisper', () => {
  it('lit les lignes de whisper-cli', () => {
    expect(parseSegmentLine('[00:01:02.500 --> 00:01:04.000]   Bonjour.')).toEqual({
      startMs: 62_500,
      endMs: 64_000,
      text: 'Bonjour.',
    });
    expect(parseSegmentLine('whisper_init: loading')).toBeNull();
    expect(parseProgress('whisper_print_progress_callback: progress =  42%')).toBe(0.42);
    expect(parseLanguage('whisper_full_with_state: auto-detected language: ja (p = 0.98)')).toBe(
      'ja',
    );
  });

  it('lit le JSON de whisper-cli', () => {
    const json = JSON.stringify({
      transcription: [
        { offsets: { from: 0, to: 1500 }, text: ' Salut' },
        { offsets: { from: 1500, to: 1600 }, text: '  ' },
      ],
    });
    expect(parseJsonOutput(json)).toEqual([{ startMs: 0, endMs: 1500, text: 'Salut' }]);
  });

  it('arguments, sans carte graphique si processeur', () => {
    const a = whisperArgs({
      model: '/m.bin',
      wav: '/a.wav',
      outBase: '/r',
      language: null,
      translate: true,
      threads: 4,
      gpu: false,
    });
    expect(a).toEqual(expect.arrayContaining(['-l', 'auto', '-tr', '-ng', '-oj', '-pp']));
  });

  it('accélération automatique et modèle conseillé', () => {
    expect(autoAcceleration(['metal', 'cpu'], 'darwin', { nvidia: false, any: true })).toBe(
      'metal',
    );
    expect(autoAcceleration(['cuda', 'vulkan', 'cpu'], 'linux', { nvidia: false, any: true })).toBe(
      'vulkan',
    );
    expect(autoAcceleration(['cuda', 'vulkan', 'cpu'], 'win32', { nvidia: true, any: true })).toBe(
      'cuda',
    );
    expect(autoAcceleration(['cpu'], 'linux', { nvidia: false, any: false })).toBe('cpu');
    expect(recommendedModel(32 * 1024 ** 3, true)).toBe('large-v3-turbo');
    expect(recommendedModel(4 * 1024 ** 3, false)).toBe('base');
  });
});

describe('préférences et cache', () => {
  it('ignore les valeurs inconnues', () => {
    expect(cleanPrefs({ cacheLimit: 123, copyEncoder: 'rm -rf', aiProvider: 'x' })).toEqual(
      DEFAULT_PREFS,
    );
    expect(cleanPrefs({ aiProvider: 'claude', aiKeySource: 'local' }).aiProvider).toBe('claude');
  });

  it('enregistre sans droits pour les autres', async () => {
    const d = await tmp();
    const s = new PrefsStore(path.join(d, 'tools.json'));
    await s.load();
    await s.update({ cacheLimit: 5e9 });
    const again = new PrefsStore(path.join(d, 'tools.json'));
    await again.load();
    expect(again.get().cacheLimit).toBe(5e9);
    if (process.platform !== 'win32')
      expect((await stat(path.join(d, 'tools.json'))).mode & 0o077).toBe(0);
  });

  it('retire les plus anciennes copies au-delà de la limite, jamais les modèles', async () => {
    const d = await tmp();
    const cache = new AppCache(d, () => 250);
    const copies = await cache.dir('copies');
    const models = await cache.dir('models');
    await writeFile(path.join(models, 'ggml-tiny.bin'), Buffer.alloc(100));
    for (const [i, name] of ['a.mp4', 'b.mp4', 'c.mp4'].entries()) {
      const f = path.join(copies, name);
      await writeFile(f, Buffer.alloc(60));
      await utimes(f, new Date(1000 + i * 1000), new Date(1000 + i * 1000));
    }
    await writeFile(path.join(copies, 'x.mp4.1234.part'), Buffer.alloc(10));
    await cache.prune();
    const u = await cache.usage();
    expect(u.models).toBe(100);
    expect(u.copies).toBe(120);
    await expect(stat(path.join(copies, 'a.mp4'))).rejects.toThrow();
    await cache.clear();
    expect((await cache.usage()).total).toBe(100);
  });
});

describe('clé de traduction IA', () => {
  const crypt = (available: boolean) => ({
    available: () => available,
    encrypt: (s: string) => Buffer.from(`enc:${s}`),
    decrypt: (b: Buffer) => b.toString().slice(4),
  });

  it('chiffrée par le trousseau, refusée sans trousseau', async () => {
    const d = await tmp();
    const keys = new AiKeyStore(path.join(d, 'k.bin'), crypt(true));
    await keys.set('  sk-test-1234 ');
    expect(await keys.read()).toBe('sk-test-1234');
    expect((await readFile(path.join(d, 'k.bin'))).toString()).toBe('enc:sk-test-1234');
    const none = new AiKeyStore(path.join(d, 'n.bin'), crypt(false));
    await expect(none.set('sk-x')).rejects.toThrow(/trousseau/);
  });

  it('pas réglée : erreur « not_configured »', async () => {
    const d = await tmp();
    const keys = new AiKeyStore(path.join(d, 'k.bin'), crypt(true));
    await expect(
      translateWith(keys, 'claude', 'm', cleanTranslateInput({ text: 'a', targetLanguage: 'fr' })),
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(() => cleanTranslateInput({ text: 1 })).toThrow();
  });
});

describe('relais local pour la vidéo d’une instance', () => {
  it('ajoute le jeton, transmet Range, refuse une autre adresse', async () => {
    const { createServer } = await import('node:http');
    const { startRelay } = await import('../src/main/tools/whisper');
    const seen: { auth?: string; range?: string }[] = [];
    const upstream = createServer((req, res) => {
      seen.push({ auth: req.headers.authorization, range: req.headers.range });
      res.writeHead(206, { 'content-range': 'bytes 0-3/10', 'content-type': 'video/mp4' });
      res.end('abcd');
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const port = (upstream.address() as { port: number }).port;
    const relay = await startRelay(
      `http://127.0.0.1:${port}/api/v1/files/7/content`,
      'kmd_secret',
      fetch,
    );
    try {
      expect(relay.url).not.toContain('kmd_secret');
      const res = await fetch(relay.url, { headers: { Range: 'bytes=0-3' } });
      expect(res.status).toBe(206);
      expect(await res.text()).toBe('abcd');
      expect(res.headers.get('content-range')).toBe('bytes 0-3/10');
      expect(seen[0]).toEqual({ auth: 'Bearer kmd_secret', range: 'bytes=0-3' });
      const other = await fetch(relay.url.replace(/\/[^/]+$/, '/autre'));
      expect(other.status).toBe(404);
    } finally {
      await relay.close();
      upstream.close();
    }
  });
});
