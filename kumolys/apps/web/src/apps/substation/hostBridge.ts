/**
 * Demandes de l'éditeur Substation (page dans un cadre de même origine) à sa fenêtre du bureau :
 * « Nouveau sous-titre… », « Ouvrir… » et « Accueil » s'affichent par-dessus la fenêtre, avec
 * Fichiers, puis le fichier choisi s'ouvre dans sa propre fenêtre.
 */
export const SUBSTATION_HOST = {
  newFile: 'kumolys-substation:new',
  open: 'kumolys-substation:open',
  home: 'kumolys-substation:home',
  /** Réglages de Substation, rubrique Scripts (Boîte à outils › Scripts › Gérer les scripts…). */
  scriptSettings: 'kumolys-substation:script-settings',
} as const;

export type SubstationHostRequest = (typeof SUBSTATION_HOST)[keyof typeof SUBSTATION_HOST];

const REQUESTS = new Set<string>(Object.values(SUBSTATION_HOST));

export function isHostRequest(value: unknown): value is SubstationHostRequest {
  return typeof value === 'string' && REQUESTS.has(value);
}

/** Vrai quand l'éditeur tourne dans une fenêtre du bureau (et pas ouvert seul). */
export function hostedInDesktop(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

/** Côté cadre : demande au bureau d'afficher l'accueil, la création ou l'ouverture. */
export function askHost(type: SubstationHostRequest): void {
  if (!hostedInDesktop()) return;
  window.parent.postMessage({ type }, window.location.origin);
}

/** Ouvre un sous-titre de Kumolys dans sa propre fenêtre Substation (piste extraite). */
export const OPEN_FILE_REQUEST = 'kumolys-substation:open-file';

export interface OpenFileRequest {
  type: typeof OPEN_FILE_REQUEST;
  file: { space: string; path: string; name: string };
}

export function isOpenFileRequest(value: unknown): value is OpenFileRequest {
  const v = value as Partial<OpenFileRequest> | null;
  return (
    !!v &&
    v.type === OPEN_FILE_REQUEST &&
    typeof v.file?.space === 'string' &&
    typeof v.file.path === 'string' &&
    typeof v.file.name === 'string'
  );
}

/**
 * Côté cadre : ouvre ce sous-titre dans une nouvelle fenêtre du bureau. Hors du bureau (page
 * ouverte seule), la page passe à ce fichier.
 */
export function askHostOpenFile(file: OpenFileRequest['file']): void {
  if (hostedInDesktop()) {
    window.parent.postMessage(
      { type: OPEN_FILE_REQUEST, file } satisfies OpenFileRequest,
      window.location.origin,
    );
    return;
  }
  const q = new URLSearchParams({ space: file.space, path: file.path, name: file.name });
  window.location.assign(`/substation.html?${q.toString()}`);
}

/** Ouvre une app du bureau (« files:<espace>|<dossier> ») depuis le cadre ou le bureau. */
export function openDesktopLink(link: string): void {
  const target = hostedInDesktop() ? window.parent : window;
  try {
    const Ev = (target as typeof window).CustomEvent;
    target.dispatchEvent(new Ev<string>('kumolys:open-link', { detail: link }));
  } catch {
    // Bureau d'une autre origine : rien à faire.
  }
}
