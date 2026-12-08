import { mkdtemp, readFile, stat, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeSubtitle, encodeSubtitle } from '../src/main/encoding';
import { ChosenFiles } from '../src/main/files';

describe('encodage des sous-titres', () => {
  const text = 'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Été — ça va ?';
  for (const enc of ['utf-8', 'utf-8-bom', 'utf-16le', 'utf-16be'] as const) {
    it(`aller-retour ${enc}`, () => {
      const r = decodeSubtitle(encodeSubtitle(text, enc));
      expect(r).toEqual({ text, encoding: enc });
    });
  }
  it('repli Windows-1252', () => {
    const r = decodeSubtitle(Buffer.from([0x45, 0x74, 0xe9]));
    expect(r.text).toBe('Eté');
  });
});

describe('ChosenFiles', () => {
  it('refuse les autres formats', async () => {
    await expect(new ChosenFiles().open('/etc/passwd')).rejects.toThrow();
  });
  it('enregistre en gardant encodage et droits', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-'));
    const f = path.join(dir, 'a.srt');
    await writeFile(f, encodeSubtitle('1\n00:00:01,000 --> 00:00:02,000\nSalut\n', 'utf-16le'));
    await chmod(f, 0o640);
    const files = new ChosenFiles();
    const o = await files.open(f);
    expect(o.encoding).toBe('utf-16le');
    await files.save(o.token, o.text.replace('Salut', 'Bonjour'));
    expect(decodeSubtitle(await readFile(f)).text).toContain('Bonjour');
    expect((await stat(f)).mode & 0o777).toBe(0o640);
  });
  it('refuse un jeton inconnu', async () => {
    await expect(new ChosenFiles().save('x', 'a')).rejects.toThrow();
  });
});
