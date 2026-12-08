/**
 * Lit les métadonnées (metadata_props) d'un fichier ONNX sans dépendance : ONNX Runtime pour
 * Node ne les expose pas, et le dictionnaire de reconnaissance de PaddleOCR y est rangé.
 * ModelProto : champ 14 = StringStringEntryProto { 1 : clé, 2 : valeur }.
 */

function varint(buf: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let shift = 0;
  for (;;) {
    if (pos >= buf.length) throw new Error('ONNX tronqué.');
    const b = buf[pos++]!;
    result += (b & 0x7f) * 2 ** shift;
    if (b < 0x80) return [result, pos];
    shift += 7;
    if (shift > 63) throw new Error('ONNX invalide.');
  }
}

function skip(buf: Uint8Array, pos: number, wire: number): number {
  switch (wire) {
    case 0:
      return varint(buf, pos)[1];
    case 1:
      return pos + 8;
    case 2: {
      const [len, p] = varint(buf, pos);
      return p + len;
    }
    case 5:
      return pos + 4;
    default:
      throw new Error('ONNX invalide.');
  }
}

export function readOnnxMetadata(buf: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos < buf.length) {
    const [tag, p] = varint(buf, pos);
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 14 && wire === 2) {
      const [len, start] = varint(buf, p);
      const end = start + len;
      let q = start;
      let key = '';
      let value = '';
      while (q < end) {
        const [t, r] = varint(buf, q);
        const [l, s] = varint(buf, r);
        const text = decoder.decode(buf.subarray(s, s + l));
        if (t >> 3 === 1) key = text;
        else if (t >> 3 === 2) value = text;
        q = s + l;
      }
      out[key] = value;
      pos = end;
    } else {
      pos = skip(buf, p, wire);
    }
  }
  return out;
}
