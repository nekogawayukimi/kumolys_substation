import { apiFetch } from '../../lib/http';
import { useEffect, useRef, useState } from 'react';
import type { HistoryEntry, SubtitleLine, SubtitleProject, TimeUnit } from '@kumolys/subtitle-core';
import { generateId } from '../../lib/ids';
import { parseUnitToMs } from '../../lib/timeDisplay';
import { useAuthStore } from '../../state/authStore';
import { t, useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  selectedLineIds: string[];
  timeUnit: TimeUnit;
  author: string;
  updateLines: (lines: SubtitleLine[]) => void;
  onClose: () => void;
}

type Direction = 'forward' | 'backward';
type Affect = 'all' | 'selected' | 'onward';
type TimeScope = 'both' | 'start' | 'end';

interface RetimeOp {
  id: string;
  label: string;
  amountText: string;
  unit: TimeUnit;
  direction: Direction;
  affect: Affect;
  timeScope: TimeScope;
}

const HISTORY_STORAGE_KEY = 'ms:retime-op-history';
const HISTORY_MAX = 50;

// Persistance hybride (§9 "Historique des décalages de retiming", Ajouté 13/09/2026, étendu
// 13/09/2026 sur demande "mettre... l'Historique des décalages de retiming dans la base de
// données") — même principe que styleStorage.ts : en base (colonne `users.retime_history`)
// pour un compte connecté (local ou Nextcloud), synchronisé entre appareils ; en localStorage,
// propre à cet appareil, pour un accès anonyme (par lien seul, §5.1, sans compte), comme avant
// ce chantier.
function loadOpHistoryLocal(): RetimeOp[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOpHistoryLocal(ops: RetimeOp[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(ops));
  } catch {
    // localStorage indisponible (mode privé, quota dépassé...) : on ignore silencieusement,
    // l'historique de décalages n'est qu'un confort, pas une donnée critique.
  }
}

async function loadOpHistory(): Promise<RetimeOp[]> {
  if (!useAuthStore.getState().user) return loadOpHistoryLocal();
  try {
    const res = await apiFetch('/api/retime-history');
    if (!res.ok) return [];
    const { history } = await res.json();
    return Array.isArray(history) ? history : [];
  } catch {
    return [];
  }
}

async function saveOpHistory(ops: RetimeOp[]): Promise<void> {
  const trimmed = ops.slice(-HISTORY_MAX);
  if (!useAuthStore.getState().user) {
    saveOpHistoryLocal(trimmed);
    return;
  }
  try {
    await apiFetch('/api/retime-history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ history: trimmed }),
    });
  } catch {
    // Pas bloquant : l'état reste correct en mémoire pour la session, la prochaine
    // sauvegarde (ou un rechargement une fois le réseau revenu) retentera.
  }
}

function unitOpLabel(unit: TimeUnit): string {
  return unit === 'time' ? t('retimeModal.unitLabel.time') : t('retimeModal.unitLabel.frame');
}

function directionLabel(direction: Direction): string {
  return direction === 'forward'
    ? t('retimeModal.directionLabel.forward')
    : t('retimeModal.directionLabel.backward');
}

function timeScopeLabel(timeScope: TimeScope): string {
  return timeScope === 'both'
    ? t('retimeModal.scopeLabel.both')
    : timeScope === 'start'
      ? t('retimeModal.scopeLabel.start')
      : t('retimeModal.scopeLabel.end');
}

/**
 * Ctrl+I : « Décalage temps », repris fidèlement de la fenêtre « Shift Times » d'Aegisub
 * (voir docs/CAHIER_DES_CHARGES.md §5.8, capture de référence fournie par l'utilisateur) —
 * décalage global appliqué à toutes les lignes, aux lignes sélectionnées, ou à la sélection
 * et tout ce qui suit chronologiquement, sur le début, la fin, ou les deux à la fois.
 * Un historique des décalages déjà appliqués (persistant, `localStorage`, propre à
 * l'appareil) permet de recharger rapidement les paramètres d'un décalage précédent.
 * Remplace l'ancien modal (édition absolue par ligne / étirement proportionnel) : l'édition
 * absolue du début/fin est désormais disponible directement dans la grille (§5.6/§5.8).
 */
export function RetimeModal({
  open,
  project,
  selectedLineIds,
  timeUnit,
  author,
  updateLines,
  onClose,
}: Props) {
  const tr = useT();
  const fr = project?.frameRate;

  const [unit, setUnit] = useState<TimeUnit>(timeUnit);
  const [amountText, setAmountText] = useState('0');
  const [direction, setDirection] = useState<Direction>('forward');
  const [affect, setAffect] = useState<Affect>('selected');
  const [timeScope, setTimeScope] = useState<TimeScope>('both');
  const [history, setHistory] = useState<RetimeOp[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const historyListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setUnit(timeUnit);
    setError(null);
    setStatus(null);
    let cancelled = false;
    void loadOpHistory().then((h) => {
      if (!cancelled) setHistory(h);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    historyListRef.current?.scrollTo({ top: historyListRef.current.scrollHeight });
  }, [history.length]);

  if (!open) return null;

  if (!project || !fr) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.6)',
          display: 'grid',
          placeItems: 'center',
          zIndex: 40,
        }}
        onClick={onClose}
      >
        <div
          className="ms-panel"
          style={{ padding: 16, width: 320 }}
          onClick={(e) => e.stopPropagation()}
        >
          <h3 style={{ marginTop: 0 }}>{tr('retimeModal.title')}</h3>
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
            {tr('retimeModal.noProject')}
          </p>
          <button onClick={onClose}>{tr('retimeModal.close')}</button>
        </div>
      </div>
    );
  }

  function resolveTargetIds(op: { affect: Affect }): string[] {
    if (op.affect === 'all') return project!.lines.map((l) => l.id);
    if (selectedLineIds.length === 0) return [];
    if (op.affect === 'selected') return [...selectedLineIds];
    const selStarts = project!.lines
      .filter((l) => selectedLineIds.includes(l.id))
      .map((l) => l.startMs);
    const minStart = Math.min(...selStarts);
    return project!.lines.filter((l) => l.startMs >= minStart).map((l) => l.id);
  }

  function applyOp(op: {
    amountText: string;
    unit: TimeUnit;
    direction: Direction;
    affect: Affect;
    timeScope: TimeScope;
  }) {
    if (!fr) return;
    try {
      const magnitudeMs = parseUnitToMs(op.amountText, op.unit, fr);
      if (!Number.isFinite(magnitudeMs) || magnitudeMs < 0)
        throw new Error(tr('retimeModal.error.invalidAmount'));
      const deltaMs = op.direction === 'forward' ? magnitudeMs : -magnitudeMs;
      const targetIds = resolveTargetIds(op);
      if (targetIds.length === 0) throw new Error(tr('retimeModal.error.noLineSelected'));
      const targets = new Set(targetIds);
      const next = project.lines.map((line) => {
        if (!targets.has(line.id)) return line;
        const startMs = op.timeScope !== 'end' ? Math.max(0, line.startMs + deltaMs) : line.startMs;
        const endMs =
          op.timeScope !== 'start'
            ? Math.max(startMs + 1, line.endMs + deltaMs)
            : Math.max(line.endMs, startMs + 1);
        if (startMs === line.startMs && endMs === line.endMs) return line;
        const entry: HistoryEntry = {
          id: generateId(),
          timestamp: new Date().toISOString(),
          author,
          field: 'timing',
          before: { startMs: line.startMs, endMs: line.endMs },
          after: { startMs, endMs },
          note: tr('retimeModal.history.note', {
            amount: op.amountText,
            unit: unitOpLabel(op.unit),
            direction: directionLabel(op.direction),
            scope: timeScopeLabel(op.timeScope),
          }),
        };
        return { ...line, startMs, endMs, history: [...line.history, entry] };
      });
      updateLines(next);
      const scopeLabel =
        op.affect === 'all'
          ? tr('retimeModal.historyLabel.all')
          : op.affect === 'onward'
            ? tr('retimeModal.historyLabel.onward', { count: targetIds.length })
            : tr('retimeModal.historyLabel.selected', { count: targetIds.length });
      const label = `${project.name}, ${op.amountText} ${unitOpLabel(op.unit)} ${directionLabel(op.direction)}, ${timeScopeLabel(
        op.timeScope,
      )}, ${scopeLabel}`;
      const nextHistory: RetimeOp[] = [
        ...history,
        {
          id: generateId(),
          label,
          amountText: op.amountText,
          unit: op.unit,
          direction: op.direction,
          affect: op.affect,
          timeScope: op.timeScope,
        },
      ];
      setHistory(nextHistory);
      void saveOpHistory(nextHistory);
      setError(null);
      setStatus(tr('retimeModal.status.linesShifted', { count: targetIds.length }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus(null);
    }
  }

  function handleApply() {
    applyOp({ amountText, unit, direction, timeScope, affect });
  }

  function loadOp(op: RetimeOp) {
    setAmountText(op.amountText);
    setUnit(op.unit);
    setDirection(op.direction);
    setAffect(op.affect);
    setTimeScope(op.timeScope);
    setError(null);
    setStatus(null);
  }

  function clearHistory() {
    setHistory([]);
    void saveOpHistory([]);
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 40,
      }}
      onClick={onClose}
    >
      <div
        className="ms-panel"
        style={{
          padding: 16,
          width: 640,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 16,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ gridColumn: '1 / span 2', margin: '0 0 4px' }}>{tr('retimeModal.title')}</h3>

        <div style={{ display: 'grid', gap: 12, fontSize: 12, alignContent: 'start' }}>
          <fieldset style={{ border: '1px solid var(--ms-border)', borderRadius: 4, padding: 8 }}>
            <legend style={{ padding: '0 4px' }}>{tr('retimeModal.shiftBy.legend')}</legend>
            <div style={{ display: 'grid', gap: 6 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="radio" checked={unit === 'time'} onChange={() => setUnit('time')} />
                <span style={{ width: 52 }}>{tr('retimeModal.shiftBy.time')}</span>
                <input
                  value={unit === 'time' ? amountText : ''}
                  disabled={unit !== 'time'}
                  onChange={(e) => setAmountText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApply();
                    }
                  }}
                  placeholder="0:00:00.00"
                  style={{ flex: 1 }}
                />
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="radio" checked={unit === 'frame'} onChange={() => setUnit('frame')} />
                <span style={{ width: 52 }}>{tr('retimeModal.shiftBy.frames')}</span>
                <input
                  value={unit === 'frame' ? amountText : ''}
                  disabled={unit !== 'frame'}
                  onChange={(e) => setAmountText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApply();
                    }
                  }}
                  placeholder="0"
                  style={{ flex: 1 }}
                />
              </label>
              <div style={{ display: 'flex', gap: 16 }}>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="radio"
                    checked={direction === 'forward'}
                    onChange={() => setDirection('forward')}
                  />{' '}
                  {tr('retimeModal.direction.forward')}
                </label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="radio"
                    checked={direction === 'backward'}
                    onChange={() => setDirection('backward')}
                  />{' '}
                  {tr('retimeModal.direction.backward')}
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset style={{ border: '1px solid var(--ms-border)', borderRadius: 4, padding: 8 }}>
            <legend style={{ padding: '0 4px' }}>{tr('retimeModal.affect.legend')}</legend>
            <div style={{ display: 'grid', gap: 6 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="radio" checked={affect === 'all'} onChange={() => setAffect('all')} />{' '}
                {tr('retimeModal.affect.all')}
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="radio"
                  checked={affect === 'selected'}
                  onChange={() => setAffect('selected')}
                />{' '}
                {tr('retimeModal.affect.selected')}
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="radio"
                  checked={affect === 'onward'}
                  onChange={() => setAffect('onward')}
                />{' '}
                {tr('retimeModal.affect.onward')}
              </label>
            </div>
          </fieldset>

          <fieldset style={{ border: '1px solid var(--ms-border)', borderRadius: 4, padding: 8 }}>
            <legend style={{ padding: '0 4px' }}>{tr('retimeModal.timeScope.legend')}</legend>
            <div style={{ display: 'grid', gap: 6 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="radio"
                  checked={timeScope === 'both'}
                  onChange={() => setTimeScope('both')}
                />{' '}
                {tr('retimeModal.timeScope.both')}
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="radio"
                  checked={timeScope === 'start'}
                  onChange={() => setTimeScope('start')}
                />{' '}
                {tr('retimeModal.timeScope.start')}
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="radio"
                  checked={timeScope === 'end'}
                  onChange={() => setTimeScope('end')}
                />{' '}
                {tr('retimeModal.timeScope.end')}
              </label>
            </div>
          </fieldset>
        </div>

        <div style={{ display: 'grid', gap: 8, gridTemplateRows: 'auto 1fr auto', fontSize: 12 }}>
          <span style={{ color: 'var(--ms-text-muted)' }}>{tr('retimeModal.loadFromHistory')}</span>
          <div
            ref={historyListRef}
            style={{
              overflowY: 'auto',
              maxHeight: 220,
              minHeight: 220,
              border: '1px solid var(--ms-border)',
              borderRadius: 4,
              background: 'var(--ms-bg-panel-raised)',
            }}
          >
            {history.length === 0 ? (
              <p style={{ margin: 8, color: 'var(--ms-text-muted)' }}>
                {tr('retimeModal.noHistory')}
              </p>
            ) : (
              history.map((op) => (
                <div
                  key={op.id}
                  onClick={() => loadOp(op)}
                  className="ms-menu-dropdown__item"
                  style={{
                    padding: '4px 8px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={op.label}
                >
                  {op.label}
                </div>
              ))
            )}
          </div>
          <button onClick={clearHistory} disabled={history.length === 0}>
            {tr('retimeModal.clear')}
          </button>
        </div>

        {error && (
          <p
            style={{ gridColumn: '1 / span 2', color: 'var(--ms-error)', fontSize: 12, margin: 0 }}
          >
            {error}
          </p>
        )}
        {status && !error && (
          <p
            style={{
              gridColumn: '1 / span 2',
              color: 'var(--ms-text-muted)',
              fontSize: 12,
              margin: 0,
            }}
          >
            {status}
          </p>
        )}

        <div
          style={{
            gridColumn: '1 / span 2',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            marginTop: 4,
          }}
        >
          <button onClick={onClose}>{tr('retimeModal.cancel')}</button>
          <button onClick={handleApply}>OK</button>
        </div>
      </div>
    </div>
  );
}
