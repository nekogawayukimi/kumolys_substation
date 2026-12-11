// Prise en charge de `goto` pour le moteur Lua 5.1 des scripts (format Automation 4).
//
// Les scripts écrits pour LuaJIT utilisent souvent `goto continue` + `::continue::` en fin de
// boucle pour « passer à l'itération suivante ». Lua 5.1 ne connaît ni `goto` ni les étiquettes :
// on réécrit donc, avant de charger le script, ce motif (et seulement lui) en Lua 5.1 pur :
//
//   for … do            for … do
//     BODY                repeat
//     ::continue::   →      BODY            (chaque `goto continue` → `do break end`)
//   end                   until true
//                       end
//
// Si BODY contient un `break` visant la boucle d'origine, il est conservé grâce à un drapeau
// (`__kgoto_N`), testé juste après `until true`. Les autres usages de `goto` (saut arrière,
// étiquette au milieu d'un bloc, goto depuis une boucle imbriquée) ne sont pas réécrits : Lua
// signale alors l'erreur de syntaxe habituelle et le message reprend la ligne du script.
//
// Les positions des lignes sont conservées (aucune ligne ajoutée ni retirée), pour que les
// messages d'erreur pointent toujours la bonne ligne du fichier d'origine.

type TokKind = 'name' | 'kw' | 'str' | 'num' | 'op' | 'label';

interface Tok {
  kind: TokKind;
  value: string;
  start: number;
  end: number;
}

const KEYWORDS = new Set([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
]);

function longBracketLevel(src: string, i: number): number {
  // src[i] === '[' ; renvoie le niveau (nombre de '=') ou -1.
  let j = i + 1;
  let level = 0;
  while (src[j] === '=') {
    level++;
    j++;
  }
  return src[j] === '[' ? level : -1;
}

function skipLongBracket(src: string, i: number, level: number): number {
  const close = ']' + '='.repeat(level) + ']';
  const end = src.indexOf(close, i + level + 2);
  return end < 0 ? src.length : end + close.length;
}

/** Découpe un source Lua en lexèmes (commentaires et blancs ignorés). */
export function tokenizeLua(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v') {
      i++;
      continue;
    }
    if (c === '-' && src[i + 1] === '-') {
      if (src[i + 2] === '[') {
        const level = longBracketLevel(src, i + 2);
        if (level >= 0) {
          i = skipLongBracket(src, i + 2, level);
          continue;
        }
      }
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? n : nl;
      continue;
    }
    if (c === '[') {
      const level = longBracketLevel(src, i);
      if (level >= 0) {
        const end = skipLongBracket(src, i, level);
        toks.push({ kind: 'str', value: src.slice(i, end), start: i, end });
        i = end;
        continue;
      }
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      const end = Math.min(n, j + 1);
      toks.push({ kind: 'str', value: src.slice(i, end), start: i, end });
      i = end;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      toks.push({ kind: KEYWORDS.has(word) ? 'kw' : 'name', value: word, start: i, end: j });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) {
        if (
          (src[j] === 'e' || src[j] === 'E' || src[j] === 'p' || src[j] === 'P') &&
          /[+-]/.test(src[j + 1] ?? '')
        )
          j++;
        j++;
      }
      toks.push({ kind: 'num', value: src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    if (c === ':' && src[i + 1] === ':') {
      // Étiquette `::nom::` (blancs permis autour du nom).
      const m = /^::\s*([A-Za-z_][A-Za-z0-9_]*)\s*::/.exec(src.slice(i, i + 200));
      if (m) {
        toks.push({ kind: 'label', value: m[1], start: i, end: i + m[0].length });
        i += m[0].length;
        continue;
      }
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    const op =
      three === '...' ? three : ['==', '~=', '<=', '>=', '..', '::'].includes(two) ? two : c;
    toks.push({ kind: 'op', value: op, start: i, end: i + op.length });
    i += op.length;
  }
  return toks;
}

type BlockKind = 'loop' | 'repeat' | 'if' | 'function' | 'do';

interface Block {
  kind: BlockKind;
  /** Index du lexème qui ouvre le corps (le `do` d'une boucle). */
  open: number;
  close?: number;
  parent?: Block;
}

/** Associe à chaque lexème le bloc qui le contient. */
function buildBlocks(toks: Tok[]): { blockAt: (Block | undefined)[] } {
  const blockAt = new Array<Block | undefined>(toks.length);
  let current: Block | undefined;
  let pendingLoops = 0; // `while`/`for` vus dont le `do` n'est pas encore arrivé
  const pendingStack: number[] = [];
  const push = (kind: BlockKind, open: number) => {
    current = { kind, open, parent: current };
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    blockAt[k] = current;
    if (t.kind !== 'kw') continue;
    switch (t.value) {
      case 'while':
      case 'for':
        pendingLoops++;
        break;
      case 'do':
        if (pendingLoops > 0) {
          pendingLoops--;
          push('loop', k);
        } else push('do', k);
        break;
      case 'function':
        pendingStack.push(pendingLoops);
        pendingLoops = 0;
        push('function', k);
        break;
      case 'if':
        push('if', k);
        break;
      case 'repeat':
        push('repeat', k);
        break;
      case 'end':
        if (current) {
          current.close = k;
          if (current.kind === 'function') pendingLoops = pendingStack.pop() ?? 0;
          current = current.parent;
        }
        break;
      case 'until':
        if (current) {
          current.close = k;
          current = current.parent;
        }
        break;
    }
  }
  return { blockAt };
}

/** Le bloc `b` est-il `target` ou un descendant de `target` sans traverser de fonction ? Renvoie
 *  le nombre de boucles traversées (0 = directement dans target), ou -1 si hors de target. */
function loopDepthWithin(b: Block | undefined, target: Block): number {
  let depth = 0;
  for (let x = b; x; x = x.parent) {
    if (x === target) return depth;
    if (x.kind === 'function') return -1;
    if (x.kind === 'loop' || x.kind === 'repeat') depth++;
  }
  return -1;
}

/** Réécrit le motif `goto continue` des scripts LuaJIT en Lua 5.1. Renvoie le source inchangé
 *  s'il n'utilise pas d'étiquette. */
export function rewriteGotoContinue(src: string): string {
  if (!src.includes('::') || !/\bgoto\b/.test(src)) return src;
  const toks = tokenizeLua(src);
  if (!toks.some((t) => t.kind === 'label')) return src;
  const { blockAt } = buildBlocks(toks);
  const edits: { start: number; end: number; text: string }[] = [];
  let flagCounter = 0;

  for (let k = 0; k < toks.length; k++) {
    const label = toks[k];
    if (label.kind !== 'label') continue;
    const loop = blockAt[k];
    const next = toks[k + 1];
    // Seul cas pris en charge : l'étiquette est la dernière instruction du corps d'une boucle.
    if (!loop || loop.kind !== 'loop' || !next || loop.close !== k + 1) continue;
    const bodyStart = loop.open + 1;
    const bodyEnd = k; // exclu
    const gotos: number[] = [];
    const breaks: number[] = [];
    let unsupported = false;
    for (let j = bodyStart; j < bodyEnd; j++) {
      const t = toks[j];
      if (t.kind === 'kw' && t.value === 'goto' && toks[j + 1]?.value === label.value) {
        const depth = loopDepthWithin(blockAt[j], loop);
        if (depth === 0) gotos.push(j);
        else if (depth > 0) unsupported = true;
      } else if (t.kind === 'kw' && t.value === 'break') {
        if (loopDepthWithin(blockAt[j], loop) === 0) breaks.push(j);
      }
    }
    if (unsupported) continue;
    const flag = breaks.length > 0 ? `__kgoto_${++flagCounter}` : '';
    // `repeat` juste après le `do` de la boucle, sur la même ligne.
    const doTok = toks[loop.open];
    edits.push({
      start: doTok.end,
      end: doTok.end,
      text: flag ? ` local ${flag} = false repeat` : ' repeat',
    });
    for (const j of gotos) {
      edits.push({ start: toks[j].start, end: toks[j + 1].end, text: 'do break end' });
    }
    for (const j of breaks) {
      edits.push({ start: toks[j].start, end: toks[j].end, text: `do ${flag} = true break end` });
    }
    edits.push({
      start: label.start,
      end: label.end,
      text: flag ? `until true if ${flag} then break end` : 'until true',
    });
  }

  if (edits.length === 0) return src;
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}
