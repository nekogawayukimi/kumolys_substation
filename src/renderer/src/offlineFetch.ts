/**
 * L'éditeur repris de Kumolys appelle l'API de l'instance (réglages, préférences du compte,
 * forme d'onde partagée…) par des adresses relatives `/api/…`. Sans instance connectée, ces
 * appels échouent tout de suite (503) au lieu d'aller chercher des fichiers de l'app.
 * La connexion à une instance (lot suivant) les fera passer par le processus principal.
 */
export function installOfflineFetch(): void {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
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
