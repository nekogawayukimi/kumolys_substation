import { afterEach, describe, expect, it } from 'vitest';
import { edition, editionDefines } from '../scripts/edition.mjs';

describe('édition construite (Kumolys Substation ou Kumolys SubLime)', () => {
  const saved = process.env.KUMOLYS_EDITION;
  afterEach(() => {
    if (saved === undefined) delete process.env.KUMOLYS_EDITION;
    else process.env.KUMOLYS_EDITION = saved;
  });

  it('Kumolys Substation avec KUMOLYS_EDITION=substation', () => {
    // (Sans la variable, l'édition vient d'edition.json : SubLime dans le dépôt kumolys/SubLime.)
    process.env.KUMOLYS_EDITION = 'substation';
    expect(edition()).toBe('substation');
    expect(editionDefines()).toEqual({
      __SUBLIME__: 'false',
      __KUMOLYS_PRODUCT__: '"Kumolys Substation"',
    });
  });

  it('Kumolys SubLime avec KUMOLYS_EDITION=sublime', () => {
    process.env.KUMOLYS_EDITION = 'sublime';
    expect(editionDefines()).toEqual({
      __SUBLIME__: 'true',
      __KUMOLYS_PRODUCT__: '"Kumolys SubLime"',
    });
  });
});
