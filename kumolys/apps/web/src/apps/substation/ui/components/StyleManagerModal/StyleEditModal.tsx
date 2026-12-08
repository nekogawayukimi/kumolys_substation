import { useState } from 'react';
import type { SubtitleStyle } from '@kumolys/subtitle-core';
import { assColorToCss } from '../../lib/assColor';
import { useT } from '../../lib/i18n';
import { FontPicker } from '../../../fonts/FontPicker';

interface Props {
  /** Style à modifier, ou null pour une création ("Nouveau"). */
  initialStyle: SubtitleStyle | null;
  title: string;
  onCancel: () => void;
  onSave: (style: SubtitleStyle) => void;
}

const ALIGNMENT_GRID: number[][] = [
  [7, 8, 9],
  [4, 5, 6],
  [1, 2, 3],
];

function blankStyle(): SubtitleStyle {
  return {
    id: '',
    name: 'Nouveau style',
    fontName: 'Arial',
    fontSize: 48,
    primaryColour: '&H00FFFFFF',
    secondaryColour: '&H000000FF',
    outlineColour: '&H00000000',
    backColour: '&H00000000',
    bold: false,
    italic: false,
    underline: false,
    strikeOut: false,
    scaleX: 100,
    scaleY: 100,
    spacing: 0,
    angle: 0,
    borderStyle: 1,
    outline: 2,
    shadow: 0,
    alignment: 2,
    marginL: 20,
    marginR: 20,
    marginV: 20,
    encoding: 1,
  };
}

// Formulaire d'édition d'un style, champ par champ, alignés sur les colonnes
// [V4+ Styles] d'ASS. Les couleurs restent au format brut ASS (&HAABBGGRR&) —
// pas de sélecteur de couleur graphique dans ce scaffold, mais une pastille
// d'aperçu calculée à partir de la valeur saisie.
export function StyleEditModal({ initialStyle, title, onCancel, onSave }: Props) {
  const t = useT();
  const [style, setStyle] = useState<SubtitleStyle>(() => initialStyle ?? blankStyle());

  function set<K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) {
    setStyle((current) => ({ ...current, [key]: value }));
  }

  function colorField(
    label: string,
    key: 'primaryColour' | 'secondaryColour' | 'outlineColour' | 'backColour',
  ) {
    return (
      <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
        {label}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 16,
              height: 16,
              borderRadius: 3,
              border: '1px solid var(--ms-border)',
              background: assColorToCss(style[key]),
              flexShrink: 0,
            }}
          />
          <input
            value={style[key]}
            onChange={(e) => set(key, e.target.value)}
            style={{ width: 110, fontFamily: 'var(--ms-font-mono)', fontSize: 11 }}
          />
        </div>
      </label>
    );
  }

  function numberField(label: string, key: keyof SubtitleStyle, step = 1) {
    return (
      <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
        {label}
        <input
          type="number"
          step={step}
          value={style[key] as number}
          onChange={(e) => set(key, Number(e.target.value) as SubtitleStyle[typeof key])}
          style={{ width: 72 }}
        />
      </label>
    );
  }

  function boolField(label: string, key: 'bold' | 'italic' | 'underline' | 'strikeOut') {
    return (
      <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
        <input type="checkbox" checked={style[key]} onChange={(e) => set(key, e.target.checked)} />
        {label}
      </label>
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
        zIndex: 60,
      }}
      onClick={onCancel}
    >
      <div
        className="ms-panel"
        style={{ padding: 16, width: 460, maxHeight: '85vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{title}</h3>

        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
            {t('styleEdit.name')}
            <input value={style.name} onChange={(e) => set('name', e.target.value)} />
          </label>

          <div style={{ display: 'flex', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                fontSize: 11,
                flex: 1,
                minWidth: 0,
              }}
            >
              {t('styleEdit.font')}
              <FontPicker
                value={style.fontName}
                bold={style.bold}
                italic={style.italic}
                label={t('styleEdit.font')}
                onChange={(family) => set('fontName', family)}
              />
            </div>
            {numberField(t('styleEdit.size'), 'fontSize')}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {colorField(t('styleEdit.color.primary'), 'primaryColour')}
            {colorField(t('styleEdit.color.secondary'), 'secondaryColour')}
            {colorField(t('styleEdit.color.outline'), 'outlineColour')}
            {colorField(t('styleEdit.color.shadow'), 'backColour')}
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            {boolField(t('styleEdit.bold'), 'bold')}
            {boolField(t('styleEdit.italic'), 'italic')}
            {boolField(t('styleEdit.underline'), 'underline')}
            {boolField(t('styleEdit.strikeOut'), 'strikeOut')}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {numberField(t('styleEdit.scaleX'), 'scaleX')}
            {numberField(t('styleEdit.scaleY'), 'scaleY')}
            {numberField(t('styleEdit.spacing'), 'spacing', 0.1)}
            {numberField(t('styleEdit.angle'), 'angle')}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {numberField(t('styleEdit.borderStyle'), 'borderStyle')}
            {numberField(t('styleEdit.outlineWidth'), 'outline', 0.1)}
            {numberField(t('styleEdit.shadowDistance'), 'shadow', 0.1)}
            {numberField(t('styleEdit.encoding'), 'encoding')}
          </div>

          <div>
            <div style={{ fontSize: 11, marginBottom: 4 }}>{t('styleEdit.alignment')}</div>
            <div style={{ display: 'inline-grid', gridTemplateColumns: 'repeat(3, 28px)', gap: 4 }}>
              {ALIGNMENT_GRID.flat().map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => set('alignment', value)}
                  style={{
                    width: 28,
                    height: 28,
                    background:
                      style.alignment === value ? 'var(--ms-accent)' : 'var(--ms-bg-panel-raised)',
                    color: style.alignment === value ? '#0a0a0a' : 'var(--ms-text)',
                    border: '1px solid var(--ms-border)',
                    borderRadius: 3,
                    cursor: 'pointer',
                    fontSize: 11,
                  }}
                  title={t('styleEdit.alignmentTitle', { value })}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {numberField(t('styleEdit.marginLeft'), 'marginL')}
            {numberField(t('styleEdit.marginRight'), 'marginR')}
            {numberField(t('styleEdit.marginVertical'), 'marginV')}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onCancel}>
            {t('styleEdit.cancel')}
          </button>
          <button
            type="button"
            onClick={() => onSave(style)}
            style={{
              background: 'var(--ms-accent)',
              color: '#0a0a0a',
              fontWeight: 600,
              border: 'none',
              borderRadius: 4,
              padding: '6px 12px',
            }}
          >
            {t('styleEdit.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
