import { parseKumolysMedia } from './waveform/media';

/**
 * Lien vidéo externe d'un projet Substation : seulement http(s), sans identifiants dans l'URL.
 * Le serveur refait sa propre vérification (adresses privées, protocoles ffmpeg) avant d'y toucher.
 */
export function isAllowedVideoUrl(value: string): boolean {
  // Vidéo choisie dans Kumolys (lue avec les droits de chacun).
  if (parseKumolysMedia(value)) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  return value.length <= 2048;
}
