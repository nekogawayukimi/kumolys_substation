import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSubstationEnv } from '../../SubstationContext';
import { AppHeader } from '../components/AppHeader/AppHeader';
import { VideoPreview } from '../components/VideoPreview/VideoPreview';
import type { VideoPreviewHandle } from '../components/VideoPreview/VideoPreview';
import { WaveformTimeline } from '../components/WaveformTimeline/WaveformTimeline';
import { TransportControls } from '../components/TransportControls/TransportControls';
import { SubtitleGrid } from '../components/SubtitleGrid/SubtitleGrid';
import { playingLinesFromKey, playingLinesKey } from '../lib/playingLines';
import { LineEditor } from '../components/LineEditor/LineEditor';
import { RetimeModal } from '../components/RetimeModal/RetimeModal';
import { FindReplaceModal } from '../components/FindReplaceModal/FindReplaceModal';
import { StyleManagerModal } from '../components/StyleManagerModal/StyleManagerModal';
import { ScriptInfoModal } from '../components/ScriptInfoModal/ScriptInfoModal';
import { CollectFontsDialog } from '../../fonts/CollectFontsDialog';
import { FontPresence } from '../../fonts/FontPresence';
import { ExportOptionsModal } from '../components/ExportOptionsModal/ExportOptionsModal';
import { FrenchCorrectionsModal } from '../components/FrenchCorrectionsModal/FrenchCorrectionsModal';
import { GrammarPanel } from '../components/GrammarPanel/GrammarPanel';
import { GrammarSettingsModal } from '../components/GrammarPanel/GrammarSettingsModal';
import { GrammarActionsContext } from '../components/GrammarPanel/context';
import { useFilteredIssues, useGrammarActive, useGrammarAnalysis } from '../hooks/useGrammar';
import { INFO_WORDS, projectWords, serializeWords } from '../lib/grammar';
import { AiTranslateModal } from '../components/AiTranslateModal/AiTranslateModal';
import { WhisperModal } from '../components/WhisperModal/WhisperModal';
import { OcrModal } from '../components/OcrModal/OcrModal';
import { TracksHost } from '../../tracks/TracksHost';
import { PgsImagePanel } from '../../tracks/PgsImagePanel';
import { Toast } from '../components/Toast/Toast';
import { HistoryPanel } from '../components/HistoryPanel/HistoryPanel';
import { LayoutsModal } from '../components/LayoutsModal/LayoutsModal';
import { ShortcutsModal } from '../components/ShortcutsModal/ShortcutsModal';
import { EditorLayout, togglePanel } from '../layout/EditorLayout';
import { PhoneEditor } from '../phone/PhoneEditor';
import { usePhoneLayout } from '../phone/usePhoneLayout';
import { AssPanel } from '../components/AssPanel/AssPanel';
import { AssVideoOverlay } from '../components/AssVideoOverlay/AssVideoOverlay';
import { useAssEditor } from '../ass/useAssEditor';
import { useRealtimeProject } from '../hooks/useRealtimeProject';
import { useProjectRole } from '../hooks/useProjectRole';
import { useVideoPlayback } from '../hooks/useVideoPlayback';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useLineCommands } from '../hooks/useLineCommands';
import { useScriptRunner } from '../hooks/useScriptRunner';
import { PasteOverModal } from '../components/PasteOverModal/PasteOverModal';
import { ProjectSaveDialog } from '../components/ProjectSection/ProjectSaveDialog';
import { ProjectNoticeToast } from '../components/ProjectSection/ProjectNoticeToast';
import { useProjectRestore } from '../hooks/useProjectRestore';
import { effectiveTimeUnit, useUiStore } from '../state/uiStore';
import { useT } from '../lib/i18n';
import { importSubtitleFile, exportSubtitleFile } from '../lib/importExport';
import { downloadTextFile } from '../lib/download';
import {
  stripAssOverrideTags,
  setLineAlignmentTag,
  italicizeWholeLine,
  uppercaseOutsideTags,
  stripJapaneseHonorifics,
  isLineDurationOutOfBounds,
  renumberLines,
  findOverlappingLineIds,
  enforceMinimumGap,
  MIN_GAP_FRAMES,
  frameToMs,
  createBlankLine,
} from '@kumolys/subtitle-core';
import type {
  SubtitleFormat,
  HistoryEntry,
  SubtitleLine,
  SubtitleStyle,
  ExportLineFilter,
} from '@kumolys/subtitle-core';
import {
  computeBaguettisationText,
  measureAssTextWidthPx,
  ensureTiretsStyle,
  preloadFontsForMeasurement,
  buildFontCacheKey,
} from '../lib/baguettisation';
import type { BaguettisationTextResult } from '../lib/baguettisation';
import { generateId } from '../lib/ids';
import { guessLocalVideoType } from '../lib/localVideo';
import type { LocalVideoMimeType } from '../lib/localVideo';
import { guessLocalAudioType } from '../lib/localAudio';
import type { LocalAudioMimeType } from '../lib/localAudio';
import {
  fetchProjectMemory,
  scheduleSaveLastSelectedLine,
  saveLocalMediaMemory,
} from '../lib/projectMemory';
import type { LocalMediaMemory } from '../lib/projectMemory';
import {
  saveMediaHandle,
  loadMediaHandle,
  clearMediaHandle,
  queryMediaHandlePermission,
  requestMediaHandlePermission,
} from '../lib/localMediaFileHandle';

// Raccourcis de calage vidéo/audio façon Aegisub (§5.15, Ajouté 16/09/2026, sur demande) : durée
// (ms) rejouée par les touches Q/W/E/D (500ms avant/après/en début/en fin de la sélection
// effective, voir onLengthAdjust* et onPlay* plus bas) et écart minimal (ms) préservé entre
// début et fin par Ctrl+3/Ctrl+4/le pavé numérique (évite un créneau nul ou inversé).
const AUDIO_PREVIEW_WINDOW_MS = 500;
const MIN_TIMING_GAP_MS = 10;

export function EditorPage() {
  const t = useT();
  const env = useSubstationEnv();
  const shareToken = String(env.fileId);
  const {
    project,
    selectedLineIds,
    setSelectedLineIds,
    updateStyles,
    clearAllHistory,
    updateLine,
    updateLines,
    undo,
    redo,
    pushUndoSnapshot,
    setVideoUrl,
    importIntoProject,
    updateScriptInfo,
    updateFonts,
    renameProject,
    setEditingLine,
    lockedByOthers,
    editingByOthers,
    collaborators,
    author,
    livePreviewText,
    previewLineText,
    clearLivePreviewText,
    pendingTiming,
    setPendingTiming,
    discardPendingTiming,
    commitPendingTiming,
  } = useRealtimeProject(shareToken);
  // Nouveau fichier (une seule ligne vierge, voir writeProject) : la ligne est sélectionnée à
  // l'ouverture pour pouvoir taper tout de suite, comme dans Aegisub. Une seule fois, et
  // seulement si rien n'est déjà sélectionné.
  const firstLineSelectedRef = useRef(false);
  // Boîte à outils › Transcription (Whisper) : seulement dans l'app pour ordinateur.
  const [whisperOpen, setWhisperOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  useEffect(() => {
    if (firstLineSelectedRef.current || !project || project.lines.length === 0) return;
    firstLineSelectedRef.current = true;
    const [only] = project.lines;
    if (selectedLineIds.length === 0 && project.lines.length === 1 && only && only.text === '')
      setSelectedLineIds([only.id]);
  }, [project, selectedLineIds.length, setSelectedLineIds]);
  // §9 "Gestion des utilisateurs" : "le lien Gérer l'accès et le partage... ne doit pas être
  // visible par ceux qui ne sont pas manager" — voir useProjectRole.ts.
  const projectRole = useProjectRole(shareToken);
  const isManager = projectRole === 'owner' || projectRole === 'manager';
  const {
    playerRef,
    mode: playbackMode,
    currentTimeMs,
    pause,
    playSelection,
    playRange,
    playContinuous,
    seekTo,
    onPlayerAttach,
  } = useVideoPlayback();
  // Permet de forcer un rendu du sous-titrage stylise juste apres un seek programmatique
  // (auto-placement a la selection, voir l'effet plus bas) - voir VideoPreviewHandle.
  const videoPreviewRef = useRef<VideoPreviewHandle>(null);
  // preRollMs/autoSeek/waveformAutoFollow : liés au compte utilisateur (§9, Ajouté
  // 13/09/2026, sur demande) — voir uiStore.ts et lib/preferences.ts, plus bas dans ce fichier
  // (destructurés depuis useUiStore avec timeUnit/retimeModalOpen/etc.).
  // Fichier vidéo local (Ajouté 12/09/2026, choix/retrait déplacés dans le menu Fichier →
  // Import vidéo locale le même jour, voir AppHeader) : centralisé ici (plutôt que dans
  // VideoPreview) car trois modules en ont besoin — le menu Fichier (choisir/retirer), la
  // waveform (générée côté client, un lien blob: n'étant pas accessible au serveur pour ffmpeg,
  // voir WaveformTimeline) et les contrôles de lecture (créneau/continu/pause, actifs même sans
  // média Kumolys partagé sur le projet) — voir §5.3, §5.4, §5.5.
  const [localVideo, setLocalVideo] = useState<{
    file: File;
    url: string;
    type: LocalVideoMimeType;
  } | null>(null);
  // Fichier audio local (Ajouté 15/09/2026, §10, sur demande — « importer uniquement de l'audio
  // pour écouter l'audio, voir la waveform ») : même principe que localVideo ci-dessus, mais
  // mutuellement exclusif avec lui — VideoPreview n'affiche qu'un seul média local à la fois (voir
  // handleLocalVideoFileSelected/handleLocalAudioFileSelected plus bas, qui retirent l'un quand
  // l'autre est choisi). Voir aussi lib/localAudio.ts.
  const [localAudio, setLocalAudio] = useState<{
    file: File;
    url: string;
    type: LocalAudioMimeType;
  } | null>(null);

  // Une vidéo chargée fait travailler en images par défaut (voir effectiveTimeUnit).
  const videoLoaded = Boolean(project?.videoUrl) || Boolean(localVideo);
  // Boîte à outils › Scripts : scripts Lua (format Automation 4), une étape d'annulation.
  const scriptRunner = useScriptRunner({
    project,
    selectedLineIds,
    setSelectedLineIds,
    canWrite: env.canWrite,
    author,
    fileName: env.file.name,
    updateLines,
    updateStyles,
    updateScriptInfo,
    pushUndoSnapshot,
    currentTimeMs,
    videoSize: () => {
      const video = playerRef.current?.el?.querySelector('video');
      return video && video.videoWidth > 0
        ? { width: video.videoWidth, height: video.videoHeight }
        : null;
    },
  });
  const lineCommands = useLineCommands({
    project,
    selectedLineIds,
    setSelectedLineIds,
    updateLines,
    author,
    currentTimeMs,
    videoLoaded,
    showToast: (message) => useUiStore.getState().showToast(message),
  });
  useEffect(() => {
    const { setMediaLoaded } = useUiStore.getState();
    setMediaLoaded(videoLoaded);
    return () => setMediaLoaded(false);
  }, [videoLoaded]);

  // Révoque l'URL blob précédente à chaque remplacement/démontage, pour ne pas fuiter de mémoire
  // (une URL blob non révoquée reste allouée pour la durée de vie de la page).
  useEffect(() => {
    return () => {
      if (localVideo) URL.revokeObjectURL(localVideo.url);
    };
  }, [localVideo]);

  useEffect(() => {
    return () => {
      if (localAudio) URL.revokeObjectURL(localAudio.url);
    };
  }, [localAudio]);

  // Mémorisation propre au compte utilisateur, sur CE projet, du dernier fichier local choisi
  // (Ajouté 21/09/2026, sur demande : « mémoriser l'emplacement local de la vidéo si déjà
  // chargée ultérieurement et la recharger », puis « mémoriser l'emplacement exact de la vidéo
  // [...] et la recharger automatiquement sur le lecteur ») — voir lib/projectMemory.ts (nom +
  // empreinte taille/date, mémorisation par COMPTE, repli universel) et
  // lib/localMediaFileHandle.ts (handle RÉUTILISABLE, Chromium uniquement, mémorisé localement
  // sur CE navigateur) pour le détail complet des deux mécanismes complémentaires.
  // `rememberedLocalMediaHandleRef` : le handle Chromium retrouvé pour ce projet au chargement
  // (s'il y en a un, voir l'effet de restauration plus bas), tant que l'utilisateur n'a pas
  // rechargé/rejeté le bandeau — càd tant que `rememberedLocalMedia` (ci-dessous) reste non nul.
  // Volontairement une ref, et non un state : n'a besoin de déclencher aucun rendu, seulement
  // d'être lu de façon synchrone par `handleReloadLocalMediaClick` (voir plus bas, sans `await`
  // intercalé avant l'appel à `requestMediaHandlePermission`, indispensable pour ne pas perdre le
  // geste utilisateur qui vient de déclencher ce clic).
  const [rememberedLocalMedia, setRememberedLocalMedia] = useState<LocalMediaMemory | null>(null);
  const rememberedLocalMediaHandleRef = useRef<FileSystemFileHandle | null>(null);
  const localMediaReloadInputRef = useRef<HTMLInputElement>(null);

  // Section projet des .ass : vidéo ouverte seule, ligne active, défilement, position ; état
  // courant écrit à l'enregistrement (voir useProjectRestore et projectSection.ts).
  const projectRestore = useProjectRestore({
    env,
    project,
    selectedLineIds,
    setSelectedLineIds,
    mediaLoaded: Boolean(project?.videoUrl) || Boolean(localVideo) || Boolean(localAudio),
    playerReady: useCallback(() => Boolean(playerRef.current), [playerRef]),
    seekTo,
    currentTimeMs,
    localMediaFile: localAudio?.file ?? localVideo?.file ?? null,
    openLocalMedia: (file) => handleLocalVideoFileSelected(file, null, false),
  });

  function handleLocalVideoFileSelected(
    file: File,
    handle?: FileSystemFileHandle | null,
    remember = true,
  ) {
    if (localVideo) URL.revokeObjectURL(localVideo.url);
    // Un seul média local actif à la fois dans VideoPreview (§5.3/§10) : choisir une vidéo
    // locale retire un éventuel fichier audio local déjà chargé.
    if (localAudio) {
      URL.revokeObjectURL(localAudio.url);
      setLocalAudio(null);
    }
    setLocalVideo({ file, url: URL.createObjectURL(file), type: guessLocalVideoType(file) });
    setRememberedLocalMedia(null);
    rememberedLocalMediaHandleRef.current = null;
    // Vidéo ouverte depuis la section projet du fichier : rien à mémoriser en plus.
    if (shareToken && remember) {
      void saveLocalMediaMemory(shareToken, {
        kind: 'video',
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
      });
      // `handle` fourni (sélecteur natif Chromium, ou rechargement automatique/au clic
      // ci-dessous, voir lib/localMediaFileHandle.ts) : mémorisé pour un futur rechargement
      // automatique. Absent (`<input type="file">` classique — Firefox/Safari, ou repli) : on
      // efface plutôt un éventuel handle précédent, devenu obsolète (il pointerait vers l'ancien
      // fichier alors que le nom/l'empreinte mémorisés ci-dessus viennent, eux, d'être mis à jour).
      if (handle) void saveMediaHandle(shareToken, handle);
      else void clearMediaHandle(shareToken);
    }
  }

  function handleClearLocalVideo() {
    if (localVideo) URL.revokeObjectURL(localVideo.url);
    setLocalVideo(null);
  }

  function handleLocalAudioFileSelected(file: File, handle?: FileSystemFileHandle | null) {
    if (localAudio) URL.revokeObjectURL(localAudio.url);
    // Symétrique à handleLocalVideoFileSelected ci-dessus.
    if (localVideo) {
      URL.revokeObjectURL(localVideo.url);
      setLocalVideo(null);
    }
    setLocalAudio({ file, url: URL.createObjectURL(file), type: guessLocalAudioType(file) });
    setRememberedLocalMedia(null);
    rememberedLocalMediaHandleRef.current = null;
    if (shareToken) {
      void saveLocalMediaMemory(shareToken, {
        kind: 'audio',
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
      });
      if (handle) void saveMediaHandle(shareToken, handle);
      else void clearMediaHandle(shareToken);
    }
  }

  function handleClearLocalAudio() {
    if (localAudio) URL.revokeObjectURL(localAudio.url);
    setLocalAudio(null);
  }

  // Clic sur « Recharger » du bandeau (VideoPreview.tsx) — Complété 21/09/2026, sur demande :
  // si un handle Chromium a été retrouvé pour ce projet (`rememberedLocalMediaHandleRef`, posé
  // par l'effet de restauration plus bas), on tente D'ABORD de redemander l'autorisation d'accès
  // dessus (`requestMediaHandlePermission` — PAS `queryMediaHandlePermission`, qui ne fait
  // qu'interroger sans jamais demander : c'est justement ce geste de clic qui permet de
  // redemander) puis de relire directement le fichier, SANS rouvrir aucun sélecteur — c'est ce
  // qui rend ce bouton réellement automatique dans le cas courant (même navigateur, permission
  // déjà accordée récemment). Ce premier appel doit rester le TOUT PREMIER `await` de cette
  // fonction (voir le commentaire sur `rememberedLocalMediaHandleRef` ci-dessus et sur
  // `requestMediaHandlePermission` dans lib/localMediaFileHandle.ts) : le geste de clic qui vient
  // de déclencher ce gestionnaire doit encore être « frais » pour que le navigateur accepte de
  // redemander la permission sans la refuser d'office. En cas d'échec à quelque étape que ce
  // soit (permission refusée, fichier déplacé/supprimé depuis...), ou si aucun handle n'a pu être
  // retrouvé (Firefox/Safari, autre appareil/navigateur, ou jamais mémorisé) : repli sur
  // l'`<input type="file">` classique dédié, comportement inchangé — un geste utilisateur
  // explicite reste alors indispensable pour rouvrir un fichier local (voir lib/projectMemory.ts).
  async function handleReloadLocalMediaClick() {
    const handle = rememberedLocalMediaHandleRef.current;
    if (handle) {
      const permission = await requestMediaHandlePermission(handle);
      if (permission === 'granted') {
        try {
          const file = await handle.getFile();
          if (rememberedLocalMedia?.kind === 'audio') handleLocalAudioFileSelected(file, handle);
          else handleLocalVideoFileSelected(file, handle);
          return;
        } catch {
          // Fichier introuvable (déplacé/supprimé depuis) : le handle mémorisé n'est plus valide.
        }
      }
      rememberedLocalMediaHandleRef.current = null;
      if (shareToken) void clearMediaHandle(shareToken);
    }
    localMediaReloadInputRef.current?.click();
  }
  function handleLocalMediaReloadFileChosen(file: File) {
    if (rememberedLocalMedia?.kind === 'audio') handleLocalAudioFileSelected(file);
    else handleLocalVideoFileSelected(file);
  }
  // Rejet explicite du bandeau (Ajouté 21/09/2026) : oublie la mémorisation côté serveur ET le
  // handle local éventuel pour ce projet, pour ne plus jamais reproposer CE fichier précis à la
  // réouverture — contrairement à un simple retrait local (handleClearLocalVideo/Audio
  // ci-dessus), qui laisse volontairement la mémorisation intacte (l'utilisateur pourrait vouloir
  // la retrouver à la prochaine ouverture).
  function handleDismissRememberedLocalMedia() {
    setRememberedLocalMedia(null);
    rememberedLocalMediaHandleRef.current = null;
    if (shareToken) {
      void saveLocalMediaMemory(shareToken, null);
      void clearMediaHandle(shareToken);
    }
  }
  const [scriptInfoOpen, setScriptInfoOpen] = useState(false);
  const [collectFontsOpen, setCollectFontsOpen] = useState(false);
  useKeyboardShortcuts();

  const timeUnit = useUiStore(effectiveTimeUnit);
  const {
    retimeModalOpen,
    setRetimeModalOpen,
    findReplace,
    openFind,
    openReplace,
    closeFindReplace,
    styleManagerOpen,
    setStyleManagerOpen,
    frenchCorrectionsModalOpen,
    setFrenchCorrectionsModalOpen,
    aiTranslateModalOpen,
    setAiTranslateModalOpen,
    showToast,
    preRollMs,
    setPreRollMs,
    leadInMs,
    setLeadInMs,
    leadOutMs,
    setLeadOutMs,
    autoSeek,
    setAutoSeek,
    waveformAutoFollow,
    setWaveformAutoFollow,
    gridHighlightPlaying,
    gridFollowPlayback,
  } = useUiStore();

  // Lignes affichées à l'image en cours, surlignées dans la liste (maquettes
  // captures/maquettes-surlignage-lecture). La clé texte garde le même Set tant que les lignes
  // lues ne changent pas : la liste ne refait pas son défilement à chaque image.
  const playingKey = useMemo(() => {
    if (!gridHighlightPlaying || !videoLoaded || !project) return null;
    return playingLinesKey(project.lines, currentTimeMs);
  }, [gridHighlightPlaying, videoLoaded, project, currentTimeMs]);
  const playingLineIds = useMemo(
    () => (playingKey === null ? null : playingLinesFromKey(playingKey)),
    [playingKey],
  );

  useEffect(() => {
    const onSelectAll = () => setSelectedLineIds(project?.lines.map((l) => l.id) ?? []);
    const onOpenRetime = () => setRetimeModalOpen(true);
    const onOpenFind = () => openFind();
    const onOpenReplace = () => openReplace();
    const onOpenStyleManager = () => setStyleManagerOpen(true);
    const onOpenScriptInfo = () => setScriptInfoOpen(true);
    const onCollectFonts = () => setCollectFontsOpen(true);
    const onUndo = () => undo();
    const onRedo = () => redo();
    // Kumolys : Ctrl+S écrit le fichier tout de suite (sinon, enregistrement automatique).
    const onSaveToast = () => {
      void env.save();
      showToast(t('editorPage.toast.autoSave'));
    };
    // Navigation clavier Flèche Haut/Bas entre les lignes (§5.15), façon Aegisub : se
    // déplace dans l'ordre chronologique (comme "Entrée -> ligne suivante" dans
    // LineEditor), pas dans l'ordre affiché/filtré de la grille. Sans ligne sélectionnée,
    // Bas sélectionne la première ligne et Haut la dernière (point de départ naturel).
    function selectAdjacentLine(direction: 1 | -1) {
      if (!project || project.lines.length === 0) return;
      const ordered = [...project.lines].sort((a, b) => a.startMs - b.startMs);
      const idx = ordered.findIndex((l) => l.id === selectedLineIds[0]);
      const nextIdx = idx === -1 ? (direction === 1 ? 0 : ordered.length - 1) : idx + direction;
      if (nextIdx < 0 || nextIdx >= ordered.length) return;
      setSelectedLineIds([ordered[nextIdx].id]);
    }
    const onSelectPrevLine = () => selectAdjacentLine(-1);
    const onSelectNextLine = () => selectAdjacentLine(1);

    // Ctrl+C / Ctrl+X / Ctrl+V et les autres commandes de lignes : voir useLineCommands.

    // Ctrl+Retour arrière (§5.12/§5.15, Ajouté 16/09/2026, sur demande — d'abord lié à
    // Ctrl+Suppr, changé pour Ctrl+Retour arrière le même jour, toujours sur demande) :
    // supprime la/les ligne(s) actuellement sélectionnée(s) — même logique que
    // handleDeleteSelection dans SubtitleGrid.tsx (menu contextuel « Supprimer la ligne »),
    // dupliquée ici pour rester accessible sans clic droit, via useKeyboardShortcuts.ts
    // (évènement ms:delete-selection).
    function onDeleteSelection() {
      if (!project || selectedLineIds.length === 0) return;
      const selectedSet = new Set(selectedLineIds);
      const remaining = project.lines.filter((l) => !selectedSet.has(l.id));
      updateLines(renumberLines(remaining));
      setSelectedLineIds([]);
    }

    // « Ajouter une ligne » (bouton de la grille, menu Édition, fichier vide) : une ligne
    // vierge après la dernière ligne sélectionnée, sinon après la dernière ligne du fichier,
    // sinon à 0 s quand le fichier n'a encore aucune ligne.
    function onInsertLine() {
      if (!project) return;
      const byStart = [...project.lines].sort((a, b) => a.startMs - b.startMs);
      const selectedSet = new Set(selectedLineIds);
      const selected = byStart.filter((l) => selectedSet.has(l.id));
      const anchor = selected.at(-1) ?? byStart.at(-1) ?? null;
      const blank = createBlankLine(
        anchor,
        project.styles[0]?.id ?? anchor?.styleId ?? '',
        author,
        'after',
      );
      updateLines(renumberLines([...project.lines, blank]));
      setSelectedLineIds([blank.id]);
    }

    // Supprime l'historique de TOUTES les lignes du projet, réservé à un administrateur (§5.13,
    // Ajouté 29/09/2026, sur demande explicite : « En administrateur, pouvoir supprimer
    // l'intégralité de l'historique des lignes (ne voir le bouton qu'en admin) ») — le bouton
    // lui-même n'est déjà rendu que pour `user.isAdmin` (menu Boîte à outils, AppHeader.tsx), et
    // le serveur revérifie indépendamment (`requireAdmin`, voir `DELETE
    // /api/projects/:shareToken/history`) : pas de nouvelle vérification ici, comme les autres
    // entrées de ce menu. Irréversible (aucun undo, §5.15) — confirmation explicite avant
    // l'appel, seule entrée de ce menu à en demander une (voir le commentaire de
    // `clearAllHistory`, useRealtimeProject.ts).
    async function onClearAllHistory() {
      if (!project) return;
      if (!window.confirm(t('editorPage.confirm.clearAllHistory'))) return;
      const ok = clearAllHistory();
      showToast(
        ok ? t('editorPage.toast.historyCleared') : t('editorPage.toast.historyClearFailed'),
      );
    }

    const onToolAn8 = () =>
      applyTextTransformToSelection(
        (tx) => setLineAlignmentTag(tx, 8),
        t('editorPage.history.toolAn8'),
      );
    const onToolItalicize = () =>
      applyTextTransformToSelection(italicizeWholeLine, t('editorPage.history.toolItalicize'));
    const onToolUppercase = () =>
      applyTextTransformToSelection(uppercaseOutsideTags, t('editorPage.history.toolUppercase'));
    const onToolStripTags = () =>
      applyTextTransformToSelection(stripAssOverrideTags, t('editorPage.history.toolStripTags'));
    const onToolSortChronological = () => {
      if (!project) return;
      updateLines(renumberLines(project.lines));
    };

    // Baguettisation (§5.16, premier lien du menu Boîte à outils) : reprend le script Lua Aegisub
    // fourni par l'utilisateur (tirets de dialogue à deux répliques -> tirets cadratins + marge
    // gauche calculée pour centrer le bloc, voir apps/web/src/lib/baguettisation.ts pour le détail
    // fidèle de la transformation). Crée le style "TiretsDefault" (an1) au besoin.
    //
    // Corrigé 14/09/2026, sur demande (le résultat ne semblait rien faire d'utile) : la mesure de
    // largeur du texte utilisait jusqu'ici une police générique du navigateur au lieu de la vraie
    // police du style, faute d'avoir jamais été enregistrée comme police utilisable par le Canvas
    // (voir le commentaire d'en-tête de baguettisation.ts) — d'où une marge de centrage fausse.
    // Deux passes désormais : une première pour ne retenir que les lignes qui correspondent
    // réellement (texte + style source), précharger les polices nécessaires pour celles-ci
    // seulement (async, une fois pour toutes), puis une seconde pour construire les lignes
    // modifiées avec la police effectivement enregistrée. Chaque ligne est aussi traitée dans un
    // bloc protégé : un échec isolé (police introuvable, etc.) laisse cette ligne inchangée sans
    // annuler le résultat déjà calculé pour toutes les autres.
    const onToolBaguettisation = async () => {
      if (!project || selectedLineIds.length === 0) return;
      const targets = new Set(selectedLineIds);
      const styleById = new Map(project.styles.map((s) => [s.id, s]));

      type Match = {
        line: SubtitleLine;
        result: BaguettisationTextResult;
        sourceStyle: SubtitleStyle;
      };
      const matches: Match[] = [];
      for (const l of project.lines) {
        if (!targets.has(l.id)) continue;
        const result = computeBaguettisationText(l.text);
        if (!result) continue;
        const sourceStyle = styleById.get(l.styleId) ?? project.styles[0];
        if (!sourceStyle) continue;
        matches.push({ line: l, result, sourceStyle });
      }
      if (matches.length === 0) return;

      const fontFamilies = await preloadFontsForMeasurement(matches.map((m) => m.sourceStyle));
      const matchById = new Map(matches.map((m) => [m.line.id, m]));

      let styles = project.styles;
      let changedCount = 0;
      const next = project.lines.map((l) => {
        const match = matchById.get(l.id);
        if (!match) return l;
        try {
          const { result, sourceStyle } = match;
          const ensured = ensureTiretsStyle(styles, sourceStyle, generateId());
          styles = ensured.styles;
          const tiretsStyle: SubtitleStyle = ensured.style;
          const resolvedFont =
            fontFamilies[buildFontCacheKey(sourceStyle.fontName, sourceStyle.bold)];
          const width = measureAssTextWidthPx(result.longestSegment, sourceStyle, resolvedFont);
          const marginL = Math.round(project.scriptInfo.playResX / 2 - width / 2);
          changedCount += 1;
          const entry: HistoryEntry = {
            id: generateId(),
            timestamp: new Date().toISOString(),
            author,
            field: 'other',
            before: { text: l.text, marginL: l.marginL, styleId: l.styleId },
            after: { text: result.text, marginL, styleId: tiretsStyle.id },
            note: t('editorPage.history.toolBaguettisation'),
          };
          return {
            ...l,
            text: result.text,
            marginL,
            styleId: tiretsStyle.id,
            history: [...l.history, entry],
          };
        } catch (err) {
          console.error('Baguettisation : echec sur une ligne, ligne laissee inchangee', l.id, err);
          return l;
        }
      });
      if (changedCount === 0) return;
      if (styles !== project.styles) updateStyles(styles);
      updateLines(next);
    };

    const onToolStripHonorifics = () =>
      applyTextTransformToSelection(
        stripJapaneseHonorifics,
        t('editorPage.history.toolStripHonorifics'),
      );

    // Détecte, parmi les lignes sélectionnées, celles dont la durée est défaillante (<1s ou >6s,
    // voir packages/shared/src/duration.ts) et les met en commentaire plutôt que de les supprimer.
    const onToolFlagBadDuration = () => {
      if (!project || selectedLineIds.length === 0) return;
      const targets = new Set(selectedLineIds);
      let changedCount = 0;
      const next = project.lines.map((l) => {
        if (!targets.has(l.id) || l.isComment || !isLineDurationOutOfBounds(l.startMs, l.endMs))
          return l;
        changedCount += 1;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'comment',
          before: { isComment: false },
          after: { isComment: true },
          note: t('editorPage.history.toolFlagBadDuration'),
        };
        return { ...l, isComment: true, history: [...l.history, entry] };
      });
      if (changedCount > 0) updateLines(next);
    };

    // Parmi les lignes sélectionnées, espace d'au moins MIN_GAP_FRAMES images (§5.16, Ajouté
    // 16/09/2026, sur demande) celles qui sont collées ou en chevauchement — voir
    // enforceMinimumGap (packages/shared/src/gap.ts) pour l'algorithme. Aucun effet sur les
    // lignes commentées ou dont l'acteur est "sign"/"title" : cette exclusion est portée par
    // enforceMinimumGap lui-même, pas dupliquée ici.
    const onToolEnforceMinGap = () => {
      if (!project || selectedLineIds.length === 0) return;
      const targetIds = new Set(selectedLineIds);
      const minGapMs = frameToMs(MIN_GAP_FRAMES, project.frameRate);
      const shifted = enforceMinimumGap(project.lines, targetIds, minGapMs);
      if (shifted.size === 0) {
        showToast(t('editorPage.toast.noGapIssues'));
        return;
      }
      const next = project.lines.map((l) => {
        const change = shifted.get(l.id);
        if (!change) return l;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'timing',
          before: { startMs: l.startMs, endMs: l.endMs },
          after: { startMs: change.startMs, endMs: change.endMs },
          note: t('editorPage.history.toolEnforceMinGap'),
        };
        return {
          ...l,
          startMs: change.startMs,
          endMs: change.endMs,
          history: [...l.history, entry],
        };
      });
      updateLines(next);
      showToast(t('editorPage.toast.minGapApplied', { count: shifted.size }));
    };

    // Porte sur tout le fichier, remplace la sélection courante par les lignes trouvées
    // (Ajouté 13/09/2026, sur demande, §5.16) — voir le commentaire du menu (AppHeader.tsx)
    // sur pourquoi ce n'est pas restreint à une pré-sélection, contrairement aux autres
    // entrées de ce menu.
    const onToolDetectOverlaps = () => {
      if (!project) return;
      const overlappingIds = findOverlappingLineIds(project.lines);
      const orderedIds = project.lines.filter((l) => overlappingIds.has(l.id)).map((l) => l.id);
      setSelectedLineIds(orderedIds);
      showToast(
        orderedIds.length > 0
          ? t('editorPage.toast.overlapsSelected', { count: orderedIds.length })
          : t('editorPage.toast.noOverlaps'),
      );
    };

    const onOpenFrenchCorrections = () => setFrenchCorrectionsModalOpen(true);
    // Ancienne entrée « Vérifier l'orthographe » : remplacée par le panneau Correcteur.
    const onOpenSpellcheck = () => {
      if (!useUiStore.getState().visiblePanels.includes('grammar')) togglePanel('grammar');
    };
    const onOpenAiTranslate = () => setAiTranslateModalOpen(true);
    const onOpenWhisper = () => setWhisperOpen(true);
    document.addEventListener('ms:open-whisper', onOpenWhisper);
    const onOpenOcr = () => setOcrOpen(true);
    document.addEventListener('ms:open-ocr', onOpenOcr);

    document.addEventListener('ms:select-all-lines', onSelectAll);
    document.addEventListener('ms:open-retime', onOpenRetime);
    document.addEventListener('ms:open-find', onOpenFind);
    document.addEventListener('ms:open-replace', onOpenReplace);
    document.addEventListener('ms:open-style-manager', onOpenStyleManager);
    document.addEventListener('ms:open-script-info', onOpenScriptInfo);
    document.addEventListener('ms:collect-fonts', onCollectFonts);
    document.addEventListener('ms:undo', onUndo);
    document.addEventListener('ms:redo', onRedo);
    document.addEventListener('ms:save-toast', onSaveToast);
    document.addEventListener('ms:select-prev-line', onSelectPrevLine);
    document.addEventListener('ms:select-next-line', onSelectNextLine);
    document.addEventListener('ms:delete-selection', onDeleteSelection);
    document.addEventListener('ms:insert-line', onInsertLine);
    document.addEventListener('ms:tool-an8', onToolAn8);
    document.addEventListener('ms:tool-italicize', onToolItalicize);
    document.addEventListener('ms:tool-uppercase', onToolUppercase);
    document.addEventListener('ms:tool-strip-tags', onToolStripTags);
    document.addEventListener('ms:tool-sort-chronological', onToolSortChronological);
    document.addEventListener('ms:tool-baguettisation', onToolBaguettisation);
    document.addEventListener('ms:tool-strip-honorifics', onToolStripHonorifics);
    document.addEventListener('ms:tool-flag-bad-duration', onToolFlagBadDuration);
    document.addEventListener('ms:tool-enforce-min-gap', onToolEnforceMinGap);
    document.addEventListener('ms:tool-detect-overlaps', onToolDetectOverlaps);
    document.addEventListener('ms:open-french-corrections', onOpenFrenchCorrections);
    document.addEventListener('ms:open-spellcheck', onOpenSpellcheck);
    document.addEventListener('ms:open-ai-translate', onOpenAiTranslate);
    document.addEventListener('ms:clear-all-history', onClearAllHistory);
    return () => {
      document.removeEventListener('ms:select-all-lines', onSelectAll);
      document.removeEventListener('ms:open-retime', onOpenRetime);
      document.removeEventListener('ms:open-whisper', onOpenWhisper);
      document.removeEventListener('ms:open-ocr', onOpenOcr);
      document.removeEventListener('ms:open-find', onOpenFind);
      document.removeEventListener('ms:open-replace', onOpenReplace);
      document.removeEventListener('ms:open-style-manager', onOpenStyleManager);
      document.removeEventListener('ms:open-script-info', onOpenScriptInfo);
      document.removeEventListener('ms:collect-fonts', onCollectFonts);
      document.removeEventListener('ms:undo', onUndo);
      document.removeEventListener('ms:redo', onRedo);
      document.removeEventListener('ms:save-toast', onSaveToast);
      document.removeEventListener('ms:select-prev-line', onSelectPrevLine);
      document.removeEventListener('ms:select-next-line', onSelectNextLine);
      document.removeEventListener('ms:delete-selection', onDeleteSelection);
      document.removeEventListener('ms:insert-line', onInsertLine);
      document.removeEventListener('ms:tool-an8', onToolAn8);
      document.removeEventListener('ms:tool-italicize', onToolItalicize);
      document.removeEventListener('ms:tool-uppercase', onToolUppercase);
      document.removeEventListener('ms:tool-strip-tags', onToolStripTags);
      document.removeEventListener('ms:tool-sort-chronological', onToolSortChronological);
      document.removeEventListener('ms:tool-baguettisation', onToolBaguettisation);
      document.removeEventListener('ms:tool-strip-honorifics', onToolStripHonorifics);
      document.removeEventListener('ms:tool-flag-bad-duration', onToolFlagBadDuration);
      document.removeEventListener('ms:tool-enforce-min-gap', onToolEnforceMinGap);
      document.removeEventListener('ms:tool-detect-overlaps', onToolDetectOverlaps);
      document.removeEventListener('ms:open-french-corrections', onOpenFrenchCorrections);
      document.removeEventListener('ms:open-spellcheck', onOpenSpellcheck);
      document.removeEventListener('ms:open-ai-translate', onOpenAiTranslate);
      document.removeEventListener('ms:clear-all-history', onClearAllHistory);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    project,
    selectedLineIds,
    setSelectedLineIds,
    setRetimeModalOpen,
    openFind,
    openReplace,
    setStyleManagerOpen,
    setFrenchCorrectionsModalOpen,
    setAiTranslateModalOpen,
    pushUndoSnapshot,
    undo,
    redo,
    updateLines,
    updateStyles,
    clearAllHistory,
    author,
    showToast,
    t,
  ]);

  // Identifiant de la ligne PRIMAIRE de la sélection, sous forme de primitive stable plutôt que
  // le tableau `selectedLineIds` complet (Corrigé 21/09/2026, sur demande : « les boutons de
  // lecture/pause et la lecture créneau via la barre espace deviennent inutilisables » après un
  // redimensionnement de créneau sur la waveform, ou une sélection de ligne pendant la lecture).
  // Cause identifiée : `WaveformTimeline`/`SubtitleGrid` appellent `onSelectionChange` (donc
  // `setSelectedLineIds`) avec un NOUVEAU tableau à chaque clic, MÊME quand son contenu est
  // strictement identique à la sélection actuelle (ex. le clic fantôme que le navigateur émet
  // après un simple glissement de redimensionnement — mousedown puis mouseup sur le même bloc,
  // même après un déplacement) — un tableau différent PAR RÉFÉRENCE à chaque fois, bien que son
  // contenu n'ait pas changé. L'effet ci-dessous dépendait directement de `selectedLineIds` (le
  // tableau) : il se redéclenchait donc à chaque nouveau clic, MÊME sans changement réel de
  // sélection, et appelait `pause()` (interrompant une lecture en cours) PUIS `seekTo(...)`
  // (ramenant la tête de lecture au DÉBUT de la ligne) — pile au moment où l'utilisateur venait
  // justement de redimensionner son créneau ou de sélectionner une ligne pendant la lecture. Pire
  // : `pause()` délègue à `playerRef.current?.pause()` de façon asynchrone ("fire-and-forget",
  // voir useVideoPlayback.ts) — un nouvel appel `play()` déclenché juste après (bouton Lecture,
  // barre espace) pouvait alors arriver AVANT que cette pause précédente soit réellement résolue
  // côté navigateur, et se faire rejeter avec une `AbortError` native ("interrupted by a call to
  // pause()"), silencieusement avalée : la lecture ne redémarrait alors plus du tout, malgré des
  // clics répétés. Utiliser cette primitive (une chaîne, comparée PAR VALEUR par React, donc
  // insensible à ce rafraîchissement de tableau sans changement de contenu) comme dépendance
  // d'effet, à la place du tableau complet, supprime la cause à la racine.
  const primarySelectedLineId = selectedLineIds[0] ?? null;

  useEffect(() => {
    if (!autoSeek || !project || !primarySelectedLineId) return;
    const line = project.lines.find((l) => l.id === primarySelectedLineId);
    if (!line) return;
    // Arrete une lecture en cours avant de replacer la tete de lecture (Ajoute 14/09/2026, sur
    // demande) : changer de ligne pendant qu'une lecture du creneau ou continue tournait encore
    // deplacait la tete de lecture SANS l'interrompre, laissant la lecture se poursuivre depuis
    // la nouvelle position au lieu de s'arreter comme attendu.
    if (playbackMode !== 'idle') pause();
    seekTo(line.startMs);
    // Force explicitement un rendu du sous-titrage stylise juste apres (Ajoute 14/09/2026, sur
    // demande : "je veux qu'ils s'affichent des qu'on selectionne une ligne sans pour autant
    // lire le creneau") plutot que de compter uniquement sur l'evenement natif "seeked" de la
    // video (deja ecoute cote VideoPreview pour le meme rendu, mais moins direct/fiable pour ce
    // cas precis : voir VideoPreviewHandle.refreshSubtitleOverlay).
    videoPreviewRef.current?.refreshSubtitleOverlay();
    // Second rendu differe (Ajoute 14/09/2026, sur demande : "sur certaines lignes les
    // sous-titres ne s'affichent que tres brievement a moins qu'on clique 2 fois") : quand une
    // lecture etait en cours au moment de la selection, pause() ci-dessus
    // (apps/web/src/hooks/useVideoPlayback.ts) delegue a playerRef.current?.pause() sans
    // attendre sa resolution ("fire-and-forget", void) avant d'enchainer sur seekTo - la video
    // peut donc rester brievement en train de jouer pendant que le rendu immediat ci-dessus a
    // deja eu lieu, le temps que la pause s'applique reellement cote navigateur/Vidstack.
    // Pendant cette fenetre, le rendu automatique interne de JASSUB (base sur
    // requestVideoFrameCallback, §5.3) peut se redeclencher avec une position legerement
    // differente et effacer le rendu qu'on vient de forcer - d'ou le sous-titre visible tres
    // brievement puis disparaissant (et le fait qu'un second clic, sans lecture en cours cette
    // fois, s'en tire sans ce probleme). Un second appel differe de deux frames (double
    // requestAnimationFrame, le temps que la pause/le seek se stabilisent) rejoue le rendu
    // correct par-dessus, sans dependre d'un evenement precis dont la fiabilite n'a pas pu etre
    // revalidee ici faute de navigateur disponible dans cet environnement.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        videoPreviewRef.current?.refreshSubtitleOverlay();
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primarySelectedLineId, autoSeek, project?.id]);

  // Restauration de la mémoire propre au compte utilisateur SUR CE PROJET (Ajouté 21/09/2026,
  // sur demande : « à l'ouverture du projet, sélectionner la ligne où on était l'autre fois » et
  // « mémoriser l'emplacement local de la vidéo... et la recharger ») — voir lib/projectMemory.ts.
  // Ne s'exécute qu'UNE SEULE FOIS par ouverture de projet (garde `appliedMemoryForProjectIdRef`,
  // sur l'id du projet plutôt que sur `shareToken` qui identifie la même chose ici mais pourrait
  // un jour différer) : sans cette garde, un effet dépendant de `project?.id` se redéclencherait
  // à chaque fois que React le juge nécessaire (rarement, mais un `useEffect` async doit de toute
  // façon rester idempotent) et pourrait écraser une sélection ENTRE-TEMPS faite par
  // l'utilisateur. La ligne mémorisée n'est appliquée QUE si aucune sélection n'existe encore à
  // ce moment précis (`selectedLineIdsRef`, reflet à jour de `selectedLineIds` malgré la
  // fermeture asynchrone — voir plus bas) ET qu'elle correspond toujours à une ligne existante du
  // projet (une ligne mémorisée a pu être supprimée depuis la dernière visite).
  const appliedMemoryForProjectIdRef = useRef<string | null>(null);
  const selectedLineIdsRef = useRef(selectedLineIds);
  useEffect(() => {
    selectedLineIdsRef.current = selectedLineIds;
  }, [selectedLineIds]);
  useEffect(() => {
    if (!project || !shareToken) return;
    if (appliedMemoryForProjectIdRef.current === project.id) return;
    appliedMemoryForProjectIdRef.current = project.id;
    void (async () => {
      const memory = await fetchProjectMemory(shareToken);
      if (
        memory.lastSelectedLineId &&
        selectedLineIdsRef.current.length === 0 &&
        project.lines.some((l) => l.id === memory.lastSelectedLineId)
      ) {
        setSelectedLineIds([memory.lastSelectedLineId]);
      }
      // Ne propose de recharger un fichier local mémorisé que si aucun média local n'est déjà
      // actif dans CETTE session (choisi entre-temps, ou l'effet a mis du temps à résoudre) —
      // évite un bandeau incongru proposant de "recharger" un fichier déjà affiché à l'écran.
      if (!memory.localMedia || localVideo || localAudio) return;

      // Rechargement RÉELLEMENT automatique (Complété 21/09/2026, sur demande : « mémoriser
      // l'emplacement exact de la vidéo [...] et la recharger automatiquement sur le lecteur »)
      // — uniquement possible s'il existe, sur CE navigateur précis, un handle Chromium mémorisé
      // pour ce projet (`loadMediaHandle`, voir lib/localMediaFileHandle.ts — jamais le cas sur
      // un autre appareil/navigateur, ni sur Firefox/Safari) ET que son autorisation d'accès est
      // encore valide SANS avoir besoin de la redemander (`queryMediaHandlePermission`,
      // volontairement PAS `requestMediaHandlePermission` ici : cet effet s'exécute hors de tout
      // geste utilisateur, une demande explicite échouerait de toute façon silencieusement). Si
      // l'un ou l'autre manque, repli sur le bandeau habituel (`setRememberedLocalMedia`
      // ci-dessous), en conservant le handle trouvé (même de permission non encore accordée) pour
      // que le clic sur « Recharger » du bandeau puisse la redemander directement — voir
      // `handleReloadLocalMediaClick` plus haut.
      const handle = await loadMediaHandle(shareToken);
      if (handle) {
        if ((await queryMediaHandlePermission(handle)) === 'granted') {
          try {
            const file = await handle.getFile();
            if (memory.localMedia.kind === 'audio') handleLocalAudioFileSelected(file, handle);
            else handleLocalVideoFileSelected(file, handle);
            return; // Rechargée automatiquement : le bandeau ci-dessous n'a pas lieu d'être.
          } catch {
            // Fichier déplacé/supprimé depuis la dernière visite : repli sur le bandeau ci-dessous,
            // handle conservé quand même (son échec sera reconstaté, et affiché comme tel, au
            // clic sur « Recharger » plutôt que silencieusement ici).
          }
        }
        rememberedLocalMediaHandleRef.current = handle;
      }
      setRememberedLocalMedia(memory.localMedia);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, shareToken]);

  // Sauvegarde différée (voir lib/projectMemory.ts) de la ligne primaire sélectionnée, pour CE
  // projet — à chaque changement réel de sélection (primitive stable, voir le commentaire sur
  // `primarySelectedLineId` plus haut : insensible aux rafraîchissements de tableau sans
  // changement de contenu). Ignore la sélection vide (aucune ligne sélectionnée, ex. à la
  // fermeture) : inutile de mémoriser "aucune ligne", qui empêcherait toute restauration future.
  useEffect(() => {
    if (!shareToken || !primarySelectedLineId) return;
    scheduleSaveLastSelectedLine(shareToken, primarySelectedLineId);
  }, [shareToken, primarySelectedLineId]);

  // Barre espace : lit le créneau de la ligne sélectionnée (Implémenté 12/09/2026, §5.4/§5.15),
  // voir useKeyboardShortcuts.ts pour l'émission de l'évènement.
  useEffect(() => {
    function onPlaySelection() {
      if (!project) return;
      const line = project.lines.find((l) => l.id === selectedLineIds[0]);
      if (line) playSelection(line, preRollMs);
    }
    document.addEventListener('ms:play-selection', onPlaySelection);
    return () => document.removeEventListener('ms:play-selection', onPlaySelection);
  }, [project, selectedLineIds, preRollMs, playSelection]);

  // Raccourcis de calage vidéo/audio façon Aegisub (§5.15, Ajouté 16/09/2026, sur demande) :
  // Ctrl+1/2 amènent la vidéo au début/à la fin EFFECTIF (brouillon pendingTiming s'il y en a
  // un pour la ligne sélectionnée, sinon valeur engagée) de la ligne ; Ctrl+3/4 calent le
  // début/la fin de la ligne sur la frame vidéo actuelle DANS ce brouillon (jamais engagé tant
  // que G/Maj+G n'a pas été pressé — Entrée reste dédiée à la validation du texte, non touchée,
  // sur demande explicite) ; G/Maj+G engagent réellement ce brouillon (Maj+G avance en plus à
  // la ligne suivante, en réutilisant ms:select-next-line — même geste que "Entrée -> ligne
  // suivante" dans LineEditor, §5.7) ; C/V ajustent le début/la fin du brouillon des valeurs de
  // lead-in/lead-out réglables (TransportControls) ; S/R/Q/W/E/D rejouent des portions ciblées
  // pour affiner le calage à l'oreille ; le pavé numérique +/- ajuste la durée d'une frame
  // (Maj+ committe immédiatement et décale aussi les lignes suivantes du même delta). Effet
  // dédié (plutôt que noyé dans le gros useEffect plus haut) : dépendances propres à la vidéo/au
  // calage (pendingTiming, currentTimeMs, leadIn/OutMs...), qui changent bien plus souvent que
  // celles du reste des raccourcis.
  useEffect(() => {
    function primarySelectedLine() {
      return project?.lines.find((l) => l.id === selectedLineIds[0]) ?? null;
    }
    // Début/fin EFFECTIFS de `line` : ceux du brouillon de calage en cours s'il la concerne,
    // sinon ceux réellement engagés — c'est ce que "la sélection actuelle" désigne pour
    // Ctrl+1/2/S/Q/W/E/D ci-dessous (par opposition à R, qui ignore volontairement le
    // brouillon, voir plus bas, pour pouvoir comparer à l'oreille avant/après).
    function effectiveTiming(line: SubtitleLine): { startMs: number; endMs: number } {
      if (pendingTiming && pendingTiming.lineId === line.id) {
        return { startMs: pendingTiming.startMs, endMs: pendingTiming.endMs };
      }
      return { startMs: line.startMs, endMs: line.endMs };
    }

    function onSeekLineStart() {
      const line = primarySelectedLine();
      if (!line) return;
      if (playbackMode !== 'idle') pause();
      seekTo(effectiveTiming(line).startMs);
    }
    function onSeekLineEnd() {
      const line = primarySelectedLine();
      if (!line) return;
      if (playbackMode !== 'idle') pause();
      seekTo(effectiveTiming(line).endMs);
    }
    function onSnapStartToVideo() {
      const line = primarySelectedLine();
      if (!line) return;
      const { endMs } = effectiveTiming(line);
      const startMs = Math.round(Math.min(currentTimeMs, endMs - MIN_TIMING_GAP_MS));
      setPendingTiming(line.id, { startMs: Math.max(0, startMs) });
    }
    function onSnapEndToVideo() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs } = effectiveTiming(line);
      const endMs = Math.round(Math.max(currentTimeMs, startMs + MIN_TIMING_GAP_MS));
      setPendingTiming(line.id, { endMs });
    }
    const onCommitTiming = () => commitPendingTiming();
    function onCommitTimingAdvance() {
      commitPendingTiming();
      document.dispatchEvent(new CustomEvent('ms:select-next-line'));
    }
    function onLeadIn() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs } = effectiveTiming(line);
      setPendingTiming(line.id, { startMs: Math.max(0, Math.round(startMs - leadInMs)) });
    }
    function onLeadOut() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs, endMs } = effectiveTiming(line);
      setPendingTiming(line.id, {
        endMs: Math.max(startMs + MIN_TIMING_GAP_MS, Math.round(endMs + leadOutMs)),
      });
    }
    // S : "lit la sélection actuelle" — la plage EFFECTIVE (brouillon compris), pour entendre
    // tout de suite l'effet d'un calage/lead-in/lead-out pas encore engagé.
    function onPlayTimingSelection() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs, endMs } = effectiveTiming(line);
      playRange(startMs, endMs);
    }
    // R : "joue la ligne courante" — volontairement la plage ENGAGÉE (project.lines), en
    // ignorant tout brouillon en cours, pour pouvoir comparer à l'oreille l'original (R) et la
    // proposition (S) avant de valider (G) — ce contraste n'a pas d'équivalent direct dans la
    // description d'origine (S et R y seraient équivalentes dans cette appli, qui n'a pas de
    // "sélection audio" indépendante des bornes de la ligne), mais en tire un usage réel.
    function onPlayCommittedLine() {
      const line = primarySelectedLine();
      if (!line) return;
      playRange(line.startMs, line.endMs);
    }
    function onPlayBeforeStart() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs } = effectiveTiming(line);
      playRange(Math.max(0, startMs - AUDIO_PREVIEW_WINDOW_MS), startMs);
    }
    function onPlayAfterEnd() {
      const line = primarySelectedLine();
      if (!line) return;
      const { endMs } = effectiveTiming(line);
      playRange(endMs, endMs + AUDIO_PREVIEW_WINDOW_MS);
    }
    function onPlaySelectionStart() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs, endMs } = effectiveTiming(line);
      playRange(startMs, Math.min(startMs + AUDIO_PREVIEW_WINDOW_MS, endMs));
    }
    function onPlaySelectionEnd() {
      const line = primarySelectedLine();
      if (!line) return;
      const { startMs, endMs } = effectiveTiming(line);
      playRange(Math.max(endMs - AUDIO_PREVIEW_WINDOW_MS, startMs), endMs);
    }
    // Pavé numérique +/- (sans Maj) : ajuste SEULEMENT la fin du brouillon de calage, d'une
    // frame — comme Ctrl+3/4/C/V ci-dessus, à valider par G/Maj+G.
    function onLengthAdjust(e: Event) {
      const line = primarySelectedLine();
      if (!line || !project) return;
      const { grow } = (e as CustomEvent<{ grow: boolean }>).detail;
      const frameMs = frameToMs(1, project.frameRate);
      const { startMs, endMs } = effectiveTiming(line);
      const delta = grow ? frameMs : -frameMs;
      setPendingTiming(line.id, {
        endMs: Math.round(Math.max(startMs + MIN_TIMING_GAP_MS, endMs + delta)),
      });
    }
    // Maj+pavé numérique +/- ("and shift") : committe IMMÉDIATEMENT (abandonnant tout brouillon
    // en cours pour cette ligne — la base est toujours la valeur ENGAGÉE, jamais le brouillon,
    // pour ne jamais additionner deux fois un ajustement pas encore validé) et décale en plus
    // toutes les lignes chronologiquement suivantes du même delta, pour préserver l'espacement
    // — un batch multi-lignes, qui ne se prête pas au brouillon mono-ligne ci-dessus.
    function onLengthAdjustShift(e: Event) {
      if (!project) return;
      const line = primarySelectedLine();
      if (!line) return;
      const { grow } = (e as CustomEvent<{ grow: boolean }>).detail;
      const frameMs = frameToMs(1, project.frameRate);
      const delta = grow ? frameMs : -frameMs;
      const newEnd = Math.round(Math.max(line.startMs + MIN_TIMING_GAP_MS, line.endMs + delta));
      const actualDelta = newEnd - line.endMs;
      discardPendingTiming();
      if (actualDelta === 0) return;
      const next = project.lines.map((l) => {
        if (l.id === line.id) {
          const entry: HistoryEntry = {
            id: generateId(),
            timestamp: new Date().toISOString(),
            author,
            field: 'timing',
            before: { startMs: l.startMs, endMs: l.endMs },
            after: { startMs: l.startMs, endMs: newEnd },
            note: t('editorPage.history.lengthAdjustShift'),
          };
          return { ...l, endMs: newEnd, history: [...l.history, entry] };
        }
        if (l.startMs >= line.endMs) {
          const entry: HistoryEntry = {
            id: generateId(),
            timestamp: new Date().toISOString(),
            author,
            field: 'timing',
            before: { startMs: l.startMs, endMs: l.endMs },
            after: { startMs: l.startMs + actualDelta, endMs: l.endMs + actualDelta },
            note: t('editorPage.history.lengthAdjustShift'),
          };
          return {
            ...l,
            startMs: l.startMs + actualDelta,
            endMs: l.endMs + actualDelta,
            history: [...l.history, entry],
          };
        }
        return l;
      });
      updateLines(next);
    }

    document.addEventListener('ms:seek-line-start', onSeekLineStart);
    document.addEventListener('ms:seek-line-end', onSeekLineEnd);
    document.addEventListener('ms:snap-start-to-video', onSnapStartToVideo);
    document.addEventListener('ms:snap-end-to-video', onSnapEndToVideo);
    document.addEventListener('ms:commit-timing', onCommitTiming);
    document.addEventListener('ms:commit-timing-advance', onCommitTimingAdvance);
    document.addEventListener('ms:lead-in', onLeadIn);
    document.addEventListener('ms:lead-out', onLeadOut);
    document.addEventListener('ms:play-timing-selection', onPlayTimingSelection);
    document.addEventListener('ms:play-committed-line', onPlayCommittedLine);
    document.addEventListener('ms:play-before-start', onPlayBeforeStart);
    document.addEventListener('ms:play-after-end', onPlayAfterEnd);
    document.addEventListener('ms:play-selection-start', onPlaySelectionStart);
    document.addEventListener('ms:play-selection-end', onPlaySelectionEnd);
    document.addEventListener('ms:length-adjust', onLengthAdjust);
    document.addEventListener('ms:length-adjust-shift', onLengthAdjustShift);
    return () => {
      document.removeEventListener('ms:seek-line-start', onSeekLineStart);
      document.removeEventListener('ms:seek-line-end', onSeekLineEnd);
      document.removeEventListener('ms:snap-start-to-video', onSnapStartToVideo);
      document.removeEventListener('ms:snap-end-to-video', onSnapEndToVideo);
      document.removeEventListener('ms:commit-timing', onCommitTiming);
      document.removeEventListener('ms:commit-timing-advance', onCommitTimingAdvance);
      document.removeEventListener('ms:lead-in', onLeadIn);
      document.removeEventListener('ms:lead-out', onLeadOut);
      document.removeEventListener('ms:play-timing-selection', onPlayTimingSelection);
      document.removeEventListener('ms:play-committed-line', onPlayCommittedLine);
      document.removeEventListener('ms:play-before-start', onPlayBeforeStart);
      document.removeEventListener('ms:play-after-end', onPlayAfterEnd);
      document.removeEventListener('ms:play-selection-start', onPlaySelectionStart);
      document.removeEventListener('ms:play-selection-end', onPlaySelectionEnd);
      document.removeEventListener('ms:length-adjust', onLengthAdjust);
      document.removeEventListener('ms:length-adjust-shift', onLengthAdjustShift);
    };
  }, [
    project,
    selectedLineIds,
    pendingTiming,
    setPendingTiming,
    discardPendingTiming,
    commitPendingTiming,
    currentTimeMs,
    playbackMode,
    pause,
    seekTo,
    playRange,
    leadInMs,
    leadOutMs,
    updateLines,
    author,
    t,
  ]);

  function handleImportFile(filename: string, content: string) {
    try {
      const result = importSubtitleFile(filename, content);
      importIntoProject(result);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  }

  // Choix du format (menu « Exporter », AppHeader.tsx) : ouvre désormais la modale de choix des
  // catégories de lignes (Ajouté 28/09/2026, sur demande) plutôt que d'exporter immédiatement —
  // `pendingExportFormat` porte à la fois l'état d'ouverture de `ExportOptionsModal` (voir ses
  // props, `null` = fermée) et le format à exporter une fois confirmé.
  const [pendingExportFormat, setPendingExportFormat] = useState<SubtitleFormat | null>(null);
  function handleExport(format: SubtitleFormat) {
    if (!project) return;
    setPendingExportFormat(format);
  }
  function handleConfirmExport(format: SubtitleFormat, filter: ExportLineFilter) {
    if (!project) return;
    try {
      const { filename, content } = exportSubtitleFile(format, project, filter);
      downloadTextFile(filename, content);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setPendingExportFormat(null);
    }
  }

  function handlePlaySelection() {
    if (!project) return;
    const line = project.lines.find((l) => l.id === selectedLineIds[0]);
    if (line) playSelection(line, preRollMs);
  }

  /**
   * Applique une transformation de texte (Boîte à outils) à chaque ligne
   * sélectionnée, en journalisant un HistoryEntry (field: 'text') par ligne
   * effectivement modifiée. Les lignes non sélectionnées ne sont pas touchées.
   */
  function applyTextTransformToSelection(transform: (text: string) => string, noteLabel: string) {
    if (!project || selectedLineIds.length === 0) return;
    const targets = new Set(selectedLineIds);
    const next = project.lines.map((l) => {
      if (!targets.has(l.id)) return l;
      const nextText = transform(l.text);
      if (nextText === l.text) return l;
      const entry: HistoryEntry = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        author,
        field: 'text',
        before: l.text,
        after: nextText,
        note: noteLabel,
      };
      return { ...l, text: nextText, history: [...l.history, entry] };
    });
    updateLines(next);
  }

  // T (lire au-delà), H (pause) et la bascule lecture/pause d'Aegisub (Kumolys 1.1).
  useEffect(() => {
    const onContinue = () => playContinuous();
    const onPause = () => pause();
    const onToggle = () => (playbackMode === 'idle' ? playContinuous() : pause());
    document.addEventListener('ms:play-continuous', onContinue);
    document.addEventListener('ms:pause', onPause);
    document.addEventListener('ms:play-toggle', onToggle);
    return () => {
      document.removeEventListener('ms:play-continuous', onContinue);
      document.removeEventListener('ms:pause', onPause);
      document.removeEventListener('ms:play-toggle', onToggle);
    };
  }, [playContinuous, pause, playbackMode]);

  const currentLine = project?.lines.find((l) => l.id === primarySelectedLineId) ?? null;

  // Correcteur (maquettes validées le 09/12/2026) : il ne travaille que si son panneau est
  // affiché. F7 affiche le panneau, puis passe à la détection suivante.
  const grammarActive = useGrammarActive();
  useGrammarAnalysis(project, grammarActive);
  const grammarIssues = useFilteredIssues(project, grammarActive);
  useEffect(() => {
    const onNext = () => {
      if (useUiStore.getState().visiblePanels.includes('grammar'))
        document.dispatchEvent(new CustomEvent('ms:grammar-next-in-panel'));
      else togglePanel('grammar');
    };
    document.addEventListener('ms:grammar-next', onNext);
    return () => document.removeEventListener('ms:grammar-next', onNext);
  }, []);
  const grammarActions = useMemo(
    () => ({
      canWrite: env.canWrite,
      addProjectWord: (word: string) => {
        if (!project || !env.canWrite) return;
        updateScriptInfo({
          ...project.scriptInfo,
          rawExtra: {
            ...project.scriptInfo.rawExtra,
            [INFO_WORDS]: serializeWords([...projectWords(project), word]),
          },
        });
      },
    }),
    [env.canWrite, project, updateScriptInfo],
  );
  const selectGrammarLine = useCallback(
    (lineId: string) => {
      setSelectedLineIds([lineId]);
      const line = project?.lines.find((l) => l.id === lineId);
      if (line && videoLoaded) seekTo(line.startMs);
    },
    [project, setSelectedLineIds, seekTo, videoLoaded],
  );

  // Panneau ASS et outils sur la vidéo (Kumolys 1.1) : un seul état partagé.
  const assVisible = useUiStore((s) => s.visiblePanels.includes('ass'));
  const assEditor = useAssEditor({
    project,
    selectedLineIds,
    livePreviewText,
    previewLineText,
    clearLivePreviewText,
    updateLine,
    updateLines,
    updateStyles,
    author,
    canWrite: env.canWrite,
    note: t('ass.history'),
  });

  // Téléphone : même lecteur, forme d'onde et Ligne en cours, disposés en une colonne
  // (ui/phone/PhoneEditor.tsx) ; tablette et ordinateur : panneaux déplaçables.
  const phone = usePhoneLayout();
  function addLineAtPlayhead() {
    if (!project) return;
    const blank = createBlankLine(null, project.styles[0]?.id ?? '', author, 'after');
    const startMs = Math.max(0, Math.round(currentTimeMs));
    const line = { ...blank, startMs, endMs: startMs + 2000 };
    updateLines(renumberLines([...project.lines, line]));
    setSelectedLineIds([line.id]);
  }
  const appHeader = (
    <AppHeader
      projectName={project?.name}
      project={project}
      onImportFile={handleImportFile}
      onExport={handleExport}
      onSetVideoUrl={setVideoUrl}
      onRenameProject={renameProject}
      onLocalVideoFileSelected={handleLocalVideoFileSelected}
      onClearLocalVideo={handleClearLocalVideo}
      hasLocalVideo={Boolean(localVideo)}
      onLocalAudioFileSelected={handleLocalAudioFileSelected}
      onClearLocalAudio={handleClearLocalAudio}
      hasLocalAudio={Boolean(localAudio)}
      collaborators={collaborators}
      ownSocketId={String(env.session.doc.clientID)}
      onSave={env.canWrite ? () => void env.save() : undefined}
      isManager={isManager}
    />
  );
  const panels = {
    video: (
      <div className="ms-dock-fill">
        <VideoPreview
          ref={videoPreviewRef}
          project={project}
          overlay={
            <AssVideoOverlay
              editor={assEditor}
              project={project}
              active={assVisible}
              currentTimeMs={currentTimeMs}
              editingByOthers={editingByOthers}
              setEditingLine={setEditingLine}
            />
          }
          transport={{
            mode: playbackMode,
            hasMedia: Boolean(project?.videoUrl) || Boolean(localVideo) || Boolean(localAudio),
            canPlaySelection:
              (Boolean(project?.videoUrl) || Boolean(localVideo) || Boolean(localAudio)) &&
              selectedLineIds.length > 0,
            onPlaySelection: handlePlaySelection,
            onPlayContinuous: playContinuous,
            onPause: pause,
          }}
          livePreviewText={livePreviewText}
          playerRef={playerRef}
          onPlayerAttach={onPlayerAttach}
          currentTimeMs={currentTimeMs}
          localVideoUrl={localVideo?.url ?? null}
          localVideoType={localVideo?.type ?? null}
          localVideoFile={localVideo?.file ?? null}
          localAudioUrl={localAudio?.url ?? null}
          localAudioType={localAudio?.type ?? null}
          rememberedLocalMediaName={rememberedLocalMedia?.name ?? null}
          onReloadLocalMedia={handleReloadLocalMediaClick}
          onDismissRememberedLocalMedia={handleDismissRememberedLocalMedia}
          missingProjectVideo={projectRestore.missing}
          onDismissMissingProjectVideo={projectRestore.dismissMissing}
        />
        {/* Sélecteur dédié au bouton "Recharger" du bandeau ci-dessus (Ajouté 21/09/2026) —
            cache, jamais affiché directement : voir handleReloadLocalMediaClick/
            handleLocalMediaReloadFileChosen plus haut. `accept` orienté par le type mémorisé
            (vidéo ou audio) pour ne proposer que les fichiers pertinents dans le sélecteur du
            système d'exploitation. */}
        <input
          ref={localMediaReloadInputRef}
          type="file"
          accept={rememberedLocalMedia?.kind === 'audio' ? 'audio/*' : 'video/*'}
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) handleLocalMediaReloadFileChosen(file);
          }}
        />
      </div>
    ),
    waveform: (
      <div className="ms-dock-fill ms-dock-fill--column">
        <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
          <WaveformTimeline
            project={project}
            shareToken={shareToken}
            selectedLineIds={selectedLineIds}
            onSelectionChange={setSelectedLineIds}
            updateLine={updateLine}
            pendingTiming={pendingTiming}
            lockedByOthers={lockedByOthers}
            editingByOthers={editingByOthers}
            currentTimeMs={currentTimeMs}
            seekTo={seekTo}
            localMediaFile={localAudio?.file ?? localVideo?.file ?? null}
            followPlayhead={playbackMode !== 'idle' && waveformAutoFollow}
          />
        </div>
        <TransportControls
          mode={playbackMode}
          hasVideo={Boolean(project?.videoUrl) || Boolean(localVideo) || Boolean(localAudio)}
          canPlaySelection={
            (Boolean(project?.videoUrl) || Boolean(localVideo) || Boolean(localAudio)) &&
            selectedLineIds.length > 0
          }
          onPlaySelection={handlePlaySelection}
          onPlayContinuous={playContinuous}
          onPause={pause}
          preRollMs={preRollMs}
          onPreRollChange={setPreRollMs}
          leadInMs={leadInMs}
          onLeadInChange={setLeadInMs}
          leadOutMs={leadOutMs}
          onLeadOutChange={setLeadOutMs}
          autoSeek={autoSeek}
          onToggleAutoSeek={setAutoSeek}
          waveformAutoFollow={waveformAutoFollow}
          onToggleWaveformAutoFollow={setWaveformAutoFollow}
        />
      </div>
    ),
    line: (
      <div className="ms-dock-fill ms-dock-fill--scroll">
        <LineEditor
          project={project}
          selectedLineIds={selectedLineIds}
          onSelectionChange={setSelectedLineIds}
          updateLine={updateLine}
          updateLines={updateLines}
          previewLineText={previewLineText}
          clearLivePreviewText={clearLivePreviewText}
          setEditingLine={setEditingLine}
          lockedByOthers={lockedByOthers}
          timeUnit={timeUnit}
          author={author}
        />
      </div>
    ),
    grid: (
      <div className="ms-dock-fill">
        <SubtitleGrid
          project={project}
          selectedLineIds={selectedLineIds}
          onSelectionChange={setSelectedLineIds}
          updateLines={updateLines}
          livePreviewText={livePreviewText}
          lockedByOthers={lockedByOthers}
          editingByOthers={editingByOthers}
          timeUnit={timeUnit}
          author={author}
          videoLoaded={videoLoaded}
          grammarIssues={grammarActive ? grammarIssues : null}
          playingLineIds={playingLineIds}
          followPlayback={gridFollowPlayback && playbackMode !== 'idle'}
        />
      </div>
    ),
    history: (
      <div className="ms-dock-fill ms-dock-fill--scroll">
        <HistoryPanel line={currentLine} />
      </div>
    ),
    ass: (
      <div className="ms-dock-fill ms-dock-fill--scroll">
        <AssPanel editor={assEditor} />
      </div>
    ),
    grammar: (
      <div className="ms-dock-fill">
        <GrammarPanel
          project={project}
          issuesByLine={grammarIssues}
          selectedLineIds={selectedLineIds}
          onSelectLine={selectGrammarLine}
          updateLines={updateLines}
          updateScriptInfo={updateScriptInfo}
          author={author}
        />
      </div>
    ),
    pgs: (
      <div className="ms-dock-fill ms-dock-fill--scroll">
        <PgsImagePanel
          lines={project?.lines ?? []}
          selectedLineIds={selectedLineIds}
          onSelect={(id) => setSelectedLineIds([id])}
        />
      </div>
    ),
  };
  const phoneWaveform = (
    <div className="ms-dock-fill ms-dock-fill--column">
      <WaveformTimeline
        project={project}
        shareToken={shareToken}
        selectedLineIds={selectedLineIds}
        onSelectionChange={setSelectedLineIds}
        updateLine={updateLine}
        pendingTiming={pendingTiming}
        lockedByOthers={lockedByOthers}
        editingByOthers={editingByOthers}
        currentTimeMs={currentTimeMs}
        seekTo={seekTo}
        localMediaFile={localAudio?.file ?? localVideo?.file ?? null}
        followPlayhead={playbackMode !== 'idle' && waveformAutoFollow}
      />
    </div>
  );

  return (
    <GrammarActionsContext.Provider value={grammarActions}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {!phone && appHeader}
        <div style={{ flex: 1, minHeight: 0, minWidth: 0, position: 'relative' }}>
          {/* Panneaux déplaçables (Kumolys 1.1) : voir layout/EditorLayout.tsx. Disposition par
            défaut « Classique » : vidéo à gauche sur deux rangées, forme d'onde puis ligne en
            cours à droite, lignes en bas sur toute la largeur. */}
          {phone ? (
            <PhoneEditor
              project={project}
              video={panels.video}
              waveform={phoneWaveform}
              lineEditor={panels.line}
              menuBar={appHeader}
              selectedLineIds={selectedLineIds}
              onSelectionChange={setSelectedLineIds}
              updateLines={updateLines}
              timeUnit={timeUnit}
              author={author}
              canWrite={env.canWrite}
              onAddLineAtPlayhead={addLineAtPlayhead}
              collaborators={collaborators}
              ownSocketId={String(env.session.doc.clientID)}
              editingByOthers={editingByOthers}
              onClose={env.onClose}
            />
          ) : (
            <EditorLayout panels={panels} />
          )}
          <RetimeModal
            open={retimeModalOpen}
            project={project}
            selectedLineIds={selectedLineIds}
            timeUnit={timeUnit}
            author={author}
            updateLines={updateLines}
            onClose={() => setRetimeModalOpen(false)}
          />
          <FindReplaceModal
            open={findReplace.open}
            mode={findReplace.mode}
            project={project}
            selectedLineIds={selectedLineIds}
            updateLine={updateLine}
            onSelectLine={(lineId) => setSelectedLineIds([lineId])}
            onClose={closeFindReplace}
          />
          <StyleManagerModal
            open={styleManagerOpen}
            onClose={() => setStyleManagerOpen(false)}
            projectStyles={project?.styles ?? []}
            onUpdateProjectStyles={updateStyles}
          />
          {collectFontsOpen && project && (
            <CollectFontsDialog
              project={project}
              canWrite={env.canWrite}
              onEmbed={(fonts) => updateFonts(fonts)}
              onClose={() => setCollectFontsOpen(false)}
            />
          )}
          <FontPresence project={project} />
          <ScriptInfoModal
            open={scriptInfoOpen}
            scriptInfo={project?.scriptInfo ?? null}
            onClose={() => setScriptInfoOpen(false)}
            onSave={updateScriptInfo}
          />
          <ExportOptionsModal
            format={pendingExportFormat}
            onClose={() => setPendingExportFormat(null)}
            onConfirm={handleConfirmExport}
          />
          <FrenchCorrectionsModal
            open={frenchCorrectionsModalOpen}
            project={project}
            selectedLineIds={selectedLineIds}
            author={author}
            updateLines={updateLines}
            onClose={() => setFrenchCorrectionsModalOpen(false)}
          />
          <GrammarSettingsModal
            project={project}
            canWrite={env.canWrite}
            updateScriptInfo={updateScriptInfo}
          />
          <AiTranslateModal
            open={aiTranslateModalOpen}
            project={project}
            selectedLineIds={selectedLineIds}
            updateLine={updateLine}
            onPushUndoSnapshot={pushUndoSnapshot}
            onClose={() => setAiTranslateModalOpen(false)}
          />
          <WhisperModal
            open={whisperOpen}
            project={project}
            localMediaFile={localAudio?.file ?? localVideo?.file ?? null}
            localIsAudio={Boolean(localAudio)}
            selectedLineIds={selectedLineIds}
            pendingTiming={pendingTiming}
            author={author}
            importIntoProject={importIntoProject}
            onClose={() => setWhisperOpen(false)}
          />
          <OcrModal
            open={ocrOpen}
            project={project}
            localVideoFile={localVideo?.file ?? null}
            selectedLineIds={selectedLineIds}
            pendingTiming={pendingTiming}
            author={author}
            importIntoProject={importIntoProject}
            onClose={() => setOcrOpen(false)}
          />
          <TracksHost
            project={project}
            author={author}
            localVideoFile={localVideo?.file ?? null}
            importIntoProject={importIntoProject}
            updateScriptInfo={updateScriptInfo}
            setVideoUrl={setVideoUrl}
            openLocalVideo={(file) => handleLocalVideoFileSelected(file)}
            showPgsPanel={() => {
              if (!useUiStore.getState().visiblePanels.includes('pgs')) togglePanel('pgs');
            }}
          />
          <LayoutsModal />
          <ShortcutsModal />
          {scriptRunner.element}
          {lineCommands.pendingPasteOver && (
            <PasteOverModal
              pending={lineCommands.pendingPasteOver}
              onConfirm={lineCommands.confirmPasteOver}
              onCancel={lineCommands.cancelPasteOver}
            />
          )}
          <ProjectSaveDialog doc={env.session.doc} />
          <ProjectNoticeToast
            notice={projectRestore.notice}
            onClose={projectRestore.dismissNotice}
          />
        </div>
        <Toast />
      </div>
    </GrammarActionsContext.Provider>
  );
}
