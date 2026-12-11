// Fenêtre ouverte par un script (`aegisub.dialog.display`) : contrôles placés sur une grille
// (x, y, width, height), aux couleurs de l'application. Mêmes règles que le format d'origine :
// sans boutons fournis, « OK » et « Annuler » ; un bouton désigné « cancel » (ou Échap) annule.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DialogControl, DialogRequest, DialogResponse } from '../../../lua/engine';
import { useT } from '../../lib/i18n';

const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const text = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';

/** Couleur d'un script (« #RRGGBB[AA] », « &HAABBGGRR& », « &HBBGGRR& ») → [r, g, b, a]. */
export function parseScriptColor(value: unknown): [number, number, number, number] {
  const s = text(value).trim();
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(s);
  if (m) {
    return [
      parseInt(m[1], 16),
      parseInt(m[2], 16),
      parseInt(m[3], 16),
      m[4] ? parseInt(m[4], 16) : 0,
    ];
  }
  m = /^&H([0-9a-f]{1,8})&?$/i.exec(s);
  if (m) {
    const hex = m[1].padStart(m[1].length > 6 ? 8 : 6, '0');
    const a = hex.length === 8 ? parseInt(hex.slice(0, 2), 16) : 0;
    const bgr = hex.slice(-6);
    return [
      parseInt(bgr.slice(4, 6), 16),
      parseInt(bgr.slice(2, 4), 16),
      parseInt(bgr.slice(0, 2), 16),
      a,
    ];
  }
  return [0, 0, 0, 0];
}

const hex2 = (n: number) =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');

/** Valeur rendue au script : « #RRGGBB » (color) ou « #RRGGBBAA » (coloralpha, alpha). */
export function formatScriptColor(
  rgba: [number, number, number, number],
  withAlpha: boolean,
): string {
  const [r, g, b, a] = rgba;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${withAlpha ? hex2(a) : ''}`.toUpperCase();
}

function initialValue(c: DialogControl): unknown {
  switch (c.class) {
    case 'edit':
    case 'textbox':
      return text(c.text ?? c.value);
    case 'intedit':
      return Math.trunc(num(c.value, 0));
    case 'floatedit':
      return num(c.value, 0);
    case 'checkbox':
      return c.value === true;
    case 'dropdown':
      return text(c.value);
    case 'color':
    case 'coloralpha':
    case 'alpha':
      return formatScriptColor(parseScriptColor(c.value), c.class !== 'color');
    default:
      return undefined;
  }
}

interface Props {
  title: string;
  request: DialogRequest;
  onAnswer: (response: DialogResponse) => void;
}

export function AutomationDialog({ title, request, onAnswer }: Props) {
  const t = useT();
  const named = useMemo(
    () => request.controls.filter((c) => typeof c.name === 'string' && c.class !== 'label'),
    [request.controls],
  );
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const v: Record<string, unknown> = {};
    for (const c of named) v[c.name!] = initialValue(c);
    return v;
  });
  const rootRef = useRef<HTMLDivElement>(null);

  const ids = request.buttonIds;
  const buttons =
    request.buttons.length > 0
      ? request.buttons
      : [t('scripts.dialog.ok'), t('scripts.dialog.cancel')];
  const defaultButtons = request.buttons.length === 0;
  const cancelLabel = defaultButtons ? t('scripts.dialog.cancel') : (ids.cancel ?? ids.close);
  const okLabel = defaultButtons ? t('scripts.dialog.ok') : (ids.ok ?? request.buttons[0]);

  const answer = (label: string | null) => {
    if (label === null || label === cancelLabel) {
      onAnswer({ button: null, values });
      return;
    }
    // Boutons par défaut : le script reçoit `true` (bouton vide côté Lua).
    onAnswer({ button: defaultButtons ? '' : label, values });
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;

  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        answerRef.current(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const set = (name: string, v: unknown) => setValues((prev) => ({ ...prev, [name]: v }));

  const cols = Math.max(
    1,
    ...request.controls.map((c) => num(c.x, 0) + Math.max(1, num(c.width, 1))),
  );

  const renderControl = (c: DialogControl) => {
    const name = c.name ?? '';
    const v = name ? values[name] : undefined;
    const hint = typeof c.hint === 'string' ? c.hint : undefined;
    const common = { title: hint, style: { width: '100%', boxSizing: 'border-box' as const } };
    switch (c.class) {
      case 'label':
        return <span style={{ whiteSpace: 'pre-wrap', alignSelf: 'center' }}>{text(c.label)}</span>;
      case 'edit':
        return (
          <input
            {...common}
            type="text"
            value={text(v)}
            onChange={(e) => set(name, e.target.value)}
          />
        );
      case 'textbox':
        return (
          <textarea
            {...common}
            style={{ ...common.style, height: '100%', minHeight: 60, resize: 'vertical' }}
            value={text(v)}
            onChange={(e) => set(name, e.target.value)}
          />
        );
      case 'intedit':
      case 'floatedit': {
        const isInt = c.class === 'intedit';
        const min = c.min !== undefined ? num(c.min, -Infinity) : undefined;
        const max = c.max !== undefined ? num(c.max, Infinity) : undefined;
        return (
          <input
            {...common}
            type="number"
            min={min}
            max={max}
            step={isInt ? 1 : c.step !== undefined ? num(c.step, 0.01) : 'any'}
            value={String(num(v, 0))}
            onChange={(e) => {
              let n = Number(e.target.value);
              if (!Number.isFinite(n)) n = 0;
              if (isInt) n = Math.trunc(n);
              if (min !== undefined && n < min) n = min;
              if (max !== undefined && n > max) n = max;
              set(name, n);
            }}
          />
        );
      }
      case 'dropdown': {
        const items = (Array.isArray(c.items) ? c.items : []).map(text);
        const current = text(v);
        return (
          <select {...common} value={current} onChange={(e) => set(name, e.target.value)}>
            {!items.includes(current) && <option value={current}>{current}</option>}
            {items.map((item, i) => (
              <option key={`${i}:${item}`} value={item}>
                {item}
              </option>
            ))}
          </select>
        );
      }
      case 'checkbox':
        return (
          <label title={hint} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={v === true}
              onChange={(e) => set(name, e.target.checked)}
            />
            <span>{text(c.label)}</span>
          </label>
        );
      case 'color':
      case 'coloralpha':
      case 'alpha': {
        const rgba = parseScriptColor(v);
        const withAlpha = c.class !== 'color';
        const rgb = formatScriptColor(rgba, false).toLowerCase();
        return (
          <span title={hint} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {c.class !== 'alpha' && (
              <input
                type="color"
                value={rgb}
                onChange={(e) => {
                  const p = parseScriptColor(e.target.value);
                  set(name, formatScriptColor([p[0], p[1], p[2], rgba[3]], withAlpha));
                }}
              />
            )}
            {withAlpha && (
              <input
                type="number"
                min={0}
                max={255}
                aria-label="alpha"
                style={{ width: 64 }}
                value={rgba[3]}
                onChange={(e) => {
                  const a = Math.max(0, Math.min(255, Math.trunc(Number(e.target.value) || 0)));
                  set(name, formatScriptColor([rgba[0], rgba[1], rgba[2], a], true));
                }}
              />
            )}
          </span>
        );
      }
      default:
        return null;
    }
  };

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
    >
      <div
        ref={rootRef}
        className="ms-panel"
        role="dialog"
        aria-label={title}
        style={{
          padding: 16,
          minWidth: Math.min(640, 140 * cols + 60),
          maxWidth: '90vw',
          maxHeight: '90vh',
          overflow: 'auto',
        }}
        onKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (e.key === 'Enter' && target.tagName === 'INPUT' && okLabel) {
            e.preventDefault();
            answer(okLabel);
          }
        }}
      >
        <h3 style={{ marginTop: 0, fontSize: 14 }}>{title}</h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, minmax(90px, 1fr))`,
            gap: 6,
            fontSize: 12,
          }}
        >
          {request.controls.map((c, i) => (
            <div
              key={i}
              style={{
                gridColumn: `${num(c.x, 0) + 1} / span ${Math.max(1, num(c.width, 1))}`,
                gridRow: `${num(c.y, 0) + 1} / span ${Math.max(1, num(c.height, 1))}`,
                display: 'flex',
                minWidth: 0,
              }}
            >
              {renderControl(c)}
            </div>
          ))}
        </div>
        <div
          style={{
            display: 'flex',
            gap: 8,
            marginTop: 16,
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
          }}
        >
          {buttons.map((b, i) => (
            <button key={`${i}:${b}`} type="button" onClick={() => answer(b)}>
              {b}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
