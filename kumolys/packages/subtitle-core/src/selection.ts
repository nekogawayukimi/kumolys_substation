import type { SubtitleLine } from './types.js';

export type TextMatchOperator = 'contains' | 'notContains' | 'equals' | 'notEquals';

export interface LineFilter {
  field: 'style' | 'actor' | 'text';
  operator: TextMatchOperator;
  value: string;
  /** Nécessaire pour filtrer par nom de style plutôt que par id. */
  styleNameResolver?: (styleId: string) => string;
}

function matchesOperator(fieldValue: string, operator: TextMatchOperator, needle: string): boolean {
  const haystack = fieldValue.toLowerCase();
  const term = needle.toLowerCase();
  switch (operator) {
    case 'contains':
      return haystack.includes(term);
    case 'notContains':
      return !haystack.includes(term);
    case 'equals':
      return haystack === term;
    case 'notEquals':
      return haystack !== term;
  }
}

/** Sélectionne les lignes correspondant à TOUS les filtres fournis (ET logique). */
export function filterLines(lines: SubtitleLine[], filters: LineFilter[]): SubtitleLine[] {
  if (filters.length === 0) return lines;
  return lines.filter((line) =>
    filters.every((f) => {
      const fieldValue =
        f.field === 'style'
          ? f.styleNameResolver
            ? f.styleNameResolver(line.styleId)
            : line.styleId
          : f.field === 'actor'
            ? line.actor
            : line.text;
      return matchesOperator(fieldValue, f.operator, f.value);
    }),
  );
}
