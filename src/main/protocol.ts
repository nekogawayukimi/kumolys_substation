import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { net, protocol, type Session } from 'electron';
import {
  chunkedMedia,
  INSTANCE_HEADER,
  LOCAL_POST,
  LOCAL_PROXIED,
  MEDIA,
  openRangeStart,
} from '../shared/relay';
import { CLOUD_FONT_PATH, type CloudFontCache } from './fonts';

/**
 * Toutes les fenêtres sont servies par ce protocole : `kumolys-app://substation.invalid/`
 * pour l'ordinateur, `kumolys-app://<instance>/` pour une instance. Chaque instance a ainsi
 * sa propre origine (préférences et stockage séparés), et ses appels `/api` et `/dav` sont
 * relayés par le processus principal, qui ajoute le jeton d'appareil : l'interface ne le
 * voit jamais.
 */
export const SCHEME = 'kumolys-app';
export const LOCAL_HOST = 'substation.invalid';
export const LOCAL_ORIGIN = `${SCHEME}://${LOCAL_HOST}`;

export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

export interface InstanceAccess {
  origin: string;
  token: string;
}

const PROXIED = /^\/(api|dav)\//;

const DROP_REQUEST = ['cookie', 'origin', 'referer', 'authorization', 'host', INSTANCE_HEADER];

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ico': 'image/x-icon',
};

/** Politique des Workers (dont celui des scripts Lua) : rien hors de l'app, pas de code évalué. */
export const WORKER_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; font-src 'self' data: blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'";

export function handleScheme(opts: {
  rendererDir: string;
  devUrl?: string;
  access: (host: string) => InstanceAccess | undefined;
  /** Instance parcourue depuis une fenêtre de l'ordinateur (voir LOCAL_PROXIED). */
  localAccess?: () => InstanceAccess | undefined;
  /** Instance connectée à cette adresse (en-tête INSTANCE_HEADER de l'accueil). */
  instanceAt?: (origin: string) => InstanceAccess | undefined;
  /** Appels vers les instances (session réseau de l'app). */
  fetch: typeof fetch;
  /** Copies lisibles préparées par FFmpeg (`/__media/<jeton>`), propres à chaque hôte. */
  media?: (token: string, host: string) => { file: string; type: string } | undefined;
  /** Polices du cloud gardées pour travailler hors ligne (Préférences › Polices). */
  fontCache?: { cache: CloudFontCache; enabled: () => boolean };
}): void {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url);
    const media = /^\/__media\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (media && opts.media) {
      const found = opts.media(media[1]!, url.host);
      return found ? serveFile(found.file, found.type, req.headers.get('range')) : notFound();
    }
    if (PROXIED.test(url.pathname)) {
      const local = url.host === LOCAL_HOST;
      const wanted = req.headers.get(INSTANCE_HEADER);
      const allowed =
        (LOCAL_PROXIED.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) ||
        (LOCAL_POST.test(url.pathname) && req.method === 'POST');
      const inst = local
        ? allowed
          ? wanted
            ? opts.instanceAt?.(wanted)
            : opts.localAccess?.()
          : undefined
        : opts.access(url.host);
      if (!inst)
        return Response.json(
          {
            error: {
              code: 'offline',
              message: local ? 'Aucune instance connectée.' : 'Aucune instance pour ce fichier.',
            },
          },
          { status: local ? 503 : 401 },
        );
      const headers = new Headers(req.headers);
      for (const h of DROP_REQUEST) headers.delete(h);
      headers.set('Authorization', `Bearer ${inst.token}`);
      const mediaStart =
        req.method === 'GET' && MEDIA.test(url.pathname)
          ? openRangeStart(headers.get('range'))
          : null;
      if (mediaStart !== null) {
        const res = await chunkedMedia((range) => {
          const h = new Headers(headers);
          h.set('range', range);
          return opts.fetch(inst.origin + url.pathname + url.search, {
            headers: h,
            redirect: 'manual',
            bypassCustomProtocolHandlers: true,
            signal: req.signal,
          } as RequestInit);
        }, mediaStart);
        const out = new Headers(res.headers);
        out.delete('set-cookie');
        return new Response(res.body, {
          status: res.status,
          statusText: res.statusText,
          headers: out,
        });
      }
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      if (req.method === 'GET' && opts.fontCache && CLOUD_FONT_PATH.test(url.pathname))
        return cachedFont(opts.fontCache, inst.origin, url, () =>
          opts.fetch(inst.origin + url.pathname + url.search, {
            headers,
            redirect: 'manual',
            bypassCustomProtocolHandlers: true,
            signal: req.signal,
          } as RequestInit),
        );
      const res = await opts.fetch(inst.origin + url.pathname + url.search, {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
        redirect: 'manual',
        bypassCustomProtocolHandlers: true,
        // Demande abandonnée par la page (lecteur qui saute ailleurs) : on lâche l'instance.
        signal: req.signal,
        // Corps envoyé au fil de l'eau (envoi de fichiers).
        ...(hasBody ? { duplex: 'half' } : {}),
      } as RequestInit);
      const out = new Headers(res.headers);
      out.delete('set-cookie');
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: out,
      });
    }
    if (opts.devUrl) return net.fetch(new URL(url.pathname + url.search, opts.devUrl).toString());
    // Fichiers de l'interface, jamais en dehors de son dossier.
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.normalize(path.join(opts.rendererDir, rel));
    if (!file.startsWith(opts.rendererDir + path.sep)) return new Response('', { status: 403 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'no-cache',
          // La CSP des pages (balise <meta>) ne vaut pas pour les Workers : ils suivent celle de
          // leur propre fichier (audit du 28/12/2026).
          ...(path.extname(file) === '.js' ? { 'Content-Security-Policy': WORKER_CSP } : {}),
        },
      });
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

const notFound = () => new Response('', { status: 404 });

/**
 * Liste et fichiers des polices du cloud : gardés sur l'ordinateur à chaque réponse, servis
 * depuis le cache quand l'instance ne répond pas (hors ligne).
 */
async function cachedFont(
  fc: { cache: CloudFontCache; enabled: () => boolean },
  origin: string,
  url: URL,
  load: () => Promise<Response>,
): Promise<Response> {
  const isFile = url.pathname.endsWith('/file');
  const key = isFile ? url.pathname + url.search : url.pathname;
  const type = isFile ? 'application/octet-stream' : 'application/json';
  const fromCache = async () => {
    if (!fc.enabled()) return null;
    const data = await fc.cache.get(origin, key);
    return data
      ? new Response(new Uint8Array(data), {
          headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Kumolys-Cache': '1' },
        })
      : null;
  };
  let res: Response;
  try {
    res = await load();
  } catch (err) {
    const cached = await fromCache();
    if (cached) return cached;
    throw err;
  }
  if (res.status >= 500) return (await fromCache()) ?? res;
  if (!res.ok || !fc.enabled()) return res;
  const body = Buffer.from(await res.arrayBuffer());
  // Fichiers versionnés seulement (`?v=`) : une adresse ne change jamais de contenu.
  if (!isFile || url.searchParams.has('v')) void fc.cache.put(origin, key, body);
  const out = new Headers(res.headers);
  out.delete('set-cookie');
  out.delete('content-encoding');
  out.delete('content-length');
  return new Response(new Uint8Array(body), { status: res.status, headers: out });
}

/** Fichier servi par morceaux (`Range`), pour que le lecteur puisse se déplacer dans la vidéo. */
export async function serveFile(
  file: string,
  type: string,
  range: string | null,
): Promise<Response> {
  const size = (await stat(file)).size;
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (!m) {
    const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
    return new Response(body, { headers: { ...base, 'Content-Length': String(size) } });
  }
  let start = m[1] ? Number(m[1]) : NaN;
  let end = m[2] ? Number(m[2]) : size - 1;
  if (Number.isNaN(start)) {
    // « bytes=-500 » : les 500 derniers octets.
    start = Math.max(0, size - end);
    end = size - 1;
  }
  end = Math.min(end, size - 1);
  if (start > end || start >= size)
    return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  return new Response(body, {
    status: 206,
    headers: {
      ...base,
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
    },
  });
}

/**
 * Temps réel : la page d'une instance ouvre son WebSocket directement vers l'instance ; on y
 * ajoute le jeton et on retire l'en-tête Origin (le serveur n'accepte un jeton d'appareil
 * que sans Origin).
 */
export function injectRealtimeAuth(
  ses: Session,
  access: (host: string) => InstanceAccess | undefined,
): void {
  ses.webRequest.onBeforeSendHeaders({ urls: ['wss://*/*', 'ws://*/*'] }, (details, cb) => {
    const headers = { ...details.requestHeaders };
    try {
      const page = new URL(details.webContents?.getURL() ?? '');
      const target = new URL(details.url);
      const inst = page.protocol === `${SCHEME}:` ? access(page.host) : undefined;
      if (
        inst &&
        new URL(inst.origin).host === target.host &&
        target.pathname.startsWith('/socket.io/')
      ) {
        for (const k of Object.keys(headers))
          if (/^(origin|cookie|authorization)$/i.test(k)) delete headers[k];
        headers.Authorization = `Bearer ${inst.token}`;
      }
    } catch {
      // Adresse illisible : on ne touche à rien.
    }
    cb({ requestHeaders: headers });
  });
}
