/**
 * Règles de connexion de l'app Android, les mêmes que sur ordinateur (src/main/oidc.ts et
 * attestation.ts), écrites ici sans Node : l'app Android n'a pas de processus principal, tout
 * tourne dans la page, avec WebCrypto.
 */
export const CLIENT_ID = 'kumolys-substation';
export const ATTESTATION_TYPE = 'kumolys-attestation+jwt';
const DAY = 86_400_000;
/** Heure de l'appareil reculée au-delà : l'app redemande une connexion. */
export const CLOCK_ROLLBACK_MS = 48 * 3_600_000;

/** Adresse saisie → origine de l'instance. HTTPS obligatoire, sauf l'appareil lui-même. */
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

export function versionAtLeast(have: string, want: string): boolean {
  const a = have.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const b = want.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

export type LicenceStatus = 'none' | 'ok' | 'expired' | 'clock';

/**
 * Règle des 6 mois, toutes instances confondues : la plus lointaine échéance compte. Pas de
 * rappel avant l'échéance (Yukimi, 08/12/2026).
 */
export function licenceState(
  exps: number[],
  lastSeen: number | undefined,
  now = Date.now(),
): { status: LicenceStatus; deadline?: number; daysLeft?: number } {
  if (exps.length === 0) return { status: 'none' };
  const deadline = Math.max(...exps) * 1000;
  if (lastSeen !== undefined && now < lastSeen - CLOCK_ROLLBACK_MS)
    return { status: 'clock', deadline };
  const left = deadline - now;
  if (left <= 0) return { status: 'expired', deadline, daysLeft: 0 };
  return { status: 'ok', deadline, daysLeft: Math.ceil(left / DAY) };
}

function b64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
}

function part(s: string | undefined): Record<string, unknown> {
  if (!s) throw new Error('Attestation mal formée.');
  return JSON.parse(new TextDecoder().decode(b64url(s))) as Record<string, unknown>;
}

export interface Attestation {
  iss: string;
  sub: string;
  device: number;
  iat: number;
  exp: number;
}

const stripSlash = (s: string) => s.replace(/\/+$/, '');

/** Lit les dates d'une attestation déjà vérifiée. */
export function attestationClaims(jwt: string): Attestation | undefined {
  try {
    return part(jwt.split('.')[1]) as unknown as Attestation;
  } catch {
    return undefined;
  }
}

/**
 * Vérifie une attestation de la règle des 6 mois : RS256 avec une clé publiée sur /oidc/jwks
 * de l'instance, type, destinataire et émetteur attendus.
 */
export async function verifyAttestation(
  jwt: string,
  jwks: { keys?: (JsonWebKey & { kid?: string })[] },
  expect: { issuer: string; now?: number },
): Promise<Attestation> {
  const [h, p, s] = jwt.split('.');
  const header = part(h);
  const claims = part(p);
  if (header.alg !== 'RS256' || header.typ !== ATTESTATION_TYPE)
    throw new Error('Attestation : type inattendu.');
  const jwk = (jwks.keys ?? []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Attestation : clé inconnue.');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64url(s ?? '') as BufferSource,
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error('Attestation : signature invalide.');
  if (claims.aud !== CLIENT_ID) throw new Error('Attestation : destinataire inattendu.');
  if (typeof claims.iss !== 'string' || stripSlash(claims.iss) !== stripSlash(expect.issuer))
    throw new Error('Attestation : émetteur inattendu.');
  const { iat, exp, sub, device } = claims;
  if (typeof iat !== 'number' || typeof exp !== 'number' || exp <= iat)
    throw new Error('Attestation : dates invalides.');
  const now = (expect.now ?? Date.now()) / 1000;
  if (iat > now + 300) throw new Error('Attestation : datée dans le futur.');
  return { iss: claims.iss, sub: String(sub), device: Number(device), iat, exp };
}

export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomToken(48);
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  const challenge = btoa(String.fromCharCode(...digest))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { verifier, challenge };
}
