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

describe('copies de secours', () => {
  it('écrit, liste (plus récente d’abord) et efface', async () => {
    const { Backups } = await import('../src/main/backups');
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-b-'));
    const b = new Backups(path.join(dir, 'backups'));
    expect(await b.list()).toEqual([]);
    const a = Backups.newId();
    const c = Backups.newId();
    await b.write({ id: a, name: 'a.ass', text: 'A', savedAt: 1 });
    await b.write({
      id: c,
      name: 'c.srt',
      path: '/x/c.srt',
      encoding: 'utf-16le',
      text: 'C',
      savedAt: 2,
    });
    await writeFile(path.join(dir, 'backups', 'pas-une-copie.json'), '{');
    const list = await b.list();
    expect(list.map((x) => x.name)).toEqual(['c.srt', 'a.ass']);
    expect(list[0]).toMatchObject({ path: '/x/c.srt', encoding: 'utf-16le', text: 'C' });
    expect((await stat(path.join(dir, 'backups', `${a}.json`))).mode & 0o777).toBe(0o600);
    await b.remove(a);
    expect((await b.list()).map((x) => x.id)).toEqual([c]);
    await expect(b.write({ id: '../x', name: 'x', text: '', savedAt: 0 })).rejects.toThrow();
  });
});

describe('vidéos relayées par morceaux', () => {
  it('borne une demande ouverte « bytes=N- »', async () => {
    const { boundedRange, MEDIA_CHUNK } = await import('../src/main/protocol');
    expect(boundedRange('bytes=0-')).toBe(`bytes=0-${MEDIA_CHUNK - 1}`);
    expect(boundedRange('bytes=100-')).toBe(`bytes=100-${100 + MEDIA_CHUNK - 1}`);
    expect(boundedRange('bytes=0-99')).toBe('bytes=0-99');
    expect(boundedRange(null)).toBeNull();
  });
});
