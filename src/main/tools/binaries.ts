import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Programmes livrés avec l'app (FFmpeg, ffprobe, whisper.cpp), rangés par
 * scripts/fetch-binaries.mjs dans `vendor/bin/<système>-<processeur>/` puis copiés par
 * electron-builder dans `resources/bin/`. En développement, `KUMOLYS_BIN_DIR` ou le PATH
 * servent de repli (FFmpeg du système).
 */
export interface BinaryDirs {
  /** Dossier des programmes de l'app installée (`process.resourcesPath/bin`). */
  packaged?: string;
  /** Racine du dépôt (développement). */
  repo?: string;
  env?: NodeJS.ProcessEnv;
}

const exe = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name);

export function binDirs(opts: BinaryDirs): string[] {
  const env = opts.env ?? process.env;
  const dirs: string[] = [];
  if (opts.packaged) dirs.push(opts.packaged);
  if (opts.repo)
    dirs.push(path.join(opts.repo, 'vendor', 'bin', `${process.platform}-${process.arch}`));
  if (env.KUMOLYS_BIN_DIR) dirs.push(env.KUMOLYS_BIN_DIR);
  return dirs;
}

/** Chemin d'un programme : d'abord ceux de l'app, puis le PATH. */
export function findBinary(name: string, opts: BinaryDirs, sub = ''): string | null {
  for (const dir of binDirs(opts)) {
    const file = path.join(dir, sub, exe(name));
    if (existsSync(file)) return file;
  }
  if (sub) return null;
  const env = opts.env ?? process.env;
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, exe(name));
    if (existsSync(file)) return file;
  }
  return null;
}
