import type {
  DesktopBridge,
  InstanceFile,
  InstanceSummary,
  LicenceInfo,
  OpenedFile,
  ProbeResult,
  WindowContext,
} from '../shared/ipc';
import { decodeSubtitle, encodeSubtitle, MobileRecents, subtitleMime } from './files';
import { bytesToB64, fromB64, KumolysNative } from './native';
import { CLIENT_ID, normalizeInstance, pkcePair, randomToken, versionAtLeast } from './rules';
import { MobileInstances, nativeFetch } from './store';
import { androidFonts, androidGrammar, androidTools, androidUpdates } from './unavailable';
import { androidScripts } from './scripts';

/**
 * `window.kumolysDesktop` pour Android : la même liste de fonctions que sur ordinateur, pour
 * reprendre l'accueil, la connexion et l'éditeur sans les réécrire. Une seule fenêtre : ouvrir
 * une instance charge sa page (instance.html), revenir à l'accueil recharge index.html.
 */
export const instances = new MobileInstances();
export const recents = new MobileRecents();

/** Fichiers ouverts : jeton → adresse du document Android et encodage d'origine. */
const opened = new Map<string, { uri: string; encoding: OpenedFile['encoding'] }>();

function remember(uri: string, name: string, data: string): OpenedFile {
  const { text, encoding } = decodeSubtitle(fromB64(data));
  const token = randomToken(16);
  opened.set(token, { uri, encoding });
  recents.add({ kind: 'local', uri }, name, 'Sur cet appareil');
  return { token, name, text, encoding };
}

const LOGIN_PAGE = (title: string, body: string, back: string) => `<!DOCTYPE html>
<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kumolys Substation</title>
<body style="font:17px system-ui;text-align:center;padding:48px 24px;background:#1c1c1e;color:#eee">
<h1 style="font-size:22px">${title}</h1><p>${body}</p>
<p><a href="kumolys-substation://login" style="display:inline-block;margin-top:16px;padding:14px 22px;border-radius:12px;background:#f0a030;color:#1b1b1b;font-weight:600;text-decoration:none">${back}</a></p>
</body></html>`;

let loginAbort: (() => void) | null = null;
const BACKUP_KEY = 'kumolys-substation.backup';
const licenceListeners = new Set<(l: LicenceInfo) => void>();
const instanceListeners = new Set<(l: InstanceSummary[]) => void>();
instances.subscribe(() => {
  const l = instances.licence();
  for (const fn of licenceListeners) fn(l);
  const list = instances.list();
  for (const fn of instanceListeners) fn(list);
});

function context(): WindowContext {
  const q = new URLSearchParams(location.search);
  const origin = q.get('origin') ?? undefined;
  if (!origin) return { kind: 'home' };
  const space = q.get('space');
  const path = q.get('path');
  return {
    kind: 'instance',
    origin,
    file: space && path ? { space, path, name: q.get('name') ?? '' } : undefined,
    userName: instances.userName(origin),
  };
}

export function instanceUrl(origin: string, file?: InstanceFile): string {
  const q = new URLSearchParams({ origin });
  if (file) {
    q.set('space', file.space);
    q.set('path', file.path);
    q.set('name', file.name);
  }
  return `/instance.html?${q.toString()}`;
}

/** `tr` : traduction dans la langue de l'appareil (page affichée par le navigateur). */
export function createMobileBridge(tr: (text: string) => string): DesktopBridge {
  return {
    ...androidTools,
    ...androidFonts,
    ...androidUpdates,
    ...androidGrammar,
    ...androidScripts,
    noPreferencesWindow: true,
    // Pas d'accès aux fichiers voisins d'un document choisi sur Android : la section projet
    // d'un .ass y garde sa vidéo telle quelle (seule la ligne active est reprise).
    projectOpenBeside: (_token, relative) =>
      Promise.resolve({
        id: null,
        name: relative.split(/[\\/]/).pop() ?? relative,
        lastModified: 0,
        searchedIn: null,
      }),
    projectRelativePath: () => Promise.resolve(null),
    async info() {
      const d = await KumolysNative.deviceInfo();
      return { version: __KUMOLYS_VERSION__, platform: 'android', arch: d.os };
    },
    async openFile() {
      const { document: doc } = await KumolysNative.pickDocument();
      return doc ? remember(doc.uri, doc.name, doc.data) : null;
    },
    /** Copie de secours laissée par un lancement interrompu (app fermée par Android…). */
    async takePendingFile() {
      const raw = localStorage.getItem(BACKUP_KEY);
      if (!raw) return null;
      localStorage.removeItem(BACKUP_KEY);
      try {
        const b = JSON.parse(raw) as { name: string; text: string };
        return { token: '', name: b.name, text: b.text, encoding: 'utf-8', recovered: true };
      } catch {
        return null;
      }
    },
    newWindow() {
      // Une seule fenêtre sur Android : l'accueil crée le fichier lui-même.
    },
    openDocument() {
      // Pas de pistes de vidéos sur Android (ni FFmpeg ni fenêtres multiples).
    },
    backup(name, text) {
      if (text === null) localStorage.removeItem(BACKUP_KEY);
      else localStorage.setItem(BACKUP_KEY, JSON.stringify({ name, text, at: Date.now() }));
    },
    async saveFile(token, text) {
      const f = opened.get(token);
      if (!f) throw new Error('Fichier introuvable : utilisez « Enregistrer sous ».');
      await KumolysNative.writeDocument({
        uri: f.uri,
        data: bytesToB64(encodeSubtitle(text, f.encoding)),
      });
    },
    async saveFileAs(name, text) {
      const { document: doc } = await KumolysNative.createDocument({
        name,
        mime: subtitleMime(name),
        data: bytesToB64(encodeSubtitle(text, 'utf-8')),
      });
      if (!doc) return null;
      const token = randomToken(16);
      opened.set(token, { uri: doc.uri, encoding: 'utf-8' });
      recents.add({ kind: 'local', uri: doc.uri }, doc.name, 'Sur cet appareil');
      return { token, name: doc.name };
    },
    setDocumentState(title) {
      document.title = title;
    },
    onMenu() {
      return () => undefined;
    },
    onOpenFile() {
      return () => undefined;
    },
    async windowContext() {
      return context();
    },
    async licence() {
      return instances.licence();
    },
    onLicenceChange(fn) {
      licenceListeners.add(fn);
      return () => licenceListeners.delete(fn);
    },
    async instances() {
      return instances.list();
    },
    onInstancesChange(fn) {
      instanceListeners.add(fn);
      return () => instanceListeners.delete(fn);
    },
    async probeInstance(address): Promise<ProbeResult> {
      const origin = normalizeInstance(address);
      let body: { product?: string; version?: string; substation?: { minVersion?: string } };
      try {
        const res = await nativeFetch(`${origin}/api/v1/version`, {
          headers: { Accept: 'application/json' },
        });
        body = (await res.json()) as typeof body;
      } catch (err) {
        if (/cert|ssl|trust/i.test(String(err)))
          throw new Error(
            'Certificat non reconnu : installez le certificat de l’instance dans Android (Paramètres › Sécurité › Chiffrement et identifiants), puis réessayez.',
          );
        throw new Error('Ce n’est pas une instance Kumolys, ou elle est injoignable.');
      }
      if (body.product !== 'kumolys' || typeof body.version !== 'string')
        throw new Error('Ce n’est pas une instance Kumolys, ou elle est trop ancienne.');
      const min = body.substation?.minVersion ?? '1.1.0';
      if (!versionAtLeast(__KUMOLYS_VERSION__, min))
        throw new Error(
          `Cette instance demande Kumolys Substation ${min} ou plus : mettez l’app à jour.`,
        );
      return { kind: 'ok', origin, version: body.version };
    },
    async trustCertificate() {
      throw new Error('Non disponible sur Android.');
    },
    async login(address) {
      const origin = normalizeInstance(address);
      const probe = await this.probeInstance(origin);
      loginAbort?.();
      const { verifier, challenge } = await pkcePair();
      const state = randomToken(24);
      const nonce = randomToken(24);
      const device = await KumolysNative.deviceInfo();
      const { port } = await KumolysNative.startLoopback({
        html: LOGIN_PAGE(
          tr('Connexion réussie'),
          tr('Vous pouvez revenir dans Kumolys Substation.'),
          tr('Revenir dans Kumolys Substation'),
        ),
      });
      let cancelled = false;
      loginAbort = () => {
        cancelled = true;
        void KumolysNative.stopLoopback();
      };
      try {
        const redirect = `http://127.0.0.1:${port}/callback`;
        const auth = new URL('/oidc/authorize', origin);
        auth.search = new URLSearchParams({
          response_type: 'code',
          client_id: CLIENT_ID,
          redirect_uri: redirect,
          scope: 'openid profile',
          state,
          nonce,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        }).toString();
        await KumolysNative.openUrl({ url: auth.toString() });
        let q: URLSearchParams;
        for (;;) {
          const { query } = await KumolysNative.waitLoopback().catch((err: unknown) => {
            throw cancelled ? new Error('Connexion annulée.') : err;
          });
          q = new URLSearchParams(query);
          if (q.get('state') === state) break; // autre onglet : on ignore
        }
        const err = q.get('error');
        if (err)
          throw new Error(
            err === 'access_denied' ? 'Accès refusé.' : `Connexion refusée (${err}).`,
          );
        const res = await nativeFetch(`${origin}/oidc/token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: CLIENT_ID,
            code: q.get('code') ?? '',
            redirect_uri: redirect,
            code_verifier: verifier,
            device_name: device.name,
            device_os: device.os,
            app_version: __KUMOLYS_VERSION__,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          access_token?: string;
          device_id?: number;
          error_description?: string;
        };
        if (!res.ok || !body.access_token?.startsWith('kmd_') || typeof body.device_id !== 'number')
          throw new Error(body.error_description ?? 'L’instance a refusé la connexion.');
        await instances.add(
          origin,
          probe.kind === 'ok' ? probe.version : '',
          body.access_token,
          body.device_id,
        );
        await instances.refresh(origin);
      } finally {
        loginAbort = null;
        void KumolysNative.stopLoopback();
      }
    },
    cancelLogin() {
      loginAbort?.();
    },
    async logout(origin) {
      await instances.remove(origin);
    },
    async openInstance(origin, file) {
      if (!(await instances.token(origin))) throw new Error('Instance non connectée.');
      location.href = instanceUrl(origin, file);
    },
    instanceFileShown(file) {
      const ctx = context();
      if (!file || !ctx.origin) return;
      const host = new URL(ctx.origin).host;
      recents.add({ kind: 'instance', origin: ctx.origin, file }, file.name, host);
    },
    async recents() {
      return recents.list();
    },
    async openRecent(id) {
      const r = recents.get(id);
      if (!r) return null;
      if (r.target.kind === 'instance') {
        await this.openInstance(r.target.origin, r.target.file);
        return null;
      }
      try {
        const doc = await KumolysNative.readDocument({ uri: r.target.uri });
        return remember(doc.uri, doc.name || r.name, doc.data);
      } catch {
        recents.remove(id);
        throw new Error('Ce fichier n’est plus accessible : rouvrez-le avec « Ouvrir… ».');
      }
    },
    showHome() {
      location.href = '/index.html';
    },
    // Android : l'éditeur garde ses menus dans sa fenêtre (pas de barre de menus du système).
    setEditorMenus: () => undefined,
    onEditorMenu: () => () => undefined,
    // Android : la langue se choisit dans le menu de l'éditeur (pas d'Affichage du système).
    saveToInstance: async () => {
      throw new Error('Indisponible sur Android.');
    },
    language: async () => 'system',
    onLanguageChange: () => () => undefined,
  };
}

/** Renouvelle les attestations au démarrage (instance jointe = 6 mois de plus). */
export async function refreshAll(): Promise<void> {
  await Promise.all(
    instances
      .list()
      .filter((i) => i.connected)
      .map((i) => instances.refresh(i.origin).catch(() => undefined)),
  );
}

/**
 * Page d'une instance : ses appels `/api` et `/dav` partent vers l'instance avec le jeton,
 * par la partie native (pas de CORS). Lecture vidéo et images : la partie native relaie aussi
 * les requêtes de la page (setInstance).
 */
export async function installInstanceFetch(origin: string): Promise<string> {
  const token = await instances.token(origin);
  if (!token) throw new Error('Instance non connectée.');
  await KumolysNative.setInstance({ origin, token });
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : undefined;
    const raw = req ? req.url : input instanceof URL ? input.href : (input as string);
    const url = new URL(raw, location.href);
    if (url.origin === location.origin && /^\/(api|dav)(\/|$)/.test(url.pathname)) {
      const headers = new Headers(init?.headers ?? req?.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return nativeFetch(origin + url.pathname + url.search, {
        method: init?.method ?? req?.method ?? 'GET',
        headers,
        body: init?.body ?? (req && req.method !== 'GET' ? req.body : undefined),
      });
    }
    return original(input, init);
  };
  return token;
}
