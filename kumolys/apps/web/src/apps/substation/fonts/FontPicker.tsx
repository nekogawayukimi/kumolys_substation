import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../../i18n';
import { useFontLibrary } from '../../../fonts/library';
import { ImportDialog } from '../../fonts/ImportDialog';
import { localSource, openImport, useImportJob } from '../../fonts/importJob';
import { IMPORT_ACCEPT } from '../../fonts/badges';
import { SubstationContext } from '../SubstationContext';
import { substationHost } from '../hostServices';
import { findFace, substituteFor, type CatalogFace } from './catalog';
import { readLocalFont, useFontCatalog } from './localFonts';
import { previewCss } from './preview';
import { addToMyFonts, ORIGIN_LABELS, REPLACES, sections } from './shared';
import '../../fonts/fonts.css';
import './substation-fonts.css';

/**
 * Champ « Police » d'un style ou de la balise \fn : liste avec recherche rangée par
 * provenance (jointes au script, mes polices, groupes, instance, fournies, ordinateur),
 * chaque nom écrit dans sa police. Un nom tapé à la main reste possible (police absente).
 */
export function FontPicker({
  value,
  onChange,
  disabled,
  bold = false,
  italic = false,
  label,
}: {
  value: string;
  onChange: (family: string) => void;
  disabled?: boolean;
  bold?: boolean;
  italic?: boolean;
  label?: string;
}) {
  const { t } = useT();
  const env = useContext(SubstationContext);
  const attachments = env?.reader.fonts();
  const { catalog, ready } = useFontCatalog(attachments);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number }>();
  const { data: library } = useFontLibrary();
  const job = useImportJob();
  const owner = `ssf:${useId()}`;

  const current = useMemo(
    () => (value.trim() ? findFace(catalog, value, bold, italic) : undefined),
    [catalog, value, bold, italic],
  );
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = sections(catalog);
    // Favoris et collections de Kumolys Fonts en tête (familles présentes dans le catalogue).
    const byFamily = new Map<string, { family: string; face: CatalogFace }>();
    for (const s of all) for (const f of s.families) byFamily.set(f.family.toLowerCase(), f);
    const collections = [...(library?.collections ?? [])]
      .sort((a, b) => Number(b.favorites) - Number(a.favorites))
      .map((c) => {
        const seen = new Set<string>();
        const families: { family: string; face: CatalogFace }[] = [];
        for (const k of c.families) {
          const name = k.split('|')[0] ?? '';
          const f = byFamily.get(name);
          if (f && !seen.has(name)) {
            seen.add(name);
            families.push(f);
          }
        }
        families.sort((a, b) => a.family.localeCompare(b.family));
        return {
          key: `collection:${c.id}`,
          origin: 'user' as const,
          collection: c.favorites ? t('Favorites') : c.name,
          families,
        };
      });
    return [...collections, ...all]
      .map((s) => ({
        ...s,
        families: q ? s.families.filter((f) => f.family.toLowerCase().includes(q)) : s.families,
      }))
      .filter((s) => s.families.length > 0);
  }, [catalog, query, library, t]);

  useEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const maxHeight = Math.max(180, Math.min(440, Math.max(below, above)));
    setPos({
      left: r.left,
      top: below >= Math.min(300, above) ? r.bottom + 4 : r.top - 4 - maxHeight,
      width: Math.max(r.width, 300),
      maxHeight,
    });
    const close = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest('.ssf-menu') && !el.closest('.ssf-field')) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (family: string) => {
    setOpen(false);
    setQuery('');
    if (family.trim() && family !== value) onChange(family.trim());
  };

  const sectionTitle = (s: {
    origin: CatalogFace['origin'];
    groupName?: string;
    collection?: string;
  }) =>
    s.collection !== undefined
      ? `★ ${s.collection}`
      : s.origin === 'group'
        ? (s.groupName ?? '')
        : t(ORIGIN_LABELS[s.origin]);

  const addLocal = async (face: CatalogFace) => {
    if (!face.local) return;
    setNote(t('Ajout à Mes polices…'));
    try {
      const bytes = await readLocalFont(face.local.key);
      const n = await addToMyFonts(bytes, `${face.local.postscriptName || face.family}.ttf`);
      setNote(n > 0 ? t('Ajoutée à Mes polices.') : t('Déjà dans Kumolys Fonts.'));
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  const status =
    !value.trim() || !ready ? null : !current ? (
      <div className="ssf-status ssf-status--warn">
        ⚠{' '}
        {t('« {name} » est introuvable : sur la vidéo, le texte s’affiche en {other}.', {
          name: value,
          other: substituteFor(value),
        })}{' '}
        {!disabled && (
          <button type="button" className="ssf-link" onClick={() => fileInput.current?.click()}>
            {t('Importer…')}
          </button>
        )}
      </div>
    ) : current.origin === 'local' && env && env.file.space !== 'local' ? (
      <div className="ssf-status ssf-status--warn">
        {t('« {name} » vient de cet ordinateur : vos co-éditeurs ne l’ont pas.', { name: value })}{' '}
        <button type="button" className="ssf-link" onClick={() => void addLocal(current)}>
          {t('Ajouter à Mes polices')}
        </button>{' '}
        {t('(si sa licence le permet)')}
      </div>
    ) : null;

  return (
    <div className="ssf-picker">
      <button
        ref={button}
        type="button"
        className="ssf-field"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value}
        style={{ fontFamily: current ? previewCss(current) : undefined }}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ssf-field__name">{value || '—'}</span>
        {value && ready && !current && <span className="ssf-field__warn">⚠</span>}
        <span className="ssf-field__caret">▾</span>
      </button>
      {status}
      {note && <div className="ssf-status">{note}</div>}
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        accept={IMPORT_ACCEPT}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) openImport(files.map(localSource), { kind: 'user' }, owner);
        }}
      />
      {open &&
        pos &&
        createPortal(
          <div
            className="ssf-menu"
            role="listbox"
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
          >
            <input
              className="ssf-search"
              autoFocus
              placeholder={t('Rechercher ou taper un nom')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter') {
                  const first = list[0]?.families[0]?.family;
                  const exact = list
                    .flatMap((s) => s.families)
                    .find((f) => f.family.toLowerCase() === query.trim().toLowerCase());
                  choose(exact?.family ?? (query.trim() || first || value));
                }
              }}
            />
            <div className="ssf-menu__list">
              {list.map((s) => (
                <div key={s.key} className="ssf-section">
                  <div className="ssf-section__title">{sectionTitle(s)}</div>
                  {s.families.map(({ family, face }) => {
                    const selected = family.toLowerCase() === value.trim().toLowerCase();
                    const replaces = s.origin === 'builtin' ? REPLACES[family.toLowerCase()] : '';
                    return (
                      <button
                        key={family}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`ssf-option${selected ? ' ssf-option--on' : ''}`}
                        onClick={() => choose(family)}
                      >
                        <span className="ssf-option__name" style={{ fontFamily: previewCss(face) }}>
                          {family}
                        </span>
                        {replaces && (
                          <span className="ssf-option__hint">
                            {t('(remplace {name})', { name: replaces })}
                          </span>
                        )}
                        {s.origin === 'attached' && (
                          <span className="ssf-option__tag">[Fonts]</span>
                        )}
                        {selected && <span className="ssf-option__check">✓</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
              {list.length === 0 && (
                <div className="ssf-empty">
                  {query.trim()
                    ? t('Aucune police de ce nom : Entrée garde « {name} ».', {
                        name: query.trim(),
                      })
                    : t('Chargement…')}
                </div>
              )}
            </div>
            <div className="ssf-menu__foot">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  fileInput.current?.click();
                }}
              >
                {t('Importer une police…')}
              </button>
              {substationHost().fonts && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    substationHost().fonts?.openSettings();
                  }}
                >
                  {t('Préférences des polices…')}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
      {job.open &&
        job.owner === owner &&
        library &&
        createPortal(
          <div className="theme-app ssf-overlay">
            <ImportDialog library={library} />
          </div>,
          document.body,
        )}
    </div>
  );
}
