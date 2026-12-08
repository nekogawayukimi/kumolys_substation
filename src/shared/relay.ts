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
