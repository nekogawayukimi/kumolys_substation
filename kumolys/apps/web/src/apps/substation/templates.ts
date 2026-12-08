import { N_ } from '../../i18n';
/**
 * Modèles de l'accueil de Substation : le contenu de départ d'un nouveau sous-titre, écrit dans
 * Fichiers puis ouvert en co-édition comme n'importe quel fichier.
 *
 * Ce module est chargé par la fenêtre du bureau (hors de la page de l'éditeur) : il écrit ses
 * fichiers ASS lui-même, sans tirer `@kumolys/subtitle-formats` dans le bureau. Les tests vérifient
 * que l'éditeur les relit à l'identique (templates.test.ts).
 */
export interface SubtitleTemplate {
  id: string;
  name: string;
  description: string;
  /** Extension du fichier créé (sans le point). */
  extension: 'ass' | 'srt' | 'vtt';
  /** Pastilles affichées sur la carte (styles, format). */
  tags: string[];
  /** Résumé court sous le nom (rangée « Nouveau projet » de l'accueil). */
  summary: string;
  /** Texte de la vignette. */
  preview: string;
  /**
   * Variante de format du projet vide (SRT, WebVTT) : proposée dans « Format », pas comme un
   * modèle à part.
   */
  formatOf?: string;
  /** Contenu du fichier ; `title` est le nom choisi, sans extension. */
  build: (title: string) => string;
}

/** Un style ASS (mêmes champs que `SubtitleStyle`, sans identifiant interne). */
export interface TemplateStyle {
  name: string;
  fontName: string;
  fontSize: number;
  primaryColour: string;
  secondaryColour: string;
  outlineColour: string;
  backColour: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeOut: boolean;
  scaleX: number;
  scaleY: number;
  spacing: number;
  angle: number;
  borderStyle: number;
  outline: number;
  shadow: number;
  alignment: number;
  marginL: number;
  marginR: number;
  marginV: number;
  encoding: number;
}

/** Ligne de commentaire (guide dans le modèle, jamais affichée à l'image). */
interface TemplateNote {
  style: string;
  startMs: number;
  text: string;
}

/** Couleur ASS (&HAABBGGRR) depuis une couleur #RRGGBB. */
export function assColour(hex: string, alpha = 0): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Couleur invalide : ${hex}`);
  const [, r = '', g = '', b = ''] = m;
  const a = alpha.toString(16).padStart(2, '0');
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

/** Style « Default » d'un nouveau projet Substation (`DEFAULT_PROJECT_STYLES`). */
const SUBSTATION_DEFAULT: TemplateStyle = {
  name: 'Default',
  fontName: 'Kozuka Gothic Pr6N H',
  fontSize: 70,
  primaryColour: '&H00FFFFFF',
  secondaryColour: '&H000000FF',
  outlineColour: '&H00444444',
  backColour: '&H00000000',
  bold: true,
  italic: false,
  underline: false,
  strikeOut: false,
  scaleX: 100,
  scaleY: 100,
  spacing: 0.5,
  angle: 0,
  borderStyle: 1,
  outline: 4.5,
  shadow: 0,
  alignment: 2,
  marginL: 6,
  marginR: 6,
  marginV: 75,
  encoding: 1,
};

/** Les deux styles d'un nouveau projet Substation : Default et les tirets de dialogue. */
export const SUBSTATION_STYLES: TemplateStyle[] = [
  SUBSTATION_DEFAULT,
  {
    ...SUBSTATION_DEFAULT,
    name: 'TiretsDefault',
    backColour: '&H00FFFFFF',
    alignment: 1,
    marginL: 650,
  },
];

const BASE_STYLE: TemplateStyle = {
  name: 'Default',
  fontName: 'Arial',
  fontSize: 64,
  primaryColour: '&H00FFFFFF',
  secondaryColour: '&H000000FF',
  outlineColour: '&H00000000',
  backColour: '&H80000000',
  bold: false,
  italic: false,
  underline: false,
  strikeOut: false,
  scaleX: 100,
  scaleY: 100,
  spacing: 0,
  angle: 0,
  borderStyle: 1,
  outline: 3,
  shadow: 1,
  alignment: 2,
  marginL: 40,
  marginR: 40,
  marginV: 50,
  encoding: 1,
};

function style(name: string, overrides: Partial<TemplateStyle> = {}): TemplateStyle {
  return { ...BASE_STYLE, ...overrides, name };
}

const STYLE_FORMAT =
  'Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, ' +
  'Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, ' +
  'Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
const EVENT_FORMAT = 'Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text';

const flag = (v: boolean) => (v ? '-1' : '0');

/** « 0:01:02.35 » */
export function assTime(ms: number): string {
  const cs = Math.round(ms / 10);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${h}:${two(m)}:${two(s)}.${two(c)}`;
}

/** Titre sur une seule ligne (il est écrit dans l'en-tête du fichier). */
function cleanTitle(title: string): string {
  return title.replace(/[\r\n]+/g, ' ').trim();
}

export function writeAss(
  title: string,
  styles: TemplateStyle[],
  notes: TemplateNote[] = [],
  extra: Record<string, string> = {},
): string {
  const s = (x: TemplateStyle) =>
    'Style: ' +
    [
      x.name,
      x.fontName,
      x.fontSize,
      x.primaryColour,
      x.secondaryColour,
      x.outlineColour,
      x.backColour,
      flag(x.bold),
      flag(x.italic),
      flag(x.underline),
      flag(x.strikeOut),
      x.scaleX,
      x.scaleY,
      x.spacing,
      x.angle,
      x.borderStyle,
      x.outline,
      x.shadow,
      x.alignment,
      x.marginL,
      x.marginR,
      x.marginV,
      x.encoding,
    ].join(',');
  const e = (n: TemplateNote) =>
    `Comment: 0,${assTime(n.startMs)},${assTime(n.startMs + 2000)},${n.style},,0,0,0,,${n.text}`;
  return [
    '; Créé avec Kumolys Substation',
    '[Script Info]',
    `Title: ${cleanTitle(title)}`,
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'PlayResX: 1920',
    'PlayResY: 1080',
    ...Object.entries(extra).map(([k, v]) => `${k}: ${v}`),
    '',
    '[V4+ Styles]',
    `Format: ${STYLE_FORMAT}`,
    ...styles.map(s),
    '',
    '[Events]',
    `Format: ${EVENT_FORMAT}`,
    ...notes.map(e),
    '',
  ].join('\n');
}

const ass = writeAss;
const note = (style: string, startMs: number, text: string): TemplateNote => ({
  style,
  startMs,
  text,
});

export const SUBTITLE_TEMPLATES: SubtitleTemplate[] = [
  {
    id: 'ass',
    name: N_('Projet vide'),
    summary: N_('Choisir la vidéo ensuite'),
    preview: '',
    description: N_(
      'Les deux styles par défaut de Substation (Normes françaises animation) : Default et tirets.',
    ),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('2 styles')],
    build: (title) => ass(title, SUBSTATION_STYLES),
  },
  {
    id: 'anime',
    name: N_('Normes françaises animation'),
    summary: N_('Réglages par défaut de Substation'),
    preview: N_('Dialogue'),
    description: N_(
      'Les styles par défaut de Substation, avec italique, texte du haut, panneaux, générique et notes.',
    ),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('7 styles')],
    build: (title) =>
      ass(
        title,
        [
          ...SUBSTATION_STYLES,
          { ...SUBSTATION_DEFAULT, name: 'Italique', italic: true },
          { ...SUBSTATION_DEFAULT, name: 'Haut', alignment: 8, marginV: 40 },
          style('Panneaux', {
            fontSize: 56,
            bold: true,
            outline: 2,
            shadow: 0,
            alignment: 8,
            backColour: '&H00000000',
          }),
          style('Générique', {
            fontName: 'Georgia',
            fontSize: 58,
            italic: true,
            primaryColour: assColour('#ffe7a8'),
            outlineColour: assColour('#5a3200'),
            alignment: 8,
            marginV: 30,
          }),
          style('Notes', {
            fontSize: 42,
            alignment: 7,
            primaryColour: assColour('#d6e9ff'),
            marginL: 30,
            marginV: 30,
          }),
        ],
        [
          note('Haut', 0, 'Modèle : « Haut » quand un texte cache le bas de l’image.'),
          note('Panneaux', 2000, 'Modèle : « Panneaux » pour traduire les écrits à l’écran.'),
          note('Générique', 4000, 'Modèle : « Générique » pour les paroles du générique.'),
        ],
        { 'YCbCr Matrix': 'TV.709' },
      ),
  },
  {
    id: 'karaoke',
    name: N_(N_('Karaoké')),
    summary: N_('Romaji + traduction, \\k'),
    preview: 'ka-ra-o-ke',
    description: N_('Romaji en haut avec syllabes \\k, traduction en bas.'),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('Karaoké')],
    build: (title) =>
      ass(
        title,
        [
          style('Romaji', {
            fontSize: 60,
            bold: true,
            primaryColour: assColour('#ffffff'),
            secondaryColour: assColour('#ffb03a'),
            outlineColour: assColour('#3a1f00'),
            alignment: 8,
            marginV: 30,
          }),
          style('Traduction', { fontSize: 54, italic: true, alignment: 2 }),
        ],
        [
          note(
            'Romaji',
            0,
            '{\\k40}Ex{\\k35}em{\\k50}ple {\\k60}de {\\k45}ka{\\k40}ra{\\k70}o{\\k55}ké',
          ),
        ],
      ),
  },
  {
    id: 'tv',
    name: N_('Télévision'),
    summary: N_('Charte CSA, 2 lignes'),
    preview: N_('Sous-titre TV'),
    description: N_(
      'Texte blanc sur bandeau noir, deux lignes au plus, 36 caractères par ligne ; italique pour les voix hors champ.',
    ),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('3 styles')],
    build: (title) =>
      ass(
        title,
        [
          style('Default', {
            fontSize: 62,
            borderStyle: 3,
            outline: 6,
            shadow: 0,
            outlineColour: '&H40000000',
          }),
          style('Italique', {
            fontSize: 62,
            italic: true,
            borderStyle: 3,
            outline: 6,
            shadow: 0,
            outlineColour: '&H40000000',
          }),
          style('Haut', {
            fontSize: 62,
            borderStyle: 3,
            outline: 6,
            shadow: 0,
            outlineColour: '&H40000000',
            alignment: 8,
          }),
        ],
        [note('Default', 0, 'Modèle : deux lignes au plus, environ 36 caractères par ligne.')],
      ),
  },
  {
    id: 'platform',
    name: N_('Plateformes'),
    summary: N_('Netflix, 42 car./ligne'),
    preview: N_('Plateforme'),
    description: N_(
      'Règles des plateformes de streaming : 42 caractères par ligne, 2 lignes, 17 car./s, texte blanc contouré.',
    ),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('3 styles')],
    build: (title) =>
      ass(
        title,
        [
          style('Default', { fontSize: 60, outline: 2.5, shadow: 1, marginV: 60 }),
          style('Italique', { fontSize: 60, outline: 2.5, shadow: 1, marginV: 60, italic: true }),
          style('Haut', { fontSize: 60, outline: 2.5, shadow: 1, alignment: 8, marginV: 60 }),
        ],
        [
          note(
            'Default',
            0,
            'Modèle : 42 caractères par ligne, 2 lignes, 17 caractères par seconde.',
          ),
        ],
      ),
  },
  {
    id: 'sme',
    name: N_('Sourds et malentendants'),
    summary: N_('Couleurs par locuteur'),
    preview: N_('[Musique]'),
    description: N_(
      'Code couleur français : blanc à l’écran, jaune hors champ, rouge les bruits, magenta la musique, cyan les pensées, vert une langue étrangère.',
    ),
    extension: 'ass',
    tags: ['ASS', '1080p', N_('6 styles')],
    build: (title) =>
      ass(title, [
        style('Default', { fontSize: 60, outline: 2, borderStyle: 3, outlineColour: '&H80000000' }),
        style('Hors champ', {
          fontSize: 60,
          borderStyle: 3,
          outlineColour: '&H80000000',
          primaryColour: assColour('#ffff00'),
        }),
        style('Bruits', {
          fontSize: 60,
          borderStyle: 3,
          outlineColour: '&H80000000',
          primaryColour: assColour('#ff3b3b'),
          alignment: 8,
        }),
        style('Musique', {
          fontSize: 60,
          borderStyle: 3,
          outlineColour: '&H80000000',
          primaryColour: assColour('#ff00ff'),
          italic: true,
        }),
        style('Pensées', {
          fontSize: 60,
          borderStyle: 3,
          outlineColour: '&H80000000',
          primaryColour: assColour('#00ffff'),
        }),
        style('Langue étrangère', {
          fontSize: 60,
          borderStyle: 3,
          outlineColour: '&H80000000',
          primaryColour: assColour('#00ff00'),
        }),
      ]),
  },
  {
    id: 'srt',
    name: 'SubRip (SRT)',
    summary: N_('Texte simple'),
    preview: '',
    formatOf: 'ass',
    description: N_('Texte simple, lu par presque tous les lecteurs et sites vidéo.'),
    extension: 'srt',
    tags: ['SRT', N_('Sans style')],
    build: () => '',
  },
  {
    id: 'vtt',
    name: 'WebVTT',
    summary: N_('Vidéos sur le web'),
    preview: '',
    formatOf: 'ass',
    description: N_('Le format des vidéos sur le web (balise <track> des navigateurs).'),
    extension: 'vtt',
    tags: ['VTT', 'Web'],
    build: () => 'WEBVTT\n\n',
  },
];

/** Modèle proposé par défaut (« Sous-titres ASS »). */
export const DEFAULT_TEMPLATE_ID = 'ass';

/** Modèles de la rangée « Nouveau projet » (sans les variantes de format du projet vide). */
export const PROJECT_TEMPLATES = SUBTITLE_TEMPLATES.filter((t) => !t.formatOf);

/** Formats proposés pour un modèle : le projet vide existe aussi en SRT et WebVTT. */
export function formatChoices(id: string): SubtitleTemplate[] {
  const base = templateById(id).formatOf ?? id;
  return SUBTITLE_TEMPLATES.filter((t) => t.id === base || t.formatOf === base);
}

export function templateById(id: string): SubtitleTemplate {
  const found =
    SUBTITLE_TEMPLATES.find((t) => t.id === id) ??
    SUBTITLE_TEMPLATES.find((t) => t.id === DEFAULT_TEMPLATE_ID);
  if (!found) throw new Error(`Modèle inconnu : ${id}`);
  return found;
}

/** Caractères refusés dans un nom de fichier de Kumolys. */
const FORBIDDEN = /[/\\\0]/;

/**
 * Nom de fichier du nouveau sous-titre : le nom saisi, nettoyé, avec l'extension du modèle
 * (ajoutée si absente). Rend `null` quand le nom est vide ou invalide.
 */
export function newFileName(input: string, template: SubtitleTemplate): string | null {
  let name = input.trim().replace(/\s+/g, ' ');
  if (!name || FORBIDDEN.test(name) || name === '.' || name === '..') return null;
  const ext = `.${template.extension}`;
  if (name.toLowerCase().endsWith(ext)) name = name.slice(0, -ext.length).trim();
  if (!name) return null;
  if (name.length > 200) name = name.slice(0, 200).trim();
  return `${name}${ext}`;
}
