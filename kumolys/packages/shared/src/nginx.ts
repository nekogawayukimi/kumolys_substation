/** Kumolys NGINX : gestion du nginx déjà installé sur le serveur (app réservée à un rôle). */

/** Ce qu'un fichier de site déclare, lu dans sa configuration. */
export interface NginxSiteSummary {
  serverNames: string[];
  /** Ports écoutés (443 ssl, 80…). */
  listens: string[];
  https: boolean;
  /** Proxy vers (http://127.0.0.1:3100…), le premier trouvé. */
  proxyPass: string | null;
  /** Dossier servi (root), le premier trouvé. */
  root: string | null;
  /** Nom du certificat Let's Encrypt utilisé (dossier de /etc/letsencrypt/live). */
  certName: string | null;
  /** Redirige tout vers HTTPS (return 301 https://…). */
  redirectsToHttps: boolean;
}

export interface NginxSite {
  name: string;
  enabled: boolean;
  size: number;
  mtime: string;
  /** Site de Kumolys lui-même : protégé (confirmation + retour arrière auto). */
  kumolys: boolean;
  summary: NginxSiteSummary;
}

export interface NginxCert {
  name: string;
  domains: string[];
  issuer: string;
  validFrom: string;
  validTo: string;
  /** Jours restants (négatif : expiré). */
  daysLeft: number;
  /** Sites qui l'utilisent. */
  sites: string[];
}

export interface NginxChange {
  id: number;
  target: string;
  note: string;
  at: string;
  author: { id: number; displayName: string; avatarVersion?: string | null } | null;
}

export interface NginxStatusResponse {
  /** L'agent système est installé et répond. */
  agent: boolean;
  running: boolean;
  version: string;
  layout: 'debian' | 'confd' | null;
  configOk: boolean;
  testOutput: string;
  certbot: boolean;
  host: string;
  kumolysSite: string | null;
}

export interface NginxDashboardResponse {
  status: NginxStatusResponse;
  sites: NginxSite[];
  certs: NginxCert[];
  changes: NginxChange[];
  system: { cpus: number; load: number; memTotal: number; memUsed: number; uptimeSec: number };
}

export interface NginxFile {
  content: string;
  hash: string;
  enabled?: boolean;
  /** Chemin affiché dans la barre d'état. */
  path: string;
}

export interface NginxWriteResponse {
  ok: boolean;
  output: string;
  reloaded: boolean;
  /** Site de Kumolys : modification à confirmer avant cette heure, sinon annulée. */
  pending?: { token: string; confirmBy: string };
  hash?: string;
}

export interface NginxVersion {
  id: number;
  target: string;
  note: string;
  at: string;
  author: { id: number; displayName: string } | null;
  size: number;
}

export interface NginxLogFile {
  name: string;
  size: number;
  mtime: string;
}

export interface NginxActionResult {
  ok: boolean;
  output: string;
}
