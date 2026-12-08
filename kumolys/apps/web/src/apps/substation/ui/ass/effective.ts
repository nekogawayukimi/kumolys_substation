import type { SubtitleLine, SubtitleStyle } from '@kumolys/subtitle-core';
import {
  assAlphaToOpacity,
  assColorToHex,
  defaultPosition,
  getTag,
  parseArgs,
  parseNumber,
  styleColorToHex,
  type LeadingBlock,
} from './overrideTags';

export interface Move {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t1: number;
  t2: number;
}

export interface Clip {
  inverse: boolean;
  /** Rectangle en coordonnées du script, ou `null` pour une découpe vectorielle. */
  rect: { x1: number; y1: number; x2: number; y2: number } | null;
  /** Dessin d'une découpe vectorielle (`m 10 10 l …`). */
  drawing: string | null;
}

/** Valeurs en vigueur pour la ligne : balise si présente, sinon style. */
export interface Effective {
  an: number;
  pos: { x: number; y: number };
  hasPos: boolean;
  move: Move | null;
  org: { x: number; y: number } | null;
  frz: number;
  frx: number;
  fry: number;
  fscx: number;
  fscy: number;
  fn: string;
  fs: number;
  colors: { c: string; c2: string; c3: string; c4: string };
  opacity: number;
  bord: number;
  shad: number;
  blur: number;
  fad: { in: number; out: number } | null;
  transforms: string[];
  clip: Clip | null;
}

export function effectiveValues(
  block: LeadingBlock,
  line: SubtitleLine,
  style: SubtitleStyle | null,
  playResX: number,
  playResY: number,
): Effective {
  const an = parseNumber(getTag(block, 'an')) ?? style?.alignment ?? 2;
  const moveArgs = parseArgs(getTag(block, 'move'));
  const move: Move | null =
    moveArgs.length >= 4
      ? {
          x1: moveArgs[0] ?? 0,
          y1: moveArgs[1] ?? 0,
          x2: moveArgs[2] ?? 0,
          y2: moveArgs[3] ?? 0,
          t1: moveArgs[4] ?? 0,
          t2: moveArgs[5] ?? Math.max(0, line.endMs - line.startMs),
        }
      : null;
  const posArgs = parseArgs(getTag(block, 'pos'));
  const marginL = line.marginL || style?.marginL || 0;
  const marginR = line.marginR || style?.marginR || 0;
  const marginV = line.marginV || style?.marginV || 0;
  const hasPos = posArgs.length >= 2 || move !== null;
  const pos =
    posArgs.length >= 2
      ? { x: posArgs[0] ?? 0, y: posArgs[1] ?? 0 }
      : move
        ? { x: move.x1, y: move.y1 }
        : defaultPosition(an, playResX, playResY, marginL, marginR, marginV);
  const orgArgs = parseArgs(getTag(block, 'org'));
  const fadArgs = parseArgs(getTag(block, 'fad'));
  const clipRaw = getTag(block, 'clip') ?? getTag(block, 'iclip');
  let clip: Clip | null = null;
  if (clipRaw !== undefined) {
    const inverse = getTag(block, 'iclip') !== undefined;
    const nums = parseArgs(clipRaw);
    const inner = clipRaw.replace(/^\(|\)$/g, '');
    clip =
      nums.length === 4 && !/[a-z]/i.test(inner)
        ? {
            inverse,
            rect: { x1: nums[0] ?? 0, y1: nums[1] ?? 0, x2: nums[2] ?? 0, y2: nums[3] ?? 0 },
            drawing: null,
          }
        : { inverse, rect: null, drawing: inner.replace(/^\d+\s*,\s*/, '') };
  }
  return {
    an,
    pos,
    hasPos,
    move,
    org: orgArgs.length >= 2 ? { x: orgArgs[0] ?? 0, y: orgArgs[1] ?? 0 } : null,
    frz: parseNumber(getTag(block, 'frz')) ?? style?.angle ?? 0,
    frx: parseNumber(getTag(block, 'frx')) ?? 0,
    fry: parseNumber(getTag(block, 'fry')) ?? 0,
    fscx: parseNumber(getTag(block, 'fscx')) ?? style?.scaleX ?? 100,
    fscy: parseNumber(getTag(block, 'fscy')) ?? style?.scaleY ?? 100,
    fn: getTag(block, 'fn') ?? style?.fontName ?? 'Arial',
    fs: parseNumber(getTag(block, 'fs')) ?? style?.fontSize ?? 48,
    colors: {
      c:
        assColorToHex(getTag(block, 'c')) ??
        (style ? styleColorToHex(style.primaryColour) : '#ffffff'),
      c2:
        assColorToHex(getTag(block, '2c')) ??
        (style ? styleColorToHex(style.secondaryColour) : '#ff0000'),
      c3:
        assColorToHex(getTag(block, '3c')) ??
        (style ? styleColorToHex(style.outlineColour) : '#000000'),
      c4:
        assColorToHex(getTag(block, '4c')) ??
        (style ? styleColorToHex(style.backColour) : '#000000'),
    },
    opacity: assAlphaToOpacity(getTag(block, 'alpha')) ?? 100,
    bord: parseNumber(getTag(block, 'bord')) ?? style?.outline ?? 2,
    shad: parseNumber(getTag(block, 'shad')) ?? style?.shadow ?? 0,
    blur: parseNumber(getTag(block, 'blur')) ?? 0,
    fad: fadArgs.length >= 2 ? { in: fadArgs[0] ?? 0, out: fadArgs[1] ?? 0 } : null,
    transforms: block.tags.filter((t) => t.name === 't').map((t) => t.args),
    clip,
  };
}

/** Libellé de l'alignement (\an) pour l'aide du panneau. */
export const AN_KEYS: Record<number, string> = {
  1: 'ass.an.1',
  2: 'ass.an.2',
  3: 'ass.an.3',
  4: 'ass.an.4',
  5: 'ass.an.5',
  6: 'ass.an.6',
  7: 'ass.an.7',
  8: 'ass.an.8',
  9: 'ass.an.9',
};
