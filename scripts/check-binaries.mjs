#!/usr/bin/env node
/**
 * Vérifie que les programmes et bibliothèques natives livrés avec l'app (FFmpeg, whisper.cpp,
 * ONNX Runtime…) ne dépendent que du système ou de fichiers livrés à côté d'eux.
 *
 * La 1.1.0 livrait sous macOS un FFmpeg lié à /opt/homebrew/…/libopenh264.8.dylib : il ne se
 * lançait pas sur un Mac sans Homebrew. Ce contrôle fait échouer la construction avant.
 *
 *   node scripts/check-binaries.mjs <dossier ou fichier>… [--also <dossier>]
 *
 * `--also` : dossier dont les fichiers comptent comme livrés (racine de l'app sous Windows,
 * où sont copiées les bibliothèques d'exécution de Visual C++).
 */
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const roots = [];
const also = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--also') also.push(path.resolve(args[++i]));
  else roots.push(path.resolve(args[i]));
}
if (!roots.length) {
  console.error('Usage : check-binaries.mjs <dossier>… [--also <dossier>]');
  process.exit(2);
}

function kindOf(file) {
  const fd = openSync(file, 'r');
  const b = Buffer.alloc(4);
  const n = readSync(fd, b, 0, 4, 0);
  closeSync(fd);
  if (n < 4) return null;
  const m = b.readUInt32BE(0);
  if (m === 0x7f454c46) return 'elf';
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(m)) return 'macho';
  if (b[0] === 0x4d && b[1] === 0x5a) return 'pe';
  return null;
}

function walk(p, out = []) {
  const st = statSync(p);
  if (st.isDirectory()) for (const e of readdirSync(p)) walk(path.join(p, e), out);
  else if (st.isFile() && st.size > 1024) {
    const kind = kindOf(p);
    if (kind) out.push({ file: p, kind });
  }
  return out;
}

// ---- macOS : seules les bibliothèques du système, ou relatives à l'app.
function machoDeps(file) {
  const out = execFileSync('otool', ['-L', file], { encoding: 'utf8' });
  return out
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(' (compatibility')[0].trim())
    .filter(Boolean);
}
const machoOk = (dep) =>
  /^(\/usr\/lib\/|\/System\/Library\/|@rpath\/|@loader_path\/|@executable_path\/)/.test(dep);

// ---- Linux : bibliothèques de base présentes partout où Electron tourne.
const LINUX_BASE =
  /^(libc|libm|libmvec|libdl|libpthread|librt|libresolv|libutil|libgcc_s|libstdc\+\+|ld-linux[-\w.]*|libz)\.so(\.\d+)*$/;
function elfDeps(file) {
  const out = execFileSync('readelf', ['-d', file], { encoding: 'utf8' });
  return [...out.matchAll(/\(NEEDED\)\s+Shared library: \[([^\]]+)\]/g)].map((m) => m[1]);
}

// ---- Windows : DLL du système (Windows 10 et suivants), API sets, ou livrées avec l'app.
const WINDOWS_SYSTEM = new Set(
  `kernel32 user32 gdi32 advapi32 shell32 ole32 oleaut32 ws2_32 bcrypt bcryptprimitives crypt32
  secur32 shlwapi psapi dbghelp version winmm mfplat mf mfuuid mfreadwrite d3d11 d3d12 dxgi
  dxva2 evr ntdll setupapi cfgmgr32 comdlg32 comctl32 userenv iphlpapi ncrypt rpcrt4 dwmapi
  avrt ksuser propsys uxtheme combase normaliz wldap32 msvcrt ucrtbase vulkan-1 opengl32
  powrprof wintrust imm32 netapi32 mswsock dnsapi winhttp wininet urlmon ntdsapi mpr
  d3dcompiler_47 dwrite usp10 hid wtsapi32 sspicli kernelbase d2d1 msimg32 avicap32 msacm32
  dsound strmiids mfplay winspool d3d9 glu32 shcore`
    .split(/\s+/)
    .filter(Boolean),
);
function peDeps(file) {
  const buf = readFileSync(file);
  const pe = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(pe) !== 0x4550) return [];
  const sections = buf.readUInt16LE(pe + 6);
  const optSize = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const pe32plus = buf.readUInt16LE(opt) === 0x20b;
  const dirs = opt + (pe32plus ? 112 : 96);
  const secTable = opt + optSize;
  const rvaToOff = (rva) => {
    for (let i = 0; i < sections; i++) {
      const s = secTable + i * 40;
      const va = buf.readUInt32LE(s + 12);
      const size = Math.max(buf.readUInt32LE(s + 8), buf.readUInt32LE(s + 16));
      if (rva >= va && rva < va + size) return rva - va + buf.readUInt32LE(s + 20);
    }
    return -1;
  };
  const name = (rva) => {
    const off = rvaToOff(rva);
    return off < 0 ? '' : buf.toString('latin1', off, buf.indexOf(0, off));
  };
  const out = [];
  // Importations (1) et importations différées (13).
  for (const [index, size, nameAt] of [
    [1, 20, 12],
    [13, 32, 4],
  ]) {
    const rva = buf.readUInt32LE(dirs + index * 8);
    if (!rva) continue;
    let off = rvaToOff(rva);
    while (off >= 0 && off + size <= buf.length) {
      const n = buf.readUInt32LE(off + nameAt);
      if (!n) break;
      out.push(name(n));
      off += size;
    }
  }
  return out;
}

const shippedNames = new Set();
for (const dir of [...roots, ...also])
  if (existsSync(dir))
    for (const f of statSync(dir).isDirectory() ? walk(dir) : [{ file: dir }])
      shippedNames.add(path.basename(f.file).toLowerCase());
for (const dir of also)
  if (existsSync(dir)) for (const e of readdirSync(dir)) shippedNames.add(e.toLowerCase());

const problems = [];
let checked = 0;
for (const root of roots) {
  for (const { file, kind } of walk(root)) {
    checked++;
    if (kind === 'macho') {
      for (const dep of machoDeps(file)) if (!machoOk(dep)) problems.push(`${file} → ${dep}`);
    } else if (kind === 'elf') {
      for (const dep of elfDeps(file))
        if (!LINUX_BASE.test(dep) && !shippedNames.has(dep.toLowerCase()))
          problems.push(`${file} → ${dep}`);
    } else if (kind === 'pe') {
      for (const dep of peDeps(file)) {
        // WINSPOOL.DRV (impression, importé par awt.dll du Java du correcteur) : DLL système.
        const lower = dep.toLowerCase();
        const base = lower.replace(/\.(dll|drv)$/, '');
        if (lower.startsWith('api-ms-win-') || lower.startsWith('ext-ms-')) continue;
        if (WINDOWS_SYSTEM.has(base) || shippedNames.has(lower)) continue;
        // Modules Node : « node.exe » désigne Electron lui-même (crochet de chargement différé).
        if (lower === 'node.exe') continue;
        problems.push(`${file} → ${dep}`);
      }
    }
  }
}
if (problems.length) {
  console.error(`Bibliothèques absentes d'un ordinateur ordinaire (${problems.length}) :`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`${checked} fichiers natifs vérifiés : rien en dehors du système et de l'app.`);
