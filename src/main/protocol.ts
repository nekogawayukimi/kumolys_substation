import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { net, protocol, type Session } from 'electron';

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
const DROP_REQUEST = ['cookie', 'origin', 'referer', 'authorization', 'host'];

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

export function handleScheme(opts: {
  rendererDir: string;
  devUrl?: string;
  access: (host: string) => InstanceAccess | undefined;
  /** Appels vers les instances (session réseau de l'app). */
  fetch: typeof fetch;
}): void {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url);
    if (PROXIED.test(url.pathname)) {
      const inst = url.host === LOCAL_HOST ? undefined : opts.access(url.host);
      if (!inst)
        return Response.json(
          { error: { code: 'offline', message: 'Aucune instance pour ce fichier.' } },
          { status: url.host === LOCAL_HOST ? 503 : 401 },
        );
      const headers = new Headers(req.headers);
      for (const h of DROP_REQUEST) headers.delete(h);
      headers.set('Authorization', `Bearer ${inst.token}`);
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const res = await opts.fetch(inst.origin + url.pathname + url.search, {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
        redirect: 'manual',
        bypassCustomProtocolHandlers: true,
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
        },
      });
    } catch {
      return new Response('', { status: 404 });
    }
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
