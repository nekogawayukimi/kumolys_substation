import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { composePgsCue, type PgsCue } from '@kumolys/subtitle-formats';
import { useT } from '../../../i18n';
import { substationHost, type HostOcrInfo } from '../hostServices';
import {
  canOcrPgs,
  loadPgs,
  loadPgsOptions,
  ocrLanguageFor,
  pgsOcrLines,
  pgsPrefix,
  pgsTimingLines,
  savePgsOptions,
  UNCERTAIN_BELOW,
  type PgsOptions,
  type PgsRequest,
} from './pgsImport';
import { trackLanguage, type PgsLine } from './tracks';
import './tracks.css';

/** Image d'un sous-titre PGS (sur un damier : fond transparent). */
export function PgsImage({ cue, className }: { cue: PgsCue; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const img = composePgsCue(cue);
    c.width = Math.max(1, img.width);
    c.height = Math.max(1, img.height);
    const ctx = c.getContext('2d');
    if (!ctx || img.width === 0) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
  }, [cue]);
  return (
    <div className={`sst-pgsimg ${className ?? ''}`}>
      <canvas ref={canvas} />
    </div>
  );
}

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${h}:${two(m)}:${two(s % 60)}.${two(Math.floor((ms % 1000) / 10))}`;
}

export interface PgsBatch {
  lines: PgsLine[];
  /** Sous-titre d'origine de chaque ligne. */
  cues: number[];
  confidence: (number | null)[];
}

interface Props {
  req: PgsRequest;
  /** Libellé de la source (« Piste n° 5 · Japonais — Phare_E05.mkv »). */
  label: string;
  /** Lance l'OCR sans attendre (réglage « Lancer l'OCR tout de suite »). */
  autoStart?: boolean;
  /** Sous-titres lus : la fenêtre les garde pour le panneau « Image d'origine ». */
  onCues: (cues: PgsCue[], options: PgsOptions) => void;
  /** Lignes prêtes (par lots pendant l'OCR). */
  onLines: (batch: PgsBatch) => void;
  onClose: () => void;
}

/** « Sous-titres en images (PGS) » : options, puis OCR ou seulement les temps. */
export function PgsDialog({ req, label, autoStart, onCues, onLines, onClose }: Props) {
  const { t, locale } = useT();
  const [cues, setCues] = useState<PgsCue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<PgsOptions>(loadPgsOptions);
  const [info, setInfo] = useState<HostOcrInfo | null>(null);
  const [running, setRunning] = useState<{
    done: number;
    uncertain: number;
    last: { cue: number; text: string; confidence: number } | null;
    startedAt: number;
    /** Heure de la dernière image lue (pour estimer le temps restant). */
    at: number;
  } | null>(null);
  const [hidden, setHidden] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const started = useRef(false);
  const ocr = canOcrPgs();

  useEffect(() => {
    const a = new AbortController();
    loadPgs(req, a.signal).then(
      (c) => setCues(c),
      (err: unknown) => {
        if (!a.signal.aborted)
          setError(
            t('Lecture du PGS impossible : {error}', {
              error: err instanceof Error ? err.message : String(err),
            }),
          );
      },
    );
    return () => a.abort();
  }, [req, t]);

  useEffect(() => {
    if (!ocr) return;
    let alive = true;
    void substationHost()
      .ocr?.info()
      .then((i) => {
        if (!alive) return;
        setInfo(i);
        setOptions((o) => ({
          ...o,
          lang: ocrLanguageFor(req.language ?? '', i.languages, o.lang),
        }));
      });
    return () => {
      alive = false;
    };
  }, [ocr, req.language]);

  useEffect(() => () => abort.current?.abort(), []);

  function timingOnly() {
    if (!cues) return;
    savePgsOptions(options);
    onCues(cues, options);
    const r = pgsTimingLines(cues, options);
    onLines({ lines: r.lines, cues: cues.map((_, i) => i), confidence: r.confidence });
    onClose();
  }

  async function readText() {
    if (!cues || !info) return;
    savePgsOptions(options);
    onCues(cues, options);
    const a = new AbortController();
    abort.current = a;
    const state = { done: 0, uncertain: 0 };
    setRunning({ ...state, last: null, startedAt: Date.now(), at: Date.now() });
    // Les lignes rejoignent le fichier par lots de 16, au fil de la lecture.
    let pending: PgsBatch = { lines: [], cues: [], confidence: [] };
    const flush = () => {
      if (pending.lines.length) onLines(pending);
      pending = { lines: [], cues: [], confidence: [] };
    };
    try {
      await pgsOcrLines(
        cues,
        options,
        info.acceleration,
        (i, text, confidence) => {
          state.done = i + 1;
          if (confidence < UNCERTAIN_BELOW) state.uncertain++;
          setRunning((r) =>
            r ? { ...r, ...state, last: { cue: i, text, confidence }, at: Date.now() } : r,
          );
          const cue = cues[i];
          pending.lines.push({
            startMs: cue.startMs,
            endMs: cue.endMs,
            text: pgsPrefix(cue, options) + text,
          });
          pending.cues.push(i);
          pending.confidence.push(confidence);
          if (pending.lines.length >= 16) flush();
        },
        a.signal,
      );
      flush();
      onClose();
    } catch (err) {
      // Arrêt : les lignes déjà lues restent dans le fichier.
      flush();
      setRunning(null);
      setHidden(false);
      if (!(err instanceof DOMException && err.name === 'AbortError'))
        setError(
          t('OCR impossible : {error}', {
            error: err instanceof Error ? err.message : String(err),
          }),
        );
    }
  }

  // Réglage « Lancer l'OCR tout de suite » : dès que tout est prêt.
  useEffect(() => {
    if (!autoStart || started.current || !cues || !info) return;
    started.current = true;
    void readText();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, cues, info]);

  if (hidden && running)
    return createPortal(
      <div className="sst-toast" role="status">
        <b>
          {t('Lecture du texte (OCR) · {done} / {total} images', {
            done: running.done,
            total: cues?.length ?? 0,
          })}
        </b>
        <span className="sst-bar">
          <i style={{ width: `${cues?.length ? (running.done / cues.length) * 100 : 0}%` }} />
        </span>
        <div className="sst-toast-actions">
          <button type="button" onClick={() => setHidden(false)}>
            {t('Afficher')}
          </button>
          <button type="button" onClick={() => abort.current?.abort()}>
            {t('Arrêter')}
          </button>
        </div>
      </div>,
      document.body,
    );

  const languages = info
    ? Object.entries(info.languages).sort((a, b) => a[1].localeCompare(b[1]))
    : [];
  const langName = (bcp: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' }).of(bcp) ?? bcp;
    } catch {
      return bcp;
    }
  };
  const trackLang = trackLanguage({ language: req.language });
  const elapsed = running ? (running.at - running.startedAt) / 1000 : 0;
  const remaining =
    running && cues && running.done > 0
      ? Math.round((elapsed / running.done) * (cues.length - running.done))
      : null;
  const width = cues?.[0]?.screenWidth;
  const height = cues?.[0]?.screenHeight;

  return createPortal(
    <div
      className="sst-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}
    >
      <div className="sst-dialog" role="dialog" aria-modal="true">
        {running && cues ? (
          <>
            <h2>
              {t('Lecture du texte (OCR) · {done} / {total} images', {
                done: running.done,
                total: cues.length,
              })}
            </h2>
            <p className="sst-sub">
              {label}
              {remaining !== null
                ? ` · ${t('environ {m} min {s} s restantes', {
                    m: Math.floor(remaining / 60),
                    s: remaining % 60,
                  })}`
                : ''}
            </p>
            {running.last && (
              <div className="sst-ocr-now">
                <PgsImage cue={cues[running.last.cue]} />
                <div className="sst-ocr-text">
                  {running.last.text.split('\\N').map((l, i) => (
                    <div key={i}>{l}</div>
                  ))}
                  <small
                    className={running.last.confidence < UNCERTAIN_BELOW ? 'sst-warn' : 'sst-ok'}
                  >
                    {t('sûr à {p} %', { p: Math.round(running.last.confidence * 100) })}
                  </small>
                </div>
              </div>
            )}
            <span className="sst-bar sst-bar--wide">
              <i style={{ width: `${(running.done / cues.length) * 100}%` }} />
            </span>
            <p className="sst-muted">
              {t('{n} lignes lues · {u} peu sûres', { n: running.done, u: running.uncertain })}
            </p>
            <div className="sst-foot">
              <span className="sst-muted">
                {t('Les lignes arrivent dans le fichier au fur et à mesure.')}
              </span>
              <button type="button" onClick={() => abort.current?.abort()}>
                {t('Arrêter')}
              </button>
              <button type="button" onClick={() => setHidden(true)}>
                {t('Continuer en arrière-plan')}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{t('Sous-titres en images (PGS)')}</h2>
            <p className="sst-sub">
              {label}
              {cues
                ? ` · ${t('{n} images', { n: cues.length })}${width ? ` · ${width}×${height}` : ''}`
                : ''}
            </p>
            {error && (
              <p className="sst-error" role="alert">
                {error}
              </p>
            )}
            {!cues && !error && <p className="sst-muted">{t('Lecture du PGS…')}</p>}
            {cues && cues.length === 0 && (
              <p className="sst-muted">{t('Ce PGS ne contient aucun sous-titre.')}</p>
            )}
            {cues && cues.length > 0 && (
              <div className="sst-thumbs">
                {cues.slice(0, 3).map((c, i) => (
                  <figure key={i}>
                    <PgsImage cue={c} />
                    <figcaption>
                      {t('image {n}', { n: i + 1 })} · {clock(c.startMs)}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {ocr && info && (
              <div className="sst-field">
                <span>{t('Langue du texte')}</span>
                <select
                  value={options.lang}
                  onChange={(e) => setOptions({ ...options, lang: e.target.value })}
                >
                  {languages.map(([code, bcp]) => (
                    <option key={code} value={code}>
                      {langName(bcp)}
                      {trackLang && bcp.split('-')[0] === trackLang ? ` (${t('de la piste')})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <label className="sst-field sst-field--check">
              <span>{t('Position')}</span>
              <span>
                <input
                  type="checkbox"
                  checked={options.keepTop}
                  onChange={(e) => setOptions({ ...options, keepTop: e.target.checked })}
                />
                {t('Garder en haut les sous-titres placés en haut de l’image ({\\an8})')}
              </span>
            </label>
            {ocr && (
              <>
                <label className="sst-field sst-field--check">
                  <span>{t('Couleurs')}</span>
                  <span>
                    <input
                      type="checkbox"
                      checked={options.keepColor}
                      onChange={(e) => setOptions({ ...options, keepColor: e.target.checked })}
                    />
                    {t('Garder la couleur du texte quand elle n’est pas blanche')}
                  </span>
                </label>
                <label className="sst-field sst-field--check">
                  <span>{t('Lignes peu sûres')}</span>
                  <span>
                    <input
                      type="checkbox"
                      checked={options.flagUncertain}
                      onChange={(e) => setOptions({ ...options, flagUncertain: e.target.checked })}
                    />
                    {t('Marquer « OCR ? » les lignes dont la lecture est peu sûre (moins de 80 %)')}
                  </span>
                </label>
                <label className="sst-field sst-field--check">
                  <span />
                  <span>
                    <input
                      type="checkbox"
                      checked={options.autoOcr}
                      onChange={(e) => setOptions({ ...options, autoOcr: e.target.checked })}
                    />
                    {t(
                      'Lancer l’OCR tout de suite à chaque ouverture d’un PGS (sans cette fenêtre)',
                    )}
                  </span>
                </label>
              </>
            )}
            <div className="sst-foot">
              <span className="sst-muted">
                {ocr
                  ? t('Moteur : PaddleOCR (le même que l’OCR des sous-titres incrustés)')
                  : t(
                      'La lecture du texte (OCR) est disponible dans Kumolys Substation pour ordinateur.',
                    )}
              </span>
              <button type="button" onClick={onClose}>
                {t('Annuler')}
              </button>
              <button type="button" disabled={!cues?.length} onClick={timingOnly}>
                {t('Seulement les temps (lignes vides)')}
              </button>
              {ocr && (
                <button
                  type="button"
                  className="sst-primary"
                  disabled={!cues?.length || !info}
                  onClick={() => void readText()}
                >
                  {t('Lire le texte (OCR)')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
