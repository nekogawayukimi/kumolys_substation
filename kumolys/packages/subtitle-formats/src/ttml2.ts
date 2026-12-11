// TTML2 (Timed Text Markup Language 2, W3C) — implémentation par expressions
// régulières (même esprit que ass.ts/xml.ts), sans dépendance XML externe.
// Voir docs/CAHIER_DES_CHARGES.md §8 (phase 4) et §9.
//
// Limitations connues (v1) :
// - Import : TTML1/DFXP et TTML2, éléments avec ou sans préfixe (`<tt:p>`),
//   temps « clock-time » (hh:mm:ss, hh:mm:ss.f, hh:mm:ss:ff) et « offset-time »
//   (12.5s, 450ms, 1.2m, 0.5h, 25f, 45000000t avec ttp:tickRate), `end` ou `dur`,
//   décalage `begin` d'un <body>/<div> parent. Export : clock-time hh:mm:ss.mmm.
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
import { exportHeaderComment, formatVttTime, generateId } from '@kumolys/subtitle-core';

type ParsedTtml2 = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines'>;

/** Préfixe d'espace de noms facultatif (`<tt:p>` dans certains DFXP). */
const NS = '(?:[\\w.-]+:)?';

function getSection(xml: string, tag: string): string | null {
  const match = xml.match(
    new RegExp(`<${NS}${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${NS}${tag}\\s*>`, 'i'),
  );
  return match ? match[1] : null;
}

function getElements(xml: string, tag: string): Array<{ attrs: string; inner: string }> {
  const regex = new RegExp(
    `<${NS}${tag}((?:\\s[^>]*)?)(?<!\\/)>([\\s\\S]*?)<\\/${NS}${tag}\\s*>`,
    'gi',
  );
  return Array.from(xml.matchAll(regex)).map((m) => ({ attrs: m[1], inner: m[2] }));
}

/** Comme getElements, mais pour les éléments auto-fermants (ex. `<style .../>`), sans contenu. */
function getSelfClosingElements(xml: string, tag: string): Array<{ attrs: string }> {
  const regex = new RegExp(`<${NS}${tag}((?:\\s[^>]*)?)\\/>`, 'gi');
  return Array.from(xml.matchAll(regex)).map((m) => ({ attrs: m[1] }));
}

function getAttr(attrString: string | null | undefined, name: string): string | undefined {
  if (!attrString) return undefined;
  const match = attrString.match(
    new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'),
  );
  return match ? (match[1] ?? match[2]) : undefined;
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code: string) => {
    const c = code.toLowerCase();
    if (c.startsWith('#x')) return String.fromCodePoint(parseInt(c.slice(2), 16));
    if (c.startsWith('#')) return String.fromCodePoint(parseInt(c.slice(1), 10));
    return (
      (
        { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' } as Record<
          string,
          string
        >
      )[c] ?? all
    );
  });
}

/** Paramètres de temps du document (attributs ttp: de l'élément racine <tt>). */
interface TimeBase {
  frameRate: number;
  subFrameRate: number;
  tickRate: number;
}

function timeBaseOf(content: string): TimeBase {
  const root = content.match(new RegExp(`<${NS}tt(\\s[^>]*)?>`, 'i'))?.[1] ?? '';
  const num = (name: string): number | undefined => {
    const v = Number(getAttr(root, name));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const [num1 = 0, den = 0] = (getAttr(root, 'frameRateMultiplier') ?? '')
    .trim()
    .split(/\s+/)
    .map(Number);
  const baseRate = num('frameRate');
  const frameRate = (baseRate ?? 30) * (num1 > 0 && den > 0 ? num1 / den : 1);
  const subFrameRate = num('subFrameRate') ?? 1;
  const tickRate = num('tickRate') ?? (baseRate ? frameRate * subFrameRate : 1);
  return { frameRate, subFrameRate, tickRate };
}

/**
 * Lit un temps TTML (TTML1/DFXP et TTML2) en millisecondes : « clock-time » (hh:mm:ss,
 * hh:mm:ss.fraction, hh:mm:ss:images[.sous-images]) ou « offset-time » (nombre suivi de h, m,
 * s, ms, f ou t). `null` si la valeur n'est pas reconnue.
 */
export function parseTtmlTime(value: string, base: TimeBase): number | null {
  const v = value.trim();
  const clock = v.match(/^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)(?::(\d+)(?:\.(\d+))?)?$/);
  if (clock) {
    const [, h, m, s, frames, sub] = clock;
    let seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
    if (frames !== undefined) {
      seconds += (Number(frames) + (sub ? Number(sub) / base.subFrameRate : 0)) / base.frameRate;
    }
    return Math.round(seconds * 1000);
  }
  const offset = v.match(/^(\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/);
  if (!offset) return null;
  const n = Number(offset[1]);
  const unit = offset[2];
  const seconds =
    unit === 'h'
      ? n * 3600
      : unit === 'm'
        ? n * 60
        : unit === 's'
          ? n
          : unit === 'ms'
            ? n / 1000
            : unit === 'f'
              ? n / base.frameRate
              : n / base.tickRate;
  return Math.round(seconds * 1000);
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
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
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
  const tokenRegex =
    /<(?:[\w.-]+:)?br\s*\/?>|<(?:[\w.-]+:)?span(\s[^>]*)?>|<\/(?:[\w.-]+:)?span\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(inner)) !== null) {
    result += inner.slice(lastIndex, match.index);
    lastIndex = tokenRegex.lastIndex;
    const token = match[0];
    if (/^<(?:[\w.-]+:)?br/i.test(token)) {
      result += '\\N';
    } else if (/^<(?:[\w.-]+:)?span/i.test(token)) {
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
  // Balises inconnues retirées, blancs XML ramenés à une espace, entités décodées.
  return decodeXml(
    result
      .replace(/<[^>]*>/g, '')
      .replace(/\s*\\N\s*/g, '\\N')
      .replace(/\s+/g, ' '),
  ).trim();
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

  const timeBase = timeBaseOf(content);
  const timeOf = (attrs: string, name: string): number | null => {
    const raw = getAttr(attrs, name);
    return raw === undefined ? null : parseTtmlTime(raw, timeBase);
  };
  const bodyMatch = content.match(
    new RegExp(`<${NS}body((?:\\s[^>]*)?)>([\\s\\S]*?)<\\/${NS}body\\s*>`, 'i'),
  );
  const bodySection = bodyMatch ? bodyMatch[2] : content;
  const bodyOffset = (bodyMatch && timeOf(bodyMatch[1], 'begin')) || 0;
  // Les temps d'un <p> sont relatifs au début de son <div> parent (conteneur « par »).
  const divs = getElements(bodySection, 'div');
  const blocks = (divs.length ? divs : [{ attrs: '', inner: bodySection }]).map((d) => ({
    inner: d.inner,
    offset: bodyOffset + (timeOf(d.attrs, 'begin') ?? 0),
  }));
  const lines: SubtitleLine[] = [];
  const paragraphs = blocks.flatMap((b) =>
    getElements(b.inner, 'p').map((p) => ({ ...p, offset: b.offset })),
  );
  paragraphs.forEach(({ attrs, inner, offset }, i) => {
    const begin = timeOf(attrs, 'begin');
    if (begin === null) return; // sans début reconnu : ligne ignorée
    const end = timeOf(attrs, 'end');
    const dur = timeOf(attrs, 'dur');
    const startMs = offset + begin;
    const endMs = end !== null ? offset + end : dur !== null ? startMs + dur : null;
    if (endMs === null || endMs < startMs) return;
    const styleId = getAttr(attrs, 'style')?.trim().split(/\s+/)[0] || styles[0].id;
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
    `<!-- ${escapeXml(exportHeaderComment())} -->`,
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
