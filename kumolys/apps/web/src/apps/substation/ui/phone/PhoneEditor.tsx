import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { computeCps, getCpsStatus, renumberLines } from '@kumolys/subtitle-core';
import type { SubtitleLine, SubtitleProject, TimeUnit } from '@kumolys/subtitle-core';
import { useCpsSettingsStore } from '../state/cpsSettingsStore';
import { formatMsForUnit } from '../lib/timeDisplay';
import { generateId } from '../lib/ids';
import { useT } from '../lib/i18n';
import { CollaboratorAvatars } from '../components/CollaboratorAvatars/CollaboratorAvatars';
import { usePhoneLandscape } from './usePhoneLayout';
import './phone.css';

/**
 * Substation sur téléphone (maquettes Android validées par Idriss le 07/12/2026) : vidéo et
 * forme d'onde toujours en haut, lignes en cartes, écran « Ligne N » pour éditer et caler, et
 * mode calage en paysage (vidéo à gauche, grande forme d'onde à droite, « Suivante »).
 * Les mêmes éléments (lecteur, forme d'onde, Ligne en cours) que sur ordinateur sont réutilisés :
 * seule leur disposition change, pour que le lecteur ne soit jamais recréé.
 */
interface Props {
  project: SubtitleProject | null;
  /** Lecteur vidéo (avec ses boutons [▶] ▶ ❚❚ sous l'image). */
  video: ReactNode;
  /** Forme d'onde seule. */
  waveform: ReactNode;
  /** Panneau « Ligne en cours » (champs empilés au-dessus du texte). */
  lineEditor: ReactNode;
  /** Barre de menus complète de l'éditeur, affichée par « ⋯ ». */
  menuBar: ReactNode;
  selectedLineIds: string[];
  onSelectionChange: (ids: string[]) => void;
  updateLines: (lines: SubtitleLine[]) => void;
  timeUnit: TimeUnit;
  author: string;
  canWrite: boolean;
  /** Nouvelle ligne à la position de lecture (bouton flottant). */
  onAddLineAtPlayhead: () => void;
  collaborators: { socketId: string; author: string; avatar: string | null }[];
  ownSocketId: string;
  editingByOthers: Record<string, string>;
  /** Retour à l'accueil de l'app ; absent dans le cloud (le bureau tactile a le sien). */
  onClose?: () => void;
}

const SWIPE_PX = 90;

const send = (name: string, detail?: unknown) =>
  document.dispatchEvent(new CustomEvent(name, { detail }));

export function PhoneEditor(props: Props) {
  const t = useT();
  const { project, selectedLineIds } = props;
  const [screen, setScreen] = useState<'list' | 'line'>('list');
  const [menuOpen, setMenuOpen] = useState(false);
  const landscape = usePhoneLandscape();
  const lines = project?.lines ?? [];
  const selectedId = selectedLineIds[0] ?? null;
  const current = lines.find((l) => l.id === selectedId) ?? null;

  // Ligne supprimée par quelqu'un d'autre pendant qu'on l'édite : retour à la liste.
  useEffect(() => {
    if (screen === 'line' && project && !current) setScreen('list');
  }, [screen, project, current]);

  const calage = landscape && screen === 'line';
  const title =
    screen === 'line' && current
      ? calage
        ? t('phone.calageTitle', { n: current.index })
        : t('phone.lineTitle', { n: current.index })
      : (project?.name ?? '');

  return (
    <div
      className={`ms-phone${screen === 'line' ? ' ms-phone--line' : ''}${calage ? ' ms-phone--calage' : ''}`}
    >
      <header className="ms-phone__bar">
        {screen === 'line' ? (
          <button type="button" className="ms-phone__back" onClick={() => setScreen('list')}>
            ‹ {calage ? '' : t('phone.lines')}
          </button>
        ) : props.onClose ? (
          <button
            type="button"
            className="ms-phone__back"
            aria-label={t('phone.home')}
            onClick={props.onClose}
          >
            ‹
          </button>
        ) : null}
        <h1 className="ms-phone__title">{title}</h1>
        {screen === 'line' ? (
          <>
            <button
              type="button"
              className="ms-phone__icon"
              aria-label={t('phone.undo')}
              onClick={() => send('ms:undo')}
            >
              ↶
            </button>
            <button
              type="button"
              className="ms-phone__icon"
              aria-label={t('phone.redo')}
              onClick={() => send('ms:redo')}
            >
              ↷
            </button>
          </>
        ) : (
          <CollaboratorAvatars
            collaborators={props.collaborators}
            ownSocketId={props.ownSocketId}
          />
        )}
        <button
          type="button"
          className={`ms-phone__icon${menuOpen ? ' ms-phone__icon--on' : ''}`}
          aria-label={t('phone.menu')}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          ⋯
        </button>
      </header>
      {menuOpen && <div className="ms-phone__menubar">{props.menuBar}</div>}
      <div className="ms-phone__video">{props.video}</div>
      <div className="ms-phone__wave">{props.waveform}</div>
      {screen === 'list' ? (
        <LineList {...props} onEdit={() => setScreen('line')} />
      ) : calage ? (
        <CalageButtons disabled={!props.canWrite || !current} />
      ) : (
        <div className="ms-phone__edit">
          <TimingButtons disabled={!props.canWrite || !current} />
          {current && <LineFacts line={current} project={project} timeUnit={props.timeUnit} />}
          <TagBar disabled={!props.canWrite || !current} />
          <div className="ms-phone__line-editor">{props.lineEditor}</div>
        </div>
      )}
    </div>
  );
}

/** Portrait : « Début ici » / « Fin ici » enregistrent tout de suite, comme les touches. */
function TimingButtons({ disabled }: { disabled: boolean }) {
  const t = useT();
  return (
    <div className="ms-phone__timing">
      <button
        type="button"
        className="ms-phone__big ms-phone__big--start"
        disabled={disabled}
        onClick={() => {
          send('ms:snap-start-to-video');
          send('ms:commit-timing');
        }}
      >
        ⇤ {t('phone.startHere')}
      </button>
      <button
        type="button"
        className="ms-phone__big"
        disabled={disabled}
        aria-label={t('phone.playLine')}
        title={t('phone.playLine')}
        onClick={() => send('ms:play-selection')}
      >
        [▶]
      </button>
      <button
        type="button"
        className="ms-phone__big"
        aria-label={t('phone.playOn')}
        title={t('phone.playOn')}
        onClick={() => send('ms:play-continuous')}
      >
        ▶
      </button>
      <button
        type="button"
        className="ms-phone__big ms-phone__big--end"
        disabled={disabled}
        onClick={() => {
          send('ms:snap-end-to-video');
          send('ms:commit-timing');
        }}
      >
        {t('phone.endHere')} ⇥
      </button>
    </div>
  );
}

/** Paysage : Début/Fin préparent le calage (visible sur la forme d'onde), « Suivante » l'enregistre. */
function CalageButtons({ disabled }: { disabled: boolean }) {
  const t = useT();
  return (
    <div className="ms-phone__calage">
      <button
        type="button"
        className="ms-phone__big ms-phone__big--start"
        disabled={disabled}
        onClick={() => send('ms:snap-start-to-video')}
      >
        ⇤ {t('phone.start')}
      </button>
      <button
        type="button"
        className="ms-phone__big"
        disabled={disabled}
        aria-label={t('phone.playLine')}
        onClick={() => send('ms:play-timing-selection')}
      >
        [▶]
      </button>
      <button
        type="button"
        className="ms-phone__big"
        aria-label={t('phone.playOn')}
        onClick={() => send('ms:play-continuous')}
      >
        ▶
      </button>
      <button
        type="button"
        className="ms-phone__big ms-phone__big--end"
        disabled={disabled}
        onClick={() => send('ms:snap-end-to-video')}
      >
        {t('phone.end')} ⇥
      </button>
      <button
        type="button"
        className="ms-phone__big ms-phone__big--next"
        disabled={disabled}
        onClick={() => send('ms:commit-timing-advance')}
      >
        {t('phone.next')} ›
      </button>
    </div>
  );
}

function LineFacts({
  line,
  project,
  timeUnit,
}: {
  line: SubtitleLine;
  project: SubtitleProject | null;
  timeUnit: TimeUnit;
}) {
  const t = useT();
  const cpsSettings = useCpsSettingsStore((s) => s.settings);
  const style = project?.styles.find((s) => s.id === line.styleId)?.name;
  const cps = computeCps(line.text, line.startMs, line.endMs, cpsSettings);
  const status = getCpsStatus(cps, cpsSettings);
  const duration = project
    ? formatMsForUnit(line.endMs - line.startMs, timeUnit, project.frameRate)
    : '';
  return (
    <div className="ms-phone__facts">
      {style && <span className="ms-phone__chip">{style}</span>}
      {line.actor && <span className="ms-phone__chip">{line.actor}</span>}
      <span className="ms-phone__grow" />
      <span>
        {timeUnit === 'frame' ? t('phone.frames', { n: duration }) : duration} ·{' '}
        <b className={`ms-phone__cps ms-phone__cps--${status}`}>
          {t('phone.cps', { n: cps.toFixed(1) })}
        </b>
      </span>
    </div>
  );
}

/** Balises courantes, insérées dans le texte de la ligne en cours (champ « Texte »). */
const TAGS: { label: string; open: string; close?: string }[] = [
  { label: 'G', open: '{\\b1}', close: '{\\b0}' },
  { label: 'I', open: '{\\i1}', close: '{\\i0}' },
  { label: '\\N', open: '\\N' },
  { label: '{\\an8}', open: '{\\an8}' },
  { label: '{\\fad}', open: '{\\fad(200,200)}' },
  { label: '{\\pos}', open: '{\\pos(960,540)}' },
  { label: '{\\c}', open: '{\\c&HFFFFFF&}' },
  { label: '{\\blur}', open: '{\\blur1}' },
];

function TagBar({ disabled }: { disabled: boolean }) {
  const t = useT();
  const insert = (open: string, close = '') => {
    const area = document.querySelector<HTMLTextAreaElement>('.ms-phone__line-editor textarea');
    if (!area) return;
    const { selectionStart: a, selectionEnd: b, value } = area;
    const next = value.slice(0, a) + open + value.slice(a, b) + close + value.slice(b);
    // Même chemin qu'une frappe au clavier : l'éditeur prévisualise puis enregistre à la sortie.
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(area, next);
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.focus();
    const caret = b + open.length + (close ? close.length : 0);
    area.setSelectionRange(caret, caret);
  };
  return (
    <div className="ms-phone__tags" role="toolbar" aria-label={t('phone.tags')}>
      {TAGS.map((tag) => (
        <button
          key={tag.label}
          type="button"
          disabled={disabled}
          // Garde le focus (et la sélection) dans le texte.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => insert(tag.open, tag.close)}
        >
          {tag.label}
        </button>
      ))}
    </div>
  );
}

function LineList(props: Props & { onEdit: () => void }) {
  const t = useT();
  const { project, selectedLineIds, onSelectionChange, timeUnit, editingByOthers } = props;
  const cpsSettings = useCpsSettingsStore((s) => s.settings);
  const listRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(
    () => [...(project?.lines ?? [])].sort((a, b) => a.index - b.index),
    [project?.lines],
  );
  const selected = selectedLineIds[0];

  // La ligne sélectionnée (lecture, Suivante, forme d'onde) reste visible.
  useEffect(() => {
    if (!selected) return;
    listRef.current
      ?.querySelector(`[data-line-id="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const remove = (line: SubtitleLine) => {
    if (!project) return;
    props.updateLines(renumberLines(project.lines.filter((l) => l.id !== line.id)));
  };
  const duplicate = (line: SubtitleLine) => {
    if (!project) return;
    const copy: SubtitleLine = { ...line, id: generateId(), history: [] };
    const at = project.lines.findIndex((l) => l.id === line.id);
    const next = [...project.lines];
    next.splice(at + 1, 0, copy);
    props.updateLines(renumberLines(next));
    onSelectionChange([copy.id]);
  };

  if (!project) return <div className="ms-phone__list" />;
  return (
    <div className="ms-phone__list" ref={listRef}>
      {lines.map((line) => {
        const cps = computeCps(line.text, line.startMs, line.endMs, cpsSettings);
        const status = getCpsStatus(cps, cpsSettings);
        const style = project.styles.find((s) => s.id === line.styleId)?.name;
        const who = editingByOthers[line.id];
        return (
          <SwipeCard
            key={line.id}
            line={line}
            selected={line.id === selected}
            canWrite={props.canWrite}
            onTap={() => {
              if (line.id === selected) props.onEdit();
              else onSelectionChange([line.id]);
            }}
            onDelete={() => remove(line)}
            onDuplicate={() => duplicate(line)}
          >
            <span className="ms-phone__num">{line.index}</span>
            <span className="ms-phone__card-body">
              <span className="ms-phone__meta">
                {formatMsForUnit(line.startMs, timeUnit, project.frameRate)} →{' '}
                {formatMsForUnit(line.endMs, timeUnit, project.frameRate)}
                {(line.actor || style) && (
                  <span className="ms-phone__chip">{line.actor || style}</span>
                )}
                {who && <span className="ms-phone__who">{who}</span>}
                {status !== 'ok' && (
                  <span className={`ms-phone__cps ms-phone__cps--${status}`}>
                    {t('phone.cps', { n: cps.toFixed(1) })}
                  </span>
                )}
              </span>
              <span className={`ms-phone__text${line.isComment ? ' ms-phone__text--comment' : ''}`}>
                {displayText(line.text) || ' '}
              </span>
            </span>
          </SwipeCard>
        );
      })}
      {props.canWrite && (
        <button
          type="button"
          className="ms-phone__fab"
          aria-label={t('phone.addLine')}
          title={t('phone.addLine')}
          onClick={props.onAddLineAtPlayhead}
        >
          +
        </button>
      )}
    </div>
  );
}

/** Balises repliées en « {…} », sauts de ligne ASS en vrais sauts. */
export function displayText(text: string): string {
  return text.replace(/\{[^}]*\}/g, '{…}').replace(/\\[Nn]/g, '\n');
}

/** Carte de ligne : glisser à gauche = supprimer, à droite = dupliquer. */
function SwipeCard({
  line,
  selected,
  canWrite,
  onTap,
  onDelete,
  onDuplicate,
  children,
}: {
  line: SubtitleLine;
  selected: boolean;
  canWrite: boolean;
  onTap: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; swiping: boolean } | null>(null);
  const moved = useRef(false);
  return (
    <div className="ms-phone__swipe">
      {dx !== 0 && (
        <div className={`ms-phone__swipe-bg ms-phone__swipe-bg--${dx < 0 ? 'delete' : 'dup'}`}>
          {dx < 0 ? t('phone.delete') : t('phone.duplicate')}
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        data-line-id={line.id}
        aria-pressed={selected}
        className={`ms-phone__card${selected ? ' ms-phone__card--on' : ''}`}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onPointerDown={(e) => {
          if (!canWrite || e.pointerType === 'mouse') return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, swiping: false };
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const ddx = e.clientX - s.x;
          if (!s.swiping) {
            if (Math.abs(e.clientY - s.y) > 12) {
              start.current = null;
              return;
            }
            if (Math.abs(ddx) < 12) return;
            s.swiping = true;
            moved.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          setDx(ddx);
        }}
        onPointerUp={() => {
          const s = start.current;
          start.current = null;
          if (s?.swiping) {
            if (dx <= -SWIPE_PX) onDelete();
            else if (dx >= SWIPE_PX) onDuplicate();
          }
          setDx(0);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDx(0);
        }}
        onClick={() => {
          if (moved.current) {
            moved.current = false;
            return;
          }
          onTap();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onTap();
        }}
      >
        {children}
      </div>
    </div>
  );
}
