import { parseKumolysMedia } from './waveform/media';

/**
 * Vidéo partagée d'un projet Substation : seulement une vidéo ou un audio choisi dans Kumolys
 * (lu avec les droits de chacun). L'import par lien externe (lien direct, flux HLS .m3u8) a été
 * retiré : un ancien lien enregistré dans un projet ou un .ass est ignoré.
 */
export function isAllowedVideoUrl(value: string): boolean {
  return parseKumolysMedia(value) !== null;
}
