import { useUiStore } from '../state/uiStore';
import { getLanguagePreference, setLanguage } from './language';

/**
 * Pont entre les préférences liées au compte (§9, Ajouté 13/09/2026, sur demande) et les deux
 * modules qui les détiennent réellement côté client : `uiStore` (persisté en localStorage via
 * `persist`, voir state/uiStore.ts) pour la plupart des réglages, et `lib/language.ts` (son
 * propre localStorage + CustomEvent, déjà utilisé par AppHeader/SpellcheckModal) pour la
 * langue — non fusionnée dans uiStore pour ne pas devoir retoucher ces deux consommateurs.
 * Utilisé uniquement par `state/authStore.ts` (chargement après connexion, sauvegarde
 * différée à chaque changement) : aucun composant ne doit appeler ceci directement.
 *
 * Langue : on propage la préférence BRUTE (`getLanguagePreference()`, potentiellement
 * `SYSTEM_LANGUAGE_CODE`), pas la langue déjà résolue (`getLanguage()`) — Modifié 14/09/2026,
 * sur demande (détection automatique de la langue système). Sinon, un utilisateur resté en mode
 * détection automatique verrait sa préférence figée sur la langue résolue de SON appareil actuel
 * dès qu'elle est synchronisée vers un autre appareil (via `applyPreferences` ci-dessous), ce qui
 * casserait justement la détection automatique sur cet autre appareil.
 */

export function snapshotPreferences(): Record<string, unknown> {
  const s = useUiStore.getState();
  return {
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
    language: getLanguagePreference(),
  };
}

export function applyPreferences(prefs: Record<string, unknown>): void {
  useUiStore.getState().hydrateFromAccount(prefs);
  if (typeof prefs.language === 'string') setLanguage(prefs.language);
}
