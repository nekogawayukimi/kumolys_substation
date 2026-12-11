#!/usr/bin/env node
/**
 * Reprend de Kumolys l'éditeur Substation et ses paquets (cahier des charges, « Partage de code
 * avec Kumolys ») : seuls les fichiers atteints depuis les points d'entrée ci-dessous sont
 * copiés dans kumolys/, avec le commit d'origine dans kumolys/SYNC.json.
 *
 *   node scripts/sync-kumolys.mjs <dossier du dépôt kumolys>
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] ?? '../kumolys');
const out = path.resolve(import.meta.dirname, '..', 'kumolys');
const WEB = path.join(src, 'apps/web/src');

/** Points d'entrée de l'éditeur (relatifs à apps/web/src). */
const ENTRIES = [
  'apps/substation/SubstationContext.ts',
  'apps/substation/projectDoc.ts',
  'apps/substation/fileFormat.ts',
  'apps/substation/ui/routes/EditorPage.tsx',
  'apps/substation/ui/styles/theme.css',
  'apps/substation/kumolys.css',
  'apps/substation/ui/state/authStore.ts',
  'apps/substation/ui/state/settingsStore.ts',
  'apps/substation/ui/state/cpsSettingsStore.ts',
  'apps/substation/ui/types/file-system-access.d.ts',
  'apps/substation/SubstationPage.tsx',
  'apps/substation/SubstationHome.tsx',
  // Scripts Lua : Worker d'exécution (chargé par `new URL`) et réglages des préférences.
  'apps/substation/lua/worker.ts',
  'apps/substation/ui/components/Scripts/ScriptsSettings.tsx',
  'realtime.ts',
];
/** Dossiers repris en entier : fichiers lus par `import.meta.glob` (bibliothèques Lua). */
const DIRS = ['apps/substation/lua/include', 'apps/substation/lua/vendor'];
/**
 * Fichiers du serveur repris tels quels pour le processus principal de l'app (FFmpeg et
 * traduction IA sur l'ordinateur) : sans dépendance au reste du serveur.
 */
const SERVER_FILES = [
  'apps/server/src/media/probe.ts',
  'apps/server/src/media/peaks.ts',
  'apps/server/src/substation/aiTranslate.ts',
  'apps/server/src/grammar/service.ts',
];
/**
 * Sources du correcteur (LanguageTool + petit serveur Java) : scripts/build-grammar.sh les
 * construit dans vendor/grammar avec le Java minimal de la machine.
 */
const GRAMMAR_FILES = ['pom.xml', 'build.sh', 'README.md', 'src'];
/** Paquets repris en entier (sources TypeScript). */
const PACKAGES = ['shared', 'subtitle-core', 'subtitle-formats'];

const EXT = ['', '.ts', '.tsx', '.js', '/index.ts', '/index.tsx'];
const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]|@import\s+['"]([^'"]+)['"]|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g;

function resolveFile(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const e of EXT) {
    const f = base + e;
    if (existsSync(f) && !f.endsWith('/')) {
      try {
        readFileSync(f);
        return f;
      } catch {
        /* dossier */
      }
    }
  }
  return undefined;
}

const seen = new Set();
const missing = new Set();
const stack = ENTRIES.map((e) => path.join(WEB, e));
while (stack.length) {
  const file = stack.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  if (!/\.(tsx?|css)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
    if (!spec || !spec.startsWith('.')) continue;
    const clean = spec.replace(/\?.*$/, '');
    const target = resolveFile(file, clean);
    if (target) stack.push(target);
    else missing.add(`${path.relative(WEB, file)} → ${spec}`);
  }
}

rmSync(out, { recursive: true, force: true });
for (const file of seen) {
  if (/\.test\.tsx?$/.test(file)) continue;
  const rel = path.relative(src, file);
  const dest = path.join(out, rel);
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(file, dest);
}
for (const rel of DIRS) {
  cpSync(path.join(WEB, rel), path.join(out, 'apps/web/src', rel), { recursive: true });
}
for (const rel of SERVER_FILES) {
  const dest = path.join(out, rel);
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(path.join(src, rel), dest);
}
for (const rel of GRAMMAR_FILES) {
  cpSync(path.join(src, 'vendor/grammar', rel), path.join(out, 'grammar-engine', rel), {
    recursive: true,
  });
}
// Fichiers publics de l'éditeur (polices du rendu ASS par JASSUB, logo) : servis à la racine
// de l'interface (publicDir d'electron.vite.config.ts et vite.mobile.config.ts). Sans eux, les
// sous-titres ne s'affichaient pas sur la vidéo (1.1.1).
// Kozuka Gothic (police d'Adobe, propriétaire) reste hors de ce dépôt public : l'app prend
// celle installée sur l'ordinateur, sinon la police de repli.
cpSync(path.join(src, 'apps/web/public/substation'), path.join(out, 'apps/web/public/substation'), {
  recursive: true,
  filter: (f) => !/KozukaGothic/i.test(path.basename(f)),
});
for (const p of PACKAGES) {
  const dir = path.join(src, 'packages', p);
  cpSync(path.join(dir, 'src'), path.join(out, 'packages', p, 'src'), {
    recursive: true,
    filter: (f) => !/\.test\.tsx?$/.test(f),
  });
  cpSync(path.join(dir, 'package.json'), path.join(out, 'packages', p, 'package.json'));
}
// Styles du bureau dont les boîtes de dialogue de Substation ont besoin (nouveau projet,
// boutons, champs) : on extrait de styles.css les règles de premier niveau qui ne visent que
// ces classes, avec les variables de thème.
{
  const css = readFileSync(path.join(WEB, 'styles.css'), 'utf8');
  const KEEP =
    /^(:root(\[data-theme='[\w-]+'\])?|\.(files-overlay|files-dialog|btn(-ghost|-small|-wide)?|field|form-actions|form-actions-spacer|form-error)([\s.:[>]|$)[^,]*)$/;
  const rules = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (css[i] === '}') {
      depth--;
      if (depth === 0) {
        const head = css
          .slice(css.lastIndexOf('}', start) + 1, start)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^[\s\S]*;/, '')
          .trim();
        const selectors = head.split(',').map((x) => x.trim());
        if (!head.startsWith('@') && selectors.every((x) => KEEP.test(x)))
          rules.push(`${head} ${css.slice(start, i + 1)}`);
      }
    }
  }
  const dest = path.join(out, 'apps/web/src/desktop-dialogs.css');
  writeFileSync(
    dest,
    `/* Extrait de apps/web/src/styles.css par scripts/sync-kumolys.mjs : ne pas modifier. */\n${rules.join('\n')}\n`,
  );
  console.log(`${rules.length} règles de styles.css reprises pour les boîtes de dialogue.`);
}
const commit = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
writeFileSync(
  path.join(out, 'SYNC.json'),
  `${JSON.stringify({ repository: 'nekogawayukimi/kumolys', commit, files: seen.size + SERVER_FILES.length }, null, 2)}\n`,
);
console.log(`${seen.size} fichiers repris de ${commit.slice(0, 7)}.`);
if (missing.size) console.log(`Introuvables :\n  ${[...missing].join('\n  ')}`);
