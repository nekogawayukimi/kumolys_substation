import type { SubtitleFormat } from '@kumolys/subtitle-core';

export * from './ass.js';
export * from './srt.js';
export * from './vtt.js';
export * from './ttml2.js';
export * from './xml.js';
export * from './txt.js';

export function detectFormatFromFilename(filename: string): SubtitleFormat | null {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ass':
    case 'ssa':
      return 'ass';
    case 'srt':
      return 'srt';
    case 'vtt':
      return 'vtt';
    case 'xml':
      return 'xml';
    case 'ttml':
    case 'ttml2':
    case 'dfxp':
      return 'ttml2';
    default:
      return null;
  }
}
export * from './assProject.js';
export * from './pgs.js';
