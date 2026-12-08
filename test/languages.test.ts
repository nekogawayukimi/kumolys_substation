import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES } from '@kumolys-web/apps/substation/ui/lib/language';
import {
  APP_LANGUAGES,
  effectiveLanguage,
  isLanguageChoice,
  languageOfTag,
} from '../src/shared/languages';

describe('langue de l’app', () => {
  it('propose les mêmes langues que l’éditeur', () => {
    expect(APP_LANGUAGES).toEqual(SUPPORTED_LANGUAGES);
  });
  it('reconnaît les choix valides', () => {
    expect(isLanguageChoice('system')).toBe(true);
    expect(isLanguageChoice('zh-Hant')).toBe(true);
    expect(isLanguageChoice('xx')).toBe(false);
    expect(isLanguageChoice(3)).toBe(false);
  });
  it('déduit la langue du système', () => {
    expect(languageOfTag('zh-TW')).toBe('zh-Hant');
    expect(languageOfTag('zh-CN')).toBe('zh-Hans');
    expect(languageOfTag('pt-BR')).toBe('pt');
    expect(effectiveLanguage('system', 'de-DE')).toBe('de');
    expect(effectiveLanguage('ja', 'de-DE')).toBe('ja');
  });
});
