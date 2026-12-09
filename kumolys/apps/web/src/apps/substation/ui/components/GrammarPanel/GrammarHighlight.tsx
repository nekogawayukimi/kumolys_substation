import type { ReactNode } from 'react';
import type { GrammarIssue } from '../../lib/grammar';
import './grammar.css';

/**
 * Texte brut d'une ligne avec les parties signalées soulignées par couleur (rouge orthographe,
 * vert grammaire, orange typographie, bleu style). Sert au calque sous le champ de « Ligne en
 * cours » et à la colonne Texte de la grille.
 */
export function GrammarHighlight({ text, issues }: { text: string; issues: GrammarIssue[] }) {
  const sorted = issues
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => a.issue.start - b.issue.start);
  const parts: ReactNode[] = [];
  let pos = 0;
  for (const { issue, index } of sorted) {
    if (issue.start < pos) continue;
    if (issue.start > pos) parts.push(text.slice(pos, issue.start));
    parts.push(
      <span key={index} className={`ms-gr-u ms-gr-u--${issue.kind}`} data-gr-issue={index}>
        {text.slice(issue.start, issue.end)}
      </span>,
    );
    pos = issue.end;
  }
  if (pos < text.length) parts.push(text.slice(pos));
  return <>{parts}</>;
}

/** Pastilles de comptes par famille (colonne « Corr. » de la grille, en-tête des panneaux). */
export function GrammarCounts({ issues }: { issues: GrammarIssue[] }) {
  const counts = { spelling: 0, grammar: 0, typography: 0, style: 0 };
  for (const i of issues) counts[i.kind] += 1;
  return (
    <span className="ms-gr-dots">
      {(Object.keys(counts) as (keyof typeof counts)[])
        .filter((k) => counts[k] > 0)
        .map((k) => (
          <i key={k} className={`ms-gr-dot ms-gr-dot--${k}`}>
            {counts[k]}
          </i>
        ))}
    </span>
  );
}
