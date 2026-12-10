import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PRODUCT, type UpdateFile } from './manifest';

/**
 * Application d'une mise à jour déjà vérifiée (maquettes « installateurs », écran 2, note 4).
 * Chaque fonction lance ce qu'il faut puis rend la main : l'app se ferme juste après.
 */

/** Format de l'installation en cours (pour choisir le bon fichier sous Linux). */
export function installKind(
  platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
): 'dmg' | 'nsis' | 'appimage' | 'deb' | 'rpm' {
  if (platform === 'darwin') return 'dmg';
  if (platform === 'win32') return 'nsis';
  if (env.APPIMAGE) return 'appimage';
  if (exists(`/var/lib/dpkg/info/${PRODUCT}.list`)) return 'deb';
  return 'rpm';
}

/** Chemin du paquet .app en cours (…/Kumolys Substation.app). */
export function macBundle(execPath: string): string {
  return path.resolve(execPath, '../../..');
}

/** Script shell qui attend la fin de l'app, remplace le .app puis la relance. */
export function macSwapScript(pid: number, zip: string, bundle: string, relaunch = true): string {
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const tmp = `${bundle}.update`;
  return [
    '#!/bin/sh',
    'set -e',
    `while kill -0 ${pid} 2>/dev/null; do sleep 0.2; done`,
    `rm -rf ${q(tmp)}`,
    `mkdir -p ${q(tmp)}`,
    `/usr/bin/ditto -x -k ${q(zip)} ${q(tmp)}`,
    `NEW=$(/usr/bin/find ${q(tmp)} -maxdepth 1 -name '*.app' | head -n 1)`,
    `rm -rf ${q(`${bundle}.old`)}`,
    `mv ${q(bundle)} ${q(`${bundle}.old`)}`,
    `mv "$NEW" ${q(bundle)} || mv ${q(`${bundle}.old`)} ${q(bundle)}`,
    `rm -rf ${q(`${bundle}.old`)} ${q(tmp)} ${q(path.dirname(zip))}`,
    ...(relaunch ? [`/usr/bin/open ${q(bundle)}`] : []),
    '',
  ].join('\n');
}

/** Arguments de PowerShell qui lancent l'installateur en administrateur (UAC). */
export function nsisElevatedArgs(file: string, relaunch: boolean): string[] {
  const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;
  const args = ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])].map(quote).join(',');
  const command = `Start-Process -FilePath ${quote(file)} -ArgumentList @(${args}) -Verb RunAs`;
  return [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle',
    'Hidden',
    '-EncodedCommand',
    Buffer.from(command, 'utf16le').toString('base64'),
  ];
}

function detached(cmd: string, args: string[]): void {
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  // Programme absent (pkexec…) : l'erreur ne doit pas faire planter l'app.
  child.on('error', () => undefined);
  child.unref();
}

/**
 * `relaunch` : « Redémarrer maintenant » relance l'app ; « À la fermeture de l'app » non.
 */
export async function applyUpdate(
  file: string,
  entry: UpdateFile,
  execPath: string,
  relaunch: boolean,
): Promise<void> {
  switch (entry.kind) {
    case 'mac-zip': {
      // Pas de Squirrel.Mac : il refuse les apps signées ad hoc. Le fichier téléchargé par l'app
      // n'a pas l'attribut de quarantaine : « Ouvrir quand même » n'est pas redemandé.
      const script = path.join(path.dirname(file), 'swap.sh');
      await writeFile(script, macSwapScript(process.pid, file, macBundle(execPath), relaunch), {
        mode: 0o700,
      });
      detached('/bin/sh', [script]);
      return;
    }
    case 'nsis':
      // Installateur signé SignPath, en silencieux ; il relance l'app une fois fini. Installé
      // pour tous les utilisateurs (1.1.1), il exige les droits d'administrateur : lancé par
      // Start-Process -Verb RunAs, Windows les demande (un lancement direct échouerait).
      detached('powershell.exe', nsisElevatedArgs(file, relaunch));
      return;
    case 'appimage': {
      const current = process.env.APPIMAGE;
      if (!current) throw new Error('APPIMAGE absent');
      const next = `${current}.new`;
      await copyFile(file, next);
      await chmod(next, 0o755);
      await rename(next, current);
      if (relaunch) detached(current, []);
      return;
    }
    case 'deb':
      // Mot de passe administrateur demandé par la fenêtre du système (polkit).
      detached('pkexec', ['apt-get', 'install', '-y', file]);
      return;
    case 'rpm':
      detached('pkexec', ['rpm', '-U', file]);
      return;
    default:
      throw new Error(`Format non pris en charge : ${entry.kind}`);
  }
}
