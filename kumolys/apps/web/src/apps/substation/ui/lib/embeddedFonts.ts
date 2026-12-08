// Table des polices embarquées pour le rendu ASS fidèle (JASSUB, §5.3/§5.10) — extraite de
// VideoPreview.tsx (Extrait 14/09/2026, sur demande de fiabiliser la Baguettisation) pour être
// une SOURCE UNIQUE partagée avec apps/web/src/lib/baguettisation.ts, qui en a désormais aussi
// besoin pour mesurer le texte avec la VRAIE police du style ASS plutôt qu'un repli générique du
// navigateur — voir le commentaire dans baguettisation.ts pour le détail du bug corrigé.
//
// Servies statiquement depuis `apps/web/public/fonts/` (voir `apps/web/public/fonts/LICENSES.md`
// pour la provenance/licence de chaque fichier). Clés au format attendu par JASSUB (`famille` ou
// `famille poids`, en minuscules — voir `node_modules/jassub/dist/worker/worker.js#_findAvailableFont`).
// - Kozuka Gothic Pr6N H : police par défaut des styles ASS du projet (voir
//   `packages/shared/src/constants.ts`), fournie directement par l'utilisateur. Le « H » du nom
//   signifie « Heavy » (une des graisses de la famille Kozuka Gothic Pro, comme EL/L/R/M/B/H) :
//   c'est un fichier de police à UNE SEULE graisse, déjà grasse par construction — il n'existe
//   pas de fichier « gras » distinct pour elle ici (voir `resolveEmbeddedFont` plus bas, et le
//   commentaire correspondant dans baguettisation.ts pour pourquoi c'est important).
// - Roboto : police libre (Apache-2.0), embarquée telle quelle.
// - Liberation Sans/Serif : déjà utilisées en interne par JASSUB (Liberation Sans, police de
//   repli par défaut) — ici en plus comme SUBSTITUTS pour Arial/Verdana/Times New Roman (voir
//   PROPRIETARY_FONT_SUBSTITUTES ci-dessous), polices propriétaires qu'il n'est pas possible de
//   redistribuer nous-mêmes (licence). Liberation Sans/Serif leur sont métriquement compatibles
//   (SIL OFL 1.1, projet Liberation Fonts du Fedora Project).
export const EMBEDDED_FONTS: Record<string, string> = {
  'kozuka gothic pr6n h': '/substation/fonts/KozukaGothicPr6NH.ttf',
  roboto: '/substation/fonts/Roboto-Regular.ttf',
  'roboto bold': '/substation/fonts/Roboto-Bold.ttf',
  'liberation sans bold': '/substation/fonts/LiberationSans-Bold.ttf',
  'liberation serif': '/substation/fonts/LiberationSerif-Regular.ttf',
  'liberation serif bold': '/substation/fonts/LiberationSerif-Bold.ttf',
};

// Substituts libres pour les polices propriétaires demandées (Comic Sans MS et Trebuchet MS
// n'ont pas d'équivalent libre métriquement compatible connu, donc pas d'entrée ici — elles
// restent uniquement couvertes par l'interrogation des polices locales côté JASSUB, avec repli
// sur la police par défaut de JASSUB, Liberation Sans, si absentes). Verdana n'a pas non plus de
// substitut fidèle : Liberation Sans sert d'approximation générique (même famille sans-serif).
export const PROPRIETARY_FONT_SUBSTITUTES: Record<string, string> = {
  arial: '/substation/fonts/LiberationSans-Regular.ttf',
  'arial bold': '/substation/fonts/LiberationSans-Bold.ttf',
  verdana: '/substation/fonts/LiberationSans-Regular.ttf',
  'verdana bold': '/substation/fonts/LiberationSans-Bold.ttf',
  'times new roman': '/substation/fonts/LiberationSerif-Regular.ttf',
  'times new roman bold': '/substation/fonts/LiberationSerif-Bold.ttf',
};

export interface ResolvedEmbeddedFont {
  url: string;
  /** `true` seulement si un fichier de police DÉDIÉ au gras existe pour cette famille (ex.
   * "roboto bold") — `false` si on retombe sur le même fichier que la graisse normale faute de
   * mieux (ex. "Kozuka Gothic Pr6N H", une seule graisse embarquée). Cette distinction est ce qui
   * permet à l'appelant de savoir s'il peut légitimement demander une graisse "gras" au moteur de
   * rendu (une VRAIE police en gras a été chargée) ou s'il doit au contraire mesurer avec la
   * graisse normale de CE fichier tel quel, sans la synthétiser artificiellement par-dessus. */
  isDistinctBold: boolean;
}

/** Cherche l'URL d'une police embarquée/substituable pour un `(nom de police, gras)` donné, au
 * même format de clé que JASSUB (voir plus haut) — `null` si aucune entrée ne correspond (la
 * police est alors soit un vrai système installé sur la machine, soit introuvable). */
export function resolveEmbeddedFont(fontName: string, bold: boolean): ResolvedEmbeddedFont | null {
  const base = fontName.trim().toLowerCase();
  const boldKey = `${base} bold`;
  if (bold && EMBEDDED_FONTS[boldKey])
    return { url: EMBEDDED_FONTS[boldKey], isDistinctBold: true };
  if (bold && PROPRIETARY_FONT_SUBSTITUTES[boldKey])
    return { url: PROPRIETARY_FONT_SUBSTITUTES[boldKey], isDistinctBold: true };
  if (EMBEDDED_FONTS[base]) return { url: EMBEDDED_FONTS[base], isDistinctBold: false };
  if (PROPRIETARY_FONT_SUBSTITUTES[base])
    return { url: PROPRIETARY_FONT_SUBSTITUTES[base], isDistinctBold: false };
  return null;
}

/** Police de REPLI pour les caractères japonais (kana, kanji JIS X 0208, ponctuation CJK et formes
 * pleine chasse) dans le rendu ASS stylé (JASSUB) — Ajoutée 05/10/2026, sur demande (« prendre en
 * charge les caractères japonais sur l'affichage des sous-titres sur la vidéo »). Aucune des
 * polices embarquées ci-dessus (Kozuka Gothic Pr6N H, Roboto, Liberation...) ne contient de
 * glyphes japonais : sans cette police, libass affichait des carrés (« tofu ») à la place de tout
 * texte japonais. Chargée au démarrage de JASSUB (option `fonts`, voir `VideoPreview.tsx`, et non
 * `availableFonts` qui ne charge une police que si un style la demande par son NOM) pour que
 * libass puisse y piocher le glyphe manquant quelle que soit la police du style. Sous-ensemble de
 * Noto Sans CJK JP Regular (SIL OFL 1.1), voir `apps/web/public/fonts/LICENSES.md`. */
export const CJK_FALLBACK_FONT_URL = '/substation/fonts/NotoSansJP-Regular-subset.otf';

/** Nom de famille (minuscules, format JASSUB) de la police ci-dessus, passé comme `defaultFont` à
 * JASSUB : libass ne cherche un glyphe manquant que dans la police par défaut. */
export const CJK_FALLBACK_FONT_FAMILY = 'noto sans cjk jp';
