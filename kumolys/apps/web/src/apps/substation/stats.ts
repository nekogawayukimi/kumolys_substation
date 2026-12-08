/**
 * Coup d'œil sur un sous-titre pour l'accueil de Substation (vignettes, « À relire »,
 * « Vérifications ») : lecture rapide du texte du fichier, sans charger l'éditeur.
 */
export interface SubtitleStats {
  /** Lignes de dialogue (hors commentaires). */
  lines: number;
  /** Lignes de dialogue qui ont du texte. */
  filled: number;
  /** Première réplique, en texte simple (vignette). */
  sample: string | null;
  /** Lignes au-dessus du seuil de vitesse de lecture. */
  fast: number;
  /** Paires de lignes qui se chevauchent (même calque). */
  overlaps: number;
  /** Lignes plus courtes que la durée minimale. */
  short: number;
}

/** Seuil d'avertissement CPS par défaut de Substation (comme Aegisub). */
export const CPS_WARNING = 17;
/** Durée minimale conseillée d'une ligne : 20 images à 24 i/s. */
export const MIN_DURATION_MS = 833;

interface Cue {
  start: number;
  end: number;
  layer: number;
  text: string;
}

function assTime(t: string): number | null {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*$/.exec(t);
  if (!m) return null;
  const [, h = '0', mi = '0', s = '0', frac = '0'] = m;
  const ms = frac.length === 1 ? +frac * 100 : frac.length === 2 ? +frac * 10 : +frac;
  return ((+h * 60 + +mi) * 60 + +s) * 1000 + ms;
}

function srtTime(t: string): number | null {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(t);
  if (!m) return null;
  const [, h = '0', mi = '0', s = '0', frac = '0'] = m;
  return ((+h * 60 + +mi) * 60 + +s) * 1000 + +frac.padEnd(3, '0');
}

/** Texte affiché : sans balises ASS ni HTML, retours à la ligne en espaces. */
export function plainText(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\[Nn]/g, ' ')
    .replace(/\\h/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function assCues(content: string): Cue[] {
  const cues: Cue[] = [];
  let inEvents = false;
  let fields = [
    'layer',
    'start',
    'end',
    'style',
    'name',
    'marginl',
    'marginr',
    'marginv',
    'effect',
    'text',
  ];
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inEvents = /^\[events\]$/i.test(line);
      continue;
    }
    if (!inEvents) continue;
    if (/^format:/i.test(line)) {
      fields = line
        .slice(7)
        .split(',')
        .map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue:/i.test(line)) continue;
    const parts = line.slice(line.indexOf(':') + 1).split(',');
    const textAt = fields.indexOf('text');
    const get = (name: string) => parts[fields.indexOf(name)]?.trim() ?? '';
    const start = assTime(get('start'));
    const end = assTime(get('end'));
    if (start === null || end === null) continue;
    cues.push({
      start,
      end,
      layer: Number(get('layer')) || 0,
      text: textAt >= 0 ? parts.slice(textAt).join(',') : '',
    });
  }
  return cues;
}

function blockCues(content: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of content.replace(/\r/g, '').split(/\n{2,}/)) {
    const rows = block.split('\n');
    const at = rows.findIndex((r) => r.includes('-->'));
    if (at < 0) continue;
    const [a = '', b = ''] = (rows[at] ?? '').split('-->');
    const start = srtTime(a);
    const end = srtTime(b);
    if (start === null || end === null) continue;
    cues.push({ start, end, layer: 0, text: rows.slice(at + 1).join('\\N') });
  }
  return cues;
}

/** Caractères comptés pour la vitesse de lecture (sans espaces ni ponctuation). */
function readable(text: string): number {
  return plainText(text).replace(/[\s\p{P}]/gu, '').length;
}

export function subtitleStats(fileName: string, content: string): SubtitleStats {
  const ext = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase();
  const cues = ext === 'ass' || ext === 'ssa' ? assCues(content) : blockCues(content);
  let filled = 0;
  let fast = 0;
  let short = 0;
  let sample: string | null = null;
  for (const c of cues) {
    const plain = plainText(c.text);
    if (plain) {
      filled++;
      sample ??= plain;
    }
    const duration = c.end - c.start;
    if (plain && duration > 0 && readable(c.text) / (duration / 1000) > CPS_WARNING) fast++;
    if (duration < MIN_DURATION_MS) short++;
  }
  // Chevauchements : lignes triées par début, sur un même calque.
  let overlaps = 0;
  const byLayer = new Map<number, Cue[]>();
  for (const c of cues) byLayer.set(c.layer, [...(byLayer.get(c.layer) ?? []), c]);
  for (const list of byLayer.values()) {
    list.sort((a, b) => a.start - b.start);
    let lastEnd = -Infinity;
    for (const c of list) {
      if (c.start < lastEnd) overlaps++;
      lastEnd = Math.max(lastEnd, c.end);
    }
  }
  return { lines: cues.length, filled, sample, fast, overlaps, short };
}

/** Part des lignes qui ont du texte, en % (0 pour un fichier encore sans ligne). */
export function progressPercent(s: SubtitleStats): number {
  return s.lines === 0 ? 0 : Math.round((s.filled / s.lines) * 100);
}
