import { useCallback, useEffect, useRef, useState } from 'react';
import { isAudioProvider, isVideoProvider } from '@vidstack/react';
import type { MediaPlayerInstance } from '@vidstack/react';
import type { SubtitleLine } from '@kumolys/subtitle-core';

/** Retrouve l'élément média NATIF (`<video>`/`<audio>`) derrière l'instance Vidstack, en
 *  contournant l'état réactif interne de Vidstack (`player.paused`, voir le commentaire détaillé
 *  de `attemptPlay` plus bas) — utilisé UNIQUEMENT pour vérifier/forcer l'état réel quand cet
 *  état interne s'est avéré ne plus être fiable. `player.provider` est l'API publique déjà
 *  utilisée ailleurs dans ce dépôt pour la même raison (voir `isVideoProvider(provider).video`
 *  dans VideoPreview.tsx, pour l'attachement de JASSUB). */
function getNativeMediaEl(player: MediaPlayerInstance): HTMLMediaElement | null {
  const provider = player.provider;
  if (!provider) return null;
  if (isVideoProvider(provider)) return provider.video;
  if (isAudioProvider(provider)) return provider.audio;
  return null;
}

export type PlaybackMode = 'idle' | 'selection' | 'continuous';

/**
 * Contrôles de lecture (§5.4) : lecture du créneau (ligne sélectionnée, avec pré-roll,
 * s'arrête à la fin de la ligne), lecture continue, pause, et suivi de la position pour
 * l'auto-placement à la sélection (§5.4) et l'aperçu des sous-titres en surimpression (§5.3).
 *
 * Basé sur le lecteur Vidstack (`@vidstack/react`, voir VideoPreview.tsx) : `playerRef` pointe
 * vers une instance `MediaPlayerInstance` (et non plus un `<video>` brut), dont l'API
 * (`currentTime`, `play()`, `pause()`, évènements `time-update`/`pause`/`ended`) reste très
 * proche de celle d'un élément vidéo HTML natif.
 */
// Délais successifs (ms) entre chaque nouvelle tentative de `play()` en cas d'échec, tant
// qu'un 'seeked' du lecteur ne déclenche pas de tentative plus rapide (voir `attemptPlay`
// ci-dessous, Corrigé 21/09/2026).
const RETRY_DELAYS_MS = [75, 150, 300, 600, 1000];

export function useVideoPlayback() {
  const playerRef = useRef<MediaPlayerInstance | null>(null);
  const [mode, setMode] = useState<PlaybackMode>('idle');
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const stopAtSecRef = useRef<number | null>(null);
  /**
   * Position demandée avant que la vidéo soit prête (Substation 1.1.3) : Vidstack ignorait le
   * déplacement, et la lecture ou l'image affichée restait au début de la vidéo (ligne
   * sélectionnée à l'ouverture, vidéo du cloud encore en chargement). Appliquée dès `can-play`.
   */
  const pendingSeekRef = useRef<number | null>(null);
  const setTime = useCallback((player: MediaPlayerInstance, sec: number) => {
    if (player.state.canPlay) {
      pendingSeekRef.current = null;
      player.currentTime = sec;
    } else {
      pendingSeekRef.current = sec;
    }
  }, []);

  // Compteur de (ré)attachements du lecteur (Corrigé 21/09/2026, sur demande — corrige un bug où
  // les boutons de lecture/pause et la barre espace devenaient inutilisables, parfois après un
  // moment sans action précise) : l'effet d'écoute ci-dessous dépendait auparavant directement de
  // `playerRef.current` (`useEffect(..., [playerRef.current])`), un anti-pattern React connu — un
  // ref n'est PAS une valeur réactive, sa mutation ne déclenche par elle-même AUCUN nouveau rendu,
  // donc React ne réexécute cet effet que si un rendu survient par ailleurs POUR UNE AUTRE RAISON
  // au moment exact où `playerRef.current` a changé, sans aucune garantie de synchronisation. Si
  // l'instance du lecteur Vidstack venait à être recréée (remontage interne) sans qu'un tel rendu
  // coïncide, les écouteurs 'time-update'/'pause'/'ended' restaient accrochés à l'ANCIENNE
  // instance : `mode` ne repassait alors plus jamais à 'idle', bloquant silencieusement toute
  // action ultérieure qui en dépend. `attachTick` est incrémenté par `handlePlayerAttach`
  // ci-dessous, appelé par un ref-callback FUSIONNÉ dans VideoPreview.tsx (voir
  // `attachPlayerRef`) à chaque montage ET démontage réel du lecteur — un vrai changement d'état
  // React, donc une réexécution fiable de cet effet, plutôt qu'une lecture de ref en espérant
  // qu'un rendu coïncide.
  const [attachTick, setAttachTick] = useState(0);
  const handlePlayerAttach = useCallback(() => {
    setAttachTick((t) => t + 1);
  }, []);

  // Jeton d'opération de lecture (Corrigé 21/09/2026, sur demande) : `pause()`/`playRange()`/
  // `playContinuous()` délèguent tous à des méthodes ASYNCHRONES du lecteur (`play()`/`pause()`
  // renvoient toutes deux une Promise côté Vidstack) mais étaient jusqu'ici appelées en
  // "fire-and-forget", sans jamais attendre la résolution de la précédente avant d'enchaîner. Un
  // enchaînement rapide pause() → play() sur le MÊME élément vidéo (typiquement : sélectionner une
  // nouvelle ligne ou redimensionner un créneau sur la waveform PENDANT la lecture déclenche un
  // pause() implicite côté EditorPage, suivi de près par un nouvel appui sur Lecture/Espace) est
  // une cause bien connue d'`AbortError` native du navigateur ("The play() request was interrupted
  // by a call to pause()") — déjà avalée silencieusement par le `.catch()` plus bas, donc SANS
  // erreur visible, mais la lecture ne démarre alors réellement PAS côté lecteur : `mode` avait
  // pourtant déjà été positionné de façon optimiste, donnant l'impression que le bouton "ne fait
  // plus rien". Chaque appel à `bumpOp()` incrémente ce jeton ; une tentative de lecture avortée
  // ne retente que si elle correspond TOUJOURS à la dernière opération demandée (sinon une
  // opération plus récente — un nouveau clic, une nouvelle pause... — a déjà pris le relais, et
  // retenter relancerait la lecture à contretemps).
  const opIdRef = useRef(0);
  const bumpOp = useCallback(() => {
    opIdRef.current += 1;
    return opIdRef.current;
  }, []);

  // Tente `player.play()`, puis VÉRIFIE que la lecture a réellement démarré et retente sinon.
  //
  // Historique de ce correctif (21/09/2026, 3 itérations le même jour suite à deux signalements
  // successifs indiquant que les deux précédentes tentatives ne suffisaient pas) :
  //
  // 1re tentative : ne retentait qu'en cas d'ÉCHEC de la promesse renvoyée par `player.play()`
  // (rejet, typiquement une `AbortError`). Insuffisant : dans le scénario réellement en cause
  // (interrompre une lecture en sélectionnant une autre ligne, puis rejouer), la promesse se
  // résout au contraire AVEC SUCCÈS, sans qu'aucune erreur ne soit jamais levée — un `.catch()`
  // ne peut rien détecter dans ce cas.
  //
  // 2e tentative : après lecture du code source de Vidstack (`MediaRequestManager.play()`
  // commence par `if (!peek(paused)) return;`, un guard sur l'état RÉACTIF interne de Vidstack
  // `$state.paused`/`player.paused`), vérification de `player.paused` après un court délai (80ms)
  // pour couvrir le cas du no-op silencieux. Toujours insuffisant en pratique.
  //
  // 3e tentative (celle-ci, CONFIRMÉE par reproduction live du bug avec Playwright) : la cause
  // racine réelle est qu'un `pause()` immédiatement suivi d'une recherche (`currentTime = X`,
  // exactement l'enchaînement produit par l'effet `autoSeek` d'EditorPage.tsx au changement de
  // sélection) fait que le navigateur ne dispatche JAMAIS l'évènement DOM natif 'pause' sur
  // l'élément `<video>` — pas seulement en retard, perdu DÉFINITIVEMENT. Or c'est CET évènement,
  // et lui seul, qui met à jour l'état réactif interne de Vidstack : une fois cet évènement
  // perdu, `player.paused` reste bloqué à `false` pour le reste de la vie de cette instance de
  // lecteur, quoi qu'il arrive réellement côté natif — et donc TOUT appel ultérieur à
  // `player.play()` devient un no-op silencieux et PERMANENT (le guard `if (!peek(paused)) return`
  // ne s'ouvre plus jamais), aussi nombreuses soient les tentatives. L'élément `<video>` natif
  // lui-même, en revanche, reste parfaitement correct et utilisable tout du long.
  //
  // Le correctif ne fait donc plus JAMAIS confiance à `player.paused`/`player.play()` seuls une
  // fois qu'un échec a été constaté :
  // - la VÉRIFICATION (après le délai de 80ms) lit l'état du `<video>` natif via
  //   `getNativeMediaEl(player)?.paused`, qui reste toujours exact, plutôt que `player.paused` ;
  // - à partir de la 2e tentative (attempt > 0) — c'est-à-dire dès qu'on a la CONFIRMATION que
  //   `player.play()` vient d'échouer à faire réellement jouer la vidéo — on n'appelle plus
  //   `player.play()` du tout (il resterait un no-op tant que le désync persiste) mais on appelle
  //   DIRECTEMENT `.play()` sur l'élément natif, qui contourne entièrement le guard cassé de
  //   Vidstack et fait réellement repartir la lecture.
  // Le mécanisme de nouvelle tentative reste le même qu'avant : chemin rapide sur l'évènement
  // 'seeked' du lecteur (utile si l'échec vient plutôt d'une recherche encore en cours, cas d'un
  // fichier vidéo local volumineux) complété par un filet de sécurité à délais croissants
  // (jusqu'à ~2s cumulés). Si toutes les tentatives échouent malgré tout, `mode` est explicitement
  // réaligné sur 'idle' plutôt que de laisser croire, à tort, qu'une lecture est en cours.
  const attemptPlay = useCallback((player: MediaPlayerInstance, myOp: number, attempt = 0) => {
    const nativeEl = getNativeMediaEl(player);
    let retried = false;
    const scheduleRetry = () => {
      if (retried) return;
      retried = true;
      if (opIdRef.current !== myOp) return;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        player.removeEventListener('seeked', onSeeked);
        clearTimeout(fallbackTimer);
        if (opIdRef.current !== myOp) return;
        if (attempt >= RETRY_DELAYS_MS.length) {
          // Dernière tentative épuisée : la vidéo est vraisemblablement restée en pause
          // malgré nos efforts — on l'assume plutôt que de laisser `mode` mentir.
          setMode('idle');
          return;
        }
        attemptPlay(player, myOp, attempt + 1);
      };
      const onSeeked = () => finish();
      player.addEventListener('seeked', onSeeked);
      const fallbackTimer = setTimeout(finish, RETRY_DELAYS_MS[attempt] ?? 1000);
    };

    if (attempt === 0 || !nativeEl) {
      try {
        player.play().catch(() => {
          if (opIdRef.current === myOp) scheduleRetry();
        });
      } catch {
        // Pas encore prête à être lue.
        return;
      }
    } else {
      // Contourne le guard interne de Vidstack, confirmé cassé pour cette instance (voir le
      // commentaire détaillé ci-dessus) : appelle directement `.play()` sur l'élément natif.
      try {
        void nativeEl.play().catch(() => {
          if (opIdRef.current === myOp) scheduleRetry();
        });
      } catch {
        return;
      }
    }

    // Vérification différée de l'état RÉEL (voir le commentaire détaillé ci-dessus) — via
    // l'élément natif, seule source fiable une fois le désync confirmé possible ; repli sur
    // `player.paused` uniquement si l'élément natif n'a pas pu être retrouvé.
    setTimeout(() => {
      const stillPaused = getNativeMediaEl(player)?.paused ?? player.paused;
      if (opIdRef.current === myOp && stillPaused) scheduleRetry();
    }, 80);
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    // Typé en `Event` générique (plutôt que `MediaTimeUpdateEvent`) car la résolution de
    // surcharge TypeScript d'`addEventListener` sur l'instance du lecteur Vidstack ne retient
    // pas toujours la signature la plus précise pour cet évènement ; l'évènement réel reste un
    // `CustomEvent` avec `detail.currentTime`, donc on caste explicitement ici.
    function onTimeUpdate(e: Event) {
      const p = playerRef.current;
      if (!p) return;
      const currentTime = (e as CustomEvent<{ currentTime: number }>).detail.currentTime;
      setCurrentTimeMs(currentTime * 1000);
      if (stopAtSecRef.current !== null && currentTime >= stopAtSecRef.current) {
        try {
          void p.pause();
        } catch {
          // Pas encore prête à être mise en pause.
        }
        stopAtSecRef.current = null;
        setMode('idle');
      }
    }
    function onEnded() {
      stopAtSecRef.current = null;
      setMode('idle');
    }
    function onPauseEvt() {
      if (stopAtSecRef.current === null) setMode('idle');
    }

    function onCanPlay() {
      const p = playerRef.current;
      const sec = pendingSeekRef.current;
      if (!p || sec === null) return;
      pendingSeekRef.current = null;
      p.currentTime = sec;
    }

    player.addEventListener('can-play', onCanPlay);
    player.addEventListener('time-update', onTimeUpdate);
    player.addEventListener('ended', onEnded);
    player.addEventListener('pause', onPauseEvt);
    return () => {
      player.removeEventListener('can-play', onCanPlay);
      player.removeEventListener('time-update', onTimeUpdate);
      player.removeEventListener('ended', onEnded);
      player.removeEventListener('pause', onPauseEvt);
    };
  }, [attachTick]);

  const pause = useCallback(() => {
    bumpOp();
    stopAtSecRef.current = null;
    setMode('idle');
    try {
      void playerRef.current?.pause();
    } catch {
      // Pas encore prête à être mise en pause.
    }
  }, [bumpOp]);

  /** Lecture d'une plage arbitraire [startMs, endMs], s'arrête à la fin (Ajouté 16/09/2026,
   *  sur demande — généralisé depuis playSelection ci-dessous pour être réutilisable par les
   *  raccourcis de calage audio S/R/Q/W/E/D, §5.15 : lecture de la sélection actuelle, de la
   *  ligne telle qu'engagée, de 500ms avant/après ou en début/fin de sélection...). Bornes non
   *  clampées ici (le clamp — départ ≥ 0, fin après le début, etc. — reste la responsabilité de
   *  l'appelant, qui connaît le contexte : ligne suivante, durée du média...). */
  const playRange = useCallback(
    (startMs: number, endMs: number) => {
      const player = playerRef.current;
      if (!player) return;
      const myOp = bumpOp();
      const startSec = Math.max(0, startMs / 1000);
      setTime(player, startSec);
      stopAtSecRef.current = Math.max(startSec, endMs / 1000);
      setMode('selection');
      attemptPlay(player, myOp);
    },
    [bumpOp, attemptPlay, setTime],
  );

  /** Lecture du créneau de la ligne sélectionnée, avec marge de pré-roll (ms), s'arrête en fin de ligne. */
  const playSelection = useCallback(
    (line: SubtitleLine, preRollMs = 0) => {
      playRange(line.startMs - Math.max(0, preRollMs), line.endMs);
    },
    [playRange],
  );

  const playContinuous = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    const myOp = bumpOp();
    stopAtSecRef.current = null;
    setMode('continuous');
    attemptPlay(player, myOp);
  }, [bumpOp, attemptPlay]);

  /** Place la tête de lecture sans lancer la lecture (auto-placement à la sélection, §5.4). */
  const seekTo = useCallback(
    (ms: number) => {
      const player = playerRef.current;
      if (!player) return;
      setTime(player, Math.max(0, ms / 1000));
    },
    [setTime],
  );

  return {
    playerRef,
    mode,
    currentTimeMs,
    pause,
    playSelection,
    playRange,
    playContinuous,
    seekTo,
    onPlayerAttach: handlePlayerAttach,
  };
}
