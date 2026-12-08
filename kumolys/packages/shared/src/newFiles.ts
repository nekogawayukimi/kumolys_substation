/**
 * Modèles du menu « Nouveau » de Fichiers : des fichiers vides mais valides, que l'app
 * correspondante ouvre directement (Substation, Newnovel, Celfighter, Diaporail, Photosheep,
 * Porygon, Kumolys PDF). Le serveur fabrique le contenu (`POST /files/new`).
 */

export const NEW_FILE_KINDS = [
  'ass',
  'srt',
  'vtt',
  'docx',
  'doc',
  'xlsx',
  'xls',
  'pptx',
  'ppt',
  'psd',
  'ai',
  'svg',
  'pdf',
] as const;

export type NewFileKind = (typeof NEW_FILE_KINDS)[number];

export interface NewFileInfo {
  kind: NewFileKind;
  /** Libellé du menu. */
  label: string;
  /** Nom proposé, sans extension. */
  baseName: string;
  /** Groupe du menu (un trait sépare les groupes). */
  group: 'subtitles' | 'office' | 'graphics';
}

export const NEW_FILES: NewFileInfo[] = [
  { kind: 'ass', label: 'Sous-titres ASS (.ass)', baseName: 'Sous-titres', group: 'subtitles' },
  { kind: 'srt', label: 'Sous-titres SRT (.srt)', baseName: 'Sous-titres', group: 'subtitles' },
  { kind: 'vtt', label: 'Sous-titres WebVTT (.vtt)', baseName: 'Sous-titres', group: 'subtitles' },
  { kind: 'docx', label: 'Document Word (.docx)', baseName: 'Document', group: 'office' },
  { kind: 'doc', label: 'Document Word 97-2003 (.doc)', baseName: 'Document', group: 'office' },
  { kind: 'xlsx', label: 'Classeur Excel (.xlsx)', baseName: 'Classeur', group: 'office' },
  { kind: 'xls', label: 'Classeur Excel 97-2003 (.xls)', baseName: 'Classeur', group: 'office' },
  {
    kind: 'pptx',
    label: 'Présentation PowerPoint (.pptx)',
    baseName: 'Présentation',
    group: 'office',
  },
  {
    kind: 'ppt',
    label: 'Présentation PowerPoint 97-2003 (.ppt)',
    baseName: 'Présentation',
    group: 'office',
  },
  { kind: 'psd', label: 'Image Photoshop (.psd)', baseName: 'Image', group: 'graphics' },
  { kind: 'ai', label: 'Illustration (.ai)', baseName: 'Illustration', group: 'graphics' },
  { kind: 'svg', label: 'Dessin vectoriel (.svg)', baseName: 'Dessin', group: 'graphics' },
  { kind: 'pdf', label: 'Document PDF (.pdf)', baseName: 'Document', group: 'graphics' },
];

export function isNewFileKind(value: string): value is NewFileKind {
  return (NEW_FILE_KINDS as readonly string[]).includes(value);
}

/** Contenu des modèles texte (les autres sont fabriqués par le serveur). */
export const TEXT_TEMPLATES: Partial<Record<NewFileKind, string>> = {
  ass: [
    '[Script Info]',
    'Title: Sans titre',
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    'PlayResX: 1920',
    'PlayResY: 1080',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,72,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    '',
  ].join('\n'),
  srt: '',
  vtt: 'WEBVTT\n\n',
  svg: [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
    '</svg>',
    '',
  ].join('\n'),
};
