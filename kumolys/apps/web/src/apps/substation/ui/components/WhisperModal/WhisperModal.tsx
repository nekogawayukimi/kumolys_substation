import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createBlankLine,
  formatAssTime,
  type SubtitleLine,
  type SubtitleProject,
} from '@kumolys/subtitle-core';
import {
  substationHost,
  type HostWhisperEvent,
  type HostWhisperInfo,
  type HostWhisperSegment,
  type HostWhisperSource,
} from '../../../hostServices';
import { parseKumolysMedia } from '../../../waveform/media';
import { useT } from '../../lib/i18n';
import { getLanguage } from '../../lib/language';
import { useUiStore } from '../../state/uiStore';
import './WhisperModal.css';

/** Langues proposées (codes de Whisper), les plus courantes d'abord. */
const LANGUAGES = [
  'fr',
  'en',
  'ja',
  'ko',
  'zh',
  'es',
  'de',
  'it',
  'pt',
  'ru',
  'nl',
  'pl',
  'hu',
  'cs',
  'uk',
  'ar',
  'tr',
  'hi',
  'th',
  'vi',
  'id',
  'sv',
  'da',
  'no',
  'fi',
  'el',
  'he',
  'ro',
  'ca',
  'la',
];

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  /** Vidéo ou son de l'appareil chargé dans l'éditeur. */
  localMediaFile: File | null;
  /** Le média local est un son (pas une vidéo). */
  localIsAudio: boolean;
  selectedLineIds: string[];
  /** Créneau tiré sur la forme d'onde et pas encore appliqué à la ligne. */
  pendingTiming: { lineId: string; startMs: number; endMs: number } | null;
  author: string;
  importIntoProject: (patch: { lines: SubtitleLine[] }) => void;
  onClose: () => void;
}

type Job =
  | { state: 'idle' }
  | {
      state: 'running';
      model: string;
      download: number | null;
      extract: { progress: number; durationMs: number } | null;
      transcribe: Extract<HostWhisperEvent, { stage: 'transcribe' }> | null;
    }
  | { state: 'done'; count: number }
  | { state: 'stopped' }
  | { state: 'error'; message: string };

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

function size(bytes: number, locale: string): string {
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1 });
  return bytes >= 1e9 ? `${fmt(bytes / 1e9)} Go` : `${fmt(bytes / 1e6)} Mo`;
}

/**
 * Boîte à outils › Transcription (Whisper), seulement dans l'app pour ordinateur : whisper.cpp
 * tourne sur l'ordinateur, le son n'en sort jamais. Une ligne par phrase reconnue, ajoutées
 * d'un seul coup à la fin (un Ctrl+Z les retire toutes, et seulement elles en co-édition).
 */
export function WhisperModal({
  open,
  project,
  localMediaFile,
  localIsAudio,
  selectedLineIds,
  pendingTiming,
  author,
  importIntoProject,
  onClose,
}: Props) {
  const t = useT();
  const host = substationHost().whisper;
  const showToast = useUiStore((s) => s.showToast);
  const locale = getLanguage();
  const [info, setInfo] = useState<HostWhisperInfo | null>(null);
  const [model, setModel] = useState('');
  const [language, setLanguage] = useState('');
  const [toEnglish, setToEnglish] = useState(false);
  const [acceleration, setAcceleration] = useState('auto');
  const [onlyRange, setOnlyRange] = useState(false);
  const [job, setJob] = useState<Job>({ state: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const projectRef = useRef(project);
  projectRef.current = project;

  const running = job.state === 'running';

  useEffect(() => {
    if (!open || !host || running) return;
    if (job.state !== 'idle') setJob({ state: 'idle' });
    let live = true;
    void host.info().then(
      (i) => {
        if (!live) return;
        setInfo(i);
        setAcceleration(i.acceleration);
        setModel(
          (m) =>
            (i.models.some((x) => x.id === m) ? m : null) ??
            i.models.find((x) => x.recommended)?.id ??
            i.models[0]?.id ??
            '',
        );
      },
      (err: unknown) =>
        live &&
        setJob({ state: 'error', message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const kumolysMedia = parseKumolysMedia(project?.videoUrl);
  const source: { source: HostWhisperSource; label: string } | null = localMediaFile
    ? {
        source: { kind: 'file', file: localMediaFile },
        label: t(localIsAudio ? 'whisper.sourceAudio' : 'whisper.sourceVideo', {
          name: localMediaFile.name,
        }),
      }
    : kumolysMedia
      ? {
          source: { kind: 'kumolys', fileId: kumolysMedia.id, name: kumolysMedia.name },
          label: t('whisper.sourceVideo', { name: kumolysMedia.name }),
        }
      : null;

  // Partie sélectionnée : créneau tiré sur la forme d'onde, sinon lignes sélectionnées.
  const range = useMemo(() => {
    if (pendingTiming) return { startMs: pendingTiming.startMs, endMs: pendingTiming.endMs };
    const lines = (project?.lines ?? []).filter((l) => selectedLineIds.includes(l.id));
    if (lines.length === 0) return null;
    return {
      startMs: Math.min(...lines.map((l) => l.startMs)),
      endMs: Math.max(...lines.map((l) => l.endMs)),
    };
  }, [pendingTiming, project, selectedLineIds]);

  if (!host) return null;
  if (!open && !running) return null;

  const chosen = info?.models.find((m) => m.id === model);
  const styleId =
    project?.styles.find((s) => s.name === 'Default')?.id ?? project?.styles[0]?.id ?? 'Default';
  const accelerationLabel = (id: string) =>
    info?.accelerations.find((a) => a.id === id)?.label ?? id;

  function insert(segments: HostWhisperSegment[]): number {
    const lines = segments
      .filter((s) => s.text.trim() && s.endMs > s.startMs)
      .map((s) => {
        const line = createBlankLine(null, styleId, author);
        return {
          ...line,
          startMs: s.startMs,
          endMs: s.endMs,
          text: s.text.trim(),
          history: line.history.map((h) => ({ ...h, note: t('whisper.historyNote') })),
        };
      });
    if (lines.length > 0)
      importIntoProject({ lines: [...(projectRef.current?.lines ?? []), ...lines] });
    return lines.length;
  }

  async function start() {
    if (!host || !source || !model) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setJob({ state: 'running', model, download: null, extract: null, transcribe: null });
    try {
      const segments = await host.transcribe(
        {
          source: source.source,
          range: onlyRange && range ? range : undefined,
          model,
          language: language || null,
          translateToEnglish: toEnglish,
          acceleration,
        },
        (event) =>
          setJob((prev) => {
            if (prev.state !== 'running') return prev;
            if (event.stage === 'download') return { ...prev, download: event.progress };
            if (event.stage === 'extract')
              return {
                ...prev,
                extract: { progress: event.progress, durationMs: event.durationMs },
              };
            return { ...prev, transcribe: event };
          }),
        controller.signal,
      );
      const count = insert(segments);
      setJob({ state: 'done', count });
      if (!openRef.current) showToast(t('whisper.doneToast', { count }));
    } catch (err) {
      if (controller.signal.aborted) setJob({ state: 'stopped' });
      else {
        const message = err instanceof Error ? err.message : String(err);
        setJob({ state: 'error', message });
        if (!openRef.current) showToast(t('whisper.error', { error: message }));
      }
    } finally {
      abortRef.current = null;
    }
  }

  if (!open) return null;

  const languageNames = (() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' });
    } catch {
      return null;
    }
  })();
  const languageName = (code: string) => languageNames?.of(code) ?? code;

  return (
    <div className="ms-whisper__overlay" onClick={running ? undefined : onClose}>
      <div className="ms-panel ms-whisper" onClick={(e) => e.stopPropagation()}>
        <h3>{t('whisper.title')}</h3>

        {job.state === 'idle' && (
          <>
            <p className="ms-whisper__muted">{t('whisper.description')}</p>
            {!source ? (
              <p className="ms-whisper__warn">{t('whisper.noSource')}</p>
            ) : (
              <div className="ms-whisper__form">
                <span>{t('whisper.source')}</span>
                <div>
                  <div className="ms-whisper__value">{source.label}</div>
                  {range && (
                    <label className="ms-whisper__check">
                      <input
                        type="checkbox"
                        checked={onlyRange}
                        onChange={(e) => setOnlyRange(e.target.checked)}
                      />
                      {t('whisper.onlyRange', {
                        start: formatAssTime(range.startMs),
                        end: formatAssTime(range.endMs),
                      })}
                    </label>
                  )}
                </div>

                <label htmlFor="ms-whisper-model">{t('whisper.model')}</label>
                <div>
                  <select
                    id="ms-whisper-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    disabled={!info}
                  >
                    {info?.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                        {m.size > 0 ? ` · ${size(m.size, locale)}` : ''}
                        {m.recommended ? ` · ${t('whisper.recommended')}` : ''}
                      </option>
                    ))}
                  </select>
                  {chosen && !chosen.downloaded && (
                    <div className="ms-whisper__warn">
                      {t('whisper.notDownloaded', { size: size(chosen.size, locale) })}
                    </div>
                  )}
                </div>

                <label htmlFor="ms-whisper-language">{t('whisper.language')}</label>
                <div>
                  <select
                    id="ms-whisper-language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    <option value="">{t('whisper.languageAuto')}</option>
                    {LANGUAGES.map((code) => (
                      <option key={code} value={code}>
                        {languageName(code)}
                      </option>
                    ))}
                  </select>
                  <label className="ms-whisper__check">
                    <input
                      type="checkbox"
                      checked={toEnglish}
                      onChange={(e) => setToEnglish(e.target.checked)}
                    />
                    {t('whisper.toEnglish')}
                  </label>
                </div>

                <label htmlFor="ms-whisper-acceleration">{t('whisper.acceleration')}</label>
                <select
                  id="ms-whisper-acceleration"
                  value={acceleration}
                  onChange={(e) => setAcceleration(e.target.value)}
                  disabled={!info}
                >
                  {info?.accelerations.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>

                <span>{t('whisper.placement')}</span>
                <div className="ms-whisper__value">
                  {t('whisper.placementValue', {
                    style: project?.styles.find((s) => s.id === styleId)?.name ?? 'Default',
                  })}
                </div>
              </div>
            )}
            <div className="ms-whisper__actions">
              <button type="button" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="ms-whisper__primary"
                disabled={!source || !model}
                onClick={() => void start()}
              >
                {t('whisper.start')}
              </button>
            </div>
          </>
        )}

        {job.state === 'running' && (
          <>
            <ul className="ms-whisper__steps">
              {chosen && !chosen.downloaded && (
                <Step
                  done={job.extract !== null || job.transcribe !== null}
                  text={
                    job.extract !== null || job.transcribe !== null
                      ? t('whisper.downloaded', { model: job.model })
                      : t('whisper.downloading', {
                          model: job.model,
                          percent: Math.floor((job.download ?? 0) * 100),
                        })
                  }
                />
              )}
              {(job.extract || job.transcribe) && (
                <Step
                  done={job.transcribe !== null}
                  text={
                    job.transcribe
                      ? t('whisper.extracted', {
                          duration: duration(job.extract?.durationMs ?? 0),
                        })
                      : t('whisper.extracting', {
                          percent: Math.floor((job.extract?.progress ?? 0) * 100),
                        })
                  }
                />
              )}
              {job.transcribe && (
                <Step
                  done={false}
                  text={[
                    t('whisper.transcribing', {
                      acceleration: accelerationLabel(job.transcribe.acceleration),
                    }),
                    job.transcribe.language
                      ? t('whisper.detected', { language: languageName(job.transcribe.language) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              )}
              {!job.extract && !job.transcribe && (chosen?.downloaded ?? true) && (
                <Step done={false} text={t('whisper.preparing')} />
              )}
            </ul>
            {job.transcribe && (
              <>
                <div className="ms-whisper__bar">
                  <div style={{ width: `${Math.floor(job.transcribe.progress * 100)}%` }} />
                </div>
                <div className="ms-whisper__progress">
                  <span>
                    {t('whisper.progress', {
                      percent: Math.floor(job.transcribe.progress * 100),
                      position: duration((job.extract?.durationMs ?? 0) * job.transcribe.progress),
                      duration: duration(job.extract?.durationMs ?? 0),
                    })}
                    {job.transcribe.remaining !== null &&
                      ` · ${t('whisper.remaining', { time: duration(job.transcribe.remaining * 1000) })}`}
                  </span>
                  <span>{t('whisper.count', { count: job.transcribe.count })}</span>
                </div>
                {job.transcribe.last.length > 0 && (
                  <div className="ms-whisper__last">
                    {job.transcribe.last.map((s, i) => (
                      <div key={i}>
                        {formatAssTime(s.startMs)} → {formatAssTime(s.endMs)} {s.text}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <p className="ms-whisper__muted">{t('whisper.workHint')}</p>
            <div className="ms-whisper__actions">
              <button type="button" onClick={() => abortRef.current?.abort()}>
                {t('whisper.stop')}
              </button>
              <button type="button" onClick={onClose}>
                {t('whisper.hide')}
              </button>
            </div>
          </>
        )}

        {(job.state === 'done' || job.state === 'stopped' || job.state === 'error') && (
          <>
            <p className={job.state === 'error' ? 'ms-whisper__warn' : undefined}>
              {job.state === 'done'
                ? t('whisper.done', { count: job.count })
                : job.state === 'stopped'
                  ? t('whisper.stopped')
                  : t('whisper.error', { error: job.message })}
            </p>
            <div className="ms-whisper__actions">
              <button type="button" onClick={onClose}>
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Step({ done, text }: { done: boolean; text: string }) {
  return (
    <li className={done ? 'ms-whisper__step--done' : 'ms-whisper__step--now'}>
      <span aria-hidden="true">{done ? '✓' : '●'}</span> {text}
    </li>
  );
}
