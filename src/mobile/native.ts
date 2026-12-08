import { registerPlugin, WebPlugin } from '@capacitor/core';

/**
 * Partie native de Kumolys Substation pour Android (android/app/src/main/java/…/KumolysNative
 * Plugin.java) : fichiers choisis par la personne (sélecteur Android), trousseau (Android
 * Keystore), connexion OIDC avec retour sur 127.0.0.1, appels à l'instance sans CORS.
 * Dans un navigateur (essais), une version web limitée prend le relais.
 */
export interface PickedDocument {
  uri: string;
  name: string;
  /** Contenu en base64. */
  data: string;
}

export interface NativeResponse {
  status: number;
  headers: Record<string, string>;
  /** Corps en base64. */
  body: string;
}

export interface KumolysNativePlugin {
  deviceInfo(): Promise<{ name: string; os: string }>;
  pickDocument(): Promise<{ document?: PickedDocument }>;
  readDocument(o: { uri: string }): Promise<PickedDocument>;
  writeDocument(o: { uri: string; data: string }): Promise<void>;
  createDocument(o: { name: string; mime: string; data: string }): Promise<{
    document?: { uri: string; name: string };
  }>;
  /** Chiffre avec une clé de l'Android Keystore (jamais exportée). */
  encrypt(o: { text: string }): Promise<{ data: string }>;
  decrypt(o: { data: string }): Promise<{ text: string }>;
  /** Serveur de retour OIDC sur 127.0.0.1, port libre. */
  startLoopback(o: { html: string }): Promise<{ port: number }>;
  /** Attend l'appel de /callback ; rend sa chaîne de requête. */
  waitLoopback(): Promise<{ query: string }>;
  stopLoopback(): Promise<void>;
  openUrl(o: { url: string }): Promise<void>;
  request(o: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }): Promise<NativeResponse>;
  /** Instance de la page : ses /api et /dav (lecture vidéo comprise) passent avec le jeton. */
  setInstance(o: { origin: string | null; token: string | null }): Promise<void>;
}

const toB64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
export const bytesToB64 = toB64;

/** Version navigateur, pour les essais de l'interface sans Android. */
class KumolysNativeWeb extends WebPlugin implements KumolysNativePlugin {
  private files = new Map<string, { name: string; data: string }>();
  async deviceInfo() {
    return { name: 'Navigateur', os: navigator.platform || 'web' };
  }
  pickDocument() {
    return new Promise<{ document?: PickedDocument }>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return resolve({});
        const data = toB64(new Uint8Array(await f.arrayBuffer()));
        const uri = `web:${crypto.randomUUID()}`;
        this.files.set(uri, { name: f.name, data });
        resolve({ document: { uri, name: f.name, data } });
      };
      input.addEventListener('cancel', () => resolve({}));
      input.click();
    });
  }
  async readDocument({ uri }: { uri: string }) {
    const f = this.files.get(uri);
    if (!f) throw new Error('Fichier introuvable.');
    return { uri, ...f };
  }
  async writeDocument({ uri, data }: { uri: string; data: string }) {
    const f = this.files.get(uri);
    if (f) f.data = data;
  }
  async createDocument({ name, data }: { name: string; mime: string; data: string }) {
    const uri = `web:${crypto.randomUUID()}`;
    this.files.set(uri, { name, data });
    return { document: { uri, name } };
  }
  async encrypt({ text }: { text: string }) {
    return { data: btoa(unescape(encodeURIComponent(text))) };
  }
  async decrypt({ data }: { data: string }) {
    return { text: decodeURIComponent(escape(atob(data))) };
  }
  async startLoopback(): Promise<{ port: number }> {
    throw this.unavailable('Connexion possible seulement dans l’app Android.');
  }
  async waitLoopback(): Promise<{ query: string }> {
    throw this.unavailable('Connexion possible seulement dans l’app Android.');
  }
  async stopLoopback() {}
  async openUrl({ url }: { url: string }) {
    window.open(url, '_blank', 'noopener');
  }
  async request(o: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
  }) {
    const res = await fetch(o.url, {
      method: o.method,
      headers: o.headers,
      body: o.body ? fromB64(o.body) : undefined,
    });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k] = v));
    return { status: res.status, headers, body: toB64(new Uint8Array(await res.arrayBuffer())) };
  }
  async setInstance() {}
}

export const KumolysNative = registerPlugin<KumolysNativePlugin>('KumolysNative', {
  web: () => new KumolysNativeWeb(),
});
