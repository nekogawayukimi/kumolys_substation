import { useEffect, useMemo, useState } from 'react';
import type { FileEntry, FileListResponse, SpaceInfo } from '@kumolys/shared';
import { useT } from '@kumolys-web/i18n';
import { SUBTITLE_EXTENSIONS, type InstanceFile, type InstanceSummary } from '../../shared/ipc';
import { INSTANCE_HEADER } from '../../shared/relay';

const bridge = window.kumolysDesktop;

/**
 * Accueil (Yukimi, 1.1.2) : les fichiers de chaque instance se parcourent dans l'accueil, et un
 * sous-titre s'ouvre dans l'éditeur de l'app, en co-édition comme sur le cloud.
 */
export type PlaceKind = 'home' | 'shared' | 'groups' | 'servers' | 'favorites';

export interface Place {
  origin: string;
  kind: PlaceKind;
  /** Dans un espace : son identifiant (« home », « st:3 », « sh:12 ») et le dossier. */
  space?: string;
  path?: string;
}

export const PLACE_LABELS: Record<PlaceKind, string> = {
  home: 'Personnel',
  shared: 'Partagés avec moi',
  groups: 'Dossiers de groupe',
  servers: 'Dossiers serveur',
  favorites: 'Favoris',
};

export const PLACE_ICONS: Record<PlaceKind, string> = {
  home: '🏠',
  shared: '👥',
  groups: '🗂',
  servers: '🗄',
  favorites: '★',
};

/** Appel à l'API d'une instance donnée, relayé avec son jeton par le processus principal. */
async function instanceApi<T>(origin: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set(INSTANCE_HEADER, origin);
  headers.set('Accept', 'application/json');
  const res = await fetch(`/api/v1${path}`, { ...init, headers });
  const body = (await res.json().catch(() => null)) as
    (T & { error?: { message?: string } }) | null;
  if (!res.ok || !body) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body;
}

const q = (space: string, path: string) =>
  `space=${encodeURIComponent(space)}&path=${encodeURIComponent(path)}`;

export function isSubtitleName(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return (SUBTITLE_EXTENSIONS as readonly string[]).includes(ext);
}

function spaceEntry(s: SpaceInfo): FileEntry {
  return {
    id: 0,
    name: s.name,
    path: '/',
    isDir: true,
    size: 0,
    mime: 'inode/directory',
    mtime: '',
    etag: '',
    favorite: false,
    space: s.id,
    permissions: s.permissions,
  };
}

async function listPlace(place: Place): Promise<FileEntry[]> {
  const { origin } = place;
  if (place.space)
    return (
      await instanceApi<FileListResponse>(
        origin,
        `/files/list?${q(place.space, place.path ?? '/')}`,
      )
    ).entries;
  if (place.kind === 'home')
    return (await instanceApi<FileListResponse>(origin, `/files/list?${q('home', '/')}`)).entries;
  if (place.kind === 'favorites')
    return (await instanceApi<{ entries: FileEntry[] }>(origin, '/files/favorites')).entries;
  const kind = place.kind === 'shared' ? 'share' : place.kind === 'groups' ? 'group' : 'external';
  const { spaces } = await instanceApi<{ spaces: SpaceInfo[] }>(origin, '/files/spaces');
  return spaces.filter((s) => s.kind === kind).map((s) => s.entry ?? spaceEntry(s));
}

function formatSize(bytes: number, locale: string): string {
  if (bytes < 1024) return `${bytes} o`;
  const units = ['Ko', 'Mo', 'Go', 'To'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString(locale, { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

/** Fil d'Ariane : instance › lieu › espace › dossiers. */
function crumbs(
  place: Place,
  host: string,
  spaceName: string | undefined,
  label: string,
): { label: string; to?: Place }[] {
  const root: Place = { origin: place.origin, kind: place.kind };
  const out: { label: string; to?: Place }[] = [{ label: host }, { label, to: root }];
  if (!place.space) return out;
  const parts = (place.path ?? '/').split('/').filter(Boolean);
  const inHome = place.kind === 'home';
  if (!inHome)
    out.push({ label: spaceName ?? place.space, to: { ...root, space: place.space, path: '/' } });
  parts.forEach((p, i) =>
    out.push({
      label: p,
      to: { ...root, space: place.space, path: `/${parts.slice(0, i + 1).join('/')}` },
    }),
  );
  return out;
}

export function InstanceBrowser({
  place,
  instance,
  onPlace,
  onError,
  onOpened,
  mode = 'open',
}: {
  mode?: 'open' | 'save';
  place: Place;
  instance: InstanceSummary;
  onPlace: (place: Place) => void;
  onError: (message: string | null) => void;
  /** Fichier ouvert dans l'éditeur (le sélecteur se ferme). */
  onOpened?: () => void;
}) {
  const { t, locale } = useT();
  const [listing, setListing] = useState<{ key: string; entries?: FileEntry[]; error?: string }>();
  const [spaceNames, setSpaceNames] = useState<Map<string, string>>(new Map());
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const key = `${place.origin}|${place.kind}|${place.space ?? ''}|${place.path ?? ''}`;

  useEffect(() => {
    let cancelled = false;
    setFilter('');
    setSelected(null);
    listPlace(place).then(
      (entries) => !cancelled && setListing({ key, entries }),
      (err: unknown) =>
        !cancelled && setListing({ key, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      cancelled = true;
    };
    // `key` résume `place`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    instanceApi<{ spaces: SpaceInfo[] }>(place.origin, '/files/spaces').then(
      ({ spaces }) => setSpaceNames(new Map(spaces.map((s) => [s.id, s.name]))),
      () => undefined,
    );
  }, [place.origin]);

  const current = listing?.key === key ? listing : undefined;
  const entries = useMemo(() => {
    const all = current?.entries ?? [];
    const f = filter.trim().toLocaleLowerCase(locale);
    return all
      .filter((e) => !f || e.name.toLocaleLowerCase(locale).includes(f))
      .sort((a, b) =>
        a.isDir !== b.isDir
          ? a.isDir
            ? -1
            : 1
          : a.name.localeCompare(b.name, locale, { numeric: true }),
      );
  }, [current, filter, locale]);

  const label = t(PLACE_LABELS[place.kind]);
  const trail = crumbs(place, instance.host, place.space && spaceNames.get(place.space), label);
  const title = trail[trail.length - 1]!.label;
  const canCreate = mode === 'open' && (!!place.space || place.kind === 'home');

  const open = (e: FileEntry) => {
    if (e.isDir) {
      onPlace({ origin: place.origin, kind: place.kind, space: e.space, path: e.path });
      return;
    }
    if (mode === 'save' || !isSubtitleName(e.name)) return;
    onError(null);
    bridge.openInstance(place.origin, { space: e.space, path: e.path, name: e.name }).then(
      () => onOpened?.(),
      (err: unknown) => onError(err instanceof Error ? err.message : String(err)),
    );
  };

  const createHere = async () => {
    const space = place.space ?? 'home';
    const dir = place.path ?? '/';
    const name = `${t('Sans titre')}.ass`;
    try {
      const created = await instanceApi<FileEntry>(place.origin, '/files/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ space, path: `${dir.replace(/\/$/, '')}/${name}`, kind: 'ass' }),
      });
      onError(null);
      await bridge.openInstance(place.origin, {
        space: created.space,
        path: created.path,
        name: created.name,
      });
      setListing(undefined);
      onPlace({ ...place });
      onOpened?.();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="dk-browse">
      <div className="dk-crumb">
        {trail.map((c, i) => (
          <span key={i}>
            {i > 0 && ' › '}
            {c.to && i < trail.length - 1 ? (
              <button type="button" onClick={() => onPlace(c.to!)}>
                {c.label}
              </button>
            ) : (
              <b>{c.label}</b>
            )}
          </span>
        ))}
      </div>
      <div className="dk-browse__head">
        <h1>{title}</h1>
        {canCreate && (
          <button type="button" className="dk-btn" onClick={() => void createHere()}>
            ＋ {t('Nouveau projet ici')}
          </button>
        )}
        <input
          className="dk-input dk-browse__filter"
          placeholder={t('Filtrer')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {current?.error ? (
        <p className="dk-error" role="alert">
          {current.error}
        </p>
      ) : (
        <div className="dk-list" role="listbox" aria-label={title}>
          <div className="dk-frow dk-frow--head">
            <span />
            <span>{t('Nom')}</span>
            <span>{t('Modifié')}</span>
            <span>{t('Taille')}</span>
          </div>
          {!current && <div className="dk-frow dk-frow--empty">{t('Chargement…')}</div>}
          {current && entries.length === 0 && (
            <div className="dk-frow dk-frow--empty">{t('Dossier vide')}</div>
          )}
          {entries.map((e) => {
            const id = `${e.space}|${e.path}`;
            const usable = e.isDir || isSubtitleName(e.name);
            const ext = e.name.split('.').pop()?.toUpperCase() ?? '';
            return (
              <div
                key={id}
                role="option"
                aria-selected={selected === id}
                aria-disabled={!usable}
                tabIndex={0}
                className={`dk-frow${selected === id ? ' dk-frow--on' : ''}${usable ? '' : ' dk-frow--dim'}`}
                onClick={() => setSelected(id)}
                onDoubleClick={() => open(e)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter') open(e);
                }}
              >
                <span>{e.isDir ? '📁' : usable ? <em className="dk-tag">{ext}</em> : '🎞'}</span>
                <span>{e.name}</span>
                <span>
                  {e.mtime
                    ? new Date(e.mtime).toLocaleString(locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : ''}
                </span>
                <span>{e.isDir ? '—' : formatSize(e.size, locale)}</span>
              </div>
            );
          })}
        </div>
      )}
      {mode === 'open' && (
        <p className="dk-muted dk-browse__hint">{t('Double-clic pour ouvrir')}</p>
      )}
    </div>
  );
}

/** Fichier › Ouvrir depuis Kumolys… : les dossiers des instances connectées (maquette 1.1.2). */
export function KumolysOpenDialog({
  instances,
  onClose,
  save,
}: {
  instances: InstanceSummary[];
  onClose: () => void;
  /** Enregistrer sur Kumolys… : nom proposé et envoi dans le dossier choisi. */
  save?: { name: string; send: (origin: string, folder: InstanceFile) => Promise<void> };
}) {
  const { t } = useT();
  const connected = instances.filter((i) => i.connected);
  const [place, setPlace] = useState<Place | null>(() =>
    connected[0] ? { origin: connected[0].origin, kind: 'home' } : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(save?.name ?? '');
  const [sending, setSending] = useState(false);
  const title = save ? t('Enregistrer sur Kumolys') : t('Ouvrir depuis Kumolys');
  const folder: InstanceFile | null =
    place && (place.space || place.kind === 'home')
      ? { space: place.space ?? 'home', path: place.path ?? '/', name: name.trim() }
      : null;
  const canSave = !!folder && isSubtitleName(name.trim()) && !/[/\\]/.test(name) && !sending;
  const send = async () => {
    if (!save || !place || !folder || !canSave) return;
    setSending(true);
    setError(null);
    try {
      await save.send(place.origin, folder);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSending(false);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const instance = place && connected.find((i) => i.origin === place.origin);
  return (
    <div
      className="dk-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t('Ouvrir depuis Kumolys')}
    >
      <div className="dk-dlg dk-dlg--browse">
        <div className="dk-dlg__title">{title}</div>
        <div className="dk-dlg__body">
          <div className="dk-dlg__side">
            {connected.map((i) => (
              <div key={i.origin} className="dk-group">
                <div className="dk-it dk-it--group">
                  <span className={`dk-dot${i.unreachable ? ' dk-dot--off' : ''}`} />
                  <span>{i.host}</span>
                </div>
                {(Object.keys(PLACE_LABELS) as PlaceKind[]).map((kind) => (
                  <button
                    type="button"
                    key={kind}
                    className={`dk-it dk-it--sub${
                      place?.origin === i.origin && place.kind === kind ? ' dk-it--on' : ''
                    }`}
                    onClick={() => setPlace({ origin: i.origin, kind })}
                  >
                    <span className="dk-it__icon">{PLACE_ICONS[kind]}</span>
                    <span>{t(PLACE_LABELS[kind])}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="dk-dlg__main">
            {error && (
              <p className="dk-error" role="alert">
                {error}
              </p>
            )}
            {place && instance ? (
              <InstanceBrowser
                place={place}
                instance={instance}
                onPlace={setPlace}
                onError={setError}
                onOpened={onClose}
                mode={save ? 'save' : 'open'}
              />
            ) : (
              <p className="dk-muted">{t('Aucune instance connectée.')}</p>
            )}
          </div>
        </div>
        <div className="dk-dlg__foot">
          {save && (
            <input
              className="dk-input dk-dlg__name"
              aria-label={t('Nom du fichier')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void send();
              }}
            />
          )}
          <button type="button" className="dk-btn" onClick={onClose}>
            {t('Annuler')}
          </button>
          {save && (
            <button
              type="button"
              className="dk-btn dk-btn--primary"
              disabled={!canSave}
              onClick={() => void send()}
            >
              {t('Enregistrer ici')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
