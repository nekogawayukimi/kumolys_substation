// Expressions régulières du module `re` des scripts Lua (format Automation 4).
//
// Les scripts écrivent des expressions au format boost::regex (syntaxe Perl). On les exécute avec
// le moteur JavaScript après quelques traductions (\A, \z, \Z, classes POSIX), avec les réglages
// par défaut de boost : `^`/`$` en début/fin de ligne et `.` qui reconnaît le saut de ligne.
// Lua compte en octets UTF-8 alors que JavaScript compte en unités UTF-16 : les positions sont
// converties dans les deux sens.

export const RE_FLAGS = {
  ICASE: 1,
  NOSUB: 2,
  COLLATE: 4,
  NEWLINE_ALT: 8,
  NO_MOD_M: 16,
  NO_MOD_S: 32,
  MOD_X: 64,
  NO_EMPTY_SUBEXPRESSIONS: 128,
} as const;

const POSIX: Record<string, string> = {
  alpha: '\\p{L}',
  digit: '0-9',
  alnum: '\\p{L}\\p{N}',
  upper: '\\p{Lu}',
  lower: '\\p{Ll}',
  space: '\\s',
  blank: ' \\t',
  punct: '\\p{P}\\p{S}',
  xdigit: '0-9A-Fa-f',
  cntrl: '\\p{Cc}',
  print: '\\P{C}',
  graph: '\\p{L}\\p{M}\\p{N}\\p{P}\\p{S}',
  word: '\\w',
};

function stripExtended(pattern: string): string {
  // Mode « x » : blancs et commentaires # ignorés hors classes de caractères.
  let out = '';
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      out += c + (pattern[i + 1] ?? '');
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      continue;
    }
    if (/\s/.test(c)) continue;
    if (c === '#') {
      while (i < pattern.length && pattern[i] !== '\n') i++;
      continue;
    }
    out += c;
  }
  return out;
}

function translate(pattern: string, flags: number): string {
  let p = flags & RE_FLAGS.MOD_X ? stripExtended(pattern) : pattern;
  p = p.replace(/\[:(\w+):\]/g, (m, name: string) => POSIX[name] ?? m);
  p = p.replace(/(\\\\)|\\A|\\z|\\Z/g, (m, esc: string | undefined) => {
    if (esc) return esc;
    if (m === '\\A') return '(?<![\\s\\S])';
    if (m === '\\z') return '(?![\\s\\S])';
    return '(?=\\n?(?![\\s\\S]))';
  });
  return p;
}

const cache = new Map<string, RegExp>();

export function compileRegex(pattern: string, flags: number): RegExp {
  const key = `${flags}:${pattern}`;
  let re = cache.get(key);
  if (!re) {
    let f = 'dgu';
    if (flags & RE_FLAGS.ICASE) f += 'i';
    if (!(flags & RE_FLAGS.NO_MOD_M)) f += 'm';
    if (!(flags & RE_FLAGS.NO_MOD_S)) f += 's';
    re = new RegExp(translate(pattern, flags), f);
    if (cache.size > 200) cache.clear();
    cache.set(key, re);
  }
  re.lastIndex = 0;
  return re;
}

/** Message d'erreur si l'expression est invalide, sinon null. */
export function checkRegex(pattern: string, flags: number): string | null {
  try {
    compileRegex(pattern, flags);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Table de correspondance UTF-16 → octets UTF-8 pour une chaîne. */
class ByteMap {
  /** bytes[i] = nombre d'octets UTF-8 avant l'unité UTF-16 i (taille length + 1). */
  private bytes: number[];
  constructor(private s: string) {
    this.bytes = new Array<number>(s.length + 1);
    let b = 0;
    for (let i = 0; i < s.length; i++) {
      this.bytes[i] = b;
      const c = s.charCodeAt(i);
      if (c < 0x80) b += 1;
      else if (c < 0x800) b += 2;
      else if (c >= 0xd800 && c <= 0xdbff) {
        // Paire de substitution : 4 octets, comptés sur la première unité.
        this.bytes[i + 1] = b + 4;
        b += 4;
        i++;
        continue;
      } else b += 3;
    }
    this.bytes[s.length] = b;
  }
  toByte(i: number): number {
    return this.bytes[i];
  }
  /** Première unité UTF-16 dont la position en octets est >= byte. */
  toIndex(byte: number): number {
    let lo = 0;
    let hi = this.s.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.bytes[mid] < byte) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

/** Première correspondance à partir de l'octet `start` (0 = début). Renvoie [premier, dernier]
 *  en octets, à partir de 1 et inclusifs (dernier = premier - 1 pour une correspondance vide). */
export function regexSearch(
  pattern: string,
  flags: number,
  str: string,
  start: number,
): [number, number] | null {
  const re = compileRegex(pattern, flags);
  const map = new ByteMap(str);
  re.lastIndex = map.toIndex(start);
  const m = re.exec(str);
  if (!m) return null;
  const first = map.toByte(m.index) + 1;
  const last = map.toByte(m.index + m[0].length);
  return [first, last];
}

/** Correspondance et groupes à partir de l'octet `start`. Comme l'original, la liste s'arrête au
 *  premier groupe qui n'a pas participé. */
export function regexMatch(
  pattern: string,
  flags: number,
  str: string,
  start: number,
): [number, number][] | null {
  const re = compileRegex(pattern, flags);
  const map = new ByteMap(str);
  re.lastIndex = map.toIndex(start);
  const m = re.exec(str);
  if (!m) return null;
  const out: [number, number][] = [];
  const indices = m.indices ?? [];
  for (let i = 0; i < m.length; i++) {
    const g = indices[i];
    if (!g) break;
    out.push([map.toByte(g[0]) + 1, map.toByte(g[1])]);
  }
  return out;
}

/** Remplacement façon boost (`$&`, `$1`, `${1}`, `\1`), au plus `max` fois. */
export function regexReplace(
  pattern: string,
  flags: number,
  repl: string,
  str: string,
  max: number,
): string {
  const re = compileRegex(pattern, flags);
  let count = 0;
  return str.replace(re, (...args: unknown[]) => {
    const match = args[0] as string;
    if (count >= max) return match;
    count++;
    const groups = args.slice(1, -2) as (string | undefined)[];
    const offset = args[args.length - 2] as number;
    return repl.replace(/\$(\d+)|\$\{(\d+)\}|\\(\d)|\$&|\$`|\$'|\$\$|\\\\/g, (tok, a, b, c) => {
      if (tok === '$&') return match;
      if (tok === '$$') return '$';
      if (tok === '\\\\') return '\\';
      if (tok === '$`') return str.slice(0, offset);
      if (tok === "$'") return str.slice(offset + match.length);
      const n = Number(a ?? b ?? c);
      if (n === 0) return match;
      return groups[n - 1] ?? '';
    });
  });
}

/** Changement de casse Unicode du module `unicode`. */
export function unicodeCase(kind: string, s: string): string {
  if (kind === 'upper') return s.toUpperCase();
  if (kind === 'lower') return s.toLowerCase();
  return s.toLowerCase();
}
