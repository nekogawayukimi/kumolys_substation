import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { TimeUnit } from '@kumolys/subtitle-core';
import type { CustomShortcutProfile } from '../shortcuts/profiles';
import {
  DEFAULT_GRAMMAR_SETTINGS,
  normalizeGrammarSettings,
  type GrammarSettings,
} from '../lib/grammar';

/** Écriture de la section projet d'un .ass à l'enregistrement. */
export type ProjectSaveChoice = 'ask' | 'always' | 'never';

export function isProjectSaveChoice(v: unknown): v is ProjectSaveChoice {
  return v === 'ask' || v === 'always' || v === 'never';
}

export type LineEditorLayout = 'auto' | 'stacked' | 'inline';

/** Disposition enregistrée par la personne (Affichage › Disposition, synchronisée avec le compte). */
export interface SavedLayout {
  name: string;
  layout: unknown;
}

/** Nombre maximal de dispositions personnelles (⌥5 à ⌥9 pour les cinq premières). */
export const SAVED_LAYOUTS_MAX = 12;

/** Outils sur la vidéo (raccourcis d'Aegisub A, S, D, F, G, H, J dans le contexte Vidéo). */
export type AssTool =
  'cross' | 'drag' | 'move' | 'org' | 'rotz' | 'rotxy' | 'scale' | 'clip' | 'vclip' | 'draw';

interface FindReplaceState {
  open: boolean;
  mode: 'find' | 'replace';
}

const UI_ZOOM_MIN = 50;
const UI_ZOOM_MAX = 200;
const UI_ZOOM_STEP = 10;

// Bornes de redimensionnement des panneaux (dupliquées depuis apps/web/src/routes/EditorPage.tsx
// — MEDIA_ROW_MIN/MAX_HEIGHT, MEDIA_COLUMN_MIN/MAX_WIDTH — uniquement pour clamper une valeur
// restaurée depuis le compte/localStorage avant le premier rendu ; le drag lui-même reste
// clampé par EditorPage avec ces mêmes constantes, qui restent la source de vérité "métier").
const MEDIA_ROW_MIN_HEIGHT = 140;
const MEDIA_ROW_MAX_HEIGHT = 640;
const MEDIA_COLUMN_MIN_WIDTH = 240;
const MEDIA_COLUMN_MAX_WIDTH = 1600;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface UiState {
  /** Unité choisie à la main (menu Affichage). Sans choix, l'éditeur travaille en images dès
   *  qu'une vidéo est chargée et en temps sinon (Kumolys 1.1, demande de Yukimi du 07/12/2026) :
   *  voir `effectiveTimeUnit`. */
  timeUnit: TimeUnit;
  /** Vrai une fois que la personne a basculé elle-même : son choix l'emporte alors toujours. */
  timeUnitChosen: boolean;
  setTimeUnit: (unit: TimeUnit) => void;
  /** Une vidéo ou un son est chargé dans l'éditeur ouvert (posé par EditorPage). */
  mediaLoaded: boolean;
  setMediaLoaded: (loaded: boolean) => void;
  /** Disposition de « Ligne en cours » : automatique (empilée si le panneau n'occupe pas toute
   *  la largeur), toujours empilée, ou toujours en ligne. */
  lineEditorLayout: LineEditorLayout;
  setLineEditorLayout: (layout: LineEditorLayout) => void;
  /** Disposition des panneaux (sérialisation dockview), `null` = disposition par défaut. */
  editorLayout: unknown;
  /** Disposition d'origine : préréglage (`classique`, `calage`…) ou `user:<nom>`. */
  editorLayoutSource: string;
  /** Vrai dès que la personne a déplacé ou redimensionné un panneau depuis. */
  editorLayoutModified: boolean;
  setEditorLayout: (layout: unknown, source?: string, modified?: boolean) => void;
  savedLayouts: SavedLayout[];
  setSavedLayouts: (layouts: SavedLayout[]) => void;
  /** Verrouille le déplacement des panneaux (le redimensionnement reste possible). */
  panelsLocked: boolean;
  setPanelsLocked: (locked: boolean) => void;
  /** Profil de raccourcis actif : `substation` (Moetomo + Aegisub), `aegisub`, `moetomo` ou
   *  l'identifiant d'un profil personnel. */
  activeShortcutProfile: string;
  setActiveShortcutProfile: (id: string) => void;
  shortcutProfiles: CustomShortcutProfile[];
  setShortcutProfiles: (profiles: CustomShortcutProfile[]) => void;
  /** Panneau ASS (Kumolys 1.1) : portée des réglages, outil actif sur la vidéo, aides. */
  assScope: 'line' | 'selection' | 'style';
  setAssScope: (scope: 'line' | 'selection' | 'style') => void;
  assTool: AssTool;
  setAssTool: (tool: AssTool) => void;
  assGrid: boolean;
  setAssGrid: (on: boolean) => void;
  assSafeZones: boolean;
  setAssSafeZones: (on: boolean) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  /** Panneaux affichés (posé par EditorLayout, transitoire) : coches du menu Panneaux. */
  visiblePanels: string[];
  setVisiblePanels: (ids: string[]) => void;
  /** Fenêtre « Dispositions » (enregistrer / gérer). */
  layoutsModalOpen: boolean;
  setLayoutsModalOpen: (open: boolean) => void;
  retimeModalOpen: boolean;
  setRetimeModalOpen: (open: boolean) => void;
  findReplace: FindReplaceState;
  openFind: () => void;
  openReplace: () => void;
  closeFindReplace: () => void;
  styleManagerOpen: boolean;
  setStyleManagerOpen: (open: boolean) => void;
  /** Modale « Syntaxe française et corrections CPS » (§5.16). */
  frenchCorrectionsModalOpen: boolean;
  setFrenchCorrectionsModalOpen: (open: boolean) => void;
  /** Modale « Vérifier l'orthographe... » (§5.16). */
  spellcheckModalOpen: boolean;
  setSpellcheckModalOpen: (open: boolean) => void;
  /** Réglages du correcteur (fenêtre ouverte). */
  grammarSettingsOpen: boolean;
  setGrammarSettingsOpen: (open: boolean) => void;
  /** Réglages du correcteur, liés au compte (mon dictionnaire compris). */
  grammarSettings: GrammarSettings;
  setGrammarSettings: (patch: Partial<GrammarSettings>) => void;
  /** Modale « Traduction IA » (§5.16, Ajouté 14/09/2026, sur demande). */
  aiTranslateModalOpen: boolean;
  setAiTranslateModalOpen: (open: boolean) => void;
  /** Zoom de l'interface (%), voir menu Affichage — appliqué via CSS `zoom` sur le conteneur racine (App.tsx). */
  uiZoom: number;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  /** Message du toast éphémère (ex. Ctrl+S, §5.15), affiché ~5s puis effacé automatiquement. */
  toastMessage: string | null;
  showToast: (message: string) => void;
  hideToast: () => void;

  // --- Préférences persistées (§9 "Authentification" — liées au compte quand connecté, voir
  // apps/web/src/lib/preferences.ts et apps/server/src/routes/preferences.ts ; toujours
  // persistées en localStorage sinon, via le middleware `persist` ci-dessous — Ajouté
  // 13/09/2026, sur demande). Volontairement distinct des champs d'état UI purement transitoire
  // ci-dessus (modales ouvertes, toast) : voir `partialize` plus bas, qui exclut ces derniers.

  /** Auto-placement waveform pendant la lecture (§5.5). */
  waveformAutoFollow: boolean;
  setWaveformAutoFollow: (v: boolean) => void;
  /** Pré-roll (ms) avant le début d'une lecture de sélection (§5.4). */
  preRollMs: number;
  setPreRollMs: (ms: number) => void;
  /** Lead-in/lead-out (ms) des touches C/V — avance le début / retarde la fin du brouillon de
   *  calage de la ligne sélectionnée (§5.15, Ajouté 16/09/2026, sur demande, façon Aegisub). */
  leadInMs: number;
  setLeadInMs: (ms: number) => void;
  leadOutMs: number;
  setLeadOutMs: (ms: number) => void;
  /** Recentre automatiquement la lecture/waveform sur la sélection (§5.4). */
  autoSeek: boolean;
  setAutoSeek: (v: boolean) => void;
  /** Liste des lignes : surligne les lignes affichées à l'image en cours (maquettes
   *  captures/maquettes-surlignage-lecture, validées par Yukimi le 28/12/2026). */
  gridHighlightPlaying: boolean;
  setGridHighlightPlaying: (v: boolean) => void;
  /** Liste des lignes : fait défiler la liste pour suivre la lecture (désactivé par défaut). */
  gridFollowPlayback: boolean;
  setGridFollowPlayback: (v: boolean) => void;
  /** Section projet des .ass (vidéo, ligne active, position) : reprise à l'ouverture. */
  projectOpenVideo: boolean;
  projectRestoreLine: boolean;
  projectRestorePosition: boolean;
  /** À l'enregistrement d'un .ass : demander, toujours ou jamais écrire la section projet. */
  projectSaveSection: ProjectSaveChoice;
  setProjectSaveSection: (v: ProjectSaveChoice) => void;
  /** Hauteur (px) de la rangée vidéo + waveform, redimensionnable à la souris (EditorPage). */
  mediaRowHeight: number;
  setMediaRowHeight: (px: number) => void;
  /** Largeur (px) du panneau vidéo (EditorPage). */
  mediaColumnWidth: number;
  setMediaColumnWidth: (px: number) => void;
  /** Zoom horizontal de la waveform (« Audio Display Zoom », §5.5). */
  waveformHorizontalZoom: number;
  setWaveformHorizontalZoom: (z: number) => void;
  /** Zoom vertical de la waveform (§5.5). */
  waveformVerticalZoom: number;
  setWaveformVerticalZoom: (z: number) => void;
  /** Derniers termes utilisés dans Rechercher/Rechercher-remplacer (§5.15), pré-remplis à
   *  chaque réouverture de la modale plutôt que de repartir vide. */
  findLastQuery: string;
  findLastReplacement: string;
  setFindLast: (query: string, replacement: string) => void;

  /** Applique un sous-ensemble de préférences reçues du compte (GET /api/preferences) —
   *  ignore silencieusement les clés absentes ou de type inattendu (JSON arbitraire côté
   *  serveur), sans jamais toucher aux champs d'état transitoire ci-dessus. */
  hydrateFromAccount: (prefs: Record<string, unknown>) => void;
}

const TOAST_DURATION_MS = 5000;
let toastTimeoutId: ReturnType<typeof setTimeout> | null = null;

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      timeUnit: 'time',
      timeUnitChosen: false,
      setTimeUnit: (unit) => set({ timeUnit: unit, timeUnitChosen: true }),
      mediaLoaded: false,
      setMediaLoaded: (loaded) => set({ mediaLoaded: loaded }),
      lineEditorLayout: 'auto',
      setLineEditorLayout: (layout) => set({ lineEditorLayout: layout }),
      editorLayout: null,
      editorLayoutSource: 'classique',
      editorLayoutModified: false,
      setEditorLayout: (layout, source, modified) =>
        set((s) => ({
          editorLayout: layout,
          editorLayoutSource: source ?? s.editorLayoutSource,
          editorLayoutModified: modified ?? s.editorLayoutModified,
        })),
      savedLayouts: [],
      setSavedLayouts: (layouts) => set({ savedLayouts: layouts.slice(0, SAVED_LAYOUTS_MAX) }),
      panelsLocked: false,
      setPanelsLocked: (locked) => set({ panelsLocked: locked }),
      activeShortcutProfile: 'substation',
      setActiveShortcutProfile: (id) => set({ activeShortcutProfile: id }),
      shortcutProfiles: [],
      setShortcutProfiles: (profiles) => set({ shortcutProfiles: profiles.slice(0, 20) }),
      assScope: 'line',
      setAssScope: (scope) => set({ assScope: scope }),
      assTool: 'drag',
      setAssTool: (tool) => set({ assTool: tool }),
      assGrid: false,
      setAssGrid: (on) => set({ assGrid: on }),
      assSafeZones: true,
      setAssSafeZones: (on) => set({ assSafeZones: on }),
      shortcutsModalOpen: false,
      setShortcutsModalOpen: (open) => set({ shortcutsModalOpen: open }),
      visiblePanels: [],
      setVisiblePanels: (ids) => set({ visiblePanels: ids }),
      layoutsModalOpen: false,
      setLayoutsModalOpen: (open) => set({ layoutsModalOpen: open }),
      retimeModalOpen: false,
      setRetimeModalOpen: (open) => set({ retimeModalOpen: open }),
      findReplace: { open: false, mode: 'find' },
      openFind: () => set({ findReplace: { open: true, mode: 'find' } }),
      openReplace: () => set({ findReplace: { open: true, mode: 'replace' } }),
      closeFindReplace: () => set((s) => ({ findReplace: { ...s.findReplace, open: false } })),
      styleManagerOpen: false,
      setStyleManagerOpen: (open) => set({ styleManagerOpen: open }),
      frenchCorrectionsModalOpen: false,
      setFrenchCorrectionsModalOpen: (open) => set({ frenchCorrectionsModalOpen: open }),
      grammarSettingsOpen: false,
      setGrammarSettingsOpen: (open) => set({ grammarSettingsOpen: open }),
      grammarSettings: DEFAULT_GRAMMAR_SETTINGS,
      setGrammarSettings: (patch) =>
        set((s) => ({
          grammarSettings: normalizeGrammarSettings({ ...s.grammarSettings, ...patch }),
        })),
      spellcheckModalOpen: false,
      setSpellcheckModalOpen: (open) => set({ spellcheckModalOpen: open }),
      aiTranslateModalOpen: false,
      setAiTranslateModalOpen: (open) => set({ aiTranslateModalOpen: open }),
      uiZoom: 100,
      zoomIn: () => set((s) => ({ uiZoom: Math.min(UI_ZOOM_MAX, s.uiZoom + UI_ZOOM_STEP) })),
      zoomOut: () => set((s) => ({ uiZoom: Math.max(UI_ZOOM_MIN, s.uiZoom - UI_ZOOM_STEP) })),
      resetZoom: () => set({ uiZoom: 100 }),
      toastMessage: null,
      // Ré-appuyer avant la fin des 5s relance le délai plutôt que d'empiler des minuteries.
      showToast: (message) => {
        if (toastTimeoutId) clearTimeout(toastTimeoutId);
        set({ toastMessage: message });
        toastTimeoutId = setTimeout(() => {
          set({ toastMessage: null });
          toastTimeoutId = null;
        }, TOAST_DURATION_MS);
      },
      hideToast: () => {
        if (toastTimeoutId) {
          clearTimeout(toastTimeoutId);
          toastTimeoutId = null;
        }
        set({ toastMessage: null });
      },

      waveformAutoFollow: true,
      setWaveformAutoFollow: (v) => set({ waveformAutoFollow: v }),
      preRollMs: 0,
      setPreRollMs: (ms) => set({ preRollMs: ms }),
      leadInMs: 200,
      setLeadInMs: (ms) => set({ leadInMs: Math.max(0, ms) }),
      leadOutMs: 200,
      setLeadOutMs: (ms) => set({ leadOutMs: Math.max(0, ms) }),
      autoSeek: true,
      setAutoSeek: (v) => set({ autoSeek: v }),
      gridHighlightPlaying: true,
      setGridHighlightPlaying: (v) => set({ gridHighlightPlaying: v }),
      gridFollowPlayback: false,
      setGridFollowPlayback: (v) => set({ gridFollowPlayback: v }),
      projectOpenVideo: true,
      projectRestoreLine: true,
      projectRestorePosition: true,
      projectSaveSection: 'ask',
      setProjectSaveSection: (v) => set({ projectSaveSection: v }),
      mediaRowHeight: 320,
      setMediaRowHeight: (px) => set({ mediaRowHeight: px }),
      mediaColumnWidth: 620,
      setMediaColumnWidth: (px) => set({ mediaColumnWidth: px }),
      waveformHorizontalZoom: 1,
      setWaveformHorizontalZoom: (z) => set({ waveformHorizontalZoom: z }),
      waveformVerticalZoom: 1,
      setWaveformVerticalZoom: (z) => set({ waveformVerticalZoom: z }),
      findLastQuery: '',
      findLastReplacement: '',
      setFindLast: (query, replacement) =>
        set({ findLastQuery: query, findLastReplacement: replacement }),

      hydrateFromAccount: (prefs) =>
        set((s) => ({
          grammarSettings:
            prefs.grammarSettings && typeof prefs.grammarSettings === 'object'
              ? normalizeGrammarSettings(prefs.grammarSettings)
              : s.grammarSettings,
          timeUnit:
            prefs.timeUnit === 'time' || prefs.timeUnit === 'frame' ? prefs.timeUnit : s.timeUnit,
          timeUnitChosen:
            typeof prefs.timeUnitChosen === 'boolean' ? prefs.timeUnitChosen : s.timeUnitChosen,
          lineEditorLayout:
            prefs.lineEditorLayout === 'auto' ||
            prefs.lineEditorLayout === 'stacked' ||
            prefs.lineEditorLayout === 'inline'
              ? prefs.lineEditorLayout
              : s.lineEditorLayout,
          editorLayout:
            prefs.editorLayout && typeof prefs.editorLayout === 'object'
              ? prefs.editorLayout
              : s.editorLayout,
          editorLayoutSource:
            typeof prefs.editorLayoutSource === 'string'
              ? prefs.editorLayoutSource
              : s.editorLayoutSource,
          editorLayoutModified:
            typeof prefs.editorLayoutModified === 'boolean'
              ? prefs.editorLayoutModified
              : s.editorLayoutModified,
          savedLayouts: Array.isArray(prefs.savedLayouts)
            ? (prefs.savedLayouts as unknown[])
                .filter(
                  (l): l is SavedLayout =>
                    !!l &&
                    typeof l === 'object' &&
                    typeof (l as SavedLayout).name === 'string' &&
                    !!(l as SavedLayout).layout,
                )
                .slice(0, SAVED_LAYOUTS_MAX)
            : s.savedLayouts,
          panelsLocked:
            typeof prefs.panelsLocked === 'boolean' ? prefs.panelsLocked : s.panelsLocked,
          assGrid: typeof prefs.assGrid === 'boolean' ? prefs.assGrid : s.assGrid,
          assSafeZones:
            typeof prefs.assSafeZones === 'boolean' ? prefs.assSafeZones : s.assSafeZones,
          activeShortcutProfile:
            typeof prefs.activeShortcutProfile === 'string'
              ? prefs.activeShortcutProfile
              : s.activeShortcutProfile,
          shortcutProfiles: Array.isArray(prefs.shortcutProfiles)
            ? (prefs.shortcutProfiles as unknown[])
                .filter(
                  (p): p is CustomShortcutProfile =>
                    !!p &&
                    typeof p === 'object' &&
                    typeof (p as CustomShortcutProfile).id === 'string' &&
                    typeof (p as CustomShortcutProfile).name === 'string' &&
                    !!(p as CustomShortcutProfile).bindings &&
                    typeof (p as CustomShortcutProfile).bindings === 'object',
                )
                .slice(0, 20)
            : s.shortcutProfiles,
          uiZoom:
            typeof prefs.uiZoom === 'number'
              ? clamp(prefs.uiZoom, UI_ZOOM_MIN, UI_ZOOM_MAX)
              : s.uiZoom,
          waveformAutoFollow:
            typeof prefs.waveformAutoFollow === 'boolean'
              ? prefs.waveformAutoFollow
              : s.waveformAutoFollow,
          preRollMs: typeof prefs.preRollMs === 'number' ? prefs.preRollMs : s.preRollMs,
          leadInMs: typeof prefs.leadInMs === 'number' ? Math.max(0, prefs.leadInMs) : s.leadInMs,
          leadOutMs:
            typeof prefs.leadOutMs === 'number' ? Math.max(0, prefs.leadOutMs) : s.leadOutMs,
          autoSeek: typeof prefs.autoSeek === 'boolean' ? prefs.autoSeek : s.autoSeek,
          gridHighlightPlaying:
            typeof prefs.gridHighlightPlaying === 'boolean'
              ? prefs.gridHighlightPlaying
              : s.gridHighlightPlaying,
          gridFollowPlayback:
            typeof prefs.gridFollowPlayback === 'boolean'
              ? prefs.gridFollowPlayback
              : s.gridFollowPlayback,
          projectOpenVideo:
            typeof prefs.projectOpenVideo === 'boolean'
              ? prefs.projectOpenVideo
              : s.projectOpenVideo,
          projectRestoreLine:
            typeof prefs.projectRestoreLine === 'boolean'
              ? prefs.projectRestoreLine
              : s.projectRestoreLine,
          projectRestorePosition:
            typeof prefs.projectRestorePosition === 'boolean'
              ? prefs.projectRestorePosition
              : s.projectRestorePosition,
          projectSaveSection: isProjectSaveChoice(prefs.projectSaveSection)
            ? prefs.projectSaveSection
            : s.projectSaveSection,
          mediaRowHeight:
            typeof prefs.mediaRowHeight === 'number'
              ? clamp(prefs.mediaRowHeight, MEDIA_ROW_MIN_HEIGHT, MEDIA_ROW_MAX_HEIGHT)
              : s.mediaRowHeight,
          mediaColumnWidth:
            typeof prefs.mediaColumnWidth === 'number'
              ? clamp(prefs.mediaColumnWidth, MEDIA_COLUMN_MIN_WIDTH, MEDIA_COLUMN_MAX_WIDTH)
              : s.mediaColumnWidth,
          waveformHorizontalZoom:
            typeof prefs.waveformHorizontalZoom === 'number'
              ? prefs.waveformHorizontalZoom
              : s.waveformHorizontalZoom,
          waveformVerticalZoom:
            typeof prefs.waveformVerticalZoom === 'number'
              ? prefs.waveformVerticalZoom
              : s.waveformVerticalZoom,
          findLastQuery:
            typeof prefs.findLastQuery === 'string' ? prefs.findLastQuery : s.findLastQuery,
          findLastReplacement:
            typeof prefs.findLastReplacement === 'string'
              ? prefs.findLastReplacement
              : s.findLastReplacement,
        })),
    }),
    {
      name: 'moetomo-ui-preferences',
      // Seuls les réglages "préférences" ci-dessus survivent à un rechargement — jamais l'état
      // transitoire (modales ouvertes, toast en cours), qui doit toujours repartir à zéro.
      partialize: (s) => ({
        timeUnit: s.timeUnit,
        timeUnitChosen: s.timeUnitChosen,
        lineEditorLayout: s.lineEditorLayout,
        editorLayout: s.editorLayout,
        editorLayoutSource: s.editorLayoutSource,
        editorLayoutModified: s.editorLayoutModified,
        savedLayouts: s.savedLayouts,
        panelsLocked: s.panelsLocked,
        activeShortcutProfile: s.activeShortcutProfile,
        shortcutProfiles: s.shortcutProfiles,
        assGrid: s.assGrid,
        assSafeZones: s.assSafeZones,
        uiZoom: s.uiZoom,
        waveformAutoFollow: s.waveformAutoFollow,
        preRollMs: s.preRollMs,
        leadInMs: s.leadInMs,
        leadOutMs: s.leadOutMs,
        autoSeek: s.autoSeek,
        gridHighlightPlaying: s.gridHighlightPlaying,
        gridFollowPlayback: s.gridFollowPlayback,
        projectOpenVideo: s.projectOpenVideo,
        projectRestoreLine: s.projectRestoreLine,
        projectRestorePosition: s.projectRestorePosition,
        projectSaveSection: s.projectSaveSection,
        mediaRowHeight: s.mediaRowHeight,
        mediaColumnWidth: s.mediaColumnWidth,
        waveformHorizontalZoom: s.waveformHorizontalZoom,
        waveformVerticalZoom: s.waveformVerticalZoom,
        findLastQuery: s.findLastQuery,
        findLastReplacement: s.findLastReplacement,
        grammarSettings: s.grammarSettings,
      }),
    },
  ),
);

/** Unité de temps réellement utilisée : le choix de la personne s'il existe, sinon les images
 *  quand un média est chargé (on cale à l'image près), le temps sinon. */
export function effectiveTimeUnit(
  s: Pick<UiState, 'timeUnit' | 'timeUnitChosen' | 'mediaLoaded'>,
): TimeUnit {
  if (s.timeUnitChosen) return s.timeUnit;
  return s.mediaLoaded ? 'frame' : 'time';
}
