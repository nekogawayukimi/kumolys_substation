import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FrameRate, SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import { fpsFromFrameRate, frameToMs, msToFrame } from '@kumolys/subtitle-core';
import type { LineHistoryChange } from '../../hooks/useRealtimeProject';
import { useSubstationEnv } from '../../../SubstationContext';
import { computePeaks, mediaKey } from '../../../waveform/compute';
import { buildLevels, pickLevel, type Peaks } from '../../../waveform/peaks';
import { fetchSharedPeaks, sharePeaks, watchSharedPeaks } from '../../../waveform/share';
import {
  MAX_SPECTRUM_SPAN_MS,
  SpectrumClient,
  type SpectrumImage,
} from '../../../waveform/spectrum';
import { extractKeyframesMs } from '../../../waveform/keyframes';
import { kumolysContentUrl, parseKumolysMedia, type MediaInput } from '../../../waveform/media';
import { boundaries, detectVoice, nearest, snapToVoice } from '../../../waveform/voice';
import { extractLocalKeyframesMs } from '../../lib/localKeyframes';
import { serializeKeyframesFile, parseKeyframesFile } from '../../lib/keyframesFile';
import { setCurrentKeyframesMs } from '../../lib/currentKeyframes';
import { downloadTextFile } from '../../lib/download';
import { useUiStore } from '../../state/uiStore';
import { useT } from '../../lib/i18n';

interface Props {
  project: SubtitleProject | null;
  shareToken: string;
  selectedLineIds: string[];
  onSelectionChange: (ids: string[]) => void;
  updateLine: (
    lineId: string,
    changes: Partial<SubtitleLine>,
    historyChange?: LineHistoryChange,
  ) => void;
  /** Brouillon de calage en cours (Ctrl+3/4, C/V, pavé numérique — §5.15, Ajouté 16/09/2026, sur
   *  demande), s'il y en a un pour la ligne sélectionnée : superposé au bloc de CETTE ligne
   *  uniquement pour l'affichage (comme le drag en cours ci-dessous, dont il partage le même
   *  mécanisme de superposition), sans jamais toucher `project` lui-même — voir
   *  useRealtimeProject.ts `pendingTiming`. */
  pendingTiming: { lineId: string; startMs: number; endMs: number } | null;
  lockedByOthers: Record<string, string>;
  currentTimeMs: number;
  seekTo: (ms: number) => void;
  /** Fichier vidéo OU AUDIO local choisi dans EditorPage (§5.3, renommé de `localVideoFile` le
   *  15/09/2026 avec l'ajout de l'import audio seul, §10 — au plus l'un des deux est actif à la
   *  fois) : si présent, la waveform est générée côté client (Web Audio API, indifféremment pour
   *  une source vidéo ou purement audio) plutôt que via la route serveur ffmpeg, qui ne peut pas
   *  accéder à un lien blob: local au navigateur. Voir apps/web/src/lib/localWaveform.ts — même
   *  chose pour la détection keyframes (apps/web/src/lib/localKeyframes.ts), qui rend simplement
   *  un tableau vide sur un fichier purement audio (pas de piste vidéo à y détecter). */
  localMediaFile: File | null;
  /** true pendant la lecture (sélection ou continue, cf. useVideoPlayback) ET la case
   *  « Auto-placement waveform » cochée (cf. TransportControls) — pilote le défilement
   *  automatique de la timeline pour garder le playhead visible (§5.5, Ajouté 12/09/2026, sur
   *  demande : « rester à l'écran... pour être synchro » ; rendu optionnel via cette case à
   *  cocher le 13/09/2026, sur demande). */
  followPlayhead: boolean;
  /** Kumolys : qui modifie quelle ligne en ce moment (affiché sur les blocs). */
  editingByOthers?: Record<string, string>;
}

// Résolution horizontale à zoom 1 (px par seconde de vidéo), comme dans Moetomo.
const BASE_PX_PER_SECOND = 28;
// Kumolys : la timeline est virtualisée (seule la partie visible est dessinée), donc plus de
// plafond de 30 000 px. Le zoom va de 1/16 (vue d'ensemble) à 64 (quelques ms par pixel),
// dans la limite d'une largeur totale que les navigateurs savent faire défiler.
const MIN_HORIZONTAL_ZOOM = 1 / 16;
const MAX_HORIZONTAL_ZOOM = 64;
const MAX_TOTAL_WIDTH_PX = 8_000_000;
const RULER_TOP_HEIGHT = 20;
const RULER_BOTTOM_HEIGHT = 16;
// La zone d'onde suit la hauteur de son panneau (Kumolys 1.1, panneaux redimensionnables) :
// 120 px tant qu'elle n'est pas mesurée, jamais moins de 32 px.
const DEFAULT_CANVAS_HEIGHT = 120;
const MIN_CANVAS_HEIGHT = 32;
const MIN_BLOCK_MS = 50;
const MIN_TICK_LABEL_GAP_PX = 46;
const TOOLBAR_HEIGHT = 22;
const MIN_VERTICAL_ZOOM = 0.5;
const MAX_VERTICAL_ZOOM = 6;
/** Couleurs des personnes (mêmes classes que les curseurs de l'éditeur Markdown). */
const PRESENCE_COLORS = 7;

const DEFAULT_FRAME_RATE: FrameRate = { numerator: 24000, denominator: 1001 };

const TIME_TICK_INTERVALS_MS = [
  10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000,
  1800000, 3600000,
];
const FRAME_TICK_INTERVALS = [
  1, 2, 5, 10, 20, 25, 30, 50, 60, 100, 120, 150, 200, 250, 300, 500, 600, 1000, 2000, 5000, 10000,
  20000, 50000,
];

function pickTickInterval(candidates: number[], unitPx: number, minGapPx: number): number {
  for (const c of candidates) {
    if (c * unitPx >= minGapPx) return c;
  }
  return candidates[candidates.length - 1];
}

/** Étiquettes de la règle de temps ; les centièmes apparaissent quand on zoome assez. */
function formatRulerTime(ms: number, intervalMs: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  const base =
    h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${m}:${String(s).padStart(2, '0')}`;
  return intervalMs < 1000
    ? `${base}.${String(Math.floor((ms % 1000) / 10)).padStart(2, '0')}`
    : base;
}

function nameColor(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % PRESENCE_COLORS;
}

const RULER_FONT = '10px "JetBrains Mono", Consolas, monospace';

interface DragState {
  lineId: string;
  mode: 'move' | 'resize-start' | 'resize-end';
  startMs: number;
  endMs: number;
}

/** Prépare un canvas à la taille de la vue, net sur les écrans haute densité. */
function prepareCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

// Waveform + timeline (§5.5), version Kumolys : forme d'onde fine (10 ms, pics et volume
// moyen), calculée dans un worker et partagée avec les autres personnes du fichier, vue
// virtualisée (zoom profond, défilement fluide), zoom à la molette centré sur le curseur.
export function WaveformTimeline({
  project,
  selectedLineIds,
  onSelectionChange,
  updateLine,
  pendingTiming,
  lockedByOthers,
  currentTimeMs,
  seekTo,
  localMediaFile,
  followPlayhead,
  editingByOthers,
}: Props) {
  const t = useT();
  const env = useSubstationEnv();
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const [source, setSource] = useState<'local' | 'shared' | 'server' | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keyframesMs, setKeyframesMs] = useState<number[]>([]);
  const keyframesOverriddenRef = useRef(false);
  // Les scripts Lua lisent les images clés au moment où ils sont lancés.
  useEffect(() => {
    setCurrentKeyframesMs(keyframesMs);
    return () => setCurrentKeyframesMs([]);
  }, [keyframesMs]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const horizontalZoom = useUiStore((s) => s.waveformHorizontalZoom);
  const setHorizontalZoom = useUiStore((s) => s.setWaveformHorizontalZoom);
  const verticalZoom = useUiStore((s) => s.waveformVerticalZoom);
  const setVerticalZoom = useUiStore((s) => s.setWaveformVerticalZoom);
  const showToast = useUiStore((s) => s.showToast);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rulerTopRef = useRef<HTMLCanvasElement>(null);
  const rulerBottomRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 0, height: 0 });
  // Vue : forme d'onde, ou spectrogramme de la partie visible (fichier local seulement).
  const [mode, setMode] = useState<'wave' | 'spectrum'>('wave');
  const [spectrum, setSpectrum] = useState<SpectrumImage | null>(null);
  const spectrumClient = useMemo(() => new SpectrumClient(), []);
  useEffect(() => () => spectrumClient.dispose(), [spectrumClient]);
  const videoUrl = project?.videoUrl;
  // Média lisible ici : le fichier de l'appareil, sinon la vidéo choisie dans Kumolys.
  const kumolysMediaId = parseKumolysMedia(videoUrl)?.id;
  const media = useMemo<MediaInput | null>(
    () =>
      localMediaFile ?? (kumolysMediaId !== undefined ? kumolysContentUrl(kumolysMediaId) : null),
    [localMediaFile, kumolysMediaId],
  );
  const frameRate = project?.frameRate ?? DEFAULT_FRAME_RATE;
  const { fileId, canWrite, session } = env;

  // Forme d'onde : déjà partagée pour cette vidéo, sinon calculée ici puis partagée.
  useEffect(() => {
    let cancelled = false;
    let cancelCompute: (() => void) | null = null;
    setPeaks(null);
    setSource(null);
    setError(null);
    setProgress(null);
    async function load() {
      const shared = await fetchSharedPeaks(fileId).catch(() => null);
      if (cancelled) return;
      if (media) {
        const key = mediaKey(media);
        if (shared && shared.key === key) {
          setPeaks(shared.peaks);
          setSource('shared');
          return;
        }
        setProgress(0);
        const job = computePeaks(media, (ratio) => {
          if (!cancelled) setProgress(ratio);
        });
        cancelCompute = job.cancel;
        // Vidéo de Kumolys inaccessible pour cette personne : la forme d'onde partagée suffit.
        const computed = await job.promise.catch((err: unknown) => {
          if (typeof media === 'string' && shared) return null;
          throw err;
        });
        if (cancelled) return;
        if (!computed) {
          setProgress(null);
          setPeaks(shared!.peaks);
          setSource('shared');
          return;
        }
        setPeaks(computed);
        setSource('local');
        setProgress(null);
        if (canWrite) void sharePeaks(session.doc, fileId, key, computed).catch(() => undefined);
        return;
      }
      if (shared) {
        setPeaks(shared.peaks);
        setSource('shared');
      }
    }
    load().catch((err: unknown) => {
      if (cancelled) return;
      setProgress(null);
      setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      cancelled = true;
      cancelCompute?.();
    };
  }, [fileId, canWrite, session, media]);

  // Quelqu'un d'autre vient de partager une forme d'onde : on la prend si on n'a pas la vidéo.
  useEffect(() => {
    if (media) return;
    let cancelled = false;
    const stop = watchSharedPeaks(session.doc, () => {
      void fetchSharedPeaks(fileId).then((shared) => {
        if (cancelled || !shared) return;
        setPeaks(shared.peaks);
        setSource('shared');
        setError(null);
      });
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [session, fileId, media]);

  const levels = useMemo(() => (peaks ? buildLevels(peaks) : null), [peaks]);
  // Voix détectée sur la forme d'onde (la même pour tous, puisqu'elle est partagée).
  const voice = useMemo(() => (peaks ? detectVoice(peaks) : []), [peaks]);
  const voiceBounds = useMemo(() => boundaries(voice), [voice]);
  const [magnet, setMagnet] = useState(
    () => localStorage.getItem('kumolys.substation.magnet') !== '0',
  );
  useEffect(() => localStorage.setItem('kumolys.substation.magnet', magnet ? '1' : '0'), [magnet]);

  // Repères keyframes (§5.5, Ajouté 12/09/2026) : purement décoratifs/indicatifs, chargés à
  // part de la waveform et sans jamais bloquer son affichage — un échec ici (ffprobe absent,
  // conteneur non MP4/MKV pour un fichier local ou source purement audio, voir
  // apps/web/src/lib/localKeyframes.ts) laisse simplement la timeline sans ce repère plutôt que
  // d'afficher une erreur. `keyframesOverriddenRef` réinitialisé ici à chaque changement de
  // source (Ajouté 15/09/2026, §10) : un import manuel de fichier de keyframes (voir l'effet
  // suivant) ne doit primer sur cette détection automatique que jusqu'au prochain chargement
  // d'une nouvelle vidéo/audio, comme demandé.
  useEffect(() => {
    setKeyframesMs([]);
    keyframesOverriddenRef.current = false;

    if (!media) return;
    let cancelled = false;
    // Fichier de l'appareil : lecture de Moetomo ; vidéo de Kumolys : index du conteneur.
    (typeof media === 'string' ? extractKeyframesMs(media) : extractLocalKeyframesMs(media))
      .then((ms) => {
        if (!cancelled && !keyframesOverriddenRef.current) setKeyframesMs(ms);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [media]);

  // Export/import du fichier de keyframes (§5.5/§10, Ajouté 15/09/2026, sur demande) : câblé via
  // CustomEvent depuis le menu Vidéo/Audio (AppHeader.tsx), suivant le même principe que les
  // entrées Boîte à outils — WaveformTimeline est le seul composant à connaître à la fois l'état
  // `keyframesMs` et le frame-rate du projet nécessaires à la sérialisation/au parsing (voir
  // lib/keyframesFile.ts, format « keyframe format v1 » d'Aegisub).
  useEffect(() => {
    function onExportKeyframes() {
      const safeName =
        (project?.name || 'keyframes').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'keyframes';
      downloadTextFile(`${safeName}.kf.txt`, serializeKeyframesFile(keyframesMs, frameRate));
    }
    function onImportKeyframes(e: Event) {
      const detail = (e as CustomEvent<{ content?: string }>).detail;
      if (!detail?.content) return;
      const parsed = parseKeyframesFile(detail.content, frameRate);
      keyframesOverriddenRef.current = true;
      setKeyframesMs(parsed);
      showToast(
        parsed.length > 0
          ? t('waveform.keyframes.importSuccess', { count: parsed.length })
          : t('waveform.keyframes.importEmpty'),
      );
    }
    document.addEventListener('ms:export-keyframes', onExportKeyframes);
    document.addEventListener('ms:import-keyframes', onImportKeyframes);
    return () => {
      document.removeEventListener('ms:export-keyframes', onExportKeyframes);
      document.removeEventListener('ms:import-keyframes', onImportKeyframes);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyframesMs, frameRate, project?.name]);

  const durationMs =
    peaks?.durationMs ?? Math.max(0, ...(project?.lines.map((l) => l.endMs) ?? [0])) + 2000;
  const durationSec = Math.max(1, durationMs / 1000);
  const maxZoom = Math.max(
    MIN_HORIZONTAL_ZOOM,
    Math.min(MAX_HORIZONTAL_ZOOM, MAX_TOTAL_WIDTH_PX / (durationSec * BASE_PX_PER_SECOND)),
  );
  const zoom = Math.max(MIN_HORIZONTAL_ZOOM, Math.min(horizontalZoom, maxZoom));
  const pxPerMs = (BASE_PX_PER_SECOND * zoom) / 1000;
  const totalWidth = Math.max(view.width, Math.ceil(durationMs * pxPerMs));
  const viewStartMs = view.left / pxPerMs;
  const viewEndMs = (view.left + view.width) / pxPerMs;
  const canvasHeight =
    view.height > 0
      ? Math.max(MIN_CANVAS_HEIGHT, view.height - RULER_TOP_HEIGHT - RULER_BOTTOM_HEIGHT)
      : DEFAULT_CANVAS_HEIGHT;
  const trackHeight = RULER_TOP_HEIGHT + canvasHeight + RULER_BOTTOM_HEIGHT;

  // Vue visible : suivie au défilement (une fois par image) et au redimensionnement.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame: number | null = null;
    const update = () => {
      frame = null;
      setView((v) =>
        v.left === el.scrollLeft && v.width === el.clientWidth && v.height === el.clientHeight
          ? v
          : { left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight },
      );
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(update);
    };
    update();
    el.addEventListener('scroll', schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', schedule);
      ro.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [peaks]);

  // Molette : Ctrl (ou Cmd) zoome autour du curseur, Alt change l'amplitude, sinon défilement.
  const zoomRef = useRef({ zoom, pxPerMs, verticalZoom, maxZoom });
  zoomRef.current = { zoom, pxPerMs, verticalZoom, maxZoom };
  const anchorRef = useRef<{ ms: number; offsetX: number } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const cur = zoomRef.current;
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const offsetX = e.clientX - el.getBoundingClientRect().left;
        anchorRef.current = { ms: (el.scrollLeft + offsetX) / cur.pxPerMs, offsetX };
        const factor = Math.exp(-delta * 0.0025);
        setHorizontalZoom(Math.max(MIN_HORIZONTAL_ZOOM, Math.min(cur.maxZoom, cur.zoom * factor)));
      } else if (e.altKey) {
        e.preventDefault();
        setVerticalZoom(
          Math.max(
            MIN_VERTICAL_ZOOM,
            Math.min(MAX_VERTICAL_ZOOM, cur.verticalZoom * Math.exp(-delta * 0.002)),
          ),
        );
      } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    // A / F (Aegisub) : défile d'un quart de la largeur visible.
    const onScroll = (e: Event) => {
      const direction = (e as CustomEvent<{ direction: number }>).detail?.direction ?? 0;
      el.scrollLeft = Math.max(0, el.scrollLeft + direction * el.clientWidth * 0.25);
    };
    document.addEventListener('ms:waveform-scroll', onScroll);
    return () => {
      el.removeEventListener('wheel', onWheel);
      document.removeEventListener('ms:waveform-scroll', onScroll);
    };
  }, [peaks, setHorizontalZoom, setVerticalZoom]);

  // Après un zoom à la molette : l'instant sous le curseur y reste.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    anchorRef.current = null;
    el.scrollLeft = Math.max(0, anchor.ms * pxPerMs - anchor.offsetX);
  }, [pxPerMs]);

  const selectedRanges = useMemo(
    () =>
      (project?.lines ?? [])
        .filter((l) => selectedLineIds.includes(l.id))
        .map((l) => [l.startMs, l.endMs] as const),
    [project, selectedLineIds],
  );

  // Spectrogramme de la partie visible, recalculé quand la vue s'arrête de bouger.
  const spectrumSpanOk = viewEndMs - viewStartMs <= MAX_SPECTRUM_SPAN_MS;
  useEffect(() => {
    if (mode !== 'spectrum' || !media || !spectrumSpanOk || view.width === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const columns = Math.min(2048, Math.round(view.width * (window.devicePixelRatio || 1)));
      void spectrumClient.request(media, viewStartMs, viewEndMs, columns).then((img) => {
        if (!cancelled && img) setSpectrum(img);
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, media, spectrumSpanOk, view.width, viewStartMs, viewEndMs, spectrumClient]);
  useEffect(() => setSpectrum(null), [media]);
  const showSpectrum = mode === 'spectrum' && Boolean(media);

  // Forme d'onde de la partie visible : pics (min/max) et, par-dessus, le volume moyen.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !levels || view.width === 0) return;
    const ctx = prepareCanvas(canvas, view.width, canvasHeight);
    if (!ctx) return;
    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue('--ms-accent').trim() || '#3d8bfd';
    const warning = style.getPropertyValue('--ms-warning').trim() || '#e0a72c';
    const mid = canvasHeight / 2;
    const msPerPx = 1 / pxPerMs;
    const level = pickLevel(levels, msPerPx);
    const n = level.min.length;
    const scale = (verticalZoom * mid) / 127;
    const rmsScale = (verticalZoom * mid) / 255;
    const isSelected = (ms: number) => selectedRanges.some(([s, e]) => ms >= s && ms < e);
    if (showSpectrum) {
      ctx.fillStyle = '#000004';
      ctx.fillRect(0, 0, view.width, canvasHeight);
      if (spectrum) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(
          spectrum.image,
          (spectrum.startMs - viewStartMs) * pxPerMs,
          0,
          (spectrum.endMs - spectrum.startMs) * pxPerMs,
          canvasHeight,
        );
      }
      if (!spectrumSpanOk) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillText(t('waveform.spectrum.zoomIn'), 10, mid);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      for (const [s0, e0] of selectedRanges) {
        if (e0 < viewStartMs || s0 > viewEndMs) continue;
        ctx.fillRect((s0 - viewStartMs) * pxPerMs, 0, (e0 - s0) * pxPerMs, canvasHeight);
      }
    }
    const peakPath = new Path2D();
    const rmsPath = new Path2D();
    const peakSel = new Path2D();
    const rmsSel = new Path2D();
    for (let x = 0; !showSpectrum && x < view.width; x++) {
      const t0 = viewStartMs + x * msPerPx;
      let i0 = Math.floor(t0 / level.bucketMs);
      const i1 = Math.min(n, Math.max(i0 + 1, Math.ceil((t0 + msPerPx) / level.bucketMs)));
      if (i0 >= n) break;
      if (i0 < 0) i0 = 0;
      let lo = 127;
      let hi = -127;
      let r = 0;
      for (let i = i0; i < i1; i++) {
        if (level.min[i] < lo) lo = level.min[i];
        if (level.max[i] > hi) hi = level.max[i];
        if (level.rms[i] > r) r = level.rms[i];
      }
      const y1 = Math.max(0, mid - hi * scale);
      const y2 = Math.min(canvasHeight, mid - lo * scale);
      const rh = Math.min(mid, r * rmsScale);
      const sel = isSelected(t0);
      (sel ? peakSel : peakPath).rect(x, y1, 1, Math.max(1, y2 - y1));
      (sel ? rmsSel : rmsPath).rect(x, mid - rh, 1, Math.max(1, rh * 2));
    }
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = accent;
    ctx.fill(peakPath);
    ctx.fillStyle = '#c9e8ff';
    ctx.fill(peakSel);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#8ec2ff';
    ctx.fill(rmsPath);
    ctx.fillStyle = '#ffffff';
    ctx.fill(rmsSel);
    // Ligne zéro.
    if (!showSpectrum) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(0, Math.floor(mid), view.width, 1);
    }

    // Voix détectée : un trait en bas de la piste.
    ctx.fillStyle = 'rgba(94, 214, 140, 0.85)';
    for (const seg of voice) {
      if (seg.endMs < viewStartMs) continue;
      if (seg.startMs > viewEndMs) break;
      const x0 = (seg.startMs - viewStartMs) * pxPerMs;
      ctx.fillRect(x0, canvasHeight - 3, Math.max(1, (seg.endMs - seg.startMs) * pxPerMs), 3);
    }

    if (keyframesMs.length > 0) {
      ctx.strokeStyle = warning;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1;
      for (const ms of keyframesMs) {
        if (ms < viewStartMs || ms > viewEndMs) continue;
        const x = Math.round((ms - viewStartMs) * pxPerMs) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvasHeight);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    const intervalMs = pickTickInterval(TIME_TICK_INTERVALS_MS, pxPerMs, MIN_TICK_LABEL_GAP_PX);
    ctx.strokeStyle = 'rgba(150, 180, 255, 0.14)';
    ctx.setLineDash([2, 3]);
    for (
      let t2 = Math.floor(viewStartMs / intervalMs) * intervalMs;
      t2 <= viewEndMs;
      t2 += intervalMs
    ) {
      const x = Math.round((t2 - viewStartMs) * pxPerMs) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasHeight);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }, [
    levels,
    view,
    pxPerMs,
    viewStartMs,
    viewEndMs,
    verticalZoom,
    keyframesMs,
    selectedRanges,
    showSpectrum,
    spectrum,
    spectrumSpanOk,
    voice,
    canvasHeight,
    t,
  ]);

  // Règle de temps (haut).
  useEffect(() => {
    const canvas = rulerTopRef.current;
    if (!canvas || view.width === 0) return;
    const ctx = prepareCanvas(canvas, view.width, RULER_TOP_HEIGHT);
    if (!ctx) return;
    const style = getComputedStyle(document.documentElement);
    ctx.fillStyle = style.getPropertyValue('--ms-text-muted').trim() || '#9a9a9a';
    ctx.strokeStyle = 'rgba(154, 154, 154, 0.5)';
    ctx.font = RULER_FONT;
    ctx.textBaseline = 'top';
    const intervalMs = pickTickInterval(TIME_TICK_INTERVALS_MS, pxPerMs, MIN_TICK_LABEL_GAP_PX);
    for (
      let t2 = Math.floor(viewStartMs / intervalMs) * intervalMs;
      t2 <= viewEndMs;
      t2 += intervalMs
    ) {
      const x = (t2 - viewStartMs) * pxPerMs;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, RULER_TOP_HEIGHT - 6);
      ctx.lineTo(Math.round(x) + 0.5, RULER_TOP_HEIGHT);
      ctx.stroke();
      ctx.fillText(formatRulerTime(t2, intervalMs), x + 3, 3);
    }
  }, [view, pxPerMs, viewStartMs, viewEndMs, peaks]);

  // Règle de frames (bas).
  useEffect(() => {
    const canvas = rulerBottomRef.current;
    if (!canvas || view.width === 0) return;
    const ctx = prepareCanvas(canvas, view.width, RULER_BOTTOM_HEIGHT);
    if (!ctx) return;
    const style = getComputedStyle(document.documentElement);
    ctx.fillStyle = style.getPropertyValue('--ms-text-muted').trim() || '#9a9a9a';
    ctx.strokeStyle = 'rgba(154, 154, 154, 0.5)';
    ctx.font = RULER_FONT;
    ctx.textBaseline = 'top';
    const msPerFrame = 1000 / fpsFromFrameRate(frameRate);
    const intervalFrames = pickTickInterval(
      FRAME_TICK_INTERVALS,
      msPerFrame * pxPerMs,
      MIN_TICK_LABEL_GAP_PX,
    );
    const first = Math.floor(msToFrame(viewStartMs, frameRate) / intervalFrames) * intervalFrames;
    const last = msToFrame(viewEndMs, frameRate);
    for (let f = Math.max(0, first); f <= last; f += intervalFrames) {
      const x = (frameToMs(f, frameRate) - viewStartMs) * pxPerMs;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, 6);
      ctx.stroke();
      ctx.fillText(String(f), x + 3, 7);
    }
  }, [view, pxPerMs, viewStartMs, viewEndMs, frameRate, peaks]);

  // Recentre la timeline sur la ligne primaire de la sélection (si elle n'est pas visible).
  useEffect(() => {
    if (!project || !scrollRef.current) return;
    const line = project.lines.find((l) => l.id === selectedLineIds[0]);
    if (!line) return;
    const el = scrollRef.current;
    const startPx = line.startMs * pxPerMs;
    const endPx = line.endMs * pxPerMs;
    if (startPx >= el.scrollLeft && endPx <= el.scrollLeft + el.clientWidth) return;
    el.scrollLeft = Math.max(0, startPx - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- repris de Moetomo
  }, [selectedLineIds, project?.id, peaks]);

  // Défilement automatique pendant la lecture.
  useEffect(() => {
    if (!followPlayhead || !scrollRef.current) return;
    const el = scrollRef.current;
    const playheadPx = currentTimeMs * pxPerMs;
    const margin = el.clientWidth * 0.1;
    if (playheadPx < el.scrollLeft + margin || playheadPx > el.scrollLeft + el.clientWidth - margin)
      el.scrollLeft = Math.max(0, playheadPx - el.clientWidth * 0.2);
  }, [followPlayhead, currentTimeMs, pxPerMs]);

  // Seuls les blocs visibles (et celui qu'on déplace) sont dans la page.
  const visibleBlocks = useMemo(() => {
    const margin = 200 / pxPerMs;
    return (project?.lines ?? []).filter(
      (l) =>
        l.id === drag?.lineId ||
        l.id === pendingTiming?.lineId ||
        (l.endMs >= viewStartMs - margin && l.startMs <= viewEndMs + margin),
    );
  }, [project, pxPerMs, viewStartMs, viewEndMs, drag?.lineId, pendingTiming?.lineId]);

  function msToPx(ms: number): number {
    return ms * pxPerMs;
  }

  function startDrag(e: React.PointerEvent, line: SubtitleLine, mode: DragState['mode']) {
    if (lockedByOthers[line.id]) return;
    e.stopPropagation();
    e.preventDefault();
    const startClientX = e.clientX;
    const originalStart = line.startMs;
    const originalEnd = line.endMs;
    setDrag({ lineId: line.id, mode, startMs: originalStart, endMs: originalEnd });

    // Aimant : un bord lâché près d'un début ou d'une fin de voix s'y colle (Alt : sans aimant).
    const reach = 8 / pxPerMs;
    const stick = (ms: number, ev: PointerEvent) =>
      magnet && !ev.altKey ? (nearest(voiceBounds.all, ms, reach) ?? ms) : ms;

    function onMove(ev: PointerEvent) {
      const deltaMs = (ev.clientX - startClientX) / pxPerMs;
      setDrag((prev) => {
        if (!prev || prev.lineId !== line.id) return prev;
        if (mode === 'move') {
          const newStart = Math.max(0, stick(originalStart + deltaMs, ev));
          return { ...prev, startMs: newStart, endMs: newStart + (originalEnd - originalStart) };
        }
        if (mode === 'resize-start') {
          const newStart = Math.min(
            originalEnd - MIN_BLOCK_MS,
            Math.max(0, stick(originalStart + deltaMs, ev)),
          );
          return { ...prev, startMs: newStart };
        }
        const newEnd = Math.max(originalStart + MIN_BLOCK_MS, stick(originalEnd + deltaMs, ev));
        return { ...prev, endMs: newEnd };
      });
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDrag((prev) => {
        if (prev && prev.lineId === line.id) {
          const startMs = Math.round(prev.startMs);
          const endMs = Math.round(prev.endMs);
          if (startMs !== line.startMs || endMs !== line.endMs) {
            updateLine(
              line.id,
              { startMs, endMs },
              {
                field: 'timing',
                before: { startMs: line.startMs, endMs: line.endMs },
                after: { startMs, endMs },
                note: t('waveform.history.adjusted'),
              },
            );
          }
        }
        return null;
      });
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  /** Cale les lignes sélectionnées sur la voix détectée. */
  function snapSelected() {
    for (const line of project?.lines ?? []) {
      if (!selectedLineIds.includes(line.id) || lockedByOthers[line.id]) continue;
      const next = snapToVoice(line.startMs, line.endMs, voiceBounds, MIN_BLOCK_MS);
      if (next.startMs === line.startMs && next.endMs === line.endMs) continue;
      updateLine(line.id, next, {
        field: 'timing',
        before: { startMs: line.startMs, endMs: line.endMs },
        after: next,
        note: t('waveform.voice.history'),
      });
    }
  }

  function handleBackgroundClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    seekTo((e.clientX - rect.left + e.currentTarget.scrollLeft) / pxPerMs);
  }

  if (!peaks) {
    if (progress !== null)
      return (
        <div className="ms-waveform-status">
          {t('waveform.loading.progress', { percent: Math.round(progress * 100) })}
          <progress max={1} value={progress} />
        </div>
      );
    if (error)
      return (
        <div className="ms-waveform-status ms-waveform-status--error">
          {t('waveform.error.unavailable', { error })}
        </div>
      );
    if (!media) return <div className="ms-waveform-status">{t('waveform.noVideo')}</div>;
    return (
      <div className="ms-waveform-status">
        {localMediaFile ? t('waveform.loading.local') : t('waveform.loading.server')}
      </div>
    );
  }

  return (
    <div className="ms-waveform-root">
      <div className="ms-waveform-toolbar" style={{ height: TOOLBAR_HEIGHT }}>
        <label className="ms-waveform-toolbar__control" title={t('waveform.zoomHint')}>
          <span className="ms-waveform-toolbar__label">{t('waveform.zoomHorizontal')}</span>
          <input
            type="range"
            min={Math.log2(MIN_HORIZONTAL_ZOOM)}
            max={Math.log2(maxZoom)}
            step={0.05}
            value={Math.log2(zoom)}
            onChange={(e) => setHorizontalZoom(2 ** Number(e.target.value))}
          />
        </label>
        <label className="ms-waveform-toolbar__control" title={t('waveform.zoomHint')}>
          <span className="ms-waveform-toolbar__label">{t('waveform.zoomVertical')}</span>
          <input
            type="range"
            min={MIN_VERTICAL_ZOOM}
            max={MAX_VERTICAL_ZOOM}
            step={0.05}
            value={verticalZoom}
            onChange={(e) => setVerticalZoom(Number(e.target.value))}
          />
        </label>
        <div className="ms-waveform-toolbar__modes" role="group">
          <button type="button" aria-pressed={mode === 'wave'} onClick={() => setMode('wave')}>
            {t('waveform.mode.wave')}
          </button>
          <button
            type="button"
            aria-pressed={mode === 'spectrum'}
            disabled={!media}
            title={media ? undefined : t('waveform.spectrum.needMedia')}
            onClick={() => setMode('spectrum')}
          >
            {t('waveform.mode.spectrum')}
          </button>
        </div>
        <div className="ms-waveform-toolbar__modes" role="group">
          <button
            type="button"
            disabled={!env.canWrite || voice.length === 0 || selectedLineIds.length === 0}
            title={t(voice.length === 0 ? 'waveform.voice.none' : 'waveform.voice.snapHint')}
            onClick={snapSelected}
          >
            {t('waveform.voice.snap')}
          </button>
          <button
            type="button"
            aria-pressed={magnet}
            disabled={voice.length === 0}
            title={t('waveform.voice.magnetHint')}
            onClick={() => setMagnet((m) => !m)}
          >
            {t('waveform.voice.magnet')}
          </button>
        </div>
        {source === 'shared' && (
          <span className="ms-waveform-toolbar__badge" title={t('waveform.sharedHint')}>
            {t('waveform.shared')}
          </span>
        )}
      </div>
      <div
        ref={scrollRef}
        className="ms-waveform"
        style={{
          flex: 1,
          minHeight: RULER_TOP_HEIGHT + MIN_CANVAS_HEIGHT + RULER_BOTTOM_HEIGHT,
        }}
        onClick={handleBackgroundClick}
      >
        <div style={{ position: 'relative', width: totalWidth, height: trackHeight }}>
          <canvas
            ref={rulerTopRef}
            className="ms-waveform-ruler"
            style={{ position: 'absolute', top: 0, left: view.left }}
          />
          <canvas
            ref={canvasRef}
            className="ms-waveform-canvas"
            style={{ position: 'absolute', top: RULER_TOP_HEIGHT, left: view.left }}
          />
          <canvas
            ref={rulerBottomRef}
            className="ms-waveform-ruler"
            style={{ position: 'absolute', top: RULER_TOP_HEIGHT + canvasHeight, left: view.left }}
          />
          {visibleBlocks.map((line) => {
            const isDragging = drag?.lineId === line.id;
            const isPending = !isDragging && pendingTiming?.lineId === line.id;
            const startMs = isDragging
              ? drag.startMs
              : isPending
                ? pendingTiming.startMs
                : line.startMs;
            const endMs = isDragging ? drag.endMs : isPending ? pendingTiming.endMs : line.endMs;
            const selected = selectedLineIds.includes(line.id);
            const lockedBy = lockedByOthers[line.id];
            const editingBy = editingByOthers?.[line.id];
            return (
              <div
                key={line.id}
                className={`ms-waveform-block${selected ? ' ms-selected' : ''}${line.isComment ? ' ms-waveform-block--comment' : ''}${isPending ? ' ms-waveform-block--pending' : ''}${editingBy ? ` ms-waveform-block--others md-c${nameColor(editingBy)}` : ''}`}
                style={{
                  left: msToPx(startMs),
                  width: Math.max(2, msToPx(endMs - startMs)),
                  top: RULER_TOP_HEIGHT + 2,
                  height: canvasHeight - 4,
                }}
                title={`#${line.index} ${line.text.slice(0, 40)}${lockedBy ? t('waveform.block.lockedBySuffix', { name: lockedBy }) : ''}${editingBy ? ` — ${editingBy}` : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const next =
                    e.ctrlKey || e.metaKey || e.shiftKey
                      ? Array.from(new Set([...selectedLineIds, line.id]))
                      : [line.id];
                  // Garde de contenu (Ajoutée 21/09/2026, sur demande — corrige un bug où les
                  // boutons de lecture/pause et la barre espace devenaient inutilisables après
                  // un redimensionnement de créneau) : le navigateur émet quand même un évènement
                  // "click" après un pointerdown/pointerup sur le MÊME bloc, même quand un
                  // glissement de redimensionnement a eu lieu entre les deux (voir startDrag plus
                  // bas) — sans cette garde, ce clic "fantôme" appelait `onSelectionChange` avec
                  // un NOUVEAU tableau, MÊME quand son contenu était strictement identique à la
                  // sélection actuelle (la ligne qu'on vient de redimensionner était déjà
                  // sélectionnée). Un tableau différent PAR RÉFÉRENCE à chaque fois, bien
                  // qu'identique par contenu, suffisait à faire croire à `EditorPage.tsx` que la
                  // sélection avait changé (voir `primarySelectedLineId`, qui protège désormais
                  // aussi côté consommateur contre exactement ce cas).
                  if (
                    next.length === selectedLineIds.length &&
                    next.every((id, i) => id === selectedLineIds[i])
                  )
                    return;
                  onSelectionChange(next);
                }}
                onPointerDown={(e) => startDrag(e, line, 'move')}
              >
                {/* Poignées de redimensionnement actives UNIQUEMENT sur les lignes sélectionnées
                    (Corrigé 05/10/2026, sur demande : « il faut qu'il soit possible de
                    redimensionner sur le waveform uniquement la ligne sélectionnée, sinon ça
                    devient difficile en cas de lignes superposées ») : sur un bloc non
                    sélectionné, la poignée reste présente (même mise en page du bloc) mais
                    inerte (`--inactive`, `pointer-events: none`), l'appui y retombe donc sur le
                    bloc lui-même (déplacement/sélection) au lieu d'attraper le bord d'une ligne
                    voisine superposée. */}
                <span
                  className={`ms-waveform-block__handle ms-waveform-block__handle--start${selected ? '' : ' ms-waveform-block__handle--inactive'}`}
                  onPointerDown={selected ? (e) => startDrag(e, line, 'resize-start') : undefined}
                />
                <span className="ms-waveform-block__label">{line.index}</span>
                {editingBy && <span className="ms-waveform-block__who">{editingBy}</span>}
                <span
                  className={`ms-waveform-block__handle ms-waveform-block__handle--end${selected ? '' : ' ms-waveform-block__handle--inactive'}`}
                  onPointerDown={selected ? (e) => startDrag(e, line, 'resize-end') : undefined}
                />
              </div>
            );
          })}
          <div className="ms-waveform-playhead" style={{ left: msToPx(currentTimeMs) }} />
        </div>
      </div>
    </div>
  );
}
