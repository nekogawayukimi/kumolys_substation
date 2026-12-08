import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@kumolys-web/i18n';
import {
  SubstationContext,
  type SubstationEnv,
} from '@kumolys-web/apps/substation/SubstationContext';
import { EditorPage } from '@kumolys-web/apps/substation/ui/routes/EditorPage';
import { useUiStore } from '@kumolys-web/apps/substation/ui/state/uiStore';
import { templateById } from '@kumolys-web/apps/substation/templates';
import type { MenuCommand, OpenedFile } from '../../shared/ipc';
import { errorText, HomeScreen, licenceUsable, LoginScreen, useConnection } from './Connection';
import { LocalDocument } from './localSession';

const bridge = window.kumolysDesktop;

/** Auteur des entrées d'historique tant qu'aucune instance n'est connectée. */
const LOCAL_AUTHOR = 'Kumolys Substation';

interface OpenFile {
  doc: LocalDocument;
  /** `null` : nouveau fichier jamais enregistré. */
  token: string | null;
}

let nextId = 1;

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
  const { licence, instances } = useConnection();
  const usable = licenceUsable(licence);
  const fileRef = useRef(file);
  fileRef.current = file;

  const confirmDiscard = useCallback(() => {
    const current = fileRef.current;
    if (!current?.doc.isDirty()) return true;
    return window.confirm(
      t('Les modifications de « {name} » ne sont pas enregistrées. Les abandonner ?', {
        name: current.doc.name,
      }),
    );
  }, [t]);

  const show = useCallback((opened: OpenedFile) => {
    try {
      const doc = new LocalDocument(opened.name, opened.text, LOCAL_AUTHOR, nextId++);
      fileRef.current?.doc.destroy();
      setFile({ doc, token: opened.token });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const open = useCallback(async () => {
    if (!confirmDiscard()) return;
    try {
      const opened = await bridge.openFile();
      if (opened) show(opened);
    } catch (err) {
      setError(errorText(err));
    }
  }, [confirmDiscard, show]);

  const create = useCallback(
    (templateId = 'ass') => {
      if (!confirmDiscard()) return;
      const tpl = templateById(templateId);
      const title = t('Sans titre');
      fileRef.current?.doc.destroy();
      setFile({
        doc: new LocalDocument(
          `${title}.${tpl.extension}`,
          tpl.build(title),
          LOCAL_AUTHOR,
          nextId++,
        ),
        token: null,
      });
      setError(null);
    },
    [confirmDiscard, t],
  );

  const openRecent = useCallback(
    async (id: string) => {
      try {
        const opened = await bridge.openRecent(id);
        if (opened && confirmDiscard()) show(opened);
      } catch (err) {
        setError(errorText(err));
      }
    },
    [confirmDiscard, show],
  );

  const saveAs = useCallback(async () => {
    const current = fileRef.current;
    if (!current) return;
    try {
      const saved = await bridge.saveFileAs(current.doc.name, current.doc.serialize());
      if (!saved) return;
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
      await bridge.saveFile(current.token, current.doc.serialize());
      current.doc.setDirty(false);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [saveAs]);

  // Fichier passé à l'app au lancement, puis ceux ouverts pendant qu'elle tourne.
  useEffect(() => {
    if (usable)
      void bridge.takePendingFile().then(
        (f) => f && show(f),
        (err: unknown) => setError(errorText(err)),
      );
    return bridge.onOpenFile((f) => {
      if (confirmDiscard()) show(f);
    });
  }, [show, confirmDiscard, usable]);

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
          case 'close':
            if (confirmDiscard()) {
              fileRef.current?.doc.destroy();
              setFile(null);
            }
            return;
          case 'shortcuts':
            return useUiStore.getState().setShortcutsModalOpen(true);
          default: {
            const ev = EDITOR_EVENTS[command];
            if (ev) document.dispatchEvent(new CustomEvent(ev[0], { detail: ev[1] }));
          }
        }
      }),
    [create, open, save, saveAs, confirmDiscard],
  );

  // Ctrl+S de l'éditeur : son raccourci « Enregistrer » appelle déjà env.save.

  const dirty = useSyncExternalStore(
    useCallback((cb) => file?.doc.subscribe(cb) ?? (() => undefined), [file]),
    () => file?.doc.isDirty() ?? false,
  );
  useEffect(() => {
    bridge.setDocumentState(
      file ? `${dirty ? '• ' : ''}${file.doc.name} — Kumolys Substation` : 'Kumolys Substation',
      dirty,
    );
  }, [file, dirty]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (fileRef.current?.doc.isDirty()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (licence === null) return null;
  if (!usable) return <LoginScreen licence={licence} />;
  if (!file)
    return (
      <HomeScreen
        licence={licence}
        instances={instances}
        onNew={create}
        onOpen={() => void open()}
        onOpenRecent={(id) => void openRecent(id)}
        error={error}
      />
    );
  return <Editor key={file.doc.fileId} file={file} save={save} error={error} dirty={dirty} />;
}

function Editor({
  file,
  save,
  error,
  dirty,
}: {
  file: OpenFile;
  save: () => Promise<void>;
  error: string | null;
  dirty: boolean;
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
      user: { id: 0, displayName: LOCAL_AUTHOR, isAdmin: true, avatarVersion: null },
      save,
    }),
    [file, save],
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
