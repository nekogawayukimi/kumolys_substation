/** Kumolys JSMyData : administration des bases (JsMyData), app réservée à un rôle. */

export type JsmydataEngine = 'mysql' | 'postgres';

/** Serveur de bases partagé par un administrateur. */
export interface JsmydataServer {
  id: number;
  name: string;
  engine: JsmydataEngine;
  host: string;
  port: number;
  /** PostgreSQL : base de connexion. */
  database: string | null;
  /** Utilisateur rangé dans le coffre de la personne (null : aucun identifiant rangé). */
  savedUser: string | null;
}

export interface JsmydataServerInput {
  name: string;
  engine: JsmydataEngine;
  host: string;
  port: number;
  database?: string;
}

export interface JsmydataStatus {
  /** JsMyData est livré avec cette installation. */
  installed: boolean;
  /** La personne peut ajouter et modifier les serveurs (administrateur de Kumolys). */
  canManage: boolean;
  servers: JsmydataServer[];
}

export interface JsmydataOpenRequest {
  user?: string;
  password?: string;
  /** Ranger ces identifiants dans le coffre (chiffrés). */
  remember?: boolean;
}
