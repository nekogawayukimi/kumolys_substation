/**
 * Commandes de lignes de la grille, façon Aegisub (menu du clic droit, Ctrl+C/X/V,
 * Ctrl+Maj+V…). Fonctions pures : elles reçoivent toutes les lignes du projet et rendent
 * les nouvelles lignes, que l'appelant passe à `updateLines` (fusion à trois de la
 * co-édition : seules les lignes réellement changées sont envoyées aux autres).
 */
import type {
  FrameRate,
  HistoryEntry,
  HistoryField,
  SubtitleLine,
  SubtitleStyle,
} from '@kumolys/subtitle-core';
import { frameToMs, msToFrame, renumberLines } from '@kumolys/subtitle-core';
import { parseAssEventLines, serializeAssEventLine } from '@kumolys/subtitle-formats';
import { generateId } from './ids';

function entry(
  author: string,
  field: HistoryField,
  before: unknown,
  after: unknown,
  note: string,
): HistoryEntry {
  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    author,
    field,
    before,
    after,
    note,
  };
}

/** Lignes sélectionnées, dans l'ordre chronologique (ordre de la grille). */
export function selectedInOrder(lines: SubtitleLine[], ids: readonly string[]): SubtitleLine[] {
  const set = new Set(ids);
  return renumberLines(lines).filter((l) => set.has(l.id));
}

// ---------------------------------------------------------------------------------------------
// Presse-papiers (lignes `Dialogue:`/`Comment:` d'ASS, compatibles avec Aegisub)

/** Texte du presse-papiers : des lignes ASS brutes, collables dans Aegisub ou un fichier .ass. */
export function linesToAss(lines: SubtitleLine[], styles: SubtitleStyle[]): string {
  const nameById = new Map(styles.map((s) => [s.id, s.name]));
  return lines
    .map((l) => serializeAssEventLine(l, nameById.get(l.styleId) ?? l.styleId))
    .join('\n');
}

/** Lignes neuves lues dans un texte ASS (vide si le texte n'en contient aucune). */
export function assToLines(
  text: string,
  styles: SubtitleStyle[],
  author: string,
  note: string,
): SubtitleLine[] {
  return parseAssEventLines(text).map((e) => ({
    id: generateId(),
    index: 0,
    startMs: e.startMs,
    endMs: e.endMs,
    styleId: styles.find((s) => s.name === e.styleName)?.id ?? styles[0]?.id ?? e.styleName,
    actor: e.actor,
    layer: e.layer,
    marginL: e.marginL,
    marginR: e.marginR,
    marginV: e.marginV,
    ...(e.effect ? { effect: e.effect } : {}),
    text: e.text,
    isComment: e.isComment,
    history: [entry(author, 'other', null, null, note)],
  }));
}

/** Champs de « Coller par-dessus » (même liste et même ordre que dans Aegisub). */
export const PASTE_OVER_FIELDS = [
  'isComment',
  'layer',
  'startMs',
  'endMs',
  'styleId',
  'actor',
  'marginL',
  'marginR',
  'marginV',
  'effect',
  'text',
] as const;
export type PasteOverField = (typeof PASTE_OVER_FIELDS)[number];

const FIELD_HISTORY: Record<PasteOverField, HistoryField> = {
  isComment: 'comment',
  layer: 'layer',
  startMs: 'timing',
  endMs: 'timing',
  styleId: 'style',
  actor: 'actor',
  marginL: 'margins',
  marginR: 'margins',
  marginV: 'margins',
  effect: 'effect',
  text: 'text',
};

/**
 * Coller par-dessus : la 1re ligne collée remplace les champs choisis de la 1re ligne
 * sélectionnée, la 2e de la 2e… (comme Aegisub, à partir de la première ligne sélectionnée
 * et sur les lignes suivantes quand la sélection est plus courte que le collage).
 */
export function pasteOver(
  lines: SubtitleLine[],
  selectedIds: readonly string[],
  pasted: SubtitleLine[],
  fields: ReadonlySet<PasteOverField>,
  author: string,
  note: string,
): { lines: SubtitleLine[]; changedIds: string[] } {
  const ordered = renumberLines(lines);
  const selected = selectedInOrder(lines, selectedIds);
  let targets = selected;
  if (selected.length < pasted.length && selected[0]) {
    const start = ordered.findIndex((l) => l.id === selected[0].id);
    targets = ordered.slice(start, start + pasted.length);
  }
  const changes = new Map<string, SubtitleLine>();
  targets.slice(0, pasted.length).forEach((target, i) => {
    const src = pasted[i];
    const next: SubtitleLine = { ...target };
    const history: HistoryEntry[] = [];
    for (const f of PASTE_OVER_FIELDS) {
      if (!fields.has(f)) continue;
      const before = target[f] ?? '';
      const after = src[f] ?? '';
      if (before === after) continue;
      (next as unknown as Record<string, unknown>)[f] = src[f];
      history.push(entry(author, FIELD_HISTORY[f], { [f]: before }, { [f]: after }, note));
    }
    if (next.endMs < next.startMs) next.endMs = next.startMs;
    if (history.length === 0) return;
    if (!next.effect) delete next.effect;
    next.history = [...target.history, ...history];
    changes.set(target.id, next);
  });
  return {
    lines: renumberLines(lines.map((l) => changes.get(l.id) ?? l)),
    changedIds: [...changes.keys()],
  };
}

// ---------------------------------------------------------------------------------------------
// Insertion, scission, échange, jonction

/** Ligne vierge de 2 s qui commence à l'image affichée (Aegisub « Insérer au temps vidéo »). */
export function blankAtVideoTime(
  reference: SubtitleLine | null,
  styleId: string,
  currentMs: number,
  frameRate: FrameRate,
  author: string,
  note: string,
): SubtitleLine {
  const frame = msToFrame(currentMs, frameRate);
  const startMs = frameToMs(frame, frameRate);
  return {
    id: generateId(),
    index: 0,
    startMs,
    endMs: startMs + 2000,
    styleId: reference?.styleId ?? styleId,
    actor: reference?.actor ?? '',
    layer: reference?.layer ?? 0,
    marginL: 0,
    marginR: 0,
    marginV: 0,
    text: '',
    isComment: false,
    history: [entry(author, 'other', null, null, note)],
  };
}

/**
 * Scinder avant / après l'image en cours (Aegisub Ctrl+D / Ctrl+Maj+D) : chaque ligne
 * sélectionnée est coupée en deux à l'image affichée ; la copie reprend le même texte.
 * Si l'image n'est pas dans la ligne, la copie ne dure que cette image.
 */
export function splitAtFrame(
  lines: SubtitleLine[],
  selectedIds: readonly string[],
  currentMs: number,
  frameRate: FrameRate,
  side: 'before' | 'after',
  author: string,
  note: string,
): { lines: SubtitleLine[]; newIds: string[] } {
  const cur = msToFrame(currentMs, frameRate);
  const set = new Set(selectedIds);
  const result: SubtitleLine[] = [];
  const newIds: string[] = [];
  for (const line of lines) {
    if (!set.has(line.id)) {
      result.push(line);
      continue;
    }
    const startFrame = msToFrame(line.startMs, frameRate);
    const endFrame = msToFrame(line.endMs, frameRate); // image qui suit la dernière affichée
    const copy: SubtitleLine = {
      ...line,
      id: generateId(),
      history: [entry(author, 'other', null, null, note)],
    };
    let original = line;
    if (cur < startFrame || cur >= endFrame) {
      copy.startMs = frameToMs(cur, frameRate);
      copy.endMs = frameToMs(cur + 1, frameRate);
    } else {
      const cut = side === 'before' ? cur : cur + 1;
      const cutMs = frameToMs(cut, frameRate);
      if (cutMs > line.startMs && cutMs < line.endMs) {
        original = {
          ...line,
          endMs: cutMs,
          history: [
            ...line.history,
            entry(author, 'timing', { endMs: line.endMs }, { endMs: cutMs }, note),
          ],
        };
        copy.startMs = cutMs;
      } else {
        copy.startMs = frameToMs(cur, frameRate);
        copy.endMs = frameToMs(cur + 1, frameRate);
      }
    }
    result.push(original, copy);
    newIds.push(copy.id);
  }
  return { lines: renumberLines(result), newIds };
}

/**
 * Échanger les deux lignes : la grille étant rangée par heure de début, chaque ligne prend
 * les temps de l'autre (elles changent donc de place, comme dans Aegisub).
 */
export function swapTwo(
  lines: SubtitleLine[],
  ids: readonly string[],
  author: string,
  note: string,
): SubtitleLine[] {
  if (ids.length !== 2) return lines;
  const [a, b] = ids.map((id) => lines.find((l) => l.id === id));
  if (!a || !b) return lines;
  const timed = (l: SubtitleLine, o: SubtitleLine): SubtitleLine => ({
    ...l,
    startMs: o.startMs,
    endMs: o.endMs,
    history: [
      ...l.history,
      entry(
        author,
        'timing',
        { startMs: l.startMs, endMs: l.endMs },
        { startMs: o.startMs, endMs: o.endMs },
        note,
      ),
    ],
  });
  const na = timed(a, b);
  const nb = timed(b, a);
  return renumberLines(lines.map((l) => (l.id === a.id ? na : l.id === b.id ? nb : l)));
}

/** Joindre en karaoké (Aegisub) : `{\kNN}` devant chaque morceau, NN = durée en centièmes. */
export function joinAsKaraoke(
  selected: SubtitleLine[],
  author: string,
  note: string,
): SubtitleLine | null {
  const ordered = [...selected].sort((a, b) => a.startMs - b.startMs);
  const first = ordered[0];
  if (!first || ordered.length < 2) return null;
  const k = (l: SubtitleLine) => `{\\k${Math.round((l.endMs - l.startMs) / 10)}}${l.text}`;
  const text = ordered.map(k).join('');
  const endMs = Math.max(...ordered.map((l) => l.endMs));
  return {
    ...first,
    endMs,
    text,
    history: [
      ...ordered.flatMap((l) => l.history).sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
      entry(
        author,
        'merge',
        ordered.map((l) => ({ id: l.id, index: l.index, text: l.text })),
        { text },
        note,
      ),
    ],
  };
}

/**
 * Rendre les temps continus (Aegisub) : « début » = chaque ligne commence à la fin de la
 * précédente ; « fin » = chaque ligne finit au début de la suivante. Avec une seule ligne
 * sélectionnée, la ligne d'à côté sert de voisine.
 */
export function makeContinuous(
  lines: SubtitleLine[],
  selectedIds: readonly string[],
  which: 'start' | 'end',
  author: string,
  note: string,
): SubtitleLine[] {
  const ordered = renumberLines(lines);
  const sel = new Set(selectedIds);
  const changes = new Map<string, SubtitleLine>();
  const current = (l: SubtitleLine) => changes.get(l.id) ?? l;
  for (let i = 1; i < ordered.length; i++) {
    const prev = current(ordered[i - 1]);
    const cur = current(ordered[i]);
    const prevSel = sel.has(prev.id);
    const curSel = sel.has(cur.id);
    if (which === 'start' && curSel && (sel.size === 1 || prevSel)) {
      if (cur.startMs === prev.endMs || prev.endMs >= cur.endMs) continue;
      changes.set(cur.id, {
        ...cur,
        startMs: prev.endMs,
        history: [
          ...cur.history,
          entry(author, 'timing', { startMs: cur.startMs }, { startMs: prev.endMs }, note),
        ],
      });
    } else if (which === 'end' && prevSel && (curSel || sel.size === 1)) {
      if (prev.endMs === cur.startMs || cur.startMs <= prev.startMs) continue;
      changes.set(prev.id, {
        ...prev,
        endMs: cur.startMs,
        history: [
          ...prev.history,
          entry(author, 'timing', { endMs: prev.endMs }, { endMs: cur.startMs }, note),
        ],
      });
    }
  }
  return renumberLines(lines.map((l) => changes.get(l.id) ?? l));
}

const TRIM_START = /^(?: |\t|\\[nNh])+/;
const TRIM_END = /(?: |\t|\\[nNh])+$/;
const trimText = (t: string) => t.replace(TRIM_START, '').replace(TRIM_END, '');

/**
 * Recombiner les lignes (Aegisub) : défait un découpage « 1, 1+2, 2 » en « 1, 2 » en
 * retirant des lignes les morceaux de texte déjà portés par leurs voisines et en
 * élargissant les temps en conséquence.
 */
export function recombine(
  lines: SubtitleLine[],
  selectedIds: readonly string[],
  author: string,
  note: string,
): { lines: SubtitleLine[]; keptIds: string[] } {
  const sel = selectedInOrder(lines, selectedIds).map((l) => ({
    orig: l,
    text: trimText(l.text),
    startMs: l.startMs,
    endMs: l.endMs,
    deleted: false,
  }));
  if (sel.length < 2) return { lines, keptIds: [...selectedIds] };
  type W = (typeof sel)[number];
  const expand = (src: W, dst: W) => {
    dst.startMs = Math.min(dst.startMs, src.startMs);
    dst.endMs = Math.max(dst.endMs, src.endMs);
  };
  const checkStart = (d1: W, d2: W) => {
    if (d2.text !== '' && d1.text.startsWith(d2.text)) {
      d1.text = trimText(d1.text.slice(d2.text.length));
      expand(d1, d2);
      return true;
    }
    return false;
  };
  const checkEnd = (d1: W, d2: W) => {
    if (d2.text !== '' && d1.text.endsWith(d2.text)) {
      d1.text = trimText(d1.text.slice(0, d1.text.length - d2.text.length));
      expand(d1, d2);
      return true;
    }
    return false;
  };
  const last = sel.length - 1;
  for (let cur = 0; cur < last; cur++) {
    const d1 = sel[cur];
    let j = cur + 1;
    if (d1.text === sel[j].text) {
      expand(d1, sel[j]);
      d1.deleted = true;
      continue;
    }
    if (d1.text === '') {
      d1.deleted = true;
      continue;
    }
    if (j === last && sel[j].text === '') {
      sel[j].deleted = true;
      continue;
    }
    while (j <= last && checkStart(sel[j], d1)) j++;
    while (j <= last && checkEnd(sel[j], d1)) j++;
    while (j <= last && checkEnd(d1, sel[j])) j++;
    while (j <= last && checkStart(d1, sel[j])) j++;
  }
  const byId = new Map(sel.map((w) => [w.orig.id, w]));
  const result: SubtitleLine[] = [];
  for (const l of lines) {
    const w = byId.get(l.id);
    if (!w) {
      result.push(l);
      continue;
    }
    if (w.deleted) continue;
    if (w.text === l.text && w.startMs === l.startMs && w.endMs === l.endMs) {
      result.push(l);
      continue;
    }
    result.push({
      ...l,
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      history: [
        ...l.history,
        entry(
          author,
          'other',
          { text: l.text, startMs: l.startMs, endMs: l.endMs },
          { text: w.text, startMs: w.startMs, endMs: w.endMs },
          note,
        ),
      ],
    });
  }
  return {
    lines: renumberLines(result),
    keptIds: sel.filter((w) => !w.deleted).map((w) => w.orig.id),
  };
}
