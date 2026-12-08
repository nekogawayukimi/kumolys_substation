import type { InstanceSummary, LicenceInfo } from '../shared/ipc';
import { bytesToB64, fromB64, KumolysNative } from './native';
import { attestationClaims, licenceState, verifyAttestation } from './rules';

/**
 * Appel réseau par la partie native : pas de CORS (les instances n'acceptent pas l'origine de
 * l'app), certificats de confiance d'Android (autorités du système et de l'utilisateur).
 */
export async function nativeFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((v, k) => (headers[k] = v));
  let body: string | undefined;
  if (init.body != null) {
    const buf = await new Response(init.body as BodyInit).arrayBuffer();
    body = bytesToB64(new Uint8Array(buf));
    if (init.body instanceof URLSearchParams && !headers['content-type'])
      headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
  }
  const res = await KumolysNative.request({
    url,
    method: init.method ?? 'GET',
    headers,
    body,
  });
  const nullBody = [101, 204, 205, 304].includes(res.status);
  return new Response(nullBody ? null : (fromB64(res.body) as BodyInit), {
    status: res.status,
    headers: res.headers,
  });
}

interface Saved {
  origin: string;
  version: string;
  deviceId: number;
  userName?: string;
  /** Jeton d'appareil chiffré par l'Android Keystore. */
  token?: string;
  attestation?: string;
  exp?: number;
  lastContact?: number;
  revoked?: boolean;
}

interface Shape {
  instances: Saved[];
  past?: number[];
  lastSeen?: number;
}

const KEY = 'kumolys-substation.instances';

export interface KeyValue {
  get(): string | null;
  set(value: string): void;
}

const localKeyValue: KeyValue = {
  get: () => localStorage.getItem(KEY),
  set: (v) => localStorage.setItem(KEY, v),
};

/** Instances connectées et règle des 6 mois, comme InstanceStore de l'ordinateur. */
export class MobileInstances {
  private data: Shape = { instances: [] };
  private tokens = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  readonly unreachable = new Set<string>();

  constructor(
    private readonly kv: KeyValue = localKeyValue,
    private readonly fetcher: typeof fetch = nativeFetch,
    private readonly native = KumolysNative,
  ) {
    try {
      const raw = JSON.parse(kv.get() ?? '{}') as Shape;
      if (Array.isArray(raw.instances)) this.data = raw;
    } catch {
      this.data = { instances: [] };
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private persist(): void {
    this.kv.set(JSON.stringify(this.data));
    for (const l of this.listeners) l();
  }

  private find(origin: string): Saved | undefined {
    return this.data.instances.find((i) => i.origin === origin);
  }

  list(): InstanceSummary[] {
    return this.data.instances.map((i) => ({
      origin: i.origin,
      host: new URL(i.origin).host,
      version: i.version,
      userName: i.userName,
      connected: !!i.token && !i.revoked,
      revoked: !!i.revoked,
      attestedAt: i.attestation ? attestationClaims(i.attestation)?.iat : undefined,
      lastContact: i.lastContact,
      unreachable: this.unreachable.has(i.origin),
    }));
  }

  userName(origin: string): string | undefined {
    return this.find(origin)?.userName;
  }

  async token(origin: string): Promise<string | undefined> {
    const i = this.find(origin);
    if (!i?.token || i.revoked) return undefined;
    const known = this.tokens.get(origin);
    if (known) return known;
    const { text } = await this.native.decrypt({ data: i.token });
    this.tokens.set(origin, text);
    return text;
  }

  licence(now = Date.now()): LicenceInfo {
    const exps = [
      ...this.data.instances.filter((i) => i.exp).map((i) => i.exp!),
      ...(this.data.past ?? []),
    ];
    const state = licenceState(exps, this.data.lastSeen, now);
    if (state.status !== 'clock' && now > (this.data.lastSeen ?? 0)) {
      this.data.lastSeen = now;
      this.kv.set(JSON.stringify(this.data));
    }
    return state;
  }

  async add(origin: string, version: string, token: string, deviceId: number): Promise<void> {
    const { data } = await this.native.encrypt({ text: token });
    const prev = this.find(origin);
    const entry: Saved = { ...prev, origin, version, deviceId, token: data, revoked: false };
    this.data.instances = [...this.data.instances.filter((i) => i !== prev), entry];
    this.tokens.set(origin, token);
    this.persist();
  }

  private async call(origin: string, path: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.token(origin);
    if (!token) throw new Error('Instance non connectée.');
    return this.fetcher(`${origin}${path}`, {
      ...init,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
  }

  /** Renouvelle l'attestation des 6 mois ; 401 = appareil révoqué. */
  async refresh(origin: string, now = Date.now()): Promise<void> {
    const i = this.find(origin);
    if (!i) throw new Error('Instance inconnue.');
    let res: Response;
    try {
      res = await this.call(origin, '/api/v1/devices/attest', { method: 'POST' });
    } catch (err) {
      this.unreachable.add(origin);
      this.persist();
      throw err;
    }
    this.unreachable.delete(origin);
    if (res.status === 401) {
      i.revoked = true;
      delete i.token;
      this.tokens.delete(origin);
      this.persist();
      throw new Error('Cet appareil a été déconnecté de l’instance.');
    }
    if (!res.ok) throw new Error(`L’instance a répondu ${res.status}.`);
    const { attestation } = (await res.json()) as { attestation: string };
    const discovery = (await (
      await this.fetcher(`${origin}/.well-known/openid-configuration`)
    ).json()) as { issuer?: string };
    const jwks = (await (await this.fetcher(`${origin}/oidc/jwks`)).json()) as {
      keys?: JsonWebKey[];
    };
    const att = await verifyAttestation(attestation, jwks, {
      issuer: discovery.issuer ?? origin,
      now,
    });
    i.attestation = attestation;
    i.exp = att.exp;
    i.lastContact = now;
    const me = await this.call(origin, '/api/v1/me').catch(() => undefined);
    if (me?.ok) {
      const u = (await me.json()) as { displayName?: string; username?: string };
      i.userName = u.displayName || u.username || i.userName;
    }
    this.persist();
  }

  /** Se déconnecter : révoque aussi l'appareil sur l'instance quand elle est joignable. */
  async remove(origin: string): Promise<void> {
    const i = this.find(origin);
    if (!i) return;
    if (i.token && !i.revoked)
      await this.call(origin, '/api/v1/devices/current', { method: 'DELETE' }).catch(
        () => undefined,
      );
    this.data.instances = this.data.instances.filter((x) => x !== i);
    this.tokens.delete(origin);
    const now = Date.now() / 1000;
    if (i.exp) this.data.past = [...(this.data.past ?? []).filter((e) => e > now), i.exp];
    this.persist();
  }
}
