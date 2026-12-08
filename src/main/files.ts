import { randomBytes } from 'node:crypto';
import { chmod, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SUBTITLE_EXTENSIONS, type OpenedFile } from '../shared/ipc';
import { decodeSubtitle, encodeSubtitle } from './encoding';

/** Taille maximale d'un fichier de sous-titres lu (protection contre un mauvais choix). */
const MAX_BYTES = 64 * 1024 * 1024;

interface Entry {
  path: string;
  encoding: OpenedFile['encoding'];
}

/**
 * Fichiers choisis par la personne : l'interface ne reçoit qu'un jeton aléatoire, et le
 * processus principal n'écrit que dans un fichier ainsi choisi.
 */
export class ChosenFiles {
  private readonly entries = new Map<string, Entry>();

  isSubtitle(file: string): boolean {
    const ext = path.extname(file).slice(1).toLowerCase();
    return (SUBTITLE_EXTENSIONS as readonly string[]).includes(ext);
  }

  async open(file: string): Promise<OpenedFile> {
    if (!this.isSubtitle(file)) throw new Error('Format de fichier non pris en charge.');
    const info = await stat(file);
    if (!info.isFile()) throw new Error('Ce n’est pas un fichier.');
    if (info.size > MAX_BYTES) throw new Error('Fichier trop volumineux.');
    const { text, encoding } = decodeSubtitle(await readFile(file));
    const token = this.register(file, encoding);
    return { token, name: path.basename(file), text, encoding };
  }

  register(file: string, encoding: OpenedFile['encoding'] = 'utf-8'): string {
    for (const [token, e] of this.entries) if (e.path === file) return token;
    const token = randomBytes(18).toString('base64url');
    this.entries.set(token, { path: file, encoding });
    return token;
  }

  /** Chemin et encodage du fichier de ce jeton. */
  entry(token: string): Readonly<Entry> | undefined {
    return this.entries.get(token);
  }

  name(token: string): string | undefined {
    const e = this.entries.get(token);
    return e ? path.basename(e.path) : undefined;
  }

  /** Écriture atomique : fichier temporaire à côté, puis renommage. */
  async save(token: string, text: string): Promise<void> {
    const e = this.entries.get(token);
    if (!e) throw new Error('Fichier inconnu : rouvrez-le.');
    if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('Contenu invalide.');
    const tmp = path.join(
      path.dirname(e.path),
      `.${path.basename(e.path)}.${randomBytes(4).toString('hex')}.tmp`,
    );
    const mode = await stat(e.path).then(
      (i) => i.mode & 0o7777,
      () => undefined,
    );
    try {
      await writeFile(tmp, encodeSubtitle(text, e.encoding));
      // Garde les droits d'origine du fichier (le renommage les remplacerait).
      if (mode !== undefined) await chmod(tmp, mode);
      await rename(tmp, e.path);
    } catch (err) {
      await unlink(tmp).catch(() => undefined);
      throw err;
    }
  }
}
