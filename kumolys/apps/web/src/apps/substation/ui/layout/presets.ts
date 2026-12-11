import type { DockviewApi } from 'dockview-react';

/**
 * Panneaux de l'éditeur et dispositions prêtes (Kumolys 1.1, maquettes validées par Yukimi le
 * 07/12/2026). Chaque panneau a un identifiant stable : il sert de clé dans les dispositions
 * enregistrées (compte), dans le menu Affichage › Panneaux et dans la traduction du titre
 * (`layout.panel.<id>`).
 */
export const PANEL_IDS = [
  'video',
  'waveform',
  'line',
  'grid',
  'history',
  'ass',
  'grammar',
  'pgs',
] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export function isPanelId(id: string): id is PanelId {
  return (PANEL_IDS as readonly string[]).includes(id);
}

export const PRESET_IDS = ['classique', 'calage', 'positionnement', 'relecture'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export function isPresetId(id: string): id is PresetId {
  return (PRESET_IDS as readonly string[]).includes(id);
}

/** Tailles minimales, pour qu'aucun panneau ne devienne inutilisable en le rétrécissant. */
export const PANEL_MIN: Record<PanelId, { width: number; height: number }> = {
  video: { width: 240, height: 140 },
  waveform: { width: 260, height: 185 },
  line: { width: 280, height: 120 },
  grid: { width: 280, height: 100 },
  history: { width: 220, height: 100 },
  ass: { width: 300, height: 200 },
  grammar: { width: 320, height: 180 },
  pgs: { width: 280, height: 160 },
};

type Title = (id: PanelId) => string;

function add(
  api: DockviewApi,
  id: PanelId,
  title: Title,
  position?: { referencePanel: string; direction: 'left' | 'right' | 'above' | 'below' | 'within' },
  inactive = false,
): void {
  api.addPanel({
    id,
    component: 'panel',
    title: title(id),
    minimumWidth: PANEL_MIN[id].width,
    minimumHeight: PANEL_MIN[id].height,
    inactive,
    ...(position ? { position } : {}),
  });
}

function setWidth(api: DockviewApi, id: PanelId, width: number): void {
  api.getPanel(id)?.group.api.setSize({ width });
}

function setHeight(api: DockviewApi, id: PanelId, height: number): void {
  api.getPanel(id)?.group.api.setSize({ height });
}

/**
 * Construit une disposition prête dans un dock vide. Les tailles sont des proportions de la
 * surface disponible, comme dans les maquettes.
 */
export function applyPreset(api: DockviewApi, preset: PresetId, title: Title): void {
  api.clear();
  const W = api.width || 1400;
  const H = api.height || 800;
  switch (preset) {
    // Classique : vidéo à gauche sur deux rangées, forme d'onde puis ligne en cours à droite,
    // lignes en bas sur toute la largeur (Historique de la ligne en onglet à côté).
    case 'classique': {
      add(api, 'video', title);
      add(api, 'grid', title, { referencePanel: 'video', direction: 'below' });
      add(api, 'history', title, { referencePanel: 'grid', direction: 'within' }, true);
      add(api, 'waveform', title, { referencePanel: 'video', direction: 'right' });
      add(api, 'line', title, { referencePanel: 'waveform', direction: 'below' });
      setHeight(api, 'video', Math.round(H * 0.56));
      setWidth(api, 'video', Math.round(W * 0.46));
      // Ligne en cours plus haute que la forme d'onde (qui suit la hauteur de son panneau) :
      // ses deux rangées de champs et toute la zone de texte restent visibles (Yukimi, 1.1.1).
      setHeight(api, 'waveform', Math.max(PANEL_MIN.waveform.height, Math.round(H * 0.56 * 0.4)));
      break;
    }
    // Calage : grande vidéo et ligne en cours en haut, forme d'onde large au milieu, lignes en bas.
    case 'calage': {
      add(api, 'video', title);
      add(api, 'waveform', title, { referencePanel: 'video', direction: 'below' });
      add(api, 'grid', title, { referencePanel: 'waveform', direction: 'below' });
      add(api, 'history', title, { referencePanel: 'grid', direction: 'within' }, true);
      add(api, 'line', title, { referencePanel: 'video', direction: 'right' });
      setHeight(api, 'video', Math.round(H * 0.48));
      setHeight(api, 'waveform', Math.max(220, Math.round(H * 0.24)));
      setWidth(api, 'line', Math.round(W * 0.32));
      break;
    }
    // Positionnement (Alt+3) : grande vidéo à gauche, panneau ASS à droite sur toute la
    // hauteur, lignes (ligne en cours en onglet) au milieu, forme d'onde basse en bas.
    case 'positionnement': {
      add(api, 'video', title);
      add(api, 'ass', title, { referencePanel: 'video', direction: 'right' });
      add(api, 'grid', title, { referencePanel: 'video', direction: 'below' });
      add(api, 'line', title, { referencePanel: 'grid', direction: 'within' }, true);
      add(api, 'history', title, { referencePanel: 'grid', direction: 'within' }, true);
      add(api, 'waveform', title, { referencePanel: 'grid', direction: 'below' });
      setWidth(api, 'ass', Math.max(320, Math.round(W * 0.27)));
      setHeight(api, 'video', Math.round(H * 0.58));
      setHeight(api, 'waveform', 190);
      break;
    }
    // Relecture : les lignes occupent la plus grande place, vidéo et ligne en cours à droite,
    // forme d'onde basse en dessous.
    case 'relecture': {
      add(api, 'grid', title);
      add(api, 'video', title, { referencePanel: 'grid', direction: 'right' });
      add(api, 'line', title, { referencePanel: 'video', direction: 'below' });
      add(api, 'history', title, { referencePanel: 'line', direction: 'within' }, true);
      add(api, 'waveform', title, { referencePanel: 'grid', direction: 'below' });
      setWidth(api, 'video', Math.round(W * 0.38));
      setHeight(api, 'waveform', Math.max(220, Math.round(H * 0.24)));
      setHeight(api, 'video', Math.round(H * 0.45));
      break;
    }
  }
}

/**
 * Réaffiche un panneau fermé à un emplacement raisonnable : à côté d'un voisin habituel s'il
 * est affiché, sinon à droite de tout.
 */
export function reopenPanel(api: DockviewApi, id: PanelId, title: Title): void {
  const neighbours: Record<PanelId, Array<[PanelId, 'right' | 'below' | 'within' | 'left']>> = {
    video: [
      ['waveform', 'left'],
      ['grid', 'within'],
    ],
    waveform: [
      ['video', 'right'],
      ['line', 'within'],
    ],
    line: [
      ['waveform', 'below'],
      ['video', 'right'],
    ],
    grid: [
      ['history', 'within'],
      ['line', 'below'],
    ],
    history: [
      ['grid', 'within'],
      ['line', 'within'],
    ],
    ass: [
      ['video', 'right'],
      ['line', 'within'],
    ],
    // Correcteur : en onglet avec la forme d'onde, pour garder « Ligne en cours » (et ses
    // soulignés) visible à côté.
    grammar: [
      ['waveform', 'within'],
      ['line', 'within'],
      ['grid', 'within'],
    ],
    // Image d'origine d'un PGS : en onglet avec la ligne en cours, pour comparer.
    pgs: [
      ['line', 'within'],
      ['waveform', 'within'],
      ['video', 'right'],
    ],
  };
  for (const [ref, direction] of neighbours[id]) {
    if (api.getPanel(ref)) {
      add(api, id, title, { referencePanel: ref, direction });
      return;
    }
  }
  const first = api.panels[0];
  if (first) add(api, id, title, { referencePanel: first.id, direction: 'right' });
  else add(api, id, title);
}
