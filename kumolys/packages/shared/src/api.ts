/** Préfixe de toutes les routes de l'API REST. */
export const API_PREFIX = '/api/v1';

/** État de la base de données vu par le serveur. */
export type DatabaseStatus = 'ok' | 'indisponible' | 'non_configuree';

/** Réponse de GET /api/v1/health. */
export interface HealthResponse {
  status: 'ok';
  version: string;
  database: DatabaseStatus;
}

/** Forme unique des erreurs renvoyées par l'API. */
export interface ApiErrorBody {
  error: {
    /** Code stable, lisible par le code client (ex. « not_found »). */
    code: string;
    /** Message en français, affichable à l'utilisateur. */
    message: string;
    /** Détails de validation éventuels (champ → problème). */
    details?: Record<string, string>;
  };
}
