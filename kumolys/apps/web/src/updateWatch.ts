import { API_PREFIX, type HealthResponse } from '@kumolys/shared';

/**
 * Rechargement de la page après une mise à jour du serveur (1.0.3).
 *
 * Un onglet resté ouvert pendant `update.sh` garde l'ancienne interface : ses modules chargés à
 * la demande (apps, réglages…) n'existent plus sur le serveur, et l'ouverture d'une app échoue.
 * - Un module introuvable (`vite:preloadError`) recharge aussitôt la page, une fois.
 * - Quand le serveur annonce une autre version que celle de la page, la page se recharge dès
 *   que c'est sans risque : onglet caché, ou deux minutes sans clavier ni souris. Les fenêtres
 *   du bureau reviennent ensuite avec leur fichier.
 */

declare const __KUMOLYS_VERSION__: string;

/** Version de l'interface chargée (celle du package.json au moment du build). */
export const PAGE_VERSION: string =
  typeof __KUMOLYS_VERSION__ === 'string' ? __KUMOLYS_VERSION__ : '';

const RELOAD_KEY = 'kumolys:update-reload';
/** Pas deux rechargements automatiques en moins de 30 s (évite une boucle). */
const RELOAD_GUARD_MS = 30_000;
const IDLE_MS = 2 * 60_000;
const CHECK_EVERY_MS = 10 * 60_000;

export interface UpdateWatchDeps {
  win: Window;
  doc: Document;
  storage: Storage | null;
  now: () => number;
  reload: () => void;
  fetchVersion: () => Promise<string | null>;
}

/** Recharge la page, sauf si elle vient déjà de l'être pour la même raison. */
export function reloadOnce(deps: Pick<UpdateWatchDeps, 'storage' | 'now' | 'reload'>): boolean {
  const last = Number(deps.storage?.getItem(RELOAD_KEY) ?? 0);
  if (last && deps.now() - last < RELOAD_GUARD_MS) return false;
  try {
    deps.storage?.setItem(RELOAD_KEY, String(deps.now()));
  } catch {
    // Stockage plein ou interdit : on recharge quand même.
  }
  deps.reload();
  return true;
}

async function serverVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${API_PREFIX}/health`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<HealthResponse>;
    return typeof body.version === 'string' ? body.version : null;
  } catch {
    return null;
  }
}

function defaultDeps(): UpdateWatchDeps {
  let storage: Storage | null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  return {
    win: window,
    doc: document,
    storage,
    now: () => Date.now(),
    reload: () => window.location.reload(),
    fetchVersion: serverVersion,
  };
}

export interface UpdateWatch {
  /** Compare la version du serveur à celle de la page (après une reconnexion, par exemple). */
  check: () => Promise<void>;
  stop: () => void;
}

let active: UpdateWatch | null = null;

/** Demande une comparaison des versions (reconnexion au temps réel après un redémarrage). */
export function requestUpdateCheck(): void {
  void active?.check();
}

/** Installe la surveillance ; `stop` la retire (tests). */
export function watchForUpdates(
  pageVersion: string = PAGE_VERSION,
  deps: UpdateWatchDeps = defaultDeps(),
): UpdateWatch {
  const { win, doc } = deps;
  let pending = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const tryReload = () => {
    if (pending) reloadOnce(deps);
  };
  const armIdle = () => {
    if (!pending) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(tryReload, IDLE_MS);
  };
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') tryReload();
    else void check();
  };
  const onPreloadError = (event: Event) => {
    // Le module demandé appartient à l'ancienne version : la nouvelle page le remplacera.
    if (reloadOnce(deps)) event.preventDefault();
  };

  async function check(): Promise<void> {
    if (!pageVersion || pending) return;
    const version = await deps.fetchVersion();
    if (!version || version === pageVersion) return;
    pending = true;
    if (doc.visibilityState === 'hidden') tryReload();
    else armIdle();
  }

  const activity = ['pointerdown', 'keydown', 'wheel'] as const;
  win.addEventListener('vite:preloadError', onPreloadError);
  doc.addEventListener('visibilitychange', onVisibility);
  for (const type of activity) win.addEventListener(type, armIdle, { passive: true });
  const interval = setInterval(() => void check(), CHECK_EVERY_MS);

  const watch: UpdateWatch = {
    check,
    stop: () => {
      if (active === watch) active = null;
      win.removeEventListener('vite:preloadError', onPreloadError);
      doc.removeEventListener('visibilitychange', onVisibility);
      for (const type of activity) win.removeEventListener(type, armIdle);
      clearInterval(interval);
      clearTimeout(idleTimer);
    },
  };
  active = watch;
  return watch;
}
