import { parseTtml2, serializeAss, serializeSrt } from '@kumolys/subtitle-formats';
import { renumberLines } from '@kumolys/subtitle-core';

/** Piste TTML/DFXP convertie en ASS (styles gardés) ou en SRT. */
export function convertTtml(text: string, format: 'ass' | 'srt'): string {
  const parsed = parseTtml2(text);
  const lines = renumberLines(parsed.lines);
  return format === 'srt'
    ? serializeSrt(lines)
    : serializeAss({ scriptInfo: parsed.scriptInfo, styles: parsed.styles, lines });
}
