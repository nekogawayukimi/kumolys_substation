import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

/** Client OIDC de l'app, aussi destinataire (aud) des attestations. */
export const CLIENT_ID = 'kumolys-substation';
export const ATTESTATION_TYPE = 'kumolys-attestation+jwt';
const DAY = 86_400_000;
/** Heure de l'ordinateur reculée au-delà : l'app redemande une connexion. */
export const CLOCK_ROLLBACK_MS = 48 * 3_600_000;

export interface Attestation {
  iss: string;
  sub: string;
  device: number;
  iat: number;
  exp: number;
}

function part(s: string | undefined): Record<string, unknown> {
  if (!s) throw new Error('Attestation mal formée.');
  return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Record<string, unknown>;
}

/**
 * Vérifie une attestation de la règle des 6 mois : signature RS256 avec une clé publiée sur
 * /oidc/jwks de l'instance, type, destinataire et émetteur attendus.
 */
export function verifyAttestation(
  jwt: string,
  jwks: { keys?: JsonWebKey[] },
  expect: { issuer: string; now?: number },
): Attestation {
  const [h, p, s] = jwt.split('.');
  const header = part(h);
  const claims = part(p);
  if (header.alg !== 'RS256' || header.typ !== ATTESTATION_TYPE)
    throw new Error('Attestation : type inattendu.');
  const jwk = (jwks.keys ?? []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Attestation : clé inconnue.');
  const ok = verify(
    'RSA-SHA256',
    Buffer.from(`${h}.${p}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(s ?? '', 'base64url'),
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

const stripSlash = (s: string) => s.replace(/\/+$/, '');

export type LicenceStatus = 'none' | 'ok' | 'expired' | 'clock';

/**
 * État de la règle des 6 mois, toutes instances confondues : la plus lointaine échéance
 * compte. `lastSeen` est la dernière heure vue par l'app (horloge reculée = connexion exigée).
 */
export function licenceState(
  attestations: Pick<Attestation, 'exp'>[],
  lastSeen: number | undefined,
  now = Date.now(),
): { status: LicenceStatus; deadline?: number; daysLeft?: number } {
  if (attestations.length === 0) return { status: 'none' };
  const deadline = Math.max(...attestations.map((a) => a.exp * 1000));
  if (lastSeen !== undefined && now < lastSeen - CLOCK_ROLLBACK_MS)
    return { status: 'clock', deadline };
  const left = deadline - now;
  if (left <= 0) return { status: 'expired', deadline, daysLeft: 0 };
  // Pas de rappel avant l'échéance (Yukimi) : l'attestation se renouvelle seule dès qu'une
  // instance est jointe.
  return { status: 'ok', deadline, daysLeft: Math.ceil(left / DAY) };
}
