import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  type SerializedDockview,
} from 'dockview-react';
import { clampMenuPosition } from '../lib/menuPosition';
import 'dockview-react/dist/styles/dockview.css';
import { useUiStore } from '../state/uiStore';
import { PANEL_CONTEXT } from '../shortcuts/actions';
import { t, useT } from '../lib/i18n';
import {
  PANEL_IDS,
  applyPreset,
  isPanelId,
  isPresetId,
  reopenPanel,
  type PanelId,
  type PresetId,
} from './presets';

/**
 * Panneaux déplaçables de l'éditeur (Kumolys 1.1, maquettes validées par Yukimi le 07/12/2026) :
 * chaque panneau se glisse par son onglet vers un bord d'un autre panneau, en onglet, ou hors de
 * la fenêtre en panneau flottant. Dispositions prêtes, dispositions personnelles synchronisées
 * avec le compte, réinitialisation et verrouillage depuis Affichage › Disposition.
 *
 * Le contenu des panneaux reste construit par EditorPage (qui détient tout l'état de l'éditeur)
 * et passe par un contexte : dockview rend les panneaux dans des portails React, qui héritent
 * donc de ce contexte.
 */

type PanelContents = Record<PanelId, ReactNode>;

const PanelContentsContext = createContext<PanelContents | null>(null);

function PanelHost({ api }: IDockviewPanelProps) {
  const contents = useContext(PanelContentsContext);
  if (!contents || !isPanelId(api.id)) return null;
  return (
    <div
      className={`ms-dock-panel ms-dock-panel--${api.id}`}
      data-ms-context={PANEL_CONTEXT[api.id]}
      tabIndex={-1}
    >
      {contents[api.id]}
    </div>
  );
}

const components = { panel: PanelHost };

/**
 * Onglet d'un panneau (Substation 1.1.3, Kumolys 1.0.8) : plus de croix de fermeture, on ferme
 * un panneau par un clic droit sur son onglet › Fermer (ou depuis Affichage). Onglets plus hauts.
 */
function PanelTab(props: IDockviewPanelHeaderProps) {
  const t = useT();
  const locked = useUiStore((s) => s.panelsLocked);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    document.addEventListener('keydown', onKey, true);
    const onBlur = () => setMenu(null);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [menu]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const rect = el.getBoundingClientRect();
    const pos = clampMenuPosition(
      { left: menu.x, top: menu.y },
      { width: rect.width, height: rect.height },
    );
    el.style.left = `${pos.left}px`;
    el.style.top = `${pos.top}px`;
  }, [menu]);

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <>
      <DockviewDefaultTab {...props} hideClose onContextMenu={onContextMenu} />
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            className="ms-context-menu ms-tab-menu"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button
              type="button"
              role="menuitem"
              className="ms-menu-dropdown__item"
              disabled={locked}
              onClick={() => {
                setMenu(null);
                props.api.close();
              }}
            >
              {t('common.close')}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

const dockTheme = { ...themeDark, gap: 4 };

function panelTitle(id: PanelId): string {
  return t(`layout.panel.${id}` as Parameters<typeof t>[0]);
}

/** Une disposition sérialisée n'est réutilisée que si elle ne contient que des panneaux connus. */
function isUsableLayout(layout: unknown): layout is SerializedDockview {
  if (!layout || typeof layout !== 'object') return false;
  const panels = (layout as { panels?: unknown }).panels;
  if (!panels || typeof panels !== 'object') return false;
  const ids = Object.keys(panels);
  return ids.length > 0 && ids.every(isPanelId);
}

/** Événements envoyés par le menu Affichage (AppHeader) et la fenêtre Dispositions. */
export function applyLayout(source: string): void {
  document.dispatchEvent(new CustomEvent('ms:layout-apply', { detail: { source } }));
}
export function resetLayout(): void {
  document.dispatchEvent(new CustomEvent('ms:layout-reset'));
}
export function togglePanel(id: PanelId): void {
  document.dispatchEvent(new CustomEvent('ms:panel-toggle', { detail: { id } }));
}
/** Disposition actuelle, telle qu'elle sera enregistrée sous un nom. */
export function currentLayoutSnapshot(): unknown {
  return useUiStore.getState().editorLayout;
}

export function EditorLayout({ panels }: { panels: PanelContents }) {
  const tr = useT();
  const apiRef = useRef<DockviewApi | null>(null);
  // Dernière disposition écrite par ce composant : une valeur différente dans le store vient
  // d'ailleurs (préférences du compte chargées après coup) et doit être appliquée.
  const lastWritten = useRef<unknown>(undefined);
  const applying = useRef(false);
  // Les tailles se stabilisent quelques instants après une disposition appliquée : ces
  // changements-là ne comptent pas comme une modification de la personne.
  const settleUntil = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorLayout = useUiStore((s) => s.editorLayout);
  const panelsLocked = useUiStore((s) => s.panelsLocked);

  const publishVisible = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    useUiStore.getState().setVisiblePanels(api.panels.map((p) => p.id));
  }, []);

  const persist = useCallback(
    (source?: string, modified?: boolean) => {
      const api = apiRef.current;
      if (!api) return;
      const json = api.toJSON();
      lastWritten.current = json;
      useUiStore.getState().setEditorLayout(json, source, modified);
      publishVisible();
    },
    [publishVisible],
  );

  /** Applique un préréglage ou une disposition personnelle (`user:<nom>`). */
  const applySource = useCallback(
    (source: string) => {
      const api = apiRef.current;
      if (!api) return;
      applying.current = true;
      try {
        if (isPresetId(source)) {
          applyPreset(api, source, panelTitle);
        } else if (source.startsWith('user:')) {
          const name = source.slice(5);
          const saved = useUiStore.getState().savedLayouts.find((l) => l.name === name);
          if (!saved || !isUsableLayout(saved.layout)) return;
          api.fromJSON(saved.layout);
        } else {
          return;
        }
      } catch {
        applyPreset(api, 'classique', panelTitle);
        source = 'classique';
      } finally {
        applying.current = false;
        settleUntil.current = Date.now() + 600;
      }
      persist(source, false);
    },
    [persist],
  );

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const api = event.api;
      apiRef.current = api;
      const state = useUiStore.getState();
      applying.current = true;
      let restored = false;
      if (isUsableLayout(state.editorLayout)) {
        try {
          api.fromJSON(state.editorLayout);
          lastWritten.current = state.editorLayout;
          restored = true;
        } catch {
          restored = false;
        }
      }
      if (!restored) {
        const preset: PresetId = isPresetId(state.editorLayoutSource)
          ? state.editorLayoutSource
          : 'classique';
        applyPreset(api, preset, panelTitle);
      }
      applying.current = false;
      settleUntil.current = Date.now() + 600;
      if (restored) publishVisible();
      else persist(undefined, false);

      api.onDidLayoutChange(() => {
        if (applying.current) return;
        const settling = Date.now() < settleUntil.current;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => persist(undefined, settling ? undefined : true), 400);
      });
      api.onDidAddPanel(publishVisible);
      api.onDidRemovePanel(publishVisible);
    },
    [persist, publishVisible],
  );

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // Disposition arrivée du compte après le premier affichage.
  useEffect(() => {
    const api = apiRef.current;
    if (!api || editorLayout === lastWritten.current || !isUsableLayout(editorLayout)) return;
    applying.current = true;
    try {
      api.fromJSON(editorLayout);
      lastWritten.current = editorLayout;
    } catch {
      // Disposition illisible : on garde celle affichée.
    } finally {
      applying.current = false;
    }
    publishVisible();
  }, [editorLayout, publishVisible]);

  // Verrouillage : plus de glisser-déposer des onglets (le redimensionnement reste possible).
  useEffect(() => {
    apiRef.current?.updateOptions({ disableDnd: panelsLocked });
  }, [panelsLocked]);

  // Titres des onglets dans la langue de l'interface.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    for (const panel of api.panels) {
      if (isPanelId(panel.id)) panel.api.setTitle(panelTitle(panel.id));
    }
  }, [tr]);

  // Menu Affichage, fenêtre Dispositions et raccourcis Alt+1 à Alt+9 (déclarés dans shortcuts/actions.ts).
  useEffect(() => {
    const onApply = (e: Event) => {
      const source = (e as CustomEvent<{ source: string }>).detail?.source;
      if (source) applySource(source);
    };
    const onReset = () => applySource(useUiStore.getState().editorLayoutSource);
    const onToggle = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      const api = apiRef.current;
      if (!api || !id || !isPanelId(id)) return;
      const existing = api.getPanel(id);
      if (existing) api.removePanel(existing);
      else reopenPanel(api, id, panelTitle);
    };
    // Alt+5 à Alt+9 (raccourcis personnalisables) : dispositions personnelles par rang.
    const onApplyUser = (e: Event) => {
      const index = (e as CustomEvent<{ index: number }>).detail?.index;
      const saved = typeof index === 'number' ? useUiStore.getState().savedLayouts[index] : null;
      if (saved) applySource(`user:${saved.name}`);
    };
    document.addEventListener('ms:layout-apply', onApply);
    document.addEventListener('ms:layout-reset', onReset);
    document.addEventListener('ms:panel-toggle', onToggle);
    document.addEventListener('ms:layout-apply-user', onApplyUser);
    return () => {
      document.removeEventListener('ms:layout-apply', onApply);
      document.removeEventListener('ms:layout-reset', onReset);
      document.removeEventListener('ms:panel-toggle', onToggle);
      document.removeEventListener('ms:layout-apply-user', onApplyUser);
    };
  }, [applySource]);

  useEffect(() => () => useUiStore.getState().setVisiblePanels([]), []);

  const contents = useMemo(() => panels, [panels]);

  return (
    <PanelContentsContext.Provider value={contents}>
      <div className={`ms-dock-root${panelsLocked ? ' ms-dock-root--locked' : ''}`}>
        <DockviewReact
          components={components}
          defaultTabComponent={PanelTab}
          onReady={onReady}
          theme={dockTheme}
          defaultRenderer="always"
          disableDnd={panelsLocked}
          floatingGroupBounds="boundedWithinViewport"
        />
      </div>
    </PanelContentsContext.Provider>
  );
}

export { PANEL_IDS };
