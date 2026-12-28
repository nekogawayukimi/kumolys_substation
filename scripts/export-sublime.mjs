#!/usr/bin/env node
/**
 * Exporte Kumolys SubLime (édition libre, sans instance) vers son dépôt
 * (https://github.com/kumolys/SubLime) : copie l'arbre d'un commit de ce dépôt dans le dossier
 * cible, puis lui donne le nom, l'identifiant, le logo, la documentation et les workflows de
 * SubLime. Le code est le même ; l'édition est choisie à la construction par edition.json
 * (scripts/edition.mjs).
 *
 *   node scripts/export-sublime.mjs <dossier du dépôt SubLime> [commit, HEAD par défaut]
 *
 * Le dossier cible garde seulement son .git : tout le reste est remplacé.
 */
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const [target, ref = 'HEAD'] = process.argv.slice(2);
if (!target) {
  console.error('Usage : node scripts/export-sublime.mjs <dossier du dépôt SubLime> [commit]');
  process.exit(2);
}
const dest = resolve(target);

// 1. Arbre du commit (fichiers suivis par git seulement).
const work = mkdtempSync(join(tmpdir(), 'sublime-'));
const tar = join(work, 'src.tar');
execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', tar, ref]);
const tree = join(work, 'tree');
mkdirSync(tree);
execFileSync('tar', ['-xf', tar, '-C', tree]);
const commit = execFileSync('git', ['-C', root, 'rev-parse', ref], { encoding: 'utf8' }).trim();

const p = (f) => join(tree, f);
const read = (f) => readFileSync(p(f), 'utf8');
const write = (f, s) => writeFileSync(p(f), s);
/** Remplacements textuels ; chaque motif doit être trouvé (sinon le fichier a changé). */
function edit(f, pairs) {
  let s = read(f);
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`${f} : « ${from} » introuvable`);
    s = s.split(from).join(to);
  }
  write(f, s);
}

// 2. Édition SubLime à la construction.
write('edition.json', `${JSON.stringify({ edition: 'sublime', source: commit }, null, 2)}\n`);

// 3. Paquet, installateurs, Android.
const pkg = JSON.parse(read('package.json'));
Object.assign(pkg, {
  name: 'kumolys-sublime',
  productName: 'Kumolys SubLime',
  description: 'Free and open-source subtitle editor (ASS, SRT, WebVTT, TTML).',
  homepage: 'https://github.com/kumolys/SubLime',
  desktopName: 'kumolys-sublime.desktop',
});
write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);
const lock = JSON.parse(read('package-lock.json'));
lock.name = 'kumolys-sublime';
if (lock.packages?.['']) lock.packages[''].name = 'kumolys-sublime';
write('package-lock.json', `${JSON.stringify(lock, null, 2)}\n`);

edit('electron-builder.yml', [
  ['appId: org.kumolys.substation', 'appId: org.kumolys.sublime'],
  ['Kumolys-Substation-', 'Kumolys-SubLime-'],
  ['Kumolys Substation', 'Kumolys SubLime'],
  ['kumolys-substation', 'kumolys-sublime'],
  ['Éditeur de sous-titres, compagnon de Kumolys', 'Free subtitle editor'],
]);
edit('build/installer.nsh', [['Kumolys Substation', 'Kumolys SubLime']]);
cpSync(p('build/sublime/icon.png'), p('build/icon.png'));
edit('capacitor.config.ts', [
  ["appId: 'app.kumolys.substation'", "appId: 'app.kumolys.sublime'"],
  ["appName: 'Kumolys Substation'", "appName: 'Kumolys SubLime'"],
  ['/** Kumolys Substation pour Android', '/** Kumolys SubLime pour Android'],
]);
// L'espace de noms Java reste app.kumolys.substation : seul l'identifiant de l'app change,
// pour s'installer à côté de Kumolys Substation.
edit('android/app/build.gradle', [
  ['applicationId "app.kumolys.substation"', 'applicationId "app.kumolys.sublime"'],
]);
edit('android/app/src/main/res/values/strings.xml', [
  ['Kumolys Substation', 'Kumolys SubLime'],
  ['>app.kumolys.substation<', '>app.kumolys.sublime<'],
]);
edit('android/app/src/main/res/values/ic_launcher_background.xml', [['#1C1C1E', '#123A7A']]);
cpSync(p('build/sublime/android'), p('android/app/src/main/res'), { recursive: true });
edit('scripts/android-smoke.mjs', [
  [
    'app.kumolys.substation/.MainActivity',
    'app.kumolys.sublime/app.kumolys.substation.MainActivity',
  ],
  ["'pidof', 'app.kumolys.substation'", "'pidof', 'app.kumolys.sublime'"],
]);

// 4. Workflows : mêmes constructions, noms de SubLime ; la version est d'abord un brouillon,
// publié quelques jours après Kumolys Substation (publish-delayed.yml).
edit('.github/workflows/release.yml', [
  ['Kumolys Substation $VERSION', 'Kumolys SubLime $VERSION'],
  [
    `gh release create "v$VERSION" dist-release/* --target "$GITHUB_SHA" \\`,
    `gh release create "v$VERSION" dist-release/* --target "$GITHUB_SHA" --draft \\`,
  ],
]);
edit('.github/workflows/android.yml', [
  ['kumolys-substation-', 'kumolys-sublime-'],
  ['Kumolys Substation pour Android', 'Kumolys SubLime for Android'],
]);
rmSync(p('.github/workflows/ocr-models.yml'));
// Dépendances : SubLime suit kumolys_substation, sans Dependabot propre.
rmSync(p('.github/dependabot.yml'), { force: true });

// Marque, contribution et signature : mêmes textes, nom et dépôt de SubLime.
for (const f of ['TRADEMARK.md', 'CONTRIBUTING.md', 'CLA.md', 'CODE_SIGNING_POLICY.md']) {
  if (!existsSync(p(f))) continue;
  write(
    f,
    read(f)
      .split('github.com/nekogawayukimi/kumolys_substation')
      .join('github.com/kumolys/SubLime')
      .split('Kumolys Substation')
      .join('Kumolys SubLime'),
  );
}

// 5. Documents propres à SubLime (dossier sublime/ de ce dépôt) à la racine.
rmSync(p('README.md'));
rmSync(p('docs'), { recursive: true, force: true });
rmSync(p('release-notes'), { recursive: true, force: true });
cpSync(p('sublime'), tree, { recursive: true });
rmSync(p('sublime'), { recursive: true });

// 6. Remplacement du contenu du dépôt cible (sauf .git).
mkdirSync(dest, { recursive: true });
for (const f of readdirSync(dest)) if (f !== '.git') rmSync(join(dest, f), { recursive: true });
cpSync(tree, dest, { recursive: true });
rmSync(work, { recursive: true });
if (!existsSync(join(dest, 'README.md'))) throw new Error('README.md absent de sublime/');
console.log(`Kumolys SubLime exporté depuis ${commit.slice(0, 7)} vers ${dest}`);
