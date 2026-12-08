import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { OpenedFile } from '../shared/ipc';

/** Taille maximale d'une copie de secours (comme un fichier ouvert). */
const MAX_TEXT = 64 * 1024 * 1024;
const ID = /^[0-9a-f-]{36}$/;

export interface Backup {
  id: string;
  name: string;
  /** Fichier de l'ordinateur d'origine ; absent pour un nouveau fichier jamais enregistré. */
  path?: string;
  encoding?: OpenedFile['encoding'];
  text: string;
  savedAt: number;
}

/**
 * Copies de secours des fichiers modifiés (cahier des charges, « Fenêtres et fichiers ») : une
 * par fenêtre, écrite toutes les 10 s tant qu'il reste des modifications, effacée à
 * l'enregistrement ou à la fermeture. Celles qui restent au lancement viennent d'un arrêt
 * brutal : l'app propose de les rouvrir.
 */
export class Backups {
  constructor(private readonly dir: string) {}

  static newId(): string {
    return randomUUID();
  }

  private file(id: string): string {
    if (!ID.test(id)) throw new Error('Copie de secours invalide.');
    return path.join(this.dir, `${id}.json`);
  }

  async write(b: Backup): Promise<void> {
    if (b.text.length > MAX_TEXT) return;
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const target = this.file(b.id);
    const tmp = `${target}.tmp`;
    await writeFile(tmp, JSON.stringify(b), { mode: 0o600 });
    await rename(tmp, target);
  }

  async remove(id: string): Promise<void> {
    await unlink(this.file(id)).catch(() => undefined);
  }

  /** Copies laissées par la session précédente, les plus récentes d'abord. */
  async list(): Promise<Backup[]> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    const out: Backup[] = [];
    for (const n of names) {
      const id = n.replace(/\.json$/, '');
      if (!n.endsWith('.json') || !ID.test(id)) continue;
      try {
        const b = JSON.parse(await readFile(path.join(this.dir, n), 'utf8')) as Partial<Backup>;
        if (typeof b.text !== 'string' || typeof b.name !== 'string') continue;
        out.push({
          id,
          name: b.name,
          path: typeof b.path === 'string' ? b.path : undefined,
          encoding: b.encoding,
          text: b.text,
          savedAt: typeof b.savedAt === 'number' ? b.savedAt : 0,
        });
      } catch {
        // Copie illisible (arrêt pendant l'écriture) : ignorée.
      }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }
}
