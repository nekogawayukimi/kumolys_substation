/**
 * Registre des applications : chaque application du bureau est décrite par un
 * manifeste. Ajouter une application = ajouter un manifeste, sans toucher au cœur.
 */

/** Comment l'application s'affiche dans sa fenêtre. */
export type AppKind =
  /** Composant React interne au bureau. */
  | 'internal'
  /** Application web servie en statique sous /apps/<id>/, dans une iframe de même origine. */
  | 'static'
  /** Service externe ouvert dans une fenêtre, connecté par le SSO Kumolys. */
  | 'external';

/** Thème de l'intérieur de la fenêtre. */
export type AppTheme =
  /** Bleu marine du bureau (Fichiers, Réglages, Administration). */
  | 'desktop'
  /** Sombre façon Adobe (#1b1b1b, accent #3d8bfd) : Substation, Mail, Kumolys Cal, Craft… */
  | 'app';

/** Disponibilité de l'application dans cette version. */
export type AppStatus = 'disponible' | 'bientot';

export interface AppManifest {
  /** Identifiant stable : lettres minuscules, chiffres et tirets. */
  id: string;
  /** Nom affiché dans le dock et la barre de menu. */
  name: string;
  /** Icône intégrée (clé connue du bureau). */
  icon: string;
  /** Dégradé de fond de l'icône dans le dock : [clair, foncé]. */
  colors: [string, string];
  kind: AppKind;
  theme: AppTheme;
  status: AppStatus;
  /** Groupe dans le dock : les groupes sont séparés par un trait. */
  dockGroup: 'base' | 'craft' | 'systeme';
  /** Réservée aux administrateurs (cachée aux autres, refusée côté serveur). */
  adminOnly: boolean;
  /** Plusieurs fenêtres de cette application peuvent être ouvertes en même temps. */
  multiWindow: boolean;
  /** Taille de fenêtre par défaut, en pixels. */
  defaultSize: { width: number; height: number };
  /** Extensions de fichiers ouvertes par l'application (minuscules, sans point). */
  fileExtensions: string[];
  /**
   * Autres extensions que l'application sait ouvrir quand on le lui demande (son « Ouvrir… », ses
   * fichiers récents), sans en être l'application par défaut : le double-clic reste à celle qui les
   * revendique dans `fileExtensions` (ex. les PNG à Kumolys Images, modifiables dans Photosheep).
   */
  alsoOpens?: string[];
  /** Menus affichés dans la barre de menu quand l'application est active. */
  menus: string[];
  /** Phrase de description (fenêtre « À propos », administration). */
  description: string;
  /**
   * App ex-Craft co-éditée par journal de commandes (`ops:*`) : plusieurs personnes modifient
   * le même fichier en même temps. Sans ce drapeau, une personne à la fois (verrou).
   */
  coedit?: boolean;
  /**
   * App réservée : visible seulement des comptes qui ont un rôle qui la donne (Administration ›
   * Rôles), administrateurs compris. Sans le rôle, elle n'existe pas pour eux (routes en 404).
   */
  requiresRole?: boolean;
}

/** Ce que le serveur renvoie au bureau : le manifeste, filtré pour l'utilisateur. */
export interface AppsResponse {
  apps: AppManifest[];
}

import { IMAGE_EDITABLE_EXTENSIONS, IMAGE_EXTENSIONS } from './images.js';
import { MEDIA_EXTENSIONS } from './media.js';
import { OCTOZIP_EXTENSIONS } from './octozip.js';

const STANDARD_MENUS = ['Fichier', 'Édition', 'Présentation', 'Fenêtre', 'Aide'];

/**
 * Extensions ouvertes par Kumolys Code. Le XML (.xml) reste à Substation (sous-titres TTML) et
 * le SVG à Porygon : Kumolys Code les ouvre par « Ouvrir avec Kumolys Code » dans Fichiers.
 */
export const CODE_EXTENSIONS: string[] = [
  'html',
  'htm',
  'xhtml',
  'css',
  'scss',
  'less',
  'php',
  'phtml',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'mts',
  'cts',
  'json',
  'jsonc',
  'py',
  'pyw',
  'pyi',
  'java',
  'c',
  'h',
  'cpp',
  'cc',
  'cxx',
  'hpp',
  'hh',
  'hxx',
  'xsl',
  'xslt',
  'xsd',
  'dtd',
  'wsdl',
  'xul',
  'sh',
  'bash',
  'yml',
  'yaml',
  'toml',
  'ini',
  'sql',
  'txt',
  'log',
  'env',
  'gitignore',
  'gitattributes',
  'editorconfig',
];

function craft(
  id: string,
  name: string,
  colors: [string, string],
  fileExtensions: string[],
  description: string,
  coedit = false,
  alsoOpens?: string[],
): AppManifest {
  return {
    id,
    name,
    icon: id,
    colors,
    kind: 'static',
    theme: 'app',
    status: 'bientot',
    dockGroup: 'craft',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 900, height: 620 },
    fileExtensions,
    menus: STANDARD_MENUS,
    description,
    ...(coedit ? { coedit } : {}),
    ...(alsoOpens ? { alsoOpens } : {}),
  };
}

/** Extensions qu'une application ouvre : les siennes, puis celles qu'elle sait aussi ouvrir. */
export function openableExtensions(
  app: Pick<AppManifest, 'fileExtensions' | 'alsoOpens'>,
): string[] {
  return [...app.fileExtensions, ...(app.alsoOpens ?? [])];
}

/** Applications livrées avec Kumolys, dans l'ordre du dock par défaut. */
export const BUILTIN_APPS: readonly AppManifest[] = [
  {
    id: 'files',
    name: 'Fichiers',
    icon: 'files',
    colors: ['#5b9cff', '#2a55b8'],
    kind: 'internal',
    theme: 'desktop',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 860, height: 540 },
    fileExtensions: [],
    menus: ['Fenêtre', 'Aide'],
    description: 'Votre espace personnel, les dossiers de groupe et les partages.',
  },
  {
    id: 'mail',
    name: 'Mail',
    icon: 'mail',
    colors: ['#6fb6ff', '#2b6fd6'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 960, height: 600 },
    fileExtensions: [],
    menus: ['Fichier', 'Édition', 'Présentation', 'Message', 'Fenêtre', 'Aide'],
    description: 'La messagerie de votre compte, servie par Meelu.',
  },
  {
    id: 'calendar',
    name: 'Kumolys Cal',
    icon: 'calendar',
    colors: ['#2a3c5e', '#1b2a48'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 900, height: 600 },
    fileExtensions: ['ics'],
    menus: STANDARD_MENUS,
    description:
      'Vos agendas, partagés ou non : réunions et invitations, rappels, modification à plusieurs sans verrou, synchronisés en CalDAV.',
  },
  {
    id: 'contacts',
    name: 'Contacts',
    icon: 'contacts',
    colors: ['#9aa8bf', '#56637d'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 860, height: 540 },
    fileExtensions: ['vcf'],
    menus: STANDARD_MENUS,
    description: 'Vos carnets d’adresses et l’annuaire de l’instance.',
  },
  {
    id: 'substation',
    name: 'Kumolys Substation',
    icon: 'substation',
    colors: ['#ffcf4c', '#e0701e'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 1100, height: 700 },
    fileExtensions: ['ass', 'ssa', 'srt', 'vtt', 'xml', 'ttml', 'ttml2', 'dfxp'],
    menus: [],
    description: 'Solution collaborative d’édition de sous-titres',
  },
  {
    id: 'markdown',
    name: 'Kumolys Markdown',
    icon: 'markdown',
    colors: ['#7d8aa3', '#3b465c'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 980, height: 640 },
    fileExtensions: ['md', 'markdown'],
    menus: STANDARD_MENUS,
    description: 'Éditeur Markdown co-édité en temps réel, avec aperçu.',
  },
  {
    id: 'code',
    name: 'Kumolys Code',
    icon: 'code',
    colors: ['#3ec7a0', '#1b6b8f'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 1180, height: 720 },
    fileExtensions: CODE_EXTENSIONS,
    menus: STANDARD_MENUS,
    description:
      'Environnement de développement : projets, code co-édité, intelligence du code, Git et exécution.',
  },
  {
    id: 'octozip',
    name: 'Kumolys Octozip',
    icon: 'octozip',
    colors: ['#ff7eb6', '#a3195b'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 900, height: 580 },
    fileExtensions: OCTOZIP_EXTENSIONS,
    menus: STANDARD_MENUS,
    description:
      'Gestionnaire d’archives : ouvrir, parcourir, extraire et créer des zip, 7z, rar, tar, gz…',
  },
  {
    id: 'fonts',
    name: 'Kumolys Fonts',
    icon: 'fonts',
    colors: ['#8f72e6', '#2e2160'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 1100, height: 680 },
    fileExtensions: ['ttf', 'otf', 'ttc', 'otc', 'woff', 'woff2'],
    menus: ['Fichier', 'Édition', 'Présentation', 'Police', 'Fenêtre', 'Aide'],
    description:
      'Bibliothèque de polices : importer, partager avec un groupe et utiliser dans les apps (Substation, Code, Markdown).',
  },
  {
    id: 'media',
    name: 'Kumolys Media Player',
    icon: 'media',
    colors: ['#46d1c4', '#1f5fa8'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 960, height: 600 },
    fileExtensions: MEDIA_EXTENSIONS,
    menus: STANDARD_MENUS,
    description:
      'Lecteur audio et vidéo : presque tous les formats, listes de lecture, sous-titres, pistes, vitesse et visionnage à plusieurs.',
  },
  {
    id: 'torrent',
    name: 'Kumolys Torrent',
    icon: 'torrent',
    colors: ['#b5c040', '#5c6418'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 1200, height: 720 },
    fileExtensions: ['torrent'],
    // Réservée au rôle « Téléchargements » (Administration › Rôles).
    requiresRole: true,
    menus: ['Fichier', 'Édition', 'Présentation', 'Transferts', 'Médiathèque', 'Fenêtre', 'Aide'],
    description:
      'Téléchargements BitTorrent et médiathèque : séries, films et musique reconnus, rangés et lus dans Media Player.',
  },
  {
    id: 'images',
    name: 'Kumolys Images',
    icon: 'images',
    colors: ['#ff9a8b', '#c2364a'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'base',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 960, height: 640 },
    fileExtensions: IMAGE_EXTENSIONS,
    menus: STANDARD_MENUS,
    description:
      'Afficheur d’images : zoom, image précédente et suivante, diaporama, rotation, informations et présentation à plusieurs.',
  },
  craft(
    'photocraft',
    'Kumolys Photosheep',
    ['#3c7bf0', '#1d3f9a'],
    ['psd', 'psb', 'tif', 'tiff', 'xcf', 'kra', 'ora'],
    'Retouche d’images et documents Photoshop, co-édités en temps réel.',
    true,
    IMAGE_EDITABLE_EXTENSIONS,
  ),
  craft(
    'vectorcraft',
    'Kumolys Porygon',
    ['#c45be0', '#7a2bb5'],
    ['vectorcraft', 'svg', 'svgz', 'ai', 'eps', 'dxf', 'emf', 'wmf'],
    'Dessin vectoriel : SVG, Illustrator, EPS, co-édité en temps réel.',
    true,
  ),
  craft(
    'wordcraft',
    'Kumolys Newnovel',
    ['#4f6ef0', '#2b47b5'],
    ['docx', 'doc', 'odt', 'rtf'],
    'Traitement de texte : Word, OpenDocument, RTF, co-édité en temps réel.',
    true,
  ),
  craft(
    'gridcraft',
    'Kumolys Celfighter',
    ['#2fbf73', '#147a40'],
    ['xlsx', 'xls'],
    'Tableur : Excel, valeurs et formules, co-édité en temps réel.',
    true,
  ),
  craft(
    'deckcraft',
    'Kumolys Diaporail',
    ['#ff8a3c', '#d0561a'],
    ['pptx', 'ppt'],
    'Présentations : PowerPoint, co-éditées en temps réel.',
    true,
  ),
  craft(
    'figcraft',
    'Kumolys FigUX',
    ['#2cc5b8', '#0b6f6a'],
    ['figcraft', 'fig'],
    'Design d’interfaces et prototypes : cadres, mise en page automatique, composants, co-édités en temps réel.',
    true,
  ),
  craft(
    'designcraft',
    'Kumolys Design',
    ['#6fb36a', '#2f6b3a'],
    ['designcraft', 'idml'],
    'Mise en page : magazines, brochures, affiches, livres, co-édités en temps réel.',
    true,
  ),
  craft(
    'soundcraft',
    'Kumolys Melody',
    ['#ff8a5c', '#2b2f8f'],
    ['scraftz', 'scraft'],
    'Studio audio : enregistrement, montage, mixage, MIDI, co-édités en temps réel.',
    true,
  ),
  craft(
    'pdfcraft',
    'Kumolys PDF',
    ['#e44a5c', '#9a0f28'],
    ['pdf'],
    'PDF : lecture, annotations, organisation, formulaires, co-édité en temps réel.',
    true,
  ),
  {
    id: 'nginx',
    name: 'Kumolys NGINX',
    icon: 'nginx',
    colors: ['#f08a4b', '#b3541e'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'systeme',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 1180, height: 720 },
    fileExtensions: [],
    menus: ['Fichier', 'Édition', 'Présentation', 'Site', 'Serveur', 'Fenêtre', 'Aide'],
    description:
      'Gestion du nginx du serveur : sites, certificats, journaux, historique des versions.',
    requiresRole: true,
  },
  {
    id: 'jsmydata',
    name: 'Kumolys JSMyData',
    icon: 'jsmydata',
    colors: ['#f3c6d3', '#c4527c'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'systeme',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 1240, height: 760 },
    fileExtensions: [],
    menus: ['Fichier', 'Édition', 'Présentation', 'Serveur', 'Fenêtre', 'Aide'],
    description:
      'Administration des bases MySQL, MariaDB et PostgreSQL du serveur, façon phpMyAdmin.',
    requiresRole: true,
  },
  {
    id: 'terminal',
    name: 'Kumolys Terminal',
    icon: 'terminal',
    colors: ['#e6e0f7', '#6b4fd0'],
    kind: 'internal',
    theme: 'app',
    status: 'disponible',
    dockGroup: 'systeme',
    adminOnly: false,
    multiWindow: true,
    defaultSize: { width: 1180, height: 720 },
    fileExtensions: [],
    menus: ['Fichier', 'Édition', 'Présentation', 'Session', 'Fenêtre', 'Aide'],
    description: 'Sessions SSH sur ce serveur (root compris) et sur vos autres serveurs.',
    requiresRole: true,
  },
  {
    id: 'settings',
    name: 'Réglages',
    icon: 'settings',
    colors: ['#8a98b3', '#4a5672'],
    kind: 'internal',
    theme: 'desktop',
    status: 'disponible',
    dockGroup: 'systeme',
    adminOnly: false,
    multiWindow: false,
    defaultSize: { width: 620, height: 460 },
    fileExtensions: [],
    menus: ['Fenêtre', 'Aide'],
    description: 'Votre profil, la sécurité de votre compte et vos appareils connectés.',
  },
  {
    id: 'admin',
    name: 'Administration',
    icon: 'admin',
    colors: ['#8676ff', '#4a39c4'],
    kind: 'internal',
    theme: 'desktop',
    status: 'disponible',
    dockGroup: 'systeme',
    adminOnly: true,
    multiWindow: false,
    defaultSize: { width: 1000, height: 640 },
    fileExtensions: [],
    menus: ['Fenêtre', 'Aide'],
    description:
      'Comptes, groupes, quotas, personnalisation ; plus tard stockages, messagerie et SSO.',
  },
];

/**
 * Verrou d'édition d'un fichier ouvert dans une app ArtCraft (une personne à la fois) :
 * réponse de `POST /craft/locks/:fileId`.
 */
export interface CraftLockResponse {
  /** Cette fenêtre tient le verrou : elle peut enregistrer. */
  editing: boolean;
  /** La personne a le droit de modifier le fichier. */
  canWrite: boolean;
  /** Qui modifie le fichier en ce moment (`self` : la même personne, ailleurs). */
  holder: { name: string; self: boolean } | null;
}

/** Une application vue par l'administration : activée ou non sur l'instance. */
export interface AdminAppInfo {
  id: string;
  name: string;
  description: string;
  icon: string;
  colors: [string, string];
  enabled: boolean;
  /** Fichiers, Réglages et Administration restent toujours actifs. */
  canDisable: boolean;
  /** Livrée et utilisable dans cette version (sinon « bientôt »). */
  available: boolean;
  /** App réservée : noms des rôles qui la donnent (vide : personne ne la voit). */
  roles?: string[];
}

export interface AdminAppsResponse {
  apps: AdminAppInfo[];
}

/** Applications qu'on ne peut pas désactiver : le cœur du bureau. */
export const ALWAYS_ENABLED_APPS: readonly string[] = ['files', 'settings', 'admin'];
