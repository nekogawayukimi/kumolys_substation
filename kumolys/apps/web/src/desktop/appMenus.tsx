import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  findAction,
  fromWire,
  menusSignature,
  parseWireMenus,
  toWire,
  type AppMenu,
  type WireMenu,
} from './menus';

/**
 * Pont entre une fenêtre et la barre de menus du bureau.
 *
 * `global` est vrai quand le bureau affiche les menus de l'app dans sa barre du haut (bureau à la
 * souris) : l'app peut alors cacher sa propre barre de menus. En interface tactile, il est faux et
 * l'app garde ses menus dans sa fenêtre.
 */
export interface WindowMenus {
  global: boolean;
  /** Menus de la fenêtre (`null` : aucun). */
  publish: (menus: AppMenu[] | null) => void;
}

const WindowMenusContext = createContext<WindowMenus | null>(null);

/** Donne à une fenêtre son pont vers la barre du haut (stable tant que `global` ne change pas). */
export function WindowMenusScope({
  id,
  global,
  onPublish,
  children,
}: {
  id: number;
  global: boolean;
  onPublish: (id: number, menus: AppMenu[] | null) => void;
  children: ReactNode;
}) {
  const api = useMemo(
    () => ({ global, publish: (menus: AppMenu[] | null) => onPublish(id, menus) }),
    [id, global, onPublish],
  );
  return <WindowMenusContext.Provider value={api}>{children}</WindowMenusContext.Provider>;
}

/** Le pont de la fenêtre, pour une app qui gère elle-même ses messages (apps ArtCraft). */
export function useWindowMenus(): WindowMenus | null {
  return useContext(WindowMenusContext);
}

/**
 * Publie les menus d'une app du bureau. Les actions peuvent changer à chaque rendu : seules les
 * entrées affichées (libellés, coches, états) déclenchent une mise à jour de la barre, et un choix
 * appelle toujours l'action la plus récente. Rend `global`.
 */
export function useAppMenus(menus: AppMenu[] | null): boolean {
  const api = useContext(WindowMenusContext);
  const latest = useRef(menus);
  useLayoutEffect(() => {
    latest.current = menus;
  });
  const signature = menusSignature(menus);
  useEffect(() => {
    if (!api) return;
    const current = latest.current;
    api.publish(
      current ? fromWire(toWire(current), (id) => findAction(latest.current ?? [], id)?.()) : null,
    );
  }, [api, signature]);
  useEffect(() => () => api?.publish(null), [api]);
  return api?.global ?? false;
}

/** Messages du pont avec une app dans un cadre de même origine (Substation). */
export const FRAME_MENUS = {
  /** Cadre → bureau : « je sais publier mes menus ». */
  hello: 'kumolys-menus:hello',
  /** Bureau → cadre : `{ global }`, la barre du haut affiche-t-elle les menus ? */
  host: 'kumolys-menus:host',
  /** Cadre → bureau : `{ menus: WireMenu[] }`. */
  set: 'kumolys-menus:set',
  /** Bureau → cadre : `{ id }`, entrée choisie. */
  select: 'kumolys-menus:select',
} as const;

type FrameMessage = { type?: unknown; global?: unknown; menus?: unknown; id?: unknown };

/** Côté bureau : relaie les menus de l'app du cadre `frame` vers la barre du haut. */
export function useFrameMenus(frame: RefObject<HTMLIFrameElement | null>): boolean {
  const api = useContext(WindowMenusContext);
  const global = api?.global ?? false;
  useEffect(() => {
    if (!api) return;
    const send = (msg: object) =>
      frame.current?.contentWindow?.postMessage(msg, window.location.origin);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== window.location.origin) return;
      const data = e.data as FrameMessage | null;
      if (data?.type === FRAME_MENUS.hello) send({ type: FRAME_MENUS.host, global });
      else if (data?.type === FRAME_MENUS.set)
        api.publish(
          global
            ? fromWire(parseWireMenus(data.menus), (id) => send({ type: FRAME_MENUS.select, id }))
            : null,
        );
    };
    window.addEventListener('message', onMessage);
    // Cadre déjà chargé (le mode a changé) : il republie ses menus.
    send({ type: FRAME_MENUS.host, global });
    return () => {
      window.removeEventListener('message', onMessage);
      api.publish(null);
    };
  }, [api, global, frame]);
  return global;
}

/**
 * Côté cadre (page de l'app) : envoie ses menus au bureau qui l'héberge et exécute les entrées
 * choisies dans la barre du haut. Rend vrai quand le bureau les affiche : l'app cache alors sa
 * propre barre de menus. Hors bureau (page ouverte seule), rend toujours faux.
 */
/**
 * Barre de menus native d'une app hôte (Kumolys Substation pour ordinateur) : les menus de
 * l'éditeur rejoignent ceux du système, et l'éditeur n'affiche plus sa propre barre.
 */
export interface NativeMenuHost {
  publish: (menus: WireMenu[] | null) => void;
  /** Entrée choisie dans un menu du système ; rend la fonction de désabonnement. */
  onSelect: (listener: (id: string) => void) => () => void;
}

let nativeHost: NativeMenuHost | null = null;

/** À appeler avant le premier rendu de l'éditeur. */
export function setNativeMenuHost(host: NativeMenuHost | null): void {
  nativeHost = host;
}

export function useHostMenuBar(menus: AppMenu[]): boolean {
  const native = nativeHost;
  const [global, setGlobal] = useState(native !== null);
  const latest = useRef(menus);
  useLayoutEffect(() => {
    latest.current = menus;
  });
  const hosted = !native && typeof window !== 'undefined' && window.parent !== window;
  const signature = menusSignature(menus);

  useEffect(() => {
    if (!native) return;
    const off = native.onSelect((id) => findAction(latest.current, id)?.());
    return () => {
      off();
      native.publish(null);
    };
  }, [native]);
  useEffect(() => {
    native?.publish(toWire(latest.current));
  }, [native, signature]);

  useEffect(() => {
    if (!hosted) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.origin !== window.location.origin) return;
      const data = e.data as FrameMessage | null;
      if (data?.type === FRAME_MENUS.host) setGlobal(data.global === true);
      else if (data?.type === FRAME_MENUS.select && typeof data.id === 'string')
        findAction(latest.current, data.id)?.();
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: FRAME_MENUS.hello }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [hosted]);

  useEffect(() => {
    if (!hosted || !global) return;
    window.parent.postMessage(
      { type: FRAME_MENUS.set, menus: toWire(latest.current) },
      window.location.origin,
    );
  }, [hosted, global, signature]);

  return global;
}
