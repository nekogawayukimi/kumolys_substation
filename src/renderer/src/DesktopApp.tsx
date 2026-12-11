import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@kumolys-web/i18n';
import {
  SubstationContext,
  type SubstationEnv,
} from '@kumolys-web/apps/substation/SubstationContext';
import { EditorPage } from '@kumolys-web/apps/substation/ui/routes/EditorPage';
import { useUiStore } from '@kumolys-web/apps/substation/ui/state/uiStore';
import { setKumolysUser } from '@kumolys-web/apps/substation/ui/state/authStore';
import { templateById } from '@kumolys-web/apps/substation/templates';
import { OPEN_TRACK_SOURCE_EVENT } from '@kumolys-web/apps/substation/tracks/TracksHost';
import { HOST_FILE_TYPE } from '../../shared/ipc';
import type { AppInfo, MenuCommand, OpenedFile } from '../../shared/ipc';
import { errorText, HomeScreen, licenceUsable, LoginScreen, useConnection } from './Connection';
import { LocalDocument, localAccount } from './localSession';
import { UpdateDialog } from './Updates';
import { setDocumentToken } from './host';
import { KumolysOpenDialog } from './InstanceBrowser';

const bridge = window.kumolysDesktop;

interface OpenFile {
  doc: LocalDocument;
  /** `null` : nouveau fichier jamais enregistré. */
  token: string | null;
}

let nextId = 1;

/** Copie de secours toutes les 10 s tant qu'il reste des modifications (cahier des charges). */
const BACKUP_INTERVAL_MS = 10_000;

/** Commandes des menus natifs → évènements déjà écoutés par l'éditeur. */
const EDITOR_EVENTS: Partial<Record<MenuCommand, [string, unknown?]>> = {
  undo: ['ms:undo'],
  redo: ['ms:redo'],
  find: ['ms:open-find'],
  replace: ['ms:open-replace'],
  'layout-classique': ['ms:layout-apply', { source: 'classique' }],
  'layout-calage': ['ms:layout-apply', { source: 'calage' }],
  'layout-positionnement': ['ms:layout-apply', { source: 'positionnement' }],
  'layout-relecture': ['ms:layout-apply', { source: 'relecture' }],
  'panel-ass': ['ms:panel-toggle', { id: 'ass' }],
};

export function DesktopApp() {
  const { t } = useT();
  const [file, setFile] = useState<OpenFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kumolysOpen, setKumolysOpen] = useState(false);
  const [kumolysSave, setKumolysSave] = useState(false);
  const { licence, instances } = useConnection();
  const usable = licenceUsable(licence);
  const fileRef = useRef(file);
  fileRef.current = file;
  /** Vidéo ou .sup à ouvrir dans l'éditeur une fois affiché. */
  const pendingTrack = useRef<OpenedFile['trackSource'] | null>(null);
  useEffect(() => {
    const track = pendingTrack.current;
    if (!file || !track) return;
    pendingTrack.current = null;
    const source = {
      kind: 'file' as const,
      file: new File([], track.name, { type: HOST_FILE_TYPE + track.id }),
      name: track.name,
    };
    document.dispatchEvent(new CustomEvent(OPEN_TRACK_SOURCE_EVENT, { detail: source }));
  }, [file]);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void bridge.info().then(setAppInfo);
  }, []);
  const account = localAccount(instances, appInfo);
  const author = account.name;
  const authorRef = useRef(author);
  authorRef.current = author;
  useEffect(() => {
    // Compte vu par l'éditeur (avatar « vous », historique) : le nom ci-dessus.
    setKumolysUser({ id: 0, displayName: author, username: author, isAdmin: false });
  }, [author]);

  // Une fenêtre par fichier : cette fenêtre n'affiche jamais qu'un fichier, les suivants
  // s'ouvrent dans de nouvelles fenêtres (cahier des charges, « Fenêtres et fichiers »).
  const show = useCallback((opened: OpenedFile) => {
    try {
      const track = opened.trackSource;
      // Vidéo ou .sup : nouveau sous-titre vide, puis les pistes (ou le PGS) dans l'éditeur.
      const text = track
        ? templateById('ass').build(opened.name.replace(/\.[^.]+$/, ''))
        : opened.text;
      pendingTrack.current = track ?? null;
      const doc = new LocalDocument(opened.name, text, authorRef.current, nextId++);
      if (opened.recovered) {
        doc.revision++;
        doc.setDirty(true);
      }
      fileRef.current?.doc.destroy();
      setDocumentToken(doc.fileId, opened.token || null);
      setFile({ doc, token: opened.token || null });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const open = useCallback(async () => {
    try {
      const opened = await bridge.openFile(fileRef.current !== null);
      if (opened) show(opened);
    } catch (err) {
      setError(errorText(err));
    }
  }, [show]);

  const create = useCallback(
    (templateId = 'ass') => {
      if (fileRef.current) return bridge.newWindow(templateId);
      const tpl = templateById(templateId);
      const title = t('Sans titre');
      setFile({
        doc: new LocalDocument(
          `${title}.${tpl.extension}`,
          tpl.build(title),
          authorRef.current,
          nextId++,
        ),
        token: null,
      });
      setError(null);
    },
    [t],
  );

  const openRecent = useCallback(
    async (id: string) => {
      try {
        const opened = await bridge.openRecent(id, fileRef.current !== null);
        if (opened) show(opened);
      } catch (err) {
        setError(errorText(err));
      }
    },
    [show],
  );

  const saveAs = useCallback(async () => {
    const current = fileRef.current;
    if (!current) return;
    try {
      const text = await current.doc.serializeForSave(true);
      if (text === null) return;
      const saved = await bridge.saveFileAs(current.doc.name, text);
      if (!saved) return;
      setDocumentToken(current.doc.fileId, saved.token);
      current.doc.name = saved.name;
      current.doc.setDirty(false);
      setFile({ doc: current.doc, token: saved.token });
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const save = useCallback(async () => {
    const current = fileRef.current;
    if (!current) return;
    if (!current.token) return saveAs();
    try {
      const text = await current.doc.serializeForSave(true);
      if (text === null) return;
      await bridge.saveFile(current.token, text);
      current.doc.setDirty(false);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [saveAs]);

  // Fichier destiné à cette fenêtre (lancement, nouvelle fenêtre, copie de secours), puis ceux
  // ouverts depuis le système pendant qu'elle affiche l'accueil.
  useEffect(() => {
    if (!usable) return;
    void (async () => {
      const ctx = await bridge.windowContext();
      if (ctx.template && !fileRef.current) return create(ctx.template);
      const f = await bridge.takePendingFile();
      if (f) show(f);
    })().catch((err: unknown) => setError(errorText(err)));
  }, [show, create, usable]);
  useEffect(() => bridge.onOpenFile(show), [show]);

  useEffect(
    () =>
      bridge.onMenu((command) => {
        switch (command) {
          case 'new':
            return create();
          case 'open':
            return void open();
          case 'save':
            return void save();
          case 'save-as':
            return void saveAs();
          case 'open-kumolys':
            return setKumolysOpen(true);
          case 'save-to-kumolys':
            return fileRef.current && setKumolysSave(true);
          case 'save-and-close':
            // Dialogue de fermeture : « Enregistrer », puis fermeture si c'est fait.
            return void save().then(() => {
              if (!fileRef.current?.doc.isDirty()) window.close();
            });
          case 'shortcuts':
            return useUiStore.getState().setShortcutsModalOpen(true);
          default: {
            const ev = EDITOR_EVENTS[command];
            if (ev) document.dispatchEvent(new CustomEvent(ev[0], { detail: ev[1] }));
          }
        }
      }),
    [create, open, save, saveAs],
  );

  // Ctrl+S de l'éditeur : son raccourci « Enregistrer » appelle déjà env.save.

  const dirty = useSyncExternalStore(
    useCallback((cb) => file?.doc.subscribe(cb) ?? (() => undefined), [file]),
    () => file?.doc.isDirty() ?? false,
  );
  useEffect(() => {
    bridge.setDocumentState(file?.doc.name ?? '', dirty, file ? (file.token ?? 'new') : null);
  }, [file, dirty]);

  // Copie de secours : toutes les 10 s si le texte a changé, effacée une fois enregistré.
  useEffect(() => {
    if (!file) return;
    const { doc } = file;
    if (!dirty) {
      bridge.backup(doc.name, null);
      return;
    }
    let saved = -1;
    const write = () => {
      if (doc.revision === saved || !doc.isDirty()) return;
      saved = doc.revision;
      bridge.backup(doc.name, doc.serialize());
    };
    const timer = window.setInterval(write, BACKUP_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [file, dirty]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (fileRef.current?.doc.isDirty()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (licence === null) return null;
  const updates = (
    <>
      {appInfo && <UpdateDialog version={appInfo.version} />}
      {kumolysOpen && usable && (
        <KumolysOpenDialog instances={instances} onClose={() => setKumolysOpen(false)} />
      )}
      {kumolysSave && usable && file && (
        <KumolysOpenDialog
          instances={instances}
          onClose={() => setKumolysSave(false)}
          save={{
            name: file.doc.name,
            // Le fichier continue sur l'instance, en co-édition : cette fenêtre se ferme.
            send: async (origin, folder) => {
              await bridge.saveToInstance(origin, folder, file.doc.serialize());
              file.doc.setDirty(false);
              window.close();
            },
          }}
        />
      )}
    </>
  );
  if (!usable)
    return (
      <>
        <LoginScreen licence={licence} />
        {updates}
      </>
    );
  if (!file)
    return (
      <>
        <HomeScreen
          licence={licence}
          instances={instances}
          onNew={create}
          onOpen={() => void open()}
          onOpenRecent={(id) => void openRecent(id)}
          error={error}
        />
        {updates}
      </>
    );
  return (
    <>
      <Editor
        key={file.doc.fileId}
        file={file}
        save={save}
        error={error}
        dirty={dirty}
        author={author}
        accountId={account.id}
        avatarVersion={account.avatarVersion}
      />
      {updates}
    </>
  );
}

function Editor({
  file,
  save,
  error,
  dirty,
  author,
  accountId,
  avatarVersion,
}: {
  file: OpenFile;
  save: () => Promise<void>;
  error: string | null;
  dirty: boolean;
  author: string;
  /** Compte de l'instance relayée : sa photo de profil dans la pastille « vous ». */
  accountId: number;
  avatarVersion: string | null;
}) {
  const { t } = useT();
  const uiZoom = useUiStore((s) => s.uiZoom);
  const env = useMemo<SubstationEnv>(
    () => ({
      file: { space: 'local', path: `/${file.doc.name}`, name: file.doc.name },
      fileId: file.doc.fileId,
      session: file.doc.session,
      reader: file.doc.reader,
      canWrite: true,
      canShare: true,
      user: { id: accountId, displayName: author, isAdmin: true, avatarVersion },
      save,
    }),
    [file, save, author, accountId, avatarVersion],
  );
  return (
    <SubstationContext.Provider value={env}>
      <div className="kumolys-substation" style={{ zoom: uiZoom / 100 }}>
        <EditorPage />
      </div>
      <div className={`desktop-status${error ? ' desktop-status--warn' : ''}`} role="status">
        {error ?? (dirty ? t('Modifications non enregistrées') : t('Enregistré'))}
      </div>
    </SubstationContext.Provider>
  );
}
