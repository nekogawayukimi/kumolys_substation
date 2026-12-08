import { useEffect, useState } from 'react';

/**
 * Téléphone : écran étroit (portrait), ou écran tactile de faible hauteur (paysage). Les
 * tablettes gardent les panneaux de l'ordinateur, avec des cibles agrandies.
 */
export const PHONE_QUERY = '(max-width: 640px), (max-height: 520px) and (pointer: coarse)';
/** Téléphone tourné : mode calage (vidéo à gauche, grande forme d'onde à droite). */
export const PHONE_LANDSCAPE_QUERY =
  '(max-height: 520px) and (pointer: coarse) and (orientation: landscape)';

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export const usePhoneLayout = () => useMedia(PHONE_QUERY);
export const usePhoneLandscape = () => useMedia(PHONE_LANDSCAPE_QUERY);
