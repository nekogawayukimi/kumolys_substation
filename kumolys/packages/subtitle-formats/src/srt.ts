import type { SubtitleLine } from '@kumolys/subtitle-core';
import { formatSrtTime, generateId, parseSrtTime } from '@kumolys/subtitle-core';

function assTextToPlain(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\h/g, ' ');
}

export function parseSrt(content: string): SubtitleLine[] {
  const blocks = content
    .replace(/\r\n/g, '\n')
    .split(/\n\n+/)
    .filter((b) => b.trim());
  const lines: SubtitleLine[] = [];
  let index = 0;
  for (const block of blocks) {
    const blockLines = block.split('\n').filter((l) => l.trim().length > 0);
    if (blockLines.length < 2) continue;
    const timeLineIndex = blockLines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) continue;
    const [startRaw, endRaw] = blockLines[timeLineIndex].split('-->').map((s) => s.trim());
    const text = blockLines.slice(timeLineIndex + 1).join('\\N');
    index += 1;
    lines.push({
      id: generateId(),
      index,
      startMs: parseSrtTime(startRaw),
      endMs: parseSrtTime(endRaw.split(' ')[0]),
      styleId: 'Default',
      actor: '',
      layer: 0,
      marginL: 0,
      marginR: 0,
      marginV: 0,
      text,
      isComment: false,
      history: [],
    });
  }
  return lines;
}

// NOTE: le format SRT n'a pas de syntaxe de commentaire standard — aucun en-tête
// "Généré par Moetomo SubStation 1.1.5 - Édition Himawari" n'est donc injecté ici. Voir
// docs/CAHIER_DES_CHARGES.md §9 pour la décision à trancher sur ce point.
//
// Ne filtre PLUS elle-même les lignes en commentaire (`isComment`) depuis l'ajout du filtre de
// lignes à l'export (§5.2, Ajouté 28/09/2026, sur demande) : ce tri revient désormais entièrement
// à l'appelant (`apps/web/src/lib/importExport.ts`, `matchesExportLineFilter`), seul à savoir si
// l'utilisateur a choisi d'inclure les lignes commentées cette fois-ci — le SRT n'ayant de toute
// façon aucune syntaxe pour les distinguer d'une ligne normale une fois exportées (elles
// deviennent alors des sous-titres affichés comme les autres, faute de mieux).
export function serializeSrt(lines: SubtitleLine[]): string {
  const blocks = lines.map((l, i) =>
    [
      String(i + 1),
      `${formatSrtTime(l.startMs)} --> ${formatSrtTime(l.endMs)}`,
      assTextToPlain(l.text),
      '',
    ].join('\n'),
  );
  return blocks.join('\n');
}
