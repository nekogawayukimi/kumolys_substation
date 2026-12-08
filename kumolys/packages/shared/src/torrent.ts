/**
 * Kumolys Torrent : client BitTorrent façon qBittorrent et médiathèque (séries, films, musique).
 * Types échangés entre le serveur (`/api/torrent`, `/api/library`) et le bureau.
 */

/** État d'un téléchargement, tel qu'affiché dans la liste. */
export type TorrentState =
  /** Lien magnet : en attente des informations du torrent auprès des pairs. */
  | 'metadata'
  | 'downloading'
  /** Terminé et partagé avec les autres pairs. */
  | 'seeding'
  /** Terminé, partage arrêté (limite atteinte ou pause après la fin). */
  | 'completed'
  | 'paused'
  | 'error';

/** Priorité d'un fichier dans un torrent. */
export type TorrentPriority = 'skip' | 'normal' | 'high' | 'max';
export const TORRENT_PRIORITIES: readonly TorrentPriority[] = ['skip', 'normal', 'high', 'max'];

/** Ce que la médiathèque reconnaît dans un nom de fichier ou de dossier. */
export type RecognizedKind = 'series' | 'movie' | 'music' | 'other';

export interface Recognition {
  kind: RecognizedKind;
  /** Titre de la série, du film ou de l'album. */
  title: string;
  year?: number;
  season?: number;
  /** Épisodes (plusieurs pour un fichier double « S01E01E02 »). */
  episodes?: number[];
  /** Numérotation absolue (anime : « - 13 ») quand il n'y a pas de saison. */
  absolute?: number;
  artist?: string;
  album?: string;
  trackNo?: number;
  discNo?: number;
  /** Titre de l'épisode ou du morceau. */
  itemTitle?: string;
  /** 2160p, 1080p, 720p… */
  quality?: string;
  /** WEB, BluRay, HDTV… */
  source?: string;
  /** Saison complète, intégrale. */
  pack?: boolean;
  /** Confiance de 0 à 100 : sous 85, l'élément attend une vérification (« À ranger »). */
  confidence: number;
}

/** Un fichier d'un torrent. */
export interface TorrentFileInfo {
  index: number;
  path: string;
  length: number;
  progress: number;
  priority: TorrentPriority;
}

/** Destination proposée pour un téléchargement : un espace de Fichiers où la personne écrit. */
export interface TorrentDestination {
  /** Identifiant d'espace de Fichiers (« home », « st:3 »). */
  space: string;
  kind: 'home' | 'group' | 'external';
  name: string;
  /** Dossier de la médiathèque dans cet espace (« /Médiathèque »). */
  libraryPath: string;
  /** Dossier des autres téléchargements (« /Téléchargements »). */
  downloadsPath: string;
  /** Place restante (null : pas de quota). */
  freeBytes: number | null;
}

export interface TorrentPerson {
  id: number;
  name: string;
}

/** Une ligne de la liste des téléchargements. */
export interface TorrentSummary {
  id: number;
  infoHash: string;
  name: string;
  size: number;
  progress: number;
  state: TorrentState;
  /** Octets par seconde. */
  downSpeed: number;
  upSpeed: number;
  /** Secondes restantes (null : inconnu). */
  eta: number | null;
  ratio: number;
  peers: number;
  addedBy: TorrentPerson;
  addedAt: string;
  completedAt: string | null;
  /** Espace et libellé de destination (« Personnel › Médiathèque › Séries »). */
  destination: { space: string; label: string };
  /** Où les fichiers ont été rangés, une fois terminé. */
  organizedLabel: string | null;
  error: string | null;
  recognition: Recognition | null;
  /** Ranger automatiquement à la fin. */
  organize: boolean;
  sequential: boolean;
  /** La personne connectée peut le gérer (l'a ajouté, ou administrateur). */
  canManage: boolean;
}

export interface TorrentPeerInfo {
  address: string;
  client: string;
  progress: number;
  downSpeed: number;
  upSpeed: number;
}

export interface TorrentDetail extends TorrentSummary {
  files: TorrentFileInfo[];
  trackers: string[];
  peerList: TorrentPeerInfo[];
  webSeeds: string[];
  magnet: string;
  comment: string | null;
  pieceLength: number;
  pieces: number;
  downloaded: number;
  uploaded: number;
}

export interface TorrentTotals {
  downSpeed: number;
  upSpeed: number;
  dhtNodes: number;
  ratio: number;
  /** Limites globales en octets par seconde (0 : aucune). */
  downLimit: number;
  upLimit: number;
}

export interface TorrentListResponse {
  torrents: TorrentSummary[];
  totals: TorrentTotals;
}

/** Torrent lu avant d'être ajouté (fichier .torrent, lien magnet ou adresse). */
export interface TorrentInspectResponse {
  /** Jeton à renvoyer à l'ajout (valable une heure). */
  token: string;
  infoHash: string;
  name: string;
  /** 0 tant que les informations d'un lien magnet ne sont pas connues. */
  size: number;
  files: {
    index: number;
    path: string;
    length: number;
    skip: boolean;
    kind: RecognizedKind | 'subtitle' | 'extra';
  }[];
  recognition: Recognition;
  destinations: TorrentDestination[];
  /** Déjà dans la liste. */
  duplicate: boolean;
  /** Avertissements (fichiers exécutables, trackers non autorisés…). */
  warnings: string[];
  /** Le rappel sur le droit d'auteur reste à accepter. */
  noticePending: boolean;
}

export interface TorrentAddRequest {
  token: string;
  space: string;
  organize: boolean;
  sequential: boolean;
  paused: boolean;
  /** Indices des fichiers à ne pas télécharger. */
  skip: number[];
  /** Priorités choisies (indice → priorité). */
  priorities?: Record<string, TorrentPriority>;
  /** Fiche choisie à la main (sinon celle reconnue). */
  recognition?: Recognition;
  notifyGroup?: boolean;
}

// ------------------------------------------------------------------ flux RSS

export interface TorrentFeed {
  id: number;
  url: string;
  title: string;
  lastChecked: string | null;
  lastError: string | null;
  items: number;
}

export interface TorrentFeedItem {
  id: number;
  feedId: number;
  title: string;
  link: string;
  published: string | null;
  /** Règle qui a pris l'élément, et ce qu'elle en a fait. */
  status: 'new' | 'added' | 'ignored' | 'present';
  note: string | null;
}

export interface TorrentRule {
  id: number;
  name: string;
  enabled: boolean;
  mustContain: string;
  mustNotContain: string;
  /** « S02E07- », « 1-12 », vide : tous. */
  episodes: string;
  /** Qualité préférée (« 1080p ») ; vide : toutes. */
  quality: string;
  /** Flux concernés (vide : tous). */
  feedIds: number[];
  space: string;
  /** Ne pas reprendre ce que la médiathèque a déjà. */
  skipPresent: boolean;
  /** Série suivie depuis sa fiche (créée par « Suivre »). */
  followKey: string | null;
  lastMatch: string | null;
}

export interface TorrentRssResponse {
  feeds: TorrentFeed[];
  rules: TorrentRule[];
  items: TorrentFeedItem[];
}

// ------------------------------------------------------------------ recherche

export interface TorrentSearchEngine {
  id: string;
  name: string;
  kind: 'archive' | 'torznab';
}

export interface TorrentSearchResult {
  engine: string;
  name: string;
  size: number;
  seeders: number | null;
  leechers: number | null;
  /** Lien magnet ou adresse du fichier .torrent. */
  link: string;
  /** Page de description. */
  page: string | null;
  /** Déjà dans la médiathèque. */
  present: boolean;
}

export interface TorrentSearchResponse {
  results: TorrentSearchResult[];
  errors: { engine: string; message: string }[];
}

// ------------------------------------------------------------------ réglages

/** Réglages d'instance de Kumolys Torrent (administration). */
export interface TorrentAdminSettings {
  /** Port d'écoute BitTorrent (0 : choisi par le système). */
  port: number;
  dht: boolean;
  /** Limites globales, en Kio/s (0 : aucune). */
  downLimitKiB: number;
  upLimitKiB: number;
  /** Ratio puis durée de partage au-delà desquels le torrent s'arrête (0 : sans limite). */
  seedRatio: number;
  seedDays: number;
  /** Les dossiers serveur que les téléchargements peuvent viser. */
  serverDestinations: number[];
  /** Moteurs de recherche activés (aucun par défaut). */
  searchArchive: boolean;
  torznab: { id: string; name: string; url: string; apiKey: string }[];
  /** Liste blanche de trackers (vide : tous acceptés). */
  trackerWhitelist: string[];
  blockExecutables: boolean;
  /** Rappel sur le droit d'auteur à accepter une fois par personne. */
  copyrightNotice: boolean;
  /** Flux RSS : autoriser les adresses du réseau local. */
  allowPrivateFeeds: boolean;
  /** Fiches et affiches en ligne (TVmaze, MusicBrainz, TMDB avec une clé). */
  onlineMetadata: boolean;
  tmdbApiKey: string;
  templates: { series: string; movie: string; music: string };
}

export const DEFAULT_TORRENT_TEMPLATES = {
  series: 'Séries/{Titre} ({Année})/Saison {SS}/{Titre} - S{SS}E{EE} - {Épisode}',
  movie: 'Films/{Titre} ({Année})/{Titre} ({Année}) - {Qualité}',
  music: 'Musique/{Artiste}/{Année} - {Album}/{NN} - {Morceau}',
} as const;

export const DEFAULT_TORRENT_SETTINGS: TorrentAdminSettings = {
  port: 51413,
  dht: true,
  downLimitKiB: 0,
  upLimitKiB: 0,
  seedRatio: 2,
  seedDays: 7,
  serverDestinations: [],
  searchArchive: false,
  torznab: [],
  trackerWhitelist: [],
  blockExecutables: false,
  copyrightNotice: true,
  allowPrivateFeeds: false,
  onlineMetadata: true,
  tmdbApiKey: '',
  templates: { ...DEFAULT_TORRENT_TEMPLATES },
};

/** Ce que l'app reçoit à l'ouverture. */
export interface TorrentBootResponse {
  isAdmin: boolean;
  noticePending: boolean;
  engines: TorrentSearchEngine[];
  destinations: TorrentDestination[];
  /** Le moteur BitTorrent tourne (sinon : message d'erreur). */
  engineError: string | null;
}

// ------------------------------------------------------------------ médiathèque

export type LibraryKind = 'show' | 'movie' | 'album';

/** Où se trouve un fichier de la médiathèque (pour l'ouvrir dans Media Player). */
export interface LibraryFileRef {
  fileId: number;
  space: string;
  path: string;
  name: string;
  size: number;
}

export interface LibraryProgress {
  position: number;
  duration: number;
  watched: boolean;
}

/** Bibliothèque (dossier surveillé). */
export interface LibrarySource {
  /** `home`, `st:<id>`, ou `src:<id>` pour un dossier ajouté. */
  id: string;
  space: string;
  kind: 'home' | 'group' | 'external';
  name: string;
  path: string;
  /** Dossier ajouté par la personne ou l'administration (sinon : Médiathèque implicite). */
  custom: boolean;
  canWrite: boolean;
  items: number;
}

/** Carte d'une série, d'un film ou d'un album (grilles, rangées de l'accueil). */
export interface LibraryCard {
  kind: LibraryKind;
  /** Clé stable (série : titre normalisé + année). */
  key: string;
  title: string;
  year: number | null;
  /** Pour un album. */
  artist: string | null;
  poster: string | null;
  /** Texte sous la carte (« S01E04 · 31 % téléchargé »). */
  caption: string;
  /** Avancement à afficher sur la carte (0-1), s'il y en a un. */
  progress: number | null;
  badges: string[];
  watched: boolean;
  addedAt: string;
}

export interface LibraryEpisode extends LibraryFileRef {
  season: number;
  episode: number;
  episodeEnd: number | null;
  title: string | null;
  duration: number | null;
  quality: string | null;
  subtitles: string[];
  progress: LibraryProgress | null;
  /** Autres personnes qui l'ont vu (dossiers partagés). */
  watchedBy: TorrentPerson[];
  library: string;
}

export interface LibraryShowDetail {
  key: string;
  title: string;
  year: number | null;
  overview: string | null;
  genres: string[];
  rating: number | null;
  poster: string | null;
  backdrop: string | null;
  libraries: string[];
  size: number;
  seasons: { season: number; episodes: LibraryEpisode[] }[];
  /** Épisodes encore en téléchargement. */
  downloading: { season: number; episode: number; progress: number; torrentId: number }[];
  /** Règle RSS qui suit la série. */
  followed: boolean;
  next: LibraryEpisode | null;
}

export interface LibraryMovieVersion extends LibraryFileRef {
  quality: string | null;
  library: string;
  duration: number | null;
}

export interface LibraryMovieDetail {
  key: string;
  title: string;
  year: number | null;
  overview: string | null;
  genres: string[];
  rating: number | null;
  poster: string | null;
  backdrop: string | null;
  versions: LibraryMovieVersion[];
  subtitles: string[];
  progress: LibraryProgress | null;
}

export interface LibraryTrack extends LibraryFileRef {
  trackNo: number | null;
  discNo: number | null;
  title: string;
  duration: number | null;
  format: string;
  plays: number;
}

export interface LibraryAlbumDetail {
  key: string;
  title: string;
  artist: string;
  year: number | null;
  cover: string | null;
  genres: string[];
  tracks: LibraryTrack[];
  library: string;
  /** Autres albums de l'artiste dans la médiathèque. */
  otherAlbums: { key: string; title: string; year: number | null }[];
}

export interface LibraryHomeResponse {
  resume: (LibraryCard & { file: LibraryFileRef; remaining: number; label: string }) | null;
  nextUp: LibraryCard[];
  recent: LibraryCard[];
  counts: { shows: number; movies: number; albums: number; pending: number };
}

export interface LibraryListResponse {
  cards: LibraryCard[];
}

/** Élément en attente de vérification (« À ranger »). */
export interface LibraryPendingItem {
  /** Fichier (ou premier fichier d'un groupe). */
  fileId: number;
  fileIds: number[];
  space: string;
  path: string;
  name: string;
  recognition: Recognition;
  /** Chemin proposé après rangement. */
  proposedPath: string;
}

export interface LibraryPendingResponse {
  items: LibraryPendingItem[];
  autoCount: number;
}

/** Extensions des fichiers de la médiathèque. */
export const LIBRARY_VIDEO_EXTENSIONS: readonly string[] = [
  'mkv',
  'mp4',
  'm4v',
  'avi',
  'webm',
  'mov',
  'ts',
  'm2ts',
  'wmv',
  'mpg',
  'mpeg',
  'ogv',
];
export const LIBRARY_AUDIO_EXTENSIONS: readonly string[] = [
  'flac',
  'mp3',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'wav',
  'wma',
  'alac',
  'ape',
  'wv',
];
export const LIBRARY_SUBTITLE_EXTENSIONS: readonly string[] = ['ass', 'ssa', 'srt', 'vtt'];

/** Dossier de la médiathèque créé dans chaque espace. */
export const LIBRARY_FOLDER = '/Médiathèque';
export const DOWNLOADS_FOLDER = '/Téléchargements';
export const PENDING_FOLDER = 'À ranger';
