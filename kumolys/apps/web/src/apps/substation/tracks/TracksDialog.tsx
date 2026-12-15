import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parentPath, type MediaSubtitleTrack, type SpaceInfo } from '@kumolys/shared';
import { filesApi, writeBlobFile } from '../../../api';
import { useT } from '../../../i18n';
import { FilePickerDialog } from '../../files/FilePickerDialog';
import { VIDEO_URL_KEY } from '../fileFormat';
import { substationHost } from '../hostServices';
import { kumolysMediaUrl } from '../waveform/media';
import {
  canPickBrowserFolder,
  pickDeviceFolder,
  type Conflict,
  type Destination,
} from './destination';
import {
  namesProblems,
  outputsOf,
  proposedBase,
  startExtraction,
  type NameProblem,
  type PgsChoice,
  type TextChoice,
} from './extraction';
import { canOcrPgs, type PgsRequest } from './pgsImport';
import { canReadSource, extractTrack, listTracks, refOf } from './source';
import {
  assFile,
  baseOf,
  decodeText,
  IMPORT_KEY,
  isPgsTrack,
  isTrackVideoName,
  newImportId,
  savePendingImport,
  supportedTrack,
  trackFileName,
  trackLanguage,
  TRACK_VIDEO_EXTENSIONS,
  type PendingImport,
  type TrackList,
  type TrackSource,
} from './tracks';
import './tracks.css';

/** Comment ouvrir une piste : sur place (document vide) ou dans un nouveau document. */
export interface TrackOpener {
  /** Le document ouvert n'a encore aucun texte : la piste le remplit sur place. */
  pristine: boolean;
  fillHere?: (name: string, text: string, video: TrackSource | null) => void;
  pgsHere?: (req: PgsRequest, video: TrackSource | null) => void;
  /** Dossier de Kumolys des nouveaux documents quand la vidéo n'en donne pas. */
  folder: { space: string; dir: string } | null;
  /** Ouvre un sous-titre écrit dans Kumolys. */
  openKumolys: (file: { space: string; path: string; name: string }) => void;
}

const LAST_FOLDER = 'kumolys-substation-tracks-folder';

function lastFolder(): { space: string; dir: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_FOLDER) ?? 'null') as {
      space?: unknown;
      dir?: unknown;
    } | null;
    return v && typeof v.space === 'string' && typeof v.dir === 'string'
      ? { space: v.space, dir: v.dir }
      : null;
  } catch {
    return null;
  }
}

function rememberFolder(f: { space: string; dir: string }): void {
  try {
    localStorage.setItem(LAST_FOLDER, JSON.stringify(f));
  } catch {
    // Rien : le dossier de la vidéo reste proposé.
  }
}

/** Ajoute des clés à [Script Info] d'un texte ASS. */
export function withScriptInfo(text: string, extra: Record<string, string>): string {
  const lines = Object.entries(extra).map(([k, v]) => `${k}: ${v}`);
  if (!lines.length) return text;
  const m = /^\[Script Info\][^\n]*\n/im.exec(text);
  if (!m) return `[Script Info]\n${lines.join('\n')}\n\n${text}`;
  const at = m.index + m[0].length;
  return `${text.slice(0, at)}${lines.join('\n')}\n${text.slice(at)}`;
}

function useSpaces(): SpaceInfo[] {
  const [spaces, setSpaces] = useState<SpaceInfo[]>([]);
  useEffect(() => {
    let alive = true;
    filesApi.spaces().then(
      (s) => alive && setSpaces(s),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  return spaces;
}

function folderLabel(space: string, dir: string, spaces: SpaceInfo[]): string {
  const name = spaces.find((s) => s.id === space)?.name ?? space;
  return [name, ...dir.split('/').filter(Boolean)].join(' › ');
}

function codecLabel(t: MediaSubtitleTrack): string {
  switch (t.codec) {
    case 'ass':
    case 'ssa':
      return 'ASS';
    case 'subrip':
    case 'srt':
      return 'SRT';
    case 'webvtt':
      return 'WebVTT';
    case 'mov_text':
      return 'MP4 (tx3g)';
    case 'ttml':
      return 'TTML (DFXP)';
    case 'hdmv_pgs_subtitle':
      return 'PGS';
    case 'dvd_subtitle':
      return 'VobSub';
    case 'dvb_subtitle':
      return 'DVB';
    default:
      return t.codec.toUpperCase();
  }
}

function languageName(code: string | undefined, locale: string): string {
  const short = trackLanguage({ language: code });
  if (!short) return '';
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(short);
    return name && name !== short ? name : (code ?? short);
  } catch {
    return code ?? short;
  }
}

/** Nouveau document : dans Kumolys à côté de la vidéo, ou une nouvelle fenêtre de l'app. */
export async function openNewDocument(
  source: TrackSource,
  opener: Pick<TrackOpener, 'folder' | 'openKumolys'>,
  name: string,
  text: string,
  pending: Omit<PendingImport, 'at'>,
  t: (text: string) => string,
): Promise<void> {
  const host = substationHost().tracks;
  const folder =
    source.kind === 'kumolys' && source.space && source.path
      ? { space: source.space, dir: parentPath(source.path) }
      : opener.folder;
  let body = text;
  if (pending.pgs || pending.video) {
    const id = newImportId();
    savePendingImport(id, pending);
    body = withScriptInfo(body, { [IMPORT_KEY]: id });
  }
  if (host && (source.kind === 'file' || !folder)) {
    host.openDocument(name, body);
    return;
  }
  if (!folder) throw new Error(t('Aucun dossier de Kumolys où créer le sous-titre.'));
  const write = (f: { space: string; dir: string }) =>
    writeBlobFile(
      f.space,
      `${f.dir.replace(/\/+$/, '')}/${name}`,
      new Blob([body], { type: 'text/plain' }),
      'rename',
    );
  // Dossier de la vidéo en lecture seule : celui du sous-titre ouvert, sinon le dernier choisi.
  const entry = await write(folder).catch(async (err: unknown) => {
    const other = opener.folder ?? lastFolder();
    if (!other || (other.space === folder.space && other.dir === folder.dir)) throw err;
    return write(other);
  });
  opener.openKumolys({ space: entry.space, path: entry.path, name: entry.name });
}

/** Un fichier .sup ouvert seul : nouveau .ass à côté, qui lance la fenêtre PGS en s'ouvrant. */
export async function openSupDocument(
  source: TrackSource,
  opener: Pick<TrackOpener, 'folder' | 'openKumolys'>,
  t: (text: string) => string,
): Promise<void> {
  const ref = await refOf(source);
  if (!ref) throw new Error('source');
  const name = `${baseOf(source.name)}.ass`;
  await openNewDocument(
    source,
    opener,
    name,
    assFile(baseOf(name)),
    { pgs: { source: ref, index: null } },
    t,
  );
}

/** Choix de la vidéo : Kumolys (cloud) ou fichier de l'ordinateur (app pour ordinateur). */
export function TrackSourcePicker({
  onPick,
  onClose,
}: {
  onPick: (source: TrackSource) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const local = Boolean(substationHost().tracks);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const el = input.current;
    if (!local || !el) return;
    // « cancel » : la fenêtre de choix fermée sans fichier (pas encore dans les types de React).
    const cancel = () => closeRef.current();
    el.addEventListener('cancel', cancel);
    el.click();
    return () => el.removeEventListener('cancel', cancel);
  }, [local]);
  if (local)
    return (
      <input
        ref={input}
        type="file"
        hidden
        accept={[...TRACK_VIDEO_EXTENSIONS, 'sup'].map((e) => `.${e}`).join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick({ kind: 'file', file, name: file.name });
          else onClose();
        }}
      />
    );
  return createPortal(
    <div className="theme-app sst-overlay">
      <FilePickerDialog
        mode="files"
        multiple={false}
        title={t('Pistes de sous-titres d’une vidéo')}
        pickLabel={t('Ouvrir')}
        acceptLabel={t('Vidéos .mkv, .mp4, .m2ts, .ts et sous-titres .sup')}
        accept={(e) => e.isDir || isTrackVideoName(e.name) || /\.sup$/i.test(e.name)}
        rememberKey="substation-tracks"
        onPick={({ entries }) => {
          const e = entries[0];
          if (e)
            onPick({ kind: 'kumolys', fileId: e.id, name: e.name, space: e.space, path: e.path });
          else onClose();
        }}
        onClose={onClose}
      />
    </div>,
    document.body,
  );
}

interface Props {
  source: TrackSource;
  opener: TrackOpener;
  onClose: () => void;
}

/** Fenêtre « Pistes de sous-titres » : liste, ouverture d'une piste, extraction. */
export function TracksDialog({ source, opener, onClose }: Props) {
  const { t, locale } = useT();
  const spaces = useSpaces();
  const [list, setList] = useState<TrackList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [withVideo, setWithVideo] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [extracting, setExtracting] = useState(false);

  const readable = canReadSource(source);
  useEffect(() => {
    if (!readable) return;
    const abort = new AbortController();
    listTracks(source, abort.signal).then(
      (l) => {
        setList(l);
        const first = l.tracks.find(supportedTrack);
        setSelected(first ? [first.index] : []);
      },
      (err: unknown) => {
        if (!abort.signal.aborted)
          setError(
            t('Lecture des pistes impossible : {error}', {
              error: err instanceof Error ? err.message : String(err),
            }),
          );
      },
    );
    return () => abort.abort();
  }, [source, readable, t]);

  const shownError = readable
    ? error
    : t(
        'Les pistes d’une vidéo de l’appareil se lisent dans Kumolys Substation pour ordinateur. Ici, choisissez la vidéo dans Kumolys.',
      );
  const tracks = list?.tracks ?? [];
  const usable = tracks.filter(supportedTrack);
  const chosen = usable.filter((tr) => selected.includes(tr.index));
  const where =
    source.kind === 'kumolys' && source.space && source.path
      ? folderLabel(source.space, parentPath(source.path), spaces)
      : null;
  const minutes = list ? Math.floor(list.durationMs / 60000) : 0;
  const seconds = list ? Math.round((list.durationMs % 60000) / 1000) : 0;

  const openNew = (name: string, text: string, pending: Omit<PendingImport, 'at'>) =>
    openNewDocument(source, opener, name, text, pending, t);

  async function open(track: MediaSubtitleTrack) {
    if (busy !== null) return;
    setBusy(track.index);
    setError(null);
    try {
      const name = trackFileName(source.name, track, 'ass');
      const video = withVideo ? source : null;
      const videoKey: Record<string, string> =
        video?.kind === 'kumolys'
          ? { [VIDEO_URL_KEY]: kumolysMediaUrl(video.fileId, video.name) }
          : {};
      const localVideo = video?.kind === 'file' ? ((await refOf(video)) ?? undefined) : undefined;
      if (isPgsTrack(track)) {
        const req: PgsRequest = { source, track, language: track.language ?? '' };
        if (opener.pristine && opener.pgsHere) {
          opener.pgsHere(req, video);
          onClose();
          return;
        }
        const ref = await refOf(source);
        if (!ref) throw new Error('source');
        await openNew(name, assFile(baseOf(name), [], videoKey), {
          pgs: { source: ref, index: track.index, language: track.language ?? '' },
          ...(localVideo ? { video: localVideo } : {}),
        });
        onClose();
        return;
      }
      const text = decodeText((await extractTrack(source, track, 'ass')).data);
      if (opener.pristine && opener.fillHere) {
        opener.fillHere(name, text, video);
        onClose();
        return;
      }
      await openNew(name, withScriptInfo(text, videoKey), localVideo ? { video: localVideo } : {});
      onClose();
    } catch (err) {
      setError(
        t('Ouverture de la piste impossible : {error}', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setBusy(null);
    }
  }

  const toggle = (index: number) =>
    setSelected((s) => (s.includes(index) ? s.filter((i) => i !== index) : [...s, index]));

  return createPortal(
    <div className="sst-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sst-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('Pistes de sous-titres')}
      >
        <h2>{t('Pistes de sous-titres')}</h2>
        <p className="sst-sub">
          {source.name}
          {where ? ` — ${where}` : ''}
          {list
            ? ` · ${t('{m} min {s} s', { m: minutes, s: seconds })} · ${
                usable.length === 1
                  ? t('1 piste de sous-titres')
                  : t('{n} pistes de sous-titres', { n: usable.length })
              }`
            : ''}
        </p>
        {shownError && (
          <p className="sst-error" role="alert">
            {shownError}
          </p>
        )}
        {!list && !shownError && <p className="sst-muted">{t('Lecture des pistes…')}</p>}
        {list && usable.length === 0 && (
          <p className="sst-muted">{t('Cette vidéo n’a aucune piste de sous-titres lisible.')}</p>
        )}
        {list && tracks.length > 0 && (
          <div className="sst-table-wrap">
            <table className="sst-table">
              <thead>
                <tr>
                  <th aria-label={t('Choisir')} />
                  <th>{t('Piste')}</th>
                  <th>{t('Langue')}</th>
                  <th>{t('Titre')}</th>
                  <th>{t('Format')}</th>
                  <th>{t('Lignes')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tracks.map((tr) => {
                  const ok = supportedTrack(tr);
                  const on = selected.includes(tr.index);
                  return (
                    <tr
                      key={tr.index}
                      className={`${on ? 'is-on' : ''}${ok ? '' : ' is-off'}`}
                      onClick={() => ok && toggle(tr.index)}
                      onDoubleClick={() => ok && void open(tr)}
                    >
                      <td>
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!ok}
                          onChange={() => toggle(tr.index)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={t('Piste n° {n}', { n: tr.index })}
                        />
                      </td>
                      <td>{t('n° {n}', { n: tr.index })}</td>
                      <td>{languageName(tr.language, locale) || '—'}</td>
                      <td>{tr.title ?? ''}</td>
                      <td>
                        <span className={`sst-tag ${tr.bitmap ? 'sst-tag--img' : 'sst-tag--txt'}`}>
                          {codecLabel(tr)}
                          {tr.bitmap ? ` · ${t('images')}` : ''}
                        </span>
                        {tr.default && (
                          <span className="sst-tag sst-tag--flag">{t('par défaut')}</span>
                        )}
                        {tr.forced && <span className="sst-tag sst-tag--flag">{t('forcée')}</span>}
                      </td>
                      <td className="sst-muted">
                        {tr.count === undefined
                          ? ''
                          : tr.bitmap
                            ? t('{n} images', { n: tr.count })
                            : String(tr.count)}
                      </td>
                      <td>
                        {ok ? (
                          <button
                            type="button"
                            className="sst-link"
                            disabled={busy !== null}
                            onClick={(e) => {
                              e.stopPropagation();
                              void open(tr);
                            }}
                          >
                            {busy === tr.index ? t('Ouverture…') : t('Ouvrir')}
                          </button>
                        ) : (
                          <span className="sst-muted">{t('Non pris en charge')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list && usable.length > 0 && (
          <label className="sst-check">
            <input
              type="checkbox"
              checked={withVideo}
              onChange={(e) => setWithVideo(e.target.checked)}
            />
            {t('Ouvrir aussi la vidéo dans Substation avec la piste')}
          </label>
        )}
        <div className="sst-foot">
          <span className="sst-muted">
            {chosen.length === 1
              ? t('1 piste sélectionnée')
              : t('{n} pistes sélectionnées', { n: chosen.length })}
          </span>
          <button type="button" onClick={onClose}>
            {t('Fermer')}
          </button>
          <button
            type="button"
            disabled={!usable.length}
            onClick={() => setSelected(usable.map((u) => u.index))}
          >
            {t('Tout sélectionner')}
          </button>
          <button
            type="button"
            className="sst-primary"
            disabled={!chosen.length}
            onClick={() => setExtracting(true)}
          >
            {chosen.length > 1
              ? t('Extraire les {n} pistes…', { n: chosen.length })
              : t('Extraire la piste…')}
          </button>
        </div>
      </div>
      {extracting && (
        <ExtractDialog
          source={source}
          tracks={chosen}
          spaces={spaces}
          defaultFolder={opener.folder}
          onClose={() => setExtracting(false)}
          onStarted={onClose}
        />
      )}
    </div>,
    document.body,
  );
}

function ExtractDialog({
  source,
  tracks,
  spaces,
  defaultFolder,
  onClose,
  onStarted,
}: {
  source: TrackSource;
  tracks: MediaSubtitleTrack[];
  spaces: SpaceInfo[];
  defaultFolder: { space: string; dir: string } | null;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { t, locale } = useT();
  const host = substationHost().tracks;
  const videoFolder =
    source.kind === 'kumolys' && source.space && source.path
      ? { space: source.space, dir: parentPath(source.path) }
      : null;
  const startFolder = videoFolder ?? lastFolder() ?? defaultFolder;
  // Fenêtre de l'app pour ordinateur sur un fichier de l'ordinateur (et Kumolys SubLime) : pas
  // de compte Kumolys ici, l'extraction va dans un dossier de l'ordinateur.
  const kumolysOk = !host || source.kind === 'kumolys';
  const [where, setWhere] = useState<'kumolys' | 'device'>(
    !kumolysOk || source.kind === 'file' || !startFolder ? 'device' : 'kumolys',
  );
  const [kFolder, setKFolder] = useState(startFolder);
  const [device, setDevice] = useState<Destination | null>(null);
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState<TextChoice>('original');
  const [pgs, setPgs] = useState<PgsChoice>('sup');
  const [conflict, setConflict] = useState<Conflict>('rename');
  const [error, setError] = useState<string | null>(null);
  const hasText = tracks.some((tr) => !isPgsTrack(tr));
  const hasPgs = tracks.some(isPgsTrack);
  const ocr = canOcrPgs();

  // Dossier de la vidéo de l'ordinateur, proposé d'emblée (app pour ordinateur).
  useEffect(() => {
    if (source.kind !== 'file' || !host) return;
    let alive = true;
    host.folderOf(source.file).then(
      (f) => alive && f && setDevice({ kind: 'host', token: f.token, label: f.label }),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [source, host]);

  // Noms tapés (sans extension), par numéro de piste ; absent = nom proposé.
  const [names, setNames] = useState<Record<number, string>>({});
  const problems = useMemo(
    () => namesProblems({ source, text, pgs, names }, tracks),
    [tracks, source, text, pgs, names],
  );
  const blocked = Object.keys(problems).length > 0;
  const edited = tracks.some(
    (tr) => names[tr.index] !== undefined && names[tr.index] !== proposedBase(source.name, tr),
  );
  const problemText = (p: NameProblem) =>
    p === 'empty'
      ? t('Le nom ne peut pas être vide.')
      : p === 'char'
        ? t('Caractère interdit : / \\ : * ? " < > |')
        : t('Même nom qu’un autre fichier extrait.');

  const deviceLabel = device
    ? device.kind === 'download'
      ? t('Téléchargements')
      : device.label
    : host || canPickBrowserFolder()
      ? t('Aucun dossier choisi')
      : t('Téléchargements (une archive .zip s’il y a plusieurs fichiers)');

  async function chooseDevice() {
    setError(null);
    try {
      const d = await pickDeviceFolder(source.kind === 'file' ? source.file : undefined);
      if (d) setDevice(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function go() {
    if (blocked) return;
    let destination: Destination | null;
    if (where === 'kumolys') {
      if (!kFolder) return setPicking(true);
      rememberFolder(kFolder);
      destination = {
        kind: 'kumolys',
        space: kFolder.space,
        dir: kFolder.dir,
        label: folderLabel(kFolder.space, kFolder.dir, spaces),
      };
    } else {
      destination =
        device ?? (host || canPickBrowserFolder() ? null : { kind: 'download', label: '' });
      if (!destination) return void chooseDevice();
    }
    startExtraction({ source, tracks, text, pgs, conflict, destination, names });
    onStarted();
  }

  const radio = <T extends string>(
    name: string,
    value: T,
    current: T,
    set: (v: T) => void,
    label: string,
  ) => (
    <label className="sst-radio">
      <input type="radio" name={name} checked={current === value} onChange={() => set(value)} />
      {label}
    </label>
  );

  return (
    <div
      className="sst-backdrop sst-backdrop--top"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="sst-dialog sst-dialog--narrow" role="dialog" aria-modal="true">
        <h2>
          {tracks.length > 1
            ? t('Extraire {n} pistes', { n: tracks.length })
            : t('Extraire 1 piste')}
        </h2>
        <p className="sst-sub">{source.name}</p>
        {kumolysOk && (
          <div className="sst-field">
            <span>{t('Enregistrer dans')}</span>
            <span className="sst-choices">
              {radio('sst-where', 'kumolys', where, setWhere, t('Kumolys'))}
              {radio(
                'sst-where',
                'device',
                where,
                setWhere,
                t('Cet appareil (dossier de l’ordinateur)'),
              )}
            </span>
          </div>
        )}
        <div className="sst-field">
          <span>{t('Dossier de destination')}</span>
          <span className="sst-path">
            {where === 'kumolys'
              ? kFolder
                ? folderLabel(kFolder.space, kFolder.dir, spaces)
                : t('Aucun dossier choisi')
              : deviceLabel}
          </span>
          {(where === 'kumolys' || host || canPickBrowserFolder()) && (
            <button
              type="button"
              onClick={() => (where === 'kumolys' ? setPicking(true) : void chooseDevice())}
            >
              {t('Choisir…')}
            </button>
          )}
        </div>
        <div className="sst-field sst-field--top">
          <span>{t('Noms des fichiers')}</span>
          <div className="sst-names">
            {tracks.map((tr) => {
              const files = outputsOf({ source, text, pgs, names }, tr);
              const proposed = proposedBase(source.name, tr);
              const value = names[tr.index] ?? proposed;
              const problem = problems[tr.index];
              const label = [
                t('n° {n}', { n: tr.index }),
                languageName(tr.language, locale),
                tr.title ?? '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <div key={tr.index} className="sst-name-row">
                  <span className="sst-name-label" title={label}>
                    {label}
                  </span>
                  <input
                    type="text"
                    className={`sst-name-input${problem ? ' is-bad' : value !== proposed ? ' is-edited' : ''}`}
                    value={value}
                    spellCheck={false}
                    aria-label={t('Nom du fichier de la piste n° {n}', { n: tr.index })}
                    aria-invalid={problem ? true : undefined}
                    onChange={(e) => {
                      const v = e.target.value;
                      setNames((n) => ({ ...n, [tr.index]: v }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        go();
                      }
                    }}
                  />
                  <span className="sst-name-ext">{files.map((f) => `.${f.ext}`).join(' + ')}</span>
                  {problem && (
                    <span className="sst-name-error" role="alert">
                      {problemText(problem)}
                    </span>
                  )}
                </div>
              );
            })}
            <div className="sst-name-tools">
              <button
                type="button"
                className="sst-link"
                disabled={!edited}
                onClick={() => setNames({})}
              >
                {t('↺ Rétablir les noms proposés')}
              </button>
              <span className="sst-muted">
                {t('L’extension suit le format choisi ci-dessous.')}
              </span>
            </div>
          </div>
        </div>
        {hasText && (
          <div className="sst-field">
            <span>{t('Pistes texte')}</span>
            <span className="sst-choices">
              {radio('sst-text', 'original', text, setText, t('Format d’origine (.ass, .srt…)'))}
              {radio('sst-text', 'ass', text, setText, t('Tout en .ass'))}
              {radio('sst-text', 'srt', text, setText, t('Tout en .srt'))}
            </span>
          </div>
        )}
        {hasPgs && (
          <div className="sst-field">
            <span>{t('Pistes PGS (images)')}</span>
            <span className="sst-choices">
              {radio('sst-pgs', 'sup', pgs, setPgs, t('Fichier .sup d’origine'))}
              {ocr && radio('sst-pgs', 'ocr', pgs, setPgs, t('Texte par OCR (.ass)'))}
              {ocr && radio('sst-pgs', 'both', pgs, setPgs, t('Les deux'))}
              {!ocr && (
                <span className="sst-muted">
                  {t('Texte par OCR : dans Kumolys Substation pour ordinateur')}
                </span>
              )}
            </span>
          </div>
        )}
        <div className="sst-field">
          <span>{t('Si le fichier existe')}</span>
          <span className="sst-choices">
            {radio('sst-conflict', 'rename', conflict, setConflict, t('Ajouter « (2) »'))}
            {radio('sst-conflict', 'replace', conflict, setConflict, t('Remplacer'))}
          </span>
        </div>
        {error && (
          <p className="sst-error" role="alert">
            {error}
          </p>
        )}
        <div className="sst-foot">
          <span className={blocked ? 'sst-error-inline' : 'sst-muted'}>
            {blocked
              ? t('Corrigez les noms en rouge pour extraire.')
              : where === 'kumolys'
                ? t('Les fichiers apparaissent dans Fichiers de Kumolys dès qu’ils sont prêts.')
                : device?.kind === 'download' || (!device && !host && !canPickBrowserFolder())
                  ? t(
                      'Ce navigateur ne permet pas de choisir un dossier : les fichiers arrivent dans Téléchargements.',
                    )
                  : t('Les fichiers sont écrits directement dans ce dossier de l’ordinateur.')}
          </span>
          <button type="button" onClick={onClose}>
            {t('Annuler')}
          </button>
          <button type="button" className="sst-primary" disabled={blocked} onClick={go}>
            {t('Extraire')}
          </button>
        </div>
      </div>
      {picking && (
        <div className="theme-app sst-overlay">
          <FilePickerDialog
            mode="folder"
            title={t('Choisir le dossier de destination')}
            pickLabel={t('Choisir ce dossier')}
            rememberKey="substation-tracks-folder"
            {...(kFolder ? { start: { space: kFolder.space, path: kFolder.dir } } : {})}
            onClose={() => setPicking(false)}
            onPick={(picked) => {
              setPicking(false);
              setKFolder({ space: picked.space, dir: picked.dir });
              setWhere('kumolys');
            }}
          />
        </div>
      )}
    </div>
  );
}
