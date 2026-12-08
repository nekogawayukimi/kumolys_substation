import { createHash } from 'node:crypto';
import { open, readdir, readFile, rename, stat, writeFile, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { LocalFontInfo, FontPrefs } from '../shared/fonts';

/**
 * Polices installées sur l'ordinateur (Préférences › Polices, rendu ASS, Collecter les
 * polices) : lues directement dans les dossiers de polices du système et de la personne,
 * sans demande d'autorisation. Seuls les noms sont lus au départ (tables name, OS/2, head),
 * gardés dans un index pour ne relire que les fichiers nouveaux ou modifiés.
 */

const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i;
const MAX_FILES = 20000;
const MAX_DEPTH = 6;

/** Dossiers de polices de chaque système. */
export function fontDirs(platform = process.platform, home = os.homedir()): string[] {
  if (platform === 'win32') {
    const win = process.env.WINDIR ?? 'C:\\Windows';
    const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [path.join(win, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')];
  }
  if (platform === 'darwin')
    return [
      '/System/Library/Fonts',
      '/System/Library/Fonts/Supplemental',
      '/Library/Fonts',
      path.join(home, 'Library', 'Fonts'),
    ];
  return [
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    path.join(home, '.local', 'share', 'fonts'),
    path.join(home, '.fonts'),
  ];
}

async function listFiles(dir: string, out: string[], depth = 0): Promise<void> {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await listFiles(full, out, depth + 1);
    else if ((e.isFile() || e.isSymbolicLink()) && FONT_FILE.test(e.name)) out.push(full);
    if (out.length >= MAX_FILES) return;
  }
}

// ---- lecture des noms (sans charger tout le fichier)

interface Face {
  family: string;
  fullName: string;
  postscriptName: string;
  weight: number;
  italic: boolean;
}

function utf16be(b: Buffer): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i));
  return s;
}

/** Noms utiles de la table name (anglais d'abord, Windows puis Mac). */
export function readNames(name: Buffer): Record<number, string> {
  const count = name.readUInt16BE(2);
  const storage = name.readUInt16BE(4);
  const found: Record<number, { score: number; value: string }> = {};
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > name.length) break;
    const platform = name.readUInt16BE(rec);
    const lang = name.readUInt16BE(rec + 4);
    const id = name.readUInt16BE(rec + 6);
    const length = name.readUInt16BE(rec + 8);
    const offset = name.readUInt16BE(rec + 10);
    if (![1, 2, 4, 6, 16, 17].includes(id)) continue;
    const start = storage + offset;
    if (start + length > name.length) continue;
    const raw = name.subarray(start, start + length);
    let value: string;
    let score: number;
    if (platform === 3 || platform === 0) {
      value = utf16be(raw);
      score = platform === 3 && lang === 0x409 ? 3 : 2;
    } else if (platform === 1) {
      value = raw.toString('latin1');
      score = lang === 0 ? 1 : 0;
    } else continue;
    value = value.replace(/\0/g, '').trim();
    if (value && (!found[id] || found[id].score < score)) found[id] = { score, value };
  }
  return Object.fromEntries(Object.entries(found).map(([k, v]) => [Number(k), v.value]));
}

async function readAt(fd: Awaited<ReturnType<typeof open>>, pos: number, len: number) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fd.read(buf, 0, len, pos);
  return buf.subarray(0, bytesRead);
}

async function readFace(
  fd: Awaited<ReturnType<typeof open>>,
  offset: number,
): Promise<Face | null> {
  const head = await readAt(fd, offset, 12);
  if (head.length < 12) return null;
  const numTables = head.readUInt16BE(4);
  if (numTables > 200) return null;
  const dir = await readAt(fd, offset + 12, numTables * 16);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i + 16 <= dir.length; i += 16)
    tables.set(dir.toString('latin1', i, i + 4), {
      offset: dir.readUInt32BE(i + 8),
      length: dir.readUInt32BE(i + 12),
    });
  const nameT = tables.get('name');
  if (!nameT || nameT.length > 1 << 20) return null;
  const names = readNames(await readAt(fd, nameT.offset, nameT.length));
  const family = names[16] ?? names[1];
  if (!family) return null;
  const sub = names[17] ?? names[2] ?? 'Regular';
  let weight = /bold/i.test(sub) ? 700 : 400;
  let italic = /italic|oblique/i.test(sub);
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 64) {
    const b = await readAt(fd, os2.offset, 64);
    if (b.length >= 64) {
      const w = b.readUInt16BE(4);
      if (w >= 1 && w <= 1000) weight = w;
      italic = italic || (b.readUInt16BE(62) & 1) === 1;
    }
  }
  return {
    family,
    fullName: names[4] ?? `${family} ${sub}`,
    postscriptName: names[6] ?? '',
    weight,
    italic,
  };
}

/** Polices d'un fichier (plusieurs pour une collection .ttc). */
export async function readFontFile(file: string): Promise<Face[]> {
  const fd = await open(file, 'r');
  try {
    const sig = await readAt(fd, 0, 12);
    if (sig.length < 12) return [];
    if (sig.toString('latin1', 0, 4) === 'ttcf') {
      const n = Math.min(sig.readUInt32BE(8), 64);
      const offsets = await readAt(fd, 12, n * 4);
      const faces: Face[] = [];
      for (let i = 0; i + 4 <= offsets.length; i += 4) {
        const f = await readFace(fd, offsets.readUInt32BE(i));
        if (f) faces.push(f);
      }
      return faces;
    }
    const f = await readFace(fd, 0);
    return f ? [f] : [];
  } catch {
    return [];
  } finally {
    await fd.close();
  }
}

// ---- index et service

interface IndexEntry {
  mtime: number;
  size: number;
  faces: Face[];
}

export class LocalFonts {
  private scan: Promise<LocalFontInfo[]> | null = null;
  /** Clé opaque donnée à l'interface → fichier (jamais de chemin côté interface). */
  private readonly files = new Map<string, string>();

  constructor(
    private readonly indexFile: string,
    private readonly dirs: () => string[] = () => fontDirs(),
  ) {}

  list(): Promise<LocalFontInfo[]> {
    this.scan ??= this.doScan().catch(() => []);
    return this.scan;
  }

  /** Relit les dossiers (nouvelle police installée). */
  refresh(): Promise<LocalFontInfo[]> {
    this.scan = null;
    return this.list();
  }

  async read(key: string): Promise<Buffer> {
    const file = this.files.get(key);
    if (!file) throw new Error('Police inconnue.');
    return readFile(file);
  }

  private async doScan(): Promise<LocalFontInfo[]> {
    let index: Record<string, IndexEntry> = {};
    try {
      index = JSON.parse(await readFile(this.indexFile, 'utf8')) as Record<string, IndexEntry>;
    } catch {
      // premier passage
    }
    const all: string[] = [];
    for (const d of this.dirs()) await listFiles(d, all);
    const next: Record<string, IndexEntry> = {};
    const out: LocalFontInfo[] = [];
    this.files.clear();
    for (const file of [...new Set(all)]) {
      let st;
      try {
        st = await stat(file);
      } catch {
        continue;
      }
      const known = index[file];
      const entry =
        known && known.mtime === st.mtimeMs && known.size === st.size
          ? known
          : { mtime: st.mtimeMs, size: st.size, faces: await readFontFile(file) };
      next[file] = entry;
      const key = createHash('sha256').update(file).digest('hex').slice(0, 16);
      this.files.set(key, file);
      for (const f of entry.faces) out.push({ key, ...f });
    }
    try {
      const tmp = `${this.indexFile}.tmp`;
      await writeFile(tmp, JSON.stringify(next));
      await rename(tmp, this.indexFile);
    } catch {
      // index facultatif
    }
    return out.sort((a, b) => a.family.localeCompare(b.family) || a.weight - b.weight);
  }
}

// ---- préférences et cache des polices du cloud

export const DEFAULT_FONT_PREFS: FontPrefs = {
  attached: true,
  cloud: true,
  local: true,
  builtin: true,
  preferLocal: false,
  keepCloudCache: true,
};

export function cleanFontPrefs(raw: unknown): FontPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_FONT_PREFS };
  for (const k of Object.keys(out) as (keyof FontPrefs)[])
    if (typeof p[k] === 'boolean') out[k] = p[k];
  return out;
}

export class FontPrefsStore {
  private prefs: FontPrefs = { ...DEFAULT_FONT_PREFS };
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      this.prefs = cleanFontPrefs(JSON.parse(await readFile(this.file, 'utf8')));
    } catch {
      // réglages par défaut
    }
  }

  get(): FontPrefs {
    return this.prefs;
  }

  async set(patch: Partial<FontPrefs>): Promise<FontPrefs> {
    this.prefs = cleanFontPrefs({ ...this.prefs, ...patch });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.prefs), { mode: 0o600 });
    await rename(tmp, this.file);
    return this.prefs;
  }
}

/**
 * Polices du cloud gardées sur l'ordinateur pour travailler hors ligne : la liste de chaque
 * instance et les fichiers (adresse versionnée `?v=<empreinte>`, donc jamais périmés).
 */
export class CloudFontCache {
  constructor(private readonly dir: string) {}

  private file(origin: string, key: string): string {
    const h = createHash('sha256').update(`${origin}\n${key}`).digest('hex');
    return path.join(this.dir, h.slice(0, 2), h);
  }

  async get(origin: string, key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.file(origin, key));
    } catch {
      return null;
    }
  }

  async put(origin: string, key: string, data: Buffer): Promise<void> {
    const f = this.file(origin, key);
    try {
      await mkdir(path.dirname(f), { recursive: true });
      await writeFile(`${f}.tmp`, data);
      await rename(`${f}.tmp`, f);
    } catch {
      // cache facultatif
    }
  }

  async size(): Promise<number> {
    let total = 0;
    const walk = async (d: string) => {
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) await walk(full);
        else total += (await stat(full).catch(() => ({ size: 0 }))).size;
      }
    };
    await walk(this.dir);
    return total;
  }

  async clear(): Promise<void> {
    await rm(this.dir, { recursive: true, force: true });
  }
}

/** Appels de polices relayés vers une instance et gardés en cache. */
export const CLOUD_FONT_PATH = /^\/api\/v1\/fonts(\/\d+\/file)?$/;
