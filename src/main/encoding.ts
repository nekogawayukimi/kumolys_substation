import type { OpenedFile } from '../shared/ipc';

/** Décode un fichier de sous-titres : BOM UTF-8/UTF-16, sinon UTF-8 (repli Windows-1252). */
export function decodeSubtitle(buf: Buffer): { text: string; encoding: OpenedFile['encoding'] } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return { text: buf.subarray(3).toString('utf8'), encoding: 'utf-8-bom' };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff)
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8' };
  } catch {
    // Anciens fichiers .srt/.ass écrits sous Windows : on les relit en Windows-1252 et on
    // les réenregistre en UTF-8.
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'utf-8' };
  }
}

/** Encode le texte comme le fichier d'origine (UTF-8 par défaut). */
export function encodeSubtitle(text: string, encoding: OpenedFile['encoding']): Buffer {
  switch (encoding) {
    case 'utf-8-bom':
      return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
    case 'utf-16le':
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    case 'utf-16be': {
      const le = Buffer.from(text, 'utf16le');
      for (let i = 0; i + 1 < le.length; i += 2) {
        const a = le[i]!;
        le[i] = le[i + 1]!;
        le[i + 1] = a;
      }
      return Buffer.concat([Buffer.from([0xfe, 0xff]), le]);
    }
    default:
      return Buffer.from(text, 'utf8');
  }
}
