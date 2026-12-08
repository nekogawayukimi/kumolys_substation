import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { cleanFontPrefs, fontDirs, LocalFonts, readFontFile } from '../src/main/fonts';

const FONTS = path.resolve(import.meta.dirname, '../kumolys/apps/web/public/substation/fonts');

describe('polices de l’ordinateur', () => {
  it('lit les noms sans charger tout le fichier', async () => {
    expect(await readFontFile(path.join(FONTS, 'Roboto-Bold.ttf'))).toEqual([
      expect.objectContaining({ family: 'Roboto', weight: 700, italic: false }),
    ]);
  });

  it('liste les polices des dossiers, avec une clé sans chemin', async () => {
    const index = path.join(await mkdtemp(path.join(os.tmpdir(), 'kf-')), 'index.json');
    const local = new LocalFonts(index, () => [FONTS]);
    const list = await local.list();
    expect(list.some((f) => f.fullName === 'Roboto Bold' && f.weight === 700)).toBe(true);
    expect(list.every((f) => !f.key.includes('/'))).toBe(true);
    const bytes = await local.read(list[0]!.key);
    expect(bytes.length).toBeGreaterThan(1000);
    await expect(local.read('inconnue')).rejects.toThrow();
  });

  it('garde des préférences sûres et connaît les dossiers de chaque système', () => {
    expect(cleanFontPrefs({ preferLocal: true, local: 'oui' })).toMatchObject({
      preferLocal: true,
      local: true,
    });
    expect(fontDirs('darwin', '/Users/a')).toContain('/Users/a/Library/Fonts');
    expect(fontDirs('linux', '/home/a')).toContain('/home/a/.local/share/fonts');
  });
});
