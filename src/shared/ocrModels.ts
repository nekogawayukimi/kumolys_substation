/**
 * Liste des modèles OCR et choix selon la langue (logique de resolve_model_dirs de VideOCR),
 * sans accès au disque : sert au processus principal comme à l'interface (taille des modèles
 * à télécharger avant de lancer).
 */
import { PADDLE_LANG_GROUPS, SPACING_LANGUAGES, type OcrModelInfo } from './ocr';
import MODELS_JSON from '../main/ocr/models.json';

export interface ModelFile {
  id: string;
  group: OcrModelInfo['group'];
  /** Nom du fichier dans la version publiée et dans le cache. */
  file: string;
  /** Repli : chemin sous ModelScope (absent pour les dictionnaires). */
  origin?: string;
  sha256: string;
  /** Taille approximative en octets (affichage avant téléchargement). */
  size: number;
  /** Dictionnaire wordninja : fichier .gz, empreinte du texte décompressé. */
  gzip?: boolean;
}

/**
 * Liste des fichiers (models.json, lue aussi par scripts/ocr-models.mjs qui les publie) :
 * modèles PaddleOCR et dictionnaires de wordninja-enhanced (MIT ; données Leipzig Corpora
 * Collection, CC BY).
 */
export const MODELS: ModelFile[] = MODELS_JSON as ModelFile[];

export function modelById(id: string): ModelFile {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Modèle OCR inconnu : ${id}`);
  return m;
}

export interface ModelChoice {
  det: string;
  rec: string;
  /** Prétraitement de la détection selon la génération du modèle. */
  detVersion: 'v6' | 'v5' | 'v3';
}

const has = (group: readonly string[], lang: string) => group.includes(lang);

/** Modèles pour une langue (resolve_model_dirs de VideOCR). */
export function chooseModels(lang: string, server: boolean): ModelChoice {
  const v6 =
    ['ch', 'chinese_cht', 'en', 'japan'].includes(lang) ||
    (has(PADDLE_LANG_GROUPS.latin, lang) && lang !== 'pi');
  if (v6) {
    return server
      ? { det: 'det-v6-medium', rec: 'rec-v6-medium', detVersion: 'v6' }
      : { det: 'det-v6-small', rec: 'rec-v6-small', detVersion: 'v6' };
  }
  const det = lang === 'ka' ? 'det-v3-multi' : server ? 'det-v5-server' : 'det-v5-mobile';
  const detVersion = lang === 'ka' ? 'v3' : 'v5';
  let rec: string;
  if (has(PADDLE_LANG_GROUPS.latin, lang)) rec = 'rec-v5-latin';
  else if (has(PADDLE_LANG_GROUPS.arabic, lang)) rec = 'rec-v5-arabic';
  else if (has(PADDLE_LANG_GROUPS.eslav, lang)) rec = 'rec-v5-eslav';
  else if (has(PADDLE_LANG_GROUPS.cyrillic, lang)) rec = 'rec-v5-cyrillic';
  else if (has(PADDLE_LANG_GROUPS.devanagari, lang)) rec = 'rec-v5-devanagari';
  else if (['korean', 'th', 'el', 'te', 'ta'].includes(lang)) rec = `rec-v5-${lang}`;
  else if (lang === 'ka') rec = 'rec-v4-ka';
  else throw new Error(`Pas de modèle de reconnaissance pour la langue « ${lang} ».`);
  return { det, rec, detVersion };
}

/** Modèles à avoir pour lancer un travail. */
export function requiredModels(
  lang: string,
  server: boolean,
  angle: boolean,
  spacing: boolean,
): string[] {
  const c = chooseModels(lang, server);
  const ids = [c.det, c.rec];
  if (angle) ids.push('cls');
  const sp = SPACING_LANGUAGES[lang];
  if (spacing && sp) ids.push(`spacing-${sp}`);
  if (spacing && lang === 'ch') ids.push('spacing-en');
  return ids;
}
