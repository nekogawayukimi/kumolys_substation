/**
 * Appels relayés depuis une fenêtre de l'ordinateur : parcourir les fichiers de l'instance,
 * afficher la photo de son compte (pastille « vous », Substation 1.1.3) et lire une vidéo choisie (jamais ce qui dépend du fichier local ouvert, dont l'identifiant
 * n'existe pas sur l'instance).
 */
export const LOCAL_PROXIED =
  /^\/api\/v1\/(files\/(spaces|list|stat|search|recent|favorites)|files\/\d+\/content|substation\/(media-peaks|media-info|readable-copy)\/\d+(\/file)?|fonts|fonts\/\d+\/(file|coverage)|avatars\/\d+\/[\w-]{1,16})$/;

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
 * comme la forme d'onde restaient bloquées (vidéo noire, 0 %). L'instance est donc lue par
 * morceaux bornés, l'un après l'autre et seulement quand le lecteur en veut la suite.
 *
 * Substation 1.1.3 : le lecteur reçoit pourtant une réponse complète (« bytes N-fin/total »),
 * comme d'un vrai serveur. En 1.1.2, il recevait le morceau tel quel et ne savait plus aller
 * ailleurs dans la vidéo : chaque créneau relisait le début.
 */
export const MEDIA = /^\/api\/v1\/(files\/\d+\/content|substation\/readable-copy\/\d+\/file)$/;
export const MEDIA_CHUNK = 4 * 1024 * 1024;

/** Début demandé par « bytes=N- » (reste du fichier), sinon null. */
export function openRangeStart(range: string | null): number | null {
  const m = range ? /^bytes=(\d+)-$/.exec(range.trim()) : null;
  return m ? Number(m[1]) : null;
}

export function boundedRange(range: string | null): string | null {
  const start = openRangeStart(range);
  if (start === null) return range;
  return `bytes=${start}-${start + MEDIA_CHUNK - 1}`;
}

const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;

/**
 * Réponse au lecteur pour « bytes=start- » : le premier morceau est demandé tout de suite
 * (statut, en-têtes et taille du fichier), les suivants au fil de la lecture. Une réponse
 * autre qu'un morceau attendu est rendue telle quelle (erreur, serveur sans plages…).
 */
export async function chunkedMedia(
  fetchChunk: (range: string) => Promise<Response>,
  start: number,
): Promise<Response> {
  const get = (from: number) => fetchChunk(`bytes=${from}-${from + MEDIA_CHUNK - 1}`);
  const first = await get(start);
  const cr = CONTENT_RANGE.exec(first.headers.get('content-range') ?? '');
  if (first.status !== 206 || !cr || !first.body || Number(cr[1]) !== start) return first;
  const total = Number(cr[3]);
  let next = Number(cr[2]) + 1;
  let reader = first.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (!done) {
          controller.enqueue(value);
          return;
        }
        if (next >= total) {
          controller.close();
          return;
        }
        const res = await get(next);
        const m = CONTENT_RANGE.exec(res.headers.get('content-range') ?? '');
        if (res.status !== 206 || !m || !res.body || Number(m[1]) !== next) {
          await res.body?.cancel().catch(() => undefined);
          controller.error(new Error(`Morceau de vidéo refusé (${res.status}).`));
          return;
        }
        next = Number(m[2]) + 1;
        reader = res.body.getReader();
      }
    },
    cancel() {
      return reader.cancel().catch(() => undefined);
    },
  });
  const headers = new Headers(first.headers);
  headers.set('content-range', `bytes ${start}-${total - 1}/${total}`);
  headers.set('content-length', String(total - start));
  headers.set('accept-ranges', 'bytes');
  return new Response(body, { status: 206, statusText: first.statusText, headers });
}
