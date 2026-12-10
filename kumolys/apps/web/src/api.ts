import {
  type CodepointRanges,
  type FontAnalysisResponse,
  type FontBulkRequest,
  type FontBulkResponse,
  type FontsAdminAccount,
  type FontsAdminOverview,
  type FontCommitRequest,
  type FontCommitResponse,
  type FontsListResponse,
  type FontsSettings,
  type FontTarget,
  type JsmydataOpenRequest,
  type TerminalAdminResponse,
  type TerminalAdminSettings,
  type TerminalConnectionInput,
  type TerminalKey,
  type TerminalKnownHost,
  type TerminalOpenRequest,
  type TerminalOpenResponse,
  type TerminalSharedServerInput,
  type TerminalStatus,
  type JsmydataServerInput,
  type JsmydataStatus,
  type NginxActionResult,
  type NginxCert,
  type NginxDashboardResponse,
  type NginxFile,
  type NginxLogFile,
  type NginxSite,
  type NginxSiteSummary,
  type NginxStatusResponse,
  type NginxVersion,
  type NginxWriteResponse,
  type RoleAuditEntry,
  type RoleGateResponse,
  type RoleInput,
  type RolesResponse,
  type RoleUnlockRequest,
  type UserRolesResponse,
  type AppPrefs,
  type AppPrefsResponse,
  type InvitationCreated,
  type InvitationInfo,
  type NextcloudImportRequest,
  type NextcloudImportResult,
  type NextcloudPreview,
  type NextcloudSource,
  type Announcement,
  type AnnouncementInput,
  type AnnouncementNotice,
  type ReceivedAnnouncementsResponse,
  type NotificationPrefs,
  type NotificationsResponse,
  type SearchResponse,
  type AdminAppsResponse,
  type AppearanceResponse,
  type AppearanceSettings,
  type MediaInfo,
  type MediaQuality,
  type MediaVideoMode,
  type MediaAudioMode,
  type MailAccountCreate,
  type MailAccountInfo,
  type MailAccountUpdate,
  type MailFolder,
  type MailListFilter,
  type MailListResponse,
  type MailMoved,
  type MailMessage,
  type MailPasswordReset,
  type MailBoxCreate,
  type MailBoxInfo,
  type MailBoxRole,
  type MailLabel,
  type MailLabelColor,
  type MailServersFound,
  type MailSharedBoxAdmin,
  type MailSharedInfo,
  type MailPreferences,
  type MailSendRequest,
  type MeeluSettings,
  type MeeluSettingsUpdate,
  type MeeluStatus,
  type MyMailbox,
  type CraftLockResponse,
  type SsoClient,
  type SsoClientCreated,
  type SsoClientInput,
  type SsoClientsResponse,
  type SsoConsent,
  type SsoConsentsResponse,
  type SsoLauncherResponse,
  type SsoDecision,
  type SsoRequestInfo,
  type AddressBookInfo,
  type AddressBooksResponse,
  type CalendarEvent,
  type CalendarEventsResponse,
  type EventPatch,
  type EventPatchResult,
  type FreeBusyResponse,
  type InvitationsResponse,
  type ReplyRequest,
  type CalendarInfo,
  type CalendarRequest,
  type SubscriptionPreview,
  type SubscriptionRequest,
  type CalendarsResponse,
  type Contact,
  type ContactInput,
  type ContactsResponse,
  type EventInput,
  type EventUpdate,
  type ImportResult,
  type PimShare,
  type AppPasswordCreated,
  type AppPasswordCreateRequest,
  type AppPasswordInfo,
  type AppPasswordsResponse,
  type AclResponse,
  type AclRule,
  type AdminStorage,
  type AdminStorageRequest,
  type AdminStoragesResponse,
  type DirectoryEntry,
  type DirectoryResponse,
  type PublicShareInfo,
  type ShareCreateRequest,
  type ShareInfo,
  type SharesResponse,
  type ShareUpdateRequest,
  type SpaceInfo,
  type SpacesResponse,
  type ConflictMode,
  type FileEntriesResponse,
  type FileEntry,
  type NewFileKind,
  type FileLinkResponse,
  type FileLinkToken,
  type FileListResponse,
  type TrashResponse,
  type UploadStartRequest,
  type UploadStatus,
  type VersionsResponse,
  type AdminGroup,
  type AdminGroupInput,
  type AdminGroupsResponse,
  type AdminSettings,
  type AdminSettingsUpdate,
  type AdminUser,
  type AdminUserCreate,
  type AdminUserUpdate,
  type AdminUsersResponse,
  type PasswordChange,
  type ProfileResponse,
  type ProfileUpdate,
  type RegisterRequest,
  type SessionInfo,
  type SessionsResponse,
  type TotpChallengeResponse,
  type TotpSetupResponse,
  API_PREFIX,
  CSRF_HEADER,
  type ApiErrorBody,
  type AppsResponse,
  type HealthResponse,
  type InstanceInfo,
  type LoginRequest,
  type MeResponse,
  type SessionUser,
  SETUP_TOKEN_HEADER,
  type SetupCompleteRequest,
  type SetupDatabaseInput,
  type SetupDatabaseTestResponse,
  type SetupDefaultsResponse,
  type SetupStatusResponse,
  type CodeAdminResponse,
  type CodeAdminSettings,
  type CodeFilesResponse,
  type CodeGitBranch,
  type CodeGitCommit,
  type CodeGitStatus,
  type CodePreviewResponse,
  type CodeStatusResponse,
  type CodeOpenResponse,
  type CodeSearchResponse,
  type OctozipCreateRequest,
  type OctozipExtractRequest,
  type OctozipExtractResponse,
  type OctozipListResponse,
  type OctozipTestResponse,
  type LibraryAlbumDetail,
  type LibraryHomeResponse,
  type LibraryKind,
  type LibraryListResponse,
  type LibraryMovieDetail,
  type LibraryPendingResponse,
  type LibraryShowDetail,
  type LibrarySource,
  type Recognition,
  type TorrentAddRequest,
  type TorrentAdminSettings,
  type TorrentBootResponse,
  type TorrentDetail,
  type TorrentFeed,
  type TorrentInspectResponse,
  type TorrentListResponse,
  type TorrentPriority,
  type TorrentRssResponse,
  type TorrentRule,
  type TorrentSearchResponse,
  type TorrentSummary,
  type MfaMethodAddedResponse,
  type MfaMethods,
  type MfaRequirement,
  type MfaStatusResponse,
  type RecoveryCodesResponse,
} from '@kumolys/shared';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';

/** Erreur renvoyée par l'API, avec son code stable. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Détails de validation : champ → message. */
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

async function call<T>(
  method: Method,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...extraHeaders };
  if (method !== 'GET') headers[CSRF_HEADER] = '1';
  const raw = body instanceof Blob;
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'application/octet-stream';
  let res: Response;
  try {
    res = await fetch(API_PREFIX + path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Serveur injoignable.');
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    // App réservée verrouillée après inactivité : sa garde (RoleGate) redemande l'identité.
    if (err?.error?.code === 'role_reauth' && typeof window !== 'undefined')
      window.dispatchEvent(new CustomEvent('kumolys:role-reauth'));
    throw new ApiError(
      res.status,
      err?.error?.code ?? 'http_error',
      err?.error?.message ?? `Erreur ${res.status}.`,
      err?.error?.details,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Appareil connecté par une app : Kumolys Substation (ordinateur) ou Kumolys pour Android. */
export interface DeviceInfo {
  id: number;
  app: 'substation' | 'android';
  name: string;
  os: string;
  appVersion: string;
  createdAt: string;
  lastUsedAt: string;
  lastIp: string | null;
}

export const api = {
  health: () => call<HealthResponse>('GET', '/health'),
  instance: () => call<InstanceInfo>('GET', '/instance'),
  /** L'utilisateur connecté, ou `null` sans session. */
  me: async (): Promise<SessionUser | null> => {
    try {
      return (await call<MeResponse>('GET', '/auth/me')).user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  /** Connexion : le compte, ou une étape de double authentification. */
  /** Compte connecté et double authentification exigée, ou `null` sans session. */
  session: async (): Promise<MeResponse | null> => {
    try {
      return await call<MeResponse>('GET', '/auth/me');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  login: async (credentials: LoginRequest): Promise<LoginResult> => {
    const res = await call<MeResponse | TotpChallengeResponse>('POST', '/auth/login', credentials);
    return 'totpRequired' in res
      ? {
          challenge: res.challenge,
          methods: res.methods ?? { totp: true, passkey: false, recovery: false },
        }
      : { user: res.user, requirement: res.mfaRequirement ?? null };
  },
  loginTotp: (challenge: string, code: string, remember = false) =>
    call<MeResponse>('POST', '/auth/totp', { challenge, code, remember }),
  loginRecovery: (challenge: string, code: string) =>
    call<MeResponse>('POST', '/auth/recovery', { challenge, code }),
  loginPasskeyOptions: (challenge: string) =>
    call<PublicKeyCredentialRequestOptionsJSON>('POST', '/auth/passkey/options', { challenge }),
  loginPasskey: (challenge: string, response: AuthenticationResponseJSON, remember = false) =>
    call<MeResponse>('POST', '/auth/passkey', { challenge, response, remember }),
  register: (input: RegisterRequest) => call<MeResponse>('POST', '/auth/register', input),
  logout: () => call<void>('POST', '/auth/logout'),
  apps: async () => (await call<AppsResponse>('GET', '/apps')).apps,
  setupStatus: () => call<SetupStatusResponse>('GET', '/setup/status'),

  profile: () => call<ProfileResponse>('GET', '/me'),
  updateProfile: (input: ProfileUpdate) => call<ProfileResponse>('PATCH', '/me', input),
  changePassword: (input: PasswordChange) => call<void>('POST', '/me/password', input),
  sessions: async (): Promise<SessionInfo[]> =>
    (await call<SessionsResponse>('GET', '/me/sessions')).sessions,
  closeSession: (id: string) => call<void>('DELETE', `/me/sessions/${encodeURIComponent(id)}`),
  /** Ordinateurs connectés par l'app Kumolys Substation (jetons d'appareil). */
  devices: async (): Promise<DeviceInfo[]> =>
    (await call<{ devices: DeviceInfo[] }>('GET', '/me/devices')).devices,
  revokeDevice: (id: number) => call<void>('DELETE', `/me/devices/${id}`),
  totpSetup: (password: string) => call<TotpSetupResponse>('POST', '/me/totp/setup', { password }),
  totpEnable: (code: string) => call<MfaMethodAddedResponse>('POST', '/me/totp/enable', { code }),
  totpRemove: (password: string) => call<void>('POST', '/me/totp/remove', { password }),
  /** Double authentification : état, codes de secours, appareils de confiance, clés d'accès. */
  mfa: () => call<MfaStatusResponse>('GET', '/me/mfa'),
  mfaDisable: (password: string) => call<void>('POST', '/me/mfa/disable', { password }),
  recoveryCodes: (password: string) =>
    call<RecoveryCodesResponse>('POST', '/me/mfa/recovery-codes', { password }),
  forgetTrustedDevice: (id: number) => call<void>('DELETE', `/me/mfa/trusted-devices/${id}`),
  forgetTrustedDevices: () => call<void>('DELETE', '/me/mfa/trusted-devices'),
  passkeyOptions: (password: string) =>
    call<PublicKeyCredentialCreationOptionsJSON>('POST', '/me/passkeys/options', { password }),
  addPasskey: (response: RegistrationResponseJSON, name?: string) =>
    call<MfaMethodAddedResponse>('POST', '/me/passkeys', { response, name }),
  renamePasskey: (id: number, name: string) => call<void>('PATCH', `/me/passkeys/${id}`, { name }),
  removePasskey: (id: number, password: string) =>
    call<void>('POST', `/me/passkeys/${id}/remove`, { password }),
  appPasswords: async (): Promise<AppPasswordInfo[]> =>
    (await call<AppPasswordsResponse>('GET', '/me/app-passwords')).appPasswords,
  createAppPassword: (input: AppPasswordCreateRequest) =>
    call<AppPasswordCreated>('POST', '/me/app-passwords', input),
  deleteAppPassword: (id: number) => call<void>('DELETE', `/me/app-passwords/${id}`),
  /** Apparence du bureau (thème, accent, fond) : la sienne et celle de ses groupes. */
  appearance: () => call<AppearanceResponse>('GET', '/me/appearance'),
  updateAppearance: (input: Partial<AppearanceSettings>) =>
    call<AppearanceResponse>('PATCH', '/me/appearance', input),
  uploadWallpaper: (file: Blob) =>
    call<AppearanceResponse>('PUT', '/me/appearance/wallpaper', file),
  deleteWallpaper: () => call<AppearanceResponse>('DELETE', '/me/appearance/wallpaper'),
  /** Photo de profil (déjà recadrée) ; renvoie sa nouvelle version. */
  uploadAvatar: async (image: Blob): Promise<string> =>
    (await call<{ avatarVersion: string }>('PUT', '/me/avatar', image)).avatarVersion,
  deleteAvatar: () => call<{ avatarVersion: null }>('DELETE', '/me/avatar'),
  /** Lien d'invitation : qui est invité, puis choix du mot de passe (connecte ensuite). */
  invitation: (token: string) =>
    call<InvitationInfo>('GET', `/auth/invitations/${encodeURIComponent(token)}`),
  acceptInvitation: async (token: string, password: string): Promise<SessionUser | null> =>
    (
      await call<{ user: SessionUser | null }>(
        'POST',
        `/auth/invitations/${encodeURIComponent(token)}`,
        { password },
      )
    ).user,
};

export type LoginResult =
  | { user: SessionUser; requirement: MfaRequirement | null }
  | { challenge: string; methods: MfaMethods };

/** Application Administration. */
/** Rôles : apps réservées (Kumolys NGINX, JSMyData, Torrent) et accès d'une session. */
export const rolesApi = {
  list: () => call<RolesResponse>('GET', '/admin/roles'),
  create: (input: RoleInput) => call<{ id: number }>('POST', '/admin/roles', input),
  update: (id: number, input: RoleInput) =>
    call<{ id: number }>('PUT', `/admin/roles/${id}`, input),
  remove: (id: number) => call<void>('DELETE', `/admin/roles/${id}`),
  userRoles: async (userId: number) =>
    (await call<UserRolesResponse>('GET', `/admin/users/${userId}/roles`)).roles,
  setUserRoles: async (userId: number, roleIds: number[]) =>
    (await call<UserRolesResponse>('PUT', `/admin/users/${userId}/roles`, { roleIds })).roles,
  audit: async (app?: string) =>
    (
      await call<{ entries: RoleAuditEntry[] }>(
        'GET',
        `/admin/roles/audit${app ? `?app=${encodeURIComponent(app)}` : ''}`,
      )
    ).entries,
  gate: (app: string) => call<RoleGateResponse>('GET', `/roles/gate/${app}`),
  unlock: (input: RoleUnlockRequest) => call<RoleGateResponse>('POST', '/roles/unlock', input),
  requestAccess: (path: string) => call<void>('POST', '/roles/request-access', { path }),
};

const enc = encodeURIComponent;

/** Kumolys NGINX (app réservée à un rôle). */
export const nginxApi = {
  status: () => call<NginxStatusResponse>('GET', '/nginx/status'),
  dashboard: () => call<NginxDashboardResponse>('GET', '/nginx/dashboard'),
  sites: async () => (await call<{ sites: NginxSite[] }>('GET', '/nginx/sites')).sites,
  site: (name: string) =>
    call<NginxFile & { summary: NginxSiteSummary; kumolys: boolean }>(
      'GET',
      `/nginx/sites/${enc(name)}`,
    ),
  saveSite: (name: string, content: string, baseHash?: string, note?: string) =>
    call<NginxWriteResponse>('PUT', `/nginx/sites/${enc(name)}`, { content, baseHash, note }),
  setEnabled: (name: string, enabled: boolean) =>
    call<NginxWriteResponse>('POST', `/nginx/sites/${enc(name)}/enabled`, { enabled }),
  deleteSite: (name: string, password: string) =>
    call<void>('DELETE', `/nginx/sites/${enc(name)}`, { password }),
  confirm: (token: string) => call<{ confirmed: boolean }>('POST', '/nginx/confirm', { token }),
  main: () => call<NginxFile>('GET', '/nginx/main'),
  saveMain: (content: string, baseHash?: string, note?: string) =>
    call<NginxWriteResponse>('PUT', '/nginx/main', { content, baseHash, note }),
  test: () => call<NginxActionResult>('POST', '/nginx/test'),
  reload: () => call<NginxActionResult>('POST', '/nginx/reload'),
  restart: (password: string) => call<NginxActionResult>('POST', '/nginx/restart', { password }),
  logs: async () => (await call<{ logs: NginxLogFile[] }>('GET', '/nginx/logs')).logs,
  log: (name: string, bytes = 256 * 1024) =>
    call<{ text: string; size: number }>('GET', `/nginx/logs/${enc(name)}?bytes=${bytes}`),
  certs: async () => (await call<{ certs: NginxCert[] }>('GET', '/nginx/certs')).certs,
  obtainCert: (domains: string[], email?: string) =>
    call<NginxActionResult>('POST', '/nginx/certs', { domains, email }),
  renewCert: (name: string) => call<NginxActionResult>('POST', `/nginx/certs/${enc(name)}/renew`),
  versions: async (target?: string) =>
    (
      await call<{ versions: NginxVersion[] }>(
        'GET',
        `/nginx/versions${target ? `?target=${enc(target)}` : ''}`,
      )
    ).versions,
  version: (id: number) =>
    call<{ target: string; content: string }>('GET', `/nginx/versions/${id}`),
  restoreVersion: (id: number) => call<NginxWriteResponse>('POST', `/nginx/versions/${id}/restore`),
};

/** Kumolys JSMyData (app réservée à un rôle). */
export const jsmydataApi = {
  status: () => call<JsmydataStatus>('GET', '/jsmydata/status'),
  addServer: (input: JsmydataServerInput) =>
    call<{ id: number }>('POST', '/jsmydata/servers', input),
  updateServer: (id: number, input: JsmydataServerInput) =>
    call<{ id: number }>('PUT', `/jsmydata/servers/${id}`, input),
  removeServer: (id: number) => call<void>('DELETE', `/jsmydata/servers/${id}`),
  forget: (id: number) => call<void>('DELETE', `/jsmydata/servers/${id}/credentials`),
  open: (id: number, body: JsmydataOpenRequest = {}) =>
    call<{ url: string }>('POST', `/jsmydata/servers/${id}/open`, body),
};

export const terminalApi = {
  status: () => call<TerminalStatus>('GET', '/terminal/status'),
  addConnection: (input: TerminalConnectionInput) =>
    call<{ id: number }>('POST', '/terminal/connections', input),
  updateConnection: (id: number, input: TerminalConnectionInput) =>
    call<{ id: number }>('PUT', `/terminal/connections/${id}`, input),
  removeConnection: (id: number) => call<void>('DELETE', `/terminal/connections/${id}`),
  open: (body: TerminalOpenRequest) =>
    call<TerminalOpenResponse>('POST', '/terminal/sessions', body),
  attach: (id: string) => call<{ attach: string }>('POST', `/terminal/sessions/${id}/attach`),
  share: (id: string, shared: boolean) =>
    call<void>('POST', `/terminal/sessions/${id}/share`, { shared }),
  close: (id: string) => call<void>('DELETE', `/terminal/sessions/${id}`),
  upload: (id: string, file: File) =>
    call<{ path: string }>('POST', `/terminal/sessions/${id}/upload`, file, {
      'X-File-Name': encodeURIComponent(file.name),
    }),
  keys: () => call<TerminalKey[]>('GET', '/terminal/keys'),
  generateKey: (name: string, passphrase?: string) =>
    call<{ path: string }>('POST', '/terminal/keys', passphrase ? { name, passphrase } : { name }),
  authorizeKey: (path: string, unixUser: string) =>
    call<void>('POST', '/terminal/keys/authorize', { path, unixUser }),
  cancelAuthorize: (unixUser: string) =>
    call<void>('DELETE', `/terminal/keys/authorize/${encodeURIComponent(unixUser)}`),
  knownHosts: () => call<TerminalKnownHost[]>('GET', '/terminal/known-hosts'),
  forgetHost: (host: string, port: number) =>
    call<void>('DELETE', '/terminal/known-hosts', { host, port }),
  admin: () => call<TerminalAdminResponse>('GET', '/admin/terminal'),
  saveAdmin: (settings: TerminalAdminSettings) =>
    call<TerminalAdminResponse>('PUT', '/admin/terminal/settings', settings),
  addShared: (input: TerminalSharedServerInput) =>
    call<{ id: number }>('POST', '/admin/terminal/shared', input),
  updateShared: (id: number, input: TerminalSharedServerInput) =>
    call<{ id: number }>('PUT', `/admin/terminal/shared/${id}`, input),
  removeShared: (id: number) => call<void>('DELETE', `/admin/terminal/shared/${id}`),
  recordingUrl: (logId: number) => `${API_PREFIX}/admin/terminal/log/${logId}/recording`,
};

export const adminApi = {
  users: async (): Promise<AdminUser[]> =>
    (await call<AdminUsersResponse>('GET', '/admin/users')).users,
  createUser: (input: AdminUserCreate) => call<AdminUser>('POST', '/admin/users', input),
  updateUser: (id: number, input: AdminUserUpdate) =>
    call<AdminUser>('PATCH', `/admin/users/${id}`, input),
  deleteUser: (id: number) => call<void>('DELETE', `/admin/users/${id}`),
  groups: async (): Promise<AdminGroup[]> =>
    (await call<AdminGroupsResponse>('GET', '/admin/groups')).groups,
  createGroup: (input: AdminGroupInput) => call<AdminGroup>('POST', '/admin/groups', input),
  updateGroup: (id: number, input: Partial<AdminGroupInput>) =>
    call<AdminGroup>('PATCH', `/admin/groups/${id}`, input),
  deleteGroup: (id: number) => call<void>('DELETE', `/admin/groups/${id}`),
  uploadGroupWallpaper: (id: number, file: Blob) =>
    call<AdminGroup>('PUT', `/admin/groups/${id}/wallpaper`, file),
  deleteGroupWallpaper: (id: number) => call<AdminGroup>('DELETE', `/admin/groups/${id}/wallpaper`),
  settings: () => call<AdminSettings>('GET', '/admin/settings'),
  apps: async () => (await call<AdminAppsResponse>('GET', '/admin/apps')).apps,
  setAppEnabled: async (id: string, enabled: boolean) =>
    (await call<AdminAppsResponse>('PATCH', `/admin/apps/${encodeURIComponent(id)}`, { enabled }))
      .apps,
  updateSettings: (input: AdminSettingsUpdate) =>
    call<AdminSettings>('PATCH', '/admin/settings', input),
  uploadBranding: (asset: 'logo' | 'wallpaper', file: Blob) =>
    call<AdminSettings>('PUT', `/admin/branding/${asset}`, file),
  deleteBranding: (asset: 'logo' | 'wallpaper') =>
    call<AdminSettings>('DELETE', `/admin/branding/${asset}`),
  uploadUserAvatar: async (id: number, image: Blob): Promise<string> =>
    (await call<{ avatarVersion: string }>('PUT', `/admin/users/${id}/avatar`, image))
      .avatarVersion,
  deleteUserAvatar: (id: number) =>
    call<{ avatarVersion: null }>('DELETE', `/admin/users/${id}/avatar`),
  /** Nouveau lien pour choisir son mot de passe (l'ancien cesse de marcher). */
  createInvitation: (id: number) =>
    call<InvitationCreated>('POST', `/admin/users/${id}/invitation`),
  nextcloudPreview: (source: NextcloudSource) =>
    call<NextcloudPreview>('POST', '/admin/nextcloud/preview', source),
  nextcloudImport: (input: NextcloudImportRequest) =>
    call<NextcloudImportResult>('POST', '/admin/nextcloud/import', input),
};

/** Appels de l'assistant d'installation, signés par le jeton du lien à usage unique. */
export function setupApi(token: string) {
  const h = { [SETUP_TOKEN_HEADER]: token };
  return {
    defaults: () => call<SetupDefaultsResponse>('GET', '/setup/defaults', undefined, h),
    testDatabase: (input: SetupDatabaseInput) =>
      call<SetupDatabaseTestResponse>('POST', '/setup/database/test', input, h),
    complete: (input: SetupCompleteRequest) => call<void>('POST', '/setup/complete', input, h),
  };
}

const q = (space: string, path: string) =>
  `space=${encodeURIComponent(space)}&path=${encodeURIComponent(path)}`;
const sp = (space: string) => `space=${encodeURIComponent(space)}`;

/** Application Fichiers : chaque appel désigne un espace (« home », « st:3 », « sh:12 »). */
export const filesApi = {
  spaces: async (): Promise<SpaceInfo[]> =>
    (await call<SpacesResponse>('GET', '/files/spaces')).spaces,
  list: (space: string, path: string) =>
    call<FileListResponse>('GET', `/files/list?${q(space, path)}`),
  stat: (space: string, path: string) => call<FileEntry>('GET', `/files/stat?${q(space, path)}`),
  /** Jeton du lien interne d'un élément (créé à la première demande). */
  linkToken: (space: string, path: string) =>
    call<FileLinkToken>('POST', '/files/link', { space, path }),
  /** Lien interne (`/f/<jeton>`) : où l'ouvrir pour la personne connectée. */
  link: (token: string) =>
    call<FileLinkResponse>('GET', `/files/link/${encodeURIComponent(token)}`),
  search: async (space: string, text: string): Promise<FileEntry[]> =>
    (
      await call<FileEntriesResponse>(
        'GET',
        `/files/search?${sp(space)}&q=${encodeURIComponent(text)}`,
      )
    ).entries,
  recent: async (exts: readonly string[] = []): Promise<FileEntry[]> =>
    (
      await call<FileEntriesResponse>(
        'GET',
        exts.length ? `/files/recent?ext=${encodeURIComponent(exts.join(','))}` : '/files/recent',
      )
    ).entries,
  favorites: async (): Promise<FileEntry[]> =>
    (await call<FileEntriesResponse>('GET', '/files/favorites')).entries,
  setFavorite: (space: string, path: string, favorite: boolean) =>
    call<FileEntry>('POST', '/files/favorite', { space, path, favorite }),
  mkdir: (space: string, path: string) => call<FileEntry>('POST', '/files/mkdir', { space, path }),
  newFile: (space: string, path: string, kind: NewFileKind) =>
    call<FileEntry>('POST', '/files/new', { space, path, kind }),
  move: (
    space: string,
    from: string,
    to: string,
    conflict: ConflictMode = 'fail',
    toSpace = space,
  ) => call<FileEntry>('POST', '/files/move', { space, from, to, toSpace, conflict }),
  copy: (
    space: string,
    from: string,
    to: string,
    conflict: ConflictMode = 'fail',
    toSpace = space,
  ) => call<FileEntry>('POST', '/files/copy', { space, from, to, toSpace, conflict }),
  trash: (space: string, paths: string[]) => call<void>('POST', '/files/trash', { space, paths }),
  trashList: (space: string) => call<TrashResponse>('GET', `/files/trash?${sp(space)}`),
  restore: (space: string, id: number) =>
    call<FileEntry>('POST', `/files/trash/${id}/restore?${sp(space)}`),
  deleteForever: (space: string, id: number) =>
    call<void>('DELETE', `/files/trash/${id}?${sp(space)}`),
  emptyTrash: (space: string) => call<void>('DELETE', `/files/trash?${sp(space)}`),
  versions: (space: string, path: string) =>
    call<VersionsResponse>('GET', `/files/versions?${q(space, path)}`),
  restoreVersion: (id: number) => call<FileEntry>('POST', `/files/versions/${id}/restore`),
  startUpload: (input: UploadStartRequest) => call<UploadStatus>('POST', '/files/uploads', input),
  uploadStatus: (id: string) => call<UploadStatus>('GET', `/files/uploads/${id}`),
  completeUpload: (id: string) => call<FileEntry>('POST', `/files/uploads/${id}/complete`),
  abortUpload: (id: string) => call<void>('DELETE', `/files/uploads/${id}`),
  contentUrl: (id: number, download = false) =>
    `${API_PREFIX}/files/${id}/content${download ? '?download=1' : ''}`,
  versionUrl: (id: number) => `${API_PREFIX}/files/versions/${id}/content`,
  /** Remplace le contenu d'un fichier existant (éditeurs) ; l'ancien devient une version. */
  writeContent: (id: number, content: Blob, etag?: string) =>
    call<FileEntry>(
      'PUT',
      `/files/${id}/content`,
      content,
      etag ? { 'If-Match': `"${etag}"` } : {},
    ),

  shares: async (space: string, path: string): Promise<ShareInfo[]> =>
    (await call<SharesResponse>('GET', `/files/shares?${q(space, path)}`)).shares,
  createShare: (input: ShareCreateRequest) => call<ShareInfo>('POST', '/files/shares', input),
  updateShare: (id: number, input: ShareUpdateRequest) =>
    call<ShareInfo>('PATCH', `/files/shares/${id}`, input),
  deleteShare: (id: number) => call<void>('DELETE', `/files/shares/${id}`),
  directory: async (text: string, includeSelf = false): Promise<DirectoryEntry[]> =>
    (
      await call<DirectoryResponse>(
        'GET',
        `/directory?q=${encodeURIComponent(text)}${includeSelf ? '&self=1' : ''}`,
      )
    ).entries,
  acl: (space: string, path: string) => call<AclResponse>('GET', `/files/acl?${q(space, path)}`),
  setAcl: (space: string, path: string, rules: AclRule[]) =>
    call<void>('PUT', '/files/acl', { space, path, rules }),
};

/**
 * Écrit un fichier texte entier (éditeurs) par l'envoi par morceaux : l'ancien
 * contenu devient une version, le quota est vérifié comme pour tout envoi.
 */
export async function writeTextFile(
  space: string,
  path: string,
  text: string,
  conflict: ConflictMode = 'replace',
): Promise<FileEntry> {
  return writeBlobFile(space, path, new Blob([text]), conflict);
}

/** Écrit un fichier entier, par morceaux de la taille que le serveur demande. */
export async function writeBlobFile(
  space: string,
  path: string,
  blob: Blob,
  conflict: ConflictMode = 'replace',
): Promise<FileEntry> {
  let status = await filesApi.startUpload({ space, path, size: blob.size, conflict });
  const signal = new AbortController().signal;
  while (status.received < blob.size) {
    const end = Math.min(blob.size, status.received + status.chunkSize);
    status = await putChunk(
      status.id,
      status.received,
      blob.slice(status.received, end, 'application/octet-stream'),
      () => undefined,
      signal,
    );
  }
  return filesApi.completeUpload(status.id);
}

/** Kumolys Fonts : bibliothèque de polices, import en deux temps, actions en masse. */
export const fontsApi = {
  bulk: (req: FontBulkRequest) => call<FontBulkResponse>('POST', '/fonts/bulk', req),
  createCollection: (name: string, families: string[] = []) =>
    call<{ id: number }>('POST', '/fonts/collections', { name, families }),
  renameCollection: (id: number, name: string) =>
    call<void>('PATCH', `/fonts/collections/${id}`, { name }),
  deleteCollection: (id: number) => call<void>('DELETE', `/fonts/collections/${id}`),
  collectionItems: (id: number, families: string[], remove = false) =>
    call<void>('POST', `/fonts/collections/${id}/items`, { families, remove }),
  reportUsage: (file: string, label: string, families: string[]) =>
    call<void>('POST', '/fonts/usage', { file, label, families }),
  adminOverview: () => call<FontsAdminOverview>('GET', '/fonts/admin/overview'),
  adminAccounts: () => call<FontsAdminAccount[]>('GET', '/fonts/admin/accounts'),
  adminCsvUrl: () => `${API_PREFIX}/fonts/admin/export.csv`,
  list: () => call<FontsListResponse>('GET', '/fonts'),
  /** Analyse un fichier (police, collection ou .zip) ; `token` ajoute au même import. */
  analyze: (file: Blob, name: string, token?: string) =>
    call<FontAnalysisResponse>(
      'POST',
      `/fonts/analyze?name=${encodeURIComponent(name)}${token ? `&token=${encodeURIComponent(token)}` : ''}`,
      file,
    ),
  commit: (input: FontCommitRequest) => call<FontCommitResponse>('POST', '/fonts/commit', input),
  setEnabled: (id: string, enabled: boolean) =>
    call<void>('PATCH', `/fonts/${encodeURIComponent(id)}`, { enabled }),
  move: (id: string, target: FontTarget, confirmShare = false) =>
    call<void>('PATCH', `/fonts/${encodeURIComponent(id)}`, { target, confirmShare }),
  remove: (id: string) => call<void>('DELETE', `/fonts/${encodeURIComponent(id)}`),
  coverage: async (id: string) =>
    (await call<{ ranges: CodepointRanges }>('GET', `/fonts/${encodeURIComponent(id)}/coverage`))
      .ranges,
  settings: () => call<FontsSettings>('GET', '/fonts/settings'),
  saveSettings: (s: FontsSettings) => call<FontsSettings>('PUT', '/fonts/settings', s),
};

/** Messagerie : liaison à Meelu et boîtes des comptes (administration). */
export const mailAdminApi = {
  settings: () => call<MeeluSettings>('GET', '/admin/mail/settings'),
  saveSettings: (input: MeeluSettingsUpdate) =>
    call<MeeluSettings>('PUT', '/admin/mail/settings', input),
  test: () => call<MeeluStatus>('POST', '/admin/mail/test'),
  domains: async () => (await call<{ domains: string[] }>('GET', '/admin/mail/domains')).domains,
  account: async (userId: number) =>
    (await call<{ account: MailAccountInfo | null }>('GET', `/admin/mail/users/${userId}`)).account,
  create: async (userId: number, input: MailAccountCreate) =>
    (await call<{ account: MailAccountInfo }>('POST', `/admin/mail/users/${userId}`, input))
      .account,
  update: async (userId: number, input: MailAccountUpdate) =>
    (await call<{ account: MailAccountInfo }>('PATCH', `/admin/mail/users/${userId}`, input))
      .account,
  remove: (userId: number) => call<void>('DELETE', `/admin/mail/users/${userId}`),
  addAlias: async (userId: number, localPart: string, domain: string) =>
    (
      await call<{ account: MailAccountInfo }>('POST', `/admin/mail/users/${userId}/aliases`, {
        localPart,
        domain,
      })
    ).account,
  removeAlias: async (userId: number, source: string) =>
    (
      await call<{ account: MailAccountInfo }>(
        'DELETE',
        `/admin/mail/users/${userId}/aliases/${encodeURIComponent(source)}`,
      )
    ).account,
};

const mq = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();

/** Client mail de la personne connectée. `box` : `me`, `x<id>` (ajoutée) ou `s<id>` (partagée). */
export const mailApi = {
  mailbox: async () => (await call<{ mailbox: MyMailbox | null }>('GET', '/me/mail')).mailbox,
  resetPassword: () => call<MailPasswordReset>('POST', '/me/mail/password'),
  boxes: async () => (await call<{ boxes: MailBoxInfo[] }>('GET', '/mail/boxes')).boxes,
  discover: (address: string) =>
    call<MailServersFound>('POST', '/mail/boxes/discover', { address }),
  addBox: async (input: MailBoxCreate) =>
    (await call<{ box: MailBoxInfo }>('POST', '/mail/boxes', input)).box,
  updateBox: async (box: string, input: { name?: string | null; password?: string }) =>
    (await call<{ box: MailBoxInfo }>('PATCH', `/mail/boxes/${box}`, input)).box,
  removeBox: (box: string) => call<void>('DELETE', `/mail/boxes/${box}`),
  createLabel: async (box: string, name: string, color: MailLabelColor) =>
    (await call<{ label: MailLabel }>('POST', '/mail/labels', { box, name, color })).label,
  updateLabel: async (id: number, input: { name?: string; color?: MailLabelColor }) =>
    (await call<{ label: MailLabel }>('PATCH', `/mail/labels/${id}`, input)).label,
  removeLabel: (id: number) => call<void>('DELETE', `/mail/labels/${id}`),
  folders: async (box: string) =>
    (await call<{ folders: MailFolder[] }>('GET', `/mail/folders?${mq({ box })}`)).folders,
  messages: (
    box: string,
    folder: string,
    page = 0,
    search?: string,
    filter: MailListFilter = 'all',
    label?: number | null,
  ) =>
    call<MailListResponse>(
      'GET',
      `/mail/messages?${mq({
        box,
        folder,
        page,
        q: search,
        filter: filter === 'all' ? undefined : filter,
        label: label ?? undefined,
      })}`,
    ),
  message: (box: string, folder: string, uid: number, images?: boolean) =>
    call<{ message: MailMessage; shared: MailSharedInfo | null }>(
      'GET',
      `/mail/message?${mq({ box, folder, uid, images: images === undefined ? undefined : images ? 1 : 0 })}`,
    ),
  /** Corps HTML, servi par Kumolys comme une page isolée (CSP sandbox). */
  bodyUrl: (box: string, folder: string, uid: number, images?: boolean) =>
    `${API_PREFIX}/mail/body?${mq({ box, folder, uid, images: images ? 1 : undefined })}`,
  attachmentUrl: (box: string, folder: string, uid: number, index: number) =>
    `${API_PREFIX}/mail/attachment?${mq({ box, folder, uid, index })}`,
  saveAttachment: async (
    box: string,
    folder: string,
    uid: number,
    index: number,
    space: string,
    dir: string,
  ) =>
    (
      await call<{ entry: FileEntry }>('POST', '/mail/attachment/save', {
        box,
        folder,
        uid,
        index,
        space,
        dir,
      })
    ).entry,
  setFlags: (
    box: string,
    folder: string,
    uids: number[],
    flags: { seen?: boolean; flagged?: boolean; addLabels?: number[]; removeLabels?: number[] },
  ) => call<void>('PATCH', '/mail/messages', { box, folder, uids, ...flags }),
  /** Rend les nouveaux UID dans le dossier d'arrivée (pour « Annuler »). */
  move: (box: string, folder: string, uids: number[], to: string) =>
    call<MailMoved>('POST', '/mail/messages/move', { box, folder, uids, to }),
  remove: (box: string, folder: string, uids: number[], permanently = false) =>
    call<{ result: 'trash' | 'deleted'; moved?: MailMoved }>('POST', '/mail/messages/delete', {
      box,
      folder,
      uids,
      permanently,
    }),
  send: (input: MailSendRequest) => call<{ messageId: string }>('POST', '/mail/send', input),
  saveDraft: (input: MailSendRequest) =>
    call<{ uid: number | null; folder: string }>('POST', '/mail/drafts', input),
  preferences: () => call<MailPreferences>('GET', '/mail/preferences'),
  savePreferences: (input: Partial<MailPreferences>) =>
    call<MailPreferences>('PUT', '/mail/preferences', input),
};

/** Administration › Messagerie › Boîtes partagées. */
export const mailSharedApi = {
  list: async () =>
    (await call<{ boxes: MailSharedBoxAdmin[] }>('GET', '/admin/mail/shared')).boxes,
  create: async (input: {
    localPart: string;
    domain: string;
    name: string;
    quotaMb?: number;
    adopt?: boolean;
  }) => (await call<{ box: MailSharedBoxAdmin }>('POST', '/admin/mail/shared', input)).box,
  rename: async (id: number, name: string) =>
    (await call<{ box: MailSharedBoxAdmin }>('PATCH', `/admin/mail/shared/${id}`, { name })).box,
  remove: (id: number, deleteMailbox: boolean) =>
    call<void>('DELETE', `/admin/mail/shared/${id}${deleteMailbox ? '?mailbox=delete' : ''}`),
  setMembers: async (
    id: number,
    members: ({ userId: number; role: MailBoxRole } | { groupId: number; role: MailBoxRole })[],
  ) =>
    (
      await call<{ box: MailSharedBoxAdmin }>('PUT', `/admin/mail/shared/${id}/members`, {
        members,
      })
    ).box,
  createLabel: async (id: number, name: string, color: MailLabelColor) =>
    (
      await call<{ box: MailSharedBoxAdmin }>('POST', `/admin/mail/shared/${id}/labels`, {
        name,
        color,
      })
    ).box,
  updateLabel: async (
    id: number,
    label: number,
    input: { name?: string; color?: MailLabelColor },
  ) =>
    (
      await call<{ box: MailSharedBoxAdmin }>(
        'PATCH',
        `/admin/mail/shared/${id}/labels/${label}`,
        input,
      )
    ).box,
  removeLabel: async (id: number, label: number) =>
    (await call<{ box: MailSharedBoxAdmin }>('DELETE', `/admin/mail/shared/${id}/labels/${label}`))
      .box,
};

/** Verrous d'édition des apps ArtCraft. */
export const craftApi = {
  lock: (fileId: number, token: string) =>
    call<CraftLockResponse>('POST', `/craft/locks/${fileId}`, { token }),
  /** Libère le verrou, même pendant la fermeture de la page. */
  unlock: (fileId: number, token: string) =>
    void fetch(`${API_PREFIX}/craft/locks/${fileId}?token=${encodeURIComponent(token)}`, {
      method: 'DELETE',
      headers: { [CSRF_HEADER]: '1' },
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => undefined),
};

/** Dossiers de groupe et stockages externes (administrateurs). */
export const storagesApi = {
  list: () => call<AdminStoragesResponse>('GET', '/admin/storages'),
  create: (input: AdminStorageRequest) => call<AdminStorage>('POST', '/admin/storages', input),
  update: (id: number, input: Partial<AdminStorageRequest>) =>
    call<AdminStorage>('PATCH', `/admin/storages/${id}`, input),
  remove: (id: number) => call<void>('DELETE', `/admin/storages/${id}`),
  scan: (id: number) => call<void>('POST', `/admin/storages/${id}/scan`),
};

type PimShareInput = Omit<PimShare, 'name'>;
const id = (v: number | 'directory') => encodeURIComponent(String(v));

/** Agenda (étape 8). Les heures sont en UTC (ISO), les jours entiers en AAAA-MM-JJ. */
export const calendarApi = {
  list: async (): Promise<CalendarInfo[]> =>
    (await call<CalendarsResponse>('GET', '/calendars')).calendars,
  create: (input: CalendarRequest) => call<CalendarInfo>('POST', '/calendars', input),
  update: (calId: number, input: Partial<CalendarRequest>) =>
    call<CalendarInfo>('PATCH', `/calendars/${calId}`, input),
  remove: (calId: number) => call<void>('DELETE', `/calendars/${calId}`),
  setShares: (calId: number, shares: PimShareInput[]) =>
    call<CalendarInfo>('PUT', `/calendars/${calId}/shares`, { shares }),
  setPublic: (calId: number, enabled: boolean) =>
    call<CalendarInfo>('POST', `/calendars/${calId}/public`, { enabled }),
  events: async (from: Date, to: Date) =>
    (
      await call<CalendarEventsResponse>(
        'GET',
        `/calendars/events?from=${from.toISOString()}&to=${to.toISOString()}`,
      )
    ).events,
  createEvent: (calId: number, input: EventInput) =>
    call<{ uid: string }>('POST', `/calendars/${calId}/events`, input),
  updateEvent: (calId: number, uid: string, input: EventUpdate) =>
    call<void>('PATCH', `/calendars/${calId}/events/${encodeURIComponent(uid)}`, input),
  deleteEvent: (calId: number, uid: string, occurrence?: string | null) =>
    call<void>(
      'DELETE',
      `/calendars/${calId}/events/${encodeURIComponent(uid)}${
        occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ''
      }`,
    ),
  import: (calId: number, file: Blob) =>
    call<ImportResult>('POST', `/calendars/${calId}/import`, file),
  exportUrl: (calId: number) => `${API_PREFIX}/calendars/${calId}/export`,
  /** Modification fusionnée, sans verrou (seuls les champs changés). */
  patchEvent: (calId: number, uid: string, patch: EventPatch) =>
    call<EventPatchResult>('PATCH', `/calendars/${calId}/events/${encodeURIComponent(uid)}`, patch),
  /** Prochaine occurrence d'un événement (ouverture depuis une notification). */
  event: async (calId: number, uid: string): Promise<CalendarEvent | undefined> =>
    (
      await call<CalendarEventsResponse>(
        'GET',
        `/calendars/${calId}/events/${encodeURIComponent(uid)}`,
      )
    ).events[0],
  reply: (calId: number, uid: string, status: ReplyRequest['status']) =>
    call<void>('POST', `/calendars/${calId}/events/${encodeURIComponent(uid)}/reply`, { status }),
  /** Abonnement par lien (.ics, webcal://) : aperçu, création, réglages, mise à jour. */
  previewSubscription: (url: string) =>
    call<SubscriptionPreview>('POST', '/calendars/subscriptions/preview', { url }),
  subscribe: (input: SubscriptionRequest) =>
    call<CalendarInfo>('POST', '/calendars/subscriptions', input),
  updateSubscription: (
    calId: number,
    input: Partial<Pick<SubscriptionRequest, 'url' | 'refreshMinutes' | 'keepAlarms'>>,
  ) => call<CalendarInfo>('PATCH', `/calendars/${calId}/subscription`, input),
  refreshSubscription: (calId: number) => call<CalendarInfo>('POST', `/calendars/${calId}/refresh`),
  invitations: async (): Promise<CalendarEvent[]> =>
    (await call<InvitationsResponse>('GET', '/calendars/invitations')).invitations,
  freeBusy: async (users: number[], from: Date, to: Date) =>
    (
      await call<FreeBusyResponse>(
        'GET',
        `/calendars/freebusy?users=${users.join(',')}&from=${from.toISOString()}&to=${to.toISOString()}`,
      )
    ).busy,
};

/** Contacts (étape 8) ; le carnet « directory » est l'annuaire, en lecture seule. */
export const contactsApi = {
  books: async (): Promise<AddressBookInfo[]> =>
    (await call<AddressBooksResponse>('GET', '/addressbooks')).addressBooks,
  createBook: (input: { name: string; description?: string | null }) =>
    call<AddressBookInfo>('POST', '/addressbooks', input),
  updateBook: (bookId: number, input: { name?: string; description?: string | null }) =>
    call<AddressBookInfo>('PATCH', `/addressbooks/${bookId}`, input),
  removeBook: (bookId: number) => call<void>('DELETE', `/addressbooks/${bookId}`),
  setShares: (bookId: number, shares: PimShareInput[]) =>
    call<AddressBookInfo>('PUT', `/addressbooks/${bookId}/shares`, { shares }),
  contacts: async (bookId: number | 'directory'): Promise<Contact[]> =>
    (await call<ContactsResponse>('GET', `/addressbooks/${id(bookId)}/contacts`)).contacts,
  create: (bookId: number, input: ContactInput) =>
    call<Contact>('POST', `/addressbooks/${bookId}/contacts`, input),
  update: (bookId: number, uid: string, input: ContactInput) =>
    call<Contact>('PUT', `/addressbooks/${bookId}/contacts/${encodeURIComponent(uid)}`, input),
  remove: (bookId: number, uid: string) =>
    call<void>('DELETE', `/addressbooks/${bookId}/contacts/${encodeURIComponent(uid)}`),
  import: (bookId: number, file: Blob) =>
    call<ImportResult>('POST', `/addressbooks/${bookId}/import`, file),
  exportUrl: (bookId: number) => `${API_PREFIX}/addressbooks/${bookId}/export`,
};

/** Connexion unique (étape 10) : Kumolys fournisseur d'identité. */
export const ssoApi = {
  describe: (continueUrl: string) =>
    call<SsoRequestInfo>('GET', `/sso/describe?continue=${encodeURIComponent(continueUrl)}`),
  request: (id: string) => call<SsoRequestInfo>('GET', `/sso/requests/${encodeURIComponent(id)}`),
  decide: (id: string, allow: boolean) =>
    call<SsoDecision>('POST', `/sso/requests/${encodeURIComponent(id)}`, { allow }),
  clients: () => call<SsoClientsResponse>('GET', '/admin/sso/clients'),
  createClient: (input: SsoClientInput) =>
    call<SsoClientCreated>('POST', '/admin/sso/clients', input),
  updateClient: (id: number, input: Partial<SsoClientInput>) =>
    call<SsoClient>('PATCH', `/admin/sso/clients/${id}`, input),
  rotateSecret: (id: number) => call<SsoClientCreated>('POST', `/admin/sso/clients/${id}/secret`),
  deleteClient: (id: number) => call<void>('DELETE', `/admin/sso/clients/${id}`),
  consents: async (): Promise<SsoConsent[]> =>
    (await call<SsoConsentsResponse>('GET', '/me/sso/consents')).consents,
  revokeConsent: (clientId: number) => call<void>('DELETE', `/me/sso/consents/${clientId}`),
  /** Applications de ses groupes, pour la fenêtre de bienvenue. */
  launcher: async () => (await call<SsoLauncherResponse>('GET', '/me/sso/apps')).apps,
};

/** Retour vers la connexion unique après l'écran de connexion (chemin local seulement). */
export function ssoContinue(search = window.location.search): string | null {
  const value = new URLSearchParams(search).get('continue');
  if (!value) return null;
  return /^\/(oidc\/authorize|cas\/login)\?[^\\]*$/.test(value) && !value.startsWith('//')
    ? value
    : null;
}

/** Lien public (page /s/<jeton>), sans compte. */
export function publicApi(token: string) {
  const base = `/public/shares/${encodeURIComponent(token)}`;
  return {
    info: () => call<PublicShareInfo>('GET', base),
    unlock: (password: string) => call<void>('POST', `${base}/auth`, { password }),
    list: (path: string) =>
      call<FileListResponse>('GET', `${base}/list?path=${encodeURIComponent(path)}`),
    contentUrl: (path: string, download = false) =>
      `${API_PREFIX}${base}/content?path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`,
    startUpload: (input: UploadStartRequest) =>
      call<UploadStatus>('POST', `${base}/uploads`, input),
    uploadStatus: (id: string) => call<UploadStatus>('GET', `${base}/uploads/${id}`),
    completeUpload: (id: string) => call<FileEntry>('POST', `${base}/uploads/${id}/complete`),
    abortUpload: (id: string) => call<void>('DELETE', `${base}/uploads/${id}`),
    chunkUrl: (id: string) => `${API_PREFIX}${base}/uploads/${id}`,
  };
}
/**
 * Envoie un morceau (XMLHttpRequest pour suivre la progression octet par octet).
 * Rejette avec une ApiError comme `call`.
 */
export function putChunk(
  id: string,
  offset: number,
  data: Blob,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
  url = `${API_PREFIX}/files/uploads/${id}`,
): Promise<UploadStatus> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader(CSRF_HEADER, '1');
    xhr.setRequestHeader('Upload-Offset', String(offset));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    const abort = () => xhr.abort();
    signal.addEventListener('abort', abort, { once: true });
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Serveur injoignable.'));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Envoi annulé.'));
    xhr.onload = () => {
      signal.removeEventListener('abort', abort);
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as UploadStatus);
        return;
      }
      const err = (body as ApiErrorBody | null)?.error;
      reject(
        new ApiError(
          xhr.status,
          err?.code ?? 'http_error',
          err?.message ?? `Erreur ${xhr.status}.`,
          err?.details,
        ),
      );
    };
    xhr.send(data);
  });
}

/** Kumolys Code : projets (dossiers), liste des fichiers, recherche dans le contenu. */
export const codeApi = {
  open: (space: string, path: string) =>
    call<CodeOpenResponse>('POST', '/code/open', { space, path }),
  files: (space: string, path: string, exclude?: string[]) =>
    call<CodeFilesResponse>(
      'GET',
      `/code/files?${q(space, path)}${exclude ? `&exclude=${encodeURIComponent(exclude.join(','))}` : ''}`,
    ),
  search: (
    space: string,
    path: string,
    text: string,
    options: { regex: boolean; caseSensitive: boolean; wholeWord: boolean; exclude?: string[] },
  ) =>
    call<CodeSearchResponse>(
      'GET',
      `/code/search?${q(space, path)}&q=${encodeURIComponent(text)}&regex=${options.regex ? 1 : 0}&case=${options.caseSensitive ? 1 : 0}&word=${options.wholeWord ? 1 : 0}${options.exclude ? `&exclude=${encodeURIComponent(options.exclude.join(','))}` : ''}`,
    ),
  status: () => call<CodeStatusResponse>('GET', '/code/status'),
  preview: (space: string, path: string) =>
    call<CodePreviewResponse>('POST', '/code/preview', { space, path }),
  admin: () => call<CodeAdminResponse>('GET', '/admin/code'),
  saveAdmin: (settings: CodeAdminSettings) =>
    call<CodeAdminResponse>('PUT', '/admin/code', settings),
};

/** Git de Kumolys Code (le projet doit être à la racine du dépôt). */
export const gitApi = {
  status: (space: string, path: string) =>
    call<CodeGitStatus>('GET', `/code/git/status?${q(space, path)}`),
  head: (space: string, path: string, file: string) =>
    call<{ content: string | null }>(
      'GET',
      `/code/git/head?${q(space, path)}&file=${encodeURIComponent(file)}`,
    ),
  log: (space: string, path: string) =>
    call<{ commits: CodeGitCommit[] }>('GET', `/code/git/log?${q(space, path)}`),
  branches: (space: string, path: string) =>
    call<{ branches: CodeGitBranch[] }>('GET', `/code/git/branches?${q(space, path)}`),
  init: (space: string, path: string) => call<void>('POST', '/code/git/init', { space, path }),
  commit: (space: string, path: string, message: string, files: string[], amend: boolean) =>
    call<{ hash: string }>('POST', '/code/git/commit', { space, path, message, files, amend }),
  checkout: (space: string, path: string, branch: string, create: boolean) =>
    call<void>('POST', '/code/git/checkout', { space, path, branch, create }),
  discard: (space: string, path: string, file: string) =>
    call<void>('POST', '/code/git/discard', { space, path, file }),
};

/** Opération de modification d'une archive (Kumolys Octozip). */
export type OctozipModify =
  | { kind: 'delete'; entries: string[] }
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'mkdir'; entry: string }
  | {
      kind: 'add';
      into: string;
      staged?: { id: string; path: string }[];
      sources?: { space: string; paths: string[] };
    };

/** Kumolys Octozip : archives lues, extraites, créées et modifiées sur le serveur. */
export const octozipApi = {
  list: (space: string, path: string, password?: string) =>
    call<OctozipListResponse>('POST', '/octozip/list', { space, path, password }),
  test: (space: string, path: string, password?: string) =>
    call<OctozipTestResponse>('POST', '/octozip/test', { space, path, password }),
  extract: (input: OctozipExtractRequest) =>
    call<OctozipExtractResponse>('POST', '/octozip/extract', input),
  create: (input: OctozipCreateRequest) => call<FileEntry>('POST', '/octozip/create', input),
  modify: (space: string, path: string, op: OctozipModify, password?: string) =>
    call<OctozipListResponse>('POST', '/octozip/modify', { space, path, password, ...op }),
  /** Garde un fichier de l'ordinateur sur le serveur, pour l'ajouter à une archive. */
  stage: async (file: Blob): Promise<string> =>
    (await call<{ id: string }>('POST', '/octozip/stage', file)).id,
  /** Un élément de l'archive, en mémoire (pour le télécharger). */
  async entry(space: string, path: string, entry: string, password?: string): Promise<Blob> {
    let res: Response;
    try {
      res = await fetch(`${API_PREFIX}/octozip/entry`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', [CSRF_HEADER]: '1' },
        body: JSON.stringify({ space, path, entry, password }),
      });
    } catch {
      throw new ApiError(0, 'network', 'Serveur injoignable.');
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
      throw new ApiError(
        res.status,
        err?.error?.code ?? 'http_error',
        err?.error?.message ?? `Erreur ${res.status}.`,
      );
    }
    return res.blob();
  },
};

/** Réglages de chaque app, par personne (« Réglages de <app> »). */
export const appPrefsApi = {
  get: async (app: string): Promise<AppPrefs> =>
    (await call<AppPrefsResponse>('GET', `/app-prefs/${encodeURIComponent(app)}`)).prefs,
  set: async (app: string, prefs: AppPrefs): Promise<AppPrefs> =>
    (await call<AppPrefsResponse>('PUT', `/app-prefs/${encodeURIComponent(app)}`, prefs)).prefs,
};

/** Préférences du compte Substation (lues par l'app à son ouverture). */
export const substationPrefsApi = {
  get: () => call<AppPrefs>('GET', '/substation/preferences'),
  patch: (prefs: AppPrefs) => call<AppPrefs>('PATCH', '/substation/preferences', prefs),
};

/** Centre de notifications du bureau. */
/** Recherche globale de la barre du haut : fichiers, contacts, événements. */
export const searchApi = {
  all: (text: string) => call<SearchResponse>('GET', `/search?q=${encodeURIComponent(text)}`),
};

export const notificationsApi = {
  list: (options: { before?: number; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (options.before) q.set('before', String(options.before));
    if (options.limit) q.set('limit', String(options.limit));
    const qs = q.toString();
    return call<NotificationsResponse>('GET', `/notifications${qs ? `?${qs}` : ''}`);
  },
  markRead: async (ids?: number[]) =>
    (await call<{ unread: number }>('POST', '/notifications/read', ids ? { ids } : {})).unread,
  markUnread: async (id: number) =>
    (await call<{ unread: number }>('POST', `/notifications/${id}/unread`)).unread,
  remove: async (id: number) =>
    (await call<{ unread: number }>('DELETE', `/notifications/${id}`)).unread,
  clear: async () => (await call<{ unread: number }>('POST', '/notifications/clear', {})).unread,
  prefs: () => call<NotificationPrefs>('GET', '/notifications/prefs'),
  setPrefs: (prefs: NotificationPrefs) =>
    call<NotificationPrefs>('PUT', '/notifications/prefs', prefs),
  test: () => call<void>('POST', '/notifications/test'),
};

/** Annonces : Administration › Annonces, bandeau du bureau, écran de connexion. */
export const announcementsApi = {
  list: () => call<Announcement[]>('GET', '/admin/announcements'),
  create: (input: AnnouncementInput, send: boolean) =>
    call<Announcement>('POST', '/admin/announcements', { ...input, send }),
  update: (id: number, input: AnnouncementInput, send: boolean) =>
    call<Announcement>('PUT', `/admin/announcements/${id}`, { ...input, send }),
  sendNow: (id: number) => call<Announcement>('POST', `/admin/announcements/${id}/send`),
  cancel: (id: number) => call<Announcement>('POST', `/admin/announcements/${id}/cancel`),
  withdraw: (id: number) => call<Announcement>('POST', `/admin/announcements/${id}/withdraw`),
  removeDraft: (id: number) => call<void>('DELETE', `/admin/announcements/${id}`),
  banners: () => call<AnnouncementNotice[]>('GET', '/announcements/banners'),
  closeBanner: (id: number) => call<void>('POST', `/announcements/banners/${id}/close`),
  login: () => call<AnnouncementNotice[]>('GET', '/announcements/login'),
  received: () => call<ReceivedAnnouncementsResponse>('GET', '/announcements/received'),
  setRead: (id: number, read: boolean) => call<void>('POST', `/announcements/${id}/read`, { read }),
};

/** Kumolys Media Player : description des fichiers et flux préparés par FFmpeg. */
export const mediaApi = {
  probe: (space: string, path: string) => call<MediaInfo>('GET', `/media/probe?${q(space, path)}`),
  keyframe: async (space: string, path: string, t: number) =>
    (await call<{ time: number }>('GET', `/media/keyframe?${q(space, path)}&t=${t.toFixed(3)}`))
      .time,
  streamUrl: (
    space: string,
    path: string,
    o: {
      start: number;
      video: MediaVideoMode;
      audio: MediaAudioMode;
      audioIndex: number | null;
      burnIndex: number | null;
      quality: MediaQuality;
    },
  ) =>
    `${API_PREFIX}/media/stream?${q(space, path)}&start=${o.start.toFixed(3)}&video=${o.video}&audio=${o.audio}&ai=${o.audioIndex ?? ''}&burn=${o.burnIndex ?? ''}&quality=${o.quality}`,
  /** Sous-titre intégré : texte et format (« ass » ou « srt »). */
  async subtitle(space: string, path: string, index: number) {
    const res = await fetch(`${API_PREFIX}/media/subtitle?${q(space, path)}&index=${index}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
      throw new ApiError(
        res.status,
        err?.error?.code ?? 'http_error',
        err?.error?.message ?? `Erreur ${res.status}.`,
      );
    }
    return {
      text: await res.text(),
      format: res.headers.get('X-Subtitle-Format') === 'ass' ? 'ass' : 'srt',
    } as const;
  },
  fontUrl: (space: string, path: string, index: number) =>
    `${API_PREFIX}/media/font?${q(space, path)}&index=${index}`,
  coverUrl: (space: string, path: string) => `${API_PREFIX}/media/cover?${q(space, path)}`,
};

/** Kumolys Torrent : téléchargements, flux RSS, recherche, réglages, médiathèque. */
export interface TorrentAdminInfo {
  settings: TorrentAdminSettings;
  serverFolders: { id: number; name: string }[];
  engine: { running: boolean; port: number; error: string | null };
}

export interface TorrentLogEntry {
  at: string;
  action: string;
  name: string;
  infoHash: string;
  user: string;
}

export type TorrentRuleInput = Omit<TorrentRule, 'id' | 'followKey' | 'lastMatch'>;

export const torrentApi = {
  boot: () => call<TorrentBootResponse>('GET', '/torrent/boot'),
  acceptNotice: () => call<void>('POST', '/torrent/notice'),
  list: () => call<TorrentListResponse>('GET', '/torrent/list'),
  detail: (id: number) => call<TorrentDetail>('GET', `/torrent/item/${id}`),
  inspect: (input: { magnet?: string; url?: string; file?: { space: string; path: string } }) =>
    call<TorrentInspectResponse>('POST', '/torrent/inspect', input),
  inspectFile: (file: Blob) => call<TorrentInspectResponse>('POST', '/torrent/inspect-file', file),
  add: (input: TorrentAddRequest) => call<TorrentSummary>('POST', '/torrent/add', input),
  action: (id: number, action: 'pause' | 'resume' | 'organize' | 'retry') =>
    call<void>('POST', `/torrent/item/${id}/action`, { action }),
  setFiles: (id: number, skip: number[], priorities: Record<string, TorrentPriority>) =>
    call<void>('PUT', `/torrent/item/${id}/files`, { skip, priorities }),
  remove: (id: number) => call<void>('DELETE', `/torrent/item/${id}`),
  settings: () => call<TorrentAdminInfo>('GET', '/torrent/settings'),
  saveSettings: (s: TorrentAdminSettings) =>
    call<{ settings: TorrentAdminSettings }>('PUT', '/torrent/settings', s),
  log: async () => (await call<{ entries: TorrentLogEntry[] }>('GET', '/torrent/log')).entries,
  rss: () => call<TorrentRssResponse>('GET', '/torrent/rss'),
  addFeed: (url: string) => call<TorrentFeed>('POST', '/torrent/rss/feeds', { url }),
  removeFeed: (id: number) => call<void>('DELETE', `/torrent/rss/feeds/${id}`),
  refreshFeeds: (feedId?: number) => call<void>('POST', '/torrent/rss/refresh', { feedId }),
  addFeedItem: (id: number, space: string) =>
    call<void>('POST', `/torrent/rss/items/${id}/add`, { space }),
  createRule: (rule: TorrentRuleInput) => call<TorrentRule>('POST', '/torrent/rss/rules', rule),
  updateRule: (id: number, rule: TorrentRuleInput) =>
    call<TorrentRule>('PUT', `/torrent/rss/rules/${id}`, rule),
  deleteRule: (id: number) => call<void>('DELETE', `/torrent/rss/rules/${id}`),
  search: (query: string, engines: string[] = []) =>
    call<TorrentSearchResponse>('POST', '/torrent/search', { query, engines }),
  inspectLink: (link: string) =>
    call<TorrentInspectResponse>('POST', '/torrent/search/add', { link }),
};

export const libraryApi = {
  home: () => call<LibraryHomeResponse>('GET', '/library/home'),
  list: (kind: LibraryKind, opts: { unwatched?: boolean; source?: string } = {}) => {
    const p = new URLSearchParams();
    if (opts.unwatched) p.set('unwatched', '1');
    if (opts.source) p.set('source', opts.source);
    const qs = p.toString();
    return call<LibraryListResponse>('GET', `/library/list/${kind}${qs ? `?${qs}` : ''}`);
  },
  show: (key: string) =>
    call<LibraryShowDetail>('GET', `/library/show?key=${encodeURIComponent(key)}`),
  movie: (key: string) =>
    call<LibraryMovieDetail>('GET', `/library/movie?key=${encodeURIComponent(key)}`),
  album: (key: string) =>
    call<LibraryAlbumDetail>('GET', `/library/album?key=${encodeURIComponent(key)}`),
  pending: () => call<LibraryPendingResponse>('GET', '/library/pending'),
  accept: (fileId: number, recognition?: Recognition) =>
    call<void>('POST', `/library/pending/${fileId}/accept`, { recognition }),
  ignore: (fileId: number) => call<void>('POST', `/library/pending/${fileId}/ignore`),
  progress: (fileId: number, position: number, duration: number) =>
    call<{ watched: boolean }>('POST', '/library/progress', { fileId, position, duration }),
  watched: (fileIds: number[], watched: boolean) =>
    call<void>('POST', '/library/watched', { fileIds, watched }),
  sources: async () =>
    (await call<{ sources: LibrarySource[] }>('GET', '/library/sources')).sources,
  addSource: (space: string, path: string) =>
    call<void>('POST', '/library/sources', { space, path }),
  removeSource: (id: number) => call<void>('DELETE', `/library/sources/${id}`),
  rescan: () => call<{ indexed: number }>('POST', '/library/rescan'),
  follow: (key: string, follow: boolean, space = 'home') =>
    call<void>('POST', '/library/follow', { key, follow, space }),
};
