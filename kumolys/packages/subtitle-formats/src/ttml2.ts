// TTML2 (Timed Text Markup Language 2, W3C) — implémentation par expressions
// régulières (même esprit que ass.ts/xml.ts), sans dépendance XML externe.
// Voir docs/CAHIER_DES_CHARGES.md §8 (phase 4) et §9.
//
// Limitations connues (v1) :
// - Timecodes "clock-time" uniquement (hh:mm:ss.mmm), en import comme en
//   export — le format ticks/frames de TTML2 n'est pas pris en charge à
//   l'import (lignes ignorées si begin/end absents ou non reconnus).
// - Pas de <region> nommées : l'alignement (textAlign/displayAlign, dérivé
//   de \an façon ASS) est porté en attribut tts: directement sur chaque
//   <style>, ce qui reste valide TTML2 (les attributs de style peuvent être
//   spécifiés sur les éléments de <styling> comme sur le contenu).
// - Seuls gras/italique/souligné/barré et les sauts de ligne sont convertis
//   entre <span>/<br/> TTML2 et les tags override ASS ({\b1} etc.) ; les
//   autres tags ASS (position, couleur inline, karaoké...) sont supprimés à
//   l'export (non représentables en TTML2 sans profil de styling avancé).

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

type ParsedTtml2 = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines'>;

function getSection(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1] : null;
}

function getElements(xml: string, tag: string): Array<{ attrs: string; inner: string }> {
  const regex = new RegExp(`<${tag}([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  return Array.from(xml.matchAll(regex)).map((m) => ({ attrs: m[1], inner: m[2] }));
}

/** Comme getElements, mais pour les éléments auto-fermants (ex. `<style .../>`), sans contenu. */
function getSelfClosingElements(xml: string, tag: string): Array<{ attrs: string }> {
  const regex = new RegExp(`<${tag}([^>]*)\\/>`, 'gi');
  return Array.from(xml.matchAll(regex)).map((m) => ({ attrs: m[1] }));
}

function getAttr(attrString: string | null | undefined, name: string): string | undefined {
  if (!attrString) return undefined;
  const match = attrString.match(new RegExp(`(?:^|[\\s:])${name}="([^"]*)"`, 'i'));
  return match ? match[1] : undefined;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Alignement : \an ASS (1-9, pavé numérique) <-> textAlign/displayAlign TTML2 ---

const AN_TO_ALIGN: Record<number, { textAlign: string; displayAlign: string }> = {
  7: { textAlign: 'start', displayAlign: 'before' },
  8: { textAlign: 'center', displayAlign: 'before' },
  9: { textAlign: 'end', displayAlign: 'before' },
  4: { textAlign: 'start', displayAlign: 'center' },
  5: { textAlign: 'center', displayAlign: 'center' },
  6: { textAlign: 'end', displayAlign: 'center' },
  1: { textAlign: 'start', displayAlign: 'after' },
  2: { textAlign: 'center', displayAlign: 'after' },
  3: { textAlign: 'end', displayAlign: 'after' },
};

function alignToAn(textAlign: string | undefined, displayAlign: string | undefined): number {
  const ta = textAlign === 'left' ? 'start' : textAlign === 'right' ? 'end' : textAlign || 'center';
  const da = displayAlign || 'after';
  const match = Object.entries(AN_TO_ALIGN).find(
    ([, v]) => v.textAlign === ta && v.displayAlign === da,
  );
  return match ? Number(match[0]) : 2;
}

// --- Couleurs : &HAABBGGRR& (ASS) <-> rgba(r,g,b,a) (TTML2) ----------------

function assColorToRgba(assColor: string): string {
  const match = assColor.match(
    /&H([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})&/,
  );
  if (!match) return 'rgba(255,255,255,1)';
  const [, aa, bb, gg, rr] = match;
  const alpha = Math.round((1 - parseInt(aa, 16) / 255) * 100) / 100;
  return `rgba(${parseInt(rr, 16)},${parseInt(gg, 16)},${parseInt(bb, 16)},${alpha})`;
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  white: [255, 255, 255],
  black: [0, 0, 0],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
};

function rgbaToAssColor(css: string | undefined): string {
  if (!css) return '&H00FFFFFF&';
  const trimmed = css.trim().toLowerCase();
  const rgbaMatch = trimmed.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/,
  );
  if (rgbaMatch) {
    const [, r, g, b, a] = rgbaMatch;
    const alphaByte = Math.round((1 - (a !== undefined ? Number(a) : 1)) * 255);
    return `&H${alphaByte.toString(16).padStart(2, '0')}${Number(b).toString(16).padStart(2, '0')}${Number(g).toString(16).padStart(2, '0')}${Number(r).toString(16).padStart(2, '0')}&`.toUpperCase();
  }
  const hexMatch = trimmed.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (hexMatch) {
    const [, rgb, alphaHex] = hexMatch;
    const r = rgb.slice(0, 2);
    const g = rgb.slice(2, 4);
    const b = rgb.slice(4, 6);
    const alphaByte = alphaHex ? 255 - parseInt(alphaHex, 16) : 0;
    return `&H${alphaByte.toString(16).padStart(2, '0')}${b}${g}${r}&`.toUpperCase();
  }
  const named = NAMED_COLORS[trimmed];
  if (named) {
    const [r, g, b] = named;
    return `&H00${b.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${r.toString(16).padStart(2, '0')}&`.toUpperCase();
  }
  return '&H00FFFFFF&';
}

// --- Texte : <span>/<br/> TTML2 <-> tags override ASS -----------------------

function assTextToTtmlSpan(assText: string): string {
  return assText
    .replace(/\\N|\\n/g, '<br/>')
    .replace(/\{\\i1\}/g, '<span tts:fontStyle="italic">')
    .replace(/\{\\i0\}/g, '</span>')
    .replace(/\{\\b1\}/g, '<span tts:fontWeight="bold">')
    .replace(/\{\\b0\}/g, '</span>')
    .replace(/\{\\u1\}/g, '<span tts:textDecoration="underline">')
    .replace(/\{\\u0\}/g, '</span>')
    .replace(/\{\\s1\}/g, '<span tts:textDecoration="lineThrough">')
    .replace(/\{\\s0\}/g, '</span>')
    .replace(/\{[^}]*\}/g, '') // autres tags ASS : non représentables en TTML2 v1, supprimés
    .trim();
}

function ttmlSpanToAssText(inner: string): string {
  // Scanner à pile : contrairement à un simple enchaînement de replace(), ceci referme
  // chaque <span> avec le tag ASS correspondant à son ouverture ({\\i0} pour {\\i1}, etc.),
  // même quand plusieurs spans de types différents se suivent ou s'imbriquent.
  const closeStack: string[] = [];
  let result = '';
  let lastIndex = 0;
  const tokenRegex = /<br\s*\/?>|<span([^>]*)>|<\/span>/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(inner)) !== null) {
    result += inner.slice(lastIndex, match.index);
    lastIndex = tokenRegex.lastIndex;
    const token = match[0];
    if (/^<br/i.test(token)) {
      result += '\\N';
    } else if (/^<span/i.test(token)) {
      const attrs = match[1] || '';
      if (/fontStyle="italic"/i.test(attrs)) {
        result += '{\\i1}';
        closeStack.push('{\\i0}');
      } else if (/fontWeight="bold"/i.test(attrs)) {
        result += '{\\b1}';
        closeStack.push('{\\b0}');
      } else if (/textDecoration="lineThrough"/i.test(attrs)) {
        result += '{\\s1}';
        closeStack.push('{\\s0}');
      } else if (/textDecoration="underline"/i.test(attrs)) {
        result += '{\\u1}';
        closeStack.push('{\\u0}');
      } else {
        closeStack.push('');
      }
    } else {
      result += closeStack.pop() || '';
    }
  }
  result += inner.slice(lastIndex);
  return result.trim();
}

// --- Import -------------------------------------------------------------

export function parseTtml2(content: string): ParsedTtml2 {
  const headSection = getSection(content, 'head') || '';
  const metadataSection = getSection(headSection, 'metadata') || '';
  const titleMatch = metadataSection.match(/<ttm:title[^>]*>([\s\S]*?)<\/ttm:title>/i);
  const title = titleMatch ? titleMatch[1].trim() : 'Untitled';

  const scriptInfo: ScriptInfo = {
    title,
    playResX: 1920,
    playResY: 1080,
    wrapStyle: 0,
    scaledBorderAndShadow: true,
    rawExtra: {},
  };

  const stylingSection = getSection(headSection, 'styling') || '';
  const styleEntries = getSelfClosingElements(stylingSection, 'style');
  const styles: SubtitleStyle[] = styleEntries.map(({ attrs }, i) => {
    const id = getAttr(attrs, 'id') || `Style${i + 1}`;
    const fontSizeRaw = getAttr(attrs, 'fontSize') || '';
    const fontSize = parseInt(fontSizeRaw, 10) || 40;
    const textAlign = getAttr(attrs, 'textAlign');
    const displayAlign = getAttr(attrs, 'displayAlign');
    const decoration = (getAttr(attrs, 'textDecoration') || '').toLowerCase();
    return {
      id,
      name: id,
      fontName: getAttr(attrs, 'fontFamily') || 'Arial',
      fontSize,
      primaryColour: rgbaToAssColor(getAttr(attrs, 'color')),
      secondaryColour: '&H000000FF',
      outlineColour: '&H00000000',
      backColour: '&H00000000',
      bold: getAttr(attrs, 'fontWeight') === 'bold',
      italic: getAttr(attrs, 'fontStyle') === 'italic',
      underline: decoration.includes('underline'),
      strikeOut: decoration.includes('linethrough'),
      scaleX: 100,
      scaleY: 100,
      spacing: 0,
      angle: 0,
      borderStyle: 1,
      outline: 2,
      shadow: 0,
      alignment: alignToAn(textAlign, displayAlign),
      marginL: 20,
      marginR: 20,
      marginV: 20,
      encoding: 1,
    };
  });
  if (styles.length === 0) {
    styles.push({
      id: 'Default',
      name: 'Default',
      fontName: 'Arial',
      fontSize: 40,
      primaryColour: '&H00FFFFFF&',
      secondaryColour: '&H000000FF',
      outlineColour: '&H00000000',
      backColour: '&H00000000',
      bold: false,
      italic: false,
      underline: false,
      strikeOut: false,
      scaleX: 100,
      scaleY: 100,
      spacing: 0,
      angle: 0,
      borderStyle: 1,
      outline: 2,
      shadow: 0,
      alignment: 2,
      marginL: 20,
      marginR: 20,
      marginV: 20,
      encoding: 1,
    });
  }

  const bodySection = getSection(content, 'body') || content;
  const lines: SubtitleLine[] = [];
  getElements(bodySection, 'p').forEach(({ attrs, inner }, i) => {
    const beginRaw = getAttr(attrs, 'begin');
    const endRaw = getAttr(attrs, 'end');
    if (!beginRaw || !endRaw) return; // formats ticks/frames ou "dur" seule : non gérés en v1
    let startMs: number;
    let endMs: number;
    try {
      startMs = parseVttTime(beginRaw);
      endMs = parseVttTime(endRaw);
    } catch {
      return; // timecode non reconnu (ticks/frames) : ligne ignorée en v1
    }
    const styleId = getAttr(attrs, 'style') || styles[0].id;
    lines.push({
      id: generateId(),
      index: i + 1,
      startMs,
      endMs,
      styleId: styles.some((s) => s.id === styleId) ? styleId : styles[0].id,
      actor: '',
      layer: 0,
      marginL: 0,
      marginR: 0,
      marginV: 0,
      text: ttmlSpanToAssText(inner),
      isComment: false,
      history: [],
    });
  });

  return { scriptInfo, styles, lines };
}

// --- Export -------------------------------------------------------------

export function serializeTtml2(project: ParsedTtml2): string {
  const stylingXml = project.styles
    .map((s) => {
      const align = AN_TO_ALIGN[s.alignment] ?? AN_TO_ALIGN[2];
      const decorations =
        [s.underline ? 'underline' : '', s.strikeOut ? 'lineThrough' : '']
          .filter(Boolean)
          .join(' ') || 'none';
      return (
        `      <style xml:id="${escapeXml(s.id)}" tts:fontFamily="${escapeXml(s.fontName)}" tts:fontSize="${s.fontSize}px" ` +
        `tts:color="${assColorToRgba(s.primaryColour)}" tts:fontWeight="${s.bold ? 'bold' : 'normal'}" ` +
        `tts:fontStyle="${s.italic ? 'italic' : 'normal'}" tts:textDecoration="${decorations}" ` +
        `tts:textAlign="${align.textAlign}" tts:displayAlign="${align.displayAlign}"/>`
      );
    })
    .join('\n');

  // Ne filtre plus elle-même les lignes en commentaire (`isComment`) — voir le commentaire
  // équivalent dans srt.ts (même changement, même raison, Ajouté 28/09/2026) : ce tri revient
  // désormais à l'appelant (`matchesExportLineFilter`), qui décide selon le choix explicite de
  // l'utilisateur à l'export plutôt que de les exclure inconditionnellement ici.
  const bodyXml = project.lines
    .map(
      (l) =>
        `      <p xml:id="${escapeXml(l.id)}" begin="${formatVttTime(l.startMs)}" end="${formatVttTime(l.endMs)}" style="${escapeXml(l.styleId)}">${assTextToTtmlSpan(l.text)}</p>`,
    )
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- ${escapeXml(EXPORT_HEADER_COMMENT)} -->`,
    '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xml:lang="fr">',
    '  <head>',
    '    <metadata>',
    `      <ttm:title>${escapeXml(project.scriptInfo.title)}</ttm:title>`,
    '    </metadata>',
    '    <styling>',
    stylingXml,
    '    </styling>',
    '  </head>',
    '  <body>',
    '    <div>',
    bodyXml,
    '    </div>',
    '  </body>',
    '</tt>',
    '',
  ].join('\n');
}
