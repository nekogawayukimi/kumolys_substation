import type { ExportLineFilter, SubtitleFormat, SubtitleProject } from '@kumolys/subtitle-core';
import {
  renumberLines,
  DEFAULT_EXPORT_LINE_FILTER,
  matchesExportLineFilter,
} from '@kumolys/subtitle-core';
import {
  detectFormatFromFilename,
  parseAss,
  serializeAss,
  parseSrt,
  serializeSrt,
  parseVtt,
  serializeVtt,
  parseXml,
  serializeXml,
  parseTtml2,
  serializeTtml2,
  serializeTxt,
} from '@kumolys/subtitle-formats';

export interface ImportResult {
  scriptInfo?: SubtitleProject['scriptInfo'];
  styles?: SubtitleProject['styles'];
  lines: SubtitleProject['lines'];
}

/**
 * Import (§5.2) : détecte le format par extension, convertit vers le modèle interne.
 * ASS/XML(USF)/TTML2 apportent aussi styles + en-tête de script ; SRT/VTT n'apportent que les
 * lignes (pas de notion de style dans ces formats — elles héritent du style "Default").
 */
export function importSubtitleFile(filename: string, content: string): ImportResult {
  const format = detectFormatFromFilename(filename);
  if (!format) {
    throw new Error(
      `Format non reconnu pour le fichier « ${filename} » (extensions supportées : .ass/.ssa, .srt, .vtt, .xml, .ttml/.ttml2/.dfxp).`,
    );
  }
  switch (format) {
    case 'ass': {
      const parsed = parseAss(content);
      return {
        scriptInfo: parsed.scriptInfo,
        styles: parsed.styles,
        lines: renumberLines(parsed.lines),
      };
    }
    case 'xml': {
      const parsed = parseXml(content);
      return {
        scriptInfo: parsed.scriptInfo,
        styles: parsed.styles,
        lines: renumberLines(parsed.lines),
      };
    }
    case 'srt':
      return { lines: renumberLines(parseSrt(content)) };
    case 'vtt':
      return { lines: renumberLines(parseVtt(content)) };
    case 'ttml2': {
      const parsed = parseTtml2(content);
      return {
        scriptInfo: parsed.scriptInfo,
        styles: parsed.styles,
        lines: renumberLines(parsed.lines),
      };
    }
    default:
      throw new Error(`Format non pris en charge à l'import : ${format}`);
  }
}

function safeFilenameBase(name: string): string {
  const trimmed = name.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return trimmed || 'export';
}

/**
 * Export (§5.2) : sérialise le projet courant vers le format cible, en-tête de commentaire
 * inclus sauf pour SRT (pas de syntaxe de commentaire standard — voir §9, décision actée).
 *
 * `filter` (Ajouté 28/09/2026, sur demande : « à l'export, pouvoir cocher pour exporter toutes
 * les lignes, ou seulement les acteurs sign/title/credits, ou les dialogues, ou les lignes
 * commentées ») : appliqué ICI, avant de transmettre les lignes au sérialiseur du format choisi
 * — voir `ExportOptionsModal.tsx` pour la case à cocher correspondante et
 * `@kumolys/subtitle-core` (`matchesExportLineFilter`) pour la logique de correspondance. Toujours
 * appliqué, y compris à l'ASS : `serializeAss` ne filtre lui-même AUCUNE ligne (il se contente de
 * préfixer `Comment:`/`Dialogue:` selon `isComment`), donc une ligne exclue par le filtre ici
 * n'apparaît plus du tout dans l'ASS exporté non plus (avant cet ajout, l'ASS gardait TOUJOURS
 * les lignes en commentaire comme `Comment:` — ce filtre les rend désormais optionnelles là
 * aussi, par cohérence avec les autres formats). Par défaut (`DEFAULT_EXPORT_LINE_FILTER`),
 * comportement inchangé pour un appelant qui ne précise rien : toutes les lignes NON commentées.
 */
export function exportSubtitleFile(
  format: SubtitleFormat,
  project: SubtitleProject,
  filter: ExportLineFilter = DEFAULT_EXPORT_LINE_FILTER,
): { filename: string; content: string } {
  const base = safeFilenameBase(project.name);
  const filteredLines = project.lines.filter((l) => matchesExportLineFilter(l, filter));
  const parsedShape = {
    scriptInfo: project.scriptInfo,
    styles: project.styles,
    lines: filteredLines,
  };
  switch (format) {
    case 'ass':
      return {
        filename: `${base}.ass`,
        content: serializeAss({
          ...parsedShape,
          ...(project.fonts?.length ? { fonts: project.fonts } : {}),
        }),
      };
    case 'srt':
      return { filename: `${base}.srt`, content: serializeSrt(filteredLines) };
    case 'vtt':
      return { filename: `${base}.vtt`, content: serializeVtt(filteredLines) };
    case 'xml':
      return { filename: `${base}.xml`, content: serializeXml(parsedShape) };
    case 'ttml2':
      return { filename: `${base}.ttml2`, content: serializeTtml2(parsedShape) };
    // TXT (§5.2, Ajouté 30/09/2026, sur demande) : texte brut uniquement (une ligne de fichier
    // par ligne de sous-titrage), voir `serializeTxt` (packages/subtitle-formats/src/txt.ts) pour
    // le détail du nettoyage (balises ASS + \N/\n/\h retirés).
    case 'txt':
      return { filename: `${base}.txt`, content: serializeTxt(filteredLines) };
    default:
      throw new Error(`Format non pris en charge à l'export : ${String(format)}`);
  }
}
