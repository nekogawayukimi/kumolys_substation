/**
 * Appels relayés depuis une fenêtre de l'ordinateur : parcourir les fichiers de l'instance et
 * lire une vidéo choisie (jamais ce qui dépend du fichier local ouvert, dont l'identifiant
 * n'existe pas sur l'instance).
 */
export const LOCAL_PROXIED =
  /^\/api\/v1\/(files\/(spaces|list|stat|search|recent|favorites)|files\/\d+\/content|substation\/(media-peaks|media-info|readable-copy)\/\d+(\/file)?)$/;
