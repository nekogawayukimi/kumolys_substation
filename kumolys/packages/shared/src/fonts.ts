/**
 * Kumolys Fonts : bibliothèque de polices de caractères partagée par les apps
 * (rendu ASS de Substation, choix de police de Code et Markdown…).
 *
 * Ce module ne dépend de rien : le serveur, l'app pour ordinateur (Electron) et les tests
 * y lisent les polices (TrueType, OpenType, collections, WOFF, WOFF2). La décompression de
 * WOFF (zlib) et WOFF2 (Brotli) est fournie par l'appelant.
 */

/** Extensions de polices reconnues (minuscules, sans point). */
export const FONT_EXTENSIONS = ['ttf', 'otf', 'ttc', 'otc', 'woff', 'woff2'] as const;
export type FontFormat = 'ttf' | 'otf' | 'ttc' | 'woff' | 'woff2';

/** Provenance d'une police, dans l'ordre où Substation la cherche (après le sous-titre). */
export type FontSource = 'user' | 'group' | 'instance' | 'builtin';

/**
 * Licence telle que Kumolys la comprend :
 * - `libre` : peut être partagée (OFL, Apache, IPA, Ubuntu, GPL avec exception…) ;
 * - `commerciale` : éditeur nommé sans licence libre, partage après confirmation ;
 * - `inconnue` : rien d'écrit dans la police, partage après confirmation ;
 * - `restreinte` : la police interdit l'intégration (fsType), jamais partagée.
 */
export type FontLicence = 'libre' | 'commerciale' | 'inconnue' | 'restreinte';

/**
 * Genre d'une police (Kumolys Fonts), lu dans la police (PANOSE, classe IBM de la table OS/2,
 * chasse fixe, nom) et modifiable : sans/avec empattement, chasse fixe, manuscrite,
 * décorative, pixel, autre.
 */
export const FONT_GENRES = [
  'sans',
  'serif',
  'mono',
  'script',
  'display',
  'pixel',
  'autre',
] as const;
export type FontGenre = (typeof FONT_GENRES)[number];

/** Écritures repérées dans la table des caractères d'une police. */
export const FONT_SCRIPTS = [
  'latin',
  'grec',
  'cyrillique',
  'arabe',
  'hebreu',
  'kana',
  'kanji',
  'hangul',
] as const;
export type FontScript = (typeof FONT_SCRIPTS)[number];

/** Une police (un style d'une famille) telle que l'API la décrit. */
export interface FontInfo {
  /** Identifiant : nombre (en texte) pour une police importée, `b:<nom>` pour une fournie. */
  id: string;
  family: string;
  subfamily: string;
  fullName: string;
  postscriptName: string;
  /** Graisse OpenType (100 à 900). */
  weight: number;
  italic: boolean;
  monospace: boolean;
  format: FontFormat;
  size: number;
  source: FontSource;
  /** Groupe propriétaire (source `group`). */
  groupId?: number;
  groupName?: string;
  licence: FontLicence;
  /** Nom court de la licence (« OFL 1.1 », « Apache 2.0 », « Adobe »…). */
  licenceName: string;
  scripts: FontScript[];
  /** Genre (sans, serif…), détecté puis modifiable. */
  genre: FontGenre;
  /** Version écrite dans la police (« 2.37 »), vide si absente. */
  version: string;
  /** Éditeur ou dessinateur (recherche). */
  publisher: string;
  /** Début de l'empreinte SHA-256 du fichier (doublons) ; vide pour une police fournie. */
  sha: string;
  /** Désactivée par la personne connectée (cachée des apps, gardée dans la bibliothèque). */
  enabled: boolean;
  /** Désactivée pour toute l'instance par un administrateur (cachée de tout le monde). */
  instanceDisabled?: boolean;
  /** Dans la corbeille des polices depuis (supprimée, gardée 30 jours). */
  deletedAt?: string;
  /** Ajoutée par (nom affiché) et quand. */
  addedBy?: string;
  addedAt?: string;
  /** Partage confirmé malgré une licence non libre. */
  shareConfirmed?: boolean;
  /** La personne connectée peut la partager, la déplacer ou la supprimer. */
  canManage: boolean;
  /** Adresse du fichier (même origine). */
  url: string;
}

export interface FontsSettings {
  /** Quota de chaque compte pour ses polices, en Mo (0 = illimité). */
  userQuotaMb: number;
  /** Quota de chaque groupe, en Mo (0 = illimité). */
  groupQuotaMb: number;
  /** Taille maximale d'un fichier, en Mo. */
  maxFileMb: number;
  /** Polices sans licence libre : partage possible après confirmation. */
  allowUnfreeShare: boolean;
}

export const DEFAULT_FONTS_SETTINGS: FontsSettings = {
  userQuotaMb: 200,
  groupQuotaMb: 500,
  maxFileMb: 50,
  allowUnfreeShare: true,
};

export interface FontsListResponse {
  fonts: FontInfo[];
  /** Place prise par mes polices et quota (octets, 0 = illimité). */
  usage: { bytes: number; quota: number };
  /** Groupes où la personne peut ajouter des polices. */
  groups: { id: number; name: string }[];
  /** Administrateur : peut ajouter des polices pour toute l'instance. */
  canManageInstance: boolean;
  settings: FontsSettings;
  /** Mes collections (Favorites comprise), par familles (nom en minuscules). */
  collections: FontCollection[];
  /**
   * Projets Substation qui demandent chaque famille (clé : nom en minuscules), relevés à
   * l'ouverture et à l'enregistrement depuis 6 mois : nombre de projets (tous comptes) et
   * noms de mes projets.
   */
  familyUsage: Record<string, { projects: number; mine: string[] }>;
  /** Corbeille des polices que je peux gérer (gardées 30 jours). */
  trash: FontInfo[];
}

export interface FontCollection {
  id: number;
  name: string;
  favorites: boolean;
  families: string[];
}

/** Actions de Kumolys Fonts sur plusieurs polices à la fois. */
export type FontBulkOp =
  | 'enable'
  | 'disable'
  | 'instance-disable'
  | 'instance-enable'
  | 'delete'
  | 'restore'
  | 'purge'
  | 'move'
  | 'genre';

export interface FontBulkRequest {
  ids: string[];
  op: FontBulkOp;
  /** `move` : destination. */
  target?: FontTarget;
  /** `move` : « J'ai le droit de les partager » (une case pour toute la sélection). */
  confirmShare?: boolean;
  /** `move` : garder aussi la police à sa place actuelle (copie). */
  copy?: boolean;
  /** `genre` : nouveau genre. */
  genre?: FontGenre;
}

export interface FontBulkResponse {
  /** Polices traitées. */
  done: string[];
  /** Restées à leur place à cause de leur licence (`move`). */
  kept: string[];
  /** Refusées : pas le droit de les gérer. */
  refused: string[];
  /** Copies créées (`move` avec `copy`). */
  created: string[];
}

/** Administration de Kumolys Fonts : espace et usage. */
export interface FontsAdminOverview {
  /** Place réelle sur le disque (fichiers identiques comptés une fois, corbeille comprise). */
  diskBytes: number;
  /** Somme des polices, comme si chaque exemplaire avait son fichier. */
  logicalBytes: number;
  styles: number;
  families: number;
  /** Familles demandées par aucun projet depuis 6 mois. */
  neverUsed: number;
  /** Polices de groupes ou de l'instance sans licence lisible. */
  toCheck: number;
  trash: { styles: number; bytes: number };
  owners: {
    kind: 'instance' | 'group' | 'users' | 'builtin';
    name: string;
    families: number;
    bytes: number;
    /** Quota (octets, 0 = illimité). */
    quota: number;
    /** `users` : nombre de comptes. */
    accounts?: number;
  }[];
  top: { family: string; projects: number; accounts: number }[];
}

export interface FontsAdminAccount {
  userId: number;
  name: string;
  families: number;
  styles: number;
  bytes: number;
  quota: number;
  toCheck: number;
}

/** Destination d'un import ou d'un partage. */
export type FontTarget =
  { kind: 'user' } | { kind: 'group'; groupId: number } | { kind: 'instance' };

/** Résultat de l'analyse d'un fichier envoyé (avant ajout). */
export interface FontAnalysisItem {
  /** Position dans l'envoi (une archive ou une collection donne plusieurs polices). */
  index: number;
  fileName: string;
  /** Police lue ; absente si le fichier n'en est pas une. */
  font?: Omit<FontInfo, 'id' | 'source' | 'enabled' | 'canManage' | 'url' | 'size' | 'sha'> & {
    size: number;
  };
  error?: string;
  /** Même famille et même style déjà présents. */
  duplicateOf?: { id: string; source: FontSource; groupName?: string; version?: string };
}

export interface FontAnalysisResponse {
  token: string;
  items: FontAnalysisItem[];
}

export type FontImportAction = 'add' | 'skip' | 'replace' | 'keep-both';

export interface FontCommitRequest {
  token: string;
  target: FontTarget;
  /** Licences non libres : « J'ai le droit de partager » coché, police par police. */
  confirmShare: number[];
  actions: { index: number; action: FontImportAction }[];
  /** Kumolys Fonts : n'ajouter que ces polices (envoi par lots). */
  indices?: number[];
  /** D'autres lots suivent : garder l'analyse. */
  partial?: boolean;
}

export interface FontCommitResponse {
  added: FontInfo[];
  /** Polices gardées pour soi faute de pouvoir être partagées (licence). */
  keptPrivate: number[];
  skipped: number[];
}

/** Plages de caractères couverts ([début, fin] inclus). */
export type CodepointRanges = [number, number][];

/** Polices livrées avec Kumolys (servies sous /substation/fonts/). */
export const BUILTIN_FONTS: Omit<FontInfo, 'enabled' | 'canManage'>[] = [
  builtin(
    'kozuka',
    'Kozuka Gothic Pr6N H',
    'H',
    900,
    'KozukaGothicPr6NH.ttf',
    'commerciale',
    'Adobe',
    ['latin'],
  ),
  builtin('roboto', 'Roboto', 'Regular', 400, 'Roboto-Regular.ttf', 'libre', 'Apache 2.0', [
    'latin',
    'grec',
    'cyrillique',
  ]),
  builtin('roboto-bold', 'Roboto', 'Bold', 700, 'Roboto-Bold.ttf', 'libre', 'Apache 2.0', [
    'latin',
    'grec',
    'cyrillique',
  ]),
  builtin(
    'liberation-sans',
    'Liberation Sans',
    'Regular',
    400,
    'LiberationSans-Regular.ttf',
    'libre',
    'OFL 1.1',
    ['latin', 'grec', 'cyrillique', 'hebreu'],
  ),
  builtin(
    'liberation-sans-bold',
    'Liberation Sans',
    'Bold',
    700,
    'LiberationSans-Bold.ttf',
    'libre',
    'OFL 1.1',
    ['latin', 'grec', 'cyrillique', 'hebreu'],
  ),
  builtin(
    'liberation-serif',
    'Liberation Serif',
    'Regular',
    400,
    'LiberationSerif-Regular.ttf',
    'libre',
    'OFL 1.1',
    ['latin', 'grec', 'cyrillique', 'hebreu'],
  ),
  builtin(
    'liberation-serif-bold',
    'Liberation Serif',
    'Bold',
    700,
    'LiberationSerif-Bold.ttf',
    'libre',
    'OFL 1.1',
    ['latin', 'grec', 'cyrillique', 'hebreu'],
  ),
  builtin(
    'noto-sans-jp',
    'Noto Sans CJK JP',
    'Regular',
    400,
    'NotoSansJP-Regular-subset.otf',
    'libre',
    'OFL 1.1',
    ['latin', 'kana', 'kanji'],
  ),
];

function builtin(
  key: string,
  family: string,
  subfamily: string,
  weight: number,
  file: string,
  licence: FontLicence,
  licenceName: string,
  scripts: FontScript[],
): Omit<FontInfo, 'enabled' | 'canManage'> {
  return {
    id: `b:${key}`,
    family,
    subfamily,
    fullName: subfamily === 'Regular' || subfamily === 'H' ? family : `${family} ${subfamily}`,
    postscriptName: file.replace(/\.[^.]+$/, ''),
    weight,
    italic: false,
    monospace: false,
    format: file.endsWith('.otf') ? 'otf' : 'ttf',
    size: 0,
    source: 'builtin',
    licence,
    licenceName,
    scripts,
    genre: /serif/i.test(family) ? 'serif' : 'sans',
    version: '',
    publisher: /kozuka/i.test(family)
      ? 'Adobe'
      : /roboto/i.test(family)
        ? 'Google'
        : /liberation/i.test(family)
          ? 'Red Hat'
          : '',
    sha: '',
    url: `/substation/fonts/${file}`,
  };
}

/** Une police (ou une police de collection) lue dans un fichier. */
export interface ParsedFont {
  family: string;
  subfamily: string;
  fullName: string;
  postscriptName: string;
  weight: number;
  italic: boolean;
  monospace: boolean;
  /** Champ fsType de la table OS/2 (droits d'intégration). */
  fsType: number;
  copyright: string;
  manufacturer: string;
  licenceText: string;
  licenceUrl: string;
  licence: FontLicence;
  licenceName: string;
  coverage: CodepointRanges;
  scripts: FontScript[];
  genre: FontGenre;
  version: string;
  publisher: string;
}

export interface Decompressors {
  /** zlib (WOFF). */
  inflate?: (data: Uint8Array) => Uint8Array;
  /** Brotli (WOFF2). */
  brotli?: (data: Uint8Array) => Uint8Array;
}

export class FontParseError extends Error {}

/** Format d'un fichier d'après ses premiers octets ; null si ce n'est pas une police. */
export function sniffFontFormat(bytes: Uint8Array): FontFormat | null {
  if (bytes.length < 12) return null;
  const tag = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (tag === 'ttcf') return 'ttc';
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'otf';
  if (tag === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0))
    return 'ttf';
  return null;
}

/** Tables d'une police : étiquette → octets. */
type Tables = Map<string, Uint8Array>;

const TAGS_NEEDED = new Set(['name', 'OS/2', 'cmap', 'post', 'head']);

/** Lit toutes les polices d'un fichier (plusieurs pour une collection). */
export function parseFontFile(bytes: Uint8Array, dec: Decompressors = {}): ParsedFont[] {
  const format = sniffFontFormat(bytes);
  if (!format) throw new FontParseError('Ce fichier n’est pas une police.');
  const fonts: Tables[] = [];
  if (format === 'ttc') {
    const v = view(bytes);
    const count = v.getUint32(8);
    if (count < 1 || count > 256) throw new FontParseError('Collection de polices abîmée.');
    for (let i = 0; i < count; i++) fonts.push(sfntTables(bytes, v.getUint32(12 + i * 4)));
  } else if (format === 'woff') fonts.push(woffTables(bytes, dec));
  else if (format === 'woff2') fonts.push(woff2Tables(bytes, dec));
  else fonts.push(sfntTables(bytes, 0));
  return fonts.map(readFont);
}

function view(b: Uint8Array): DataView {
  return new DataView(b.buffer, b.byteOffset, b.byteLength);
}

function tagAt(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
}

function sfntTables(b: Uint8Array, offset: number): Tables {
  const v = view(b);
  if (offset + 12 > b.length) throw new FontParseError('Police abîmée.');
  const num = v.getUint16(offset + 4);
  const out: Tables = new Map();
  for (let i = 0; i < num; i++) {
    const rec = offset + 12 + i * 16;
    if (rec + 16 > b.length) throw new FontParseError('Police abîmée.');
    const tag = tagAt(b, rec);
    const off = v.getUint32(rec + 8);
    const len = v.getUint32(rec + 12);
    if (!TAGS_NEEDED.has(tag)) continue;
    if (off + len > b.length) throw new FontParseError('Police abîmée.');
    out.set(tag, b.subarray(off, off + len));
  }
  return out;
}

function woffTables(b: Uint8Array, dec: Decompressors): Tables {
  const v = view(b);
  const num = v.getUint16(12);
  const out: Tables = new Map();
  for (let i = 0; i < num; i++) {
    const rec = 44 + i * 20;
    if (rec + 20 > b.length) throw new FontParseError('Police abîmée.');
    const tag = tagAt(b, rec);
    const off = v.getUint32(rec + 4);
    const comp = v.getUint32(rec + 8);
    const orig = v.getUint32(rec + 12);
    if (!TAGS_NEEDED.has(tag)) continue;
    if (off + comp > b.length) throw new FontParseError('Police abîmée.');
    let data = b.subarray(off, off + comp);
    if (comp < orig) {
      if (!dec.inflate) throw new FontParseError('WOFF non pris en charge ici.');
      data = dec.inflate(data);
    }
    out.set(tag, data);
  }
  return out;
}

const WOFF2_TAGS = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
  'SVG ',
  'sbix',
  'acnt',
  'avar',
  'bdat',
  'bloc',
  'bsln',
  'cvar',
  'fdsc',
  'feat',
  'fmtx',
  'fvar',
  'gvar',
  'hsty',
  'just',
  'lcar',
  'mort',
  'morx',
  'opbd',
  'prop',
  'trak',
  'Zapf',
  'Silf',
  'Glat',
  'Gloc',
  'Feat',
  'Sill',
];

function woff2Tables(b: Uint8Array, dec: Decompressors): Tables {
  const v = view(b);
  const flavor = tagAt(b, 4);
  if (flavor === 'ttcf') throw new FontParseError('Collection WOFF2 non prise en charge.');
  const num = v.getUint16(12);
  const compressed = v.getUint32(20);
  let p = 48;
  const base128 = (): number => {
    let acc = 0;
    for (let i = 0; i < 5; i++) {
      const byte = b[p++];
      if (byte === undefined) throw new FontParseError('Police abîmée.');
      acc = acc * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return acc;
    }
    throw new FontParseError('Police abîmée.');
  };
  const dir: { tag: string; length: number }[] = [];
  for (let i = 0; i < num; i++) {
    const flags = b[p++];
    if (flags === undefined) throw new FontParseError('Police abîmée.');
    let tag: string;
    if ((flags & 0x3f) === 0x3f) {
      tag = tagAt(b, p);
      p += 4;
    } else tag = WOFF2_TAGS[flags & 0x3f] ?? '????';
    const version = (flags >> 6) & 3;
    const orig = base128();
    const transformed =
      tag === 'glyf' || tag === 'loca'
        ? version === 0
        : tag === 'hmtx'
          ? version === 1
          : version !== 0;
    const length = transformed ? base128() : orig;
    dir.push({ tag, length });
  }
  if (!dec.brotli) throw new FontParseError('WOFF2 non pris en charge ici.');
  const data = dec.brotli(b.subarray(p, p + compressed));
  const out: Tables = new Map();
  let off = 0;
  for (const t of dir) {
    if (TAGS_NEEDED.has(t.tag)) out.set(t.tag, data.subarray(off, off + t.length));
    off += t.length;
  }
  return out;
}

function readFont(t: Tables): ParsedFont {
  const names = readNames(t.get('name'));
  const os2 = t.get('OS/2');
  const head = t.get('head');
  const post = t.get('post');
  let weight = 400;
  let fsType = 0;
  let italic = false;
  let familyClass = 0;
  let panose: number[] = [];
  if (os2 && os2.length >= 64) {
    const v = view(os2);
    weight = v.getUint16(4) || 400;
    fsType = v.getUint16(8);
    familyClass = v.getInt16(30) >> 8;
    panose = [...os2.subarray(32, 42)];
    italic = (v.getUint16(62) & 1) !== 0;
  }
  if (!italic && head && head.length >= 46) italic = (view(head).getUint16(44) & 2) !== 0;
  const monospace = !!post && post.length >= 16 && view(post).getUint32(12) !== 0;
  const family = names.get(16) || names.get(1) || '';
  if (!family) throw new FontParseError('Police sans nom de famille.');
  const subfamily = names.get(17) || names.get(2) || 'Regular';
  const coverage = readCmap(t.get('cmap'));
  const licenceText = names.get(13) ?? '';
  const licenceUrl = names.get(14) ?? '';
  const copyright = names.get(0) ?? '';
  const manufacturer = names.get(8) ?? '';
  const { licence, licenceName } = classifyLicence({
    licenceText,
    licenceUrl,
    copyright,
    manufacturer,
    fsType,
  });
  return {
    family,
    subfamily,
    fullName: names.get(4) || `${family} ${subfamily}`,
    postscriptName: names.get(6) || '',
    weight: Math.min(1000, Math.max(1, weight)),
    italic,
    monospace,
    fsType,
    copyright,
    manufacturer,
    licenceText,
    licenceUrl,
    licence,
    licenceName,
    coverage,
    scripts: scriptsOf(coverage),
    genre: detectGenre({ family, monospace, familyClass, panose, scripts: scriptsOf(coverage) }),
    version: cleanVersion(names.get(5) ?? ''),
    publisher: (manufacturer || names.get(9) || '').trim(),
  };
}

/** « Version 2.37;hotconv 1.0 » → « 2.37 ». */
export function cleanVersion(raw: string): string {
  const m = /(\d+(?:\.\d+)+|\d+)/.exec(raw);
  return m ? m[1]!.slice(0, 40) : raw.trim().slice(0, 40);
}

/** Compare deux versions (« 2.37 » > « 2.4 » > « 2.33 » au sens numérique). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number(x) || 0);
  const pb = b.split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Genre d'après le nom, PANOSE (type de famille, empattement, proportion) et la classe IBM
 * (sFamilyClass) de la table OS/2. Le nom l'emporte pour les cas que les tables décrivent mal.
 */
export function detectGenre(f: {
  family: string;
  monospace: boolean;
  familyClass: number;
  panose: number[];
  scripts?: FontScript[];
}): FontGenre {
  const name = f.family.toLowerCase();
  if (/pixel|bitmap|unifont|8[- ]?bit|\bdot\b|press start/.test(name)) return 'pixel';
  if (/\bmono|\bcode\b|courier|consol/.test(name)) return 'mono';
  // Les polices japonaises, chinoises et coréennes se disent souvent à chasse fixe.
  const cjk = f.scripts?.some((x) => x === 'kana' || x === 'kanji' || x === 'hangul');
  if (!cjk && (f.monospace || f.panose[3] === 9)) return 'mono';
  if (/script|hand|brush|marker|calligra|kaisho|gyosho/.test(name)) return 'script';
  const [type, serif] = f.panose;
  if (type === 3) return 'script';
  if (type === 4 || type === 5) return 'display';
  if (/sans|gothic|goth\b|hei\b|grotesk|grotesque|maru/.test(name)) return 'sans';
  if (/serif|mincho|minchō|ming\b|song\b|antiqua/.test(name)) return 'serif';
  // PANOSE : 11 à 15 = sans empattement (normal, obtus, perpendiculaire, évasé, arrondi).
  if (type === 2 && serif !== undefined && serif > 1) return serif >= 11 ? 'sans' : 'serif';
  if (f.familyClass >= 1 && f.familyClass <= 7 && f.familyClass !== 6) return 'serif';
  if (f.familyClass === 8) return 'sans';
  if (f.familyClass === 10) return 'script';
  if (f.familyClass === 9 || f.familyClass === 12) return 'display';
  // Polices courantes qui ne remplissent ni PANOSE ni la classe IBM.
  if (KNOWN_SANS.test(name)) return 'sans';
  return 'autre';
}

const KNOWN_SANS =
  /^(roboto|inter|arial|helvetica|open sans|lato|montserrat|poppins|nunito|raleway|ubuntu|segoe|verdana|tahoma|calibri|carlito|source sans|work sans|rubik|manrope|figtree|outfit|mulish|oswald|barlow|fira sans|ibm plex sans|pt sans|noto sans)/;

/** Table « name » : identifiant → texte (anglais Windows de préférence). */
function readNames(b: Uint8Array | undefined): Map<number, string> {
  const out = new Map<number, string>();
  if (!b || b.length < 6) return out;
  const v = view(b);
  const count = v.getUint16(2);
  const strings = v.getUint16(4);
  const rank = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (r + 12 > b.length) break;
    const platform = v.getUint16(r);
    const encoding = v.getUint16(r + 2);
    const lang = v.getUint16(r + 4);
    const id = v.getUint16(r + 6);
    const len = v.getUint16(r + 8);
    const off = strings + v.getUint16(r + 10);
    if (off + len > b.length || id > 25) continue;
    let text: string | null = null;
    let score = 0;
    if (platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0)) {
      text = utf16be(b.subarray(off, off + len));
      score = lang === 0x409 ? 4 : 3;
    } else if (platform === 0) {
      text = utf16be(b.subarray(off, off + len));
      score = 2;
    } else if (platform === 1 && encoding === 0) {
      text = latin1(b.subarray(off, off + len));
      score = lang === 0 ? 1 : 0;
    }
    if (text === null) continue;
    text = text.replace(/\0/g, '').trim();
    if (!text) continue;
    if ((rank.get(id) ?? -1) < score) {
      rank.set(id, score);
      out.set(id, text);
    }
  }
  return out;
}

function utf16be(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i]! << 8) | b[i + 1]!);
  return s;
}

function latin1(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
}

/** Caractères couverts, d'après la meilleure sous-table Unicode de « cmap ». */
function readCmap(b: Uint8Array | undefined): CodepointRanges {
  if (!b || b.length < 4) return [];
  const v = view(b);
  const n = v.getUint16(2);
  let best = -1;
  let bestScore = -1;
  for (let i = 0; i < n; i++) {
    const r = 4 + i * 8;
    if (r + 8 > b.length) break;
    const platform = v.getUint16(r);
    const encoding = v.getUint16(r + 2);
    const off = v.getUint32(r + 4);
    if (off + 2 > b.length) continue;
    const format = v.getUint16(off);
    let score = -1;
    if (format === 12 && (platform === 3 || platform === 0)) score = 3;
    else if (format === 4 && ((platform === 3 && encoding === 1) || platform === 0)) score = 2;
    else if (format === 4 && platform === 3 && encoding === 0) score = 1;
    if (score > bestScore) {
      bestScore = score;
      best = off;
    }
  }
  if (best < 0) return [];
  const ranges: CodepointRanges = [];
  const push = (a: number, z: number): void => {
    if (z < a) return;
    const last = ranges[ranges.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], z);
    else ranges.push([a, z]);
  };
  const format = v.getUint16(best);
  if (format === 12) {
    const groups = v.getUint32(best + 12);
    const raw: [number, number][] = [];
    for (let i = 0; i < groups && best + 16 + i * 12 + 12 <= b.length; i++) {
      const g = best + 16 + i * 12;
      raw.push([v.getUint32(g), v.getUint32(g + 4)]);
    }
    raw.sort((x, y) => x[0] - y[0]);
    for (const [a, z] of raw) push(a, Math.min(z, 0x10ffff));
  } else {
    const segX2 = v.getUint16(best + 6);
    const ends = best + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const offsets = deltas + segX2;
    if (offsets + segX2 > b.length) return [];
    for (let i = 0; i < segX2 / 2; i++) {
      const end = v.getUint16(ends + i * 2);
      const start = v.getUint16(starts + i * 2);
      const delta = v.getUint16(deltas + i * 2);
      const ro = v.getUint16(offsets + i * 2);
      if (start === 0xffff) continue;
      if (ro === 0) {
        // Chaque caractère a un glyphe sauf celui qui tombe sur le glyphe 0.
        const zeroAt = (65536 - delta) & 0xffff;
        if (zeroAt >= start && zeroAt <= end) {
          push(start, zeroAt - 1);
          push(zeroAt + 1, end);
        } else push(start, end);
      } else {
        let runStart = -1;
        for (let c = start; c <= end; c++) {
          const at = offsets + i * 2 + ro + (c - start) * 2;
          const glyph = at + 2 <= b.length ? v.getUint16(at) : 0;
          if (glyph !== 0 && runStart < 0) runStart = c;
          if (glyph === 0 && runStart >= 0) {
            push(runStart, c - 1);
            runStart = -1;
          }
        }
        if (runStart >= 0) push(runStart, end);
      }
    }
  }
  return ranges;
}

/** Le caractère est-il couvert par ces plages ? (recherche dichotomique) */
export function coversCodepoint(ranges: CodepointRanges, cp: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, z] = ranges[mid]!;
    if (cp < a) hi = mid - 1;
    else if (cp > z) lo = mid + 1;
    else return true;
  }
  return false;
}

const SCRIPT_PROBES: [FontScript, number[]][] = [
  ['latin', [0x41, 0x61, 0xe9]],
  ['grec', [0x3b1, 0x3a9]],
  ['cyrillique', [0x416, 0x44f]],
  ['arabe', [0x627, 0x645]],
  ['hebreu', [0x5d0, 0x5e9]],
  ['kana', [0x3042, 0x30a2]],
  ['kanji', [0x4e00, 0x65e5, 0x672c]],
  ['hangul', [0xac00, 0xd55c]],
];

export function scriptsOf(ranges: CodepointRanges): FontScript[] {
  return SCRIPT_PROBES.filter(([, cps]) => cps.every((c) => coversCodepoint(ranges, c))).map(
    ([s]) => s,
  );
}

const FREE_LICENCES: [RegExp, string][] = [
  [/open font licen[sc]e|\bOFL\b|scripts\.sil\.org\/OFL|openfontlicense\.org/i, 'OFL 1.1'],
  [/apache licen[sc]e|apache\.org\/licenses/i, 'Apache 2.0'],
  [/IPA Font Licen[sc]e|ipa\.go\.jp|moji\.or\.jp/i, 'IPA'],
  [/ubuntu font licen[sc]e/i, 'Ubuntu Font Licence'],
  [
    /(GNU|GPL|General Public License)[\s\S]*(font exception|special exception|embed)/i,
    'GPL + exception',
  ],
  [/bitstream vera|dejavu|arev fonts/i, 'Libre (Bitstream Vera)'],
  [/creativecommons\.org\/publicdomain|\bCC0\b|public domain/i, 'Domaine public'],
  [/\bMIT licen[sc]e|opensource\.org\/licenses\/MIT/i, 'MIT'],
  [
    /creativecommons\.org\/licenses\/by\/|Creative Commons Attribution(?! ?-? ?NonCommercial)/i,
    'CC BY',
  ],
  [/GUST Font License/i, 'GUST'],
];

/** Interprète la licence écrite dans la police (champs 13 et 14, copyright, fsType). */
export function classifyLicence(f: {
  licenceText: string;
  licenceUrl: string;
  copyright: string;
  manufacturer: string;
  fsType: number;
}): { licence: FontLicence; licenceName: string } {
  const text = `${f.licenceText}\n${f.licenceUrl}\n${f.copyright}`;
  for (const [re, name] of FREE_LICENCES)
    if (re.test(text)) return { licence: 'libre', licenceName: name };
  // Bits 0-3 de fsType : 0x2 seul = « Restricted License embedding ».
  if ((f.fsType & 0x0f) === 0x2) return { licence: 'restreinte', licenceName: 'Partage interdit' };
  const vendor = vendorName(f);
  if (vendor) return { licence: 'commerciale', licenceName: vendor };
  return { licence: 'inconnue', licenceName: '' };
}

function vendorName(f: {
  licenceText: string;
  licenceUrl: string;
  copyright: string;
  manufacturer: string;
}): string {
  if (f.manufacturer) return f.manufacturer.slice(0, 40);
  const m =
    /(?:©|\(c\)|copyright)\s*(?:\d{4}(?:\s*[-–,]\s*\d{4})*\s*)?(?:by\s+)?([^.,;\n]{2,40})/i.exec(
      f.copyright,
    );
  if (m?.[1] && (f.licenceText || f.licenceUrl || /all rights reserved/i.test(f.copyright)))
    return m[1].trim();
  if (f.licenceText || f.licenceUrl) return m?.[1]?.trim() ?? 'Commerciale';
  return '';
}

/** Graisse OpenType → mot-clé ASS/JASSUB (« bold », « light »…). */
export function weightKeyword(weight: number): string {
  const words = [
    'thin',
    'extralight',
    'light',
    'regular',
    'medium',
    'semibold',
    'bold',
    'extrabold',
    'black',
  ];
  return words[Math.min(8, Math.max(0, Math.ceil(weight / 100) - 1))]!;
}

/** Police d'une famille la plus proche du style demandé (gras, italique). */
export function pickFace<T extends { family: string; weight: number; italic: boolean }>(
  faces: T[],
  family: string,
  bold: boolean,
  italic: boolean,
): T | undefined {
  const name = family.trim().replace(/^@/, '').toLowerCase();
  const same = faces.filter((f) => f.family.toLowerCase() === name);
  if (!same.length) return undefined;
  const want = bold ? 700 : 400;
  return [...same].sort(
    (a, b) =>
      Number(a.italic !== italic) * 1000 +
      Math.abs(a.weight - want) -
      (Number(b.italic !== italic) * 1000 + Math.abs(b.weight - want)),
  )[0];
}

/** Ordre d'affichage et de recherche des provenances. */
export const FONT_SOURCE_ORDER: FontSource[] = ['user', 'group', 'instance', 'builtin'];
