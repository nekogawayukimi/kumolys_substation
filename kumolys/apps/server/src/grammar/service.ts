import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Correcteur de Kumolys Substation (maquettes validées par Yukimi le 09/12/2026) : LanguageTool
 * (LGPL-2.1+) dans un petit serveur Java local (vendor/grammar), lancé comme processus enfant à
 * la première vérification et arrêté après 10 minutes sans demande. N'écoute que sur 127.0.0.1
 * et exige un jeton tiré au hasard à chaque lancement.
 */

/** Dossier du correcteur construit (vendor/grammar/build.sh) : `grammar/` à la racine. */
export function defaultGrammarDir(): string {
  return (
    process.env.KUMOLYS_GRAMMAR_DIR ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../grammar')
  );
}

/** Langues livrées (codes de LanguageTool). Le russe reste au vérificateur Hunspell. */
export const GRAMMAR_LANGUAGES = [
  'fr',
  'fr-FR',
  'fr-BE',
  'fr-CH',
  'fr-CA',
  'en',
  'en-US',
  'en-GB',
  'en-CA',
  'en-AU',
  'es',
  'it',
] as const;

export function isGrammarLanguage(code: string): boolean {
  return (GRAMMAR_LANGUAGES as readonly string[]).includes(code);
}

/** Une détection, telle que LanguageTool la donne (le client la classe en quatre familles). */
export interface GrammarMatch {
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  ruleId: string;
  ruleDescription: string;
  categoryId: string;
  categoryName: string;
  issueType: string;
  url?: string;
  replacements: string[];
}

export interface GrammarRequest {
  language: string;
  texts: string[];
  picky?: boolean;
  disabledRules?: string[];
  disabledCategories?: string[];
}

export class GrammarUnavailable extends Error {}

export interface GrammarOptions {
  dir: string;
  /** Java à utiliser si le dossier n'a pas de jre/ (par défaut : celui du système). */
  java?: string;
  /** Mémoire maximale de Java (option -Xmx). */
  maxHeap?: string;
  idleMs?: number;
  /**
   * Journal (celui du serveur dans Kumolys) ; injecté pour que l'app de bureau reprenne ce
   * fichier tel quel (scripts/sync-kumolys.mjs de kumolys_substation).
   */
  log: GrammarLog;
}

export interface GrammarLog {
  debug(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

const START_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 120_000;

/** Version majeure d'un Java (« 17 », « 21 »), ou 0 s'il ne répond pas. */
function javaMajor(java: string): Promise<number> {
  return new Promise((resolve) => {
    execFile(java, ['-version'], { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) return resolve(0);
      const m = /version "(\d+)(?:\.(\d+))?/.exec(`${stderr}${stdout}`);
      if (!m) return resolve(0);
      const major = Number(m[1]);
      resolve(major === 1 ? Number(m[2] ?? 0) : major);
    });
  });
}

export class GrammarService {
  private child: ChildProcess | null = null;
  private port = 0;
  private token = '';
  private starting: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private javaChecked: Promise<string | null> | null = null;

  constructor(readonly options: GrammarOptions) {}

  /** Les fichiers du correcteur sont là (Java est vérifié au premier lancement). */
  installed(): boolean {
    return existsSync(path.join(this.options.dir, 'lib', 'kumolys-grammar.jar'));
  }

  private java(): Promise<string | null> {
    this.javaChecked ??= (async () => {
      const bundled = path.join(
        this.options.dir,
        'jre',
        'bin',
        process.platform === 'win32' ? 'java.exe' : 'java',
      );
      const candidates = [
        ...(existsSync(bundled) ? [bundled] : []),
        ...(this.options.java ? [this.options.java] : []),
        ...(process.env.JAVA_HOME ? [path.join(process.env.JAVA_HOME, 'bin', 'java')] : []),
        'java',
      ];
      for (const java of candidates) {
        if ((await javaMajor(java)) >= 17) return java;
      }
      this.options.log.warn(
        'Correcteur : aucun Java 17 ou plus récent, orthographe seule (Hunspell).',
      );
      return null;
    })();
    return this.javaChecked;
  }

  /** Le moteur Java tourne (démarré par une vérification, pas encore arrêté). */
  running(): boolean {
    return this.child !== null && this.port > 0;
  }

  /** Le correcteur complet peut servir (fichiers présents et Java utilisable). */
  async available(): Promise<boolean> {
    return this.installed() && (await this.java()) !== null;
  }

  private async start(): Promise<void> {
    const java = await this.java();
    if (!this.installed() || !java) throw new GrammarUnavailable('Correcteur non installé.');
    this.token = randomBytes(24).toString('base64url');
    const lib = path.join(this.options.dir, 'lib', '*');
    const child = spawn(
      java,
      [
        `-Xmx${this.options.maxHeap ?? process.env.KUMOLYS_GRAMMAR_HEAP ?? '1g'}`,
        '-XX:+UseSerialGC',
        '-Djava.awt.headless=true',
        '-Dfile.encoding=UTF-8',
        '-cp',
        lib,
        'li.kumolys.grammar.Main',
        '0',
      ],
      {
        env: {
          PATH: process.env.PATH ?? '',
          HOME: process.env.HOME ?? '',
          KUMOLYS_GRAMMAR_TOKEN: this.token,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    this.child = child;
    child.stderr?.on('data', (d: Buffer) => {
      const text = d.toString().trim();
      if (text && !text.startsWith('Picked up'))
        this.options.log.debug('Correcteur', { output: text });
    });
    child.on('exit', (code) => {
      if (this.child === child) {
        this.child = null;
        this.port = 0;
        this.starting = null;
      }
      if (code) this.options.log.warn('Correcteur arrêté', { code });
    });
    this.port = await new Promise<number>((resolve, reject) => {
      let buffer = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new GrammarUnavailable('Le correcteur ne démarre pas.'));
      }, START_TIMEOUT_MS);
      child.stdout?.on('data', (d: Buffer) => {
        buffer += d.toString();
        const m = /READY (\d+)/.exec(buffer);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      child.once('exit', () => {
        clearTimeout(timer);
        reject(new GrammarUnavailable('Le correcteur s’est arrêté au démarrage.'));
      });
    });
  }

  private ensure(): Promise<void> {
    if (this.child && this.port) return Promise.resolve();
    this.starting ??= this.start().catch((err: unknown) => {
      this.starting = null;
      throw err;
    });
    return this.starting;
  }

  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), this.options.idleMs ?? 10 * 60_000);
    this.idleTimer.unref?.();
  }

  async check(request: GrammarRequest): Promise<GrammarMatch[][]> {
    await this.ensure();
    this.touch();
    const res = await fetch(`http://127.0.0.1:${this.port}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Kumolys-Token': this.token },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new GrammarUnavailable(`Correcteur : réponse ${res.status}.`);
    const body = (await res.json()) as { results: GrammarMatch[][] };
    return body.results;
  }

  stop(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.child?.kill();
    this.child = null;
    this.port = 0;
    this.starting = null;
  }
}
