import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import type { CollabSession } from '@kumolys-web/collab';
import { parseFile, serializeFile } from '@kumolys-web/apps/substation/fileFormat';
import { LOCAL, ProjectReader, writeProject } from '@kumolys-web/apps/substation/projectDoc';
import { isAssFile, projectSectionForSave } from '@kumolys-web/apps/substation/projectSection';
import type { AssProjectSection } from '@kumolys/subtitle-formats';
import type { AppInfo, InstanceSummary } from '../../shared/ipc';
import { SUBLIME } from '../../shared/edition';
import { storedAuthor } from './author';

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

  /**
   * Texte du fichier. `assProject` : section projet d'un .ass à écrire (voir
   * projectSection.ts) ; par défaut celle lue dans le fichier, gardée telle quelle.
   */
  serialize(assProject: AssProjectSection | undefined = this.reader.meta().assProject): string {
    return serializeFile(this.name, this.reader.project(), assProject);
  }

  /**
   * Texte à enregistrer après Ctrl+S ou Enregistrer : section projet d'un .ass selon la
   * réponse de la personne ; null si elle annule.
   */
  async serializeForSave(manual: boolean): Promise<string | null> {
    if (!isAssFile(this.name)) return this.serialize();
    const section = await projectSectionForSave(
      this.doc,
      this.reader.project(),
      this.reader.meta(),
      manual,
    );
    return section === null ? null : this.serialize(section);
  }

  destroy(): void {
    this.awareness.destroy();
    this.doc.destroy();
  }
}

/** Auteur des entrées d'historique tant qu'aucun nom n'est connu. */
const LOCAL_AUTHOR = 'Kumolys Substation';

/**
 * Nom affiché pour un fichier de l'ordinateur (présence, historique des lignes) : celui du
 * compte de la dernière instance jointe, sinon la session de l'ordinateur (et plus jamais
 * « Anonyme »).
 */
export function localAuthor(instances: InstanceSummary[], info: AppInfo | null): string {
  return localAccount(instances, info).name;
}

/**
 * Compte affiché pour un fichier de l'ordinateur : nom, et photo de profil du compte de la
 * même instance (celle que l'app relaie pour un fichier local, voir `localAccess`).
 */
export function localAccount(
  instances: InstanceSummary[],
  info: AppInfo | null,
): { name: string; id: number; avatarVersion: string | null } {
  if (SUBLIME)
    return { name: storedAuthor() || info?.userName || LOCAL_AUTHOR, id: 0, avatarVersion: null };
  const recent = (i: InstanceSummary) => i.lastContact ?? (i.attestedAt ?? 0) * 1000;
  const named = instances
    .filter((i) => i.userName && !i.revoked)
    .sort((a, b) => Number(b.connected) - Number(a.connected) || recent(b) - recent(a));
  const first = named[0];
  return {
    name: first?.userName || info?.userName || LOCAL_AUTHOR,
    id: first?.connected && first.userId ? first.userId : 0,
    avatarVersion: first?.connected && first.userId ? (first.avatarVersion ?? null) : null,
  };
}
