import type { FrameRate } from '@kumolys/subtitle-core';
import { frameToMs, msToFrame } from '@kumolys/subtitle-core';

/**
 * Fichier de keyframes façon Aegisub (§5.5/§10, Ajouté 15/09/2026, sur demande) : les repères
 * keyframes détectés automatiquement (§5.5 — voir apps/server/src/routes/keyframes.ts et
 * apps/web/src/lib/localKeyframes.ts) restent purement internes/indicatifs (`keyframesMs` dans
 * WaveformTimeline) tant qu'ils ne sont pas exportés — ce module sérialise/parse le format texte
 * simple d'Aegisub (« keyframe format v1 ») pour permettre : (1) d'exporter les repères détectés
 * vers un fichier téléchargeable, et (2) d'importer un tel fichier (généré par Aegisub, ou par ce
 * logiciel) pour RENSEIGNER MANUELLEMENT `keyframesMs`, notamment quand la détection automatique
 * échoue (conteneur non supporté par localKeyframes.ts, ffprobe absent du serveur...) — voir le
 * câblage de ces deux CustomEvent (`ms:export-keyframes`/`ms:import-keyframes`) dans AppHeader.tsx
 * (menu Vidéo/Audio) et WaveformTimeline.tsx (propriétaire de l'état `keyframesMs`).
 *
 * Le format d'Aegisub stocke un NUMÉRO DE FRAME par ligne (pas un temps), d'où la conversion
 * via le frame-rate du projet — mêmes fonctions que partout ailleurs dans ce logiciel, voir
 * packages/shared/src/frameTime.ts.
 */
const KEYFRAME_FILE_HEADER = '# keyframe format v1';

export function serializeKeyframesFile(keyframesMs: number[], frameRate: FrameRate): string {
  const frames = Array.from(new Set(keyframesMs.map((ms) => msToFrame(ms, frameRate)))).sort(
    (a, b) => a - b,
  );
  return `${KEYFRAME_FILE_HEADER}\n${frames.join('\n')}\n`;
}

/** Ne lève jamais : un contenu inattendu (mauvais format, fichier vide, lignes non numériques...)
 *  rend simplement un tableau vide (ou partiel, pour les seules lignes exploitables), à charge de
 *  l'appelant d'en informer l'utilisateur — voir le toast dans WaveformTimeline.tsx. */
export function parseKeyframesFile(content: string, frameRate: FrameRate): number[] {
  const frames = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => Number(line))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return Array.from(new Set(frames.map((f) => frameToMs(f, frameRate)))).sort((a, b) => a - b);
}
