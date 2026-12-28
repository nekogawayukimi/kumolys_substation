/**
 * Retire du Worker des scripts ce qui parle au réseau, au stockage ou lance d'autres Workers, une
 * fois le moteur et les polices chargés. Deuxième barrière derrière l'isolement de Lua (audit du
 * 28/12/2026) : même un défaut du moteur ne donnerait pas accès à l'instance.
 */
export const REMOVED_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'WebSocketStream',
  'WebTransport',
  'EventSource',
  'importScripts',
  'Worker',
  'SharedWorker',
  'BroadcastChannel',
  'indexedDB',
  'caches',
  'cookieStore',
  'FontFace',
  'Request',
  'navigator',
] as const;

export function lockdown(scope: object): void {
  for (const name of REMOVED_GLOBALS) {
    // La fonction est portée par l'objet global ou par un de ses prototypes.
    for (
      let o: object | null = scope;
      o && o !== Object.prototype;
      o = Object.getPrototypeOf(o) as object | null
    )
      if (Object.prototype.hasOwnProperty.call(o, name)) {
        const d = Object.getOwnPropertyDescriptor(o, name);
        if (d?.configurable)
          Object.defineProperty(o, name, {
            value: undefined,
            writable: false,
            configurable: false,
          });
      }
  }
}
