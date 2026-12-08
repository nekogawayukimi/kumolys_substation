import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import type { CollabSession } from '@kumolys-web/collab';
import { parseFile, serializeFile } from '@kumolys-web/apps/substation/fileFormat';
import { LOCAL, ProjectReader, writeProject } from '@kumolys-web/apps/substation/projectDoc';

/**
 * Fichier de l'ordinateur (cahier des charges, « Données du projet ») : un document Yjs créé
 * depuis le fichier, comme dans le cloud, sans connexion. L'éditeur ne voit que `doc` et
 * `awareness` de la session.
 */
export class LocalDocument {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  readonly reader: ProjectReader;
  private dirty = false;
  /** Compteur de modifications (copie de secours seulement si le texte a changé). */
  revision = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    public name: string,
    text: string,
    author: string,
    /** Identifiant local stable (sert de clé aux préférences par fichier). */
    readonly fileId: number,
  ) {
    writeProject(this.doc, parseFile(name, text), author);
    this.reader = new ProjectReader(this.doc, String(fileId));
    this.doc.on('update', (_u: Uint8Array, origin: unknown) => {
      // Ses modifications, annuler/rétablir compris : le fichier n'est plus à jour.
      if (origin === LOCAL || origin instanceof Y.UndoManager) {
        this.revision++;
        this.setDirty(true);
      }
    });
  }

  /** Objet attendu par l'éditeur à la place d'une session de co-édition. */
  get session(): CollabSession {
    return {
      doc: this.doc,
      awareness: this.awareness,
      fileId: this.fileId,
    } as unknown as CollabSession;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  setDirty(value: boolean): void {
    if (this.dirty === value) return;
    this.dirty = value;
    for (const l of this.listeners) l();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  serialize(): string {
    return serializeFile(this.name, this.reader.project());
  }

  destroy(): void {
    this.awareness.destroy();
    this.doc.destroy();
  }
}
