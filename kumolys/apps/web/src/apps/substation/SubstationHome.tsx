import { useEffect, useMemo, useState } from 'react';
import { baseName, parentPath, type FileEntry, type SpaceInfo } from '@kumolys/shared';
import { ApiError, filesApi, writeBlobFile } from '../../api';
import { useAppMenus } from '../../desktop/appMenus';
import type { WindowFile } from '../../desktop/windows';
import { FilePickerDialog } from '../mail/FilePickerDialog';
import {
  forgetOpened,
  isSubtitleName,
  mergeRecent,
  readOpened,
  SUBTITLE_EXTENSIONS,
  type RecentSubtitle,
} from './recent';
import { CPS_WARNING, progressPercent, subtitleStats, type SubtitleStats } from './stats';
import {
  DEFAULT_TEMPLATE_ID,
  formatChoices,
  newFileName,
  PROJECT_TEMPLATES,
  templateById,
  type SubtitleTemplate,
} from './templates';
import './substation-home.css';
import { openFromHome } from './tracks/homeOpen';
import { isSupName, isTrackVideoName } from './tracks/tracks';
import './tracks/tracks.css';
import { currentLocale, N_, tNow, useT } from '../../i18n';

export type LauncherMode = 'home' | 'new' | 'open';

interface Folder {
  space: string;
  path: string;
}

const LAST_DIR = 'kumolys.substation.lastDir';

function lastFolder(): Folder | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_DIR) ?? 'null') as Folder | null;
    return v && typeof v.space === 'string' && typeof v.path === 'string' ? v : null;
  } catch {
    return null;
  }
}

function rememberFolder(f: Folder): void {
  try {
    localStorage.setItem(LAST_DIR, JSON.stringify(f));
  } catch {
    // Stockage local indisponible.
  }
}

function joinPath(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir}/${name}`;
}

function spaceName(id: string, spaces: SpaceInfo[]): string {
  return (
    spaces.find((s) => s.id === id)?.name ?? (id === 'home' ? tNow('Personnel') : tNow('Partagé'))
  );
}

/** « Personnel › Sous-titres › Saison 1 » */
function folderLabel(f: Folder, spaces: SpaceInfo[]): string {
  return [spaceName(f.space, spaces), ...f.path.split('/').filter(Boolean)].join(' › ');
}

/** « il y a 9 min », « hier », « 28 nov. » */
export function relativeDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return tNow('à l’instant');
  if (minutes < 60) return tNow('il y a {n} min', { n: minutes });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days === 0) return tNow('il y a {n} h', { n: Math.round(minutes / 60) });
  if (days === 1) return tNow('hier');
  return d.toLocaleDateString(currentLocale(), {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

const keyOf = (f: Pick<WindowFile, 'space' | 'path'>) => `${f.space}|${f.path}`;

function useSpaces(): SpaceInfo[] {
  const [spaces, setSpaces] = useState<SpaceInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    filesApi.spaces().then(
      (s) => {
        if (!cancelled) setSpaces(s);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return spaces;
}

/** Recherche des sous-titres (par nom) dans les espaces donnés. */
async function findSubtitles(spaceIds: string[], text: string): Promise<FileEntry[]> {
  const queries = text.trim()
    ? [text.trim()]
    : SUBTITLE_EXTENSIONS.filter((e) => e !== 'xml').map((e) => `.${e}`);
  const found = new Map<string, FileEntry>();
  await Promise.all(
    spaceIds.flatMap((space) =>
      queries.map((q) =>
        filesApi.search(space, q).then(
          (list) => {
            for (const e of list) if (!e.isDir && isSubtitleName(e.name)) found.set(keyOf(e), e);
          },
          () => undefined,
        ),
      ),
    ),
  );
  return [...found.values()].sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
}

/** Coups d'œil (vignettes, vérifications) des fichiers affichés, lus une fois chacun. */
const statsCache = new Map<string, SubtitleStats | null>();
/** Pour les tests : repartir d'un cache vide. */
export const statsCacheForTests = statsCache;
const MAX_STATS_BYTES = 2_000_000;

interface StatsTarget {
  id?: number;
  name: string;
  etag?: string;
  size?: number;
}

/** Composants qui attendent un coup d'œil : prévenus dès qu'un fichier est lu. */
const statsListeners = new Set<() => void>();

function useStats(files: StatsTarget[]) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    statsListeners.add(listener);
    return () => {
      statsListeners.delete(listener);
    };
  }, []);
  const wanted = files.filter(
    (f): f is StatsTarget & { id: number } =>
      typeof f.id === 'number' && f.id > 0 && (f.size ?? 0) <= MAX_STATS_BYTES,
  );
  const signature = wanted.map((f) => `${f.id}:${f.etag ?? ''}`).join(',');
  useEffect(() => {
    for (const f of wanted) {
      const key = `${f.id}:${f.etag ?? ''}`;
      if (statsCache.has(key)) continue;
      statsCache.set(key, null);
      fetch(filesApi.contentUrl(f.id), { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
        .then((text) => {
          statsCache.set(key, subtitleStats(f.name, text));
          statsListeners.forEach((l) => l());
        })
        .catch(() => undefined);
    }
    // `signature` résume `wanted`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return (f: StatsTarget) =>
    typeof f.id === 'number' ? (statsCache.get(`${f.id}:${f.etag ?? ''}`) ?? null) : null;
}

interface LauncherProps {
  mode: LauncherMode;
  /** Ouvre un sous-titre (dans cette fenêtre si elle est vide, sinon dans une nouvelle). */
  onOpen: (file: WindowFile) => void;
  /** Ferme l'écran posé sur un sous-titre ouvert (absent sur une fenêtre vide). */
  onClose?: () => void;
  /** Sous-titre ouvert dans la fenêtre : on crée à côté par défaut. */
  current?: WindowFile;
  /** Nom de la personne connectée (« Bonjour, Yukimi »). */
  userName?: string;
  /** Ouvre les réglages de Substation (bouton masqué sans). */
  onOpenSettings?: () => void;
}

/**
 * Accueil de Kumolys Substation, et ses deux écrans « Nouveau projet » et « Ouvrir » (aussi
 * affichés seuls par-dessus un sous-titre ouvert, depuis le menu Fichier de l'éditeur).
 */
export function SubstationLauncher({
  mode,
  onOpen,
  onClose,
  current,
  userName,
  onOpenSettings,
}: LauncherProps) {
  const spaces = useSpaces();
  const near =
    current && current.path !== '/'
      ? { space: current.space, path: parentPath(current.path) }
      : null;
  if (mode === 'new')
    return (
      <NewSubtitleDialog
        spaces={spaces}
        start={near ?? lastFolder() ?? { space: 'home', path: '/' }}
        onCreated={(file) => {
          onClose?.();
          onOpen(file);
        }}
        onClose={() => onClose?.()}
      />
    );
  if (mode === 'open')
    return (
      <OpenSubtitleDialog
        onPick={(files) => {
          onClose?.();
          files.forEach(onOpen);
        }}
        onClose={() => onClose?.()}
      />
    );
  return (
    <SubstationHome
      spaces={spaces}
      onOpen={onOpen}
      onClose={onClose}
      start={near}
      userName={userName}
      onOpenSettings={onOpenSettings}
    />
  );
}

type View = 'home' | 'projects' | 'shared' | 'templates' | 'fonts' | 'help';
type Tab = 'recent' | 'shared' | 'pinned';

interface Item extends WindowFile {
  id?: number;
  at: string;
  size?: number;
  etag?: string;
  opened?: boolean;
}

const fromEntry = (e: FileEntry): Item => ({
  id: e.id,
  space: e.space,
  path: e.path,
  name: e.name,
  at: e.mtime,
  size: e.size,
  etag: e.etag,
});

const NAV: [View, string, string][] = [
  ['home', '⌂', N_('Accueil')],
  ['projects', '▤', N_('Projets')],
  ['shared', '⇆', N_('Partagés avec moi')],
  ['templates', '❖', N_('Modèles de styles')],
  ['fonts', 'Aa', N_('Polices du projet')],
];

const TABS: [Tab, string][] = [
  ['recent', N_('Projets récents')],
  ['shared', N_('Partagés avec moi')],
  ['pinned', N_('Épinglés')],
];

function SubstationHome({
  spaces,
  onOpen,
  onClose,
  start,
  userName,
  onOpenSettings,
}: {
  spaces: SpaceInfo[];
  onOpen: (file: WindowFile) => void;
  onClose?: () => void;
  start: Folder | null;
  userName?: string;
  onOpenSettings?: () => void;
}) {
  const { t } = useT();
  const [view, setView] = useState<View>('home');
  const [tab, setTab] = useState<Tab>('recent');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<{ kind: 'new'; template: string } | { kind: 'open' } | null>(
    null,
  );
  const [opened, setOpened] = useState<RecentSubtitle[]>(() => readOpened());
  const [modified, setModified] = useState<FileEntry[]>([]);
  const [pinned, setPinned] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      filesApi.recent().then(
        (l) => {
          if (!cancelled) setModified(l);
        },
        () => undefined,
      ),
      filesApi.favorites().then(
        (l) => {
          if (!cancelled) setPinned(l.filter((e) => !e.isDir && isSubtitleName(e.name)));
        },
        () => undefined,
      ),
    ]).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Les récents ouverts ici sont complétés par ce que Fichiers sait d'eux (id, taille, etag).
  const known = useMemo(() => {
    const map = new Map<string, FileEntry>();
    for (const e of [...modified, ...pinned]) map.set(keyOf(e), e);
    return map;
  }, [modified, pinned]);
  const recent: Item[] = useMemo(
    () =>
      mergeRecent(opened, modified).map((r) => {
        const e = known.get(keyOf(r));
        return e ? { ...fromEntry(e), at: r.at, opened: r.opened } : r;
      }),
    [opened, modified, known],
  );
  const tabItems =
    tab === 'recent'
      ? recent
      : tab === 'shared'
        ? recent.filter((r) => r.space.startsWith('sh:'))
        : pinned.map(fromEntry);
  const firstName = userName?.trim().split(/\s+/)[0];
  const newProject = (template = DEFAULT_TEMPLATE_ID) => setDialog({ kind: 'new', template });
  const heading =
    view === 'home'
      ? firstName
        ? t('Bonjour, {name}', { name: firstName })
        : t('Bonjour')
      : t(NAV.find(([id]) => id === view)?.[2] ?? 'Aide et raccourcis');

  return (
    <div
      className="ssh"
      data-testid="substation-home"
      onKeyDown={(e) => {
        // Ctrl+O (⌘O) : ouvrir, quand le focus est dans l'accueil.
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
          e.preventDefault();
          setDialog({ kind: 'open' });
        }
      }}
    >
      {!onClose && (
        <HomeMenus onNew={() => newProject()} onOpen={() => setDialog({ kind: 'open' })} />
      )}
      <aside className="ssh-rail">
        {/* Pas d'en-tête : le nom de l'app est dans la barre du haut du bureau. */}
        <button type="button" className="ssh-btn ssh-btn--primary" onClick={() => newProject()}>
          {t('＋ Nouveau projet')}
        </button>
        <button type="button" className="ssh-btn" onClick={() => setDialog({ kind: 'open' })}>
          {t('📂 Ouvrir…')}
        </button>
        <nav className="ssh-nav" aria-label="Substation">
          {NAV.map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              className={view === id ? 'is-on' : undefined}
              aria-current={view === id ? 'page' : undefined}
              onClick={() => {
                setView(id);
                setQuery('');
              }}
            >
              <span className="ssh-k" aria-hidden="true">
                {icon}
              </span>
              {label}
            </button>
          ))}
        </nav>
        <span className="ssh-grow" />
        <nav className="ssh-nav" aria-label={t('Plus')}>
          {onOpenSettings && (
            <button type="button" onClick={onOpenSettings}>
              <span className="ssh-k" aria-hidden="true">
                ⚙
              </span>
              {t('Réglages de Substation')}
            </button>
          )}
          <button
            type="button"
            className={view === 'help' ? 'is-on' : undefined}
            aria-current={view === 'help' ? 'page' : undefined}
            onClick={() => setView('help')}
          >
            <span className="ssh-k" aria-hidden="true">
              ?
            </span>
            {t('Aide et raccourcis')}
          </button>
        </nav>
      </aside>

      <main className="ssh-main">
        <div className="ssh-hello">
          <h1>{heading}</h1>
          <input
            type="search"
            className="ssh-search"
            placeholder={t('⌕ Rechercher un projet, un épisode')}
            aria-label={t('Rechercher un sous-titre')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {onClose && (
            <button type="button" className="ssh-btn ssh-back" onClick={onClose}>
              {t('Revenir au sous-titre')}
            </button>
          )}
        </div>

        {query.trim() ? (
          <SearchResults query={query} spaces={spaces} onOpen={onOpen} />
        ) : view === 'home' ? (
          <>
            <section className="ssh-section">
              <h2>
                {t('Nouveau projet')}
                <button type="button" className="ssh-more" onClick={() => setView('templates')}>
                  {t('Gérer les modèles de styles →')}
                </button>
              </h2>
              <TemplateRow onPick={newProject} />
            </section>

            <section className="ssh-section">
              <div className="ssh-tabs" role="tablist" aria-label={t('Projets')}>
                {TABS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    className={tab === id ? 'is-on' : undefined}
                    onClick={() => setTab(id)}
                  >
                    {t(label)}
                  </button>
                ))}
                <span className="ssh-tabs-r">
                  {t('Ouvre aussi :')} {SUBTITLE_EXTENSIONS.map((e) => `.${e}`).join(', ')}
                </span>
              </div>
              <ProjectCards
                items={tabItems}
                spaces={spaces}
                loading={loading}
                empty={
                  tab === 'pinned'
                    ? t(
                        'Aucun sous-titre épinglé. Dans Fichiers, ajoutez un sous-titre aux favoris pour l’épingler ici.',
                      )
                    : tab === 'shared'
                      ? t('Aucun sous-titre partagé avec vous récemment.')
                      : t(
                          'Aucun sous-titre récent. Créez un projet, ou ouvrez un sous-titre de Fichiers.',
                        )
                }
                onOpen={onOpen}
                onForget={(item) => {
                  forgetOpened(item);
                  setOpened(readOpened());
                }}
              />
            </section>

            <Insights items={recent.slice(0, 8)} />
          </>
        ) : view === 'projects' ? (
          <ProjectList
            spaceIds={['home', ...spaces.filter((s) => s.kind === 'group').map((s) => s.id)]}
            spaces={spaces}
            onOpen={onOpen}
            empty={t('Aucun sous-titre dans votre espace personnel ni vos dossiers de groupe.')}
          />
        ) : view === 'shared' ? (
          <SharedList spaces={spaces} onOpen={onOpen} />
        ) : view === 'templates' ? (
          <TemplatesView onPick={newProject} />
        ) : view === 'fonts' ? (
          <FontsView />
        ) : (
          <HelpView />
        )}
      </main>

      {dialog?.kind === 'new' && (
        <NewSubtitleDialog
          spaces={spaces}
          start={start ?? lastFolder() ?? { space: 'home', path: '/' }}
          initialTemplate={dialog.template}
          onCreated={(file) => {
            setDialog(null);
            onOpen(file);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'open' && (
        <OpenSubtitleDialog
          onPick={(files) => {
            setDialog(null);
            files.forEach(onOpen);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/**
 * Menus de l'accueil dans la barre du haut du bureau. Seulement sur une fenêtre vide : posé sur
 * un sous-titre ouvert, l'accueil laisse la barre aux menus de l'éditeur.
 */
function HomeMenus({ onNew, onOpen }: { onNew: () => void; onOpen: () => void }) {
  const { t } = useT();
  useAppMenus([
    {
      label: t('Fichier'),
      items: [
        { label: t('Nouveau projet…'), onSelect: onNew },
        { label: t('Ouvrir…'), shortcut: 'Ctrl+O', onSelect: onOpen },
      ],
    },
  ]);
  return null;
}

function extensionOf(name: string): string {
  return (/\.([^./]+)$/.exec(name)?.[1] ?? '').toUpperCase();
}

/** Fonds de vignette (une « image » de la vidéo), choisis d'après le nom. */
const BACKDROPS = [
  'linear-gradient(160deg,#203a43,#2c5364 60%,#e2b04a)',
  'linear-gradient(160deg,#355c7d,#6c5b7b 60%,#c06c84)',
  'radial-gradient(ellipse at 50% 120%,#f72585 0 30%,#3a0ca3 60%,#10002b)',
  'linear-gradient(180deg,#9ad0f5,#f6e7c1 55%,#4b7b3a 56%)',
  'linear-gradient(135deg,#232526,#414345)',
  'linear-gradient(160deg,#0f2027,#203a43 50%,#2c5364)',
  'linear-gradient(170deg,#42275a,#734b6d)',
];

export function backdropFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BACKDROPS[h % BACKDROPS.length] ?? 'linear-gradient(135deg,#232526,#414345)';
}

function TemplateRow({ onPick }: { onPick: (id: string) => void }) {
  const { t } = useT();
  return (
    <ul className="ssh-tpls">
      {PROJECT_TEMPLATES.map((tpl, i) => (
        <li key={tpl.id}>
          <button
            type="button"
            className={`ssh-tpl${i === 0 ? ' ssh-tpl--blank' : ''}`}
            onClick={() => onPick(tpl.id)}
            title={t(tpl.description)}
          >
            {i === 0 ? (
              <span className="ssh-tpl-plus" aria-hidden="true">
                ＋
              </span>
            ) : (
              <TemplatePreview template={tpl} />
            )}
            <strong>{t(tpl.name)}</strong>
            <small>{t(tpl.summary)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

function TemplatePreview({ template }: { template: SubtitleTemplate }) {
  const { t } = useT();
  return (
    <span className="ssh-tpl-th" aria-hidden="true">
      <span className={`ssh-pv ssh-pv--${template.id}`}>
        {template.preview ? t(template.preview) : t('Bonjour !')}
      </span>
    </span>
  );
}

function ProjectCards({
  items,
  spaces,
  loading,
  empty,
  onOpen,
  onForget,
}: {
  items: Item[];
  spaces: SpaceInfo[];
  loading: boolean;
  empty: string;
  onOpen: (file: WindowFile) => void;
  onForget: (item: Item) => void;
}) {
  const { t } = useT();
  const shown = items.slice(0, 5);
  const stats = useStats(shown);
  if (shown.length === 0) return <p className="ssh-empty">{loading ? t('Chargement…') : empty}</p>;
  return (
    <ul className="ssh-cards">
      {shown.map((item, i) => {
        const s = stats(item);
        const pct = s ? progressPercent(s) : null;
        return (
          <li key={keyOf(item)} className="ssh-card">
            <button
              type="button"
              className="ssh-card-open"
              onClick={() => onOpen({ space: item.space, path: item.path, name: item.name })}
              title={folderLabel({ space: item.space, path: item.path }, spaces)}
            >
              <span
                className={`ssh-thumb${i === 0 ? ' is-first' : ''}`}
                style={{ background: backdropFor(item.name) }}
              >
                <span className="ssh-format">{extensionOf(item.name)}</span>
                {s?.sample && (
                  <span className="ssh-thumb-line">
                    {/^[—–-]/.test(s.sample) ? s.sample : `— ${s.sample}`}
                  </span>
                )}
                {pct !== null && (
                  <span className="ssh-progress" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                )}
              </span>
              <span className="ssh-card-name">{item.name.replace(/\.[^.]+$/, '')}</span>
              <small className="ssh-card-meta">
                {folderLabel({ space: item.space, path: parentPath(item.path) }, spaces)} ·{' '}
                {relativeDate(item.at)}
                {s && s.lines > 0
                  ? ` · ${t('{pct} % rempli', { pct: pct ?? 0 })}`
                  : s
                    ? ` · ${t('vide')}`
                    : ''}
              </small>
            </button>
            {item.opened && (
              <button
                type="button"
                className="ssh-card-forget"
                aria-label={t('Retirer {name} des récents', { name: item.name })}
                title={t('Retirer des récents')}
                onClick={() => onForget(item)}
              >
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** « À relire » et « Vérifications » des projets récents. */
function Insights({ items }: { items: Item[] }) {
  const { t } = useT();
  const stats = useStats(items);
  const withStats = items
    .map((item) => ({ item, s: stats(item) }))
    .filter((x): x is { item: Item; s: SubtitleStats } => x.s !== null);
  const toReview = withStats.filter(({ s }) => s.lines > s.filled);
  const latest = withStats[0];
  const title = (i: Item) => i.name.replace(/\.[^.]+$/, '');
  const checks = latest
    ? [
        latest.s.fast > 0 &&
          (latest.s.fast > 1
            ? t('{n} lignes au-dessus de {cps} car./s', { n: latest.s.fast, cps: CPS_WARNING })
            : t('1 ligne au-dessus de {cps} car./s', { cps: CPS_WARNING })),
        latest.s.overlaps > 0 &&
          (latest.s.overlaps > 1
            ? t('{n} chevauchements', { n: latest.s.overlaps })
            : t('1 chevauchement')),
        latest.s.short > 0 &&
          (latest.s.short > 1
            ? t('{n} lignes trop courtes', { n: latest.s.short })
            : t('1 ligne trop courte')),
      ].filter(Boolean)
    : [];
  return (
    <div className="ssh-insights">
      <div className="ssh-insight">
        <b>
          {t('À relire')}{' '}
          {toReview.length > 0 && <span className="ssh-badge">{toReview.length}</span>}
        </b>
        <p>
          {withStats.length === 0
            ? t('Les sous-titres récents encore incomplets apparaîtront ici.')
            : toReview.length === 0
              ? t('Toutes les lignes des projets récents ont leur texte.')
              : toReview
                  .slice(0, 3)
                  .map(({ item, s }) =>
                    s.lines - s.filled > 1
                      ? t('{name} : {n} lignes sans texte', {
                          name: title(item),
                          n: s.lines - s.filled,
                        })
                      : t('{name} : 1 ligne sans texte', { name: title(item) }),
                  )
                  .join(' · ')}
        </p>
      </div>
      <div className="ssh-insight">
        <b>{t('Vérifications')}</b>
        <p>
          {!latest
            ? t('Vitesse de lecture, chevauchements et durées du dernier projet.')
            : checks.length === 0
              ? t('{name} : rien à signaler (vitesse, chevauchements, durées).', {
                  name: title(latest.item),
                })
              : `${title(latest.item)} : ${checks.join(' · ')}`}
        </p>
      </div>
    </div>
  );
}

function FileRows({
  entries,
  spaces,
  onOpen,
}: {
  entries: FileEntry[];
  spaces: SpaceInfo[];
  onOpen: (file: WindowFile) => void;
}) {
  return (
    <ul className="ssh-list">
      {entries.map((e) => (
        <li key={keyOf(e)}>
          <button
            type="button"
            onClick={() => onOpen({ space: e.space, path: e.path, name: e.name })}
          >
            <span className="ssh-format">{extensionOf(e.name)}</span>
            <span className="ssh-list-name">{e.name}</span>
            <span className="ssh-list-where">
              {folderLabel({ space: e.space, path: parentPath(e.path) }, spaces)}
            </span>
            <span className="ssh-list-date">{e.id > 0 ? relativeDate(e.mtime) : ''}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function useFound(spaceIds: string[], text: string): FileEntry[] | null {
  const [result, setResult] = useState<{ key: string; entries: FileEntry[] } | null>(null);
  const key = `${spaceIds.join(',')}|${text.trim()}`;
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        void findSubtitles(spaceIds, text).then((entries) => {
          if (!cancelled) setResult({ key, entries });
        });
      },
      text.trim() ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `key` résume les espaces et le texte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return result?.key === key ? result.entries : null;
}

function ProjectList({
  spaceIds,
  spaces,
  onOpen,
  empty,
}: {
  spaceIds: string[];
  spaces: SpaceInfo[];
  onOpen: (file: WindowFile) => void;
  empty: string;
}) {
  const { t } = useT();
  const entries = useFound(spaceIds, '');
  if (!entries) return <p className="ssh-empty">{t('Recherche des sous-titres…')}</p>;
  if (entries.length === 0) return <p className="ssh-empty">{empty}</p>;
  return <FileRows entries={entries} spaces={spaces} onOpen={onOpen} />;
}

function SharedList({
  spaces,
  onOpen,
}: {
  spaces: SpaceInfo[];
  onOpen: (file: WindowFile) => void;
}) {
  const { t } = useT();
  const shares = spaces.filter((s) => s.kind === 'share');
  // Un fichier partagé seul est un espace à lui tout seul (chemin « / »).
  const single: FileEntry[] = shares
    .filter((s) => !s.isDir && isSubtitleName(s.name))
    .map((s) => ({
      id: -1,
      name: s.name,
      path: '/',
      isDir: false,
      size: 0,
      mime: '',
      mtime: new Date(0).toISOString(),
      etag: '',
      favorite: false,
      space: s.id,
      permissions: s.permissions,
    }));
  const inFolders = useFound(
    shares.filter((s) => s.isDir).map((s) => s.id),
    '',
  );
  if (!inFolders) return <p className="ssh-empty">{t('Recherche des sous-titres partagés…')}</p>;
  const all = [...inFolders, ...single];
  if (all.length === 0)
    return <p className="ssh-empty">{t('Personne ne vous a encore partagé de sous-titre.')}</p>;
  return <FileRows entries={all} spaces={spaces} onOpen={onOpen} />;
}

function SearchResults({
  query,
  spaces,
  onOpen,
}: {
  query: string;
  spaces: SpaceInfo[];
  onOpen: (file: WindowFile) => void;
}) {
  const { t } = useT();
  const ids = ['home', ...spaces.filter((s) => s.id !== 'home' && s.isDir).map((s) => s.id)];
  const entries = useFound(ids, query);
  return (
    <section className="ssh-section">
      <h2>{t('Résultats pour « {query} »', { query: query.trim() })}</h2>
      {!entries ? (
        <p className="ssh-empty">{t('Recherche…')}</p>
      ) : entries.length === 0 ? (
        <p className="ssh-empty">{t('Aucun sous-titre ne porte ce nom.')}</p>
      ) : (
        <FileRows entries={entries} spaces={spaces} onOpen={onOpen} />
      )}
    </section>
  );
}

function TemplatesView({ onPick }: { onPick: (id: string) => void }) {
  const { t } = useT();
  return (
    <section className="ssh-section">
      <p className="ssh-lead">
        {t(
          'Chaque modèle crée un fichier dans Fichiers avec ses styles prêts à l’emploi. Les styles se modifient ensuite dans l’éditeur (Fichier › Gestionnaire de styles).',
        )}
      </p>
      <ul className="ssh-tpl-list">
        {PROJECT_TEMPLATES.map((tpl) => (
          <li key={tpl.id}>
            <TemplatePreview template={tpl} />
            <div>
              <strong>{t(tpl.name)}</strong>
              <p>{t(tpl.description)}</p>
              <span className="ssh-tags">
                {[
                  ...tpl.tags,
                  ...formatChoices(tpl.id)
                    .slice(1)
                    .map((f) => f.extension.toUpperCase()),
                ].map((tag) => (
                  <span key={tag} className="ssh-tag">
                    {t(tag)}
                  </span>
                ))}
              </span>
            </div>
            <button type="button" className="ssh-btn" onClick={() => onPick(tpl.id)}>
              {t('Créer')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Polices livrées avec Substation (rendu ASS identique pour tous les co-éditeurs). */
const FONTS: [string, string, string][] = [
  ['Kozuka Gothic Pr6N H', 'kozuka', N_('Style Default de Substation')],
  ['Liberation Sans', 'sans', N_('Remplace Arial, même chasse')],
  ['Liberation Serif', 'serif', N_('Remplace Times New Roman et Georgia')],
  ['Roboto', 'roboto', N_('Sans empattement moderne')],
  ['Noto Sans JP', 'jp', N_('Repli pour le japonais')],
];

function FontsView() {
  const { t } = useT();
  return (
    <section className="ssh-section">
      <p className="ssh-lead">
        {t(
          'Ces polices sont fournies par Kumolys : la vidéo et l’aperçu les utilisent pour tout le monde, même si elles ne sont pas installées sur l’ordinateur. Une police absente est remplacée par la plus proche.',
        )}
      </p>
      <ul className="ssh-fonts">
        {FONTS.map(([name, id, note]) => (
          <li key={name}>
            <span className={`ssh-font-sample ssh-font--${id}`}>You will always be mine あ</span>
            <strong>{name}</strong>
            <small>{t(note)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHORTCUTS: [string, string][] = [
  [N_('[raccourci] Espace'), N_('Lire la ligne sélectionnée')],
  [N_('[raccourci] ↑ / ↓ ou Z / X'), N_('Ligne précédente / suivante')],
  [N_('[raccourci] G / Maj+G'), N_('Valider le calage (et passer à la suivante)')],
  ['C / V', N_('Avancer le début / la fin (lead-in, lead-out)')],
  ['B / N', N_('Début / fin de la ligne à l’image actuelle')],
  ['Ctrl+1 / Ctrl+2', N_('Aller au début / à la fin de la ligne')],
  ['Ctrl+3 / Ctrl+4', N_('Caler le début / la fin sur l’image actuelle')],
  [N_('[raccourci] Pavé + / −'), N_('Allonger / raccourcir la ligne d’une image')],
  [N_('[raccourci] Entrée'), N_('Valider le texte')],
  [N_('[raccourci] Ctrl+Z / Ctrl+Maj+Z'), N_('Annuler / rétablir')],
  ['Ctrl+C / Ctrl+V', N_('Copier / coller des lignes (format ASS)')],
  [N_('[raccourci] Ctrl+Retour arrière'), N_('Supprimer les lignes sélectionnées')],
  ['Ctrl+S', N_('Enregistrer')],
  [N_('[raccourci] Ctrl+O (accueil)'), N_('Ouvrir un sous-titre')],
];

function HelpView() {
  const { t } = useT();
  return (
    <section className="ssh-section">
      <p className="ssh-lead">
        {t(
          'Tous ceux qui ouvrent un sous-titre le modifient en même temps, sans verrou : chacun voit les lignes sélectionnées des autres, et le fichier s’enregistre tout seul dans Fichiers.',
        )}
      </p>
      <dl className="ssh-keys">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys}>
            <dt>
              <kbd>{t(keys)}</kbd>
            </dt>
            <dd>{t(what)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** « Nouveau projet » : nom, modèle, format et dossier, puis création dans Fichiers. */
export function NewSubtitleDialog({
  spaces,
  start,
  initialTemplate = DEFAULT_TEMPLATE_ID,
  onCreated,
  onClose,
}: {
  spaces: SpaceInfo[];
  start: Folder;
  initialTemplate?: string;
  onCreated: (file: WindowFile) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState('Sans titre');
  const [templateId, setTemplateId] = useState(initialTemplate);
  const [folder, setFolder] = useState<Folder>(start);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const template = templateById(templateId);
  const baseId = template.formatOf ?? template.id;
  const formats = formatChoices(templateId);
  const fileName = newFileName(name, template);

  async function create() {
    if (!fileName || busy) return;
    setBusy(true);
    setError(null);
    try {
      const content = template.build(fileName.replace(/\.[^.]+$/, ''));
      const entry = await writeBlobFile(
        folder.space,
        joinPath(folder.path, fileName),
        new Blob([content], { type: 'text/plain' }),
        'fail',
      );
      rememberFolder(folder);
      onCreated({ space: entry.space, path: entry.path, name: entry.name });
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? t('« {name} » existe déjà dans ce dossier. Choisissez un autre nom.', {
              name: fileName,
            })
          : err instanceof Error
            ? err.message
            : t('Création impossible.'),
      );
      setBusy(false);
    }
  }

  if (picking)
    return (
      <FilePickerDialog
        mode="folder"
        title={t('Dossier du nouveau projet')}
        pickLabel={t('Choisir ce dossier')}
        onPick={({ space, dir }) => {
          setFolder({ space, path: dir });
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    );

  return (
    <div className="files-overlay ssh-overlay" onClick={onClose}>
      <form
        className="files-dialog ssh-new"
        role="dialog"
        aria-label={t('Nouveau projet')}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h3>{t('Nouveau projet')}</h3>
        <label className="ssh-field">
          <span>{t('Nom')}</span>
          <span className="ssh-name">
            <input
              className="field"
              value={name}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              aria-label={t('Nom du projet')}
            />
            <span className="ssh-ext">.{template.extension}</span>
          </span>
        </label>
        <fieldset className="ssh-field ssh-choices">
          <legend>{t('Modèle')}</legend>
          {PROJECT_TEMPLATES.map((tpl) => (
            <label key={tpl.id} className={tpl.id === baseId ? 'is-on' : undefined}>
              <input
                type="radio"
                name="ssh-template"
                value={tpl.id}
                checked={tpl.id === baseId}
                onChange={() => setTemplateId(tpl.id)}
              />
              <span>
                <strong>{t(tpl.name)}</strong>
                <small>{t(tpl.summary)}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {formats.length > 1 && (
          <div className="ssh-field">
            <span>{t('Format')}</span>
            <span className="ssh-formats" role="radiogroup" aria-label={t('Format')}>
              {formats.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={f.id === template.id}
                  className={f.id === template.id ? 'is-on' : undefined}
                  onClick={() => setTemplateId(f.id)}
                  title={f.description}
                >
                  .{f.extension}
                </button>
              ))}
            </span>
          </div>
        )}
        <div className="ssh-field">
          <span>{t('Dossier')}</span>
          <span className="ssh-folder">
            <span className="ssh-folder-label">{folderLabel(folder, spaces)}</span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => setPicking(true)}
            >
              {t('Changer…')}
            </button>
          </span>
        </div>
        <p className="ssh-hint">{t('La vidéo se choisit ensuite dans l’éditeur (menu Vidéo).')}</p>
        {!fileName && <p className="form-error">{t('Donnez un nom au projet (sans « / »).')}</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('Annuler')}
          </button>
          <span className="form-actions-spacer" />
          <button type="submit" className="btn" disabled={!fileName || busy}>
            {busy ? t('Création…') : t('Créer et ouvrir')}
          </button>
        </div>
      </form>
    </div>
  );
}

/** « Ouvrir » : choix d'un ou plusieurs sous-titres dans Fichiers. */
export function OpenSubtitleDialog({
  onPick,
  onClose,
}: {
  onPick: (files: WindowFile[]) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  if (error)
    return (
      <div className="sst-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="sst-dialog sst-dialog--narrow" role="alertdialog" aria-modal="true">
          <p className="sst-error">{t('Ouverture de la piste impossible : {error}', { error })}</p>
          <div className="sst-actions">
            <button type="button" onClick={onClose}>
              {t('Fermer')}
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <FilePickerDialog
      mode="files"
      title={t('Ouvrir un sous-titre')}
      rememberKey="open-substation"
      pickLabel={t('Ouvrir')}
      accept={(e) => isSubtitleName(e.name) || isTrackVideoName(e.name) || isSupName(e.name)}
      onPick={({ entries }) => {
        // Une vidéo ou un .sup : nouveau .ass à côté, qui s'ouvre sur ses pistes ou sur le PGS.
        const subtitles = entries.filter((e) => isSubtitleName(e.name));
        const other = entries.filter((e) => !isSubtitleName(e.name));
        void Promise.all(other.map(openFromHome)).then(
          (created) =>
            onPick([
              ...subtitles.map((e) => ({
                space: e.space,
                path: e.path,
                name: e.name || baseName(e.path),
              })),
              ...created,
            ]),
          (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
        );
      }}
      onClose={onClose}
    />
  );
}
