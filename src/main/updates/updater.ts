import { REPOSITORY } from '../../shared/edition';
import type { KeyObject } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { UpdatePrefs, UpdateState } from '../../shared/ipc';
import {
  compareVersions,
  pickFile,
  UpdateSignatureError,
  verifyFile,
  verifyManifest,
  type UpdateFile,
  type UpdateManifest,
} from './manifest';

/** Publication des versions : GitHub Releases du dépôt public. */
export const RELEASES = `${REPOSITORY}/releases`;
const DAY = 86_400_000;

export const DEFAULT_PREFS: UpdatePrefs = {
  auto: true,
  background: true,
  installOnQuit: false,
  skipped: [],
};

export interface UpdaterDeps {
  fetch: typeof fetch;
  version: string;
  platform: string;
  arch: string;
  linuxKind?: 'appimage' | 'deb' | 'rpm';
  /** Dossier de travail (préférences, téléchargements). */
  dir: string;
  /** Applique la mise à jour vérifiée (selon le système) ; l'app se ferme ensuite. */
  install: (file: string, entry: UpdateFile, relaunch: boolean) => Promise<void>;
  now?: () => number;
  /** Adresse des versions (essais) ; par défaut GitHub Releases. */
  releases?: string;
  /** Clé publique (essais) ; par défaut celle de Kumolys. */
  publicKey?: KeyObject;
}

/**
 * Recherche, téléchargement et vérification des mises à jour. Rien n'est installé sans la
 * signature Ed25519 de latest.json et l'empreinte SHA-512 du fichier (écran 3 des maquettes).
 */
export class Updater {
  prefs: UpdatePrefs = { ...DEFAULT_PREFS };
  state: UpdateState = { status: 'idle' };
  private manifest?: UpdateManifest;
  private entry?: UpdateFile;
  private downloaded?: string;
  private abort?: AbortController;
  private readonly listeners = new Set<(s: UpdateState) => void>();

  constructor(private readonly deps: UpdaterDeps) {}

  private get releases() {
    return this.deps.releases ?? RELEASES;
  }
  private get prefsFile() {
    return path.join(this.deps.dir, 'updates.json');
  }
  private now() {
    return (this.deps.now ?? Date.now)();
  }

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.prefsFile, 'utf8')) as Partial<UpdatePrefs>;
      this.prefs = {
        ...DEFAULT_PREFS,
        ...raw,
        skipped: Array.isArray(raw.skipped) ? raw.skipped.filter((v) => typeof v === 'string') : [],
      };
    } catch {
      this.prefs = { ...DEFAULT_PREFS };
    }
  }

  async setPrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs> {
    this.prefs = { ...this.prefs, ...patch };
    await mkdir(this.deps.dir, { recursive: true });
    const tmp = `${this.prefsFile}.tmp`;
    await writeFile(tmp, JSON.stringify(this.prefs), { mode: 0o600 });
    await rename(tmp, this.prefsFile);
    return this.prefs;
  }

  onChange(fn: (s: UpdateState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(state: UpdateState) {
    this.state = state;
    for (const fn of this.listeners) fn(state);
  }

  /** Doit-on chercher maintenant (démarrage puis toutes les 24 h) ? */
  due(): boolean {
    return this.prefs.auto && (!this.prefs.lastCheck || this.now() - this.prefs.lastCheck >= DAY);
  }

  /**
   * Cherche une version plus récente. `manual` : depuis le menu ou les préférences, la version
   * ignorée est quand même proposée.
   */
  async check(manual = false): Promise<UpdateState> {
    if (['checking', 'downloading', 'ready'].includes(this.state.status)) return this.state;
    this.set({ status: 'checking' });
    try {
      const [json, sig] = await Promise.all([
        this.get(`${this.releases}/latest/download/latest.json`),
        this.get(`${this.releases}/latest/download/latest.json.sig`),
      ]);
      const manifest = verifyManifest(json, Buffer.from(sig).toString('utf8'), this.deps.publicKey);
      await this.setPrefs({ lastCheck: this.now() });
      const entry = pickFile(manifest, this.deps.platform, this.deps.arch, this.deps.linuxKind);
      if (
        compareVersions(manifest.version, this.deps.version) <= 0 ||
        !entry ||
        (!manual && this.prefs.skipped.includes(manifest.version))
      ) {
        this.set({ status: 'current', checkedAt: this.now() });
        return this.state;
      }
      this.manifest = manifest;
      this.entry = entry;
      this.set({
        status: 'available',
        version: manifest.version,
        notes: manifest.notes,
        size: entry.size,
      });
      return this.state;
    } catch (err) {
      return this.fail(err);
    }
  }

  private async get(url: string): Promise<Uint8Array> {
    const res = await this.deps.fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  private fail(err: unknown): UpdateState {
    if (err instanceof UpdateSignatureError) {
      this.set({
        status: 'rejected',
        step: err.step,
        version: this.manifest?.version,
        url: this.entry ? this.fileUrl(this.entry) : `${this.releases}/latest/download/latest.json`,
      });
    } else {
      this.set({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return this.state;
  }

  private fileUrl(entry: UpdateFile): string {
    return `${this.releases}/download/v${this.manifest?.version}/${entry.name}`;
  }

  async skip(version: string): Promise<void> {
    if (!this.prefs.skipped.includes(version))
      await this.setPrefs({ skipped: [...this.prefs.skipped, version] });
    this.set({ status: 'idle' });
  }

  /** Fermeture de la fenêtre : « Plus tard », ou « OK » après un refus ou une erreur. */
  async dismiss(): Promise<void> {
    if (this.state.status === 'available') return this.later();
    if (this.state.status === 'rejected' || this.state.status === 'error')
      this.set({ status: 'idle' });
  }

  /** « À la fermeture de l'app » : plus de fenêtre, installation à la fermeture. */
  schedule(): void {
    if (this.state.status === 'ready') this.set({ ...this.state, scheduled: true });
  }

  /** « Plus tard » : reproposée au prochain lancement. */
  async later(): Promise<void> {
    if (this.state.status !== 'available') return;
    await this.setPrefs({ lastCheck: undefined });
    this.set({ status: 'idle' });
  }

  /** Télécharge puis vérifie le fichier ; supprimé s'il ne correspond pas à latest.json. */
  async download(): Promise<UpdateState> {
    const entry = this.entry;
    const manifest = this.manifest;
    if (!entry || !manifest || this.state.status === 'downloading') return this.state;
    const dir = path.join(this.deps.dir, 'pending');
    const target = path.join(dir, entry.name);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    this.abort = new AbortController();
    this.set({ status: 'downloading', version: manifest.version, received: 0, total: entry.size });
    try {
      const res = await this.deps.fetch(this.fileUrl(entry), {
        redirect: 'follow',
        signal: this.abort.signal,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const out = createWriteStream(`${target}.part`, { mode: 0o600 });
      let received = 0;
      let last = 0;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          received += chunk.length;
          if (received > entry.size)
            throw new UpdateSignatureError('file', 'Fichier plus grand qu’annoncé');
          if (!out.write(chunk)) await new Promise<void>((r) => out.once('drain', () => r()));
          if (received - last > 512 * 1024 || received === entry.size) {
            last = received;
            this.set({
              status: 'downloading',
              version: manifest.version,
              received,
              total: entry.size,
            });
          }
        }
      } finally {
        await new Promise<void>((r) => out.end(r));
      }
      await verifyFile(`${target}.part`, entry);
      await rename(`${target}.part`, target);
      this.downloaded = target;
      this.set({ status: 'ready', version: manifest.version, kind: entry.kind });
      return this.state;
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      if (this.abort.signal.aborted) {
        this.set({
          status: 'available',
          version: manifest.version,
          notes: manifest.notes,
          size: entry.size,
        });
        return this.state;
      }
      return this.fail(err);
    }
  }

  cancel(): void {
    this.abort?.abort();
  }

  get isReady(): boolean {
    return this.state.status === 'ready' && !!this.downloaded;
  }

  /** Lance l'installation du fichier vérifié (l'app se ferme ensuite). */
  async install(relaunch = true): Promise<boolean> {
    if (this.state.status !== 'ready' || !this.downloaded || !this.entry) return false;
    // Revérifié juste avant l'installation : le fichier a pu changer sur le disque.
    try {
      await verifyFile(this.downloaded, this.entry);
    } catch (err) {
      await rm(path.dirname(this.downloaded), { recursive: true, force: true });
      this.downloaded = undefined;
      this.fail(err);
      return false;
    }
    await this.deps.install(this.downloaded, this.entry, relaunch);
    return true;
  }
}
