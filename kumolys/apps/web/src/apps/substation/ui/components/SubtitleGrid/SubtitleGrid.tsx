import { registerGridScroll } from '../../lib/gridScroll';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GrammarIssue } from '../../lib/grammar';
import { GrammarCounts, GrammarHighlight } from '../GrammarPanel/GrammarHighlight';
import { createPortal } from 'react-dom';
import { TOOLBAR_SLOT_ID } from '../../../toolbarSlot';
import type { CSSProperties } from 'react';
import type {
  HistoryEntry,
  SubtitleLine,
  SubtitleProject,
  TextMatchOperator,
  TimeUnit,
} from '@kumolys/subtitle-core';
import {
  computeCps,
  getCpsStatus,
  filterLines,
  mergeLines,
  duplicateLine,
  renumberLines,
  parseActorTokens,
  findLinesOverlappingSelection,
} from '@kumolys/subtitle-core';
import { formatMsForUnit, parseUnitToMs } from '../../lib/timeDisplay';
import { generateId } from '../../lib/ids';
import { clampMenuPosition } from '../../lib/menuPosition';
import { useCpsSettingsStore } from '../../state/cpsSettingsStore';
import { useT } from '../../lib/i18n';
import { useUiStore } from '../../state/uiStore';
import { togglePanel } from '../../layout/EditorLayout';
import type { StringKey } from '../../lib/i18n';
import { ACTIONS_BY_ID } from '../../shortcuts/actions';
import { displayCombo } from '../../shortcuts/keys';
import { profileBindings } from '../../shortcuts/profiles';
import { keyLabels } from '../ShortcutsModal/ShortcutsModal';
import { needsCheck, usePgsStore } from '../../../tracks/pgsImport';

interface Props {
  project: SubtitleProject | null;
  selectedLineIds: string[];
  onSelectionChange: (ids: string[]) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  /** Aperçu local temps réel du texte en cours de frappe dans LineEditor (Ajouté 16/09/2026,
   *  sur demande — voir useRealtimeProject.ts `livePreviewText`) : superposé au texte de la
   *  ligne concernée uniquement pour la cellule Texte et le CPS ci-dessous, sans jamais
   *  toucher `project` lui-même. */
  livePreviewText: { lineId: string; text: string } | null;
  lockedByOthers: Record<string, string>;
  /** Kumolys : qui modifie quelle ligne en ce moment (sans verrou). */
  editingByOthers?: Record<string, string>;
  timeUnit: TimeUnit;
  author: string;
  /** Vidéo chargée : active « au temps de la vidéo » et « Scinder … l'image en cours ». */
  videoLoaded?: boolean;
  /** Détections du correcteur par ligne ; absent : panneau Correcteur fermé (pas de colonne). */
  grammarIssues?: Record<string, GrammarIssue[]> | null;
  /** Lignes affichées à l'image en cours (surlignées, maquettes
   *  captures/maquettes-surlignage-lecture) ; absent : surlignage désactivé. */
  playingLineIds?: ReadonlySet<string> | null;
  /** Lecture en cours et « Faire défiler la liste pour suivre la lecture » coché. */
  followPlayback?: boolean;
}

interface FilterRowState {
  field: 'style' | 'actor' | 'text';
  operator: TextMatchOperator;
  value: string;
}

interface ContextMenuState {
  x: number;
  y: number;
  lineId: string;
}

interface MenuEntry {
  /** Action de raccourci (shortcuts/actions.ts) : évènement envoyé et raccourci affiché. */
  id: string;
  event: string;
  detail?: unknown;
  label: StringKey;
  disabled?: boolean;
}

/** Menu du clic droit, dans l'ordre de celui d'Aegisub (grid_context). */
function contextMenuEntries(count: number, video: boolean): (MenuEntry | '-')[] {
  const e = (id: string, label: StringKey, disabled = false): MenuEntry => {
    const action = ACTIONS_BY_ID.get(id);
    return { id, event: action?.event ?? '', detail: action?.detail, label, disabled };
  };
  const one = count === 1;
  return [
    e('subtitle/insert/before', 'lineCommands.menu.insertBefore'),
    e('subtitle/insert/after', 'lineCommands.menu.insertAfter'),
    e('subtitle/insert/videotime', 'lineCommands.menu.insertVideoTime', !video),
    '-',
    e(
      'edit/line/duplicate',
      one ? 'lineCommands.menu.duplicateOne' : 'lineCommands.menu.duplicate',
    ),
    e('edit/line/split/before', 'lineCommands.menu.splitBefore', !video),
    e('edit/line/split/after', 'lineCommands.menu.splitAfter', !video),
    '-',
    e('grid/swap', 'lineCommands.menu.swap', count !== 2),
    e('edit/line/join/concatenate', 'lineCommands.menu.joinConcatenate', count < 2),
    e('edit/line/join/keep_first', 'lineCommands.menu.joinKeepFirst', count < 2),
    e('edit/line/join/as_karaoke', 'lineCommands.menu.joinKaraoke', count < 2),
    '-',
    e('time/continuous/start', 'lineCommands.menu.continuousStart'),
    e('time/continuous/end', 'lineCommands.menu.continuousEnd'),
    e('edit/line/recombine', 'lineCommands.menu.recombine', count < 2),
    '-',
    e('edit/line/cut', one ? 'lineCommands.menu.cutOne' : 'lineCommands.menu.cut'),
    e('edit/line/copy', one ? 'lineCommands.menu.copyOne' : 'lineCommands.menu.copy'),
    e('edit/line/paste', 'lineCommands.menu.paste'),
    e('edit/line/paste/over', 'lineCommands.menu.pasteOver'),
    '-',
    e('edit/line/delete', one ? 'lineCommands.menu.deleteOne' : 'lineCommands.menu.delete'),
  ];
}

interface EditingCellState {
  lineId: string;
  field: 'start' | 'end';
}

const OPERATOR_LABEL_KEYS: Record<TextMatchOperator, StringKey> = {
  contains: 'subtitleGrid.operator.contains',
  notContains: 'subtitleGrid.operator.notContains',
  equals: 'subtitleGrid.operator.equals',
  notEquals: 'subtitleGrid.operator.notEquals',
};

const FIELD_LABEL_KEYS: Record<FilterRowState['field'], StringKey> = {
  style: 'subtitleGrid.field.style',
  actor: 'subtitleGrid.field.actor',
  text: 'subtitleGrid.field.text',
};

function defaultFilters(): FilterRowState[] {
  return [
    { field: 'style', operator: 'contains', value: '' },
    { field: 'actor', operator: 'contains', value: '' },
    { field: 'text', operator: 'contains', value: '' },
  ];
}

// Couleur de fond de la cellule CPS : dégradé de rouge faible (au seuil d'avertissement)
// à rouge fort (au seuil d'erreur), puis rouge vif uni au-delà — même teinte que
// --ms-error (#e0503c = rgb(224,80,60)), en dégradant seulement son opacité.
function cpsBackground(
  cps: number,
  warningThreshold: number,
  errorThreshold: number,
): string | undefined {
  if (cps < warningThreshold) return undefined;
  if (cps >= errorThreshold) return 'rgba(224, 80, 60, 0.9)';
  const span = Math.max(errorThreshold - warningThreshold, 0.0001);
  const ratio = (cps - warningThreshold) / span;
  const alpha = 0.12 + ratio * 0.55;
  return `rgba(224, 80, 60, ${alpha.toFixed(2)})`;
}

// Fond de la ligne sélectionnée (Corrigé 13/09/2026, sur demande — l'ancien
// `var(--ms-bg-panel-raised)`, à peine plus clair que le fond de la grille, se voyait trop
// peu) : teinte bleue (--ms-accent) nettement plus marquée, même esprit que le créneau
// sélectionné de la waveform (voir .ms-waveform-block.ms-selected dans theme.css).
const SELECTED_ROW_BG = 'rgba(61, 139, 253, 0.32)';

// Fond des lignes qui chevauchent temporellement la sélection courante (Ajouté 13/09/2026,
// sur demande, §5.6) : teinte ambre (--ms-warning) légère, pour signaler sans agresser
// visuellement qu'une autre ligne est jouée en même temps qu'une ligne sélectionnée.
// N'apparaît jamais sur une ligne elle-même sélectionnée (SELECTED_ROW_BG a priorité).
const OVERLAP_ROW_BG = 'rgba(224, 167, 44, 0.16)';

// En-tête de colonnes fixé au défilement des lignes (Implémenté 12/09/2026) : `position:
// sticky` sur chaque cellule d'en-tête (nécessaire plutôt que sur <thead>/<tr> avec
// `border-collapse: collapse`), fond opaque identique au panneau pour masquer les lignes
// qui défilent dessous, `zIndex` pour rester au-dessus du contenu, et une bordure basse pour
// bien la démarquer de la première ligne visible.
const theadThStyle: CSSProperties = {
  padding: 4,
  position: 'sticky',
  top: 0,
  zIndex: 2,
  background: 'var(--ms-bg-panel)',
  borderBottom: '1px solid var(--ms-border)',
};

// Colonnes redimensionnées à leur minimum, seule la colonne Texte (theadThStyle seul, sans
// ce complément) est laissée libre d'occuper le reste de la largeur (Ajouté 13/09/2026, sur
// demande). Technique standard pour <table> en `table-layout: auto` (la valeur par défaut,
// ici implicite) : `width: '1%'` empêche le calcul de largeur du tableau de répartir l'espace
// disponible sur ces colonnes (elles ne réclament que leur largeur minimale), et
// `whiteSpace: 'nowrap'` (repris sur les <td> correspondants, pas seulement l'en-tête —
// sinon un contenu variable comme plusieurs acteurs passerait à la ligne au lieu d'élargir
// la colonne) empêche le contenu de passer à la ligne pour se faire encore plus étroit :
// la colonne s'élargit donc uniquement quand son contenu l'exige (ex : plusieurs acteurs).
const theadThFitStyle: CSSProperties = { ...theadThStyle, width: '1%', whiteSpace: 'nowrap' };

// Teinte de fond des lignes selon l'acteur : title/credits en #705583 (rgb(112,85,131)),
// sign en vert pâle (#58c778, même vert que le nom de style en surbrillance pour un calque
// non nul, voir styleNameColor), toutes deux semi-transparentes pour rester cohérentes avec
// le thème sombre. sign était auparavant en bleu (rgba(61, 139, 253, ...), même teinte que
// --ms-accent) — changé pour le vert (Corrigé 13/09/2026, sur demande) car cette même teinte
// bleue est désormais aussi celle de la ligne sélectionnée (SELECTED_ROW_BG ci-dessus),
// source de confusion entre "ligne sign" et "ligne sélectionnée".
function actorRowTint(actor: string): string | undefined {
  // Jetons title/credits/sign factorisés (13/09/2026) dans packages/shared/src/actor.ts pour être
  // réutilisés par la Boîte à outils (§5.16, corrections françaises qui ignorent title/credits).
  const tokens = parseActorTokens(actor);
  if (tokens.includes('title') || tokens.includes('credits')) return 'rgba(112, 85, 131, 0.28)';
  if (tokens.includes('sign')) return 'rgba(88, 199, 120, 0.18)';
  return undefined;
}

// Couleur du nom de style (colonne Style) selon deux attributs de la ligne (Décidé et
// implémenté 12/09/2026) : calque (layer) non nul -> vert transparent ; sinon une marge
// (gauche/droite/verticale) non nulle -> mauve transparent. Si les deux s'appliquent à la
// fois, le calque a priorité (testé en premier, dans l'ordre où la fonctionnalité a été
// demandée) — un choix arbitraire faute de règle donnée pour ce cas de cumul.
function styleNameColor(line: SubtitleLine): string | undefined {
  if (line.layer > 0) return 'rgba(88, 199, 120, 0.85)';
  if (line.marginL > 0 || line.marginR > 0 || line.marginV > 0) return 'rgba(186, 130, 214, 0.85)';
  return undefined;
}

// Filtres de sélection combinables (style / acteur / texte, contient|ne contient pas|
// correspond exactement|ne correspond pas), voir docs/CAHIER_DES_CHARGES.md §5.6.
// Clic droit sur une ligne (ou une sélection multiple) : menu contextuel §5.12 —
// ajouter avant/après, dupliquer, fusionner (garder 1ère / concaténer), supprimer.
// Double-clic sur Début/Fin : édition directe du timing sans passer par le Retiming
// (§5.8) — si la ligne éditée fait partie d'une sélection multiple, le même décalage
// est appliqué à toutes les lignes sélectionnées.
export function SubtitleGrid({
  project,
  selectedLineIds,
  onSelectionChange,
  updateLines,
  livePreviewText,
  lockedByOthers,
  editingByOthers,
  timeUnit,
  author,
  videoLoaded = false,
  grammarIssues = null,
  playingLineIds = null,
  followPlayback = false,
}: Props) {
  const t = useT();
  const pgsSession = usePgsStore((s) => s.session);
  // Raccourcis affichés dans le menu du clic droit : ceux du profil actif.
  const activeProfile = useUiStore((st) => st.activeShortcutProfile);
  const customProfiles = useUiStore((st) => st.shortcutProfiles);
  const bindings = useMemo(
    () => profileBindings(activeProfile, customProfiles),
    [activeProfile, customProfiles],
  );
  const shortcutLabel = (id: string) => {
    const combo = bindings[id]?.[0];
    return combo ? displayCombo(combo, keyLabels(t)) : '';
  };
  // Panneaux déplaçables seulement (pas sur téléphone, où la liste reste vide).
  const showAssButton = useUiStore(
    (st) => st.visiblePanels.length > 0 && !st.visiblePanels.includes('ass'),
  );
  // Seuils CPS effectifs (§9 "Compteur de caractères (CPS)", Ajouté 13/09/2026, sur demande) :
  // préréglage résolu par COMPTE (assigné par un admin, ou celui par défaut), plus une donnée
  // du projet — remplace `project.cpsSettings`, qui n'exposait de toute façon aucune UI pour
  // être modifié. Voir state/cpsSettingsStore.ts.
  const cpsSettings = useCpsSettingsStore((s) => s.settings);
  const [filters, setFilters] = useState<FilterRowState[]>(defaultFilters());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  // Position finale (recalée) du menu contextuel, connue seulement une fois sa taille
  // réelle mesurée — voir l'effet ci-dessous. Tant qu'elle n'est pas connue, le menu reste
  // invisible (`visibility: hidden`, qui préserve sa taille de mise en page contrairement à
  // `display: none`) plutôt que rendu à la position brute du clic (contextMenu.x/y), qui
  // peut déborder de la fenêtre près du bord droit ou du bas — évite tout affichage, même
  // bref, à la mauvaise position (Corrigé 16/09/2026, sur demande : « le menu est à moitié
  // visible, sa partie basse dépasse l'écran »).
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const [editingCell, setEditingCell] = useState<EditingCellState | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  // Ancre du Maj+clic (sélection de plage) — voir toggle() ci-dessous.
  const lastClickedLineIdRef = useRef<string | null>(null);
  // Défilement automatique vers la ligne sélectionnée si hors champ — voir l'effet plus bas.
  const tableWrapperRef = useRef<HTMLDivElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  useEffect(() => {
    if (!contextMenu) return;
    function onPointerDown(e: MouseEvent) {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setContextMenu(null);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  // Le menu s'ouvre d'abord à la position brute du clic (contextMenu.x/y, invisible tant
  // que non recalé, voir menuPosition ci-dessus), puis, dès que sa taille réelle est connue
  // (juste avant le rendu à l'écran, donc sans clignotement — deux rendus synchrones avant
  // peinture, garantis par useLayoutEffect), on le recale pour qu'il reste entièrement
  // visible même ouvert près du bord droit ou du bas de la fenêtre (Corrigé 12/09/2026 puis
  // 16/09/2026 — voir clampMenuPosition). Recalculé aussi au redimensionnement de la
  // fenêtre tant que le menu reste ouvert (ex. fenêtre du navigateur redimensionnée pendant
  // que le menu est affiché), pas seulement à l'ouverture.
  useLayoutEffect(() => {
    if (!contextMenu) {
      setMenuPosition(null);
      return;
    }
    // Capturé dans une const locale : TypeScript ne rétrécit pas `contextMenu` (possiblement
    // null) à l'intérieur d'une fonction déclarée dans l'effet, puisqu'elle pourrait en théorie
    // être rappelée après un changement de `contextMenu` (ex. via le listener resize
    // ci-dessous) — `current` fige la valeur non-null déjà vérifiée par le `if` au-dessus.
    const current = contextMenu;
    function recompute() {
      if (!contextMenuRef.current) return;
      const rect = contextMenuRef.current.getBoundingClientRect();
      setMenuPosition(
        clampMenuPosition(
          { left: current.x, top: current.y },
          { width: rect.width, height: rect.height },
        ),
      );
    }
    recompute();
    window.addEventListener('resize', recompute);
    return () => window.removeEventListener('resize', recompute);
  }, [contextMenu]);

  // Défilement automatique vers la ligne sélectionnée si elle n'est pas visible (Implémenté
  // 12/09/2026) — utile notamment pour la navigation clavier Flèche Haut/Bas (§5.15), qui
  // peut faire passer la sélection sur une ligne hors de la zone visible de la grille. Ne
  // défile que du minimum nécessaire pour rendre la ligne entièrement visible (ne fait rien
  // si elle l'est déjà), et tient compte de la hauteur de l'en-tête fixé (`position:
  // sticky`, §5.6) pour ne pas faire réapparaître la ligne cachée juste derrière lui.
  useLayoutEffect(() => {
    // Pas de défilement auto en sélection multiple (Corrigé 12/09/2026) : avec plusieurs
    // lignes sélectionnées (Maj+clic, Ctrl+clic, Tout sélectionner...), l'utilisateur est
    // généralement déjà en train de regarder/manipuler une zone précise de la grille —
    // faire sauter la vue vers la première ligne sélectionnée serait plus gênant qu'utile.
    if (selectedLineIds.length !== 1) return;
    const id = selectedLineIds[0];
    if (!id) return;
    const container = tableWrapperRef.current;
    const row = rowRefs.current.get(id);
    if (!container || !row) return;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const headerHeight = theadRef.current?.getBoundingClientRect().height ?? 0;
    const topBound = containerRect.top + headerHeight;
    if (rowRect.top < topBound) {
      container.scrollTop -= topBound - rowRect.top;
    } else if (rowRect.bottom > containerRect.bottom) {
      container.scrollTop += rowRect.bottom - containerRect.bottom;
    }
  }, [selectedLineIds]);

  // Suivre la lecture : la première ligne lue est ramenée dans la vue (défilement minimal,
  // sous l'en-tête fixé), seulement quand elle change et qu'elle n'est pas déjà visible.
  const firstPlayingId = useMemo(() => {
    if (!followPlayback || !playingLineIds || playingLineIds.size === 0 || !project) return null;
    return project.lines.find((l) => playingLineIds.has(l.id))?.id ?? null;
  }, [followPlayback, playingLineIds, project]);
  useLayoutEffect(() => {
    if (!firstPlayingId) return;
    const container = tableWrapperRef.current;
    const row = rowRefs.current.get(firstPlayingId);
    if (!container || !row) return;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const headerHeight = theadRef.current?.getBoundingClientRect().height ?? 0;
    const topBound = containerRect.top + headerHeight;
    if (rowRect.top < topBound) {
      container.scrollTop -= topBound - rowRect.top;
    } else if (rowRect.bottom > containerRect.bottom) {
      container.scrollTop += rowRect.bottom - containerRect.bottom;
    }
  }, [firstPlayingId]);

  // Section projet des .ass (Scroll Position) : première ligne visible, et défilement qui met
  // une ligne tout en haut (voir lib/gridScroll.ts).
  useEffect(
    () =>
      registerGridScroll(
        () => {
          const container = tableWrapperRef.current;
          if (!container) return null;
          const top =
            container.getBoundingClientRect().top +
            (theadRef.current?.getBoundingClientRect().height ?? 0);
          let best: { id: string; y: number } | null = null;
          for (const [id, row] of rowRefs.current) {
            const r = row.getBoundingClientRect();
            if (r.bottom > top + 1 && (!best || r.top < best.y)) best = { id, y: r.top };
          }
          return best?.id ?? null;
        },
        (lineId) => {
          const container = tableWrapperRef.current;
          const row = rowRefs.current.get(lineId);
          if (!container || !row) return;
          const top =
            container.getBoundingClientRect().top +
            (theadRef.current?.getBoundingClientRect().height ?? 0);
          container.scrollTop += row.getBoundingClientRect().top - top;
        },
      ),
    [],
  );

  const visibleLines = useMemo(() => {
    if (!project) return [];
    const active = filters.filter((f) => f.value.trim() !== '');
    if (active.length === 0) return project.lines;
    const resolver = (styleId: string) =>
      project.styles.find((s) => s.id === styleId)?.name ?? styleId;
    return filterLines(
      project.lines,
      active.map((f) => ({
        field: f.field,
        operator: f.operator,
        value: f.value,
        styleNameResolver: resolver,
      })),
    );
  }, [project, filters]);

  // Lignes chevauchant temporellement la sélection courante (§5.6, voir OVERLAP_ROW_BG
  // ci-dessus) — recalculé seulement quand les lignes ou la sélection changent.
  const overlappingWithSelection = useMemo(() => {
    if (!project || selectedLineIds.length === 0) return new Set<string>();
    return findLinesOverlappingSelection(project.lines, new Set(selectedLineIds));
  }, [project, selectedLineIds]);

  if (!project) {
    return (
      <div style={{ padding: 8, color: 'var(--ms-text-muted)', fontSize: 12 }}>
        {t('subtitleGrid.loading')}
      </div>
    );
  }

  /**
   * Clic sur une ligne (Implémenté 12/09/2026, voir §5.6) :
   * - clic simple : sélectionne uniquement cette ligne (remplace la sélection) ;
   * - Maj+clic : sélectionne la plage entre la dernière ligne cliquée (ancre) et celle-ci,
   *   inclusivement, dans l'ordre actuellement affiché (`visibleLines`) — façon
   *   explorateur de fichiers/tableur ;
   * - Ctrl/Cmd+clic : ajoute ou retire uniquement cette ligne de la sélection, sans toucher
   *   aux autres (comportement précédent, conservé pour ce cas).
   */
  function toggle(lineId: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) {
    if (e.shiftKey) {
      const anchorId = lastClickedLineIdRef.current ?? lineId;
      const anchorIdx = visibleLines.findIndex((l) => l.id === anchorId);
      const clickedIdx = visibleLines.findIndex((l) => l.id === lineId);
      if (anchorIdx === -1 || clickedIdx === -1) {
        onSelectionChange([lineId]);
        lastClickedLineIdRef.current = lineId;
        return;
      }
      const [from, to] =
        anchorIdx <= clickedIdx ? [anchorIdx, clickedIdx] : [clickedIdx, anchorIdx];
      onSelectionChange(visibleLines.slice(from, to + 1).map((l) => l.id));
      // L'ancre ne bouge pas : un nouveau Maj+clic recalcule toujours depuis la même origine.
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      onSelectionChange(
        selectedLineIds.includes(lineId)
          ? selectedLineIds.filter((id) => id !== lineId)
          : [...selectedLineIds, lineId],
      );
      lastClickedLineIdRef.current = lineId;
      return;
    }
    onSelectionChange([lineId]);
    lastClickedLineIdRef.current = lineId;
  }

  function updateFilter(index: number, patch: Partial<FilterRowState>) {
    setFilters((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  }

  function handleMerge(mode: 'keepFirst' | 'concatenateAll') {
    if (!project || selectedLineIds.length < 2) return;
    const selectedSet = new Set(selectedLineIds);
    const selected = project.lines.filter((l) => selectedSet.has(l.id));
    const merged = mergeLines(selected, mode, author);
    const remaining = project.lines.filter((l) => !selectedSet.has(l.id));
    const next = renumberLines([...remaining, merged]);
    updateLines(next);
    onSelectionChange([merged.id]);
  }

  function handleDuplicate() {
    if (!project || selectedLineIds.length === 0) return;
    const selectedSet = new Set(selectedLineIds);
    const result: SubtitleLine[] = [];
    const newIds: string[] = [];
    for (const line of project.lines) {
      result.push(line);
      if (selectedSet.has(line.id)) {
        const dup = duplicateLine(line, author);
        result.push(dup);
        newIds.push(dup.id);
      }
    }
    updateLines(renumberLines(result));
    onSelectionChange(newIds);
  }

  /** Supprime les lignes actuellement sélectionnées (§5.12 "supprimer la ligne / la sélection"). */
  function handleDeleteSelection() {
    if (!project || selectedLineIds.length === 0) return;
    const selectedSet = new Set(selectedLineIds);
    const remaining = project.lines.filter((l) => !selectedSet.has(l.id));
    updateLines(renumberLines(remaining));
    onSelectionChange([]);
  }

  /**
   * Édition directe du début/fin d'une ligne dans la grille, sans passer par la modale
   * Retiming. Si la ligne éditée fait partie d'une sélection multiple, le même décalage
   * (delta entre l'ancienne et la nouvelle valeur) est appliqué à toutes les lignes
   * sélectionnées plutôt qu'à la seule ligne éditée.
   */
  function commitTimeEdit(lineId: string, field: 'start' | 'end', rawValue: string) {
    setEditingCell(null);
    if (!project) return;
    const targetLine = project.lines.find((l) => l.id === lineId);
    if (!targetLine) return;
    let newMs: number;
    try {
      newMs = parseUnitToMs(rawValue, timeUnit, project.frameRate);
    } catch {
      return;
    }
    const oldMs = field === 'start' ? targetLine.startMs : targetLine.endMs;
    const deltaMs = Math.round(newMs) - oldMs;
    if (deltaMs === 0) return;
    const applyToSelection = selectedLineIds.includes(lineId) && selectedLineIds.length > 1;
    const targets = applyToSelection ? new Set(selectedLineIds) : new Set([lineId]);
    const fieldLabel =
      field === 'start' ? t('subtitleGrid.history.fieldStart') : t('subtitleGrid.history.fieldEnd');
    const noteKey = applyToSelection
      ? 'subtitleGrid.history.timeEditSelection'
      : 'subtitleGrid.history.timeEdit';
    const next = project.lines.map((l) => {
      if (!targets.has(l.id)) return l;
      const before = { startMs: l.startMs, endMs: l.endMs };
      const startMs = field === 'start' ? Math.max(0, l.startMs + deltaMs) : l.startMs;
      const endMs =
        field === 'end' ? Math.max(startMs + 1, l.endMs + deltaMs) : Math.max(l.endMs, startMs + 1);
      if (startMs === l.startMs && endMs === l.endMs) return l;
      const entry: HistoryEntry = {
        id: generateId(),
        timestamp: new Date().toISOString(),
        author,
        field: 'timing',
        before,
        after: { startMs, endMs },
        note: t(noteKey, { field: fieldLabel }),
      };
      return { ...l, startMs, endMs, history: [...l.history, entry] };
    });
    updateLines(renumberLines(next));
  }

  function openContextMenu(e: React.MouseEvent, lineId: string) {
    e.preventDefault();
    if (!selectedLineIds.includes(lineId)) {
      onSelectionChange([lineId]);
    }
    setContextMenu({ x: e.clientX, y: e.clientY, lineId });
  }

  function renderTimeCell(l: SubtitleLine, field: 'start' | 'end') {
    const isEditing = editingCell?.lineId === l.id && editingCell.field === field;
    const ms = field === 'start' ? l.startMs : l.endMs;
    if (isEditing) {
      return (
        <input
          autoFocus
          defaultValue={formatMsForUnit(ms, timeUnit, project!.frameRate)}
          style={{ width: 76, fontFamily: 'var(--ms-font-mono)' }}
          onClick={(e) => e.stopPropagation()}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => commitTimeEdit(l.id, field, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingCell(null);
            }
          }}
        />
      );
    }
    return (
      <span
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditingCell({ lineId: l.id, field });
        }}
        title={t('subtitleGrid.timeCell.title')}
      >
        {formatMsForUnit(ms, timeUnit, project!.frameRate)}
      </span>
    );
  }

  const activeFilterCount = filters.filter((f) => f.value.trim() !== '').length;
  const contextSelectionCount = contextMenu
    ? selectedLineIds.includes(contextMenu.lineId)
      ? Math.max(selectedLineIds.length, 1)
      : 1
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
      <div className="ms-grid-toolbar">
        {/* Ajouter une ligne : seul moyen d'en créer une quand le fichier est vide (le clic
            droit « Ajouter une ligne avant/après » a besoin d'une ligne existante). */}
        <button
          type="button"
          onClick={() => document.dispatchEvent(new CustomEvent('ms:insert-line'))}
        >
          {t('subtitleGrid.toolbar.addLine')}
        </button>
        <button type="button" onClick={() => setFiltersOpen((v) => !v)}>
          {t('subtitleGrid.toolbar.filters')}
          {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </button>
        {/* Bouton Panneau ASS (Substation 1.1.3) : ici, plus sur la vidéo, et seulement quand
            le panneau n'est pas déjà affiché. */}
        {showAssButton && (
          <button
            type="button"
            onClick={() => togglePanel('ass')}
            title={t('shortcuts.action.substation/panel/ass')}
          >
            {t('ass.toggleButton')}
          </button>
        )}
        <button
          type="button"
          disabled={selectedLineIds.length < 2}
          onClick={() => handleMerge('keepFirst')}
        >
          {t('subtitleGrid.toolbar.mergeKeepFirst')}
        </button>
        <button
          type="button"
          disabled={selectedLineIds.length < 2}
          onClick={() => handleMerge('concatenateAll')}
        >
          {t('subtitleGrid.toolbar.mergeConcatenate')}
        </button>
        <button type="button" disabled={selectedLineIds.length === 0} onClick={handleDuplicate}>
          {t('subtitleGrid.toolbar.duplicate')}
        </button>
        <button
          type="button"
          disabled={selectedLineIds.length === 0}
          onClick={handleDeleteSelection}
        >
          {t('subtitleGrid.toolbar.delete')}
        </button>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ms-text-muted)' }}>
          {t('subtitleGrid.toolbar.linesShown', {
            shown: visibleLines.length,
            total: project.lines.length,
          })}
        </span>
        {activeFilterCount > 0 && (
          <button type="button" onClick={() => onSelectionChange(visibleLines.map((l) => l.id))}>
            {t('subtitleGrid.toolbar.selectShown')}
          </button>
        )}
        {/* État d'enregistrement et co-éditeurs (Kumolys), voir toolbarSlot.ts. */}
        <span id={TOOLBAR_SLOT_ID} className="ms-grid-toolbar__slot" />
      </div>
      {filtersOpen && (
        <div className="ms-filter-panel">
          {filters.map((f, i) => (
            <div key={f.field} className="ms-filter-row">
              <span className="ms-filter-row__label">{t(FIELD_LABEL_KEYS[f.field])}</span>
              <select
                value={f.operator}
                onChange={(e) => updateFilter(i, { operator: e.target.value as TextMatchOperator })}
              >
                {(Object.keys(OPERATOR_LABEL_KEYS) as TextMatchOperator[]).map((op) => (
                  <option key={op} value={op}>
                    {t(OPERATOR_LABEL_KEYS[op])}
                  </option>
                ))}
              </select>
              <input
                value={f.value}
                onChange={(e) => updateFilter(i, { value: e.target.value })}
                placeholder={
                  f.field === 'style'
                    ? t('subtitleGrid.filter.placeholderStyle')
                    : f.field === 'actor'
                      ? t('subtitleGrid.filter.placeholderActor')
                      : t('subtitleGrid.filter.placeholderTerm')
                }
              />
            </div>
          ))}
          <button type="button" onClick={() => setFilters(defaultFilters())}>
            {t('subtitleGrid.filter.reset')}
          </button>
        </div>
      )}
      <div
        ref={tableWrapperRef}
        className="ms-grid-table-wrapper"
        data-ms-grid
        style={{ overflow: 'auto', flex: 1, minHeight: 0 }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead ref={theadRef}>
            <tr style={{ textAlign: 'left', color: 'var(--ms-text-muted)' }}>
              <th style={theadThFitStyle}>#</th>
              <th style={theadThFitStyle}></th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.start')}</th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.end')}</th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.style')}</th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.actor')}</th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.cps')}</th>
              <th style={theadThFitStyle}>{t('subtitleGrid.header.history')}</th>
              {grammarIssues && (
                <th style={theadThFitStyle} title={t('grammar.column.title')}>
                  {t('grammar.column')}
                </th>
              )}
              <th style={theadThStyle}>{t('subtitleGrid.header.text')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleLines.map((line) => {
              // Texte en cours de frappe dans LineEditor (Ajouté 16/09/2026, sur demande) :
              // affiché et pris en compte pour le CPS en temps réel, avant tout commit réel
              // (blur/Entrée) — superposé uniquement pour l'affichage de CETTE ligne, sans
              // jamais toucher `project`/`line` eux-mêmes (voir livePreviewText ci-dessus).
              const displayText =
                livePreviewText && livePreviewText.lineId === line.id
                  ? livePreviewText.text
                  : line.text;
              const cps = computeCps(displayText, line.startMs, line.endMs, cpsSettings);
              const status = getCpsStatus(cps, cpsSettings);
              const selected = selectedLineIds.includes(line.id);
              const overlapsSelection = !selected && overlappingWithSelection.has(line.id);
              const playing = playingLineIds?.has(line.id) ?? false;
              const styleName =
                project.styles.find((s) => s.id === line.styleId)?.name ?? line.styleId;
              const lockedBy = lockedByOthers[line.id];
              const editingBy = editingByOthers?.[line.id];
              const rowTint = actorRowTint(line.actor);
              return (
                <tr
                  key={line.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(line.id, el);
                    else rowRefs.current.delete(line.id);
                  }}
                  onClick={(e) => toggle(line.id, e)}
                  onContextMenu={(e) => openContextMenu(e, line.id)}
                  className={playing ? 'ms-row-playing' : undefined}
                  data-playing={playing || undefined}
                  title={overlapsSelection ? t('subtitleGrid.row.overlapsTitle') : undefined}
                  style={{
                    background: selected
                      ? SELECTED_ROW_BG
                      : overlapsSelection
                        ? OVERLAP_ROW_BG
                        : (rowTint ?? 'transparent'),
                    opacity: line.isComment ? 0.5 : 1,
                    cursor: 'pointer',
                  }}
                >
                  <td style={{ padding: 4, whiteSpace: 'nowrap' }}>
                    {playingLineIds && (
                      <span
                        className="ms-row-playing__mark"
                        aria-hidden="true"
                        title={playing ? t('subtitleGrid.row.playingTitle') : undefined}
                      >
                        ▶
                      </span>
                    )}
                    {line.index}
                    {needsCheck(pgsSession, line) && (
                      <span className="sst-ocrflag" title={t('grid.ocrUncertain')}>
                        OCR ?
                      </span>
                    )}
                  </td>
                  <td
                    style={{ padding: 4, whiteSpace: 'nowrap' }}
                    title={
                      lockedBy
                        ? t('subtitleGrid.row.lockedByTitle', { name: lockedBy })
                        : editingBy
                          ? t('subtitleGrid.row.editingByTitle', { name: editingBy })
                          : undefined
                    }
                    data-editing-by={editingBy}
                  >
                    {lockedBy ? '🔒' : editingBy ? '✎' : ''}
                  </td>
                  <td
                    style={{ padding: 4, fontFamily: 'var(--ms-font-mono)', whiteSpace: 'nowrap' }}
                  >
                    {renderTimeCell(line, 'start')}
                  </td>
                  <td
                    style={{ padding: 4, fontFamily: 'var(--ms-font-mono)', whiteSpace: 'nowrap' }}
                  >
                    {renderTimeCell(line, 'end')}
                  </td>
                  <td style={{ padding: 4, color: styleNameColor(line), whiteSpace: 'nowrap' }}>
                    {styleName}
                  </td>
                  <td style={{ padding: 4, whiteSpace: 'nowrap' }}>{line.actor}</td>
                  <td
                    className={`ms-cps-${status}`}
                    style={{
                      padding: 4,
                      whiteSpace: 'nowrap',
                      background: cpsBackground(
                        cps,
                        cpsSettings.cpsWarningThreshold,
                        cpsSettings.cpsErrorThreshold,
                      ),
                    }}
                  >
                    {cps.toFixed(1)}
                  </td>
                  <td
                    style={{ padding: 4, color: 'var(--ms-text-muted)', whiteSpace: 'nowrap' }}
                    title={t('subtitleGrid.row.historyCountTitle')}
                  >
                    {line.history.length}
                  </td>
                  {grammarIssues && (
                    <td style={{ padding: 4, whiteSpace: 'nowrap' }}>
                      {grammarIssues[line.id] && displayText === line.text && (
                        <GrammarCounts issues={grammarIssues[line.id]} />
                      )}
                    </td>
                  )}
                  {/* Texte tronqué sur une seule ligne avec « … » (Ajouté 11/10/2026, sur demande) :
                      `maxWidth: 0` + `overflow: hidden` + `textOverflow: ellipsis` est la technique
                      standard pour qu'une cellule de <table> (table-layout: auto) occupe l'espace
                      restant sans jamais s'élargir à son contenu ni passer à la ligne. Le texte
                      complet reste accessible au survol (title) et dans LineEditor. */}
                  <td
                    style={{
                      padding: 4,
                      maxWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={displayText}
                  >
                    {line.isComment && (
                      <span style={{ color: 'var(--ms-text-muted)' }}>[Comment] </span>
                    )}
                    {grammarIssues?.[line.id] && displayText === line.text ? (
                      <GrammarHighlight text={displayText} issues={grammarIssues[line.id]} />
                    ) : (
                      displayText
                    )}
                  </td>
                </tr>
              );
            })}
            {project.lines.length === 0 && (
              <tr>
                <td colSpan={grammarIssues ? 10 : 9} className="ms-grid-empty">
                  <span>{t('subtitleGrid.empty')}</span>{' '}
                  <button
                    type="button"
                    onClick={() => document.dispatchEvent(new CustomEvent('ms:insert-line'))}
                  >
                    {t('subtitleGrid.toolbar.addLine')}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {contextMenu &&
        createPortal(
          <div
            ref={contextMenuRef}
            className="ms-context-menu"
            role="menu"
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: menuPosition?.left ?? contextMenu.x,
              top: menuPosition?.top ?? contextMenu.y,
              visibility: menuPosition ? 'visible' : 'hidden',
            }}
          >
            {contextMenuEntries(contextSelectionCount, videoLoaded).map((entry, i) =>
              entry === '-' ? (
                <div key={`sep${i}`} className="ms-context-menu__sep" />
              ) : (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  className="ms-menu-dropdown__item"
                  disabled={entry.disabled}
                  onClick={() => {
                    setContextMenu(null);
                    const detail =
                      entry.id === 'subtitle/insert/before' || entry.id === 'subtitle/insert/after'
                        ? { ...(entry.detail as object), anchorId: contextMenu.lineId }
                        : entry.detail;
                    document.dispatchEvent(
                      detail === undefined
                        ? new CustomEvent(entry.event)
                        : new CustomEvent(entry.event, { detail }),
                    );
                  }}
                >
                  <span>{t(entry.label, { count: contextSelectionCount })}</span>
                  <span className="ms-context-menu__shortcut">{shortcutLabel(entry.id)}</span>
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
