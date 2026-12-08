const MENU_EDGE_MARGIN = 8;

/**
 * Recale une position de menu/popover (coin haut-gauche souhaité) pour que le menu reste
 * entièrement visible dans la fenêtre, quelle que soit sa taille réelle une fois rendu.
 * Utilisé pour le menu contextuel (clic droit) de la grille et le menu déroulant des
 * acteurs (Corrigé 12/09/2026) : les deux se positionnaient jusqu'ici sans jamais vérifier
 * qu'ils tenaient dans la fenêtre, ce qui les faisait déborder (et donc être partiellement
 * cachés) quand ils s'ouvraient près du bord droit ou du bas de l'écran.
 *
 * Le recalage est un simple "clamp" (pas un flip vers l'autre côté du point d'ancrage) :
 * le menu glisse vers l'intérieur de la fenêtre le minimum nécessaire pour être entièrement
 * visible, avec une marge de sécurité (`margin`) par rapport aux bords.
 */
export function clampMenuPosition(
  desired: { left: number; top: number },
  size: { width: number; height: number },
  margin: number = MENU_EDGE_MARGIN,
): { left: number; top: number } {
  const maxLeft = window.innerWidth - size.width - margin;
  const maxTop = window.innerHeight - size.height - margin;

  let left = desired.left;
  let top = desired.top;

  // Déborde à droite / en bas : on remonte vers la gauche / le haut.
  if (left > maxLeft) left = maxLeft;
  if (top > maxTop) top = maxTop;

  // Menu plus grand que la fenêtre, ou débordement à gauche / en haut : on ne descend
  // jamais sous la marge minimale.
  if (left < margin) left = margin;
  if (top < margin) top = margin;

  return { left, top };
}
