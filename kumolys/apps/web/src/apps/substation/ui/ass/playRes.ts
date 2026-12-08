import type { SubtitleProject } from '@kumolys/subtitle-core';

/** Résolution du script (PlayResX/PlayResY), 1920×1080 par défaut. */
export function assPlayRes(project: SubtitleProject | null): { x: number; y: number } {
  return {
    x: project?.scriptInfo.playResX || 1920,
    y: project?.scriptInfo.playResY || 1080,
  };
}
