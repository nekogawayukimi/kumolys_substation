import { useEffect, useState } from 'react';
import type { SubtitleStyle } from '@kumolys/subtitle-core';
import { useT } from '../../lib/i18n';
import { useUiStore } from '../../state/uiStore';
import { EMBEDDED_FONTS } from '../../lib/embeddedFonts';
import type { AssEditor, BlockEdit } from '../../ass/useAssEditor';
import { AN_KEYS, effectiveValues } from '../../ass/effective';
import {
  fmt,
  hexToAssColor,
  opacityToAssAlpha,
  serializeLeading,
  setTag,
} from '../../ass/overrideTags';

type T = ReturnType<typeof useT>;

/** Champ numérique + curseur : aperçu pendant le glisser, enregistrement au relâchement. */
function NumberRow({
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  onPreview,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  disabled?: boolean;
  onPreview?: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [sliding, setSliding] = useState<number | null>(null);
  const shown = sliding ?? value;
  return (
    <div className="ms-ass__row">
      <span className="ms-ass__label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, shown))}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          const v = Number(e.target.value);
          setSliding(v);
          onPreview?.(v);
        }}
        onPointerUp={() => {
          if (sliding !== null) onCommit(sliding);
          setSliding(null);
        }}
        onKeyUp={() => {
          if (sliding !== null) onCommit(sliding);
          setSliding(null);
        }}
      />
      <input
        className="ms-ass__num"
        value={draft ?? `${fmt(shown)}${unit ?? ''}`}
        disabled={disabled}
        aria-label={label}
        onFocus={(e) => {
          setDraft(fmt(shown));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const v = Number((draft ?? '').replace(',', '.'));
          if (draft !== null && Number.isFinite(v) && v !== value) onCommit(v);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </div>
  );
}

/** Petit champ numérique sans curseur (positions, temps). */
function NumField({
  value,
  label,
  disabled,
  width = 64,
  onCommit,
}: {
  value: number;
  label: string;
  disabled?: boolean;
  width?: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="ms-ass__num"
      style={{ width }}
      aria-label={label}
      title={label}
      disabled={disabled}
      value={draft ?? fmt(value)}
      onFocus={(e) => {
        setDraft(fmt(value));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const v = Number((draft ?? '').replace(',', '.'));
        if (draft !== null && Number.isFinite(v) && v !== value) onCommit(v);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function Section({
  title,
  tags,
  children,
}: {
  title: string;
  tags: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="ms-ass__sec">
      <h4>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} {title}
        </button>
        <em>{tags}</em>
      </h4>
      {open && children}
    </section>
  );
}

function styleColor(hex: string, previous: string): string {
  // Couleur de style : &HAABBGGRR, on garde l'alpha d'origine.
  const alpha = /&H([0-9a-f]{2})[0-9a-f]{6}/i.exec(previous)?.[1] ?? '00';
  return `&H${alpha.toUpperCase()}${hexToAssColor(hex).slice(2, 8)}`;
}

/**
 * Panneau ASS (Kumolys 1.1, maquettes 3 et 4 validées le 07/12/2026) : position, mouvement,
 * origine, alignement, rotations, échelle, police, couleurs, opacité, bordure, ombre, flou,
 * fondu, animations et découpes de la ligne active, de la sélection ou de son style. Les
 * balises générées s'affichent en bas et se copient. Les outils sur la vidéo font la même
 * chose à la souris (AssVideoOverlay).
 */
export function AssPanel({ editor }: { editor: AssEditor }) {
  const t = useT();
  const scope = useUiStore((s) => s.assScope);
  const setScope = useUiStore((s) => s.setAssScope);
  const tool = useUiStore((s) => s.assTool);
  const setTool = useUiStore((s) => s.setAssTool);
  const [linkScale, setLinkScale] = useState(true);
  const [newT, setNewT] = useState({ t1: '0', t2: '', tags: '' });
  const [copied, setCopied] = useState(false);
  const { line, style, block } = editor;

  useEffect(() => {
    if (scope === 'selection' && editor.selectionCount < 2) setScope('line');
  }, [scope, editor.selectionCount, setScope]);

  if (!line) return <div className="ms-ass__empty">{t('ass.noLine')}</div>;
  const v = effectiveValues(block, line, style, editor.playResX, editor.playResY);
  const isStyle = scope === 'style';
  const ro = !editor.canWrite;
  const duration = Math.max(0, line.endMs - line.startMs);

  /** Balise simple, ou champ du style en portée « Style ». */
  const tag =
    (name: string, toArgs: (n: number) => string, styleKey?: keyof SubtitleStyle) =>
    (n: number) => {
      if (isStyle) {
        if (styleKey) editor.commitStyle({ [styleKey]: n });
        return;
      }
      editor.commit((b) => setTag(b, name, toArgs(n)));
    };
  const previewTag = (name: string, toArgs: (n: number) => string) => (n: number) => {
    if (!isStyle) editor.preview((b) => setTag(b, name, toArgs(n)));
  };
  const plain = (n: number) => fmt(n);
  const lineOnly = isStyle;

  const scaleEdit =
    (axis: 'x' | 'y' | 'both'): ((n: number) => BlockEdit) =>
    (n) =>
    (b) => {
      let out = b;
      if (axis !== 'y') out = setTag(out, 'fscx', fmt(n));
      if (axis !== 'x') out = setTag(out, 'fscy', fmt(n));
      return out;
    };

  const anLabel = t(AN_KEYS[v.an] as Parameters<T>[0]);
  const tagsText = block.tags.length > 0 ? serializeLeading({ tags: block.tags, rest: '' }) : '';
  const fonts = [...new Set([v.fn, ...Object.keys(EMBEDDED_FONTS)])];

  return (
    <div className="ms-ass">
      <div className="ms-ass__scope">
        <span>{t('ass.applyTo')}</span>
        <button
          type="button"
          className={scope === 'line' ? 'ms-ass__on' : undefined}
          onClick={() => setScope('line')}
        >
          {t('ass.scope.line', { n: line.index })}
        </button>
        <button
          type="button"
          className={scope === 'selection' ? 'ms-ass__on' : undefined}
          disabled={editor.selectionCount < 2}
          onClick={() => setScope('selection')}
        >
          {t('ass.scope.selection', { count: editor.selectionCount })}
        </button>
        <button
          type="button"
          className={scope === 'style' ? 'ms-ass__on' : undefined}
          disabled={!style}
          onClick={() => setScope('style')}
        >
          {t('ass.scope.style', { name: style?.name ?? '' })}
        </button>
      </div>
      {isStyle && <p className="ms-ass__hint">{t('ass.styleHint')}</p>}

      <Section title={t('ass.sec.position')} tags="\pos \move \org">
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.position')}</span>
          <NumField
            label="x"
            value={v.pos.x}
            disabled={ro || lineOnly}
            onCommit={(x) => editor.commit((b) => setTag(b, 'pos', `(${fmt(x)},${fmt(v.pos.y)})`))}
          />
          <NumField
            label="y"
            value={v.pos.y}
            disabled={ro || lineOnly}
            onCommit={(y) => editor.commit((b) => setTag(b, 'pos', `(${fmt(v.pos.x)},${fmt(y)})`))}
          />
          <button
            type="button"
            disabled={ro || lineOnly}
            title={t('ass.centerHint')}
            onClick={() =>
              editor.commit((b) =>
                setTag(b, 'pos', `(${fmt(editor.playResX / 2)},${fmt(v.pos.y)})`),
              )
            }
          >
            {t('ass.center')}
          </button>
          {v.hasPos && (
            <button
              type="button"
              disabled={ro || lineOnly}
              onClick={() =>
                editor.commit((b) => setTag(setTag(b, 'pos', undefined), 'move', undefined))
              }
            >
              {t('ass.removePos')}
            </button>
          )}
        </div>
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.move')}</span>
          {v.move ? (
            <>
              <span className="ms-ass__arrow">→</span>
              <NumField
                label={t('ass.moveX2')}
                value={v.move.x2}
                width={56}
                disabled={ro}
                onCommit={(x2) =>
                  editor.commit((b) =>
                    setTag(
                      b,
                      'move',
                      `(${[v.move!.x1, v.move!.y1, x2, v.move!.y2, v.move!.t1, v.move!.t2].map(fmt).join(',')})`,
                    ),
                  )
                }
              />
              <NumField
                label={t('ass.moveY2')}
                value={v.move.y2}
                width={56}
                disabled={ro}
                onCommit={(y2) =>
                  editor.commit((b) =>
                    setTag(
                      b,
                      'move',
                      `(${[v.move!.x1, v.move!.y1, v.move!.x2, y2, v.move!.t1, v.move!.t2].map(fmt).join(',')})`,
                    ),
                  )
                }
              />
              <NumField
                label={t('ass.moveT1')}
                value={v.move.t1}
                width={54}
                disabled={ro}
                onCommit={(t1) =>
                  editor.commit((b) =>
                    setTag(
                      b,
                      'move',
                      `(${[v.move!.x1, v.move!.y1, v.move!.x2, v.move!.y2, t1, v.move!.t2].map(fmt).join(',')})`,
                    ),
                  )
                }
              />
              <NumField
                label={t('ass.moveT2')}
                value={v.move.t2}
                width={58}
                disabled={ro}
                onCommit={(t2) =>
                  editor.commit((b) =>
                    setTag(
                      b,
                      'move',
                      `(${[v.move!.x1, v.move!.y1, v.move!.x2, v.move!.y2, v.move!.t1, t2].map(fmt).join(',')})`,
                    ),
                  )
                }
              />
              <button
                type="button"
                disabled={ro}
                onClick={() =>
                  editor.commit((b) => setTag(b, 'pos', `(${fmt(v.move!.x1)},${fmt(v.move!.y1)})`))
                }
              >
                {t('ass.stopMove')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={ro || lineOnly}
              onClick={() => {
                editor.commit((b) =>
                  setTag(
                    b,
                    'move',
                    `(${[v.pos.x, v.pos.y, v.pos.x, v.pos.y, 0, duration].map(fmt).join(',')})`,
                  ),
                );
                setTool('move');
              }}
            >
              {t('ass.addMove')}
            </button>
          )}
        </div>
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.origin')}</span>
          {v.org ? (
            <>
              <NumField
                label="x"
                value={v.org.x}
                disabled={ro || lineOnly}
                onCommit={(x) =>
                  editor.commit((b) => setTag(b, 'org', `(${fmt(x)},${fmt(v.org!.y)})`))
                }
              />
              <NumField
                label="y"
                value={v.org.y}
                disabled={ro || lineOnly}
                onCommit={(y) =>
                  editor.commit((b) => setTag(b, 'org', `(${fmt(v.org!.x)},${fmt(y)})`))
                }
              />
              <button
                type="button"
                disabled={ro}
                onClick={() => editor.commit((b) => setTag(b, 'org', undefined))}
              >
                {t('ass.remove')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={ro || lineOnly}
              onClick={() => setTool('org')}
              className={tool === 'org' ? 'ms-ass__on' : undefined}
            >
              ⌖ {t('ass.placeOrigin')}
            </button>
          )}
        </div>
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.alignment')}</span>
          <div className="ms-ass__an" role="radiogroup" aria-label={t('ass.alignment')}>
            {[7, 8, 9, 4, 5, 6, 1, 2, 3].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={v.an === n}
                className={v.an === n ? 'ms-ass__on' : undefined}
                disabled={ro}
                onClick={() =>
                  isStyle
                    ? editor.commitStyle({ alignment: n })
                    : editor.commit((b) => setTag(b, 'an', String(n)))
                }
              >
                {n}
              </button>
            ))}
          </div>
          <span className="ms-ass__muted">
            \an{v.an} : {anLabel}
          </span>
        </div>
      </Section>

      <Section title={t('ass.sec.rotation')} tags="\frz \frx \fry \fscx \fscy">
        <NumberRow
          label={t('ass.rotZ')}
          value={v.frz}
          min={-180}
          max={180}
          step={0.5}
          unit="°"
          disabled={ro}
          onPreview={previewTag('frz', plain)}
          onCommit={tag('frz', plain, 'angle')}
        />
        <NumberRow
          label={t('ass.rotX')}
          value={v.frx}
          min={-180}
          max={180}
          step={0.5}
          unit="°"
          disabled={ro || lineOnly}
          onPreview={previewTag('frx', plain)}
          onCommit={tag('frx', plain)}
        />
        <NumberRow
          label={t('ass.rotY')}
          value={v.fry}
          min={-180}
          max={180}
          step={0.5}
          unit="°"
          disabled={ro || lineOnly}
          onPreview={previewTag('fry', plain)}
          onCommit={tag('fry', plain)}
        />
        <div className="ms-ass__link">
          <label>
            <input
              type="checkbox"
              checked={linkScale}
              onChange={(e) => setLinkScale(e.target.checked)}
            />
            🔗 {t('ass.linkScale')}
          </label>
        </div>
        <NumberRow
          label={linkScale ? t('ass.scale') : t('ass.scaleX')}
          value={v.fscx}
          min={0}
          max={400}
          step={1}
          unit=" %"
          disabled={ro}
          onPreview={(n) => !isStyle && editor.preview(scaleEdit(linkScale ? 'both' : 'x')(n))}
          onCommit={(n) =>
            isStyle
              ? editor.commitStyle(linkScale ? { scaleX: n, scaleY: n } : { scaleX: n })
              : editor.commit(scaleEdit(linkScale ? 'both' : 'x')(n))
          }
        />
        {!linkScale && (
          <NumberRow
            label={t('ass.scaleY')}
            value={v.fscy}
            min={0}
            max={400}
            step={1}
            unit=" %"
            disabled={ro}
            onPreview={(n) => !isStyle && editor.preview(scaleEdit('y')(n))}
            onCommit={(n) =>
              isStyle ? editor.commitStyle({ scaleY: n }) : editor.commit(scaleEdit('y')(n))
            }
          />
        )}
      </Section>

      <Section title={t('ass.sec.font')} tags="\fn \fs \c \3c \4c \alpha">
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.font')}</span>
          <input
            key={`${line.id}-${v.fn}-${scope}`}
            list="ms-ass-fonts"
            defaultValue={v.fn}
            disabled={ro}
            aria-label={t('ass.font')}
            style={{ flex: 1, minWidth: 0 }}
            onBlur={(e) => {
              const fn = e.target.value.trim();
              if (!fn || fn === v.fn) return;
              if (isStyle) editor.commitStyle({ fontName: fn });
              else editor.commit((b) => setTag(b, 'fn', fn));
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <datalist id="ms-ass-fonts">
            {fonts.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          <NumField
            label={t('ass.fontSize')}
            value={v.fs}
            width={52}
            disabled={ro}
            onCommit={(n) =>
              isStyle
                ? editor.commitStyle({ fontSize: n })
                : editor.commit((b) => setTag(b, 'fs', fmt(n)))
            }
          />
        </div>
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.colors')}</span>
          {(
            [
              ['c', 'c', 'primaryColour', t('ass.color.text')],
              ['c2', '2c', 'secondaryColour', t('ass.color.karaoke')],
              ['c3', '3c', 'outlineColour', t('ass.color.outline')],
              ['c4', '4c', 'backColour', t('ass.color.shadow')],
            ] as const
          ).map(([key, name, styleKey, label]) => (
            <label key={key} className="ms-ass__swatch">
              <input
                type="color"
                value={v.colors[key]}
                disabled={ro}
                aria-label={label}
                onChange={(e) =>
                  !isStyle && editor.preview((b) => setTag(b, name, hexToAssColor(e.target.value)))
                }
                onBlur={(e) => {
                  if (e.target.value === v.colors[key] && !editor.text.includes(`\\${name}`))
                    return;
                  if (isStyle && style)
                    editor.commitStyle({ [styleKey]: styleColor(e.target.value, style[styleKey]) });
                  else editor.commit((b) => setTag(b, name, hexToAssColor(e.target.value)));
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <NumberRow
          label={t('ass.opacity')}
          value={v.opacity}
          min={0}
          max={100}
          step={1}
          unit=" %"
          disabled={ro || lineOnly}
          onPreview={previewTag('alpha', opacityToAssAlpha)}
          onCommit={(n) =>
            editor.commit((b) => setTag(b, 'alpha', n >= 100 ? undefined : opacityToAssAlpha(n)))
          }
        />
      </Section>

      <Section title={t('ass.sec.border')} tags="\bord \shad \blur">
        <NumberRow
          label={t('ass.border')}
          value={v.bord}
          min={0}
          max={20}
          step={0.1}
          disabled={ro}
          onPreview={previewTag('bord', plain)}
          onCommit={tag('bord', plain, 'outline')}
        />
        <NumberRow
          label={t('ass.shadow')}
          value={v.shad}
          min={0}
          max={20}
          step={0.1}
          disabled={ro}
          onPreview={previewTag('shad', plain)}
          onCommit={tag('shad', plain, 'shadow')}
        />
        <NumberRow
          label={t('ass.blur')}
          value={v.blur}
          min={0}
          max={20}
          step={0.1}
          disabled={ro || lineOnly}
          onPreview={previewTag('blur', plain)}
          onCommit={tag('blur', plain)}
        />
      </Section>

      <Section title={t('ass.sec.fade')} tags="\fad \t">
        <div className="ms-ass__row">
          <span className="ms-ass__label">{t('ass.fade')}</span>
          <span className="ms-ass__muted">↗</span>
          <NumField
            label={t('ass.fadeIn')}
            value={v.fad?.in ?? 0}
            disabled={ro || lineOnly}
            onCommit={(n) =>
              editor.commit((b) =>
                setTag(
                  b,
                  'fad',
                  n || v.fad?.out ? `(${fmt(n)},${fmt(v.fad?.out ?? 0)})` : undefined,
                ),
              )
            }
          />
          <span className="ms-ass__muted">↘</span>
          <NumField
            label={t('ass.fadeOut')}
            value={v.fad?.out ?? 0}
            disabled={ro || lineOnly}
            onCommit={(n) =>
              editor.commit((b) =>
                setTag(b, 'fad', n || v.fad?.in ? `(${fmt(v.fad?.in ?? 0)},${fmt(n)})` : undefined),
              )
            }
          />
          <span className="ms-ass__muted">ms</span>
        </div>
        {v.transforms.map((tr, i) => (
          <div key={`${i}-${tr}`} className="ms-ass__row">
            <span className="ms-ass__label">{i === 0 ? t('ass.animation') : ''}</span>
            <code className="ms-ass__code">\t{tr}</code>
            <button
              type="button"
              disabled={ro || lineOnly}
              aria-label={t('ass.remove')}
              onClick={() =>
                editor.commit((b) => {
                  let seen = -1;
                  return {
                    ...b,
                    tags: b.tags.filter((tg) => !(tg.name === 't' && ++seen === i)),
                  };
                })
              }
            >
              ✕
            </button>
          </div>
        ))}
        <form
          className="ms-ass__row"
          onSubmit={(e) => {
            e.preventDefault();
            const inner = newT.tags.trim();
            if (!inner) return;
            const body = inner.startsWith('\\') ? inner : `\\${inner}`;
            const t1 = Number(newT.t1) || 0;
            const t2 = newT.t2 === '' ? duration : Number(newT.t2) || 0;
            editor.commit((b) => ({
              ...b,
              tags: [...b.tags, { name: 't', args: `(${fmt(t1)},${fmt(t2)},${body})` }],
            }));
            setNewT({ t1: '0', t2: '', tags: '' });
          }}
        >
          <span className="ms-ass__label">
            {v.transforms.length === 0 ? t('ass.animation') : ''}
          </span>
          <input
            className="ms-ass__num"
            style={{ width: 52 }}
            value={newT.t1}
            aria-label={t('ass.moveT1')}
            disabled={ro || lineOnly}
            onChange={(e) => setNewT({ ...newT, t1: e.target.value })}
          />
          <span className="ms-ass__muted">→</span>
          <input
            className="ms-ass__num"
            style={{ width: 58 }}
            value={newT.t2}
            placeholder={String(duration)}
            aria-label={t('ass.moveT2')}
            disabled={ro || lineOnly}
            onChange={(e) => setNewT({ ...newT, t2: e.target.value })}
          />
          <input
            className="ms-ass__num"
            style={{ flex: 1, minWidth: 0 }}
            value={newT.tags}
            placeholder="\fscx120\frz0"
            aria-label={t('ass.animationTags')}
            disabled={ro || lineOnly}
            onChange={(e) => setNewT({ ...newT, tags: e.target.value })}
          />
          <button
            type="submit"
            disabled={ro || lineOnly || !newT.tags.trim()}
            title={t('ass.addAnimation')}
          >
            ＋
          </button>
        </form>
      </Section>

      <Section title={t('ass.sec.clip')} tags="\clip \iclip">
        <div className="ms-ass__row ms-ass__wrap">
          <button
            type="button"
            className={tool === 'clip' ? 'ms-ass__on' : undefined}
            disabled={ro || lineOnly}
            onClick={() => setTool('clip')}
          >
            ▭ {t('ass.clipRect')}
          </button>
          <button
            type="button"
            className={tool === 'vclip' ? 'ms-ass__on' : undefined}
            disabled={ro || lineOnly}
            onClick={() => setTool('vclip')}
          >
            ✎ {t('ass.clipVector')}
          </button>
          <button
            type="button"
            disabled={ro || lineOnly || !v.clip}
            onClick={() =>
              editor.commit((b) => {
                const raw = v.clip ? (v.clip.inverse ? 'iclip' : 'clip') : null;
                if (!raw) return b;
                const args = b.tags.find((tg) => tg.name === raw)?.args;
                return setTag(b, v.clip!.inverse ? 'clip' : 'iclip', args);
              })
            }
          >
            {t('ass.clipInvert')}
          </button>
          <button
            type="button"
            disabled={ro || lineOnly || !v.clip}
            onClick={() =>
              editor.commit((b) => setTag(setTag(b, 'clip', undefined), 'iclip', undefined))
            }
          >
            {t('ass.remove')}
          </button>
        </div>
        {v.clip?.rect && (
          <p className="ms-ass__muted ms-ass__mono">
            {v.clip.inverse ? '\\iclip' : '\\clip'}(
            {[v.clip.rect.x1, v.clip.rect.y1, v.clip.rect.x2, v.clip.rect.y2].map(fmt).join(',')})
          </p>
        )}
      </Section>

      <div className="ms-ass__tags">
        <div className="ms-ass__tags-head">
          <span>{t('ass.generated')}</span>
          <span>
            <button
              type="button"
              disabled={!tagsText}
              onClick={() => {
                void navigator.clipboard?.writeText(tagsText).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? t('ass.copied') : t('ass.copy')}
            </button>
            <button
              type="button"
              disabled={ro || !tagsText || lineOnly}
              onClick={() => editor.commit((b) => ({ ...b, tags: [] }))}
            >
              {t('ass.removeAll')}
            </button>
          </span>
        </div>
        <code>{tagsText || t('ass.noTags')}</code>
      </div>
    </div>
  );
}
