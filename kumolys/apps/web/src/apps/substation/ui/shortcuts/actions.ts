/**
 * Actions raccourcissables de l'éditeur (Kumolys 1.1, demande de Yukimi du 07/12/2026 : tous
 * les raccourcis par défaut de Moetomo ET d'Aegisub, Moetomo prioritaire en cas de conflit,
 * sauf Ctrl+S et F2 qui enregistrent vraiment).
 *
 * Les identifiants reprennent les noms de commandes d'Aegisub quand l'action existe chez lui
 * (import/export de `hotkey.json` sans table de correspondance) ; sinon `substation/…`.
 * Chaque action se déclenche par un évènement DOM (`ms:…`) déjà écouté par l'éditeur.
 *
 * Contextes, comme dans Aegisub : un raccourci d'un contexte ne vaut que quand le panneau
 * correspondant a le focus, sauf « Toujours », « Global » et « Forme d'onde et lecture », qui
 * valent partout hors saisie de texte (comportement de Moetomo, où les touches de calage
 * marchent quel que soit le panneau).
 */

export const CONTEXTS = ['always', 'global', 'audio', 'video', 'grid', 'line'] as const;
export type ShortcutContext = (typeof CONTEXTS)[number];

/** Contexte Aegisub correspondant (import/export de hotkey.json). */
export const AEGISUB_CONTEXT: Record<ShortcutContext, string> = {
  always: 'Always',
  global: 'Default',
  audio: 'Audio',
  video: 'Video',
  grid: 'Subtitle Grid',
  line: 'Subtitle Edit Box',
};

export interface ShortcutAction {
  id: string;
  context: ShortcutContext;
  /** Évènement envoyé, avec son détail éventuel. */
  event: string;
  detail?: unknown;
  /** Peut agir pendant la saisie dans un champ (seulement avec Ctrl, Alt ou une touche F). */
  inText?: boolean;
  /** Raccourcis par défaut de Moetomo Substation. */
  moetomo: string[];
  /** Raccourcis par défaut d'Aegisub (default_hotkey.json). */
  aegisub: string[];
}

const a = (
  id: string,
  context: ShortcutContext,
  event: string,
  moetomo: string[],
  aegisub: string[],
  extra: Partial<Pick<ShortcutAction, 'detail' | 'inText'>> = {},
): ShortcutAction => ({ id, context, event, moetomo, aegisub, ...extra });

export const ACTIONS: ShortcutAction[] = [
  // Global (Aegisub « Default »).
  a('subtitle/save', 'global', 'ms:save-toast', ['Ctrl+S'], ['Ctrl+S', 'F2'], { inText: true }),
  a('edit/undo', 'global', 'ms:undo', ['Ctrl+Z'], ['Ctrl+Z'], { inText: true }),
  a('edit/redo', 'global', 'ms:redo', ['Ctrl+Shift+Z'], ['Ctrl+Y'], { inText: true }),
  a('subtitle/select/all', 'global', 'ms:select-all-lines', ['Ctrl+A'], ['Ctrl+A']),
  a('edit/line/copy', 'global', 'ms:copy-lines', ['Ctrl+C'], ['Ctrl+C']),
  a('edit/line/paste', 'global', 'ms:paste-lines', ['Ctrl+V'], ['Ctrl+V']),
  a('edit/line/cut', 'global', 'ms:cut-lines', ['Ctrl+X'], ['Ctrl+X']),
  a('edit/line/paste/over', 'global', 'ms:paste-over-lines', ['Ctrl+Shift+V'], ['Ctrl+Shift+V']),
  a('edit/line/delete', 'global', 'ms:delete-selection', ['Ctrl+Backspace'], ['Ctrl+Delete']),
  // Menu du clic droit de la grille (Aegisub « grid_context »).
  a('subtitle/insert/before', 'global', 'ms:insert-line-at', [], [], {
    detail: { position: 'before' },
  }),
  a('subtitle/insert/after', 'global', 'ms:insert-line-at', [], [], {
    detail: { position: 'after' },
  }),
  a('subtitle/insert/videotime', 'global', 'ms:insert-line-video-time', [], []),
  a('edit/line/duplicate', 'global', 'ms:duplicate-lines', [], []),
  a('edit/line/split/before', 'global', 'ms:split-lines', [], ['Ctrl+D'], {
    detail: { side: 'before' },
  }),
  a('edit/line/split/after', 'global', 'ms:split-lines', [], ['Ctrl+Shift+D'], {
    detail: { side: 'after' },
  }),
  a('grid/swap', 'global', 'ms:swap-lines', [], []),
  a('edit/line/join/concatenate', 'global', 'ms:join-lines', [], [], {
    detail: { mode: 'concatenateAll' },
  }),
  a('edit/line/join/keep_first', 'global', 'ms:join-lines', [], [], {
    detail: { mode: 'keepFirst' },
  }),
  a('edit/line/join/as_karaoke', 'global', 'ms:join-lines', [], [], {
    detail: { mode: 'karaoke' },
  }),
  a('time/continuous/start', 'global', 'ms:continuous-times', [], [], {
    detail: { which: 'start' },
  }),
  a('time/continuous/end', 'global', 'ms:continuous-times', [], [], {
    detail: { which: 'end' },
  }),
  a('edit/line/recombine', 'global', 'ms:recombine-lines', [], []),
  a('subtitle/find', 'global', 'ms:open-find', ['Ctrl+F'], ['Ctrl+F'], { inText: true }),
  a('edit/find_replace', 'global', 'ms:open-replace', ['Ctrl+R'], ['Ctrl+H'], { inText: true }),
  a('time/shift', 'global', 'ms:open-retime', ['Ctrl+I'], ['Ctrl+I'], { inText: true }),
  a('substation/script/repeat', 'global', 'ms:repeat-last-script', ['Ctrl+Alt+R'], [], {
    inText: true,
  }),
  a('video/jump/start', 'global', 'ms:seek-line-start', ['Ctrl+1'], ['Ctrl+1'], { inText: true }),
  a('video/jump/end', 'global', 'ms:seek-line-end', ['Ctrl+2'], ['Ctrl+2'], { inText: true }),
  a('time/snap/start_video', 'global', 'ms:snap-start-to-video', ['Ctrl+3', 'B'], ['Ctrl+3'], {
    inText: true,
  }),
  a('time/snap/end_video', 'global', 'ms:snap-end-to-video', ['Ctrl+4', 'N'], ['Ctrl+4'], {
    inText: true,
  }),
  a('grid/line/prev', 'global', 'ms:select-prev-line', ['Up', 'Z'], ['Ctrl+KP_8', 'Left', 'Z']),
  a('grid/line/next', 'global', 'ms:select-next-line', ['Down', 'X'], ['Ctrl+KP_2', 'Right', 'X']),
  a('video/frame/prev', 'global', 'ms:frame-step', ['Left'], ['Left', 'Ctrl+KP_4'], {
    detail: { delta: -1 },
  }),
  a('video/frame/next', 'global', 'ms:frame-step', ['Right'], ['Right', 'Ctrl+KP_6'], {
    detail: { delta: 1 },
  }),
  a('substation/layout/classique', 'global', 'ms:layout-apply', ['Alt+1'], [], {
    detail: { source: 'classique' },
    inText: true,
  }),
  a('substation/layout/calage', 'global', 'ms:layout-apply', ['Alt+2'], [], {
    detail: { source: 'calage' },
    inText: true,
  }),
  a('substation/layout/positionnement', 'global', 'ms:layout-apply', ['Alt+3'], [], {
    detail: { source: 'positionnement' },
    inText: true,
  }),
  a('substation/panel/ass', 'global', 'ms:panel-toggle', ['Ctrl+Shift+A'], [], {
    detail: { id: 'ass' },
    inText: true,
  }),
  // Correcteur (F7) : affiche le panneau, puis passe à la détection suivante.
  a('substation/grammar/next', 'global', 'ms:grammar-next', ['F7'], [], { inText: true }),
  a('substation/layout/relecture', 'global', 'ms:layout-apply', ['Alt+4'], [], {
    detail: { source: 'relecture' },
    inText: true,
  }),
  ...[0, 1, 2, 3, 4].map((i) =>
    a(`substation/layout/user${i + 1}`, 'global', 'ms:layout-apply-user', [`Alt+${i + 5}`], [], {
      detail: { index: i },
      inText: true,
    }),
  ),

  // Forme d'onde et lecture (Aegisub « Audio »).
  a('audio/play/selection', 'audio', 'ms:play-selection', ['Space'], ['Space', 'S']),
  a('substation/play/timing', 'audio', 'ms:play-timing-selection', ['S'], []),
  a('audio/play/to_end', 'audio', 'ms:play-continuous', [], ['T']),
  a('audio/stop', 'audio', 'ms:pause', [], ['H']),
  a('audio/play/toggle', 'audio', 'ms:play-toggle', [], ['B']),
  a('audio/play/line', 'audio', 'ms:play-committed-line', ['R'], ['R']),
  a('audio/play/selection/before', 'audio', 'ms:play-before-start', ['Q'], ['Q']),
  a('audio/play/selection/after', 'audio', 'ms:play-after-end', ['W'], ['W']),
  a('audio/play/selection/begin', 'audio', 'ms:play-selection-start', ['E'], ['E']),
  a('audio/play/selection/end', 'audio', 'ms:play-selection-end', ['D'], ['D']),
  a('audio/commit', 'audio', 'ms:commit-timing', ['G'], ['G', 'Enter']),
  a('substation/commit/next', 'audio', 'ms:commit-timing-advance', ['Shift+G'], []),
  a('time/lead/in', 'audio', 'ms:lead-in', ['C'], ['C']),
  a('time/lead/out', 'audio', 'ms:lead-out', ['V'], ['V']),
  a('time/length/increase', 'audio', 'ms:length-adjust', ['KP_Add'], ['KP_Add'], {
    detail: { grow: true },
  }),
  a('time/length/decrease', 'audio', 'ms:length-adjust', ['KP_Subtract'], ['KP_Subtract'], {
    detail: { grow: false },
  }),
  a(
    'time/length/increase/shift',
    'audio',
    'ms:length-adjust-shift',
    ['Shift+KP_Add'],
    ['Shift+KP_Add'],
    { detail: { grow: true } },
  ),
  a(
    'time/length/decrease/shift',
    'audio',
    'ms:length-adjust-shift',
    ['Shift+KP_Subtract'],
    ['Shift+KP_Subtract'],
    { detail: { grow: false } },
  ),
  a('audio/scroll/left', 'audio', 'ms:waveform-scroll', [], ['A'], { detail: { direction: -1 } }),
  a('audio/scroll/right', 'audio', 'ms:waveform-scroll', [], ['F'], { detail: { direction: 1 } }),

  // Vidéo (Aegisub « Video ») : outils de positionnement, actifs quand le panneau ASS est
  // affiché et que la vidéo a le focus.
  ...(
    [
      ['video/tool/cross', 'cross', 'A'],
      ['video/tool/drag', 'drag', 'S'],
      ['video/tool/rotate/z', 'rotz', 'D'],
      ['video/tool/rotate/xy', 'rotxy', 'F'],
      ['video/tool/scale', 'scale', 'G'],
      ['video/tool/clip', 'clip', 'H'],
      ['video/tool/vector_clip', 'vclip', 'J'],
    ] as const
  ).map(([id, tool, key]) => a(id, 'video', 'ms:ass-tool', [], [key], { detail: { tool } })),

  // Toujours (Aegisub « Always » : le pavé numérique).
  a('substation/always/play/selection', 'always', 'ms:play-selection', [], ['KP_5']),
  a('substation/always/play/before', 'always', 'ms:play-before-start', [], ['KP_1']),
  a('substation/always/play/after', 'always', 'ms:play-after-end', [], ['KP_3']),
  a('substation/always/stop', 'always', 'ms:pause', [], ['KP_8']),
  a('substation/always/commit', 'always', 'ms:commit-timing', [], ['KP_Enter']),
  a('substation/always/prev', 'always', 'ms:select-prev-line', [], ['KP_0']),
  a('substation/always/next', 'always', 'ms:select-next-line', [], ['KP_2']),
  a('substation/always/length/decrease', 'always', 'ms:length-adjust', [], ['KP_7'], {
    detail: { grow: false },
  }),
  a('substation/always/length/increase', 'always', 'ms:length-adjust', [], ['KP_9'], {
    detail: { grow: true },
  }),
];

/** Noms Aegisub des actions « Toujours » regroupées ci-dessus sous un identifiant propre. */
export const AEGISUB_ALWAYS_ALIASES: Record<string, string> = {
  'substation/always/play/selection': 'audio/play/selection',
  'substation/always/play/before': 'audio/play/selection/before',
  'substation/always/play/after': 'audio/play/selection/after',
  'substation/always/stop': 'audio/stop',
  'substation/always/commit': 'audio/commit',
  'substation/always/prev': 'time/prev',
  'substation/always/next': 'time/next',
  'substation/always/length/decrease': 'time/length/decrease',
  'substation/always/length/increase': 'time/length/increase',
};

/** Commandes Aegisub dont le nom diffère du nôtre dans un contexte donné. */
export const AEGISUB_RENAMES: Record<string, string> = {
  'time/prev': 'grid/line/prev',
  'time/next': 'grid/line/next',
  'grid/line/prev': 'grid/line/prev',
  'grid/line/next': 'grid/line/next',
};

export const ACTIONS_BY_ID = new Map(ACTIONS.map((x) => [x.id, x]));

/** Contexte du panneau qui a le focus (attribut `data-ms-context` des panneaux). */
export const PANEL_CONTEXT: Record<string, ShortcutContext> = {
  video: 'video',
  waveform: 'audio',
  grid: 'grid',
  history: 'grid',
  line: 'line',
  ass: 'video',
  grammar: 'line',
};
