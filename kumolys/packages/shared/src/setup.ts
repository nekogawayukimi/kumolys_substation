/** En-tête qui porte le jeton du lien d'installation à usage unique. */
export const SETUP_TOKEN_HEADER = 'X-Kumolys-Setup-Token';

export interface SetupStatusResponse {
  /** Vrai tant que l'assistant d'installation attend d'être rempli. */
  open: boolean;
}

export interface SetupDefaultsResponse {
  /** install.sh a préparé une base MariaDB locale. */
  localDatabase: boolean;
  /** La base est déjà fixée par la configuration du serveur : étape sautée. */
  databaseConfigured: boolean;
  publicUrl: string;
  timezone: string;
  dataDir: string;
}

export type SetupDatabaseInput =
  | { mode: 'local' }
  | { mode: 'configured' }
  | {
      mode: 'existing';
      host: string;
      port: number;
      database: string;
      user: string;
      password: string;
    };

export interface SetupDatabaseTestResponse {
  version: string;
}

export interface SetupCompleteRequest {
  database: SetupDatabaseInput;
  admin: { username: string; displayName: string; email: string; password: string };
  instance: {
    name: string;
    publicUrl: string;
    language: 'fr';
    timezone: string;
    dataDir: string;
    /** Quota par défaut d'un compte, en Go (0 = illimité). */
    defaultQuotaGb: number;
  };
  branding: { subtitle: string; footer: string; logoColor: string };
}
