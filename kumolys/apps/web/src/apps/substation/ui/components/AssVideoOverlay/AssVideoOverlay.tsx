import { useEffect, useMemo, useRef, useState } from 'react';
import type { SubtitleProject } from '@kumolys/subtitle-core';
import { useT } from '../../lib/i18n';
import { useUiStore, type AssTool } from '../../state/uiStore';
import type { AssEditor } from '../../ass/useAssEditor';
import { effectiveValues, type Effective } from '../../ass/effective';
import { fmt, parseLeading, setTag, type LeadingBlock } from '../../ass/overrideTags';
import { assPlayRes } from '../../ass/playRes';

/**
 * Outils de positionnement sur la vidéo (Kumolys 1.1, maquette 4 validée le 07/12/2026), comme
 * les outils vidéo d'Aegisub : repère, déplacement (\pos), point d'arrivée (\move), origine
 * (\org), rotations, échelle, découpes rectangle et vectorielle, dessin (\p), grille magnétique
 * et zones de sécurité. Pendant un glisser, l'aperçu passe par `editor.preview` (rien n'est
 * enregistré) ; au relâchement, `editor.commit` enregistre une seule fois, avec l'historique.
 *
 * Les coordonnées sont celles du script (PlayResX/PlayResY), ramenées à l'image affichée.
 * Panneau ASS masqué : seul le bouton « Panneau ASS » reste, en haut à droite de la vidéo.
 */

const TOOLS: Array<{ id: AssTool; icon: string; key?: string }> = [
  { id: 'cross', icon: '+', key: 'A' },
  { id: 'drag', icon: '✥', key: 'S' },
  { id: 'move', icon: '↗' },
  { id: 'org', icon: '◎' },
  { id: 'rotz', icon: '⟳', key: 'D' },
  { id: 'rotxy', icon: '⤾', key: 'F' },
  { id: 'scale', icon: '⤡', key: 'G' },
  { id: 'clip', icon: '⬚', key: 'H' },
  { id: 'vclip', icon: '⬠', key: 'J' },
  { id: 'draw', icon: '✎' },
];

const SNAP_PX = 8;

interface Props {
  editor: AssEditor;
  project: SubtitleProject | null;
  /** Panneau ASS affiché : outils actifs. */
  active: boolean;
  currentTimeMs: number;
  editingByOthers: Record<string, string>;
  onToggle: () => void;
  setEditingLine?: (lineId: string | null) => void;
}

interface Box {
  /** Image affichée dans le cadre du lecteur (bandes noires exclues). */
  left: number;
  top: number;
  width: number;
  height: number;
}

type Pt = { x: number; y: number };

interface Drag {
  kind:
    | 'pos'
    | 'move1'
    | 'move2'
    | 'org'
    | 'rotz'
    | 'rotxy'
    | 'scale'
    | 'clipNew'
    | 'clipCorner'
    | 'clipBody';
  start: Pt;
  /** Valeurs au début du glisser. */
  v: Effective;
  corner?: number;
  last?: LeadingBlock;
}

function colorFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 70% 60%)`;
}

/** Points d'un dessin ASS simple (m/l/b : on garde les sommets). */
export function drawingPoints(drawing: string): Pt[] {
  const nums = drawing
    .replace(/[a-z]/gi, ' ')
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const out: Pt[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push({ x: nums[i] ?? 0, y: nums[i + 1] ?? 0 });
  return out;
}

export function pointsToDrawing(points: Pt[]): string {
  const [first, ...rest] = points.map((p) => `${Math.round(p.x)} ${Math.round(p.y)}`);
  return rest.length > 0 ? `m ${first} l ${rest.join(' ')}` : `m ${first}`;
}

export function AssVideoOverlay({
  editor,
  project,
  active,
  currentTimeMs,
  editingByOthers,
  onToggle,
  setEditingLine,
}: Props) {
  const t = useT();
  const tool = useUiStore((s) => s.assTool);
  const setTool = useUiStore((s) => s.setAssTool);
  const grid = useUiStore((s) => s.assGrid);
  const setGrid = useUiStore((s) => s.setAssGrid);
  const safe = useUiStore((s) => s.assSafeZones);
  const setSafe = useUiStore((s) => s.setAssSafeZones);
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [poly, setPoly] = useState<Pt[] | null>(null);
  const [clipDraft, setClipDraft] = useState<{ a: Pt; b: Pt } | null>(null);

  // Taille de l'image affichée : cadre du lecteur moins les bandes noires (object-fit contain).
  useEffect(() => {
    const root = rootRef.current;
    const host = root?.parentElement;
    if (!root || !host) return;
    const measure = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      const video = host.querySelector('video');
      const ratio =
        video && video.videoWidth > 0 && video.videoHeight > 0
          ? video.videoWidth / video.videoHeight
          : w / Math.max(1, h);
      let bw = w;
      let bh = w / ratio;
      if (bh > h) {
        bh = h;
        bw = h * ratio;
      }
      setBox({ left: (w - bw) / 2, top: (h - bh) / 2, width: bw, height: bh });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    const video = host.querySelector('video');
    video?.addEventListener('loadedmetadata', measure);
    const timer = window.setInterval(measure, 1500);
    return () => {
      ro.disconnect();
      video?.removeEventListener('loadedmetadata', measure);
      window.clearInterval(timer);
    };
  }, []);

  // Raccourcis A, S, D, F, G, H, J (contexte Vidéo) : voir shortcuts/actions.ts.
  useEffect(() => {
    const onTool = (e: Event) => {
      const next = (e as CustomEvent<{ tool?: AssTool }>).detail?.tool;
      if (next) setTool(next);
    };
    document.addEventListener('ms:ass-tool', onTool);
    return () => document.removeEventListener('ms:ass-tool', onTool);
  }, [setTool]);

  // Changement d'outil ou de ligne : on abandonne un tracé en cours.
  useEffect(() => {
    setPoly(null);
    setClipDraft(null);
  }, [tool, editor.line?.id]);

  const { line, style, block, playResX, playResY } = editor;
  const v = line ? effectiveValues(block, line, style, playResX, playResY) : null;
  const sx = box ? box.width / playResX : 1;
  const sy = box ? box.height / playResY : 1;
  const toScreen = (p: Pt): Pt => ({ x: p.x * sx, y: p.y * sy });

  const others = useMemo(() => {
    if (!project) return [];
    const res = assPlayRes(project);
    return project.lines
      .filter(
        (l) =>
          editingByOthers[l.id] &&
          l.id !== line?.id &&
          l.startMs <= currentTimeMs &&
          currentTimeMs < l.endMs,
      )
      .map((l) => {
        const st = project.styles.find((s) => s.id === l.styleId) ?? null;
        const e = effectiveValues(parseLeading(l.text), l, st, res.x, res.y);
        return { id: l.id, name: editingByOthers[l.id] ?? '…', pos: e.pos };
      });
  }, [project, editingByOthers, line?.id, currentTimeMs]);

  const toggleButton = (
    <button
      type="button"
      className={`ms-assov__toggle${active ? ' ms-assov__toggle--on' : ''}`}
      onClick={onToggle}
      title={t('shortcuts.action.substation/panel/ass')}
    >
      {t('ass.toggleButton')}
    </button>
  );

  if (!active || !box) {
    return (
      <div ref={rootRef} className="ms-assov ms-assov--idle">
        {toggleButton}
      </div>
    );
  }

  const canEdit = editor.canWrite && line !== null && v !== null;

  /** Coordonnées du script sous le pointeur, avec la grille et les zones de sécurité. */
  const scriptPoint = (e: { clientX: number; clientY: number }, snap = true): Pt => {
    const rect = rootRef.current!.getBoundingClientRect();
    let x = (e.clientX - rect.left - box.left) / sx;
    let y = (e.clientY - rect.top - box.top) / sy;
    if (snap && grid) {
      const step = playResY / 36;
      const gx = Math.round(x / step) * step;
      const gy = Math.round(y / step) * step;
      if (Math.abs(gx - x) * sx < SNAP_PX) x = gx;
      if (Math.abs(gy - y) * sy < SNAP_PX) y = gy;
    }
    if (snap && safe) {
      const xs = [0.05, 0.1, 0.5, 0.9, 0.95].map((f) => f * playResX);
      const ys = [0.05, 0.1, 0.5, 0.9, 0.95].map((f) => f * playResY);
      for (const gx of xs) if (Math.abs(gx - x) * sx < SNAP_PX) x = gx;
      for (const gy of ys) if (Math.abs(gy - y) * sy < SNAP_PX) y = gy;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };

  const moveArgs = (m: NonNullable<Effective['move']>) =>
    `(${[m.x1, m.y1, m.x2, m.y2, m.t1, m.t2].map(fmt).join(',')})`;

  /** Nouveau bloc pendant un glisser. */
  const dragBlock = (d: Drag, p: Pt, shift: boolean): LeadingBlock | null => {
    const s = d.v;
    let dx = p.x - d.start.x;
    let dy = p.y - d.start.y;
    if (shift && (d.kind === 'pos' || d.kind === 'move1' || d.kind === 'move2')) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    switch (d.kind) {
      case 'pos':
        if (s.move) {
          return setTag(
            block,
            'move',
            moveArgs({
              ...s.move,
              x1: s.move.x1 + dx,
              y1: s.move.y1 + dy,
              x2: s.move.x2 + dx,
              y2: s.move.y2 + dy,
            }),
          );
        }
        return setTag(block, 'pos', `(${fmt(s.pos.x + dx)},${fmt(s.pos.y + dy)})`);
      case 'move1':
        return s.move
          ? setTag(block, 'move', moveArgs({ ...s.move, x1: s.move.x1 + dx, y1: s.move.y1 + dy }))
          : null;
      case 'move2': {
        const m = s.move ?? {
          x1: s.pos.x,
          y1: s.pos.y,
          x2: s.pos.x,
          y2: s.pos.y,
          t1: 0,
          t2: Math.max(0, (line?.endMs ?? 0) - (line?.startMs ?? 0)),
        };
        return setTag(block, 'move', moveArgs({ ...m, x2: d.start.x + dx, y2: d.start.y + dy }));
      }
      case 'org':
        return setTag(block, 'org', `(${fmt(p.x)},${fmt(p.y)})`);
      case 'rotz': {
        const c = s.org ?? s.pos;
        const a0 = Math.atan2(d.start.y - c.y, d.start.x - c.x);
        const a1 = Math.atan2(p.y - c.y, p.x - c.x);
        let deg = s.frz - ((a1 - a0) * 180) / Math.PI;
        if (shift) deg = Math.round(deg / 15) * 15;
        return setTag(block, 'frz', fmt(((deg % 360) + 360) % 360));
      }
      case 'rotxy': {
        let out = setTag(block, 'frx', fmt(s.frx - (dy * sy) / 2));
        out = setTag(out, 'fry', fmt(s.fry + (dx * sx) / 2));
        return out;
      }
      case 'scale': {
        let fx = Math.max(0, s.fscx + (dx * sx) / 1.5);
        let fy = Math.max(0, s.fscy - (dy * sy) / 1.5);
        if (shift) fx = fy = Math.max(fx, fy);
        return setTag(setTag(block, 'fscx', fmt(fx)), 'fscy', fmt(fy));
      }
      case 'clipNew':
        return null;
      case 'clipCorner': {
        const r = s.clip?.rect;
        if (!r) return null;
        const n = { ...r };
        if (d.corner === 0 || d.corner === 3) n.x1 = p.x;
        else n.x2 = p.x;
        if (d.corner === 0 || d.corner === 1) n.y1 = p.y;
        else n.y2 = p.y;
        return clipRect(n, s.clip?.inverse ?? false);
      }
      case 'clipBody': {
        const r = s.clip?.rect;
        if (!r) return null;
        return clipRect(
          { x1: r.x1 + dx, y1: r.y1 + dy, x2: r.x2 + dx, y2: r.y2 + dy },
          s.clip?.inverse ?? false,
        );
      }
    }
  };

  function clipRect(r: { x1: number; y1: number; x2: number; y2: number }, inverse: boolean) {
    const args = `(${[
      Math.min(r.x1, r.x2),
      Math.min(r.y1, r.y2),
      Math.max(r.x1, r.x2),
      Math.max(r.y1, r.y2),
    ]
      .map((n) => fmt(Math.round(n)))
      .join(',')})`;
    return setTag(block, inverse ? 'iclip' : 'clip', args);
  }

  const beginDrag = (e: React.PointerEvent, kind: Drag['kind'], corner?: number) => {
    if (!canEdit || !v || !line) return;
    rootRef.current?.focus({ preventScroll: true });
    e.preventDefault();
    e.stopPropagation();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDrag({ kind, start: scriptPoint(e), v, ...(corner !== undefined ? { corner } : {}) });
    setEditingLine?.(line.id);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = scriptPoint(e, drag !== null);
    setCursor(p);
    if (!drag) return;
    if (drag.kind === 'clipNew') {
      setClipDraft((c) => (c ? { a: c.a, b: p } : { a: drag.start, b: p }));
      return;
    }
    const next = dragBlock(drag, p, e.shiftKey);
    if (next) {
      drag.last = next;
      editor.preview(() => next);
    }
  };

  const endDrag = () => {
    if (!drag) return;
    if (drag.kind === 'clipNew' && clipDraft) {
      const { a, b } = clipDraft;
      if (Math.abs(a.x - b.x) > 2 && Math.abs(a.y - b.y) > 2) {
        const next = clipRect(
          { x1: a.x, y1: a.y, x2: b.x, y2: b.y },
          drag.v.clip?.inverse ?? false,
        );
        editor.commit(() => next);
      }
      setClipDraft(null);
    } else if (drag.last) {
      const next = drag.last;
      editor.commit(() => next);
    }
    setDrag(null);
    setEditingLine?.(null);
  };

  /** Clic sur la vidéo hors poignée, selon l'outil. */
  const onBackgroundDown = (e: React.PointerEvent) => {
    // Focus sur la vidéo : les raccourcis du contexte Vidéo (A, S, D…) s'appliquent ensuite.
    rootRef.current?.focus({ preventScroll: true });
    if (!canEdit || !v || e.button !== 0) return;
    const p = scriptPoint(e);
    switch (tool) {
      case 'drag':
        // Cliquer-glisser n'importe où déplace la ligne (comme Aegisub).
        beginDrag(e, 'pos');
        return;
      case 'move': {
        // Le point d'arrivée se pose au clic, puis suit le pointeur tant qu'on garde appuyé.
        e.preventDefault();
        svgRef.current?.setPointerCapture?.(e.pointerId);
        const d: Drag = { kind: 'move2', start: p, v };
        const first = dragBlock(d, p, false);
        if (first) {
          d.last = first;
          editor.preview(() => first);
        }
        setDrag(d);
        if (line) setEditingLine?.(line.id);
        return;
      }
      case 'org':
        beginDrag(e, 'org');
        return;
      case 'rotz':
        beginDrag(e, 'rotz');
        return;
      case 'rotxy':
        beginDrag(e, 'rotxy');
        return;
      case 'scale':
        beginDrag(e, 'scale');
        return;
      case 'clip':
        e.preventDefault();
        svgRef.current?.setPointerCapture?.(e.pointerId);
        setDrag({ kind: 'clipNew', start: p, v });
        setClipDraft({ a: p, b: p });
        return;
      case 'vclip':
      case 'draw':
        setPoly((pts) => [...(pts ?? []), p]);
        return;
      case 'cross':
        return;
    }
  };

  const closePoly = () => {
    if (!poly || poly.length < (tool === 'draw' ? 2 : 3) || !v) {
      setPoly(null);
      return;
    }
    const drawing = pointsToDrawing(poly);
    if (tool === 'vclip') {
      const name = v.clip?.inverse ? 'iclip' : 'clip';
      editor.commit((b) => setTag(b, name, `(${drawing})`));
    } else {
      // Dessin : coordonnées absolues, ancré en haut à gauche à l'origine du script.
      editor.commit((b) => {
        let out = setTag(b, 'an', '7');
        out = setTag(out, 'pos', '(0,0)');
        out = setTag(out, 'p', '1');
        return { ...out, rest: drawing };
      });
    }
    setPoly(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!poly) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      closePoly();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setPoly(null);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      setPoly((pts) => (pts && pts.length > 1 ? pts.slice(0, -1) : null));
    }
  };

  const pos = v ? toScreen(v.pos) : null;
  const end = v?.move ? toScreen({ x: v.move.x2, y: v.move.y2 }) : null;
  const org = v ? toScreen(v.org ?? v.pos) : null;
  const rect = v?.clip?.rect;
  const rectS = rect
    ? { a: toScreen({ x: rect.x1, y: rect.y1 }), b: toScreen({ x: rect.x2, y: rect.y2 }) }
    : null;
  const vclipPts = v?.clip?.drawing ? drawingPoints(v.clip.drawing).map(toScreen) : null;
  const othersName = line ? editingByOthers[line.id] : undefined;
  const handle = (p: Pt, kind: Drag['kind'], cls: string, corner?: number) => (
    <rect
      className={`ms-assov__h ${cls}`}
      x={p.x - 5}
      y={p.y - 5}
      width={10}
      height={10}
      onPointerDown={(e) => beginDrag(e, kind, corner)}
    />
  );

  return (
    <div
      ref={rootRef}
      className={`ms-assov ms-assov--tool-${tool}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerLeave={() => !drag && setCursor(null)}
    >
      <svg
        ref={svgRef}
        className="ms-assov__svg"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(e) => {
          if (tool === 'vclip' || tool === 'draw') {
            closePoly();
            return;
          }
          if ((tool === 'cross' || tool === 'drag') && canEdit) {
            const p = scriptPoint(e);
            editor.commit((b) =>
              v?.move
                ? setTag(b, 'move', moveArgs({ ...v.move, x1: p.x, y1: p.y }))
                : setTag(b, 'pos', `(${fmt(p.x)},${fmt(p.y)})`),
            );
          }
        }}
      >
        {grid &&
          Array.from({ length: 35 }, (_, i) => {
            const step = (box.height / 36) * (i + 1);
            return (
              <line
                key={`h${i}`}
                className="ms-assov__grid"
                x1={0}
                x2={box.width}
                y1={step}
                y2={step}
              />
            );
          })}
        {grid &&
          Array.from({ length: Math.ceil(box.width / (box.height / 36)) }, (_, i) => {
            const step = (box.height / 36) * (i + 1);
            return (
              <line
                key={`v${i}`}
                className="ms-assov__grid"
                y1={0}
                y2={box.height}
                x1={step}
                x2={step}
              />
            );
          })}
        {safe && (
          <>
            <rect
              className="ms-assov__safe"
              x={box.width * 0.05}
              y={box.height * 0.05}
              width={box.width * 0.9}
              height={box.height * 0.9}
            />
            <rect
              className="ms-assov__safe ms-assov__safe--title"
              x={box.width * 0.1}
              y={box.height * 0.1}
              width={box.width * 0.8}
              height={box.height * 0.8}
            />
          </>
        )}
        {tool === 'cross' && cursor && (
          <>
            <line
              className="ms-assov__cross"
              x1={0}
              x2={box.width}
              y1={cursor.y * sy}
              y2={cursor.y * sy}
            />
            <line
              className="ms-assov__cross"
              y1={0}
              y2={box.height}
              x1={cursor.x * sx}
              x2={cursor.x * sx}
            />
            <text className="ms-assov__coord" x={cursor.x * sx + 8} y={cursor.y * sy - 8}>
              {fmt(cursor.x)}, {fmt(cursor.y)}
            </text>
          </>
        )}
        {others.map((o) => {
          const p = toScreen(o.pos);
          const color = colorFor(o.name);
          return (
            <g key={o.id} className="ms-assov__other" style={{ color }}>
              <rect x={p.x - 60} y={p.y - 34} width={120} height={34} />
              <text x={p.x - 58} y={p.y - 38}>
                {o.name}
              </text>
            </g>
          );
        })}
        {rectS && (
          <g className={`ms-assov__clip${v?.clip?.inverse ? ' ms-assov__clip--inv' : ''}`}>
            <rect
              x={Math.min(rectS.a.x, rectS.b.x)}
              y={Math.min(rectS.a.y, rectS.b.y)}
              width={Math.abs(rectS.b.x - rectS.a.x)}
              height={Math.abs(rectS.b.y - rectS.a.y)}
              onPointerDown={(e) => tool === 'clip' && beginDrag(e, 'clipBody')}
            />
            {tool === 'clip' && (
              <>
                {handle(rectS.a, 'clipCorner', 'ms-assov__h--clip', 0)}
                {handle({ x: rectS.b.x, y: rectS.a.y }, 'clipCorner', 'ms-assov__h--clip', 1)}
                {handle(rectS.b, 'clipCorner', 'ms-assov__h--clip', 2)}
                {handle({ x: rectS.a.x, y: rectS.b.y }, 'clipCorner', 'ms-assov__h--clip', 3)}
              </>
            )}
          </g>
        )}
        {clipDraft && (
          <rect
            className="ms-assov__clip-draft"
            x={Math.min(clipDraft.a.x, clipDraft.b.x) * sx}
            y={Math.min(clipDraft.a.y, clipDraft.b.y) * sy}
            width={Math.abs(clipDraft.b.x - clipDraft.a.x) * sx}
            height={Math.abs(clipDraft.b.y - clipDraft.a.y) * sy}
          />
        )}
        {vclipPts && vclipPts.length > 1 && (
          <polygon
            className={`ms-assov__vclip${v?.clip?.inverse ? ' ms-assov__clip--inv' : ''}`}
            points={vclipPts.map((p) => `${p.x},${p.y}`).join(' ')}
          />
        )}
        {poly && (
          <>
            <polyline
              className="ms-assov__poly"
              points={[...poly, ...(cursor ? [cursor] : [])]
                .map((p) => `${p.x * sx},${p.y * sy}`)
                .join(' ')}
            />
            {poly.map((p, i) => (
              <circle key={i} className="ms-assov__pt" cx={p.x * sx} cy={p.y * sy} r={4} />
            ))}
          </>
        )}
        {pos && v && (
          <g className="ms-assov__line">
            {end && <line className="ms-assov__move" x1={pos.x} y1={pos.y} x2={end.x} y2={end.y} />}
            {(tool === 'rotz' || tool === 'org') && org && (
              <>
                <circle className="ms-assov__ring" cx={org.x} cy={org.y} r={48} />
                <line
                  className="ms-assov__ring-hand"
                  x1={org.x}
                  y1={org.y}
                  x2={org.x + 48 * Math.cos((-v.frz * Math.PI) / 180)}
                  y2={org.y + 48 * Math.sin((-v.frz * Math.PI) / 180)}
                />
              </>
            )}
            {tool === 'rotxy' && (
              <ellipse
                className="ms-assov__ring"
                cx={pos.x}
                cy={pos.y}
                rx={48 * Math.max(0.15, Math.abs(Math.cos((v.fry * Math.PI) / 180)))}
                ry={48 * Math.max(0.15, Math.abs(Math.cos((v.frx * Math.PI) / 180)))}
              />
            )}
            {tool === 'scale' && (
              <>
                <line
                  className="ms-assov__scale"
                  x1={pos.x}
                  y1={pos.y}
                  x2={pos.x + v.fscx / 2}
                  y2={pos.y}
                />
                <line
                  className="ms-assov__scale"
                  x1={pos.x}
                  y1={pos.y}
                  x2={pos.x}
                  y2={pos.y - v.fscy / 2}
                />
                {handle({ x: pos.x + v.fscx / 2, y: pos.y }, 'scale', 'ms-assov__h--scale')}
                {handle({ x: pos.x, y: pos.y - v.fscy / 2 }, 'scale', 'ms-assov__h--scale')}
              </>
            )}
            {handle(pos, v.move ? 'move1' : 'pos', 'ms-assov__h--pos')}
            {end && handle(end, 'move2', 'ms-assov__h--end')}
            {(tool === 'org' || tool === 'rotz' || v.org) && org && (
              <circle
                className="ms-assov__h ms-assov__h--org"
                cx={org.x}
                cy={org.y}
                r={6}
                onPointerDown={(e) => beginDrag(e, 'org')}
              />
            )}
            {othersName && (
              <text className="ms-assov__busy" x={pos.x + 10} y={pos.y + 22}>
                {t('ass.editingBy', { name: othersName })}
              </text>
            )}
          </g>
        )}
      </svg>
      <div className="ms-assov__tools" role="toolbar">
        {TOOLS.map((x) => (
          <button
            key={x.id}
            type="button"
            className={tool === x.id ? 'ms-assov__on' : undefined}
            title={`${t(`ass.tool.${x.id}`)}${x.key ? ` (${x.key})` : ''}`}
            aria-label={t(`ass.tool.${x.id}`)}
            aria-pressed={tool === x.id}
            onClick={() => setTool(x.id)}
          >
            {x.icon}
          </button>
        ))}
        <span className="ms-assov__sep" />
        <button
          type="button"
          className={grid ? 'ms-assov__on' : undefined}
          title={t('ass.grid')}
          aria-label={t('ass.grid')}
          aria-pressed={grid}
          onClick={() => setGrid(!grid)}
        >
          #
        </button>
        <button
          type="button"
          className={safe ? 'ms-assov__on' : undefined}
          title={t('ass.safeZones')}
          aria-label={t('ass.safeZones')}
          aria-pressed={safe}
          onClick={() => setSafe(!safe)}
        >
          ▭
        </button>
      </div>
      {(tool === 'vclip' || tool === 'draw') && (
        <div className="ms-assov__hint">{t('ass.vclipHint')}</div>
      )}
      {toggleButton}
    </div>
  );
}
