// Passage du projet Substation aux lignes vues par les scripts Lua (format Automation 4) et retour.
//
// Un script voit le fichier comme une liste unique : lignes d'en-tête (`info`), styles (`style`)
// puis évènements (`dialogue`), numérotées à partir de 1. Chaque entrée garde à côté d'elle
// l'identifiant Substation de la ligne d'origine (`ids`), déplacé avec elle quand le script
// insère ou supprime des lignes : les lignes inchangées gardent ainsi leur identité et leur
// historique, et seules les lignes réellement modifiées reçoivent une entrée d'historique.

import type {
  HistoryEntry,
  ScriptInfo,
  SubtitleLine,
  SubtitleProject,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import { formatAssTime } from '@kumolys/subtitle-core';

export type LuaEntry = Record<string, unknown> & { class: string };

export interface LuaDoc {
  lines: LuaEntry[];
  /** Identifiant d'origine de chaque entrée (`false` pour une entrée créée par le script). */
  ids: (string | false)[];
  n: number;
}

/** Projet tel que transmis au script (sous-ensemble de SubtitleProject). */
export type DocSource = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines'>;

const INFO_SECTION = '[Script Info]';
const STYLE_SECTION = '[V4+ Styles]';
const EVENT_SECTION = '[Events]';

const INFO_ID = (key: string) => `info:${key}`;
const STYLE_ID = (id: string) => `style:${id}`;
const LINE_ID = (id: string) => `line:${id}`;

/** Couleur de style ASS « &HAABBGGRR » telle que les scripts la voient (avec « & » final). */
function styleColour(c: string): string {
  const m = /&H([0-9A-Fa-f]{1,8})/.exec(c);
  const hex = (m ? m[1] : '0').toUpperCase().padStart(8, '0');
  return `&H${hex}&`;
}

function fromStyleColour(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const m = /&H([0-9A-Fa-f]{1,8})/i.exec(v);
  if (m) return `&H${m[1].toUpperCase().padStart(8, '0')}`;
  const html = /#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})?/.exec(v);
  if (html) return `&H${(html[4] ?? '00') + html[3] + html[2] + html[1]}`.toUpperCase();
  return fallback;
}

function infoEntries(info: ScriptInfo): [string, string][] {
  const out: [string, string][] = [
    ['Title', info.title],
    ['ScriptType', 'v4.00+'],
    ['WrapStyle', String(info.wrapStyle)],
    ['ScaledBorderAndShadow', info.scaledBorderAndShadow ? 'yes' : 'no'],
    ['PlayResX', String(info.playResX)],
    ['PlayResY', String(info.playResY)],
  ];
  for (const [k, v] of Object.entries(info.rawExtra)) {
    if (k !== 'ScriptType') out.push([k, v]);
  }
  return out;
}

function styleRaw(s: SubtitleStyle): string {
  const b = (x: boolean) => (x ? '-1' : '0');
  return `Style: ${[
    s.name,
    s.fontName,
    s.fontSize,
    s.primaryColour,
    s.secondaryColour,
    s.outlineColour,
    s.backColour,
    b(s.bold),
    b(s.italic),
    b(s.underline),
    b(s.strikeOut),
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
  ].join(',')}`;
}

function styleEntry(s: SubtitleStyle): LuaEntry {
  return {
    class: 'style',
    section: STYLE_SECTION,
    raw: styleRaw(s),
    name: s.name,
    fontname: s.fontName,
    fontsize: s.fontSize,
    color1: styleColour(s.primaryColour),
    color2: styleColour(s.secondaryColour),
    color3: styleColour(s.outlineColour),
    color4: styleColour(s.backColour),
    bold: s.bold,
    italic: s.italic,
    underline: s.underline,
    strikeout: s.strikeOut,
    scale_x: s.scaleX,
    scale_y: s.scaleY,
    spacing: s.spacing,
    angle: s.angle,
    borderstyle: s.borderStyle,
    outline: s.outline,
    shadow: s.shadow,
    align: s.alignment,
    margin_l: s.marginL,
    margin_r: s.marginR,
    margin_t: s.marginV,
    margin_b: s.marginV,
    encoding: s.encoding,
    relative_to: 2,
  };
}

function lineEntry(l: SubtitleLine, styleName: string): LuaEntry {
  const fields = [
    l.layer,
    formatAssTime(l.startMs),
    formatAssTime(l.endMs),
    styleName,
    l.actor,
    l.marginL,
    l.marginR,
    l.marginV,
    l.effect ?? '',
    l.text,
  ];
  return {
    class: 'dialogue',
    section: EVENT_SECTION,
    raw: `${l.isComment ? 'Comment' : 'Dialogue'}: ${fields.join(',')}`,
    comment: l.isComment,
    layer: l.layer,
    start_time: l.startMs,
    end_time: l.endMs,
    style: styleName,
    actor: l.actor,
    effect: l.effect ?? '',
    margin_l: l.marginL,
    margin_r: l.marginR,
    margin_t: l.marginV,
    margin_b: l.marginV,
    text: l.text,
    extra: {},
  };
}

/** Construit la liste vue par le script. `lineIndex` donne, pour chaque ligne Substation, son
 *  numéro dans cette liste (utile pour traduire la sélection). */
export function projectToDoc(p: DocSource): { doc: LuaDoc; lineIndex: Map<string, number> } {
  const lines: LuaEntry[] = [];
  const ids: (string | false)[] = [];
  for (const [key, value] of infoEntries(p.scriptInfo)) {
    lines.push({ class: 'info', section: INFO_SECTION, raw: `${key}: ${value}`, key, value });
    ids.push(INFO_ID(key));
  }
  const styleName = new Map<string, string>();
  for (const s of p.styles) {
    styleName.set(s.id, s.name);
    lines.push(styleEntry(s));
    ids.push(STYLE_ID(s.id));
  }
  const lineIndex = new Map<string, number>();
  for (const l of p.lines) {
    lines.push(lineEntry(l, styleName.get(l.styleId) ?? l.styleId));
    ids.push(LINE_ID(l.id));
    lineIndex.set(l.id, lines.length);
  }
  return { doc: { lines, ids, n: lines.length }, lineIndex };
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const int = (v: unknown, fallback = 0): number => Math.trunc(num(v, fallback));
const str = (v: unknown, fallback = ''): string =>
  typeof v === 'string'
    ? v
    : typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : fallback;
const bool = (v: unknown): boolean => v === true || v === 1 || v === -1;

export interface DocResult {
  scriptInfo: ScriptInfo;
  styles: SubtitleStyle[];
  lines: SubtitleLine[];
  /** Numéro de la liste du script → identifiant de la ligne Substation (lignes seulement). */
  lineIdAt: Map<number, string>;
  changedLines: number;
  stylesChanged: boolean;
  infoChanged: boolean;
}

export interface DocResultOptions {
  generateId: () => string;
  author: string;
  note: string;
  now?: () => string;
}

/** Reconstruit le projet à partir de la liste renvoyée par le script. */
export function docToProject(before: DocSource, doc: LuaDoc, opts: DocResultOptions): DocResult {
  const now = opts.now ?? (() => new Date().toISOString());
  const oldLines = new Map(before.lines.map((l) => [l.id, l]));
  const oldStyles = new Map(before.styles.map((s) => [s.id, s]));
  const usedIds = new Set<string>();

  // En-tête.
  const info: ScriptInfo = {
    title: '',
    playResX: before.scriptInfo.playResX,
    playResY: before.scriptInfo.playResY,
    wrapStyle: 0,
    scaledBorderAndShadow: false,
    rawExtra: {},
  };
  let sawInfo = false;
  // Styles.
  const styles: SubtitleStyle[] = [];
  const styleIdByName = new Map<string, string>();
  // Lignes.
  const lines: SubtitleLine[] = [];
  const lineIdAt = new Map<number, string>();
  let changedLines = 0;

  for (let i = 0; i < doc.n; i++) {
    const e = doc.lines[i];
    if (!e) continue;
    const origin = doc.ids[i];
    if (e.class === 'info') {
      sawInfo = true;
      const key = str(e.key);
      const value = str(e.value);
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
        case 'ScriptType':
          break;
        default:
          if (key) info.rawExtra[key] = value;
      }
    } else if (e.class === 'style') {
      const prevId =
        typeof origin === 'string' && origin.startsWith('style:') ? origin.slice(6) : null;
      const prev = prevId ? oldStyles.get(prevId) : undefined;
      const base = prev ?? before.styles.find((s) => s.name === str(e.name));
      let id = base && !usedIds.has(`s:${base.id}`) ? base.id : opts.generateId();
      if (usedIds.has(`s:${id}`)) id = opts.generateId();
      usedIds.add(`s:${id}`);
      const style: SubtitleStyle = {
        id,
        name: str(e.name, base?.name ?? 'Default'),
        fontName: str(e.fontname, base?.fontName ?? 'Arial'),
        fontSize: num(e.fontsize, base?.fontSize ?? 48),
        primaryColour: fromStyleColour(e.color1, base?.primaryColour ?? '&H00FFFFFF'),
        secondaryColour: fromStyleColour(e.color2, base?.secondaryColour ?? '&H000000FF'),
        outlineColour: fromStyleColour(e.color3, base?.outlineColour ?? '&H00000000'),
        backColour: fromStyleColour(e.color4, base?.backColour ?? '&H00000000'),
        bold: bool(e.bold),
        italic: bool(e.italic),
        underline: bool(e.underline),
        strikeOut: bool(e.strikeout),
        scaleX: num(e.scale_x, 100),
        scaleY: num(e.scale_y, 100),
        spacing: num(e.spacing),
        angle: num(e.angle),
        borderStyle: int(e.borderstyle, 1),
        outline: num(e.outline),
        shadow: num(e.shadow),
        alignment: int(e.align, 2),
        marginL: int(e.margin_l),
        marginR: int(e.margin_r),
        marginV: int(e.margin_t),
        encoding: int(e.encoding, 1),
      };
      styles.push(style);
      if (!styleIdByName.has(style.name)) styleIdByName.set(style.name, style.id);
    } else if (e.class === 'dialogue') {
      // Résolu à la fin, quand tous les styles sont connus.
      lines.push({ __entry: e, __origin: origin, __pos: i + 1 } as unknown as SubtitleLine);
    }
  }

  const finalLines: SubtitleLine[] = lines.map((placeholder, k) => {
    const {
      __entry: e,
      __origin: origin,
      __pos: pos,
    } = placeholder as unknown as {
      __entry: LuaEntry;
      __origin: string | false;
      __pos: number;
    };
    const prevId =
      typeof origin === 'string' && origin.startsWith('line:') ? origin.slice(5) : null;
    const prev = prevId && !usedIds.has(`l:${prevId}`) ? oldLines.get(prevId) : undefined;
    const id = prev ? prev.id : opts.generateId();
    usedIds.add(`l:${id}`);
    const styleName = str(e.style, 'Default');
    const effect = str(e.effect).replace(/,/g, '');
    const next: SubtitleLine = {
      id,
      index: k + 1,
      startMs: Math.max(0, int(e.start_time)),
      endMs: Math.max(0, int(e.end_time)),
      styleId: styleIdByName.get(styleName) ?? styleName,
      actor: str(e.actor).replace(/,/g, ''),
      layer: int(e.layer),
      marginL: int(e.margin_l),
      marginR: int(e.margin_r),
      marginV: int(e.margin_t),
      text: str(e.text).replace(/\r?\n/g, '\\N'),
      isComment: bool(e.comment),
      history: prev ? prev.history : [],
      ...(effect ? { effect } : {}),
      ...(prev?.note !== undefined ? { note: prev.note } : {}),
    };
    lineIdAt.set(pos, id);
    if (!prev || lineDiffers(prev, next)) {
      changedLines++;
      if (prev) {
        const entry: HistoryEntry = {
          id: opts.generateId(),
          timestamp: now(),
          author: opts.author,
          field: 'other',
          before: snapshot(prev),
          after: snapshot(next),
          note: opts.note,
        };
        next.history = [...prev.history, entry];
      }
    }
    return next;
  });

  const stylesChanged =
    styles.length !== before.styles.length ||
    styles.some((s, i) => JSON.stringify(s) !== JSON.stringify(before.styles[i]));
  const finalInfo = sawInfo ? info : before.scriptInfo;
  const infoChanged = JSON.stringify(finalInfo) !== JSON.stringify(before.scriptInfo);
  if (lines.length !== before.lines.length) changedLines = Math.max(changedLines, 1);

  return {
    scriptInfo: finalInfo,
    styles: stylesChanged ? styles : before.styles,
    lines: finalLines,
    lineIdAt,
    changedLines,
    stylesChanged,
    infoChanged,
  };
}

function snapshot(l: SubtitleLine) {
  return {
    text: l.text,
    startMs: l.startMs,
    endMs: l.endMs,
    styleId: l.styleId,
    actor: l.actor,
    effect: l.effect ?? '',
    layer: l.layer,
    marginL: l.marginL,
    marginR: l.marginR,
    marginV: l.marginV,
    isComment: l.isComment,
  };
}

function lineDiffers(a: SubtitleLine, b: SubtitleLine): boolean {
  return JSON.stringify(snapshot(a)) !== JSON.stringify(snapshot(b));
}
