import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InstanceFile, RecentEntry } from '../shared/ipc';

export type RecentTarget =
  { kind: 'local'; path: string } | { kind: 'instance'; origin: string; file: InstanceFile };

interface Saved {
  target: RecentTarget;
  name: string;
  at: number;
}

const MAX = 30;

/** Récents de l'accueil : fichiers de l'ordinateur et des instances mêlés. */
export class Recents {
  private items: Saved[] = [];
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as Saved[];
      if (Array.isArray(raw)) this.items = raw;
    } catch {
      this.items = [];
    }
  }

  private key(t: RecentTarget): string {
    const k = t.kind === 'local' ? `l:${t.path}` : `i:${t.origin}|${t.file.space}|${t.file.path}`;
    return createHash('sha256').update(k).digest('base64url').slice(0, 16);
  }

  async add(target: RecentTarget, name: string, now = Date.now()): Promise<void> {
    const id = this.key(target);
    this.items = [
      { target, name, at: now },
      ...this.items.filter((i) => this.key(i.target) !== id),
    ].slice(0, MAX);
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.items), { mode: 0o600 });
    await rename(tmp, this.file);
  }

  find(id: string): Saved | undefined {
    return this.items.find((i) => this.key(i.target) === id);
  }

  list(): RecentEntry[] {
    const home = os.homedir();
    return this.items.map((i) => {
      const t = i.target;
      if (t.kind === 'local') {
        const dir = path.dirname(t.path);
        return {
          id: this.key(t),
          name: i.name,
          where: dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir,
          at: i.at,
        };
      }
      const host = new URL(t.origin).host;
      const dir = path.posix.dirname(t.file.path);
      return {
        id: this.key(t),
        name: i.name,
        where: dir === '/' ? '' : dir.slice(1),
        host,
        at: i.at,
      };
    });
  }
}
