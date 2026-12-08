/**
 * Balises de surcharge ASS du bloc de tête d'une ligne (`{\an8\pos(960,84)…}texte`), pour le
 * panneau ASS et les outils sur la vidéo (Kumolys 1.1).
 *
 * Seul le premier bloc, s'il ouvre la ligne, est lu et réécrit ; les balises qu'on ne gère pas
 * y sont conservées telles quelles, dans leur ordre. Les balises d'un `\t(…)` restent dans
 * leur `\t`.
 */

export interface Tag {
  name: string;
  /** Tout ce qui suit le nom : `(960,84)`, `64`, `&H00FF00&`… */
  args: string;
}

export interface LeadingBlock {
  tags: Tag[];
  /** Texte après le bloc de tête (avec ses éventuels autres blocs). */
  rest: string;
}

// Du plus long au plus court, pour que `\fscx` ne soit pas lu comme `\fs` + « cx ».
const NAMES = [
  'iclip',
  'alpha',
  'xbord',
  'ybord',
  'xshad',
  'yshad',
  'clip',
  'move',
  'fscx',
  'fscy',
  'bord',
  'shad',
  'blur',
  'fade',
  'pbo',
  'pos',
  'org',
  'fad',
  'frx',
  'fry',
  'frz',
  'fsp',
  'fax',
  'fay',
  '1c',
  '2c',
  '3c',
  '4c',
  '1a',
  '2a',
  '3a',
  '4a',
  'an',
  'be',
  'fr',
  'fn',
  'fs',
  'fe',
  'kf',
  'ko',
  'c',
  'a',
  'b',
  'i',
  'u',
  's',
  'k',
  'K',
  'q',
  'r',
  'p',
  't',
];

/** Lit les balises d'un contenu de bloc (sans les accolades). */
export function parseTags(inner: string): Tag[] {
  const tags: Tag[] = [];
  let i = 0;
  while (i < inner.length) {
    if (inner[i] !== '\\') {
      i++;
      continue;
    }
    i++;
    const name =
      NAMES.find((n) => inner.startsWith(n, i)) ?? /^[a-zA-Z0-9]*/.exec(inner.slice(i))?.[0] ?? '';
    i += name.length;
    let args: string;
    if (inner[i] === '(') {
      let depth = 0;
      const start = i;
      for (; i < inner.length; i++) {
        if (inner[i] === '(') depth++;
        else if (inner[i] === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      args = inner.slice(start, i);
    } else {
      const start = i;
      while (i < inner.length && inner[i] !== '\\') i++;
      args = inner.slice(start, i);
    }
    // \fn peut contenir des espaces : on garde tel quel. Les autres valeurs sont épurées.
    tags.push({ name, args: name === 'fn' ? args : args.trim() });
  }
  return tags;
}

export function parseLeading(text: string): LeadingBlock {
  if (!text.startsWith('{')) return { tags: [], rest: text };
  const end = text.indexOf('}');
  if (end < 0) return { tags: [], rest: text };
  return { tags: parseTags(text.slice(1, end)), rest: text.slice(end + 1) };
}

export function serializeLeading(block: LeadingBlock): string {
  if (block.tags.length === 0) return block.rest;
  return `{${block.tags.map((t) => `\\${t.name}${t.args}`).join('')}}${block.rest}`;
}

/** Noms équivalents (`\fr` = `\frz`, `\1c` = `\c`). */
const ALIASES: Record<string, string> = { fr: 'frz', '1c': 'c' };
const canon = (name: string) => ALIASES[name] ?? name;

export function getTag(block: LeadingBlock, name: string): string | undefined {
  const wanted = canon(name);
  for (let i = block.tags.length - 1; i >= 0; i--) {
    const tag = block.tags[i];
    if (tag && canon(tag.name) === wanted) return tag.args;
  }
  return undefined;
}

/** Pose une balise (remplace toutes ses occurrences) ; `undefined` la retire. */
export function setTag(block: LeadingBlock, name: string, args: string | undefined): LeadingBlock {
  const wanted = canon(name);
  // Balises qui s'excluent : la nouvelle prend la place de l'ancienne (\pos ↔ \move,
  // \clip ↔ \iclip, \a → \an).
  const rivals = args === undefined ? [] : (EXCLUSIVE[wanted] ?? []);
  const tags: Tag[] = [];
  let placed = false;
  for (const tag of block.tags) {
    const c = canon(tag.name);
    if (c !== wanted && !rivals.includes(c)) {
      tags.push(tag);
      continue;
    }
    if (!placed && args !== undefined) {
      tags.push({ name: wanted, args });
      placed = true;
    }
  }
  if (!placed && args !== undefined) {
    // \an en tête, comme le fait Aegisub.
    if (wanted === 'an') tags.unshift({ name: wanted, args });
    else tags.push({ name: wanted, args });
  }
  return { ...block, tags };
}

const EXCLUSIVE: Record<string, string[]> = {
  pos: ['move'],
  move: ['pos'],
  clip: ['iclip'],
  iclip: ['clip'],
  an: ['a'],
};

/** Applique une modification au bloc de tête d'un texte. */
export function editLeading(text: string, edit: (b: LeadingBlock) => LeadingBlock): string {
  return serializeLeading(edit(parseLeading(text)));
}

// ---- valeurs

export function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

export function parseArgs(args: string | undefined): number[] {
  if (!args) return [];
  return args
    .replace(/^\(|\)$/g, '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

export function parseNumber(args: string | undefined): number | undefined {
  if (args === undefined || args === '') return undefined;
  const n = Number(args);
  return Number.isFinite(n) ? n : undefined;
}

/** `&HBBGGRR&` (ASS) → `#rrggbb`. Accepte aussi `&HAABBGGRR` des styles. */
export function assColorToHex(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const m = /&H([0-9a-f]+)&?/i.exec(value);
  if (!m?.[1]) return undefined;
  const hex = m[1].padStart(6, '0').slice(-6);
  const bb = hex.slice(0, 2);
  const gg = hex.slice(2, 4);
  const rr = hex.slice(4, 6);
  return `#${rr}${gg}${bb}`.toLowerCase();
}

export function hexToAssColor(hex: string): string {
  const h = hex.replace('#', '').padStart(6, '0');
  return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase();
}

/** `&HAA&` (00 = opaque) → opacité en %. */
export function assAlphaToOpacity(value: string | undefined): number | undefined {
  const m = value ? /&H([0-9a-f]{1,2})&?/i.exec(value) : null;
  if (!m?.[1]) return undefined;
  return Math.round(((255 - parseInt(m[1], 16)) / 255) * 100);
}

export function opacityToAssAlpha(percent: number): string {
  const a = Math.round(255 - (Math.max(0, Math.min(100, percent)) / 100) * 255);
  return `&H${a.toString(16).padStart(2, '0').toUpperCase()}&`;
}

/** Couleur d'un style (`&HAABBGGRR`) → `#rrggbb`. */
export function styleColorToHex(value: string): string {
  return assColorToHex(value) ?? '#ffffff';
}

/** Position par défaut d'une ligne sans \pos, d'après l'alignement et les marges. */
export function defaultPosition(
  an: number,
  playResX: number,
  playResY: number,
  marginL: number,
  marginR: number,
  marginV: number,
): { x: number; y: number } {
  const col = (an - 1) % 3; // 0 gauche, 1 centre, 2 droite
  const row = Math.floor((an - 1) / 3); // 0 bas, 1 milieu, 2 haut
  const x = col === 0 ? marginL : col === 2 ? playResX - marginR : playResX / 2;
  const y = row === 0 ? playResY - marginV : row === 2 ? marginV : playResY / 2;
  return { x, y };
}
