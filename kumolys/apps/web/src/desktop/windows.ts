/**
 * Gestionnaire de fenêtres du bureau : état pur et réducteur, sans DOM,
 * pour pouvoir le tester et le faire évoluer (persistance serveur, temps réel).
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Dernière géométrie mémorisée d'une application : position, taille, plein écran. */
export interface SavedGeometry extends Rect {
  maximized?: boolean;
}

/** Fichier ouvert dans une fenêtre (applications qui éditent un fichier). */
export interface WindowFile {
  space: string;
  path: string;
  name: string;
  /** Un dossier (projet de Kumolys Code). */
  isDir?: boolean;
}

export interface WindowState extends Rect {
  id: number;
  appId: string;
  title: string;
  file?: WindowFile;
  /** Fichier à ouvrir dans une fenêtre déjà ouverte (projet de Kumolys Code). */
  request?: { path: string; seq: number };
  /**
   * Cible à montrer (lien d'une notification, `<appId>:<cible>` sans le préfixe) ;
   * `seq` change à chaque demande, même pour la même cible.
   */
  target?: { value: string; seq: number };
  /** Liste de lecture de départ (Kumolys Media Player : plusieurs fichiers ou un dossier). */
  playlist?: WindowFile[];
  /**
   * L'app a quitté sa page d'accueil sans fichier (document vierge, lecteur vide…). Pas gardé
   * pour la session : après un rechargement, la fenêtre sans fichier revient à l'accueil.
   */
  started?: boolean;
  /**
   * La fenêtre montre l'accueil de son app par-dessus son document, resté ouvert derrière
   * (apps ex-Craft : bouton « Accueil » de la barre de titre). Pas gardé pour la session.
   */
  homeOver?: boolean;
  z: number;
  minimized: boolean;
  maximized: boolean;
}

export interface WindowsState {
  windows: WindowState[];
  nextId: number;
  nextZ: number;
  /** Nombre de fenêtres ouvertes en cascade, pour décaler les suivantes. */
  cascade: number;
}

export const MIN_WIDTH = 360;
export const MIN_HEIGHT = 240;
/** Partie de la barre de titre qui doit rester visible quand on déplace une fenêtre. */
const KEEP_VISIBLE = 80;

export const initialWindows: WindowsState = { windows: [], nextId: 1, nextZ: 1, cascade: 0 };

export type WindowAction =
  | {
      type: 'open';
      appId: string;
      title: string;
      size: Size;
      /** Dernière position et taille connues de cette application, si mémorisées. */
      saved?: SavedGeometry;
      desk: Size;
      /** Ouvre toujours une nouvelle fenêtre, même si l'application en a déjà une. */
      newWindow?: boolean;
      /**
       * Fichier à ouvrir : une fenêtre par fichier (celle qui l'a déjà ouvert passe
       * devant), toujours une nouvelle sinon.
       */
      file?: WindowFile;
      /** Cible à montrer dans l'application (lien d'une notification). */
      target?: string;
      /** Liste de lecture de départ : toujours une nouvelle fenêtre. */
      playlist?: WindowFile[];
    }
  | { type: 'focus'; id: number }
  | { type: 'close'; id: number }
  | { type: 'minimize'; id: number }
  | { type: 'restore'; id: number }
  | { type: 'toggleMaximize'; id: number }
  | { type: 'setRect'; id: number; rect: Rect; desk: Size }
  | { type: 'setTitle'; id: number; title: string }
  | { type: 'openIn'; id: number; path: string }
  /** La fenêtre ouvre un fichier (accueil d'une application qui en choisit un). */
  | { type: 'setFile'; id: number; file: WindowFile; title: string }
  /** L'app quitte sa page d'accueil sans fichier. */
  | { type: 'start'; id: number }
  /** La fenêtre revient à la page d'accueil de son app (sans fichier ni cible). */
  | { type: 'home'; id: number; title: string }
  /** Accueil de l'app par-dessus le document de la fenêtre (`on`), ou retour au document. */
  | { type: 'homeOver'; id: number; on: boolean }
  | { type: 'closeAll' }
  /** Fenêtres retrouvées après un rechargement de la page (même session). */
  | { type: 'hydrate'; windows: WindowState[]; desk: Size };

/** Garde une fenêtre de taille raisonnable et sa barre de titre atteignable. */
export function clampRect(rect: Rect, desk: Size): Rect {
  const width = Math.max(MIN_WIDTH, Math.min(rect.width, Math.max(MIN_WIDTH, desk.width)));
  const height = Math.max(MIN_HEIGHT, Math.min(rect.height, Math.max(MIN_HEIGHT, desk.height)));
  const x = Math.min(Math.max(rect.x, KEEP_VISIBLE - width), desk.width - KEEP_VISIBLE);
  const y = Math.min(Math.max(rect.y, 0), Math.max(0, desk.height - 40));
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function topmostVisible(windows: WindowState[]): WindowState | undefined {
  return windows
    .filter((w) => !w.minimized)
    .reduce<WindowState | undefined>((top, w) => (!top || w.z > top.z ? w : top), undefined);
}

/** Fenêtre active : la plus haute des fenêtres non réduites. */
export function focusedWindow(state: WindowsState): WindowState | undefined {
  return topmostVisible(state.windows);
}

function raise(state: WindowsState, id: number, patch: Partial<WindowState> = {}): WindowsState {
  return {
    ...state,
    nextZ: state.nextZ + 1,
    windows: state.windows.map((w) => (w.id === id ? { ...w, ...patch, z: state.nextZ } : w)),
  };
}

export function windowsReducer(state: WindowsState, action: WindowAction): WindowsState {
  switch (action.type) {
    case 'open': {
      if (action.playlist) {
        // Nouvelle liste de lecture : nouvelle fenêtre.
      } else if (action.file) {
        const { space, path } = action.file;
        const same = state.windows.find(
          (w) => w.appId === action.appId && w.file?.space === space && w.file.path === path,
        );
        if (same) return raise(state, same.id, { minimized: false });
      } else if (!action.newWindow) {
        const existing = state.windows
          .filter((w) => w.appId === action.appId)
          .reduce<WindowState | undefined>((top, w) => (!top || w.z > top.z ? w : top), undefined);
        if (existing)
          return raise(state, existing.id, {
            minimized: false,
            ...(action.target !== undefined
              ? { target: { value: action.target, seq: state.nextZ } }
              : {}),
          });
      }
      const sameApp = state.windows.some((w) => w.appId === action.appId);
      let rect: Rect;
      const saved = action.saved && !sameApp ? action.saved : undefined;
      if (saved) {
        rect = saved;
      } else {
        const width = Math.min(action.size.width, action.desk.width - 24);
        const height = Math.min(action.size.height, action.desk.height - 16);
        const offset = state.cascade * 28;
        rect = {
          x: (action.desk.width - width) / 2 - 60 + offset,
          y: 30 + state.cascade * 26,
          width,
          height,
        };
      }
      const win: WindowState = {
        id: state.nextId,
        appId: action.appId,
        title: action.title,
        ...(action.file ? { file: action.file } : {}),
        ...(action.target !== undefined
          ? { target: { value: action.target, seq: state.nextZ } }
          : {}),
        ...(action.playlist ? { playlist: action.playlist } : {}),
        ...clampRect(rect, action.desk),
        z: state.nextZ,
        minimized: false,
        maximized: saved?.maximized === true,
      };
      return {
        windows: [...state.windows, win],
        nextId: state.nextId + 1,
        nextZ: state.nextZ + 1,
        cascade: (state.cascade + 1) % 5,
      };
    }
    case 'focus': {
      const win = state.windows.find((w) => w.id === action.id);
      if (!win || (focusedWindow(state)?.id === win.id && !win.minimized)) return state;
      return raise(state, action.id, { minimized: false });
    }
    case 'restore':
      return raise(state, action.id, { minimized: false });
    case 'close':
      return { ...state, windows: state.windows.filter((w) => w.id !== action.id) };
    case 'openIn': {
      const win = state.windows.find((w) => w.id === action.id);
      if (!win) return state;
      return raise(state, action.id, {
        minimized: false,
        request: { path: action.path, seq: (win.request?.seq ?? 0) + 1 },
      });
    }
    case 'setFile':
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id
            ? { ...w, file: action.file, title: action.title, homeOver: undefined }
            : w,
        ),
      };
    case 'homeOver': {
      const win = state.windows.find((w) => w.id === action.id);
      if (!win || (action.on && !win.file)) return state;
      const raised = raise(state, action.id, { minimized: false });
      return {
        ...raised,
        windows: raised.windows.map((w) =>
          w.id === action.id ? { ...w, homeOver: action.on || undefined } : w,
        ),
      };
    }
    case 'start':
      return {
        ...state,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, started: true } : w)),
      };
    case 'home': {
      if (!state.windows.some((w) => w.id === action.id)) return state;
      const raised = raise(state, action.id, { minimized: false });
      return {
        ...raised,
        windows: raised.windows.map((w) => {
          if (w.id !== action.id) return w;
          const {
            file: _f,
            playlist: _p,
            target: _t,
            request: _r,
            started: _s,
            homeOver: _h,
            ...rest
          } = w;
          return { ...rest, title: action.title };
        }),
      };
    }
    case 'setTitle': {
      const win = state.windows.find((w) => w.id === action.id);
      if (!win || win.title === action.title) return state;
      return {
        ...state,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, title: action.title } : w)),
      };
    }
    case 'minimize':
      return {
        ...state,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, minimized: true } : w)),
      };
    case 'toggleMaximize': {
      const win = state.windows.find((w) => w.id === action.id);
      if (!win) return state;
      return raise(state, action.id, { maximized: !win.maximized, minimized: false });
    }
    case 'setRect':
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id ? { ...w, ...clampRect(action.rect, action.desk) } : w,
        ),
      };
    case 'closeAll':
      return { ...state, windows: [], cascade: 0 };
    case 'hydrate': {
      if (action.windows.length === 0) return state;
      // Les fenêtres retrouvées passent derrière celles déjà ouvertes, dans leur ordre d'avant.
      const restored = [...action.windows]
        .sort((a, b) => a.z - b.z)
        .map((w, i) => ({
          ...w,
          ...clampRect(w, action.desk),
          id: state.nextId + i,
          z: i + 1,
        }));
      const shift = restored.length;
      return {
        windows: [...restored, ...state.windows.map((w) => ({ ...w, z: w.z + shift }))],
        nextId: state.nextId + restored.length,
        nextZ: state.nextZ + shift,
        cascade: state.cascade,
      };
    }
  }
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function isRect(value: unknown): value is Rect {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return [r.x, r.y, r.width, r.height].every(isFiniteNumber);
}

function readJson(storage: Storage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage indisponible (navigation privée, quota…) : on ne mémorise pas.
  }
}

/** Mémorise la dernière position et taille de chaque application, par compte, dans le navigateur. */
export class GeometryStore {
  private readonly key: string;

  constructor(userId: number) {
    this.key = `kumolys:fenetres:${userId}`;
  }

  private readAll(): Record<string, unknown> {
    const parsed = readJson(localStorage, this.key);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  }

  get(appId: string): SavedGeometry | undefined {
    const rect = this.readAll()[appId];
    if (!isRect(rect)) return undefined;
    const { x, y, width, height } = rect;
    return (rect as SavedGeometry).maximized === true
      ? { x, y, width, height, maximized: true }
      : { x, y, width, height };
  }

  set(appId: string, win: SavedGeometry): void {
    const all = this.readAll();
    all[appId] = {
      x: win.x,
      y: win.y,
      width: win.width,
      height: win.height,
      ...(win.maximized ? { maximized: true } : {}),
    };
    writeJson(localStorage, this.key, all);
  }
}

/** Fenêtre gardée pour la session : ce qu'il faut pour la rouvrir, sans les demandes passagères. */
type StoredWindow = Pick<
  WindowState,
  | 'appId'
  | 'title'
  | 'file'
  | 'playlist'
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'z'
  | 'minimized'
  | 'maximized'
>;

function isWindowFile(value: unknown): value is WindowFile {
  if (typeof value !== 'object' || value === null) return false;
  const f = value as Record<string, unknown>;
  return (
    typeof f.space === 'string' &&
    typeof f.path === 'string' &&
    typeof f.name === 'string' &&
    (f.isDir === undefined || typeof f.isDir === 'boolean')
  );
}

function cleanFile(f: WindowFile): WindowFile {
  return { space: f.space, path: f.path, name: f.name, ...(f.isDir ? { isDir: true } : {}) };
}

/** Relit une fenêtre gardée ; `undefined` si l'entrée est abîmée. */
function parseStoredWindow(value: unknown): StoredWindow | undefined {
  if (!isRect(value)) return undefined;
  const w = value as unknown as Record<string, unknown>;
  if (typeof w.appId !== 'string' || typeof w.title !== 'string' || !isFiniteNumber(w.z))
    return undefined;
  if (w.file !== undefined && !isWindowFile(w.file)) return undefined;
  if (w.playlist !== undefined && !(Array.isArray(w.playlist) && w.playlist.every(isWindowFile)))
    return undefined;
  return {
    appId: w.appId,
    title: w.title,
    ...(w.file ? { file: cleanFile(w.file) } : {}),
    ...(w.playlist ? { playlist: w.playlist.map(cleanFile) } : {}),
    x: w.x as number,
    y: w.y as number,
    width: w.width as number,
    height: w.height as number,
    z: w.z,
    minimized: w.minimized === true,
    maximized: w.maximized === true,
  };
}

const SESSION_PREFIX = 'kumolys:session-fenetres:';

/**
 * Fenêtres ouvertes (et leurs fichiers) du compte, gardées dans le navigateur pour les rouvrir
 * après un rechargement de la page ; effacées à la déconnexion ({@link clearWindowSession}).
 */
export class WindowSessionStore {
  private readonly key: string;

  constructor(userId: number) {
    this.key = `${SESSION_PREFIX}${userId}`;
  }

  load(): WindowState[] {
    const parsed = readJson(localStorage, this.key);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value, i) => {
      const w = parseStoredWindow(value);
      return w ? [{ ...w, id: i + 1 }] : [];
    });
  }

  save(windows: WindowState[]): void {
    if (windows.length === 0) {
      this.clear();
      return;
    }
    const stored: StoredWindow[] = windows.map((w) => ({
      appId: w.appId,
      title: w.title,
      ...(w.file ? { file: cleanFile(w.file) } : {}),
      ...(w.playlist ? { playlist: w.playlist.map(cleanFile) } : {}),
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
      z: w.z,
      minimized: w.minimized,
      maximized: w.maximized,
    }));
    writeJson(localStorage, this.key, stored);
  }

  clear(): void {
    try {
      localStorage.removeItem(this.key);
    } catch {
      // Stockage indisponible : rien à effacer.
    }
  }
}

/** À la déconnexion : oublie les fenêtres ouvertes du compte (la géométrie des apps reste). */
export function clearWindowSession(userId: number): void {
  new WindowSessionStore(userId).clear();
}
