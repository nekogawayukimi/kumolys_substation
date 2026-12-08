import type { SubtitleLine, SubtitleStyle } from '@kumolys/subtitle-core';

/** Une police demandée par le script (famille + gras + italique), comme dans Aegisub. */
export interface FontUse {
  family: string;
  bold: boolean;
  italic: boolean;
  /** Styles qui la demandent (directement ou via `\r`). */
  styles: string[];
  /** Demandée par une balise `\fn`, `\b` ou `\i`. */
  viaTags: boolean;
  /** Numéros des lignes où elle sert. */
  lines: number[];
  /** Caractères affichés avec elle (sans les espaces). */
  chars: Set<number>;
}

interface State {
  family: string;
  bold: boolean;
  italic: boolean;
  style: string;
  tags: boolean;
}

const TAG = /\\(?:(fn)([^\\}]*)|(b)(\d+)|(i)([01])|(r)([^\\}]*)|(p)(\d+))/g;

export function cleanFamily(name: string): string {
  return name.trim().replace(/^@/, '');
}

function styleOf(styles: SubtitleStyle[], idOrName: string): SubtitleStyle | undefined {
  return styles.find((s) => s.id === idOrName) ?? styles.find((s) => s.name === idOrName);
}

function fromStyle(style: SubtitleStyle | undefined, fallback: string): State {
  return {
    family: cleanFamily(style?.fontName ?? 'Arial'),
    bold: style?.bold ?? false,
    italic: style?.italic ?? false,
    style: style?.name ?? fallback,
    tags: false,
  };
}

/**
 * Relève les polices utilisées par les lignes (hors commentaires) : police du style, puis
 * balises `\fn`, `\b`, `\i` et `\r` au fil du texte. Les dessins (`\p1`) ne comptent pas.
 */
export function usedFonts(project: { styles: SubtitleStyle[]; lines: SubtitleLine[] }): FontUse[] {
  const uses = new Map<string, FontUse>();
  const entry = (s: State): FontUse => {
    const key = `${s.family.toLowerCase()}|${s.bold ? 1 : 0}|${s.italic ? 1 : 0}`;
    let u = uses.get(key);
    if (!u) {
      u = {
        family: s.family,
        bold: s.bold,
        italic: s.italic,
        styles: [],
        viaTags: false,
        lines: [],
        chars: new Set(),
      };
      uses.set(key, u);
    }
    return u;
  };
  for (const line of project.lines) {
    if (line.isComment) continue;
    const base = fromStyle(styleOf(project.styles, line.styleId), line.styleId);
    let cur = { ...base };
    let drawing = false;
    const touch = (text: string) => {
      const plain = text.replace(/\\[Nnh]/g, ' ');
      if (drawing || !plain.trim()) return;
      const u = entry(cur);
      if (!u.lines.includes(line.index)) u.lines.push(line.index);
      if (cur.tags) u.viaTags = true;
      else if (!u.styles.includes(cur.style)) u.styles.push(cur.style);
      for (const ch of plain) if (ch.trim()) u.chars.add(ch.codePointAt(0)!);
    };
    const parts = line.text.split(/(\{[^}]*\})/);
    for (const part of parts) {
      if (!part.startsWith('{') || !part.endsWith('}')) {
        touch(part);
        continue;
      }
      for (const m of part.matchAll(TAG)) {
        if (m[1]) {
          const fn = cleanFamily(m[2] ?? '');
          cur = { ...cur, family: fn || base.family, tags: cur.tags || Boolean(fn) };
        } else if (m[3]) {
          const n = Number(m[4]);
          cur = { ...cur, bold: n === 1 || n >= 600, tags: true };
        } else if (m[5]) {
          cur = { ...cur, italic: m[6] === '1', tags: true };
        } else if (m[7] !== undefined) {
          const name = (m[8] ?? '').trim();
          cur = name ? { ...fromStyle(styleOf(project.styles, name), name) } : { ...base };
        } else if (m[9]) {
          drawing = Number(m[10]) > 0;
        }
      }
    }
  }
  return [...uses.values()].sort(
    (a, b) =>
      a.family.localeCompare(b.family) ||
      Number(a.bold) - Number(b.bold) ||
      Number(a.italic) - Number(b.italic),
  );
}

/** Familles demandées (sans doublon, casse d'origine), styles compris même inutilisés. */
export function requestedFamilies(project: {
  styles: SubtitleStyle[];
  lines: SubtitleLine[];
}): string[] {
  const out = new Map<string, string>();
  for (const s of project.styles)
    out.set(cleanFamily(s.fontName).toLowerCase(), cleanFamily(s.fontName));
  for (const u of usedFonts(project)) out.set(u.family.toLowerCase(), u.family);
  out.delete('');
  return [...out.values()];
}
