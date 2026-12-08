import type { HistoryEntry, SubtitleLine } from './types.js';

export type MergeTextMode = 'keepFirst' | 'concatenateAll';

/**
 * Identifiant globalement unique (crypto.randomUUID quand disponible — navigateur ou Node ≥19
 * — repli sinon). Exporté (pas seulement interne à ce fichier) : les parseurs de
 * packages/subtitle-formats (import ASS/SRT/VTT/XML/TTML2) doivent eux aussi générer des ids de
 * ligne globalement uniques plutôt que des ids dérivés de la position dans le fichier
 * (ex. "line-1") — `lines.id` est la clé primaire globale de la table `lines` en base (voir
 * apps/server/src/db/migrate.ts), pas seulement unique au sein d'un projet : deux imports
 * généraient auparavant les mêmes ids et la création du second projet échouait en base avec une
 * erreur de clé dupliquée (Corrigé 13/09/2026).
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function newHistoryEntry(partial: Omit<HistoryEntry, 'id' | 'timestamp'>): HistoryEntry {
  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    ...partial,
  };
}

/**
 * Fusionne plusieurs lignes en une seule.
 * - mode "keepFirst" : garde le texte de la première ligne (par ordre chronologique).
 * - mode "concatenateAll" : concatène les textes de toutes les lignes sélectionnées.
 * Les bornes temporelles résultantes vont du début de la première ligne à la fin de la dernière.
 * L'historique de toutes les lignes sources est fusionné (concaténation chronologique) sur la
 * ligne résultante, avec une entrée supplémentaire décrivant la fusion elle-même.
 */
export function mergeLines(
  lines: SubtitleLine[],
  mode: MergeTextMode,
  author: string,
): SubtitleLine {
  if (lines.length === 0) throw new Error('mergeLines: aucune ligne à fusionner');
  const ordered = [...lines].sort((a, b) => a.startMs - b.startMs);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];

  const text = mode === 'keepFirst' ? first.text : ordered.map((l) => l.text).join('\\N');

  const mergedHistory = ordered
    .flatMap((l) => l.history)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  const mergeEntry = newHistoryEntry({
    author,
    field: 'merge',
    before: ordered.map((l) => ({ id: l.id, index: l.index, text: l.text })),
    after: { text },
    note: `Fusion de ${ordered.length} lignes (mode: ${mode})`,
  });

  return {
    ...first,
    startMs: first.startMs,
    endMs: last.endMs,
    text,
    history: [...mergedHistory, mergeEntry],
  };
}

/**
 * Duplique une ligne. La copie ne reprend PAS l'historique de la ligne source :
 * elle démarre avec un historique contenant uniquement une entrée de traçabilité
 * ("dupliquée depuis la ligne #N").
 */
export function duplicateLine(line: SubtitleLine, author: string): SubtitleLine {
  const entry = newHistoryEntry({
    author,
    field: 'other',
    before: null,
    after: null,
    note: `Dupliquée depuis la ligne #${line.index}`,
  });
  return {
    ...line,
    id: generateId(),
    history: [entry],
  };
}

/**
 * Crée une ligne vierge positionnée juste avant ou après une ligne de référence
 * (reprend son style/acteur/calque/marges, créneau par défaut de 2s accolé à la
 * référence). Sans référence (fichier vide), la ligne part de 0ms. Utilisée pour
 * le clic droit "ajouter une ligne avant/après" et pour "Entrée en fin de fichier"
 * dans l'éditeur de ligne (§5.11/§5.12 façon Aegisub).
 */
export function createBlankLine(
  reference: SubtitleLine | null,
  defaultStyleId: string,
  author: string,
  position: 'before' | 'after' = 'after',
): SubtitleLine {
  const DEFAULT_DURATION_MS = 2000;
  let startMs: number;
  let endMs: number;
  if (reference) {
    if (position === 'after') {
      startMs = reference.endMs;
      endMs = reference.endMs + DEFAULT_DURATION_MS;
    } else {
      endMs = reference.startMs;
      startMs = Math.max(0, reference.startMs - DEFAULT_DURATION_MS);
    }
  } else {
    startMs = 0;
    endMs = DEFAULT_DURATION_MS;
  }
  const entry = newHistoryEntry({
    author,
    field: 'other',
    before: null,
    after: null,
    note: 'Ligne créée',
  });
  return {
    id: generateId(),
    index: 0,
    startMs,
    endMs,
    styleId: reference?.styleId ?? defaultStyleId,
    actor: reference?.actor ?? '',
    layer: reference?.layer ?? 0,
    marginL: reference?.marginL ?? 0,
    marginR: reference?.marginR ?? 0,
    marginV: reference?.marginV ?? 0,
    text: '',
    isComment: false,
    history: [entry],
  };
}

/** Recalcule la numérotation d'affichage par ordre chronologique de début. */
export function renumberLines(lines: SubtitleLine[]): SubtitleLine[] {
  return [...lines]
    .sort((a, b) => a.startMs - b.startMs)
    .map((line, i) => ({ ...line, index: i + 1 }));
}
