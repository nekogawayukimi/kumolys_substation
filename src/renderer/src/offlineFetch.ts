import { LOCAL_PROXIED } from '../../shared/relay';
/**
 * L'éditeur repris de Kumolys appelle l'API de l'instance (réglages, préférences du compte,
 * forme d'onde partagée…) par des adresses relatives `/api/…`. Sans instance connectée, ces
 * appels échouent tout de suite (503) au lieu d'aller chercher des fichiers de l'app.
 * La connexion à une instance (lot suivant) les fera passer par le processus principal.
 */
export function installOfflineFetch(options: { relay?: boolean } = {}): void {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // Fichiers d'une instance connectée (« Ouvrir une vidéo de Kumolys ») : relayés par le
    // processus principal, qui répond lui-même s'il n'y a aucune instance.
    const path = url.startsWith(location.origin) ? url.slice(location.origin.length) : url;
    if (options.relay && LOCAL_PROXIED.test(path.split('?')[0] ?? '')) return original(input, init);
    if (
      /^\/(api|dav|socket\.io)(\/|$)/.test(url) ||
      (/^[a-z]+:\/\/[^/]*\/api\//i.test(url) && url.startsWith(location.origin))
    ) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'offline', message: 'Aucune instance connectée.' } }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    }
    return original(input, init);
  };
}
