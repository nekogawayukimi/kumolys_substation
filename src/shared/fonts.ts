/** Police installée sur l'ordinateur, telle que l'interface la voit (clé opaque, sans chemin). */
export interface LocalFontInfo {
  key: string;
  family: string;
  fullName: string;
  postscriptName: string;
  weight: number;
  italic: boolean;
}

/** Préférences › Polices. */
export interface FontPrefs {
  /** Sources utilisées : intégrées au sous-titre, Kumolys, cet ordinateur, fournies. */
  attached: boolean;
  cloud: boolean;
  local: boolean;
  builtin: boolean;
  /** Si une police existe à deux endroits : celle de l'ordinateur plutôt que celle de Kumolys. */
  preferLocal: boolean;
  /** Garder les polices de Kumolys sur l'ordinateur (hors ligne). */
  keepCloudCache: boolean;
}

export interface FontsStatus {
  prefs: FontPrefs;
  localCount: number;
  cacheBytes: number;
}

export const FONTS_IPC = {
  list: 'fonts:list',
  read: 'fonts:read',
  status: 'fonts:status',
  setPrefs: 'fonts:set-prefs',
  clearCache: 'fonts:clear-cache',
  refresh: 'fonts:refresh',
  saveFolder: 'fonts:save-folder',
  saveZip: 'fonts:save-zip',
} as const;

export interface FontsBridge {
  fontsList(): Promise<LocalFontInfo[]>;
  fontsRead(key: string): Promise<Uint8Array>;
  fontsStatus(): Promise<FontsStatus>;
  fontsSetPrefs(patch: Partial<FontPrefs>): Promise<FontPrefs>;
  fontsClearCache(): Promise<void>;
  fontsRefresh(): Promise<number>;
  /** Choisir un dossier puis y écrire les polices ; rend le dossier, ou null si annulé. */
  fontsSaveFolder(files: { name: string; data: Uint8Array }[]): Promise<string | null>;
  /** Enregistrer une archive .zip ; rend le chemin, ou null si annulé. */
  fontsSaveZip(name: string, data: Uint8Array): Promise<string | null>;
}
