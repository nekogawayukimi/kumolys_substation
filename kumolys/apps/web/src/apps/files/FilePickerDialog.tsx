import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { parentPath, type FileEntry, type SpaceInfo } from '@kumolys/shared';
import { filesApi } from '../../api';
import { formatBytes } from '../../format';
import { FileIcon, ServerIcon } from './FileIcon';
import './file-picker.css';
import { currentLocale, tNow, useT } from '../../i18n';

/** Où l'on se trouve dans le sélecteur : un dossier d'un espace, ou une liste à part. */
export type PickerPlace =
  | { kind: 'space'; space: string; path: string }
  | { kind: 'favorites' }
  | { kind: 'recent' }
  | { kind: 'shared' };

export interface PickedFiles {
  entries: FileEntry[];
  space: string;
  dir: string;
}

const LAST_KEY = 'kumolys.picker.last';

/** Dernier dossier ouvert par un sélecteur (par usage : « substation-video », « newnovel »…). */
function readLast(key: string | undefined): { space: string; path: string } | null {
  if (!key) return null;
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') as Record<string, unknown>;
    const v = all[key] as { space?: unknown; path?: unknown } | undefined;
    return typeof v?.space === 'string' && typeof v.path === 'string'
      ? { space: v.space, path: v.path }
      : null;
  } catch {
    return null;
  }
}

function writeLast(key: string | undefined, where: { space: string; path: string }) {
  if (!key) return;
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') as Record<string, unknown>;
    all[key] = where;
    localStorage.setItem(LAST_KEY, JSON.stringify(all));
  } catch {
    // Stockage du navigateur indisponible : on repartira de Personnel.
  }
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (sameDay(d, now))
    return tNow('Aujourd’hui {time}', {
      time: d.toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' }),
    });
  return d.toLocaleDateString(currentLocale(), {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/**
 * Sélecteur de fichiers de Kumolys, commun à toutes les apps : ouvrir ou importer des fichiers
 * (`mode="files"`), ou choisir un dossier (`mode="folder"`). La barre latérale reprend celle de
 * Fichiers : Personnel, Favoris, Récents, Partagés avec moi, les dossiers de groupe et les
 * dossiers serveur (stockages externes) auxquels la personne a accès.
 */
export function FilePickerDialog({
  mode,
  title,
  onPick,
  onClose,
  pickLabel,
  accept,
  acceptLabel,
  multiple = true,
  start,
  rememberKey,
}: {
  mode: 'files' | 'folder';
  title: string;
  /** Texte du bouton de validation (« Joindre », « Enregistrer ici » par défaut). */
  pickLabel?: string;
  /** Fichiers proposés (les dossiers restent tous visibles). */
  accept?: (entry: FileEntry) => boolean;
  /** Ce que l'app accepte, affiché en bas (« Vidéos et audios »). */
  acceptLabel?: string;
  /** Plusieurs fichiers à la fois (vrai par défaut). */
  multiple?: boolean;
  /** Dossier de départ (sinon le dernier dossier de `rememberKey`, sinon Personnel). */
  start?: { space: string; path: string };
  /** Mémorise le dernier dossier pour ce sélecteur. */
  rememberKey?: string;
  onPick: (picked: PickedFiles) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [spaces, setSpaces] = useState<SpaceInfo[]>([]);
  const [place, setPlace] = useState<PickerPlace>(() => {
    const first = start ?? readLast(rememberKey) ?? { space: 'home', path: '/' };
    return { kind: 'space', ...first };
  });
  const [listing, setListing] = useState<{
    key: string;
    entries?: FileEntry[];
    error?: string;
  } | null>(null);
  const [chosen, setChosen] = useState<Map<number, FileEntry>>(new Map());
  const [filter, setFilter] = useState('');

  useEffect(() => {
    filesApi.spaces().then(setSpaces, () => undefined);
  }, []);

  const placeKey =
    place.kind === 'space' ? `space|${place.space}|${place.path}` : (place.kind as string);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<FileEntry[]> => {
      switch (place.kind) {
        case 'space':
          return (await filesApi.list(place.space, place.path)).entries;
        case 'favorites':
          return filesApi.favorites();
        case 'recent':
          return filesApi.recent();
        case 'shared':
          return (await filesApi.spaces())
            .filter((s) => s.kind === 'share')
            .map(
              (s): FileEntry =>
                s.entry ?? {
                  id: -Math.abs(hashCode(s.id)),
                  name: s.owner ? `${s.name}` : s.name,
                  path: '/',
                  isDir: true,
                  size: 0,
                  mime: 'inode/directory',
                  mtime: '',
                  etag: '',
                  favorite: false,
                  space: s.id,
                  permissions: s.permissions,
                },
            );
      }
    };
    load().then(
      (entries) => {
        if (cancelled) return;
        setListing({
          key: placeKey,
          entries: entries.filter((e) =>
            mode === 'folder' ? e.isDir : e.isDir || !accept || accept(e),
          ),
        });
      },
      (err: unknown) => {
        if (!cancelled)
          setListing({ key: placeKey, error: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
    // `accept` est stable pour une même boîte de dialogue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, mode]);

  const current = listing?.key === placeKey ? listing : null;
  const error = current?.error ?? null;
  const entries = useMemo(() => {
    const all = current?.entries ?? null;
    const f = filter.trim().toLocaleLowerCase('fr');
    const shown = f && all ? all.filter((e) => e.name.toLocaleLowerCase('fr').includes(f)) : all;
    return shown
      ? [...shown].sort((a, b) =>
          a.isDir !== b.isDir
            ? a.isDir
              ? -1
              : 1
            : a.name.localeCompare(b.name, 'fr', { numeric: true }),
        )
      : null;
  }, [current, filter]);

  const spaceInfo = (id: string) => spaces.find((s) => s.id === id);
  const groups = spaces.filter((s) => s.kind === 'group');
  const servers = spaces.filter((s) => s.kind === 'external');
  const sharedCount = spaces.filter((s) => s.kind === 'share').length;

  const go = (next: PickerPlace) => {
    setPlace(next);
    setFilter('');
    if (!multiple) setChosen(new Map());
  };
  const openDir = (e: FileEntry) => go({ kind: 'space', space: e.space, path: e.path });

  const pick = (list: FileEntry[]) => {
    const dir =
      place.kind === 'space'
        ? { space: place.space, path: place.path }
        : list[0]
          ? { space: list[0].space, path: parentPath(list[0].path) }
          : { space: 'home', path: '/' };
    writeLast(rememberKey, dir);
    onPick({ entries: list, space: dir.space, dir: dir.path });
  };

  const choose = (e: FileEntry) =>
    setChosen((prev) => {
      if (!multiple) return prev.has(e.id) ? new Map() : new Map([[e.id, e]]);
      const next = new Map(prev);
      if (next.has(e.id)) next.delete(e.id);
      else next.set(e.id, e);
      return next;
    });

  const isHere = (p: PickerPlace) =>
    p.kind === place.kind &&
    (p.kind !== 'space' ||
      (place.kind === 'space' && p.space === place.space && place.path === '/'));
  const isInSpace = (id: string) => place.kind === 'space' && place.space === id;

  const sideButton = (
    key: string,
    label: string,
    icon: ReactNode,
    target: PickerPlace,
    active: boolean,
  ) => (
    <button
      key={key}
      type="button"
      className={`kpick-side-item${active ? ' is-active' : ''}`}
      aria-current={active ? 'true' : undefined}
      onClick={() => go(target)}
    >
      <span className="kpick-side-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="kpick-side-label">{label}</span>
    </button>
  );

  const crumbs =
    place.kind === 'space'
      ? place.path
          .split('/')
          .filter(Boolean)
          .map((part, i, all) => ({ name: part, path: '/' + all.slice(0, i + 1).join('/') }))
      : [];

  const placeTitle =
    place.kind === 'favorites'
      ? t('Favoris')
      : place.kind === 'recent'
        ? t('Récents')
        : place.kind === 'shared'
          ? t('Partagés avec moi')
          : place.space === 'home'
            ? t('Personnel')
            : (spaceInfo(place.space)?.name ?? t('Dossier'));

  const canGoUp = place.kind === 'space' && place.path !== '/';
  const where = (e: FileEntry) => {
    if (place.kind === 'space') return null;
    const s = spaceInfo(e.space);
    const dir = parentPath(e.path);
    return `${s?.name ?? ''}${dir === '/' ? '' : dir}`;
  };

  const chosenList = [...chosen.values()];

  return (
    <div className="kpick-overlay" onClick={onClose}>
      <div
        className="kpick"
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <header className="kpick-head">
          <h3>{title}</h3>
        </header>
        <div className="kpick-body">
          <nav className="kpick-side" aria-label={t('Emplacements')}>
            <h6>{t('Mon espace')}</h6>
            {sideButton(
              'home',
              t('Personnel'),
              <FileIcon name="" mime="" isDir size={16} />,
              { kind: 'space', space: 'home', path: '/' },
              isHere({ kind: 'space', space: 'home', path: '/' }) || isInSpace('home'),
            )}
            {sideButton(
              'favorites',
              t('Favoris'),
              <span className="kpick-glyph">★</span>,
              { kind: 'favorites' },
              place.kind === 'favorites',
            )}
            {mode === 'files' &&
              sideButton(
                'recent',
                t('Récents'),
                <span className="kpick-glyph">◷</span>,
                { kind: 'recent' },
                place.kind === 'recent',
              )}
            {sideButton(
              'shared',
              `${t('Partagés avec moi')}${sharedCount ? ` (${sharedCount})` : ''}`,
              <span className="kpick-glyph">⇄</span>,
              { kind: 'shared' },
              place.kind === 'shared' || spaceInfo(placeSpace(place))?.kind === 'share',
            )}
            {groups.length > 0 && <h6>{t('Dossiers de groupe')}</h6>}
            {groups.map((s) =>
              sideButton(
                s.id,
                s.name,
                <span className="kpick-group-icon" aria-hidden="true">
                  <FileIcon name="" mime="" isDir size={16} />
                  <span>●</span>
                </span>,
                { kind: 'space', space: s.id, path: '/' },
                isInSpace(s.id),
              ),
            )}
            {servers.length > 0 && <h6>{t('Dossiers serveur')}</h6>}
            {servers.map((s) =>
              sideButton(
                s.id,
                s.name,
                <ServerIcon size={16} />,
                { kind: 'space', space: s.id, path: '/' },
                isInSpace(s.id),
              ),
            )}
          </nav>

          <div className="kpick-main">
            <div className="kpick-bar">
              <button
                type="button"
                className="kpick-up"
                aria-label={t('Dossier parent')}
                title={t('Dossier parent')}
                disabled={!canGoUp}
                onClick={() =>
                  place.kind === 'space' &&
                  go({ kind: 'space', space: place.space, path: parentPath(place.path) })
                }
              >
                ‹
              </button>
              <nav className="kpick-crumbs" aria-label={t('Chemin')}>
                <button
                  type="button"
                  className="kpick-crumb"
                  onClick={() =>
                    place.kind === 'space' && go({ kind: 'space', space: place.space, path: '/' })
                  }
                >
                  {placeTitle}
                </button>
                {crumbs.map((c) => (
                  <span key={c.path} className="kpick-crumb-wrap">
                    <span className="kpick-crumb-sep">›</span>
                    <button
                      type="button"
                      className="kpick-crumb"
                      onClick={() =>
                        place.kind === 'space' &&
                        go({ kind: 'space', space: place.space, path: c.path })
                      }
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
              </nav>
              <input
                className="kpick-search"
                type="search"
                placeholder={t('Filtrer')}
                aria-label={t('Filtrer ce dossier')}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>

            <ul className="kpick-list" role="listbox" aria-multiselectable={multiple}>
              {entries === null && !error && <li className="kpick-note">{t('Chargement…')}</li>}
              {error && <li className="kpick-note kpick-error">{t(error)}</li>}
              {entries?.length === 0 && !error && (
                <li className="kpick-note">
                  {filter
                    ? t('Aucun élément ne correspond.')
                    : place.kind === 'favorites'
                      ? t(
                          'Aucun favori. Ajoutez-en depuis Fichiers (clic droit › Ajouter aux favoris).',
                        )
                      : mode === 'folder'
                        ? t('Aucun sous-dossier.')
                        : t('Aucun fichier compatible dans ce dossier.')}
                </li>
              )}
              {entries?.map((e) => {
                const selected = chosen.has(e.id);
                const from = where(e);
                return (
                  <li
                    key={`${e.space}|${e.id}`}
                    role="option"
                    aria-selected={selected}
                    className={`kpick-row${selected ? ' is-selected' : ''}`}
                    onClick={() => (e.isDir ? openDir(e) : mode === 'files' && choose(e))}
                    onDoubleClick={() => {
                      if (!e.isDir && mode === 'files') pick(multiple ? [...chosenList, e] : [e]);
                    }}
                  >
                    {mode === 'files' && multiple && !e.isDir && (
                      <input
                        type="checkbox"
                        checked={selected}
                        aria-label={`Choisir ${e.name}`}
                        onClick={(ev) => ev.stopPropagation()}
                        onChange={() => choose(e)}
                      />
                    )}
                    <FileIcon name={e.name} mime={e.mime} isDir={e.isDir} size={20} />
                    <span className="kpick-name">
                      {e.name}
                      {from && <small>{from}</small>}
                    </span>
                    <span className="kpick-meta">{e.isDir ? '' : formatBytes(e.size)}</span>
                    <span className="kpick-meta kpick-date">{shortDate(e.mtime)}</span>
                    {e.isDir && <span className="kpick-chevron">›</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <footer className="kpick-foot">
          <span className="kpick-accept">
            {mode === 'folder'
              ? t('Dossier : {path}', {
                  path: [placeTitle, ...crumbs.map((c) => c.name)].join(' › '),
                })
              : chosen.size > 0
                ? chosen.size === 1
                  ? t('Choisi : {name}', { name: chosenList[0]!.name })
                  : t('{n} fichiers choisis', { n: chosen.size })
                : acceptLabel
                  ? t(acceptLabel)
                  : ''}
          </span>
          <span className="kpick-spacer" />
          <button type="button" className="kpick-btn" onClick={onClose}>
            {t('Annuler')}
          </button>
          {mode === 'files' ? (
            <button
              type="button"
              className="kpick-btn kpick-btn-primary"
              disabled={chosen.size === 0}
              onClick={() => pick(chosenList)}
            >
              {pickLabel ?? t('Joindre')}
              {multiple && chosen.size > 1 ? ` (${chosen.size})` : ''}
            </button>
          ) : (
            <button
              type="button"
              className="kpick-btn kpick-btn-primary"
              disabled={place.kind !== 'space'}
              onClick={() => pick([])}
            >
              {pickLabel ?? t('Enregistrer ici')}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function placeSpace(p: PickerPlace): string {
  return p.kind === 'space' ? p.space : '';
}

function hashCode(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h || 1;
}
