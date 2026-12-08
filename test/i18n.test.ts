import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs } from '@kumolys-web/i18n';
import { ROW_LANGUAGES } from '@kumolys-web/i18n/apps/table';
import { DESKTOP_TABLE } from '../src/renderer/src/desktopTable';
import { MAIN_LANGUAGES, MAIN_TABLE } from '../src/main/texts';

const DIRS = ['../src/renderer/src', '../src/mobile'].map((d) => path.join(import.meta.dirname, d));

describe('traductions de l’app de bureau', () => {
  it('chaque ligne a ses 14 langues', () => {
    for (const [fr, row] of Object.entries(DESKTOP_TABLE)) {
      expect(row, fr).toHaveLength(ROW_LANGUAGES.length);
      // Les variables {x} restent dans chaque traduction.
      const vars = fr.match(/\{\w+\}/g) ?? [];
      for (const tr of row) for (const v of vars) expect(tr, `${fr} → ${tr}`).toContain(v);
    }
  });

  it('chaque texte affiché est traduit dans les 15 langues', () => {
    const missing: string[] = [];
    const files = DIRS.flatMap((d) =>
      readdirSync(d)
        .filter((x) => /\.tsx?$/.test(x))
        .map((x) => path.join(d, x)),
    );
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\b(?:tr?|tNow|N_)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gs)) {
        const text = m[2]!;
        for (const lang of ROW_LANGUAGES)
          if (!(text in catalogs[lang]) && !(text in DESKTOP_TABLE))
            missing.push(`${lang}: ${text}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('menus et dialogues natifs : 14 langues, même ordre, tous les textes', () => {
    expect([...MAIN_LANGUAGES]).toEqual([...ROW_LANGUAGES]);
    for (const [fr, row] of Object.entries(MAIN_TABLE)) {
      expect(row, fr).toHaveLength(MAIN_LANGUAGES.length);
      for (const v of fr.match(/\{\w+\}/g) ?? [])
        for (const x of row) expect(x, `${fr} → ${x}`).toContain(v);
    }
    const main = path.join(import.meta.dirname, '../src/main');
    const missing: string[] = [];
    const files = readdirSync(main, { recursive: true }) as string[];
    for (const f of files.filter((x) => x.endsWith('.ts'))) {
      const src = readFileSync(path.join(main, f), 'utf8');
      for (const m of src.matchAll(/\btr\(\s*'((?:\\.|[^'])*)'/g))
        if (!(m[1]! in MAIN_TABLE)) missing.push(m[1]!);
    }
    expect(missing).toEqual([]);
  });
});
