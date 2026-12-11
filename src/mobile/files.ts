import type { InstanceFile, OpenedFile, RecentEntry } from '../shared/ipc';

/** Décode un fichier de sous-titres : BOM UTF-8/UTF-16, sinon UTF-8 (repli Windows-1252). */
export function decodeSubtitle(buf: Uint8Array): {
  text: string;
  encoding: OpenedFile['encoding'];
} {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'utf-8-bom' };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff)
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'utf-8' };
  }
}

/** Encode le texte comme le fichier d'origine (UTF-8 par défaut). */
export function encodeSubtitle(text: string, encoding: OpenedFile['encoding']): Uint8Array {
  const utf16 = (bom: number[], littleEndian: boolean) => {
    const out = new Uint8Array(bom.length + text.length * 2);
    out.set(bom);
    const view = new DataView(out.buffer);
    for (let i = 0; i < text.length; i++)
      view.setUint16(bom.length + i * 2, text.charCodeAt(i), littleEndian);
    return out;
  };
  switch (encoding) {
    case 'utf-8-bom': {
      const body = new TextEncoder().encode(text);
      const out = new Uint8Array(body.length + 3);
      out.set([0xef, 0xbb, 0xbf]);
      out.set(body, 3);
      return out;
    }
    case 'utf-16le':
      return utf16([0xff, 0xfe], true);
    case 'utf-16be':
      return utf16([0xfe, 0xff], false);
    default:
      return new TextEncoder().encode(text);
  }
}

/** Type MIME proposé au sélecteur « Enregistrer sous » d'Android. */
export function subtitleMime(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ass':
    case 'ssa':
      return 'text/x-ssa';
    case 'srt':
      return 'application/x-subrip';
    case 'vtt':
      return 'text/vtt';
    case 'ttml':
    case 'ttml2':
    case 'dfxp':
    case 'xml':
      return 'application/ttml+xml';
    default:
      return 'application/octet-stream';
  }
}

export type RecentTarget =
  { kind: 'local'; uri: string } | { kind: 'instance'; origin: string; file: InstanceFile };

interface SavedRecent {
  id: string;
  name: string;
  where: string;
  at: number;
  target: RecentTarget;
}

const KEY = 'kumolys-substation.recents';
const MAX = 30;

function key(t: RecentTarget): string {
  return t.kind === 'local' ? `l:${t.uri}` : `i:${t.origin}|${t.file.space}|${t.file.path}`;
}

/** Récents de l'accueil : fichiers de l'appareil et des instances mêlés. */
export class MobileRecents {
  private read(): SavedRecent[] {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedRecent[];
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  add(target: RecentTarget, name: string, where: string, now = Date.now()): void {
    const id = key(target);
    const items = [{ id, name, where, at: now, target }, ...this.read().filter((r) => r.id !== id)];
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX)));
  }

  remove(id: string): void {
    localStorage.setItem(KEY, JSON.stringify(this.read().filter((r) => r.id !== id)));
  }

  get(id: string): SavedRecent | undefined {
    return this.read().find((r) => r.id === id);
  }

  list(): RecentEntry[] {
    return this.read().map((r) => ({
      id: r.id,
      name: r.name,
      where: r.where,
      host: r.target.kind === 'instance' ? new URL(r.target.origin).host : undefined,
      at: r.at,
    }));
  }
}
