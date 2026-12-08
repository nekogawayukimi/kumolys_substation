import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createBlankLine,
  formatAssTime,
  formatSrtTime,
  parseAssTime,
  type SubtitleLine,
  type SubtitleProject,
} from '@kumolys/subtitle-core';
import {
  substationHost,
  type HostOcrAdvanced,
  type HostOcrInfo,
  type HostOcrLine,
  type HostOcrPosition,
  type HostOcrProgress,
  type HostOcrSource,
  type HostOcrVideo,
} from '../../../hostServices';
import { serializeFile } from '../../../fileFormat';
import { parseKumolysMedia } from '../../../waveform/media';
import { useT } from '../../lib/i18n';
import type { StringKey } from '../../lib/i18n';
import { getLanguage } from '../../lib/language';
import { useUiStore } from '../../state/uiStore';
import './OcrModal.css';

/**
 * Boîte à outils › Extraire les sous-titres incrustés (OCR), app pour ordinateur seulement.
 * Reprise de VideOCR (timminator/VideOCR, MIT) : FFmpeg lit la zone choisie, les images
 * identiques sont écartées (SSIM), PaddleOCR (modèles PP-OCR en ONNX) lit le texte des images
 * restantes sur l'ordinateur, puis les lignes sont fusionnées et minutées. Mêmes réglages et
 * mêmes valeurs par défaut que la CLI de VideOCR, avec une file d'attente comme son interface.
 */

/** Réglages avancés par défaut : ceux de la CLI de VideOCR. */
export const OCR_ADVANCED_DEFAULTS: HostOcrAdvanced = {
  framesToSkip: 1,
  ssimThreshold: 94,
  brightnessThreshold: null,
  ocrImageMaxWidth: 720,
  disableStitching: false,
  confThreshold: 75,
  useAngleCls: false,
  useServerModel: false,
  normalizeToSimplifiedChinese: true,
  simThreshold: 80,
  maxMergeGap: 0.1,
  minSubtitleDuration: 0.2,
  snapToFrames: true,
  saveOcrImages: false,
};

const SETTINGS_KEY = 'ms.ocr.settings';
const VIDEO_EXTENSIONS = /\.(mkv|mp4|m4v|mov|avi|webm|ts|m2ts|mts|wmv|flv|mpg|mpeg|ogv|3gp)$/i;

type Mode = 'one' | 'two' | 'full';
type Output = 'insert' | 'ass' | 'srt';

/** Zone en fractions de l'image (0 à 1), pour servir à des vidéos de tailles différentes. */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ZoneSettings {
  rect: Rect | null;
  position: HostOcrPosition;
  /** 0 : aucune balise de placement. */
  alignment: number;
  /** Identifiant du style ; '' : style du résultat. */
  style: string;
}

interface Settings {
  lang: string;
  mode: Mode;
  zones: [ZoneSettings, ZoneSettings];
  postProcessing: boolean;
  keepZone: boolean;
  acceleration: string;
  advanced: HostOcrAdvanced;
  notify: boolean;
  sleep: boolean;
}

interface Video {
  key: string;
  source: HostOcrSource;
  name: string;
  instance: boolean;
  /** Vidéo ouverte dans l'éditeur. */
  open: boolean;
}

type ItemState =
  | { kind: 'waiting' }
  | { kind: 'running'; ratio: number }
  | { kind: 'done'; count: number; file?: string }
  | { kind: 'stopped' }
  | { kind: 'error'; message: string };

interface QueueItem {
  id: number;
  video: Video;
  lang: string;
  mode: Mode;
  zones: [ZoneSettings, ZoneSettings];
  startMs: number;
  endMs?: number;
  output: Output;
  styleId: string;
  postProcessing: boolean;
  acceleration: string;
  advanced: HostOcrAdvanced;
  state: ItemState;
}

interface Running {
  item: QueueItem;
  progress: HostOcrProgress | null;
  /** Position dans la file (1-based) et nombre de vidéos lancées. */
  index: number;
  total: number;
}

type View = 'form' | 'progress' | 'result';
type Tab = 'video' | 'advanced' | 'queue';

const DEFAULT_ZONE: ZoneSettings = { rect: null, position: 'center', alignment: 0, style: '' };
/** Zone 2 de VideOCR : en haut, placement \an8. */
const DEFAULT_ZONE_2: ZoneSettings = { rect: null, position: 'center', alignment: 8, style: '' };

const ALIGNMENTS: { value: number; key: StringKey }[] = [
  { value: 0, key: 'ocr.alignNone' },
  { value: 7, key: 'ocr.align7' },
  { value: 8, key: 'ocr.align8' },
  { value: 9, key: 'ocr.align9' },
  { value: 4, key: 'ocr.align4' },
  { value: 5, key: 'ocr.align5' },
  { value: 6, key: 'ocr.align6' },
  { value: 1, key: 'ocr.align1' },
  { value: 2, key: 'ocr.align2' },
  { value: 3, key: 'ocr.align3' },
];

const POSITIONS: { value: HostOcrPosition; key: StringKey }[] = [
  { value: 'center', key: 'ocr.positionCenter' },
  { value: 'left', key: 'ocr.positionLeft' },
  { value: 'right', key: 'ocr.positionRight' },
  { value: 'any', key: 'ocr.positionAny' },
];

/** Langue d'interface → langue de PaddleOCR proposée par défaut. */
const UI_TO_PADDLE: Record<string, string> = {
  fr: 'fr',
  en: 'en',
  ja: 'japan',
  ko: 'korean',
  'zh-Hans': 'ch',
  'zh-Hant': 'chinese_cht',
  de: 'german',
  es: 'es',
  it: 'it',
  pt: 'pt',
  ru: 'ru',
  pl: 'pl',
  nl: 'nl',
  cs: 'cs',
  hu: 'hu',
  vi: 'vi',
  th: 'th',
  hi: 'hi',
  la: 'la',
};

function defaultSettings(): Settings {
  return {
    lang: UI_TO_PADDLE[getLanguage()] ?? 'en',
    mode: 'one',
    zones: [{ ...DEFAULT_ZONE }, { ...DEFAULT_ZONE_2 }],
    postProcessing: false,
    keepZone: false,
    acceleration: 'auto',
    advanced: { ...OCR_ADVANCED_DEFAULTS },
    notify: true,
    sleep: false,
  };
}

function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings>;
    const merged: Settings = {
      ...base,
      ...saved,
      advanced: { ...base.advanced, ...(saved.advanced ?? {}) },
      zones: base.zones,
      sleep: false,
    };
    if (saved.keepZone && Array.isArray(saved.zones) && saved.zones.length === 2) {
      merged.zones = [
        { ...DEFAULT_ZONE, ...saved.zones[0] },
        { ...DEFAULT_ZONE_2, ...saved.zones[1] },
      ];
    }
    return merged;
  } catch {
    return base;
  }
}

function saveSettings(s: Settings): void {
  try {
    const { sleep: _sleep, ...rest } = s;
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify(s.keepZone ? rest : { ...rest, zones: undefined }),
    );
  } catch {
    // Stockage plein ou refusé : les réglages ne sont simplement pas gardés.
  }
}

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

function megabytes(bytes: number, locale: string): string {
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1 });
  return bytes >= 1e9 ? `${fmt(bytes / 1e9)} Go` : `${fmt(bytes / 1e6)} Mo`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Zone envoyée au moteur, en pixels de la vidéo (sans zone : tiers bas, comme VideOCR). */
function zonePixels(rect: Rect | null, video: HostOcrVideo, full: boolean): Rect {
  const r =
    full || !rect ? (full ? { x: 0, y: 0, w: 1, h: 1 } : { x: 0, y: 2 / 3, w: 1, h: 1 / 3 }) : rect;
  const x = clamp(Math.round(r.x * video.width), 0, video.width - 2);
  const y = clamp(Math.round(r.y * video.height), 0, video.height - 2);
  return {
    x,
    y,
    w: clamp(Math.round(r.w * video.width), 2, video.width - x),
    h: clamp(Math.round(r.h * video.height), 2, video.height - y),
  };
}

/** Texte OCR → texte de ligne ASS (retours à la ligne en \N, placement en balise). */
function assText(text: string, alignment: number): string {
  const body = text.trim().replace(/\r?\n/g, '\\N');
  return alignment ? `{\\an${alignment}}${body}` : body;
}

function srtFile(lines: { startMs: number; endMs: number; text: string; alignment: number }[]) {
  return lines
    .map((l, i) =>
      [
        String(i + 1),
        `${formatSrtTime(l.startMs)} --> ${formatSrtTime(l.endMs)}`,
        (l.alignment ? `{\\an${l.alignment}}` : '') + l.text.trim(),
        '',
      ].join('\n'),
    )
    .join('\n');
}

/** Temps calé : centième supérieur (convention d'Aegisub pour tomber dans l'image). */
function snap(ms: number, on: boolean): number {
  return on ? Math.ceil(ms / 10) * 10 : Math.round(ms);
}

interface Props {
  open: boolean;
  project: SubtitleProject | null;
  /** Vidéo de l'appareil chargée dans l'éditeur (null : son seul ou rien). */
  localVideoFile: File | null;
  selectedLineIds: string[];
  pendingTiming: { lineId: string; startMs: number; endMs: number } | null;
  author: string;
  importIntoProject: (patch: { lines: SubtitleLine[] }) => void;
  onClose: () => void;
}

export function OcrModal({
  open,
  project,
  localVideoFile,
  selectedLineIds,
  pendingTiming,
  author,
  importIntoProject,
  onClose,
}: Props) {
  const t = useT();
  const host = substationHost().ocr;
  const showToast = useUiStore((s) => s.showToast);
  const locale = getLanguage();

  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [info, setInfo] = useState<HostOcrInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('video');
  const [view, setView] = useState<View>('form');
  const [help, setHelp] = useState(false);
  const [extraVideos, setExtraVideos] = useState<Video[]>([]);
  const [videoKey, setVideoKey] = useState<string>('');
  const [probe, setProbe] = useState<{ key: string; video: HostOcrVideo } | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [timeMs, setTimeMs] = useState(0);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [target, setTarget] = useState<0 | 1>(0);
  const [drag, setDrag] = useState<{ x0: number; y0: number; rect: Rect } | null>(null);
  const [startText, setStartText] = useState('0:00:00.00');
  const [endText, setEndText] = useState('');
  const [output, setOutput] = useState<Output>('insert');
  const [styleId, setStyleId] = useState('');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [running, setRunning] = useState<Running | null>(null);
  const [lastResult, setLastResult] = useState<QueueItem | null>(null);

  const queueRef = useRef(queue);
  queueRef.current = queue;
  const projectRef = useRef(project);
  projectRef.current = project;
  const openRef = useRef(open);
  openRef.current = open;
  const abortRef = useRef<AbortController | null>(null);
  const stopQueueRef = useRef(false);
  const nextId = useRef(1);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const pickForForm = useRef(false);

  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Vidéo ouverte dans l'éditeur : fichier de l'ordinateur ou vidéo de l'instance.
  const kumolysMedia = parseKumolysMedia(project?.videoUrl);
  const openVideo: Video | null = useMemo(() => {
    if (localVideoFile)
      return {
        key: `open:${localVideoFile.name}:${localVideoFile.size}`,
        source: { kind: 'file', file: localVideoFile },
        name: localVideoFile.name,
        instance: false,
        open: true,
      };
    if (kumolysMedia)
      return {
        key: `open:kumolys:${kumolysMedia.id}`,
        source: { kind: 'kumolys', fileId: kumolysMedia.id, name: kumolysMedia.name },
        name: kumolysMedia.name,
        instance: true,
        open: true,
      };
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localVideoFile, kumolysMedia?.id, kumolysMedia?.name]);

  const videos = useMemo(
    () => [...(openVideo ? [openVideo] : []), ...extraVideos],
    [openVideo, extraVideos],
  );
  const video = videos.find((v) => v.key === videoKey) ?? videos[0] ?? null;

  useEffect(() => {
    if (!open || !host || running) return;
    let live = true;
    setInfoError(null);
    void host.info().then(
      (i) => {
        if (!live) return;
        setInfo(i);
        setSettings((s) => ({
          ...s,
          lang: i.languages[s.lang] ? s.lang : 'en',
          acceleration: i.accelerations.some((a) => a.id === s.acceleration)
            ? s.acceleration
            : i.acceleration,
        }));
      },
      (err: unknown) => live && setInfoError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Style proposé : celui de la ligne sélectionnée, sinon Default.
  useEffect(() => {
    if (!open || !project) return;
    if (project.styles.some((s) => s.id === styleId)) return;
    const selected = project.lines.find((l) => selectedLineIds.includes(l.id));
    setStyleId(
      selected?.styleId ??
        project.styles.find((s) => s.name === 'Default')?.id ??
        project.styles[0]?.id ??
        '',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.styles]);

  useEffect(() => {
    if (!project && output === 'insert') setOutput('ass');
  }, [project, output]);

  // Dimensions et durée de la vidéo choisie.
  useEffect(() => {
    if (!open || !host || !video) return;
    if (probe?.key === video.key) return;
    let live = true;
    setProbeError(null);
    setFrameUrl(null);
    void host.probe(video.source).then(
      (v) => {
        if (!live) return;
        setProbe({ key: video.key, video: v });
        setTimeMs(
          (ms) =>
            clamp(ms, 0, Math.max(0, v.durationMs - 1)) || Math.min(v.durationMs / 3, 600_000),
        );
      },
      (err: unknown) => live && setProbeError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, video?.key]);

  const info2 = probe && video && probe.key === video.key ? probe.video : null;

  // Image de la vidéo à l'instant choisi (un peu après le dernier déplacement).
  useEffect(() => {
    if (!open || !host || !video || !info2 || view !== 'form' || tab !== 'video') return;
    let live = true;
    const timer = window.setTimeout(() => {
      void host.frame(video.source, timeMs).then(
        (url) => live && setFrameUrl(url),
        () => undefined,
      );
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, video?.key, info2, timeMs, view, tab]);

  const range = useMemo(() => {
    if (pendingTiming) return { startMs: pendingTiming.startMs, endMs: pendingTiming.endMs };
    const lines = (project?.lines ?? []).filter((l) => selectedLineIds.includes(l.id));
    if (lines.length === 0) return null;
    return {
      startMs: Math.min(...lines.map((l) => l.startMs)),
      endMs: Math.max(...lines.map((l) => l.endMs)),
    };
  }, [pendingTiming, project, selectedLineIds]);

  const update = useCallback(
    (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })),
    [],
  );
  const updateAdvanced = (patch: Partial<HostOcrAdvanced>) =>
    setSettings((s) => ({ ...s, advanced: { ...s.advanced, ...patch } }));
  const updateZone = (index: 0 | 1, patch: Partial<ZoneSettings>) =>
    setSettings((s) => {
      const zones: [ZoneSettings, ZoneSettings] = [{ ...s.zones[0] }, { ...s.zones[1] }];
      zones[index] = { ...zones[index], ...patch };
      return { ...s, zones };
    });

  if (!host) return null;
  if (!open && !running) return null;

  const languageNames = (() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' });
    } catch {
      return null;
    }
  })();
  const languageName = (paddle: string) => {
    const code = info?.languages[paddle] ?? paddle;
    try {
      return languageNames?.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const languageOptions = info
    ? Object.keys(info.languages)
        .map((code) => ({ code, name: languageName(code) }))
        .sort((a, b) => a.name.localeCompare(b.name, locale))
    : [];
  const spacingAvailable =
    !!info && (info.spacingLanguages.includes(settings.lang) || settings.lang === 'ch');
  const models = info
    ? info.modelsFor(settings.lang, {
        server: settings.advanced.useServerModel,
        angle: settings.advanced.useAngleCls,
        spacing: settings.postProcessing && spacingAvailable,
      })
    : [];
  const missing = models.filter((m) => !info?.installed.includes(m.id));
  const missingBytes = missing.reduce((n, m) => n + m.size, 0);
  const styles = project?.styles ?? [];
  const styleName = (id: string) => styles.find((s) => s.id === id)?.name ?? 'Default';
  const accelerationLabel = (id: string) =>
    info?.accelerations.find((a) => a.id === id)?.label ?? id;
  const fps = info2?.fps || 25;
  const frameMs = 1000 / fps;

  function parseTime(text: string): number | null {
    const v = text.trim();
    if (!v) return null;
    const parts = v.split(':').map((p) => p.replace(',', '.'));
    if (parts.length > 3 || parts.some((p) => p === '' || Number.isNaN(Number(p)))) {
      try {
        return parseAssTime(v);
      } catch {
        return NaN;
      }
    }
    return parts.reduce((acc, p) => acc * 60 + Number(p), 0) * 1000;
  }

  const startMs = parseTime(startText);
  const endMs = parseTime(endText);
  const timesValid =
    startMs !== null &&
    !Number.isNaN(startMs) &&
    (endMs === null || (!Number.isNaN(endMs) && endMs > startMs));

  // ---- Zone dessinée sur l'image --------------------------------------------------------

  function pointer(e: React.PointerEvent): { x: number; y: number } | null {
    const box = previewRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return null;
    return {
      x: clamp((e.clientX - box.left) / box.width, 0, 1),
      y: clamp((e.clientY - box.top) / box.height, 0, 1),
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (settings.mode === 'full' || e.button !== 0) return;
    const p = pointer(e);
    if (!p) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, rect: { x: p.x, y: p.y, w: 0, h: 0 } });
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const p = pointer(e);
    if (!p) return;
    setDrag({
      ...drag,
      rect: {
        x: Math.min(drag.x0, p.x),
        y: Math.min(drag.y0, p.y),
        w: Math.abs(p.x - drag.x0),
        h: Math.abs(p.y - drag.y0),
      },
    });
  }

  function onPointerUp() {
    if (!drag) return;
    const r = drag.rect;
    setDrag(null);
    if (r.w < 0.01 || r.h < 0.01) return;
    const index = settings.mode === 'two' ? target : 0;
    updateZone(index, { rect: r });
    if (settings.mode === 'two' && index === 0 && !settings.zones[1].rect) setTarget(1);
  }

  function step(deltaMs: number) {
    if (!info2) return;
    setTimeMs((ms) => clamp(ms + deltaMs, 0, Math.max(0, info2.durationMs - frameMs)));
  }

  function onPreviewKey(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const sign = e.key === 'ArrowLeft' ? -1 : 1;
    step(sign * (e.shiftKey ? 5000 : frameMs));
  }

  function zoneLabel(rect: Rect | null): string {
    if (!rect || !info2) return t('ocr.zoneNone');
    const px = zonePixels(rect, info2, false);
    return t('ocr.zoneCoords', { x: px.x, y: px.y, w: px.w, h: px.h });
  }

  // ---- File d'attente --------------------------------------------------------------------

  function makeItem(v: Video, forQueue: boolean): QueueItem {
    // Dans la file, les autres vidéos donnent chacune leur fichier ; une extraction seule peut
    // toujours remplir le fichier ouvert, comme le propose la liste « Résultat ».
    const out: Output = forQueue && !v.open && output === 'insert' ? 'ass' : output;
    return {
      id: nextId.current++,
      video: v,
      lang: settings.lang,
      mode: settings.mode,
      zones: [{ ...settings.zones[0] }, { ...settings.zones[1] }],
      startMs: forQueue && !v.open ? 0 : (startMs ?? 0),
      endMs: forQueue && !v.open ? undefined : (endMs ?? undefined),
      output: out,
      styleId,
      postProcessing: settings.postProcessing && spacingAvailable,
      acceleration: settings.acceleration,
      advanced: { ...settings.advanced },
      state: { kind: 'waiting' },
    };
  }

  function setItemState(id: number, state: ItemState) {
    setQueue((q) => q.map((it) => (it.id === id ? { ...it, state } : it)));
  }

  /** Lignes de l'éditeur pour un résultat d'OCR. */
  function toLines(item: QueueItem, found: HostOcrLine[]): SubtitleLine[] {
    const fallbackStyle =
      item.styleId || styles.find((s) => s.name === 'Default')?.id || styles[0]?.id || 'Default';
    const twoZones = item.mode === 'two';
    return found
      .filter((l) => l.text.trim() && l.endMs > l.startMs)
      .sort((a, b) => a.startMs - b.startMs || a.zone - b.zone)
      .map((l) => {
        const zone = item.zones[twoZones ? l.zone : 0] ?? item.zones[0];
        const line = createBlankLine(null, zone.style || fallbackStyle, author);
        return {
          ...line,
          startMs: snap(l.startMs, item.advanced.snapToFrames),
          endMs: snap(l.endMs, item.advanced.snapToFrames),
          text: assText(l.text, zone.alignment),
          history: line.history.map((h) => ({ ...h, note: t('ocr.historyNote') })),
        };
      });
  }

  async function deliver(
    item: QueueItem,
    found: HostOcrLine[],
  ): Promise<{ count: number; file?: string }> {
    if (!host) return { count: 0 };
    const lines = toLines(item, found);
    if (item.output === 'insert') {
      if (lines.length > 0)
        importIntoProject({ lines: [...(projectRef.current?.lines ?? []), ...lines] });
      return { count: lines.length };
    }
    if (item.output === 'srt') {
      const twoZones = item.mode === 'two';
      const text = srtFile(
        found
          .filter((l) => l.text.trim() && l.endMs > l.startMs)
          .sort((a, b) => a.startMs - b.startMs || a.zone - b.zone)
          .map((l) => ({
            startMs: snap(l.startMs, item.advanced.snapToFrames),
            endMs: snap(l.endMs, item.advanced.snapToFrames),
            text: l.text,
            alignment: (item.zones[twoZones ? l.zone : 0] ?? item.zones[0]).alignment,
          })),
      );
      return { count: lines.length, file: await host.saveBeside(item.video.source, 'srt', text) };
    }
    const base = projectRef.current;
    const content = serializeFile('ocr.ass', {
      ...(base ?? ({} as SubtitleProject)),
      scriptInfo: {
        ...(base?.scriptInfo ?? {
          title: '',
          wrapStyle: 0,
          scaledBorderAndShadow: true,
          rawExtra: {},
        }),
        title: item.video.name.replace(/\.[^.]+$/, ''),
        playResX: base?.scriptInfo.playResX ?? 1920,
        playResY: base?.scriptInfo.playResY ?? 1080,
      },
      styles: base?.styles ?? [],
      lines,
      videoUrl: undefined,
    });
    return { count: lines.length, file: await host.saveBeside(item.video.source, 'ass', content) };
  }

  async function runItem(item: QueueItem, index: number, total: number): Promise<boolean> {
    if (!host) return false;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning({ item, progress: null, index, total });
    setItemState(item.id, { kind: 'running', ratio: 0 });
    try {
      const v = await host.probe(item.video.source);
      const zones = (item.mode === 'two' ? item.zones : [item.zones[0]]).map((z) => {
        const px = zonePixels(z.rect, v, item.mode === 'full');
        return {
          x: px.x,
          y: px.y,
          width: px.w,
          height: px.h,
          position: z.position,
          ...(z.alignment ? { alignment: z.alignment } : {}),
        };
      });
      const found = await host.run(
        {
          source: item.video.source,
          lang: item.lang,
          mode: item.mode,
          zones,
          startMs: item.startMs,
          ...(item.endMs !== undefined ? { endMs: item.endMs } : {}),
          postProcessing: item.postProcessing,
          acceleration: item.acceleration,
          advanced: item.advanced,
        },
        (p) => {
          setRunning((r) => (r && r.item.id === item.id ? { ...r, progress: p } : r));
          setQueue((q) =>
            q.map((it) =>
              it.id === item.id && it.state.kind === 'running'
                ? { ...it, state: { kind: 'running', ratio: p.ratio } }
                : it,
            ),
          );
        },
        controller.signal,
      );
      const result = await deliver(item, found);
      const state: ItemState = { kind: 'done', ...result };
      setItemState(item.id, state);
      setLastResult({ ...item, state });
      if (!openRef.current && total === 1)
        showToast(
          result.file
            ? t('ocr.doneFileToast', { count: result.count, file: result.file })
            : t('ocr.doneToast', { count: result.count }),
        );
      return true;
    } catch (err) {
      const state: ItemState = controller.signal.aborted
        ? { kind: 'stopped' }
        : { kind: 'error', message: err instanceof Error ? err.message : String(err) };
      setItemState(item.id, state);
      setLastResult({ ...item, state });
      if (state.kind === 'error' && !openRef.current)
        showToast(t('ocr.error', { error: state.message }));
      return false;
    } finally {
      abortRef.current = null;
    }
  }

  async function runIds(ids: number[] | 'all', fromQueue: boolean) {
    if (!host || running) return;
    stopQueueRef.current = false;
    const restore = host.keepAwake();
    let done = 0;
    let index = 0;
    try {
      for (;;) {
        if (stopQueueRef.current) break;
        const pending = queueRef.current.filter(
          (it) => it.state.kind === 'waiting' && (ids === 'all' || ids.includes(it.id)),
        );
        const next = pending[0];
        if (!next) break;
        index += 1;
        const total = index + pending.length - 1;
        if (await runItem(next, index, total)) done += 1;
      }
    } finally {
      restore();
      setRunning(null);
    }
    if (fromQueue) {
      if (settings.notify && done > 0) {
        try {
          new Notification(t('ocr.title'), {
            body: t('ocr.queueDoneNotification', { count: done }),
          });
        } catch {
          showToast(t('ocr.queueDoneNotification', { count: done }));
        }
      }
      if (settings.sleep && !stopQueueRef.current) host.sleep();
    } else {
      setView('result');
    }
  }

  function launch() {
    if (!video || !timesValid) return;
    const item = makeItem(video, false);
    setQueue((q) => [...q, item]);
    queueRef.current = [...queueRef.current, item];
    setView('progress');
    void runIds([item.id], false);
  }

  function addToQueue(list: Video[]) {
    if (list.length === 0) return;
    const items = list.map((v) => makeItem(v, list.length > 1 || v.key !== video?.key));
    setQueue((q) => [...q, ...items]);
  }

  function addFiles(files: FileList | File[] | null) {
    const list = Array.from(files ?? []).filter(
      (f) => VIDEO_EXTENSIONS.test(f.name) || f.type.startsWith('video/'),
    );
    const added: Video[] = list.map((file) => ({
      key: `file:${file.name}:${file.size}:${file.lastModified}`,
      source: { kind: 'file', file },
      name: file.name,
      instance: false,
      open: false,
    }));
    if (added.length === 0) return;
    setExtraVideos((v) => [...v, ...added.filter((a) => !v.some((x) => x.key === a.key))]);
    if (pickForForm.current) {
      setVideoKey(added[0].key);
      pickForForm.current = false;
    } else addToQueue(added);
  }

  function moveItem(id: number, delta: number) {
    setQueue((q) => {
      const i = q.findIndex((it) => it.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= q.length) return q;
      const copy = [...q];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  function editItem(item: QueueItem) {
    setQueue((q) => q.filter((it) => it.id !== item.id));
    if (!videos.some((v) => v.key === item.video.key)) setExtraVideos((v) => [...v, item.video]);
    setVideoKey(item.video.key);
    setSettings((s) => ({
      ...s,
      lang: item.lang,
      mode: item.mode,
      zones: item.zones,
      postProcessing: item.postProcessing,
      acceleration: item.acceleration,
      advanced: item.advanced,
    }));
    setStartText(formatAssTime(item.startMs));
    setEndText(item.endMs !== undefined ? formatAssTime(item.endMs) : '');
    setOutput(item.output);
    setStyleId(item.styleId);
    setTab('video');
  }

  function resultLabel(item: QueueItem): string {
    if (item.output === 'insert') return t('ocr.queueResultInsert');
    const name = `${item.video.name.replace(/\.[^.]+$/, '')}.${item.output}`;
    return item.video.instance ? t('ocr.queueResultInstance', { name }) : name;
  }

  function stateLabel(item: QueueItem) {
    const s = item.state;
    if (s.kind === 'waiting') return <span className="ms-ocr__muted">{t('ocr.stateWaiting')}</span>;
    if (s.kind === 'running')
      return (
        <span className="ms-ocr__rowbar">
          <span className="ms-ocr__bar ms-ocr__bar--small">
            <span style={{ width: `${Math.floor(s.ratio * 100)}%` }} />
          </span>
          {Math.floor(s.ratio * 100)} %
        </span>
      );
    if (s.kind === 'done')
      return (
        <span className="ms-ocr__pill ms-ocr__pill--ok">
          {t('ocr.stateDone', { count: s.count })}
        </span>
      );
    if (s.kind === 'stopped') return <span className="ms-ocr__muted">{t('ocr.stateStopped')}</span>;
    return (
      <span className="ms-ocr__pill ms-ocr__pill--error" title={s.message}>
        {t('ocr.stateError')}
      </span>
    );
  }

  if (!open) return null;

  // ---- Rendu -----------------------------------------------------------------------------

  const hidden = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="video/*,.mkv,.ts,.m2ts"
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInput}
        type="file"
        hidden
        webkitdirectory=""
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );

  const progressView = running && (
    <ProgressView
      t={t}
      running={running}
      languageName={languageName}
      accelerationLabel={accelerationLabel}
      onStop={() => {
        stopQueueRef.current = true;
        abortRef.current?.abort();
      }}
      onHide={onClose}
      onQueue={() => {
        setView('form');
        setTab('queue');
      }}
    />
  );

  if (view === 'progress' && running) {
    return (
      <div className="ms-ocr__overlay">
        <div className="ms-panel ms-ocr ms-ocr--small" onClick={(e) => e.stopPropagation()}>
          <h3>{t('ocr.title')}</h3>
          {progressView}
        </div>
      </div>
    );
  }

  if (view === 'result' || (view === 'progress' && !running)) {
    const s = lastResult?.state;
    // Le bilan ne se montre qu'une fois : la fenêtre rouverte repart du formulaire.
    const closeResult = () => {
      setView('form');
      onClose();
    };
    return (
      <div className="ms-ocr__overlay" onClick={closeResult}>
        <div className="ms-panel ms-ocr ms-ocr--small" onClick={(e) => e.stopPropagation()}>
          <h3>{t('ocr.title')}</h3>
          <p className={s?.kind === 'error' ? 'ms-ocr__warn' : undefined}>
            {s?.kind === 'done'
              ? s.file
                ? t('ocr.doneFile', { count: s.count, file: s.file })
                : t('ocr.done', { count: s.count })
              : s?.kind === 'error'
                ? t('ocr.error', { error: s.message })
                : t('ocr.stopped')}
          </p>
          {s?.kind === 'done' && s.count === 0 && (
            <p className="ms-ocr__muted">{t('ocr.noneHint')}</p>
          )}
          <div className="ms-ocr__footer">
            <span />
            <div className="ms-ocr__actions">
              <button type="button" onClick={() => setView('form')}>
                {t('ocr.back')}
              </button>
              <button type="button" className="ms-ocr__primary" onClick={closeResult}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const zoneColors = ['#f0a020', '#4aa3ff'];
  const shownZones: { index: 0 | 1; rect: Rect }[] =
    settings.mode === 'full'
      ? []
      : ([0, 1] as const)
          .filter((i) => settings.mode === 'two' || i === 0)
          .flatMap((i) => {
            const rect =
              drag && (settings.mode === 'two' ? target : 0) === i
                ? drag.rect
                : settings.zones[i].rect;
            return rect ? [{ index: i, rect }] : [];
          });

  const generalFields = (
    <>
      <label htmlFor="ms-ocr-video">{t('ocr.video')}</label>
      <select
        id="ms-ocr-video"
        value={video?.key ?? ''}
        onChange={(e) => {
          if (e.target.value === '__pick') {
            pickForForm.current = true;
            fileInput.current?.click();
            return;
          }
          setVideoKey(e.target.value);
        }}
      >
        {videos.map((v) => (
          <option key={v.key} value={v.key}>
            {v.open ? t('ocr.videoOpen', { name: v.name }) : v.name}
          </option>
        ))}
        <option value="__pick">{t('ocr.videoOther')}</option>
      </select>

      <label htmlFor="ms-ocr-lang">{t('ocr.language')}</label>
      <div>
        <select
          id="ms-ocr-lang"
          value={settings.lang}
          disabled={!info}
          onChange={(e) => update({ lang: e.target.value })}
        >
          {languageOptions.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <div className="ms-ocr__hint">{t('ocr.languageHint')}</div>
      </div>

      {settings.mode !== 'two' && (
        <>
          <label htmlFor="ms-ocr-position" title={t('ocr.help.position')}>
            {t('ocr.position')}
          </label>
          <select
            id="ms-ocr-position"
            value={settings.zones[0].position}
            onChange={(e) => updateZone(0, { position: e.target.value as HostOcrPosition })}
          >
            {POSITIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {t(p.key)}
              </option>
            ))}
          </select>
        </>
      )}

      <label htmlFor="ms-ocr-start">{t('ocr.start')}</label>
      <div>
        <div className="ms-ocr__times">
          <input
            id="ms-ocr-start"
            value={startText}
            onChange={(e) => setStartText(e.target.value)}
            className={startMs === null || Number.isNaN(startMs) ? 'ms-ocr__invalid' : undefined}
          />
          <label htmlFor="ms-ocr-end">{t('ocr.end')}</label>
          <input
            id="ms-ocr-end"
            value={endText}
            placeholder={info2 ? formatAssTime(info2.durationMs) : t('ocr.endOfVideo')}
            onChange={(e) => setEndText(e.target.value)}
            className={
              endMs !== null && (Number.isNaN(endMs) || !timesValid) ? 'ms-ocr__invalid' : undefined
            }
          />
        </div>
        {range && (
          <button
            type="button"
            className="ms-ocr__link"
            onClick={() => {
              setStartText(formatAssTime(range.startMs));
              setEndText(formatAssTime(range.endMs));
            }}
          >
            {t('ocr.useSelection')}
          </button>
        )}
      </div>

      <label htmlFor="ms-ocr-output">{t('ocr.result')}</label>
      <div>
        <select
          id="ms-ocr-output"
          value={output}
          onChange={(e) => setOutput(e.target.value as Output)}
        >
          {project && (
            <option value="insert">{t('ocr.resultInsert', { style: styleName(styleId) })}</option>
          )}
          <option value="ass">{t('ocr.resultAss')}</option>
          <option value="srt">{t('ocr.resultSrt')}</option>
        </select>
        {project && styles.length > 1 && settings.mode !== 'two' && (
          <select
            className="ms-ocr__under"
            aria-label={t('ocr.style')}
            value={styleId}
            onChange={(e) => setStyleId(e.target.value)}
          >
            {styles.map((s) => (
              <option key={s.id} value={s.id}>
                {t('ocr.styleOption', { style: s.name })}
              </option>
            ))}
          </select>
        )}
      </div>

      <label htmlFor="ms-ocr-acceleration">{t('ocr.acceleration')}</label>
      <select
        id="ms-ocr-acceleration"
        value={settings.acceleration}
        disabled={!info}
        onChange={(e) => update({ acceleration: e.target.value })}
      >
        {info?.accelerations.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>

      <span>{t('ocr.models')}</span>
      <div>
        {info && (
          <span
            className={`ms-ocr__pill ${missing.length ? 'ms-ocr__pill--todo' : 'ms-ocr__pill--ok'}`}
          >
            {missing.length
              ? t('ocr.modelsToDownload', { size: megabytes(missingBytes, locale) })
              : t('ocr.modelsReady')}
          </span>
        )}
        <button type="button" className="ms-ocr__link" onClick={() => host.openSettings()}>
          {t('ocr.manageModels')}
        </button>
      </div>

      {spacingAvailable && (
        <label className="ms-ocr__check ms-ocr__wide" title={t('ocr.help.postProcessing')}>
          <input
            type="checkbox"
            checked={settings.postProcessing}
            onChange={(e) => update({ postProcessing: e.target.checked })}
          />
          {t('ocr.postProcessing')}
        </label>
      )}
      <label className="ms-ocr__check ms-ocr__wide">
        <input
          type="checkbox"
          checked={settings.keepZone}
          onChange={(e) => update({ keepZone: e.target.checked })}
        />
        {t('ocr.keepZone')}
      </label>
    </>
  );

  const zonePanel = (index: 0 | 1) => (
    <div className="ms-ocr__zone" key={index}>
      <button
        type="button"
        className={`ms-ocr__zonehead ${target === index ? 'ms-ocr__zonehead--target' : ''}`}
        style={{ color: zoneColors[index] }}
        onClick={() => setTarget(index)}
        title={t('ocr.drawThisZone')}
      >
        {t('ocr.zoneN', { n: index + 1 })}
        <span>{zoneLabel(settings.zones[index].rect)}</span>
      </button>
      <div className="ms-ocr__form">
        <label htmlFor={`ms-ocr-pos-${index}`} title={t('ocr.help.position')}>
          {t('ocr.position')}
        </label>
        <select
          id={`ms-ocr-pos-${index}`}
          value={settings.zones[index].position}
          onChange={(e) => updateZone(index, { position: e.target.value as HostOcrPosition })}
        >
          {POSITIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {t(p.key)}
            </option>
          ))}
        </select>
        <label htmlFor={`ms-ocr-an-${index}`} title={t('ocr.help.alignment')}>
          {t('ocr.alignment')}
        </label>
        <select
          id={`ms-ocr-an-${index}`}
          value={settings.zones[index].alignment}
          onChange={(e) => updateZone(index, { alignment: Number(e.target.value) })}
        >
          {ALIGNMENTS.map((a) => (
            <option key={a.value} value={a.value}>
              {t(a.key)}
            </option>
          ))}
        </select>
        {project && styles.length > 0 && (
          <>
            <label htmlFor={`ms-ocr-style-${index}`}>{t('ocr.style')}</label>
            <select
              id={`ms-ocr-style-${index}`}
              value={settings.zones[index].style}
              onChange={(e) => updateZone(index, { style: e.target.value })}
            >
              <option value="">{t('ocr.styleOfResult', { style: styleName(styleId) })}</option>
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </div>
  );

  const videoTab = (
    <div className="ms-ocr__body ms-ocr__split">
      <div className="ms-ocr__left">
        <div
          className={`ms-ocr__preview ${settings.mode === 'full' ? 'ms-ocr__preview--full' : ''}`}
          ref={previewRef}
          tabIndex={0}
          onKeyDown={onPreviewKey}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          style={info2 ? { aspectRatio: `${info2.width} / ${info2.height}` } : undefined}
        >
          {frameUrl ? (
            <img src={frameUrl} alt="" draggable={false} />
          ) : (
            <div className="ms-ocr__placeholder">
              {!video
                ? t('ocr.noVideo')
                : probeError
                  ? t('ocr.error', { error: probeError })
                  : t('ocr.loadingFrame')}
            </div>
          )}
          {shownZones.map(({ index, rect }) => (
            <div
              key={index}
              className="ms-ocr__rect"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
                borderColor: zoneColors[index],
              }}
            >
              <span
                className={rect.y < 0.06 ? 'ms-ocr__rect-inside' : undefined}
                style={{ background: zoneColors[index] }}
              >
                {t('ocr.zoneN', { n: index + 1 })}
              </span>
            </div>
          ))}
        </div>
        <div className="ms-ocr__timeline">
          <button type="button" aria-label={t('ocr.previousFrame')} onClick={() => step(-frameMs)}>
            ◀
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, Math.floor(info2?.durationMs ?? 0))}
            step={Math.max(1, Math.round(frameMs))}
            value={Math.floor(timeMs)}
            disabled={!info2}
            onChange={(e) => setTimeMs(Number(e.target.value))}
            aria-label={t('ocr.position')}
          />
          <button type="button" aria-label={t('ocr.nextFrame')} onClick={() => step(frameMs)}>
            ▶
          </button>
          <code>{formatAssTime(timeMs)}</code>
          <span className="ms-ocr__muted">
            {t('ocr.frameNumber', { n: Math.floor((timeMs / 1000) * fps) })}
          </span>
        </div>
        <div className="ms-ocr__modes">
          <div className="ms-ocr__segmented" role="radiogroup">
            {(['one', 'two', 'full'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={settings.mode === m}
                className={settings.mode === m ? 'ms-ocr__seg--on' : undefined}
                onClick={() => {
                  update({ mode: m });
                  if (m === 'two')
                    setTarget(settings.zones[0].rect ? (settings.zones[1].rect ? 0 : 1) : 0);
                }}
              >
                {t(m === 'one' ? 'ocr.modeOne' : m === 'two' ? 'ocr.modeTwo' : 'ocr.modeFull')}
              </button>
            ))}
          </div>
          {settings.mode !== 'full' && (
            <button
              type="button"
              onClick={() => {
                updateZone(0, { rect: null });
                updateZone(1, { rect: null });
                setTarget(0);
              }}
            >
              {t(settings.mode === 'two' ? 'ocr.clearZones' : 'ocr.clearZone')}
            </button>
          )}
          {settings.mode === 'one' && (
            <span className="ms-ocr__muted">
              {t('ocr.zoneN', { n: 1 })} : {zoneLabel(settings.zones[0].rect)}
            </span>
          )}
        </div>
        <p className="ms-ocr__hint">
          {settings.mode === 'full'
            ? t('ocr.hintFull')
            : settings.mode === 'two'
              ? t('ocr.hintTwo', { n: target + 1 })
              : t('ocr.hintOne')}
        </p>
      </div>
      <div className="ms-ocr__right">
        {settings.mode === 'two' && (
          <>
            {zonePanel(0)}
            {zonePanel(1)}
            <p className="ms-ocr__hint">{t('ocr.twoZonesHint')}</p>
          </>
        )}
        <div className="ms-ocr__form">{generalFields}</div>
      </div>
    </div>
  );

  const num = (
    id: string,
    label: StringKey,
    helpKey: StringKey,
    value: number | null,
    onChange: (v: number | null) => void,
    opts: {
      min: number;
      max: number;
      step?: number;
      unit?: string;
      nullable?: boolean;
      placeholder?: string;
    },
  ) => (
    <>
      <label htmlFor={id} title={t(helpKey)}>
        {t(label)}
      </label>
      <div className="ms-ocr__num" title={t(helpKey)}>
        <input
          id={id}
          type="number"
          min={opts.min}
          max={opts.max}
          step={opts.step ?? 1}
          value={value ?? ''}
          placeholder={opts.placeholder}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') return onChange(opts.nullable ? null : opts.min);
            const v = Number(raw);
            if (!Number.isNaN(v)) onChange(clamp(v, opts.min, opts.max));
          }}
        />
        {opts.unit && <span>{opts.unit}</span>}
      </div>
    </>
  );

  const check = (
    label: StringKey,
    helpKey: StringKey,
    value: boolean,
    onChange: (v: boolean) => void,
  ) => (
    <label className="ms-ocr__check ms-ocr__wide" title={t(helpKey)}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {t(label)}
    </label>
  );

  const a = settings.advanced;
  const advancedTab = (
    <div className="ms-ocr__body ms-ocr__columns">
      <div>
        <h4>{t('ocr.sectionFrames')}</h4>
        <div className="ms-ocr__form">
          {num(
            'ms-ocr-skip',
            'ocr.framesToSkip',
            'ocr.help.framesToSkip',
            a.framesToSkip,
            (v) => updateAdvanced({ framesToSkip: v ?? 0 }),
            { min: 0, max: 60 },
          )}
          {num(
            'ms-ocr-ssim',
            'ocr.ssim',
            'ocr.help.ssim',
            a.ssimThreshold,
            (v) => updateAdvanced({ ssimThreshold: v ?? 0 }),
            { min: 0, max: 100 },
          )}
          {num(
            'ms-ocr-bright',
            'ocr.brightness',
            'ocr.help.brightness',
            a.brightnessThreshold,
            (v) => updateAdvanced({ brightnessThreshold: v }),
            { min: 0, max: 255, nullable: true, placeholder: t('ocr.brightnessOff') },
          )}
          {num(
            'ms-ocr-width',
            'ocr.maxWidth',
            'ocr.help.maxWidth',
            a.ocrImageMaxWidth,
            (v) => updateAdvanced({ ocrImageMaxWidth: v ?? 0 }),
            { min: 0, max: 7680, step: 10, unit: 'px' },
          )}
          {check('ocr.disableStitching', 'ocr.help.disableStitching', a.disableStitching, (v) =>
            updateAdvanced({ disableStitching: v }),
          )}
        </div>
        <h4>{t('ocr.sectionRecognition')}</h4>
        <div className="ms-ocr__form">
          {num(
            'ms-ocr-conf',
            'ocr.confidence',
            'ocr.help.confidence',
            a.confThreshold,
            (v) => updateAdvanced({ confThreshold: v ?? 0 }),
            { min: 0, max: 100 },
          )}
          {check('ocr.angle', 'ocr.help.angle', a.useAngleCls, (v) =>
            updateAdvanced({ useAngleCls: v }),
          )}
          {check('ocr.server', 'ocr.help.server', a.useServerModel, (v) =>
            updateAdvanced({ useServerModel: v }),
          )}
          {check('ocr.simplified', 'ocr.help.simplified', a.normalizeToSimplifiedChinese, (v) =>
            updateAdvanced({ normalizeToSimplifiedChinese: v }),
          )}
        </div>
      </div>
      <div>
        <h4>{t('ocr.sectionLines')}</h4>
        <div className="ms-ocr__form">
          {num(
            'ms-ocr-sim',
            'ocr.similarity',
            'ocr.help.similarity',
            a.simThreshold,
            (v) => updateAdvanced({ simThreshold: v ?? 0 }),
            { min: 0, max: 100 },
          )}
          {num(
            'ms-ocr-gap',
            'ocr.mergeGap',
            'ocr.help.mergeGap',
            a.maxMergeGap,
            (v) => updateAdvanced({ maxMergeGap: v ?? 0 }),
            { min: 0, max: 10, step: 0.05, unit: 's' },
          )}
          {num(
            'ms-ocr-min',
            'ocr.minDuration',
            'ocr.help.minDuration',
            a.minSubtitleDuration,
            (v) => updateAdvanced({ minSubtitleDuration: v ?? 0 }),
            { min: 0, max: 10, step: 0.05, unit: 's' },
          )}
          {check('ocr.snap', 'ocr.help.snap', a.snapToFrames, (v) =>
            updateAdvanced({ snapToFrames: v }),
          )}
        </div>
        <h4>{t('ocr.sectionControl')}</h4>
        <div className="ms-ocr__form">
          {check('ocr.saveImages', 'ocr.help.saveImages', a.saveOcrImages, (v) =>
            updateAdvanced({ saveOcrImages: v }),
          )}
          <label htmlFor="ms-ocr-dir">{t('ocr.folder')}</label>
          <div className="ms-ocr__folder">
            <input
              id="ms-ocr-dir"
              readOnly
              value={a.ocrImagesDir ? (folderLabels.get(a.ocrImagesDir) ?? '…') : ''}
              placeholder={t('ocr.folderBeside')}
            />
            <button
              type="button"
              disabled={!a.saveOcrImages}
              onClick={() =>
                void host.chooseFolder().then((f) => {
                  if (!f) return;
                  folderLabels.set(f.token, f.label);
                  updateAdvanced({ ocrImagesDir: f.token });
                })
              }
            >
              {t('ocr.choose')}
            </button>
          </div>
        </div>
        <p className="ms-ocr__hint">
          {t('ocr.advancedHint')}{' '}
          <button
            type="button"
            className="ms-ocr__link"
            onClick={() => update({ advanced: { ...OCR_ADVANCED_DEFAULTS } })}
          >
            {t('ocr.resetDefaults')}
          </button>
        </p>
      </div>
    </div>
  );

  const queueTab = (
    <div
      className="ms-ocr__body"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        pickForForm.current = false;
        addFiles(e.dataTransfer.files);
      }}
    >
      {queue.length === 0 ? (
        <p className="ms-ocr__muted">{t('ocr.queueEmpty')}</p>
      ) : (
        <table className="ms-ocr__table">
          <thead>
            <tr>
              <th>#</th>
              <th>{t('ocr.video')}</th>
              <th>{t('ocr.queueZone')}</th>
              <th>{t('ocr.queueLanguage')}</th>
              <th>{t('ocr.result')}</th>
              <th>{t('ocr.queueState')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {queue.map((item, i) => (
              <tr key={item.id}>
                <td>{i + 1}</td>
                <td>
                  {item.video.name}
                  {item.video.instance && <span className="ms-ocr__tag">{t('ocr.instance')}</span>}
                </td>
                <td>
                  {t(
                    item.mode === 'one'
                      ? 'ocr.queueOneZone'
                      : item.mode === 'two'
                        ? 'ocr.queueTwoZones'
                        : 'ocr.modeFull',
                  )}
                </td>
                <td>{languageName(item.lang)}</td>
                <td>{resultLabel(item)}</td>
                <td>{stateLabel(item)}</td>
                <td className="ms-ocr__rowactions">
                  {item.state.kind === 'waiting' && (
                    <>
                      <button
                        type="button"
                        aria-label={t('ocr.moveUp')}
                        onClick={() => moveItem(item.id, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={t('ocr.moveDown')}
                        onClick={() => moveItem(item.id, 1)}
                      >
                        ↓
                      </button>
                      <button type="button" onClick={() => editItem(item)}>
                        {t('ocr.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQueue((q) => q.filter((x) => x.id !== item.id))}
                      >
                        {t('ocr.remove')}
                      </button>
                    </>
                  )}
                  {(item.state.kind === 'error' || item.state.kind === 'stopped') && !running && (
                    <button
                      type="button"
                      onClick={() => setItemState(item.id, { kind: 'waiting' })}
                    >
                      {t('ocr.retry')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="ms-ocr__queueadd">
        <button
          type="button"
          onClick={() => {
            pickForForm.current = false;
            fileInput.current?.click();
          }}
        >
          + {t('ocr.addVideos')}
        </button>
        <button
          type="button"
          onClick={() => {
            pickForForm.current = false;
            folderInput.current?.click();
          }}
        >
          {t('ocr.addFolder')}
        </button>
        <span className="ms-ocr__muted">{t('ocr.dropHint')}</span>
      </div>
      <label className="ms-ocr__check">
        <input
          type="checkbox"
          checked={settings.notify}
          onChange={(e) => update({ notify: e.target.checked })}
        />
        {t('ocr.notify')}
      </label>
      <label className="ms-ocr__check">
        <input
          type="checkbox"
          checked={settings.sleep}
          onChange={(e) => update({ sleep: e.target.checked })}
        />
        {t('ocr.sleep')}
      </label>
      {running && <div className="ms-ocr__queueprogress">{progressView}</div>}
    </div>
  );

  const waiting = queue.filter((it) => it.state.kind === 'waiting').length;
  const canLaunch = !!video && !!info && timesValid && !running && !infoError;

  return (
    <div className="ms-ocr__overlay" onClick={running ? undefined : onClose}>
      <div className="ms-panel ms-ocr" onClick={(e) => e.stopPropagation()}>
        {hidden}
        <h3>{t('ocr.title')}</h3>
        <div className="ms-ocr__tabs" role="tablist">
          {(['video', 'advanced', 'queue'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? 'ms-ocr__tab--on' : undefined}
              onClick={() => setTab(k)}
            >
              {k === 'video'
                ? t('ocr.tabVideo')
                : k === 'advanced'
                  ? t('ocr.tabAdvanced')
                  : t('ocr.tabQueue', { count: queue.length })}
            </button>
          ))}
        </div>
        {infoError && <p className="ms-ocr__warn">{t('ocr.error', { error: infoError })}</p>}
        {help && tab !== 'queue' && <p className="ms-ocr__help">{t('ocr.howItWorks')}</p>}
        {tab === 'video' ? videoTab : tab === 'advanced' ? advancedTab : queueTab}
        <div className="ms-ocr__footer">
          {tab === 'queue' ? (
            <button
              type="button"
              disabled={queue.length === 0}
              onClick={() => setQueue((q) => q.filter((it) => it.state.kind === 'running'))}
            >
              {t('ocr.clearQueue')}
            </button>
          ) : (
            <button type="button" onClick={() => setHelp((h) => !h)}>
              {t('ocr.howItWorksButton')}
            </button>
          )}
          <div className="ms-ocr__actions">
            {tab === 'queue' ? (
              <>
                <button
                  type="button"
                  disabled={!running}
                  onClick={() => {
                    stopQueueRef.current = true;
                    abortRef.current?.abort();
                  }}
                >
                  {t('ocr.stopQueue')}
                </button>
                <button
                  type="button"
                  className="ms-ocr__primary"
                  disabled={!!running || waiting === 0}
                  onClick={() => void runIds('all', true)}
                >
                  {t('ocr.runQueue')}
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={onClose}>
                  {running ? t('ocr.hide') : t('common.close')}
                </button>
                <button
                  type="button"
                  disabled={!video || !timesValid}
                  onClick={() => video && addToQueue([video])}
                >
                  {t('ocr.addToQueue')}
                </button>
                <button
                  type="button"
                  className="ms-ocr__primary"
                  disabled={!canLaunch}
                  onClick={launch}
                >
                  {t('ocr.launch')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Noms affichables des dossiers choisis (le jeton seul est gardé dans les réglages). */
const folderLabels = new Map<string, string>();

function ProgressView({
  t,
  running,
  languageName,
  accelerationLabel,
  onStop,
  onHide,
  onQueue,
}: {
  t: ReturnType<typeof useT>;
  running: Running;
  languageName: (code: string) => string;
  accelerationLabel: (id: string) => string;
  onStop: () => void;
  onHide: () => void;
  onQueue: () => void;
}) {
  const p = running.progress;
  const stage = p?.stage ?? 'models';
  const order = ['models', 'frames', 'text', 'done'];
  const reached = (s: string) => order.indexOf(stage) > order.indexOf(s);
  const percent = Math.floor((p?.ratio ?? 0) * 100);
  return (
    <>
      {running.total > 1 && (
        <p className="ms-ocr__muted">
          {t('ocr.queueItem', {
            index: running.index,
            total: running.total,
            name: running.item.video.name,
          })}
        </p>
      )}
      <ul className="ms-ocr__steps">
        <Step
          done={reached('models')}
          text={
            reached('models')
              ? t('ocr.modelsVerified', { language: languageName(running.item.lang) })
              : t('ocr.modelsPreparing', { percent: stage === 'models' ? percent : 0 })
          }
        />
        {(stage === 'frames' || stage === 'text' || stage === 'done') && (
          <Step
            done={reached('frames') || (p?.framesKept !== undefined && stage === 'text')}
            text={t('ocr.stepFrames', {
              read: (p?.framesRead ?? 0).toLocaleString(),
              kept: (p?.framesKept ?? 0).toLocaleString(),
            })}
          />
        )}
        {(stage === 'frames' || stage === 'text') && p?.backend && (
          <Step done={false} text={t('ocr.stepText', { backend: accelerationLabel(p.backend) })} />
        )}
      </ul>
      <div className="ms-ocr__bar">
        <span style={{ width: `${percent}%` }} />
      </div>
      <div className="ms-ocr__progress">
        <span>
          {`${percent} %`}
          {p?.positionMs !== undefined && p.durationMs
            ? ` · ${duration(p.positionMs)} / ${duration(p.durationMs)}`
            : ''}
          {p?.etaSeconds !== undefined && stage !== 'models'
            ? ` · ${t('ocr.remaining', { time: duration(p.etaSeconds * 1000) })}`
            : ''}
        </span>
        <span>{t('ocr.linesFound', { count: p?.lines ?? p?.preview?.length ?? 0 })}</span>
      </div>
      {p?.preview && p.preview.length > 0 && (
        <div className="ms-ocr__preview-lines">
          {p.preview.slice(-4).map((l, i) => (
            <div key={i}>
              {l.thumbnail ? <img src={l.thumbnail} alt="" /> : <span className="ms-ocr__thumb" />}
              <code>{formatAssTime(l.startMs)}</code>
              <span>{l.text}</span>
              {l.zone > 0 && (
                <span className="ms-ocr__tag">{t('ocr.zoneN', { n: l.zone + 1 })}</span>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="ms-ocr__muted">
        {running.item.output === 'insert' ? t('ocr.workHint') : t('ocr.workHintFile')}
      </p>
      <div className="ms-ocr__actions">
        {running.total > 1 && (
          <button type="button" onClick={onQueue}>
            {t('ocr.showQueue')}
          </button>
        )}
        <button type="button" onClick={onStop}>
          {t('ocr.stop')}
        </button>
        <button type="button" onClick={onHide}>
          {t('ocr.hide')}
        </button>
      </div>
    </>
  );
}

function Step({ done, text }: { done: boolean; text: string }) {
  return (
    <li className={done ? 'ms-ocr__step--done' : 'ms-ocr__step--now'}>
      <span aria-hidden="true">{done ? '✓' : '●'}</span> {text}
    </li>
  );
}
