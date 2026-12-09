import type {
  AssAttachment,
  ScriptInfo,
  SubtitleLine,
  SubtitleProject,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import {
  exportHeaderComment,
  formatAssTime,
  generateId,
  parseAssTime,
} from '@kumolys/subtitle-core';
import {
  ASS_PROJECT_SECTION,
  parseAssProjectSection,
  serializeAssProjectSection,
  type AssProjectSection,
} from './assProject.js';

type ParsedAss = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines'> &
  Pick<Partial<SubtitleProject>, 'fonts'> & {
    /** Section projet ([Aegisub Project Garbage]), voir assProject.ts. Lignes dans l'ordre du
     *  fichier : « Active Line » est un rang dans `lines` tel que rendu par parseAss. */
    project?: AssProjectSection;
  };

function splitSections(content: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current: string | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      current = sectionMatch[1];
      sections[current] = [];
      continue;
    }
    if (current) sections[current].push(line);
  }
  return sections;
}

function parseScriptInfo(lines: string[]): ScriptInfo {
  const info: ScriptInfo = {
    title: 'Untitled',
    playResX: 1920,
    playResY: 1080,
    wrapStyle: 0,
    scaledBorderAndShadow: true,
    rawExtra: {},
  };
  for (const line of lines) {
    if (line.startsWith(';')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    switch (key) {
      case 'Title':
        info.title = value;
        break;
      case 'PlayResX':
        info.playResX = Number(value) || info.playResX;
        break;
      case 'PlayResY':
        info.playResY = Number(value) || info.playResY;
        break;
      case 'WrapStyle':
        info.wrapStyle = Number(value) || 0;
        break;
      case 'ScaledBorderAndShadow':
        info.scaledBorderAndShadow = value.toLowerCase() === 'yes';
        break;
      default:
        info.rawExtra[key] = value;
    }
  }
  return info;
}

const STYLE_FORMAT_DEFAULT = [
  'Name',
  'Fontname',
  'Fontsize',
  'PrimaryColour',
  'SecondaryColour',
  'OutlineColour',
  'BackColour',
  'Bold',
  'Italic',
  'Underline',
  'StrikeOut',
  'ScaleX',
  'ScaleY',
  'Spacing',
  'Angle',
  'BorderStyle',
  'Outline',
  'Shadow',
  'Alignment',
  'MarginL',
  'MarginR',
  'MarginV',
  'Encoding',
];

function parseStyles(lines: string[]): SubtitleStyle[] {
  let format = STYLE_FORMAT_DEFAULT;
  const styles: SubtitleStyle[] = [];
  for (const line of lines) {
    if (line.startsWith('Format:')) {
      format = line
        .slice('Format:'.length)
        .split(',')
        .map((s) => s.trim());
      continue;
    }
    if (!line.startsWith('Style:')) continue;
    const values = line
      .slice('Style:'.length)
      .split(',')
      .map((s) => s.trim());
    const row: Record<string, string> = {};
    format.forEach((key, i) => {
      row[key] = values[i] ?? '';
    });
    styles.push({
      id: row.Name || `style-${styles.length + 1}`,
      name: row.Name || `Style ${styles.length + 1}`,
      fontName: row.Fontname || 'Arial',
      fontSize: Number(row.Fontsize) || 48,
      primaryColour: row.PrimaryColour || '&H00FFFFFF',
      secondaryColour: row.SecondaryColour || '&H000000FF',
      outlineColour: row.OutlineColour || '&H00000000',
      backColour: row.BackColour || '&H00000000',
      bold: row.Bold === '-1' || row.Bold === '1',
      italic: row.Italic === '-1' || row.Italic === '1',
      underline: row.Underline === '-1' || row.Underline === '1',
      strikeOut: row.StrikeOut === '-1' || row.StrikeOut === '1',
      scaleX: Number(row.ScaleX) || 100,
      scaleY: Number(row.ScaleY) || 100,
      spacing: Number(row.Spacing) || 0,
      angle: Number(row.Angle) || 0,
      borderStyle: Number(row.BorderStyle) || 1,
      outline: Number(row.Outline) || 2,
      shadow: Number(row.Shadow) || 0,
      alignment: Number(row.Alignment) || 2,
      marginL: Number(row.MarginL) || 0,
      marginR: Number(row.MarginR) || 0,
      marginV: Number(row.MarginV) || 0,
      encoding: Number(row.Encoding) || 1,
    });
  }
  return styles;
}

const EVENT_FORMAT_DEFAULT = [
  'Layer',
  'Start',
  'End',
  'Style',
  'Name',
  'MarginL',
  'MarginR',
  'MarginV',
  'Effect',
  'Text',
];

/** Une ligne d'évènement ASS (Dialogue:/Comment:) telle que lue brute, avant résolution
 * du nom de style vers un `styleId` interne (qui dépend du projet cible — voir
 * `parseAssEventLines` ci-dessous). */
export interface ParsedAssEventLine {
  layer: number;
  startMs: number;
  endMs: number;
  /** Nom du style tel qu'écrit dans le champ `Style` ASS — PAS le `styleId` interne
   * (qui peut diverger du nom après un renommage de style, voir §5.7/§9). */
  styleName: string;
  actor: string;
  marginL: number;
  marginR: number;
  marginV: number;
  effect: string;
  text: string;
  isComment: boolean;
}

/**
 * Parse une ou plusieurs lignes brutes d'évènement ASS (`Dialogue: ...` / `Comment: ...`),
 * une par ligne de texte, avec une éventuelle ligne `Format:` en tête pour un ordre de
 * champs non standard (sinon `EVENT_FORMAT_DEFAULT`). Toute autre ligne (vide, texte
 * accidentellement copié autour...) est silencieusement ignorée — tolérant par conception,
 * réutilisé à la fois pour l'import complet d'un fichier ASS (`parseEvents` ci-dessous) et
 * pour le collage Ctrl+V d'une ou plusieurs lignes copiées depuis la grille (Implémenté
 * 12/09/2026, voir §5.7).
 */
export function parseAssEventLines(
  text: string,
  defaultFormat: string[] = EVENT_FORMAT_DEFAULT,
): ParsedAssEventLine[] {
  let format = defaultFormat;
  const result: ParsedAssEventLine[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('Format:')) {
      format = line
        .slice('Format:'.length)
        .split(',')
        .map((s) => s.trim());
      continue;
    }
    const isComment = line.startsWith('Comment:');
    const isDialogue = line.startsWith('Dialogue:');
    if (!isComment && !isDialogue) continue;

    const prefixLength = (isComment ? 'Comment:' : 'Dialogue:').length;
    const rest = line.slice(prefixLength).trim();
    const textStartIndex = format.length - 1;
    const parts = rest.split(',');
    const fields = parts.slice(0, textStartIndex);
    const eventText = parts.slice(textStartIndex).join(',');

    const row: Record<string, string> = {};
    format.forEach((key, i) => {
      row[key] = i < textStartIndex ? (fields[i] ?? '') : eventText;
    });

    result.push({
      layer: Number(row.Layer) || 0,
      startMs: parseAssTime(row.Start || '0:00:00.00'),
      endMs: parseAssTime(row.End || '0:00:00.00'),
      styleName: row.Style || 'Default',
      actor: row.Name || '',
      marginL: Number(row.MarginL) || 0,
      marginR: Number(row.MarginR) || 0,
      marginV: Number(row.MarginV) || 0,
      effect: row.Effect || '',
      text: row.Text || '',
      isComment,
    });
  }
  return result;
}

function parseEvents(lines: string[]): SubtitleLine[] {
  // À l'import d'un fichier complet, les styles viennent d'être construits depuis ce même
  // fichier (voir parseStyles) avec `id === name` — utiliser le nom de style tel quel comme
  // `styleId` est donc correct ici (à la différence du collage dans un projet existant, où
  // `styleName` doit être résolu par recherche du nom parmi les styles actuels du projet).
  return parseAssEventLines(lines.join('\n')).map((e, i) => ({
    id: generateId(),
    index: i + 1,
    startMs: e.startMs,
    endMs: e.endMs,
    styleId: e.styleName,
    actor: e.actor,
    layer: e.layer,
    marginL: e.marginL,
    marginR: e.marginR,
    marginV: e.marginV,
    ...(e.effect ? { effect: e.effect } : {}),
    text: e.text,
    isComment: e.isComment,
    history: [],
  }));
}

export function parseAss(content: string): ParsedAss {
  const sections = splitSections(content);
  const scriptInfo = parseScriptInfo(sections['Script Info'] || []);
  const styles = parseStyles(sections['V4+ Styles'] || sections['V4 Styles+'] || []);
  const lines = parseEvents(sections['Events'] || []);
  const fonts = parseAttachments(sections['Fonts'] || []);
  const project = parseAssProjectSection(sections[ASS_PROJECT_SECTION] || []);
  return {
    scriptInfo,
    styles,
    lines,
    ...(fonts.length ? { fonts } : {}),
    ...(project.length ? { project } : {}),
  };
}

/** Section [Fonts] : « fontname: nom » puis les lignes de données encodées. */
function parseAttachments(lines: string[]): AssAttachment[] {
  const out: AssAttachment[] = [];
  let current: { name: string; data: string[] } | null = null;
  for (const line of lines) {
    const m = /^fontname:\s*(.+)$/i.exec(line);
    if (m) {
      if (current) out.push({ name: current.name, data: current.data.join('\n') });
      current = { name: m[1].trim(), data: [] };
    } else if (current) current.data.push(line);
  }
  if (current) out.push({ name: current.name, data: current.data.join('\n') });
  return out.filter((a) => a.data);
}

function serializeAttachments(fonts: AssAttachment[]): string {
  return ['[Fonts]', ...fonts.flatMap((f) => [`fontname: ${f.name}`, f.data])].join('\n');
}

/**
 * Encodage des pièces jointes ASS : chaque groupe de 3 octets donne 4 caractères (6 bits + 33),
 * lignes de 80 caractères ; le dernier groupe incomplet donne 2 ou 3 caractères.
 */
export function encodeAssAttachment(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes.length - i;
    const b0 = bytes[i];
    const b1 = n > 1 ? bytes[i + 1] : 0;
    const b2 = n > 2 ? bytes[i + 2] : 0;
    const c = [b0 >> 2, ((b0 & 3) << 4) | (b1 >> 4), ((b1 & 15) << 2) | (b2 >> 6), b2 & 63];
    const count = n >= 3 ? 4 : n + 1;
    for (let k = 0; k < count; k++) out += String.fromCharCode(c[k] + 33);
  }
  return out.replace(/(.{80})(?=.)/g, '$1\n');
}

export function decodeAssAttachment(data: string): Uint8Array {
  const chars = data.replace(/\s+/g, '');
  const out: number[] = [];
  for (let i = 0; i < chars.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < chars.length ? chars.charCodeAt(i + k) - 33 : -1));
    const [c0, c1, c2, c3] = c as [number, number, number, number];
    if (c1 < 0) break;
    out.push(((c0 << 2) | (c1 >> 4)) & 255);
    if (c2 >= 0) out.push((((c1 & 15) << 4) | (c2 >> 2)) & 255);
    if (c3 >= 0) out.push((((c2 & 3) << 6) | c3) & 255);
  }
  return new Uint8Array(out);
}

function boolToAss(v: boolean): string {
  return v ? '-1' : '0';
}

function serializeScriptInfo(info: ScriptInfo): string {
  const rows = [
    '[Script Info]',
    `; ${exportHeaderComment()}`,
    `Title: ${info.title}`,
    'ScriptType: v4.00+',
    `WrapStyle: ${info.wrapStyle}`,
    `ScaledBorderAndShadow: ${info.scaledBorderAndShadow ? 'yes' : 'no'}`,
    `PlayResX: ${info.playResX}`,
    `PlayResY: ${info.playResY}`,
    // « ScriptType » est déjà écrit plus haut : le reprendre de l'en-tête lu le doublait.
    ...Object.entries(info.rawExtra)
      .filter(([k]) => k.toLowerCase() !== 'scripttype')
      .map(([k, v]) => `${k}: ${v}`),
  ];
  return rows.join('\n');
}

function serializeStyles(styles: SubtitleStyle[]): string {
  const header = ['[V4+ Styles]', `Format: ${STYLE_FORMAT_DEFAULT.join(', ')}`];
  const rows = styles.map(
    (s) =>
      'Style: ' +
      [
        s.name,
        s.fontName,
        s.fontSize,
        s.primaryColour,
        s.secondaryColour,
        s.outlineColour,
        s.backColour,
        boolToAss(s.bold),
        boolToAss(s.italic),
        boolToAss(s.underline),
        boolToAss(s.strikeOut),
        s.scaleX,
        s.scaleY,
        s.spacing,
        s.angle,
        s.borderStyle,
        s.outline,
        s.shadow,
        s.alignment,
        s.marginL,
        s.marginR,
        s.marginV,
        s.encoding,
      ].join(','),
  );
  return [...header, ...rows].join('\n');
}

/**
 * Sérialise une seule ligne au format évènement ASS (`Dialogue:`/`Comment:`), avec le
 * *nom* de style à utiliser tel quel dans le champ `Style` (à résoudre par l'appelant
 * depuis `line.styleId`, qui peut diverger du nom après un renommage de style — voir
 * §5.7/§9). Réutilisé par `serializeEvents` (export complet, ci-dessous) et par le copier
 * Ctrl+C d'une ou plusieurs lignes depuis la grille (Implémenté 12/09/2026, voir §5.7).
 *
 * Les marges sont écrites sans padding par zéros (Corrigé 12/09/2026, ex. `677` plutôt
 * que `0677`, `0` plutôt que `0000`) : ce padding sur 4 chiffres (convention d'Aegisub à
 * l'export, mais pas une exigence du format ASS lui-même — n'importe quel entier y est
 * valide) alourdissait inutilement le fichier sans rien apporter.
 */
export function serializeAssEventLine(
  l: Pick<
    SubtitleLine,
    | 'layer'
    | 'startMs'
    | 'endMs'
    | 'actor'
    | 'marginL'
    | 'marginR'
    | 'marginV'
    | 'effect'
    | 'text'
    | 'isComment'
  >,
  styleName: string,
): string {
  const prefix = l.isComment ? 'Comment' : 'Dialogue';
  const fields = [
    l.layer,
    formatAssTime(l.startMs),
    formatAssTime(l.endMs),
    styleName,
    l.actor,
    l.marginL,
    l.marginR,
    l.marginV,
    (l.effect ?? '').replace(/,/g, ''),
    l.text,
  ];
  return `${prefix}: ${fields.join(',')}`;
}

function serializeEvents(lines: SubtitleLine[], styles: SubtitleStyle[]): string {
  const header = ['[Events]', `Format: ${EVENT_FORMAT_DEFAULT.join(', ')}`];
  const styleNameById = new Map(styles.map((s) => [s.id, s.name]));
  // Résout le nom de style réel (Corrigé 12/09/2026) : `l.styleId` était auparavant écrit
  // tel quel dans le champ `Style`, ce qui produisait un fichier ASS invalide (le nom ne
  // correspondant à aucune ligne `Style:`) dès qu'un style avait été renommé depuis sa
  // création, `id` et `name` pouvant diverger (voir `StyleEditModal`).
  const rows = lines.map((l) =>
    serializeAssEventLine(l, styleNameById.get(l.styleId) ?? l.styleId),
  );
  return [...header, ...rows].join('\n');
}

export function serializeAss(project: ParsedAss): string {
  return [
    serializeScriptInfo(project.scriptInfo),
    '',
    // Même place que chez Aegisub : juste après l'en-tête.
    ...(project.project?.length ? [serializeAssProjectSection(project.project), ''] : []),
    serializeStyles(project.styles),
    '',
    ...(project.fonts?.length ? [serializeAttachments(project.fonts), ''] : []),
    serializeEvents(project.lines, project.styles),
    '',
  ].join('\n');
}
