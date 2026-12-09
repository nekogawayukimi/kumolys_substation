import { describe, expect, it } from 'vitest';
import { parseGrammarInput } from '../src/shared/grammar';

describe('correcteur : requêtes des fenêtres', () => {
  it('accepte une requête normale et complète les options', () => {
    expect(parseGrammarInput({ language: 'fr-FR', texts: ['Bonjour.'] })).toEqual({
      language: 'fr-FR',
      texts: ['Bonjour.'],
      picky: false,
      disabledRules: [],
      disabledCategories: [],
    });
    expect(
      parseGrammarInput({ language: 'es', texts: [], picky: true, disabledRules: ['X'] }),
    ).toMatchObject({ picky: true, disabledRules: ['X'] });
  });

  it('refuse ce qui sort des bornes', () => {
    expect(parseGrammarInput(null)).toBeNull();
    expect(parseGrammarInput({ language: '../fr', texts: [] })).toBeNull();
    expect(parseGrammarInput({ language: 'fr', texts: [1] })).toBeNull();
    expect(parseGrammarInput({ language: 'fr', texts: ['a'.repeat(2001)] })).toBeNull();
    expect(parseGrammarInput({ language: 'fr', texts: Array(2001).fill('a') })).toBeNull();
    expect(
      parseGrammarInput({ language: 'fr', texts: Array(201).fill('a'.repeat(2000)) }),
    ).toBeNull();
    expect(parseGrammarInput({ language: 'fr', texts: [], picky: 'oui' })).toBeNull();
    expect(parseGrammarInput({ language: 'fr', texts: [], disabledRules: 'X' })).toBeNull();
  });
});
