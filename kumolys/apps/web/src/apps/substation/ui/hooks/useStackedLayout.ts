import { useEffect, useState } from 'react';
import { useUiStore } from '../state/uiStore';

/** Marge sous laquelle on considère que le panneau occupe toute la largeur de la fenêtre. */
const FULL_WIDTH_TOLERANCE_PX = 48;
/** Largeur d'un téléphone en portrait (voir ui/phone/usePhoneLayout.ts). */
const PHONE_MAX_WIDTH_PX = 640;

/**
 * Disposition empilée de « Ligne en cours », façon Aegisub (Kumolys 1.1, demande de Yukimi du
 * 07/12/2026) : les champs passent au-dessus de la zone de texte dès que le panneau ne fait pas
 * toute la largeur de la fenêtre. Réglable dans les préférences : automatique, toujours empilée,
 * toujours en ligne.
 */
export function useStackedLayout<T extends HTMLElement>() {
  // Ref par fonction : le panneau peut n'apparaître qu'une fois le projet chargé.
  const [el, ref] = useState<T | null>(null);
  const mode = useUiStore((s) => s.lineEditorLayout);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!el || mode !== 'auto') return;
    const measure = () => {
      const full = document.documentElement.clientWidth;
      // Téléphone (portrait) : toujours empilée, la place manque pour les champs en ligne.
      setNarrow(
        full <= PHONE_MAX_WIDTH_PX ||
          el.getBoundingClientRect().width < full - FULL_WIDTH_TOLERANCE_PX,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [el, mode]);
  const stacked = mode === 'stacked' || (mode === 'auto' && narrow);
  return { ref, stacked };
}
