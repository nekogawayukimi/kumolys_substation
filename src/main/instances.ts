import { readFile, rename, writeFile } from 'node:fs/promises';
import {
  licenceState,
  verifyAttestation,
  type Attestation,
  type LicenceStatus,
} from './attestation';

/** Chiffrement par le trousseau du système (safeStorage d'Electron en production). */
export interface Crypt {
  available(): boolean;
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
}

interface Saved {
  origin: string;
  version: string;
  deviceId: number;
  userName?: string;
  /** Compte sur l'instance et version de sa photo (pastille « vous » d'un fichier local). */
  userId?: number;
  avatarVersion?: string | null;
  /** Jeton d'appareil chiffré par le trousseau, jamais en clair sur le disque. */
  token?: string;
  attestation?: string;
  exp?: number;
  lastContact?: number;
  revoked?: boolean;
}

interface FileShape {
  instances: Saved[];
  /** Échéances d'instances retirées : elles comptent encore pour les 6 mois. */
  past?: number[];
  lastSeen?: number;
}

export interface InstanceView {
  origin: string;
  version: string;
  userName?: string;
  userId?: number;
  avatarVersion?: string | null;
  connected: boolean;
  revoked: boolean;
  attestedAt?: number;
  lastContact?: number;
}

export interface Licence {
  status: LicenceStatus;
  deadline?: number;
  daysLeft?: number;
}

export class InstanceStore {
  private data: FileShape = { instances: [] };

  constructor(
    private readonly file: string,
    private readonly crypt: Crypt,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as FileShape;
      if (Array.isArray(raw.instances)) this.data = raw;
    } catch {
      this.data = { instances: [] };
    }
  }

  private async persist(): Promise<void> {
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    await rename(tmp, this.file);
  }

  private find(origin: string): Saved | undefined {
    return this.data.instances.find((i) => i.origin === origin);
  }

  list(): InstanceView[] {
    return this.data.instances.map((i) => ({
      origin: i.origin,
      version: i.version,
      userName: i.userName,
      userId: i.userId,
      avatarVersion: i.avatarVersion ?? null,
      connected: !!i.token && !i.revoked,
      revoked: !!i.revoked,
      attestedAt: i.attestation ? this.claims(i)?.iat : undefined,
      lastContact: i.lastContact,
    }));
  }

  private claims(i: Saved): Attestation | undefined {
    try {
      const p = i.attestation?.split('.')[1];
      return p ? (JSON.parse(Buffer.from(p, 'base64url').toString()) as Attestation) : undefined;
    } catch {
      return undefined;
    }
  }

  token(origin: string): string | undefined {
    const i = this.find(origin);
    if (!i?.token || i.revoked) return undefined;
    return this.crypt.decrypt(Buffer.from(i.token, 'base64'));
  }

  /** Règle des 6 mois ; garde aussi la dernière heure vue (détection d'horloge reculée). */
  async licence(now = Date.now()): Promise<Licence> {
    const att = [
      ...this.data.instances.filter((i) => i.exp).map((i) => i.exp!),
      ...(this.data.past ?? []),
    ].map((exp) => ({ exp }));
    const state = licenceState(att, this.data.lastSeen, now);
    if (state.status !== 'clock' && now > (this.data.lastSeen ?? 0)) {
      this.data.lastSeen = now;
      await this.persist();
    }
    return state;
  }

  async add(origin: string, version: string, token: string, deviceId: number): Promise<void> {
    if (!this.crypt.available())
      throw new Error(
        'Le trousseau du système est indisponible : impossible de garder la connexion en sûreté.',
      );
    const enc = this.crypt.encrypt(token).toString('base64');
    const prev = this.find(origin);
    const entry: Saved = { ...prev, origin, version, deviceId, token: enc, revoked: false };
    this.data.instances = [...this.data.instances.filter((i) => i !== prev), entry];
    await this.persist();
  }

  private async call(origin: string, path: string, init: RequestInit = {}): Promise<Response> {
    const token = this.token(origin);
    if (!token) throw new Error('Instance non connectée.');
    return this.fetcher(`${origin}${path}`, {
      ...init,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
  }

  /**
   * Renouvelle l'attestation des 6 mois et le nom du compte. Un 401 veut dire appareil
   * révoqué (ou mot de passe changé) : l'app se déconnecte de cette instance.
   */
  async refresh(origin: string, now = Date.now()): Promise<void> {
    const i = this.find(origin);
    if (!i) throw new Error('Instance inconnue.');
    const res = await this.call(origin, '/api/v1/devices/attest', { method: 'POST' });
    if (res.status === 401) {
      i.revoked = true;
      delete i.token;
      await this.persist();
      throw new Error('Cet ordinateur a été déconnecté de l’instance.');
    }
    if (!res.ok) throw new Error(`L’instance a répondu ${res.status}.`);
    const { attestation } = (await res.json()) as { attestation: string };
    // L'émetteur est celui que l'instance annonce (adresse publique réglée dans Kumolys), qui
    // peut différer de l'adresse saisie ; clés et annonce viennent de la même instance.
    const discovery = (await (
      await this.fetcher(`${origin}/.well-known/openid-configuration`)
    ).json()) as { issuer?: string };
    const jwks = (await (await this.fetcher(`${origin}/oidc/jwks`)).json()) as {
      keys?: import('node:crypto').JsonWebKey[];
    };
    const att = verifyAttestation(attestation, jwks, {
      issuer: discovery.issuer ?? origin,
      now,
    });
    i.attestation = attestation;
    i.exp = att.exp;
    i.lastContact = now;
    const me = await this.call(origin, '/api/v1/me').catch(() => undefined);
    if (me?.ok) {
      const u = (await me.json()) as {
        id?: number;
        displayName?: string;
        username?: string;
        avatarVersion?: string | null;
      };
      i.userName = u.displayName || u.username || i.userName;
      if (typeof u.id === 'number') i.userId = u.id;
      i.avatarVersion = typeof u.avatarVersion === 'string' ? u.avatarVersion : null;
    }
    await this.persist();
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
    // L'attestation déjà reçue reste comptée pour les 6 mois.
    const now = Date.now() / 1000;
    if (i.exp) this.data.past = [...(this.data.past ?? []).filter((e) => e > now), i.exp];
    await this.persist();
  }
}
