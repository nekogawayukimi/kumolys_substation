import { useEffect, useRef, useState } from 'react';
import type { SubtitleStyle } from '@kumolys/subtitle-core';
import { detectFormatFromFilename, parseAss, parseXml } from '@kumolys/subtitle-formats';
import { StyleEditModal } from './StyleEditModal';
import {
  DEFAULT_CATALOG_NAME,
  generateStyleId,
  loadCatalogs,
  saveCatalogs,
  uniqueStyleName,
  type StyleCatalogs,
} from './styleStorage';
import { useT } from '../../lib/i18n';
import { MissingFontMark } from '../../../fonts/MissingFontMark';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Styles du projet actif ("Script actif" dans Aegisub). */
  projectStyles: SubtitleStyle[];
  /** Persiste la nouvelle liste de styles du projet (REST + état local). */
  onUpdateProjectStyles: (styles: SubtitleStyle[]) => void;
}

type ReorderDirection = 'up' | 'down' | 'top' | 'bottom';

function reorder(list: SubtitleStyle[], id: string, direction: ReorderDirection): SubtitleStyle[] {
  const index = list.findIndex((s) => s.id === id);
  if (index === -1) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  let target = index;
  if (direction === 'up') target = Math.max(0, index - 1);
  else if (direction === 'down') target = Math.min(next.length, index + 1);
  else if (direction === 'top') target = 0;
  else if (direction === 'bottom') target = next.length;
  next.splice(target, 0, item);
  return next;
}

type EditState = {
  side: 'storage' | 'script';
  mode: 'new' | 'edit';
  style: SubtitleStyle | null;
} | null;

// Gestionnaire de styles façon Aegisub : un catalogue de "Stockage" réutilisable
// entre projets (stocké dans le localStorage du navigateur, voir styleStorage.ts)
// à gauche, et les styles du "Script actif" (le projet ouvert) à droite, avec
// copie dans les deux sens, réordonnancement, et import depuis un fichier ASS/USF.
export function StyleManagerModal({ open, onClose, projectStyles, onUpdateProjectStyles }: Props) {
  const t = useT();
  const [catalogs, setCatalogs] = useState<StyleCatalogs>({});
  const [activeCatalog, setActiveCatalog] = useState<string>(DEFAULT_CATALOG_NAME);
  const [storageSelectedId, setStorageSelectedId] = useState<string | null>(null);
  const [scriptSelectedId, setScriptSelectedId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Chargement asynchrone (§9 "Stockage des styles", Ajouté 13/09/2026) : en base pour un
  // compte connecté, sinon localStorage (voir styleStorage.ts) — à chaque ouverture de la
  // modale, pour refléter tout de suite une connexion/déconnexion survenue entretemps.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadCatalogs().then((loaded) => {
      if (!cancelled) setCatalogs(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const storageStyles = catalogs[activeCatalog] ?? [];
  const scriptStyles = projectStyles;

  function persistCatalog(next: SubtitleStyle[]) {
    setCatalogs((current) => {
      const updated = { ...current, [activeCatalog]: next };
      void saveCatalogs(updated);
      return updated;
    });
  }

  function handleNewCatalog() {
    const name = window.prompt(t('styleManager.promptNewCatalog'));
    if (!name || catalogs[name]) return;
    const updated = { ...catalogs, [name]: [] };
    setCatalogs(updated);
    void saveCatalogs(updated);
    setActiveCatalog(name);
    setStorageSelectedId(null);
  }

  function handleDeleteCatalog() {
    const names = Object.keys(catalogs);
    if (names.length <= 1) return; // toujours garder au moins un catalogue
    const rest = { ...catalogs };
    delete rest[activeCatalog];
    setCatalogs(rest);
    void saveCatalogs(rest);
    setActiveCatalog(Object.keys(rest)[0]);
    setStorageSelectedId(null);
  }

  // --- Stockage : Nouveau / Modifier / Copier / Supprimer / réordonner ---

  function newStorageStyle() {
    setEditState({ side: 'storage', mode: 'new', style: null });
  }
  function editStorageStyle() {
    const style = storageStyles.find((s) => s.id === storageSelectedId);
    if (style) setEditState({ side: 'storage', mode: 'edit', style });
  }
  function copyStorageStyle() {
    const source = storageStyles.find((s) => s.id === storageSelectedId);
    if (!source) return;
    const id = generateStyleId();
    const name = uniqueStyleName(storageStyles, source.name);
    persistCatalog([...storageStyles, { ...source, id, name }]);
    setStorageSelectedId(id);
  }
  function deleteStorageStyle() {
    if (!storageSelectedId) return;
    persistCatalog(storageStyles.filter((s) => s.id !== storageSelectedId));
    setStorageSelectedId(null);
  }
  function reorderStorage(direction: ReorderDirection) {
    if (!storageSelectedId) return;
    persistCatalog(reorder(storageStyles, storageSelectedId, direction));
  }
  function refreshStorage() {
    void loadCatalogs().then(setCatalogs);
  }

  // --- Script actif : Nouveau / Modifier / Copier / Supprimer / réordonner ---

  function newScriptStyle() {
    setEditState({ side: 'script', mode: 'new', style: null });
  }
  function editScriptStyle() {
    const style = scriptStyles.find((s) => s.id === scriptSelectedId);
    if (style) setEditState({ side: 'script', mode: 'edit', style });
  }
  function copyScriptStyle() {
    const source = scriptStyles.find((s) => s.id === scriptSelectedId);
    if (!source) return;
    const id = generateStyleId();
    const name = uniqueStyleName(scriptStyles, source.name);
    onUpdateProjectStyles([...scriptStyles, { ...source, id, name }]);
    setScriptSelectedId(id);
  }
  function deleteScriptStyle() {
    if (!scriptSelectedId) return;
    onUpdateProjectStyles(scriptStyles.filter((s) => s.id !== scriptSelectedId));
    setScriptSelectedId(null);
  }
  function reorderScript(direction: ReorderDirection) {
    if (!scriptSelectedId) return;
    onUpdateProjectStyles(reorder(scriptStyles, scriptSelectedId, direction));
  }

  // --- Copie entre les deux panneaux ---

  // Écrase plutôt que duplique en cas de collision de nom (Corrigé 14/09/2026, sur demande —
  // « lorsqu'on copie un style existant du stockage vers le projet/fichier et inverse dans le
  // gestionnaire, ne pas créer une copie mais écraser l'ancien style par le nouveau (en
  // demandant confirmation) ») : contrairement à `copyStorageStyle`/`copyScriptStyle` plus haut
  // (bouton « Copier » DUPLIQUANT un style au sein du MÊME panneau, où créer une variante à
  // nommer différemment est tout l'intérêt), ces deux fonctions copient un style D'UN PANNEAU
  // VERS L'AUTRE : un style de même nom déjà présent à destination y est désormais REMPLACÉ (son
  // `id` de destination est conservé, pour que les lignes du projet qui le référencent restent
  // correctement rattachées — voir la sélection par `id`, jamais par position, documentée sur le
  // champ style de `LineEditor.tsx`), après confirmation de l'utilisateur — plutôt que de créer
  // un doublon sous un nom légèrement différent (`uniqueStyleName`, toujours utilisé en l'absence
  // de collision).
  function copyStorageToScript() {
    const source = storageStyles.find((s) => s.id === storageSelectedId);
    if (!source) return;
    const existing = scriptStyles.find((s) => s.name === source.name);
    if (existing) {
      if (!window.confirm(t('styleManager.confirmOverwrite', { name: source.name }))) return;
      onUpdateProjectStyles(
        scriptStyles.map((s) => (s.id === existing.id ? { ...source, id: existing.id } : s)),
      );
      setScriptSelectedId(existing.id);
      return;
    }
    const id = generateStyleId();
    const name = uniqueStyleName(scriptStyles, source.name);
    onUpdateProjectStyles([...scriptStyles, { ...source, id, name }]);
  }
  function copyScriptToStorage() {
    const source = scriptStyles.find((s) => s.id === scriptSelectedId);
    if (!source) return;
    const existing = storageStyles.find((s) => s.name === source.name);
    if (existing) {
      if (!window.confirm(t('styleManager.confirmOverwrite', { name: source.name }))) return;
      persistCatalog(
        storageStyles.map((s) => (s.id === existing.id ? { ...source, id: existing.id } : s)),
      );
      setStorageSelectedId(existing.id);
      return;
    }
    const id = generateStyleId();
    const name = uniqueStyleName(storageStyles, source.name);
    persistCatalog([...storageStyles, { ...source, id, name }]);
  }

  // --- Import depuis un fichier (.ass ou .xml/USF contiennent des styles) ---

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const format = detectFormatFromFilename(file.name);
    const text = await file.text();
    let imported: SubtitleStyle[];

    if (format === 'ass') {
      imported = parseAss(text).styles;
    } else if (format === 'xml') {
      imported = parseXml(text).styles;
    } else {
      setImportError(t('styleManager.import.notStyles', { ext: file.name.split('.').pop() ?? '' }));
      return;
    }

    if (imported.length === 0) {
      setImportError(t('styleManager.import.noStylesFound'));
      return;
    }

    setImportError(null);
    let next = [...scriptStyles];
    for (const style of imported) {
      const id = generateStyleId();
      const name = uniqueStyleName(next, style.name);
      next = [...next, { ...style, id, name }];
    }
    onUpdateProjectStyles(next);
  }

  function handleSaveEdit(saved: SubtitleStyle) {
    if (!editState) return;
    const { side, mode } = editState;

    if (side === 'storage') {
      if (mode === 'new') {
        const id = generateStyleId();
        const name = uniqueStyleName(storageStyles, saved.name);
        persistCatalog([...storageStyles, { ...saved, id, name }]);
        setStorageSelectedId(id);
      } else {
        const name = uniqueStyleName(storageStyles, saved.name, saved.id);
        persistCatalog(storageStyles.map((s) => (s.id === saved.id ? { ...saved, name } : s)));
      }
    } else {
      if (mode === 'new') {
        const id = generateStyleId();
        const name = uniqueStyleName(scriptStyles, saved.name);
        onUpdateProjectStyles([...scriptStyles, { ...saved, id, name }]);
        setScriptSelectedId(id);
      } else {
        const name = uniqueStyleName(scriptStyles, saved.name, saved.id);
        onUpdateProjectStyles(
          scriptStyles.map((s) => (s.id === saved.id ? { ...saved, name } : s)),
        );
      }
    }
    setEditState(null);
  }

  function renderList(
    styles: SubtitleStyle[],
    selectedId: string | null,
    onSelect: (id: string) => void,
    withFontCheck = false,
  ) {
    return (
      <ul className="ms-style-list">
        {styles.map((s) => (
          <li
            key={s.id}
            className={s.id === selectedId ? 'ms-selected' : ''}
            onClick={() => onSelect(s.id)}
          >
            {s.name}
            {withFontCheck && <MissingFontMark style={s} />}
          </li>
        ))}
        {styles.length === 0 && (
          <li style={{ color: 'var(--ms-text-muted)', cursor: 'default' }}>
            {t('styleManager.empty')}
          </li>
        )}
      </ul>
    );
  }

  function renderReorderButtons(
    onReorder: (direction: ReorderDirection) => void,
    onRefresh: () => void,
  ) {
    return (
      <div className="ms-reorder-buttons">
        <button type="button" title={t('styleManager.reorder.up')} onClick={() => onReorder('up')}>
          ▲
        </button>
        <button
          type="button"
          title={t('styleManager.reorder.down')}
          onClick={() => onReorder('down')}
        >
          ▼
        </button>
        <button
          type="button"
          title={t('styleManager.reorder.top')}
          onClick={() => onReorder('top')}
        >
          ⭱
        </button>
        <button
          type="button"
          title={t('styleManager.reorder.bottom')}
          onClick={() => onReorder('bottom')}
        >
          ⭳
        </button>
        <button type="button" title={t('styleManager.reorder.refresh')} onClick={onRefresh}>
          ↻
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 40,
      }}
      onClick={onClose}
    >
      <div className="ms-panel ms-style-manager" onClick={(e) => e.stopPropagation()}>
        <div className="ms-style-manager__catalog-row">
          <span style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
            {t('styleManager.catalogRow.label')}
          </span>
          <select
            value={activeCatalog}
            onChange={(e) => {
              setActiveCatalog(e.target.value);
              setStorageSelectedId(null);
            }}
          >
            {Object.keys(catalogs).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <button type="button" onClick={handleNewCatalog}>
            {t('styleManager.new')}
          </button>
          <button
            type="button"
            onClick={handleDeleteCatalog}
            disabled={Object.keys(catalogs).length <= 1}
          >
            {t('styleManager.delete')}
          </button>
        </div>

        <div className="ms-style-manager__body">
          <div className="ms-style-manager__pane">
            <h4>{t('styleManager.storage.heading')}</h4>
            <div className="ms-style-list-row">
              {renderList(storageStyles, storageSelectedId, setStorageSelectedId)}
              {renderReorderButtons(reorderStorage, refreshStorage)}
            </div>
            <button type="button" onClick={copyStorageToScript} disabled={!storageSelectedId}>
              {t('styleManager.copyToScript')}
            </button>
            <div className="ms-style-manager__row-actions">
              <button type="button" onClick={newStorageStyle}>
                {t('styleManager.new')}
              </button>
              <button type="button" onClick={editStorageStyle} disabled={!storageSelectedId}>
                {t('styleManager.edit')}
              </button>
              <button type="button" onClick={copyStorageStyle} disabled={!storageSelectedId}>
                {t('styleManager.copy')}
              </button>
              <button type="button" onClick={deleteStorageStyle} disabled={!storageSelectedId}>
                {t('styleManager.delete')}
              </button>
            </div>
          </div>

          <div className="ms-style-manager__pane">
            <h4>{t('styleManager.script.heading')}</h4>
            <div className="ms-style-list-row">
              {renderList(scriptStyles, scriptSelectedId, setScriptSelectedId, true)}
              {renderReorderButtons(reorderScript, () => setScriptSelectedId(null))}
            </div>
            <div className="ms-style-manager__row-actions">
              <button type="button" onClick={copyScriptToStorage} disabled={!scriptSelectedId}>
                {t('styleManager.copyToStorage')}
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()}>
                {t('styleManager.importFromScript')}
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".ass,.ssa,.xml"
              onChange={handleImportFile}
              style={{ display: 'none' }}
            />
            {importError && (
              <div style={{ fontSize: 11, color: 'var(--ms-error)' }}>{importError}</div>
            )}
            <div className="ms-style-manager__row-actions">
              <button type="button" onClick={newScriptStyle}>
                {t('styleManager.new')}
              </button>
              <button type="button" onClick={editScriptStyle} disabled={!scriptSelectedId}>
                {t('styleManager.edit')}
              </button>
              <button type="button" onClick={copyScriptStyle} disabled={!scriptSelectedId}>
                {t('styleManager.copy')}
              </button>
              <button type="button" onClick={deleteScriptStyle} disabled={!scriptSelectedId}>
                {t('styleManager.delete')}
              </button>
            </div>
          </div>
        </div>

        <div className="ms-style-manager__footer">
          <button type="button" title={t('styleManager.help')}>
            ?
          </button>
          <button type="button" onClick={onClose}>
            {t('styleManager.close')}
          </button>
        </div>
      </div>

      {editState && (
        <StyleEditModal
          title={
            editState.mode === 'new'
              ? t('styleManager.editModal.newStyle')
              : t('styleManager.editModal.editStyle', { name: editState.style?.name ?? '' })
          }
          initialStyle={editState.style}
          onCancel={() => setEditState(null)}
          onSave={handleSaveEdit}
        />
      )}
    </div>
  );
}
