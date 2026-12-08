/** PNG minimal (vignettes de l'aperçu, images de contrôle) et tracé des boîtes détectées. */
import { deflateSync } from 'node:zlib';
import type { TextBox } from './engine';
import type { Rgb } from './image';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(img: Rgb): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((img.width * 3 + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw[y * (img.width * 3 + 1)] = 0;
    raw.set(
      img.data.subarray(y * img.width * 3, (y + 1) * img.width * 3),
      y * (img.width * 3 + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** Copie de l'image avec le contour des boîtes en orange. */
export function drawBoxes(img: Rgb, boxes: TextBox[]): Rgb {
  const out: Rgb = { width: img.width, height: img.height, data: new Uint8Array(img.data) };
  const put = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= out.width || y >= out.height) return;
    const p = (y * out.width + x) * 3;
    out.data[p] = 240;
    out.data[p + 1] = 160;
    out.data[p + 2] = 48;
  };
  for (const b of boxes) {
    const x0 = Math.round(b.x0);
    const x1 = Math.round(b.x1) - 1;
    const y0 = Math.round(b.y0);
    const y1 = Math.round(b.y1) - 1;
    for (let x = x0; x <= x1; x++) {
      put(x, y0);
      put(x, y1);
    }
    for (let y = y0; y <= y1; y++) {
      put(x0, y);
      put(x1, y);
    }
  }
  return out;
}
