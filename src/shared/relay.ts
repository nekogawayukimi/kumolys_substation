/**
 * Appels relayés depuis une fenêtre de l'ordinateur : parcourir les fichiers de l'instance et
 * lire une vidéo choisie (jamais ce qui dépend du fichier local ouvert, dont l'identifiant
 * n'existe pas sur l'instance).
 */
export const LOCAL_PROXIED =
  /^\/api\/v1\/(files\/(spaces|list|stat|search|recent|favorites)|files\/\d+\/content|substation\/(media-peaks|media-info|readable-copy)\/\d+(\/file)?|fonts|fonts\/\d+\/(file|coverage))$/;

/**
 * Instance visée par un appel d'une fenêtre de l'ordinateur (accueil : parcourir les fichiers
 * de chaque instance). Sans cet en-tête : la dernière instance jointe.
 */
export const INSTANCE_HEADER = 'x-kumolys-instance';

/** Seule écriture permise depuis l'accueil : créer un projet dans un dossier de l'instance. */
export const LOCAL_POST = /^\/api\/v1\/files\/new$/;

/**
 * Vidéos relayées : le lecteur demande « bytes=N- » (tout le reste du fichier) et ouvre
 * plusieurs demandes à la fois. Sur une connexion lente, chacune gardait une connexion vers
 * l'instance jusqu'à la fin du fichier : Chromium n'en ouvre que 6 par serveur, et la vidéo
 * comme la forme d'onde restaient bloquées (vidéo noire, 0 %). On demande donc des morceaux
 * bornés ; le lecteur redemande la suite tout seul.
 */
export const MEDIA = /^\/api\/v1\/(files\/\d+\/content|substation\/readable-copy\/\d+\/file)$/;
export const MEDIA_CHUNK = 4 * 1024 * 1024;

export function boundedRange(range: string | null): string | null {
  const m = range ? /^bytes=(\d+)-$/.exec(range.trim()) : null;
  if (!m) return range;
  const start = Number(m[1]);
  return `bytes=${start}-${start + MEDIA_CHUNK - 1}`;
}
