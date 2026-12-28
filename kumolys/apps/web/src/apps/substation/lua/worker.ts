/// <reference lib="webworker" />
// Worker qui exécute un script Lua (format Automation 4), à l'écart de la page : un script lent ou
// bloqué ne fige pas l'éditeur, et « Arrêter » met fin au Worker sur-le-champ. Un Worker par
// exécution : rien ne reste d'une exécution à l'autre.

import {
  LuaScript,
  ScriptError,
  type DialogResponse,
  type ScriptHost,
  type TextStyle,
} from './engine';
import { lockdown } from './lockdown';
import { scriptFrameFromMs, scriptMsFromFrame } from './frames';
import type { FromWorker, MeasureFont, RunEnv, ToWorker } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const post = (msg: FromWorker) => self.postMessage(msg);

let nextDialog = 1;
const pendingDialogs = new Map<number, (r: DialogResponse) => void>();

// --- Mesure du texte (`aegisub.text_extents`) ---------------------------------------------------

let ctx: OffscreenCanvasRenderingContext2D | null = null;
const fontFamilies = new Map<string, { family: string; bold: boolean }>();

const fontKey = (name: string, bold: boolean) =>
  `${name.trim().toLowerCase()}::${bold ? 'b' : 'r'}`;

async function loadFonts(fonts: MeasureFont[]): Promise<void> {
  await Promise.all(
    fonts.map(async (f, i) => {
      const key = fontKey(f.fontName, f.bold);
      if (!f.url) {
        fontFamilies.set(key, { family: f.fontName, bold: f.bold });
        return;
      }
      try {
        const family = `kumolys-script-font-${i}`;
        const face = new FontFace(family, `url(${f.url})`);
        await face.load();
        self.fonts.add(face);
        fontFamilies.set(key, { family, bold: f.distinctBold ? false : f.bold });
      } catch {
        fontFamilies.set(key, { family: f.fontName, bold: f.bold });
      }
    }),
  );
}

function textExtents(style: TextStyle, text: string): [number, number, number, number] {
  const size = Number(style.fontsize) || 20;
  const scaleX = (Number(style.scale_x) || 100) / 100;
  const scaleY = (Number(style.scale_y) || 100) / 100;
  const spacing = Number(style.spacing) || 0;
  if (!ctx) {
    try {
      ctx = new OffscreenCanvas(16, 16).getContext('2d');
    } catch {
      ctx = null;
    }
  }
  const name = String(style.fontname ?? 'Arial');
  const resolved = fontFamilies.get(fontKey(name, !!style.bold)) ?? {
    family: name,
    bold: !!style.bold,
  };
  let width: number;
  let ascent = size * 0.8;
  let descent = size * 0.2;
  if (ctx) {
    ctx.font = `${style.italic ? 'italic ' : ''}${resolved.bold ? '700' : '400'} ${size}px "${resolved.family}", "${name}", sans-serif`;
    const m = ctx.measureText(text);
    width = m.width;
    if (m.fontBoundingBoxAscent !== undefined) {
      ascent = m.fontBoundingBoxAscent;
      descent = m.fontBoundingBoxDescent;
    }
  } else {
    width = text.length * size * 0.5;
  }
  const chars = [...text].length;
  width = (width + spacing * chars) * scaleX;
  return [width, (ascent + descent) * scaleY, descent * scaleY, 0];
}

// --- Hôte vu par le script ------------------------------------------------------------------------

function makeHost(env: RunEnv | null, lang?: { language?: string; edition?: string }): ScriptHost {
  const fr = env?.frameRate ?? null;
  return {
    log: (level, text) => post({ type: 'log', level, text }),
    progress: (p) => post({ type: 'progress', ...p }),
    isCancelled: () => false,
    dialog: (request) =>
      new Promise((resolve) => {
        const id = nextDialog++;
        pendingDialogs.set(id, resolve);
        post({ type: 'dialog', id, request });
      }),
    textExtents,
    video: () =>
      env?.video
        ? { loaded: true, width: env.video.width, height: env.video.height, ar: 0, arType: 0 }
        : null,
    frameFromMs: (ms) => (fr ? scriptFrameFromMs(ms, fr) : null),
    msFromFrame: (f) => (fr ? scriptMsFromFrame(f, fr) : null),
    keyframes: () => env?.keyframes ?? [],
    audioSelection: () => env?.audioSelection ?? null,
    readScriptFile: (name) => env?.files[name] ?? null,
    fileName: () => env?.fileName ?? '',
    projectProperties: () => env?.projectProperties ?? {},
    decodePath: (kind) => (kind === 'script' ? '' : null),
    language: () => env?.language ?? lang?.language ?? 'en',
    edition: () => env?.edition ?? lang?.edition ?? 'substation',
    notify: (text) => post({ type: 'notice', text }),
  };
}

function report(err: unknown) {
  if (err instanceof ScriptError)
    post({ type: 'error', message: err.message, trace: err.luaTrace });
  else post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'dialog-response') {
    pendingDialogs.get(msg.id)?.(msg.response);
    pendingDialogs.delete(msg.id);
    return;
  }
  if (msg.type === 'inspect') {
    try {
      const script = await LuaScript.load(msg.source, makeHost(null, msg), {
        fileName: msg.fileName,
        wasmUri: msg.wasmUri,
        beforeScript: () => lockdown(self),
      });
      post({
        type: 'inspected',
        meta: script.meta,
        macros: script.macros,
        filters: script.filters,
      });
      script.close();
    } catch (err) {
      report(err);
    }
    return;
  }
  // msg.type === 'run'
  try {
    await loadFonts(msg.env.fonts);
    const host = makeHost(msg.env);
    const script = await LuaScript.load(msg.source, host, {
      fileName: msg.fileName,
      wasmUri: msg.wasmUri,
      beforeScript: () => lockdown(self),
    });
    const applicable = await script.validate(msg.macro, msg.doc, msg.selection, msg.active);
    if (!applicable) {
      post({ type: 'not-applicable' });
      return;
    }
    const r = await script.run('macro', msg.macro, msg.doc, msg.selection, msg.active);
    post({ type: 'result', ...r });
    script.close();
  } catch (err) {
    report(err);
  }
};
