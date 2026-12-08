import type { SubtitleLine } from '@kumolys/subtitle-core';
import {
  EXPORT_HEADER_COMMENT,
  formatVttTime,
  generateId,
  parseVttTime,
} from '@kumolys/subtitle-core';

function assTextToPlain(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\h/g, ' ');
}

export function parseVtt(content: string): SubtitleLine[] {
  const body = content.replace(/\r\n/g, '\n').replace(/^WEBVTT.*\n/, '');
  const blocks = body.split(/\n\n+/).filter((b) => b.trim() && !b.trim().startsWith('NOTE'));
  const lines: SubtitleLine[] = [];
  let index = 0;
  for (const block of blocks) {
    const blockLines = block.split('\n').filter((l) => l.trim().length > 0);
    const timeLineIndex = blockLines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) continue;
    const [startRaw, endRaw] = blockLines[timeLineIndex].split('-->').map((s) => s.trim());
    const text = blockLines.slice(timeLineIndex + 1).join('\\N');
    index += 1;
    lines.push({
      id: generateId(),
      index,
      startMs: parseVttTime(startRaw),
      endMs: parseVttTime(endRaw.split(' ')[0]),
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

// Ne filtre plus elle-même les lignes en commentaire (`isComment`) — voir le commentaire
// équivalent dans srt.ts (même changement, même raison, Ajouté 28/09/2026). Le format WebVTT a
// bien une syntaxe de commentaire native (bloc `NOTE`, déjà utilisé ci-dessous pour l'en-tête de
// génération), mais une ligne "en commentaire" exportée malgré tout redevient ici un cue normal,
// affiché comme les autres, plutôt que d'être reconvertie en bloc `NOTE` — cohérent avec les
// autres formats sans perdre en simplicité (un aller-retour import → export ne les reconnaîtrait
// de toute façon pas comme telles, `parseVtt` n'interprétant pas `NOTE` comme un commentaire de
// ligne).
export function serializeVtt(lines: SubtitleLine[]): string {
  const blocks = lines.map((l) =>
    [`${formatVttTime(l.startMs)} --> ${formatVttTime(l.endMs)}`, assTextToPlain(l.text), ''].join(
      '\n',
    ),
  );
  return ['WEBVTT', `NOTE ${EXPORT_HEADER_COMMENT}`, '', ...blocks].join('\n');
}
