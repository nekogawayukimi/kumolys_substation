import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CLIENT_ID } from './attestation';

/** Délai pour terminer la connexion dans le navigateur. */
export const LOGIN_TIMEOUT_MS = 10 * 60_000;

/**
 * Adresse saisie → origine de l'instance. HTTPS obligatoire, sauf pour l'ordinateur
 * lui-même (essais en local).
 */
export function normalizeInstance(input: string): string {
  let s = input.trim();
  if (!s) throw new Error('Saisissez l’adresse de l’instance.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new Error('Adresse invalide.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new Error('L’instance doit être en HTTPS.');
  if (url.username || url.password) throw new Error('Adresse invalide.');
  return url.origin;
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Compare deux numéros de version x.y.z. */
export function versionAtLeast(have: string, want: string): boolean {
  const a = have.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const b = want.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

/** Certificat de l'instance non reconnu par le système. */
export class UntrustedCertificateError extends Error {
  constructor(readonly origin: string) {
    super('Certificat non reconnu.');
  }
}

export interface InstanceInfo {
  origin: string;
  version: string;
}

/** Vérifie que l'adresse est une instance Kumolys qui accepte cette version de l'app. */
export async function probeInstance(
  origin: string,
  appVersion: string,
  fetcher: typeof fetch = fetch,
): Promise<InstanceInfo> {
  let body: { product?: string; version?: string; substation?: { minVersion?: string } };
  try {
    const res = await fetcher(`${origin}/api/v1/version`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    body = (await res.json()) as typeof body;
  } catch (err) {
    if (/ERR_CERT_|CERT_AUTHORITY|self.signed|unable to verify/i.test(String(err)))
      throw new UntrustedCertificateError(origin);
    throw new Error('Ce n’est pas une instance Kumolys, ou elle est injoignable.');
  }
  if (body.product !== 'kumolys' || typeof body.version !== 'string')
    throw new Error('Ce n’est pas une instance Kumolys, ou elle est trop ancienne.');
  const min = body.substation?.minVersion ?? '1.1.0';
  if (!versionAtLeast(appVersion, min))
    throw new Error(
      `Cette instance demande Kumolys Substation ${min} ou plus : mettez l’app à jour.`,
    );
  return { origin, version: body.version };
}

export interface LoginResult {
  token: string;
  deviceId: number;
}

const DONE_PAGE = (ok: boolean) => `<!DOCTYPE html><html lang="fr"><meta charset="utf-8">
<title>Kumolys Substation</title><body style="font:16px system-ui;text-align:center;padding:60px;background:#1c1c1e;color:#eee">
<h1 style="font-size:22px">${ok ? 'Connexion réussie' : 'Connexion interrompue'}</h1>
<p>${ok ? 'Vous pouvez fermer cet onglet et revenir dans Kumolys Substation.' : 'Revenez dans Kumolys Substation pour réessayer.'}</p></body></html>`;

/**
 * Connexion OIDC avec PKCE et retour sur 127.0.0.1 (RFC 8252) : l'app ne voit jamais le
 * mot de passe, et la connexion unique de l'instance marche telle quelle.
 */
export async function loopbackLogin(opts: {
  origin: string;
  openExternal: (url: string) => Promise<void>;
  device: { name: string; os: string; appVersion: string };
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}): Promise<LoginResult> {
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  let server: Server | undefined;
  try {
    const code = await new Promise<{ code: string; redirect: string }>((resolve, reject) => {
      let redirect = '';
      const fail = (e: Error) => reject(e);
      server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname !== '/callback') {
          res.writeHead(404).end();
          return;
        }
        const ok = url.searchParams.get('state') === state && url.searchParams.has('code');
        res.writeHead(ok ? 200 : 400, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        });
        res.end(DONE_PAGE(ok));
        if (url.searchParams.get('state') !== state) return; // autre onglet : on ignore
        const err = url.searchParams.get('error');
        if (err)
          fail(
            new Error(err === 'access_denied' ? 'Accès refusé.' : `Connexion refusée (${err}).`),
          );
        else resolve({ code: url.searchParams.get('code')!, redirect });
      });
      server.on('error', fail);
      server.listen(0, '127.0.0.1', () => {
        const port = (server!.address() as AddressInfo).port;
        redirect = `http://127.0.0.1:${port}/callback`;
        const auth = new URL('/oidc/authorize', opts.origin);
        auth.search = new URLSearchParams({
          response_type: 'code',
          client_id: CLIENT_ID,
          redirect_uri: redirect,
          scope: 'openid profile',
          state,
          nonce,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        }).toString();
        opts.openExternal(auth.toString()).catch(fail);
      });
      const timer = setTimeout(
        () => fail(new Error('Délai dépassé : recommencez la connexion.')),
        opts.timeoutMs ?? LOGIN_TIMEOUT_MS,
      );
      timer.unref?.();
      opts.signal?.addEventListener('abort', () => fail(new Error('Connexion annulée.')));
    });
    const fetcher = opts.fetcher ?? fetch;
    const res = await fetcher(`${opts.origin}/oidc/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        code: code.code,
        redirect_uri: code.redirect,
        code_verifier: verifier,
        device_name: opts.device.name,
        device_os: opts.device.os,
        app_version: opts.device.appVersion,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      device_id?: number;
      error_description?: string;
    };
    if (!res.ok || !body.access_token?.startsWith('kmd_') || typeof body.device_id !== 'number')
      throw new Error(body.error_description ?? 'L’instance a refusé la connexion.');
    return { token: body.access_token, deviceId: body.device_id };
  } finally {
    server?.close();
  }
}
