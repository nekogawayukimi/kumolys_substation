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
