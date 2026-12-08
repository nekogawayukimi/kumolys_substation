/**
 * Complète les types DOM natifs de TypeScript (`lib.dom.d.ts`) pour la partie de la File System
 * Access API utilisée par `lib/localMediaFileHandle.ts` (Ajouté 21/09/2026, sur demande : «
 * mémoriser l'emplacement exact de la vidéo et la recharger automatiquement sur le lecteur »).
 * `FileSystemFileHandle`/`FileSystemHandle` sont déjà déclarés dans le lib DOM bundlé avec
 * TypeScript (partie « ancienne », plus stable, de la spécification), mais ni
 * `Window.showOpenFilePicker` (point d'entrée du sélecteur natif qui renvoie un VRAI handle
 * réutilisable, contrairement à `<input type="file">`) ni les méthodes
 * `queryPermission`/`requestPermission` de `FileSystemHandle` (indispensables pour redemander
 * l'autorisation d'accès à un handle mémorisé d'une visite à l'autre, cette autorisation n'étant
 * jamais permanente côté navigateur) ne font partie de ce binding officiel à ce jour — ces deux
 * compléments viennent d'une extension séparée de la spécification (permissions), pas encore
 * fusionnée dans le lib DOM bundlé avec TypeScript. Cette API reste Chromium uniquement
 * (Chrome/Edge/Opera) : toujours vérifier `isFileSystemAccessSupported()` avant tout appel, voir
 * `lib/localMediaFileHandle.ts`.
 */
export {};

declare global {
  interface FileSystemHandlePermissionDescriptor {
    mode?: 'read' | 'readwrite';
  }

  interface FileSystemHandle {
    queryPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
    requestPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
  }

  interface OpenFilePickerAcceptType {
    description?: string;
    accept: Record<string, string | string[]>;
  }

  interface OpenFilePickerOptions {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: OpenFilePickerAcceptType[];
  }

  interface Window {
    /** Absent des navigateurs non-Chromium (Firefox, Safari) : toujours tester
     *  `'showOpenFilePicker' in window` (voir `isFileSystemAccessSupported()`) avant d'appeler,
     *  plutôt que de se fier uniquement au typage TypeScript ci-dessus qui ne reflète que la
     *  forme de l'API, pas sa disponibilité réelle à l'exécution. */
    showOpenFilePicker?(options?: OpenFilePickerOptions): Promise<FileSystemFileHandle[]>;
  }
}
