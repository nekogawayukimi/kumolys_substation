/**
 * Écriture minimale de .sup (tests seulement) : une image par sous-titre, palette de quatre
 * couleurs (transparent, blanc, noir, couleur), puis un effacement.
 */
export interface TestCue {
  startMs: number;
  endMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Indice de palette (0 à 3) de chaque pixel. */
  pixels: Uint8Array;
  forced?: boolean;
}

function seg(pts: number, type: number, body: number[]): number[] {
  return [
    0x50,
    0x47,
    (pts >>> 24) & 255,
    (pts >>> 16) & 255,
    (pts >>> 8) & 255,
    pts & 255,
    0,
    0,
    0,
    0,
    type,
    (body.length >> 8) & 255,
    body.length & 255,
    ...body,
  ];
}

const u16 = (v: number) => [(v >> 8) & 255, v & 255];

export function encodeRle(pixels: Uint8Array, width: number, height: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const c = pixels[y * width + x] ?? 0;
      let n = 1;
      while (x + n < width && pixels[y * width + x + n] === c && n < 16383) n++;
      if (c !== 0 && n < 3) for (let k = 0; k < n; k++) out.push(c);
      else if (c === 0) out.push(0, ...(n < 64 ? [n] : [0x40 | (n >> 8), n & 255]));
      else out.push(0, ...(n < 64 ? [0x80 | n, c] : [0xc0 | (n >> 8), n & 255, c]));
      x += n;
    }
    out.push(0, 0);
  }
  return out;
}

export function encodePgs(cues: TestCue[], screen = { width: 1920, height: 1080 }): Uint8Array {
  const bytes: number[] = [];
  cues.forEach((c, i) => {
    const pts = c.startMs * 90;
    bytes.push(
      ...seg(pts, 0x16, [
        ...u16(screen.width),
        ...u16(screen.height),
        0x10,
        ...u16(i * 2),
        0x80,
        0,
        0,
        1,
        ...u16(0),
        0,
        c.forced ? 0x40 : 0,
        ...u16(c.x),
        ...u16(c.y),
      ]),
      ...seg(pts, 0x17, [1, 0, ...u16(c.x), ...u16(c.y), ...u16(c.width), ...u16(c.height)]),
      // Blanc (Y 235), noir (Y 16), jaune.
      ...seg(pts, 0x14, [0, 0, 1, 235, 128, 128, 255, 2, 16, 128, 128, 255, 3, 210, 146, 16, 255]),
    );
    const rle = encodeRle(c.pixels, c.width, c.height);
    const len = rle.length + 4;
    bytes.push(
      ...seg(pts, 0x15, [
        ...u16(0),
        0,
        0xc0,
        (len >> 16) & 255,
        (len >> 8) & 255,
        len & 255,
        ...u16(c.width),
        ...u16(c.height),
        ...rle,
      ]),
      ...seg(pts, 0x80, []),
    );
    const end = c.endMs * 90;
    bytes.push(
      ...seg(end, 0x16, [
        ...u16(screen.width),
        ...u16(screen.height),
        0x10,
        ...u16(i * 2 + 1),
        0,
        0,
        0,
        0,
      ]),
      ...seg(end, 0x17, [1, 0, ...u16(c.x), ...u16(c.y), ...u16(c.width), ...u16(c.height)]),
      ...seg(end, 0x80, []),
    );
  });
  return new Uint8Array(bytes);
}
