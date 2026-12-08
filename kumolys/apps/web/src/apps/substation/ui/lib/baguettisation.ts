import { stripAssOverrideTags } from '@kumolys/subtitle-core';
import type { SubtitleStyle } from '@kumolys/subtitle-core';
import { resolveEmbeddedFont } from './embeddedFonts';

/**
 * « Baguettisation » (menu Boîte à outils, premier lien — §5.16) : reprend fidèlement le script
 * Lua Aegisub fourni par l'utilisateur (« Baguettisation », v1.5, Vardë) qui convertit un
 * dialogue à deux répliques (deux lignes séparées par \N, chacune préfixée d'un tiret "- ") en
 * tirets cadratins typographiques, puis centre le bloc des deux répliques en calculant une marge
 * gauche à partir de la largeur de la plus longue des deux lignes — un alignement par ligne (an1,
 * style "TiretsDefault") avec une marge manuelle plutôt qu'un simple alignement centré (an5), qui
 * désaligne sinon les deux tirets entre eux quand les répliques n'ont pas la même longueur.
 *
 * Ne modifie une ligne QUE si son texte commence par un tiret ("- ", une fois les tirets
 * cadratin/demi-cadratin déjà présents ramenés à un tiret simple) ET contient un second segment
 * après un \N — exactement le comportement du script d'origine (la modification y est locale à
 * une variable Lua tant que `subs[i] = line` n'est pas exécuté, ce qui n'arrive que dans ce cas).
 *
 * **Premier bug corrigé (14/09/2026, sur demande : « ne fonctionne pas, n'a jamais fonctionné
 * ici »)** : le calcul du texte/de la marge lui-même était correct, mais `measureAssTextWidthPx`
 * mesurait la largeur du texte via Canvas 2D avec la police du style ASS passée telle quelle en
 * `ctx.font` — SANS l'avoir jamais enregistrée comme police utilisable par le navigateur. Le
 * Canvas retombait donc silencieusement sur `sans-serif`, d'où une marge de centrage sans rapport
 * avec le rendu réel. Corrigé en chargeant réellement la police embarquée correspondante (voir
 * `lib/embeddedFonts.ts`, la même table que JASSUB) via l'API `FontFace` avant de mesurer.
 *
 * **Second bug corrigé (14/09/2026, sur le même chantier, après un nouveau test comparatif
 * Aegisub/ici sur une même ligne — marge gauche 677 sur Aegisub contre 583 ici, soit une largeur
 * mesurée ici environ un tiers trop large)** : une fois la vraie police chargée, le style
 * "Default" du projet (`packages/shared/src/constants.ts`) est en `bold: true`, ce qui faisait
 * demander au Canvas une police en graisse CSS 700 ("gras") — alors que la seule police
 * embarquée disponible pour "Kozuka Gothic Pr6N H" est un fichier à UNE SEULE graisse (le « H »
 * du nom signifie « Heavy », déjà une police grasse par construction ; il n'existe pas de fichier
 * distinct pour une graisse "gras" de cette police). Demander malgré tout `font-weight: 700` à
 * une police enregistrée sans variante grasse dédiée pousse le navigateur à SYNTHÉTISER un gras
 * (accentuation algorithmique du contour) PAR-DESSUS les glyphes déjà en graisse Heavy — élargit
 * nettement chaque caractère, donc la largeur mesurée. Aegisub/libass, eux, ne font pas cette
 * synthèse quand la police demandée n'a pas de variante grasse propre : ils se contentent de la
 * seule graisse disponible, inchangée. Corrigé en ne demandant `font-weight: 700` au Canvas QUE
 * lorsqu'une VRAIE police en gras, dans un fichier distinct, a été chargée (voir
 * `ResolvedEmbeddedFont.isDistinctBold` dans `lib/embeddedFonts.ts`) — sinon la graisse demandée
 * reste "normale", pour mesurer les glyphes réels de la police embarquée tels quels, sans
 * synthèse. Ne change rien pour un style non gras, ni pour une police avec une vraie variante
 * grasse embarquée (Roboto, Arial/Verdana/Times New Roman via leurs substituts), ni pour un
 * style utilisant une police totalement absente de la table embarquée (le navigateur choisit
 * alors lui-même parmi les polices système installées, avec sa propre gestion du gras —
 * comportement inchangé, non couvert par ce correctif faute de police à embarquer).
 */

const NARROW_NBSP = ' '; // espace insécable fine — typographie française des tirets de dialogue.

export interface BaguettisationTextResult {
  text: string;
  /** Le plus long des deux premiers segments (hors balises), pour la mesure de largeur. */
  longestSegment: string;
}

/** Partie « texte » de la transformation (pure, sans dépendance au DOM) — voir dialogue() dans le script Lua. */
export function computeBaguettisationText(rawText: string): BaguettisationTextResult | null {
  // Le texte contenait-il déjà la ponctuation "corrigée" (tiret cadratin + espace fine
  // insécable) ? Si oui, on y revient en fin de traitement plutôt que de laisser un espace normal.
  const alreadyCorrected = rawText.includes(`–${NARROW_NBSP}`);

  let text = rawText
    .replace(/–/g, '-') // tiret demi-cadratin -> tiret simple
    .replace(/—/g, '-') // tiret cadratin -> tiret simple
    .replace(/- /g, '- '); // "-" + espace fine insécable -> "-" + espace normale

  if (!text.startsWith('- ')) return null;

  text = text.replace(/- /g, '– '); // tiret simple + espace -> tiret demi-cadratin + espace (partout)

  const cleanTag = stripAssOverrideTags(text);
  const parts = cleanTag.split('\\N');
  if (parts.length < 2) return null;

  const longestSegment = parts[0].length >= parts[1].length ? parts[0] : parts[1];

  if (alreadyCorrected) {
    text = text.replace(/– /g, `–${NARROW_NBSP}`);
  }

  return { text, longestSegment };
}

let measureCanvas: HTMLCanvasElement | null = null;

/** Police CSS effective à utiliser pour une mesure, résolue par `ensureFontLoadedForMeasurement`/
 * `preloadFontsForMeasurement` — voir `measureAssTextWidthPx`. */
export interface ResolvedMeasurementFont {
  family: string;
  /** `false` empêche `measureAssTextWidthPx` de demander une graisse "gras" au Canvas même si
   * `style.bold` est vrai — utilisé quand la police chargée n'a pas de variante grasse dédiée
   * (voir le second bug corrigé, commentaire d'en-tête). */
  useBoldWeight: boolean;
}

// Familles CSS déjà enregistrées via `FontFace` dans CETTE page (cache mémoire, `document.fonts`
// n'expose pas de façon fiable un moyen de tester "déjà ajoutée" avant navigateurs très récents,
// voir `document.fonts.check` qui teste une taille précise plutôt qu'une famille) — évite de
// recharger/re-décoder le même fichier de police à chaque appel de `measureAssTextWidthPx`.
const registeredFontFamilies = new Set<string>();

/**
 * Enregistre la police embarquée correspondant à un `(nom de police ASS, gras)` comme police
 * CSS utilisable par le Canvas/DOM de cette page, via l'API `FontFace` — jamais fait ailleurs
 * dans l'appli avant le premier correctif (voir le commentaire d'en-tête). Renvoie la police CSS
 * effective à utiliser (voir `ResolvedMeasurementFont`) : soit celle, tout neuf, de la police
 * embarquée chargée avec succès (avec `useBoldWeight` reflétant si une VRAIE variante grasse a
 * été chargée — voir le second bug corrigé), soit le nom de police ASS d'origine tel quel si
 * aucune police embarquée ne correspond (le navigateur tentera alors de la trouver lui-même
 * parmi les polices installées sur la machine, avec sa propre gestion du gras, inchangée).
 */
async function ensureFontLoadedForMeasurement(
  fontName: string,
  bold: boolean,
): Promise<ResolvedMeasurementFont> {
  const resolved = resolveEmbeddedFont(fontName, bold);
  if (!resolved) return { family: fontName, useBoldWeight: bold };

  const cssFamily = `ms-measure-${fontName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}${resolved.isDistinctBold ? '-bold' : ''}`;
  if (!registeredFontFamilies.has(cssFamily)) {
    try {
      const face = new FontFace(cssFamily, `url(${resolved.url})`);
      await face.load();
      document.fonts.add(face);
      registeredFontFamilies.add(cssFamily);
    } catch (err) {
      console.warn(
        '[Baguettisation] Police embarquée introuvable pour la mesure, repli sur le nom de police tel quel :',
        fontName,
        err,
      );
      return { family: fontName, useBoldWeight: bold };
    }
  }
  return { family: cssFamily, useBoldWeight: resolved.isDistinctBold };
}

/**
 * Précharge, pour un ensemble de styles ASS, les polices embarquées nécessaires à une mesure
 * fidèle (voir `ensureFontLoadedForMeasurement` ci-dessus) — à appeler UNE FOIS avant une boucle
 * d'appels à `measureAssTextWidthPx` (par exemple pour toutes les lignes sélectionnées de la
 * Baguettisation), plutôt que de charger/attendre une police par ligne. Renvoie une table
 * `clé (voir buildFontCacheKey) -> police résolue` à passer telle quelle à `measureAssTextWidthPx`.
 */
export async function preloadFontsForMeasurement(
  styles: SubtitleStyle[],
): Promise<Record<string, ResolvedMeasurementFont>> {
  const distinct = new Map<string, { fontName: string; bold: boolean }>();
  for (const s of styles) {
    distinct.set(buildFontCacheKey(s.fontName, s.bold), { fontName: s.fontName, bold: s.bold });
  }
  const entries = await Promise.all(
    Array.from(distinct.entries()).map(
      async ([key, { fontName, bold }]) =>
        [key, await ensureFontLoadedForMeasurement(fontName, bold)] as const,
    ),
  );
  return Object.fromEntries(entries);
}

export function buildFontCacheKey(fontName: string, bold: boolean): string {
  return `${fontName.trim().toLowerCase()}::${bold ? 'b' : 'r'}`;
}

/**
 * Mesure (px, espace du script PlayResX/Y) de la largeur de rendu d'un texte dans la police d'un
 * style ASS, via Canvas 2D `measureText` — équivalent client de `aegisub.text_extents`. Prend en
 * `resolvedFont` le résultat de `preloadFontsForMeasurement`/`ensureFontLoadedForMeasurement`
 * pour la police EFFECTIVEMENT enregistrée et la graisse à demander — sans ça, `ctx.font` ne
 * peut désigner qu'une police déjà connue du navigateur, et demanderait `style.bold` telle
 * quelle même quand ça déclenche une synthèse de gras erronée (voir le second bug corrigé dans
 * le commentaire d'en-tête). Reste une approximation (métriques de police, crénage) tant que le
 * rendu ASS fidèle (libass-wasm, JASSUB, voir §5.3) n'expose pas lui-même de mesure de texte,
 * mais correspond désormais à la VRAIE police et à sa VRAIE graisse plutôt qu'à un repli
 * générique ou à une graisse synthétisée à tort.
 */
export function measureAssTextWidthPx(
  text: string,
  style: SubtitleStyle,
  resolvedFont?: ResolvedMeasurementFont,
): number {
  if (!text) return 0;
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return 0;
  const useBold = resolvedFont ? resolvedFont.useBoldWeight : style.bold;
  const weight = useBold ? '700 ' : '400 ';
  const italic = style.italic ? 'italic ' : '';
  const family = resolvedFont?.family ?? style.fontName;
  ctx.font = `${italic}${weight}${style.fontSize}px "${family}", "${style.fontName}", sans-serif`;
  const base = ctx.measureText(text).width;
  const spacing = style.spacing * Math.max(text.length - 1, 0);
  return (base + spacing) * ((style.scaleX || 100) / 100);
}

/** Nom du style dédié aux répliques baguettisées — doit être en alignement an1 (voir script d'origine). */
export const TIRETS_STYLE_NAME = 'TiretsDefault';

/**
 * Construit le style "TiretsDefault" s'il n'existe pas encore dans le projet : le script Lua
 * d'origine suppose qu'il a été créé à la main au préalable (« Le Default - Dialogue doit être en
 * an1 ! ») ; ici, on le crée automatiquement par clonage du style de la ligne d'origine (mêmes
 * police/couleurs/bordure — seul l'alignement change), pour que la fonctionnalité marche sans
 * étape de préparation manuelle. Retourne le style existant tel quel s'il est déjà présent
 * (comparaison insensible à la casse sur le nom, comme le nom de style ASS lui-même).
 */
export function ensureTiretsStyle(
  styles: SubtitleStyle[],
  baseStyle: SubtitleStyle,
  newId: string,
): { style: SubtitleStyle; styles: SubtitleStyle[] } {
  const existing = styles.find((s) => s.name.toLowerCase() === TIRETS_STYLE_NAME.toLowerCase());
  if (existing) return { style: existing, styles };
  const created: SubtitleStyle = { ...baseStyle, id: newId, name: TIRETS_STYLE_NAME, alignment: 1 };
  return { style: created, styles: [...styles, created] };
}
