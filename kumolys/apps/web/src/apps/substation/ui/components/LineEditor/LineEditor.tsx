import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KeyboardEvent } from 'react';
import type { HistoryEntry, SubtitleLine, SubtitleProject, TimeUnit } from '@kumolys/subtitle-core';
import { computeCps, createBlankLine, getCpsStatus, renumberLines } from '@kumolys/subtitle-core';
import { useCpsSettingsStore } from '../../state/cpsSettingsStore';
import type { LineHistoryChange } from '../../hooks/useRealtimeProject';
import { HistoryModal } from '../HistoryModal/HistoryModal';
import { formatMsForUnit, parseUnitToMs } from '../../lib/timeDisplay';
import { generateId } from '../../lib/ids';
import { clampMenuPosition } from '../../lib/menuPosition';
import { splitActorTokens } from '../../lib/actorTokens';
import { fetchCategoryActors } from '../../lib/categoryActors';
import { useT } from '../../lib/i18n';
import { useStackedLayout } from '../../hooks/useStackedLayout';
import { useGrammarActive, useLiveGrammar } from '../../hooks/useGrammar';
import { applyReplacement, lineLanguage, type GrammarIssue } from '../../lib/grammar';
import { useUiStore } from '../../state/uiStore';
import { GrammarCounts, GrammarHighlight } from '../GrammarPanel/GrammarHighlight';
import { GrammarPopover } from '../GrammarPanel/GrammarPopover';

interface Props {
  project: SubtitleProject | null;
  selectedLineIds: string[];
  onSelectionChange: (ids: string[]) => void;
  updateLine: (
    lineId: string,
    changes: Partial<SubtitleLine>,
    historyChange?: LineHistoryChange,
  ) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  /** Pousse le texte en cours de frappe (à CHAQUE frappe, pas seulement au commit) pour un
   *  aperçu temps réel dans VideoPreview (rendu JASSUB) et SubtitleGrid (cellule Texte + CPS)
   *  — voir useRealtimeProject.ts `livePreviewText`/`previewLineText` (Ajouté 16/09/2026, sur
   *  demande). N'a AUCUN effet sur `project`/l'historique/l'annulation ; le commit réel reste
   *  géré par updateLine ci-dessus, au blur ou à Entrée, inchangé. */
  previewLineText: (lineId: string, text: string) => void;
  /** Efface l'aperçu temps réel ci-dessus — appelé dès que le texte réellement commité de la
   *  ligne affichée change (son propre commit, ou un changement externe), pour que
   *  VideoPreview/SubtitleGrid retombent sur `project.lines` seul. */
  clearLivePreviewText: () => void;
  setEditingLine: (lineId: string | null) => void;
  lockedByOthers: Record<string, string>;
  timeUnit: TimeUnit;
  author: string;
}

/** Convertit une couleur hex `#RRGGBB` (input color HTML) vers le format ASS `&HBBGGRR&`. */
function hexToAssColor(hex: string): string {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `&H${b}${g}${r}&`.toUpperCase();
}

// Éditeur de ligne façon Aegisub (§5.11) : remplace l'ancien panneau latéral "Styles"
// (redondant, ses actions vivent désormais dans les menus Fichier/Édition — voir
// AppHeader). Affiché en pleine largeur uniquement quand une ligne est sélectionnée.
// Entrée (sans Maj) dans le texte valide la ligne et passe à la suivante (ordre
// chronologique), ou crée une nouvelle ligne vierge si on est en fin de fichier.
export function LineEditor({
  project,
  selectedLineIds,
  onSelectionChange,
  updateLine,
  updateLines,
  previewLineText,
  clearLivePreviewText,
  setEditingLine,
  lockedByOthers,
  timeUnit,
  author,
}: Props) {
  const t = useT();
  const { ref: rootRef } = useStackedLayout<HTMLDivElement>();
  const selectedLine = project?.lines.find((l) => l.id === selectedLineIds[0]) ?? null;
  // Zone d'édition TOUJOURS affichée quand un projet est ouvert (Corrigé 05/10/2026, sur
  // demande : « ne plus masquer la zone d'édition quand aucune ligne n'est sélectionnée, ça
  // bouge inutilement la grille des lignes ») : sans ligne sélectionnée, l'éditeur garde sa
  // hauteur normale mais s'affiche grisé et entièrement désactivé, sur une ligne factice vide —
  // auparavant il se réduisait à une simple phrase d'invite, d'où le saut de la grille à chaque
  // (dé)sélection.
  const noSelection = Boolean(project) && !selectedLine;
  const line: SubtitleLine | null =
    selectedLine ??
    (project
      ? {
          id: '',
          index: 0,
          startMs: 0,
          endMs: 0,
          styleId: project.styles[0]?.id ?? '',
          actor: '',
          layer: 0,
          marginL: 0,
          marginR: 0,
          marginV: 0,
          text: '',
          isComment: false,
          history: [],
        }
      : null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [actorMenuOpen, setActorMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Dernier texte poussé par CE composant lui-même (saisie + blur, Maj+Entrée, boutons de tags
  // \i/\b/couleur...), pour distinguer un changement "à soi" d'un changement externe (Boîte à
  // outils appliquée à la ligne en cours d'édition, autre utilisateur) dans la clé du textarea
  // ci-dessous (Corrigé 13/09/2026, sur demande — voir handleTextareaKeyDown/insertAtCursor).
  const lastOwnTextRef = useRef<string>(line?.text ?? '');
  const actorInputRef = useRef<HTMLInputElement>(null);
  const actorMenuRef = useRef<HTMLDivElement>(null);
  const actorFieldRef = useRef<HTMLSpanElement>(null);
  const [actorMenuPos, setActorMenuPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
  } | null>(null);

  // La ligne affichée dans l'éditeur est considérée "en cours d'édition" : pose le
  // verrou de précaution (§5.14) tant qu'elle reste sélectionnée, le relâche sinon.
  useEffect(() => {
    // `selectedLine` (et non `line`) : la ligne factice affichée sans sélection (id '') ne doit
    // JAMAIS poser de verrou.
    if (selectedLine) setEditingLine(selectedLine.id);
    return () => setEditingLine(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLine?.id]);

  // Resynchronise lastOwnTextRef sur le texte affiché, qu'il vienne d'un changement local
  // (déjà mis à jour de façon synchrone par commitText, donc no-op ici) ou externe (remis à
  // niveau après coup, pour qu'un futur changement local reparte d'une base à jour). Efface
  // aussi l'aperçu temps réel (Ajouté 16/09/2026) : ce texte réellement commité fait
  // désormais foi, VideoPreview/SubtitleGrid n'ont plus besoin de le superposer.
  useEffect(() => {
    lastOwnTextRef.current = line?.text ?? '';
    clearLivePreviewText();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line?.id, line?.text]);

  // Retiré (12/09/2026) : le focus automatique du champ texte à chaque changement de
  // ligne (sélection grille, avancement via Entrée, flèches Haut/Bas...) interférait avec
  // la navigation clavier Haut/Bas entre les lignes (§5.15) — une fois le focus posé dans
  // le textarea, les flèches y déplaçaient le curseur au lieu de changer de ligne. Il faut
  // désormais cliquer (ou Tab) dans le champ pour l'éditer, comme les autres champs.
  //
  // Réintroduit, mais UNIQUEMENT pour Entrée (Ajouté 14/09/2026, sur demande — « on focusera
  // le champ texte de la ligne suivante avec le curseur de saisie à la fin du texte », en
  // excluant explicitement « quand on sélectionne une ligne ou quand on parcourt les lignes
  // avec les flèches haut et bas », ce qui reproduirait le problème ci-dessus) : un ref plutôt
  // qu'un state, positionné juste avant d'avancer la sélection dans handleTextareaKeyDown (et
  // seulement là — ni la sélection en grille, ni `ms:select-prev-line`/`ms:select-next-line`
  // des flèches Haut/Bas, §5.15, ne le positionnent), consommé et réinitialisé par l'effet
  // ci-dessous dès que la ligne affichée change.
  const focusNextTextRef = useRef(false);
  useEffect(() => {
    if (!focusNextTextRef.current) return;
    focusNextTextRef.current = false;
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus();
    const end = ta.value.length;
    ta.selectionStart = ta.selectionEnd = end;
  }, [line?.id]);

  useEffect(() => {
    if (!actorMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (actorMenuRef.current && !actorMenuRef.current.contains(e.target as Node)) {
        setActorMenuOpen(false);
      }
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setActorMenuOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [actorMenuOpen]);

  // Le menu déroulant des acteurs est téléporté dans <body> (voir le rendu plus bas via
  // createPortal) et positionné en `fixed` à partir de la position réelle du champ, avec
  // sa propre classe CSS indépendante des menus Fichier/Édition (`.ms-actor-dropdown`,
  // Corrigé 12/09/2026). Auparavant il vivait dans le flux normal, `position: absolute`,
  // à l'intérieur du panneau `.ms-panel` de l'éditeur de ligne — or `.ms-panel` a
  // `overflow: hidden`, donc dès que la liste dépassait la hauteur du panneau elle était
  // purement et simplement rognée, sans possibilité de défiler, même avec `overflow-y:
  // auto` posé sur le menu lui-même (un `max-height` + `overflow-y` sur un enfant ne sert
  // à rien si un ancêtre le découpe avant). Le `createPortal` + `position: fixed`
  // contourne ce découpage quel que soit le conteneur parent.
  useEffect(() => {
    if (!actorMenuOpen) return;
    function updatePos() {
      const el = actorFieldRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setActorMenuPos({ top: rect.bottom, left: rect.left, minWidth: Math.max(160, rect.width) });
    }
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [actorMenuOpen]);

  // Une fois le menu monté (donc sa taille réelle connue), on le recale pour qu'il reste
  // entièrement visible même ouvert près du bord droit ou du bas de la fenêtre (Corrigé
  // 12/09/2026 — voir clampMenuPosition, partagé avec le menu contextuel de la grille).
  // Mutation directe du style DOM (plutôt qu'un state) : `actorMenuPos` reste la position
  // "ancrée au champ" recalculée au resize/scroll ci-dessus, ce recalage n'est qu'un
  // ajustement final avant peinture, sans provoquer de nouveau rendu ni de boucle.
  useLayoutEffect(() => {
    if (!actorMenuOpen || !actorMenuPos || !actorMenuRef.current) return;
    const rect = actorMenuRef.current.getBoundingClientRect();
    const { left, top } = clampMenuPosition(
      { left: actorMenuPos.left, top: actorMenuPos.top },
      { width: rect.width, height: rect.height },
    );
    actorMenuRef.current.style.left = `${left}px`;
    actorMenuRef.current.style.top = `${top}px`;
  }, [actorMenuOpen, actorMenuPos]);

  // Tous les acteurs déjà utilisés dans le projet (un champ acteur peut contenir
  // plusieurs acteurs joints par ";", ex. "Rubuna;Ai" — voir toggleActorToken ci-dessous).
  const knownActors = useMemo(() => {
    if (!project) return [];
    const set = new Set<string>();
    for (const l of project.lines) {
      for (const token of splitActorTokens(l.actor)) set.add(token);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [project]);

  // Acteurs des AUTRES projets rangés dans la même catégorie que celui-ci (§9, Ajouté
  // 28/09/2026, sur demande : « pouvoir réutiliser les acteurs des séries qu'on a mis dans
  // la même catégorie de projet de son compte ») — voir `lib/categoryActors.ts`. Chargés de
  // façon asynchrone (un aller-retour réseau par projet sœur) au montage et à chaque
  // changement de projet ; `cancelled` évite d'écraser un résultat plus récent si le
  // shareToken change avant la fin d'une requête précédente encore en vol.
  const [categoryActors, setCategoryActors] = useState<string[]>([]);
  useEffect(() => {
    if (!project) {
      setCategoryActors([]);
      return;
    }
    let cancelled = false;
    void fetchCategoryActors(project.shareToken).then((actors) => {
      if (!cancelled) setCategoryActors(actors);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- repris tel quel de Moetomo
  }, [project?.shareToken]);

  // Union des acteurs du fichier courant ET de la catégorie, dédoublonnée sans tenir compte
  // de la casse (en gardant la casse du fichier courant en priorité en cas de doublon) —
  // utilisée à la fois pour le menu déroulant "▾" (les acteurs de la catégorie y sont donc
  // proposables au même titre que ceux déjà dans ce fichier) et pour la suggestion
  // d'auto-complétion Tab ci-dessous (§9, Ajouté 28/09/2026).
  const allSuggestableActors = useMemo(() => {
    const byLower = new Map<string, string>();
    for (const a of knownActors) byLower.set(a.toLowerCase(), a);
    for (const a of categoryActors) {
      if (!byLower.has(a.toLowerCase())) byLower.set(a.toLowerCase(), a);
    }
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [knownActors, categoryActors]);

  // Garde-fou anti-boucle pour l'auto-complétion Tab (voir handleActorInput/handleActorKeyDown
  // ci-dessous) : posé à `true` juste avant un Retour arrière/Suppr, il fait ignorer l'appel à
  // handleActorInput qui suit immédiatement (déclenché par la suppression elle-même), pour ne
  // pas réafficher aussitôt la même suggestion et rendre la touche pratiquement inopérante.
  const actorSkipSuggestRef = useRef(false);
  // CPS de la ligne en cours, mis à jour pendant la frappe (comme dans la grille).
  const cpsSettings = useCpsSettingsStore((s) => s.settings);
  const [typing, setTyping] = useState<{ lineId: string; text: string } | null>(null);
  // Correcteur (panneau « Correcteur » affiché) : soulignés sous le champ de texte, bulle au
  // clic et menu au clic droit sur un souligné (maquettes 1 et 3 du 09/12/2026).
  const grammarActive = useGrammarActive();
  const grammarLive = useUiStore((s) => s.grammarSettings.live);
  const grammarTypography = useUiStore((s) => s.grammarSettings.typography);
  const shownText = typing && line && typing.lineId === line.id ? typing.text : (line?.text ?? '');
  const grammarIssues = useLiveGrammar(
    project,
    selectedLine?.id ?? '',
    shownText,
    grammarActive && grammarLive && Boolean(selectedLine),
  );
  const [grammarPop, setGrammarPop] = useState<{
    issue: GrammarIssue;
    x: number;
    y: number;
    mode: 'bubble' | 'menu';
  } | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    const bd = backdropRef.current;
    if (!ta || !bd) return;
    const cs = getComputedStyle(ta);
    bd.style.fontSize = cs.fontSize;
    bd.style.lineHeight = cs.lineHeight;
    bd.style.letterSpacing = cs.letterSpacing;
    bd.style.padding = cs.padding;
    bd.scrollTop = ta.scrollTop;
  });

  if (!line) {
    return (
      <div style={{ padding: 8, color: 'var(--ms-text-muted)', fontSize: 12 }}>
        {t('lineEditor.selectPrompt')}
      </div>
    );
  }
  if (!project) return null;

  const lockedBy = lockedByOthers[line.id];
  const disabled = noSelection || Boolean(lockedBy);
  const currentLine: SubtitleLine = line;
  const grammarOn = grammarActive && grammarLive && !noSelection;
  const grammarLanguage = project ? lineLanguage(project, currentLine) : null;
  const grammarLanguageLabel = grammarLanguage
    ? t(`grammar.lang.${grammarLanguage}`)
    : t('grammar.settings.styleNoCheck');

  /** Détection sous la position `caret` du texte (ou sous le pointeur, pour le clic droit). */
  function grammarIssueAt(clientX: number, clientY: number, caret: number): GrammarIssue | null {
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      const idx = (el as HTMLElement).dataset?.grIssue;
      if (idx !== undefined) return grammarIssues[Number(idx)] ?? null;
    }
    return grammarIssues.find((i) => caret >= i.start && caret <= i.end) ?? null;
  }
  function openGrammarBubble(e: React.MouseEvent<HTMLTextAreaElement>) {
    if (e.button !== 0) return;
    const ta = e.currentTarget;
    if (ta.selectionStart !== ta.selectionEnd) return;
    const issue = grammarIssueAt(e.clientX, e.clientY, ta.selectionStart);
    if (issue) setGrammarPop({ issue, x: e.clientX, y: e.clientY + 14, mode: 'bubble' });
  }
  function openGrammarMenu(e: React.MouseEvent<HTMLTextAreaElement>) {
    const issue = grammarIssueAt(e.clientX, e.clientY, e.currentTarget.selectionStart);
    if (!issue) return;
    e.preventDefault();
    e.stopPropagation();
    setGrammarPop({ issue, x: e.clientX, y: e.clientY, mode: 'menu' });
  }
  function replaceGrammarIssue(replacement: string) {
    const ta = textareaRef.current;
    if (!ta || !grammarPop || disabled) return;
    const next = applyReplacement(ta.value, grammarPop.issue, replacement, grammarTypography);
    ta.value = next;
    setTyping({ lineId: currentLine.id, text: next });
    commitText(next);
  }
  function editCommand(command: 'cut' | 'copy' | 'paste') {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus();
    if (command === 'paste') {
      void navigator.clipboard
        ?.readText()
        .then((text) => document.execCommand('insertText', false, text))
        .catch(() => undefined);
      return;
    }
    document.execCommand(command);
  }
  const fr = project.frameRate;
  const lineCps = computeCps(
    typing?.lineId === line.id ? typing.text : line.text,
    line.startMs,
    line.endMs,
    cpsSettings,
  );
  // Case « Commentaire » cochée quand TOUTES les lignes sélectionnées sont en commentaire
  // (multi-sélection, 05/10/2026) — avec une seule ligne, identique à `line.isComment`.
  const commentAllChecked = project.lines
    .filter((l) => selectedLineIds.includes(l.id))
    .every((l) => l.isComment);

  function commitText(value: string) {
    // Mis à jour de façon synchrone, avant l'appel réseau (potentiellement asynchrone) à
    // updateLine : c'est ce qui permet à la clé du textarea (plus bas) de reconnaître ce
    // changement comme "à soi" dès le rendu suivant, sans attendre la réponse du serveur.
    lastOwnTextRef.current = value;
    if (value !== currentLine.text) {
      updateLine(
        currentLine.id,
        { text: value },
        { field: 'text', before: currentLine.text, after: value },
      );
    }
  }
  /** Modifie l'acteur — propagé à TOUTES les lignes actuellement sélectionnées quand
   * plusieurs le sont (Implémenté 12/09/2026), pas seulement à la ligne "primaire". */
  function commitActor(value: string) {
    if (selectedLineIds.length > 1) {
      const targets = new Set(selectedLineIds);
      const next = project!.lines.map((l) => {
        if (!targets.has(l.id) || l.actor === value) return l;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'actor',
          before: l.actor,
          after: value,
          note: t('lineEditor.history.actorMultiEdit'),
        };
        return { ...l, actor: value, history: [...l.history, entry] };
      });
      updateLines(next);
      return;
    }
    if (value !== currentLine.actor) {
      updateLine(
        currentLine.id,
        { actor: value },
        { field: 'actor', before: currentLine.actor, after: value },
      );
    }
  }
  /** Modifie l'effet ASS (champ Effect), comme l'acteur : sur toutes les lignes sélectionnées.
   *  Les virgules sont retirées (séparateur des champs ASS). */
  function commitEffect(raw: string) {
    const value = raw.replace(/,/g, '').trim();
    const current = (l: SubtitleLine) => l.effect ?? '';
    const patch = (l: SubtitleLine): SubtitleLine => {
      const next = { ...l };
      if (value) next.effect = value;
      else delete next.effect;
      return next;
    };
    if (selectedLineIds.length > 1) {
      const targets = new Set(selectedLineIds);
      const next = project!.lines.map((l) => {
        if (!targets.has(l.id) || current(l) === value) return l;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'effect',
          before: current(l),
          after: value,
        };
        return { ...patch(l), history: [...l.history, entry] };
      });
      updateLines(next);
      return;
    }
    if (value !== current(currentLine)) {
      updateLine(
        currentLine.id,
        { effect: value || undefined },
        { field: 'effect', before: current(currentLine), after: value },
      );
    }
  }
  function commitLayer(value: number) {
    if (value !== currentLine.layer) {
      updateLine(
        currentLine.id,
        { layer: value },
        { field: 'layer', before: currentLine.layer, after: value },
      );
    }
  }
  function commitMargins(marginL: number, marginR: number, marginV: number) {
    if (
      marginL !== currentLine.marginL ||
      marginR !== currentLine.marginR ||
      marginV !== currentLine.marginV
    ) {
      updateLine(
        currentLine.id,
        { marginL, marginR, marginV },
        {
          field: 'margins',
          before: {
            marginL: currentLine.marginL,
            marginR: currentLine.marginR,
            marginV: currentLine.marginV,
          },
          after: { marginL, marginR, marginV },
        },
      );
    }
  }
  function commitStyle(styleId: string) {
    if (styleId !== currentLine.styleId) {
      const before =
        project?.styles.find((s) => s.id === currentLine.styleId)?.name ?? currentLine.styleId;
      const after = project?.styles.find((s) => s.id === styleId)?.name ?? styleId;
      updateLine(currentLine.id, { styleId }, { field: 'style', before, after });
    }
  }
  /** Met en commentaire (ou retire du commentaire) TOUTES les lignes actuellement sélectionnées
   * quand plusieurs le sont (Corrigé 05/10/2026, sur demande : « lorsqu'on sélectionne plusieurs
   * lignes, on doit pouvoir les mettre en commentaire en cochant la case commentaire,
   * actuellement une seule ligne se met en commentaire ») — même principe que `commitActor`
   * ci-dessus : une seule mise à jour groupée (`updateLines`), une entrée d'historique par ligne
   * réellement modifiée. */
  function commitComment(value: boolean) {
    if (selectedLineIds.length > 1) {
      const targets = new Set(selectedLineIds);
      const next = project!.lines.map((l) => {
        if (!targets.has(l.id) || l.isComment === value) return l;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'comment',
          before: l.isComment,
          after: value,
          note: value ? t('lineEditor.history.commentOn') : t('lineEditor.history.commentOff'),
        };
        return { ...l, isComment: value, history: [...l.history, entry] };
      });
      updateLines(next);
      return;
    }
    updateLine(
      currentLine.id,
      { isComment: value },
      {
        field: 'comment',
        before: currentLine.isComment,
        after: value,
        note: value ? t('lineEditor.history.commentOn') : t('lineEditor.history.commentOff'),
      },
    );
  }

  // --- Début / Fin / Durée de la ligne primaire (Implémenté 12/09/2026) --------------
  // Remplace les boutons \pos/\fs/\fade/\r de la barre d'outils (redondants avec la saisie
  // manuelle des tags dans le texte) par des champs de timing directs, dans l'unité active
  // (temps ou frame) — un raccourci de plus, en complément de l'édition inline de la grille
  // et du décalage global Ctrl+I (§5.8).

  function commitStartField(text: string) {
    try {
      const startMs = Math.max(0, Math.round(parseUnitToMs(text, timeUnit, fr)));
      const endMs = Math.max(currentLine.endMs, startMs + 1);
      if (startMs === currentLine.startMs && endMs === currentLine.endMs) return;
      updateLine(
        currentLine.id,
        { startMs, endMs },
        {
          field: 'timing',
          before: { startMs: currentLine.startMs, endMs: currentLine.endMs },
          after: { startMs, endMs },
          note: t('lineEditor.history.startChanged'),
        },
      );
    } catch {
      // Saisie invalide : ignorée silencieusement (validée à nouveau au prochain blur).
    }
  }
  function commitEndField(text: string) {
    try {
      const raw = Math.round(parseUnitToMs(text, timeUnit, fr));
      const endMs = Math.max(currentLine.startMs + 1, raw);
      if (endMs === currentLine.endMs) return;
      updateLine(
        currentLine.id,
        { endMs },
        {
          field: 'timing',
          before: { startMs: currentLine.startMs, endMs: currentLine.endMs },
          after: { startMs: currentLine.startMs, endMs },
          note: t('lineEditor.history.endChanged'),
        },
      );
    } catch {
      // idem
    }
  }
  function commitDurationField(text: string) {
    try {
      const raw = Math.round(parseUnitToMs(text, timeUnit, fr));
      const durationMs = Math.max(1, raw);
      const endMs = currentLine.startMs + durationMs;
      if (endMs === currentLine.endMs) return;
      updateLine(
        currentLine.id,
        { endMs },
        {
          field: 'timing',
          before: { startMs: currentLine.startMs, endMs: currentLine.endMs },
          after: { startMs: currentLine.startMs, endMs },
          note: t('lineEditor.history.durationChanged'),
        },
      );
    } catch {
      // idem
    }
  }
  function blurOnEnter(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

  /** Coche/décoche un acteur existant dans le champ (multi-acteurs, ex. "acteur1;acteur2"). */
  function toggleActorToken(token: string) {
    const input = actorInputRef.current;
    if (!input || disabled) return;
    const current = splitActorTokens(input.value);
    const idx = current.indexOf(token);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(token);
    const next = current.join(';');
    input.value = next;
    commitActor(next);
  }

  /** Accepte la suggestion actuellement en surbrillance (voir handleActorInput) en collapsant
   *  la sélection en fin de champ — le texte suggéré reste, seule la sélection disparaît. */
  function applyActorSuggestion(input: HTMLInputElement) {
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }

  /** Auto-complétion façon barre d'adresse du champ Acteur (§9, Ajouté 28/09/2026, sur demande :
   *  « lorsqu'on saisie un acteur dans le champ acteur, s'il est déjà existant dans le fichier
   *  ou la catégorie, le suggérer et pouvoir l'autocompléter avec la touche tab »). Ne propose
   *  une suggestion que pour le DERNIER segment du champ multi-acteurs (après le ";" le plus à
   *  droite), et seulement quand le curseur est en fin de champ — une frappe au milieu du texte
   *  (correction d'un acteur précédent dans la liste) ne déclenche jamais de suggestion, pour ne
   *  pas gêner l'édition. Le premier acteur connu (fichier + catégorie, voir
   *  `allSuggestableActors`) dont le nom commence par ce qui vient d'être tapé — hors
   *  correspondance exacte et hors acteurs déjà présents dans le champ — est ajouté à la suite
   *  et SÉLECTIONNÉ (`setSelectionRange`), comme le texte suggéré d'une barre d'adresse : Tab
   *  (voir handleActorKeyDown) l'accepte en collapsant la sélection, continuer à taper le
   *  remplace normalement, aucune touche n'est nécessaire pour le refuser. */
  function handleActorInput(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    if (actorSkipSuggestRef.current) {
      actorSkipSuggestRef.current = false;
      return;
    }
    const value = input.value;
    const cursorPos = input.selectionStart ?? value.length;
    if (cursorPos !== value.length) return;
    const lastSemi = value.lastIndexOf(';');
    const prefix = value.slice(lastSemi + 1);
    const trimmedPrefix = prefix.trimStart();
    if (!trimmedPrefix) return;
    const lowerPrefix = trimmedPrefix.toLowerCase();
    const existingTokens = new Set(
      splitActorTokens(value.slice(0, lastSemi + 1)).map((t) => t.toLowerCase()),
    );
    const match = allSuggestableActors.find(
      (a) =>
        a.toLowerCase().startsWith(lowerPrefix) &&
        a.toLowerCase() !== lowerPrefix &&
        !existingTokens.has(a.toLowerCase()),
    );
    if (!match) return;
    const leadingSpace = prefix.slice(0, prefix.length - trimmedPrefix.length);
    const typedLength = value.length;
    const nextValue = value.slice(0, lastSemi + 1) + leadingSpace + match;
    input.value = nextValue;
    input.setSelectionRange(typedLength, nextValue.length);
  }

  function handleActorKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    if (e.key === 'Tab' && input.selectionStart !== input.selectionEnd) {
      e.preventDefault();
      applyActorSuggestion(input);
      return;
    }
    // Corrigé (28/09/2026, sur demande : « quand on est focus sur le champ acteur et qu'on
    // appuie sur entrée, on passe à la ligne de sous-titrage suivante ») : Entrée est
    // volontairement réservée à la validation du TEXTE (voir handleTextareaKeyDown ci-dessous,
    // et le commentaire équivalent dans useKeyboardShortcuts.ts) — jamais aux autres champs de
    // LineEditor, comme le fait déjà `blurOnEnter` pour Calque/Début/Fin/Durée. Même traitement
    // ici : valide (blur -> commitActor) sans jamais changer la ligne sélectionnée, quelle
    // qu'en soit la cause exacte côté navigateur.
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      actorSkipSuggestRef.current = true;
    }
  }

  /** Maj+Entrée : insère un retour à la ligne ASS (\N) à la position du curseur, sans valider
   * ni changer de ligne (Ajouté 13/09/2026, sur demande). Entrée seule (sans Maj) : valide le
   * texte et passe à la ligne chronologiquement suivante, ou en crée une nouvelle en fin de
   * fichier (comportement Aegisub). */
  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && e.shiftKey) {
      if (disabled) return;
      e.preventDefault();
      insertAtCursor('\\N');
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey || disabled || !project) return;
    e.preventDefault();
    commitText(e.currentTarget.value);
    // Demande le focus automatique (+ curseur en fin de texte) du champ texte de la ligne
    // suivante, consommé par l'effet sur `focusNextTextRef` ci-dessus — propre à cet
    // avancement par Entrée (voir le commentaire à sa déclaration).
    focusNextTextRef.current = true;
    const ordered = [...project.lines].sort((a, b) => a.startMs - b.startMs);
    const idx = ordered.findIndex((l) => l.id === currentLine.id);
    const next = idx >= 0 ? ordered[idx + 1] : undefined;
    if (next) {
      onSelectionChange([next.id]);
    } else {
      const blank = createBlankLine(
        currentLine,
        project.styles[0]?.id ?? currentLine.styleId,
        author,
        'after',
      );
      updateLines(renumberLines([...project.lines, blank]));
      onSelectionChange([blank.id]);
    }
  }

  // --- Aide à l'insertion de tags override ASS (§5.10) -------------------------------

  /** Bloc `{...}` (sans accolade imbriquée, comme partout ailleurs dans ce format) dans lequel
   *  `pos` tombe, ou `null` s'il n'y en a aucun à cette position — les deux bornes ( juste avant
   *  `{` ou juste après `}` ) comptent comme "dans" le bloc, une limite volontairement généreuse
   *  et plus naturelle pour l'utilisateur qu'une limite strictement à l'intérieur des accolades.
   *  Utilisé par `toggleOrInsertOverrideTag` ci-dessous. */
  function findEnclosingTagBlock(
    value: string,
    pos: number,
  ): { start: number; end: number; inner: string } | null {
    const re = /\{[^{}]*\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(value))) {
      const start = m.index;
      const end = start + m[0].length;
      if (pos >= start && pos <= end) return { start, end, inner: m[0].slice(1, -1) };
      if (start > pos) break; // blocs rencontrés par position croissante : inutile de continuer.
    }
    return null;
  }

  /** Gras/Italique (§5.10, Corrigé 21/09/2026, sur demande : « les boutons gras et italique ne
   *  doivent mettre qu'une ouverture là où le curseur de saisie est, si le curseur de saisie est
   *  dans la balise, appuyer sur le bouton aura pour effet un toggle i0 et i1 ou b0 et b1 de la
   *  valeur de la balise selon le bouton ») — remplace l'ancien `wrapSelection` (enrobait le
   *  texte sélectionné d'un tag ouvrant ET fermant, ex. `{\b1}texte{\b0}`), désormais dédié à
   *  ces deux seuls boutons et donc directement remplacé par celui-ci, plus fidèle à l'usage
   *  réel d'Aegisub (les tags ASS sont des BASCULES d'état, pas des paires ouvrante/fermante à la
   *  HTML — un utilisateur avancé les alterne lui-même au fil du texte). Deux cas, selon la
   *  position du curseur (`selectionStart` — un éventuel texte sélectionné n'est jamais effacé,
   *  seul son DÉBUT sert de point de référence, le texte repoussé après la balise insérée/le
   *  bloc modifié) :
   *  1. Le curseur est DANS un bloc `{...}` existant (voir `findEnclosingTagBlock`) :
   *     - s'il contient déjà un tag `\b0`/`\b1` (bouton Gras) ou `\i0`/`\i1` (bouton
   *       Italique), sa valeur est BASCULÉE en place (0 → 1 ou 1 → 0) — ni le bloc, ni le reste
   *       du texte, ne sont autrement modifiés.
   *     - sinon (le bloc existe mais ne porte pas encore ce tag précis, ex. `{\i1}` et bouton
   *       Gras cliqué), le tag `\b1`/`\i1` est simplement AJOUTÉ à ce même bloc plutôt que d'en
   *       créer un second juste à côté (`{\i1\b1}` plutôt que `{\i1}{\b1}`, un ASS
   *       équivalent mais plus propre — "là où le curseur de saisie est" décrit ici le bloc déjà
   *       présent à cette position, pas nécessairement une paire d'accolades toute neuve).
   *  2. Le curseur n'est dans AUCUN bloc `{...}` : une simple balise ouvrante (`{\b1}` ou
   *     `{\i1}`, jamais de balise fermante) est insérée à sa position — plus de "wrap", voir
   *     ci-dessus.
   *  Le regex de détection (`\\bTAG([01])\\b`, avec `\b` final = limite de mot) exige que le
   *  chiffre suivant `\b`/`\i` soit exactement 0 ou 1 SEUL (pas suivi d'un autre chiffre) — ne
   *  confond donc jamais ce tag avec un autre commençant par les mêmes lettres (`\bord2`,
   *  `\blur5`, `\iclip(...)`...) ni avec un poids de gras étendu (`\b700`), qui tombent tous
   *  dans la branche "ajout au bloc" ci-dessus plutôt que d'être bascul��s à tort. */
  function toggleOrInsertOverrideTag(tagChar: 'b' | 'i') {
    const ta = textareaRef.current;
    if (!ta || disabled) return;
    const value = ta.value;
    // Texte sélectionné (Corrigé 05/10/2026, sur demande : « le bouton italique n'ajoute qu'une
    // balise, mais lorsqu'on sélectionne un texte dans le champ de saisie, il doit mettre la
    // balise de début et de fin ») : entoure la sélection de `{\i1}…{\i0}` (idem `\b` pour le
    // bouton Gras, même fonction) plutôt que d'insérer seulement l'ouverture au début de la
    // sélection. Prioritaire sur la bascule d'un bloc `{...}` existant ci-dessous, qui ne
    // concerne que le curseur seul. Curseur replacé juste après la balise de fin, pour qu'un
    // second clic ne ré-entoure pas (et n'empile pas) les mêmes balises autour du texte.
    if (ta.selectionStart !== ta.selectionEnd) {
      const selStart = ta.selectionStart;
      const selEnd = ta.selectionEnd;
      const open = `{\\${tagChar}1}`;
      const close = `{\\${tagChar}0}`;
      const next =
        value.slice(0, selStart) +
        open +
        value.slice(selStart, selEnd) +
        close +
        value.slice(selEnd);
      ta.value = next;
      ta.selectionStart = ta.selectionEnd = selEnd + open.length + close.length;
      ta.focus();
      commitText(next);
      return;
    }
    const pos = ta.selectionStart;
    const block = findEnclosingTagBlock(value, pos);
    const tagRe = new RegExp(`\\\\${tagChar}([01])\\b`);

    if (block) {
      const match = block.inner.match(tagRe);
      if (match) {
        const nextVal = match[1] === '1' ? '0' : '1';
        const newInner = block.inner.replace(tagRe, `\\${tagChar}${nextVal}`);
        const next = value.slice(0, block.start) + '{' + newInner + '}' + value.slice(block.end);
        ta.value = next;
        // Remplacement d'un seul chiffre par un seul chiffre : la position du curseur reste
        // valide telle quelle, inutile de la recalculer.
        ta.selectionStart = ta.selectionEnd = pos;
        ta.focus();
        commitText(next);
        return;
      }
      const newInner = `${block.inner}\\${tagChar}1`;
      const next = value.slice(0, block.start) + '{' + newInner + '}' + value.slice(block.end);
      const newBlockEnd = block.start + 1 + newInner.length + 1;
      ta.value = next;
      ta.selectionStart = ta.selectionEnd = newBlockEnd;
      ta.focus();
      commitText(next);
      return;
    }

    const openTag = `{\\${tagChar}1}`;
    const next = value.slice(0, pos) + openTag + value.slice(pos);
    ta.value = next;
    ta.selectionStart = ta.selectionEnd = pos + openTag.length;
    ta.focus();
    commitText(next);
  }

  /** Insère un fragment à la position du curseur (ou remplace la sélection). */
  function insertAtCursor(snippet: string) {
    const ta = textareaRef.current;
    if (!ta || disabled) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const value = ta.value;
    const next = value.slice(0, start) + snippet + value.slice(end);
    ta.value = next;
    const cursorPos = start + snippet.length;
    ta.selectionStart = ta.selectionEnd = cursorPos;
    ta.focus();
    commitText(next);
  }

  function preventBlur(e: React.MouseEvent) {
    e.preventDefault();
  }

  function handleColor(e: React.ChangeEvent<HTMLInputElement>) {
    insertAtCursor(`{\\c${hexToAssColor(e.target.value)}}`);
  }

  const selectedActorTokens = new Set(splitActorTokens(currentLine.actor));
  // Champs non contrôlés (defaultValue + remount via key, voir plus bas) : la clé inclut
  // `timeUnit` en plus de `line.id` (corrigé 12/09/2026) pour forcer le remount — donc le
  // réaffichage avec la valeur reformatée — quand on bascule temps/frame sans changer de
  // ligne ; sans ça, React ne réévalue jamais `defaultValue` sur un input déjà monté.
  const timeFieldPlaceholder =
    timeUnit === 'time'
      ? t('lineEditor.timing.placeholderTime')
      : t('lineEditor.timing.placeholderFrames');

  const textField = (
    <textarea
      // La clé inclut line.text (Corrigé 13/09/2026, sur demande) : sans ça, un champ non
      // contrôlé (defaultValue) ne se remet pas à jour quand le texte change de l'extérieur
      // (boîte à outils appliquée à la ligne actuellement ouverte dans l'éditeur), React ne
      // réévaluant jamais defaultValue sur un champ déjà monté — même principe que
      // l'inclusion de timeUnit dans la clé des champs Début/Fin/Durée ci-dessus.
      // Correction (13/09/2026, même jour) : inclure line.text tel quel forçait aussi un
      // remount après un changement "à soi" (Maj+Entrée -> \N, boutons de tags, saisie+Tab),
      // ce qui perdait le focus et la position du curseur pourtant fraîchement posés par
      // insertAtCursor/toggleOrInsertOverrideTag. La clé ne varie donc plus que pour un changement dont
      // l'origine n'est PAS ce composant (voir lastOwnTextRef ci-dessus) : "own" tant que le
      // texte affiché correspond au dernier texte poussé localement, sinon le texte lui-même
      // (donc une vraie remise à jour, avec perte de focus assumée, uniquement pour un
      // changement réellement externe).
      key={`${line.id}-text-${line.text === lastOwnTextRef.current ? 'own' : line.text}`}
      ref={textareaRef}
      defaultValue={line.text}
      disabled={disabled}
      placeholder={noSelection ? t('lineEditor.selectPrompt') : undefined}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        flex: 1,
        minHeight: 64,
        background: 'var(--ms-bg-panel-raised)',
        color: 'var(--ms-text)',
        border: '1px solid var(--ms-border)',
        borderRadius: 4,
        padding: 6,
        fontFamily: 'var(--ms-font-mono)',
        resize: 'none',
      }}
      onChange={(e) => {
        setTyping({ lineId: currentLine.id, text: e.target.value });
        previewLineText(currentLine.id, e.target.value);
      }}
      onBlur={(e) => commitText(e.target.value)}
      onKeyDown={handleTextareaKeyDown}
      onScroll={(e) => {
        if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
      }}
      onMouseUp={grammarOn ? openGrammarBubble : undefined}
      onContextMenu={grammarOn ? openGrammarMenu : undefined}
    />
  );

  return (
    <div
      ref={rootRef}
      style={{
        padding: 8,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        height: '100%',
        boxSizing: 'border-box',
        opacity: noSelection ? 0.55 : 1,
      }}
      title={noSelection ? t('lineEditor.selectPrompt') : undefined}
    >
      {lockedBy && (
        <div className="ms-lock-banner">{t('lineEditor.lockBanner', { name: lockedBy })}</div>
      )}
      {/* Disposition de Ligne en cours (Substation 1.1.3, Kumolys 1.0.8, maquette validée par
          Yukimi) : 1re ligne Calque, durées et marges, avec Commentaire et Historique à droite ;
          2e ligne Gras, Italique, Couleur, Alignement, Style, Acteur, Effet et CPS ; le texte en
          dessous, sur toute la largeur. */}
      <div
        className="ms-grid-toolbar ms-line-editor__row"
        title={t('lineEditor.timing.groupTitle')}
      >
        <input
          key={`${line.id}-layer`}
          type="number"
          defaultValue={line.layer}
          disabled={disabled}
          style={{ width: 48 }}
          onBlur={(e) => commitLayer(Number(e.target.value) || 0)}
          title={t('lineEditor.layer.title')}
          aria-label={t('lineEditor.layer.title')}
        />
        <input
          key={`${line.id}-start-${timeUnit}`}
          defaultValue={formatMsForUnit(line.startMs, timeUnit, fr)}
          disabled={disabled}
          placeholder={timeFieldPlaceholder}
          style={{ width: 76 }}
          onBlur={(e) => commitStartField(e.target.value)}
          onKeyDown={blurOnEnter}
          title={t('lineEditor.timing.startTitle', { placeholder: timeFieldPlaceholder })}
          aria-label={t('lineEditor.timing.start')}
        />
        <input
          key={`${line.id}-end-${timeUnit}`}
          defaultValue={formatMsForUnit(line.endMs, timeUnit, fr)}
          disabled={disabled}
          placeholder={timeFieldPlaceholder}
          style={{ width: 76 }}
          onBlur={(e) => commitEndField(e.target.value)}
          onKeyDown={blurOnEnter}
          title={t('lineEditor.timing.endTitle', { placeholder: timeFieldPlaceholder })}
          aria-label={t('lineEditor.timing.end')}
        />
        <input
          key={`${line.id}-duration-${timeUnit}`}
          defaultValue={formatMsForUnit(line.endMs - line.startMs, timeUnit, fr)}
          disabled={disabled}
          placeholder={timeFieldPlaceholder}
          style={{ width: 76 }}
          onBlur={(e) => commitDurationField(e.target.value)}
          onKeyDown={blurOnEnter}
          title={t('lineEditor.timing.durationTitle', { placeholder: timeFieldPlaceholder })}
          aria-label={t('lineEditor.timing.duration')}
        />
        <MarginFields
          key={`${line.id}-margins`}
          line={line}
          disabled={disabled}
          onCommit={commitMargins}
        />
        <label style={{ marginLeft: 'auto', whiteSpace: 'nowrap', fontSize: 12 }}>
          <input
            key={`${selectedLineIds.join(',')}-comment-${commentAllChecked}`}
            type="checkbox"
            defaultChecked={commentAllChecked}
            disabled={disabled}
            onChange={(e) => commitComment(e.target.checked)}
          />{' '}
          {t('lineEditor.comment.label')}
        </label>
        <button type="button" disabled={noSelection} onClick={() => setHistoryOpen(true)}>
          {t('lineEditor.historyButton', { count: line.history.length })}
        </button>
      </div>
      <div
        className="ms-grid-toolbar ms-line-editor-toolbar ms-line-editor__row"
        title={t('lineEditor.tagsGroupTitle')}
      >
        <button
          type="button"
          disabled={disabled}
          onMouseDown={preventBlur}
          onClick={() => toggleOrInsertOverrideTag('b')}
        >
          <strong>G</strong>
        </button>
        <button
          type="button"
          disabled={disabled}
          onMouseDown={preventBlur}
          onClick={() => toggleOrInsertOverrideTag('i')}
        >
          <em>I</em>
        </button>
        <label
          style={{ display: 'flex', alignItems: 'center', gap: 4 }}
          title={t('lineEditor.colorTitle')}
        >
          🎨
          <input
            type="color"
            disabled={disabled}
            defaultValue="#ffffff"
            onChange={handleColor}
            style={{ width: 24, height: 20, padding: 0, border: 'none' }}
          />
        </label>
        <select
          defaultValue=""
          disabled={disabled}
          onChange={(e) => {
            if (e.target.value) insertAtCursor(`{\\an${e.target.value}}`);
            e.target.value = '';
          }}
          title={t('lineEditor.alignment.title')}
        >
          <option value="" disabled>
            {t('lineEditor.alignment.placeholder')}
          </option>
          <option value="7">{t('lineEditor.alignment.opt7')}</option>
          <option value="8">{t('lineEditor.alignment.opt8')}</option>
          <option value="9">{t('lineEditor.alignment.opt9')}</option>
          <option value="4">{t('lineEditor.alignment.opt4')}</option>
          <option value="5">{t('lineEditor.alignment.opt5')}</option>
          <option value="6">{t('lineEditor.alignment.opt6')}</option>
          <option value="1">{t('lineEditor.alignment.opt1')}</option>
          <option value="2">{t('lineEditor.alignment.opt2')}</option>
          <option value="3">{t('lineEditor.alignment.opt3')}</option>
        </select>
        {/* Style, Acteur, Effet et CPS à droite de la rangée (retouche de Yukimi, 08/12/2026). */}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {/* Champ CONTRÔLÉ (Corrigé 14/09/2026, sur demande — « lorsqu'on change l'ordre des
            styles dans le gestionnaire, ne pas mettre un autre style dans le champ des styles de
            la ligne »), contrairement aux autres champs de cet éditeur (volontairement non
            contrôlés, voir les commentaires plus haut sur `defaultValue`/`key`) : ce champ
            n'affiche jamais qu'une référence par IDENTIFIANT vers `project.styles` (jamais par
            position), mais un `<select>` non contrôlé avec `defaultValue` ne capture cette valeur
            initiale QU'AU MONTAGE — un changement de PROPS ultérieur (ici, le simple
            réordonnancement de `project.styles` depuis le Gestionnaire de styles, §5.9, qui ne
            change pourtant aucun `id`) ne le remet jamais à jour de façon fiable tant que la
            ligne réaffichée reste la même (`key` inchangée). En rendant `value` directement
            piloté par `line.styleId`, la sélection affichée reste exacte quel que soit l'ordre
            des `<option>`, sans dépendre d'aucune astuce de remontage. */}
          <select
            value={line.styleId}
            disabled={disabled}
            onChange={(e) => commitStyle(e.target.value)}
            title={t('lineEditor.style.title')}
            aria-label={t('lineEditor.style.title')}
          >
            {project?.styles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <span
            ref={actorFieldRef}
            style={{ position: 'relative', display: 'inline-flex', gap: 2 }}
          >
            <input
              key={`${line.id}-actor`}
              ref={actorInputRef}
              defaultValue={line.actor}
              disabled={disabled}
              placeholder={t('lineEditor.actor.placeholder')}
              style={{ width: 110 }}
              onChange={handleActorInput}
              onKeyDown={handleActorKeyDown}
              onBlur={(e) => commitActor(e.target.value)}
              title={
                selectedLineIds.length > 1
                  ? t('lineEditor.actor.titleMulti', { count: selectedLineIds.length })
                  : t('lineEditor.actor.title')
              }
              aria-label={t('lineEditor.actor.title')}
            />
            <button
              type="button"
              disabled={disabled || allSuggestableActors.length === 0}
              onClick={() => setActorMenuOpen((v) => !v)}
              title={t('lineEditor.actor.chooseExisting')}
              style={{ padding: '0 4px' }}
            >
              ▾
            </button>
            {actorMenuOpen &&
              actorMenuPos &&
              createPortal(
                <div
                  ref={actorMenuRef}
                  className="ms-actor-dropdown"
                  style={{
                    top: actorMenuPos.top,
                    left: actorMenuPos.left,
                    minWidth: actorMenuPos.minWidth,
                  }}
                >
                  {allSuggestableActors.map((token) => (
                    <label
                      key={token}
                      className="ms-menu-dropdown__item"
                      style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedActorTokens.has(token)}
                        onChange={() => toggleActorToken(token)}
                      />
                      {token}
                    </label>
                  ))}
                </div>,
                document.body,
              )}
          </span>
          <input
            key={`${line.id}-effect`}
            defaultValue={line.effect ?? ''}
            disabled={disabled}
            placeholder={t('lineEditor.effect.placeholder')}
            list="ms-line-effects"
            style={{ width: 110 }}
            onBlur={(e) => commitEffect(e.target.value)}
            onKeyDown={blurOnEnter}
            title={t('lineEditor.effect.title')}
            aria-label={t('lineEditor.effect.title')}
          />
          <datalist id="ms-line-effects">
            <option value="Karaoke" />
            <option value="Banner;" />
            <option value="Scroll up;" />
            <option value="Scroll down;" />
          </datalist>
          <span
            className={`ms-cps-${getCpsStatus(lineCps, cpsSettings)}`}
            title={t('lineEditor.cps.title')}
            style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
          >
            {t('lineEditor.cps.value', { cps: lineCps.toFixed(1) })}
          </span>
        </span>
      </div>
      {grammarOn && (
        <div className="ms-gr-linebar">
          <span className="ms-gr-chip is-on" style={{ cursor: 'default' }}>
            ABC ✓ {t('grammar.lineBar', { language: grammarLanguageLabel })}
          </span>
          <span className="ms-gr-linebar__grow" />
          {grammarIssues.length > 0 && (
            <span>
              {t('grammar.lineBar.count', { count: grammarIssues.length })}{' '}
              <GrammarCounts issues={grammarIssues} />
            </span>
          )}
          <span>{t('grammar.lineBar.next')}</span>
        </div>
      )}
      {grammarOn ? (
        <div className="ms-gr-field">
          <div ref={backdropRef} className="ms-gr-backdrop" aria-hidden="true">
            <GrammarHighlight text={shownText} issues={grammarIssues} />
            {'\u200b'}
          </div>
          {textField}
        </div>
      ) : (
        textField
      )}
      {grammarPop && selectedLine && (
        <GrammarPopover
          issue={grammarPop.issue}
          lineId={selectedLine.id}
          x={grammarPop.x}
          y={grammarPop.y}
          mode={grammarPop.mode}
          onReplace={replaceGrammarIssue}
          onClose={() => setGrammarPop(null)}
          extra={
            grammarPop.mode === 'menu'
              ? [
                  {
                    label: t('grammar.menu.cut'),
                    shortcut: 'Ctrl+X',
                    onSelect: () => editCommand('cut'),
                  },
                  {
                    label: t('grammar.menu.copy'),
                    shortcut: 'Ctrl+C',
                    onSelect: () => editCommand('copy'),
                  },
                  {
                    label: t('grammar.menu.paste'),
                    shortcut: 'Ctrl+V',
                    onSelect: () => editCommand('paste'),
                  },
                ]
              : undefined
          }
        />
      )}
      <HistoryModal open={historyOpen} line={line} onClose={() => setHistoryOpen(false)} />
    </div>
  );
}

function MarginFields({
  line,
  disabled,
  onCommit,
}: {
  line: SubtitleLine;
  disabled: boolean;
  onCommit: (marginL: number, marginR: number, marginV: number) => void;
}) {
  const t = useT();
  const [l, setL] = useState(line.marginL);
  const [r, setR] = useState(line.marginR);
  const [v, setV] = useState(line.marginV);

  function commit(nextL: number, nextR: number, nextV: number) {
    onCommit(nextL, nextR, nextV);
  }

  return (
    <>
      <input
        type="number"
        value={l}
        disabled={disabled}
        style={{ width: 48 }}
        onChange={(e) => setL(Number(e.target.value) || 0)}
        onBlur={() => commit(l, r, v)}
        title={t('lineEditor.margins.left')}
        aria-label={t('lineEditor.margins.left')}
      />
      <input
        type="number"
        value={r}
        disabled={disabled}
        style={{ width: 48 }}
        onChange={(e) => setR(Number(e.target.value) || 0)}
        onBlur={() => commit(l, r, v)}
        title={t('lineEditor.margins.right')}
        aria-label={t('lineEditor.margins.right')}
      />
      <input
        type="number"
        value={v}
        disabled={disabled}
        style={{ width: 48 }}
        onChange={(e) => setV(Number(e.target.value) || 0)}
        onBlur={() => commit(l, r, v)}
        title={t('lineEditor.margins.vertical')}
        aria-label={t('lineEditor.margins.vertical')}
      />
    </>
  );
}
