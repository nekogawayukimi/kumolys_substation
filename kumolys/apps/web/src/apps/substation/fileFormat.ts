import {
  renumberLines,
  type ScriptInfo,
  type SubtitleFormat,
  type SubtitleProject,
} from '@kumolys/subtitle-core';
import {
  detectFormatFromFilename,
  readAssProjectInfo,
  type AssProjectSection,
  parseAss,
  parseSrt,
  parseTtml2,
  parseVtt,
  parseXml,
  serializeAss,
  serializeSrt,
  serializeTtml2,
  serializeVtt,
  serializeXml,
} from '@kumolys/subtitle-formats';
import type { ProjectMeta } from './projectDoc';
import { isAllowedVideoUrl } from './videoUrl';

/** Clé de l'en-tête ASS où le lien vidéo du projet est gardé dans le fichier. */
export const VIDEO_URL_KEY = 'Video URL';

export type ParsedFile = Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines' | 'fonts'> &
  Partial<ProjectMeta>;

const EMPTY_INFO: ScriptInfo = {
  title: '',
  playResX: 1920,
  playResY: 1080,
  wrapStyle: 0,
  scaledBorderAndShadow: true,
  rawExtra: {},
};

export function formatOf(fileName: string): SubtitleFormat {
  const format = detectFormatFromFilename(fileName);
  if (!format) throw new Error(`Format non reconnu : « ${fileName} ».`);
  return format;
}

function baseTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** Lit un fichier de sous-titres du cloud (remplissage du document partagé). */
export function parseFile(fileName: string, content: string): ParsedFile {
  const name = baseTitle(fileName);
  if (content.trim() === '')
    return { scriptInfo: { ...EMPTY_INFO, title: name }, styles: [], lines: [], name };
  const format = formatOf(fileName);
  let parsed: Pick<SubtitleProject, 'scriptInfo' | 'styles' | 'lines' | 'fonts'> & {
    project?: AssProjectSection;
  };
  switch (format) {
    case 'ass':
      parsed = parseAss(content);
      break;
    case 'xml':
      parsed = parseXml(content);
      break;
    case 'ttml2':
      parsed = parseTtml2(content);
      break;
    case 'srt':
      parsed = { scriptInfo: { ...EMPTY_INFO, title: name }, styles: [], lines: parseSrt(content) };
      break;
    case 'vtt':
      parsed = { scriptInfo: { ...EMPTY_INFO, title: name }, styles: [], lines: parseVtt(content) };
      break;
    default:
      throw new Error(`Format non pris en charge : ${format}.`);
  }
  const { [VIDEO_URL_KEY]: videoUrl, ...rawExtra } = parsed.scriptInfo.rawExtra;
  // « Active Line » : rang dans [Events] dans l'ordre du fichier, avant le tri par temps.
  const activeLine = readAssProjectInfo(parsed.project).activeLine;
  const assActiveLineId = activeLine !== undefined ? parsed.lines[activeLine]?.id : undefined;
  return {
    scriptInfo: { ...parsed.scriptInfo, rawExtra },
    styles: parsed.styles,
    lines: renumberLines(parsed.lines),
    name,
    ...(parsed.fonts?.length ? { fonts: parsed.fonts } : {}),
    ...(videoUrl && isAllowedVideoUrl(videoUrl) ? { videoUrl } : {}),
    ...(parsed.project?.length ? { assProject: parsed.project } : {}),
    ...(assActiveLineId ? { assActiveLineId } : {}),
  };
}

/**
 * Écrit le projet dans le format du fichier ouvert (enregistrement). `assProject` : section
 * projet à écrire dans un .ass (voir projectSection.ts), absente : pas de section.
 */
export function serializeFile(
  fileName: string,
  project: SubtitleProject,
  assProject?: AssProjectSection,
): string {
  const format = formatOf(fileName);
  const lines = renumberLines(project.lines);
  switch (format) {
    case 'ass': {
      const rawExtra = { ...project.scriptInfo.rawExtra };
      if (project.videoUrl) rawExtra[VIDEO_URL_KEY] = project.videoUrl;
      return serializeAss({
        scriptInfo: { ...project.scriptInfo, rawExtra },
        styles: project.styles,
        lines,
        ...(project.fonts?.length ? { fonts: project.fonts } : {}),
        ...(assProject?.length ? { project: assProject } : {}),
      });
    }
    case 'xml':
      return serializeXml({ scriptInfo: project.scriptInfo, styles: project.styles, lines });
    case 'ttml2':
      return serializeTtml2({ scriptInfo: project.scriptInfo, styles: project.styles, lines });
    case 'srt':
      return serializeSrt(lines.filter((l) => !l.isComment));
    case 'vtt':
      return serializeVtt(lines.filter((l) => !l.isComment));
    default:
      throw new Error(`Format non pris en charge : ${format}.`);
  }
}
