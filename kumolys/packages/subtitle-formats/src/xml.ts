// Le format « XML » du cahier des charges correspond au format USF
// (Universal Subtitle Format) — confirmé par l'utilisateur le 12/09/2026.
// Voir docs/CAHIER_DES_CHARGES.md §9.
//
// Implémentation par expressions régulières (même esprit que ass.ts), sans
// dépendance XML externe. USF étant peu profond (pas d'imbrication d'une
// balise dans une balise de même nom), cette approche reste fiable ici.
//
// Limitations connues (v1) :
// - <karaoke> et <image> ne sont pas importés : les lignes correspondantes
//   sont ignorées (pas de perte silencieuse ailleurs, mais pas de contenu
//   récupéré non plus). TODO phase 4.
// - La sémantique exacte du canal alpha USF (attributs `color`/`alpha` de
//   <fontstyle>) n'a pas pu être vérifiée sur un fichier USF réel ; la
//   conversion vers/depuis l'alpha ASS (&HAABBGGRR&, 00=opaque/FF=transparent)
//   ci-dessous est une hypothèse raisonnable à valider avant usage en
//   production.
// - Seuls <i>, <b>, <u> et <br/> sont convertis entre le sous-ensemble XHTML
//   du texte USF et les tags override ASS ({\i1}, {\b1}, {\u1}, \N). Les
//   autres tags ASS sont supprimés à l'export USF (non représentables).

import type {
  ScriptInfo,
  SubtitleLine,
  SubtitleProject,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import {
  EXPORT_HEADER_COMMENT,
  formatVttTime,
  generateId,
  parseVttTime,
} from '@kumolys/subtitle-core';

type ParsedUsf = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines'>;

function getSection(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1] : null;
}

function getElements(xml: string, tag: string): Array<{ attrs: string; inner: string }> {
  const regex = new RegExp(`<${tag}([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  return Array.from(xml.matchAll(regex)).map((m) => ({ attrs: m[1], inner: m[2] }));
}

function getSelfOrPairedAttrs(xml: string, tag: string): string | null {
  const paired = xml.match(new RegExp(`<${tag}([^>]*)>`, 'i'));
  return paired ? paired[1] : null;
}

function getAttr(attrString: string | null | undefined, name: string): string | undefined {
  if (!attrString) return undefined;
  const match = attrString.match(new RegExp(`${name}="([^"]*)"`, 'i'));
  return match ? match[1] : undefined;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Alignement : neuf points USF <-> pavé numérique ASS (1-9) -------------

const USF_ALIGNMENT_TO_ASS: Record<string, number> = {
  TopLeft: 7,
  TopCenter: 8,
  TopRight: 9,
  MiddleLeft: 4,
  MiddleCenter: 5,
  MiddleRight: 6,
  BottomLeft: 1,
  BottomCenter: 2,
  BottomRight: 3,
};

const ASS_ALIGNMENT_TO_USF: Record<number, string> = Object.fromEntries(
  Object.entries(USF_ALIGNMENT_TO_ASS).map(([name, value]) => [value, name]),
);

// --- Couleurs : #RRGGBB / #AARRGGBB (USF) <-> &HAABBGGRR& (ASS) ------------
// Voir l'avertissement sur l'alpha en tête de fichier.

function usfColorToAss(colorHex: string | undefined, alphaPercent: number | undefined): string {
  const clean = (colorHex || '#FFFFFF').replace('#', '');
  let r = 'FF';
  let g = 'FF';
  let b = 'FF';
  let a = '00';

  if (clean.length === 8) {
    a = clean.slice(0, 2);
    r = clean.slice(2, 4);
    g = clean.slice(4, 6);
    b = clean.slice(6, 8);
  } else if (clean.length === 6) {
    r = clean.slice(0, 2);
    g = clean.slice(2, 4);
    b = clean.slice(4, 6);
  }

  if (typeof alphaPercent === 'number' && !Number.isNaN(alphaPercent)) {
    const assAlphaByte = Math.round(((100 - alphaPercent) / 100) * 255);
    a = assAlphaByte.toString(16).padStart(2, '0');
  }

  return `&H${a}${b}${g}${r}&`.toUpperCase();
}

function assColorToUsf(assColor: string): { hex: string; alphaPercent: number } {
  const match = assColor.match(
    /&H([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})&/,
  );
  if (!match) return { hex: '#FFFFFF', alphaPercent: 100 };
  const [, aa, bb, gg, rr] = match;
  const alphaByte = parseInt(aa, 16);
  const alphaPercent = Math.round(100 - (alphaByte / 255) * 100);
  return { hex: `#${rr}${gg}${bb}`.toUpperCase(), alphaPercent };
}

// --- Texte : sous-ensemble XHTML (USF) <-> tags override ASS ---------------

function xhtmlToAssText(xhtml: string): string {
  return xhtml
    .replace(/<br\s*\/?>/gi, '\\N')
    .replace(/<i>/gi, '{\\i1}')
    .replace(/<\/i>/gi, '{\\i0}')
    .replace(/<b>/gi, '{\\b1}')
    .replace(/<\/b>/gi, '{\\b0}')
    .replace(/<u>/gi, '{\\u1}')
    .replace(/<\/u>/gi, '{\\u0}')
    .trim();
}

function assTextToXhtml(assText: string): string {
  return assText
    .replace(/\\N/g, '<br/>')
    .replace(/\{\\i1\}/g, '<i>')
    .replace(/\{\\i0\}/g, '</i>')
    .replace(/\{\\b1\}/g, '<b>')
    .replace(/\{\\b0\}/g, '</b>')
    .replace(/\{\\u1\}/g, '<u>')
    .replace(/\{\\u0\}/g, '</u>')
    .replace(/\{[^}]*\}/g, ''); // autres tags ASS : non représentables en USF, supprimés
}

// --- Import -----------------------------------------------------------------

export function parseUsf(content: string): ParsedUsf {
  const metadataSection = getSection(content, 'metadata') || '';
  const titleMatch = metadataSection.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : 'Untitled';

  const scriptInfo: ScriptInfo = {
    title,
    playResX: 1920,
    playResY: 1080,
    wrapStyle: 0,
    scaledBorderAndShadow: true,
    // Le <metadata> USF (auteur, langue, date, commentaire...) n'est pas
    // modélisé champ par champ : il est préservé tel quel pour ne pas perdre
    // d'information, au prix d'un accès moins structuré.
    rawExtra: { UsfMetadataRaw: metadataSection.trim() },
  };

  const stylesSection = getSection(content, 'styles') || '';
  const styles: SubtitleStyle[] = getElements(stylesSection, 'style').map(({ attrs, inner }, i) => {
    const name = getAttr(attrs, 'name') || `Style${i + 1}`;
    const fontstyleAttrs = getSelfOrPairedAttrs(inner, 'fontstyle');
    const positionAttrs = getSelfOrPairedAttrs(inner, 'position');

    const alphaRaw = getAttr(fontstyleAttrs, 'alpha');

    return {
      id: name,
      name,
      fontName: getAttr(fontstyleAttrs, 'face') || 'Arial',
      fontSize: Number(getAttr(fontstyleAttrs, 'size')) || 48,
      primaryColour: usfColorToAss(
        getAttr(fontstyleAttrs, 'color'),
        alphaRaw !== undefined ? Number(alphaRaw) : undefined,
      ),
      secondaryColour: '&H000000FF',
      outlineColour: '&H00000000',
      backColour: '&H00000000',
      bold: getAttr(fontstyleAttrs, 'weight') === 'bold',
      italic: getAttr(fontstyleAttrs, 'italic') === 'yes',
      underline: getAttr(fontstyleAttrs, 'underline') === 'yes',
      strikeOut: false,
      scaleX: 100,
      scaleY: 100,
      spacing: 0,
      angle: 0,
      borderStyle: 1,
      outline: 2,
      shadow: 0,
      alignment: USF_ALIGNMENT_TO_ASS[getAttr(positionAttrs, 'alignment') || 'BottomCenter'] ?? 2,
      marginL: Number(getAttr(positionAttrs, 'horizontal-margin')) || 20,
      marginR: Number(getAttr(positionAttrs, 'horizontal-margin')) || 20,
      marginV: Number(getAttr(positionAttrs, 'vertical-margin')) || 20,
      encoding: 1,
    };
  });

  const subtitlesSection = getSection(content, 'subtitles') || '';
  const lines: SubtitleLine[] = [];
  getElements(subtitlesSection, 'subtitle').forEach(({ attrs, inner }, i) => {
    const start = getAttr(attrs, 'start');
    const stop = getAttr(attrs, 'stop');
    if (!start || !stop) return; // duration seule (sans start/stop) non gérée en v1

    const textMatch = inner.match(/<text([^>]*)>([\s\S]*?)<\/text>/i);
    if (!textMatch) return; // <karaoke>/<image> seuls : non pris en charge en v1, ligne ignorée

    const textAttrs = textMatch[1];
    const textInner = textMatch[2];

    lines.push({
      id: generateId(),
      index: i + 1,
      startMs: parseVttTime(start),
      endMs: parseVttTime(stop),
      styleId: getAttr(textAttrs, 'style') || 'Default',
      actor: getAttr(textAttrs, 'speaker') || '',
      layer: 0,
      marginL: 0,
      marginR: 0,
      marginV: 0,
      text: xhtmlToAssText(textInner),
      isComment: false,
      history: [],
    });
  });

  return { scriptInfo, styles, lines };
}

// --- Export -------------------------------------------------------------

export function serializeUsf(project: ParsedUsf): string {
  const stylesXml = project.styles
    .map((s) => {
      const alignment = ASS_ALIGNMENT_TO_USF[s.alignment] ?? 'BottomCenter';
      const { hex, alphaPercent } = assColorToUsf(s.primaryColour);
      return [
        `    <style name="${escapeXml(s.name)}">`,
        `      <fontstyle face="${escapeXml(s.fontName)}" size="${s.fontSize}" color="${hex}" alpha="${alphaPercent}" weight="${s.bold ? 'bold' : 'normal'}" italic="${s.italic ? 'yes' : 'no'}" underline="${s.underline ? 'yes' : 'no'}"/>`,
        `      <position alignment="${alignment}" horizontal-margin="${s.marginL}" vertical-margin="${s.marginV}"/>`,
        `    </style>`,
      ].join('\n');
    })
    .join('\n');

  // Ne filtre plus elle-même les lignes en commentaire (`isComment`) — voir le commentaire
  // équivalent dans srt.ts (même changement, même raison, Ajouté 28/09/2026) : ce tri revient
  // désormais à l'appelant (`matchesExportLineFilter`), qui décide selon le choix explicite de
  // l'utilisateur à l'export plutôt que de les exclure inconditionnellement ici.
  const subtitlesXml = project.lines
    .map((l) =>
      [
        `    <subtitle start="${formatVttTime(l.startMs)}" stop="${formatVttTime(l.endMs)}">`,
        `      <text style="${escapeXml(l.styleId)}"${l.actor ? ` speaker="${escapeXml(l.actor)}"` : ''}>${assTextToXhtml(l.text)}</text>`,
        `    </subtitle>`,
      ].join('\n'),
    )
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<USFSubtitles version="1.0">',
    '  <metadata>',
    `    <title>${escapeXml(project.scriptInfo.title)}</title>`,
    `    <comment>${escapeXml(EXPORT_HEADER_COMMENT)}</comment>`,
    '  </metadata>',
    '  <styles>',
    stylesXml,
    '  </styles>',
    '  <subtitles>',
    subtitlesXml,
    '  </subtitles>',
    '</USFSubtitles>',
    '',
  ].join('\n');
}

// Alias explicites correspondant au slot de format "xml" du modèle partagé
// (SubtitleFormat = 'ass' | 'srt' | 'vtt' | 'xml' | 'ttml2').
export const parseXml = parseUsf;
export const serializeXml = serializeUsf;
