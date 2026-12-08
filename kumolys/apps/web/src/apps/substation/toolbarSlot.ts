import { useSyncExternalStore } from 'react';

/**
 * Emplacement à droite de la barre de la grille de sous-titres, où Kumolys place l'état
 * d'enregistrement et les avatars des co-éditeurs. Sur le bureau, les menus de Substation
 * passent dans la barre du haut et l'en-tête de l'éditeur disparaît : ces informations
 * restent ainsi visibles sans en-tête en doublon.
 */
export const TOOLBAR_SLOT_ID = 'ms-toolbar-slot';

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

const noSubscribe = () => () => {};
const findSlot = () => document.getElementById(TOOLBAR_SLOT_ID);
const none = () => null;

/** L'élément de l'emplacement, ou `null` tant que la grille n'est pas affichée. */
export function useToolbarSlot(enabled = true): HTMLElement | null {
  return useSyncExternalStore(enabled ? subscribe : noSubscribe, enabled ? findSlot : none, none);
}
