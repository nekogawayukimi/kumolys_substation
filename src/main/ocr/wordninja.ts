/**
 * Ajout des espaces manquants : portage de wordninja-enhanced (github.com/timminator/
 * wordninja-enhanced, MIT), utilisé par VideOCR pour le post-traitement. Les dictionnaires
 * (listes de mots par fréquence, Leipzig Corpora Collection, CC BY) sont téléchargés à la
 * demande comme les modèles.
 */

const NO_SPACE_BEFORE = [
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
  '%',
  "'",
  '’',
  's',
  '»',
  '›',
  '-',
];
const NO_SPACE_AFTER = ['(', '[', '{', '«', '‹', '¡', '¿', '-', '$', '€', '£'];

const isDigit = (c: string | undefined) => c !== undefined && /\p{Nd}/u.test(c);
const isSpace = (s: string) => s.length > 0 && /^\s+$/u.test(s);

export class SpacingModel {
  private readonly cost = new Map<string, number>();
  private readonly maxWord: number;
  private readonly noBefore: Set<string>;
  private readonly noAfter: Set<string>;

  /** `words` : un mot par ligne (ou séparés par des blancs), du plus fréquent au moins fréquent. */
  constructor(
    words: string,
    readonly language: string,
  ) {
    const list = words.split(/\s+/u).filter(Boolean);
    const logN = Math.log(list.length);
    let max = 0;
    list.forEach((w, i) => {
      if (!this.cost.has(w)) this.cost.set(w, Math.log((i + 1) * logN));
      max = Math.max(max, [...w].length);
    });
    this.maxWord = max;
    this.noBefore = new Set(NO_SPACE_BEFORE);
    this.noAfter = new Set(NO_SPACE_AFTER);
    if (language === 'de') {
      for (const c of ['%', '-']) this.noBefore.delete(c);
      for (const c of ['-', '$', '€', '£']) this.noAfter.delete(c);
    } else if (language === 'fr') {
      for (const c of [':', ';', '!', '?', '»', '%']) this.noBefore.delete(c);
      this.noAfter.delete('«');
    } else if (language === 'es') {
      this.noBefore.delete('%');
    }
  }

  split(s: string): string[] {
    const parts = s.split(/(\s+)/u);
    const out: string[] = [];
    for (const p of parts) {
      if (!p) continue;
      if (isSpace(p)) out.push(p);
      else out.push(...this.splitWord(p));
    }
    return out;
  }

  private splitWord(word: string): string[] {
    const s = [...word];
    const cost: number[] = [0];
    const best = (i: number): [number, number] => {
      let minCost = Infinity;
      let bestK = 0;
      const from = Math.max(0, i - this.maxWord);
      for (let k = 0; k < i - from; k++) {
        const c = cost[i - k - 1]!;
        const piece = s
          .slice(i - k - 1, i)
          .join('')
          .toLowerCase();
        let wc = this.cost.get(piece);
        if (wc === undefined) wc = k === 0 ? 25 : Infinity;
        if (c + wc < minCost) {
          minCost = c + wc;
          bestK = k + 1;
        }
      }
      return [minCost, bestK];
    };
    for (let i = 1; i <= s.length; i++) cost.push(best(i)[0]);
    const out: string[] = [];
    let i = s.length;
    while (i > 0) {
      const k = Math.max(1, best(i)[1]);
      const piece = s.slice(i - k, i).join('');
      let fresh = true;
      if (piece !== "'" && out.length) {
        const last = out.at(-1)!;
        if (last === "'s" || (isDigit(s[i - 1]) && isDigit([...last][0]))) {
          out[out.length - 1] = piece + last;
          fresh = false;
        }
      }
      if (fresh) out.push(piece);
      i -= k;
    }
    return out.reverse();
  }

  /** Recoupe le texte en mots et remet les espaces selon les règles typographiques. */
  rejoin(text: string): string {
    return text
      .split('\n')
      .map((line) => this.rejoinLine(line))
      .join('\n');
  }

  private rejoinLine(text: string): string {
    const tokens = this.split(text);
    let out = '';
    let inQuotes = false;
    tokens.forEach((token, i) => {
      const opening = token === '"' && !inQuotes;
      out += token;
      if (token === '"') inQuotes = !inQuotes;
      if (i < tokens.length - 1) {
        const next = tokens[i + 1]!;
        let space = true;
        if (opening) space = false;
        else if (next === '"' && inQuotes) space = false;
        else if (this.noAfter.has(token) || this.noBefore.has(next)) space = false;
        else if (isSpace(token) || isSpace(next)) space = false;
        if (space) out += ' ';
      }
    });
    return out;
  }
}

/** Chinois : n'applique le modèle qu'aux passages qui ne sont pas des caractères chinois. */
export function rejoinNonChinese(text: string, model: SpacingModel): string {
  let out = '';
  let segment = '';
  for (const ch of text) {
    if (ch >= '一' && ch <= '鿿') {
      if (segment) out += model.rejoin(segment);
      segment = '';
      out += ch;
    } else segment += ch;
  }
  if (segment) out += model.rejoin(segment);
  return out;
}
