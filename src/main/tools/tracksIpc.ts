import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import {
  subtitleTrackExtension,
  type MediaSubtitleTrack,
  type SubtitleTrackFormat,
} from '@kumolys/shared';
import { shareFile } from '../hostFiles';
import { TOOLS_IPC } from '../../shared/tools';
import { trackArgs } from './ffmpegArgs';
import type { Caller } from './ipc';
import type { MediaEngine } from './media';

/**
 * Pistes de sous-titres des vidéos de l'ordinateur (Fichier › Pistes de sous-titres d'une
 * vidéo) : liste par ffprobe, extraction par FFmpeg, écriture dans un dossier choisi par la
 * personne. La page ne voit jamais de chemin : dossiers et fichiers passent par des jetons.
 */
export interface TracksIpcDeps {
  media: MediaEngine;
  ffmpeg: () => string | null;
  localPath: (v: unknown) => string;
  chooseFolder: (e: IpcMainInvokeEvent, near?: string) => Promise<string | null>;
  showFolder: (dir: string) => void;
  handle: (
    channel: string,
    fn: (caller: Caller, e: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ) => void;
}

/** Plus gros fichier .sup accepté (un film entier en PGS tient en quelques dizaines de Mo). */
const MAX_PGS_BYTES = 256 * 2 ** 20;
const MAX_TEXT_BYTES = 64 * 2 ** 20;
const TIMEOUT_MS = 10 * 60_000;
const TEXT_CODECS = ['ass', 'ssa', 'subrip', 'srt', 'webvtt', 'ttml'];

/** Sortie binaire d'un programme (une piste PGS n'est pas du texte). */
function collect(
  bin: string,
  args: string[],
  max: number,
): Promise<{ code: number | null; out: Buffer; err: string; truncated: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let err = '';
    let truncated = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        truncated = true;
        child.kill('SIGKILL');
        return;
      }
      chunks.push(c);
    });
    child.stderr.on('data', (c: Buffer) => {
      if (err.length < 16_384) err += c.toString('utf8');
    });
    const done = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, out: Buffer.concat(chunks), err, truncated });
    };
    child.on('error', (e) => {
      err += String(e);
      done(-1);
    });
    child.on('close', done);
  });
}

/** Nom de fichier sans chemin ni caractère interdit (Windows compris). */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') throw new Error('Nom invalide.');
  // eslint-disable-next-line no-control-regex -- caractères de contrôle interdits dans un nom
  const name = v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim();
  if (!name || name === '.' || name === '..' || name.length > 240) throw new Error('Nom invalide.');
  return name;
}

/** « Épisode 01 (2).srt » : nom libre dans le dossier. */
async function freeName(dir: string, name: string): Promise<string> {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? name : `${base} (${i})${ext}`;
    const exists = await stat(path.join(dir, candidate)).then(
      () => true,
      () => false,
    );
    if (!exists) return candidate;
  }
  throw new Error('Aucun nom de fichier libre.');
}

export function registerTracksIpc(deps: TracksIpcDeps): void {
  /** Dossiers choisis (jeton → chemin), pour cette session de l'app. */
  const folders = new Map<string, string>();
  const folderToken = (dir: string) => {
    for (const [token, d] of folders) if (d === dir) return { token, label: dir };
    const token = randomUUID();
    folders.set(token, dir);
    return { token, label: dir };
  };
  const folderOf = (token: unknown) => {
    const dir = typeof token === 'string' ? folders.get(token) : undefined;
    if (!dir) throw new Error('Dossier inconnu.');
    return dir;
  };

  deps.handle(TOOLS_IPC.tracksList, async (_c, _e, file) => {
    const info = await deps.media.probe(deps.localPath(file));
    if (info.probeError) throw new Error(info.probeError);
    return { durationMs: Math.round(info.duration * 1000), tracks: info.subtitles };
  });

  deps.handle(TOOLS_IPC.tracksExtract, async (_c, _e, file, rawIndex, rawFormat) => {
    const input = deps.localPath(file);
    const index = Number(rawIndex);
    const format = String(rawFormat) as SubtitleTrackFormat;
    if (!['original', 'ass', 'srt', 'sup'].includes(format)) throw new Error('Format invalide.');
    const ffmpeg = deps.ffmpeg();
    if (!ffmpeg) throw new Error('FFmpeg est introuvable.');
    const info = await deps.media.probe(input);
    const track: MediaSubtitleTrack | undefined = info.subtitles.find((s) => s.index === index);
    if (!track) throw new Error('Piste de sous-titres introuvable.');
    const pgs = track.codec === 'hdmv_pgs_subtitle';
    if (track.bitmap && !pgs)
      throw new Error('Seules les pistes PGS en images sont prises en charge.');
    if (pgs && format !== 'original' && format !== 'sup')
      throw new Error('Une piste PGS sort en .sup.');
    if (!pgs && format === 'sup') throw new Error('Une piste texte ne sort pas en .sup.');
    // FFmpeg ne convertit pas le TTML : la piste sort telle quelle, l'éditeur la convertit.
    if (track.codec === 'ttml' && format !== 'original')
      throw new Error("Une piste TTML sort au format d'origine.");
    const extension = subtitleTrackExtension(track, format);
    // Une piste PGS sort toujours telle quelle (.sup) ; une piste texte, si on garde son format.
    const copy = pgs || (format === 'original' && TEXT_CODECS.includes(track.codec));
    const codec = copy ? 'copy' : extension === 'ass' ? 'ass' : 'srt';
    const muxer = extension === 'vtt' ? 'webvtt' : extension;
    const out = await collect(
      ffmpeg,
      trackArgs(input, index, codec, muxer),
      pgs ? MAX_PGS_BYTES : MAX_TEXT_BYTES,
    );
    if (out.code !== 0 || out.truncated) throw new Error('Extraction des sous-titres impossible.');
    return { data: new Uint8Array(out.out), extension };
  });

  deps.handle(TOOLS_IPC.tracksShare, (_c, _e, file) => shareFile(deps.localPath(file)));

  deps.handle(TOOLS_IPC.tracksFolder, async (_c, e, near) => {
    let start: string | undefined;
    try {
      start = near ? path.dirname(deps.localPath(near)) : undefined;
    } catch {
      start = undefined;
    }
    const dir = await deps.chooseFolder(e, start);
    return dir ? folderToken(dir) : null;
  });

  deps.handle(TOOLS_IPC.tracksFolderOf, (_c, _e, file) => {
    try {
      return folderToken(path.dirname(deps.localPath(file)));
    } catch {
      return null;
    }
  });

  deps.handle(TOOLS_IPC.tracksWrite, async (_c, _e, token, rawName, data, conflict) => {
    const dir = folderOf(token);
    const wanted = cleanName(rawName);
    if (!(data instanceof Uint8Array) || data.length > MAX_PGS_BYTES)
      throw new Error('Contenu invalide.');
    if (conflict === 'replace') {
      const handle = await open(path.join(dir, wanted), 'w', 0o644);
      try {
        await handle.writeFile(data);
      } finally {
        await handle.close();
      }
      return wanted;
    }
    // O_EXCL : jamais d'écrasement, même si un fichier apparaît entre-temps.
    for (let attempt = 0; attempt < 5; attempt++) {
      const name = await freeName(dir, wanted);
      try {
        const handle = await open(
          path.join(dir, name),
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
          0o644,
        );
        try {
          await handle.writeFile(data);
        } finally {
          await handle.close();
        }
        return name;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      }
    }
    throw new Error('Aucun nom de fichier libre.');
  });

  deps.handle(TOOLS_IPC.tracksShow, (_c, _e, token) => {
    deps.showFolder(folderOf(token));
  });
}
