import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { licenceState, verifyAttestation } from '../src/main/attestation';
import { InstanceStore, type Crypt } from '../src/main/instances';
import { loopbackLogin, normalizeInstance, versionAtLeast } from '../src/main/oidc';

const DAY = 86_400;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' } as JsonWebKey] };
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function attest(claims: object, header: object = {}) {
  const h = b64({ alg: 'RS256', typ: 'kumolys-attestation+jwt', kid: 'k1', ...header });
  const p = b64(claims);
  return `${h}.${p}.${sign('sha256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url')}`;
}
const now = Math.floor(Date.now() / 1000);
const good = {
  iss: 'https://km.oyu.li',
  aud: 'kumolys-substation',
  sub: '3',
  device: 7,
  iat: now,
  exp: now + 183 * DAY,
};

describe('attestation', () => {
  it('accepte une attestation valide', () => {
    expect(verifyAttestation(attest(good), jwks, { issuer: 'https://km.oyu.li/' })).toMatchObject({
      exp: good.exp,
      device: 7,
    });
  });
  it('refuse signature, émetteur, destinataire ou type faux', () => {
    const t = attest(good);
    expect(() => verifyAttestation(t.slice(0, -4) + 'AAAA', jwks, { issuer: good.iss })).toThrow();
    expect(() => verifyAttestation(t, jwks, { issuer: 'https://autre.fr' })).toThrow();
    expect(() =>
      verifyAttestation(attest({ ...good, aud: 'x' }), jwks, { issuer: good.iss }),
    ).toThrow();
    expect(() =>
      verifyAttestation(attest(good, { typ: 'JWT' }), jwks, { issuer: good.iss }),
    ).toThrow();
  });
  it('calcule la règle des 6 mois', () => {
    const t = Date.now();
    const exp = (d: number) => ({ exp: t / 1000 + d * DAY });
    expect(licenceState([], undefined, t).status).toBe('none');
    expect(licenceState([exp(100)], t, t).status).toBe('ok');
    expect(licenceState([exp(20), exp(100)], t, t).status).toBe('ok');
    expect(licenceState([exp(5)], t, t)).toMatchObject({ status: 'ok', daysLeft: 5 });
    expect(licenceState([exp(-1)], t, t).status).toBe('expired');
    expect(licenceState([exp(100)], t + 3 * DAY * 1000, t).status).toBe('clock');
  });
});

describe('connexion', () => {
  it('normalise l’adresse', () => {
    expect(normalizeInstance(' km.oyu.li ')).toBe('https://km.oyu.li');
    expect(normalizeInstance('http://localhost:3000/x')).toBe('http://localhost:3000');
    expect(() => normalizeInstance('http://km.oyu.li')).toThrow();
    expect(versionAtLeast('1.1.0', '1.1.0')).toBe(true);
    expect(versionAtLeast('1.0.9', '1.1.0')).toBe(false);
    expect(versionAtLeast('1.10.0', '1.9.2')).toBe(true);
  });

  it('se connecte par 127.0.0.1 avec PKCE', async () => {
    let tokenBody: URLSearchParams | undefined;
    const fetcher = (async (_url: string, init: RequestInit) => {
      tokenBody = init.body as URLSearchParams;
      return new Response(JSON.stringify({ access_token: 'kmd_abc', device_id: 9 }), {
        status: 200,
      });
    }) as typeof fetch;
    const res = await loopbackLogin({
      origin: 'https://km.oyu.li',
      device: { name: 'PC', os: 'Linux', appVersion: '1.1.0' },
      fetcher,
      openExternal: async (url) => {
        const u = new URL(url);
        expect(u.searchParams.get('code_challenge_method')).toBe('S256');
        const back = new URL(u.searchParams.get('redirect_uri')!);
        expect(back.hostname).toBe('127.0.0.1');
        // Un onglet avec un mauvais state est ignoré.
        await fetch(`${back}?code=x&state=faux`);
        back.searchParams.set('code', 'C0DE');
        back.searchParams.set('state', u.searchParams.get('state')!);
        void fetch(back);
      },
    });
    expect(res).toEqual({ token: 'kmd_abc', deviceId: 9 });
    expect(tokenBody!.get('code')).toBe('C0DE');
    expect(tokenBody!.get('code_verifier')).toMatch(/^[\w-]{43,}$/);
    expect(tokenBody!.get('device_name')).toBe('PC');
  });

  it('garde le jeton chiffré et renouvelle l’attestation', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ks-'));
    const crypt: Crypt = {
      available: () => true,
      encrypt: (s) => Buffer.from(s).reverse(),
      decrypt: (b) => Buffer.from(b).reverse().toString(),
    };
    let revoked = false;
    const fetcher = (async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (url.endsWith('/oidc/jwks')) return Response.json(jwks);
      if (url.endsWith('/openid-configuration'))
        return Response.json({ issuer: 'https://km.oyu.li' });
      expect(auth).toBe('Bearer kmd_secret');
      if (revoked) return new Response('', { status: 401 });
      if (url.endsWith('/devices/attest')) return Response.json({ attestation: attest(good) });
      if (url.endsWith('/api/v1/me')) return Response.json({ displayName: 'Yukimi' });
      return new Response('', { status: 204 });
    }) as typeof fetch;
    const file = path.join(dir, 'instances.json');
    const store = new InstanceStore(file, crypt, fetcher);
    await store.load();
    expect((await store.licence()).status).toBe('none');
    await store.add('https://km.oyu.li', '1.0.6', 'kmd_secret', 7);
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(file, 'utf8')).not.toContain('kmd_secret');
    await store.refresh('https://km.oyu.li');
    expect(store.list()[0]).toMatchObject({ userName: 'Yukimi', connected: true });
    expect((await store.licence()).status).toBe('ok');
    revoked = true;
    await expect(store.refresh('https://km.oyu.li')).rejects.toThrow();
    expect(store.list()[0]).toMatchObject({ connected: false, revoked: true });
    // L'attestation déjà reçue compte toujours.
    expect((await store.licence()).status).toBe('ok');
  });
});
