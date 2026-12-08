import { useEffect, useState } from 'react';
import type { ScriptInfo } from '@kumolys/subtitle-core';
import { useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  scriptInfo: ScriptInfo | null;
  onClose: () => void;
  onSave: (scriptInfo: ScriptInfo) => void;
}

interface ExtraRow {
  key: string;
  value: string;
}

// Édition directe de l'en-tête ASS ([Script Info]) pour les utilisateurs avancés (§5.9,
// 2e puce). Les clés non modélisées explicitement (rawExtra) sont préservées telles quelles.
export function ScriptInfoModal({ open, scriptInfo, onClose, onSave }: Props) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [playResX, setPlayResX] = useState(1920);
  const [playResY, setPlayResY] = useState(1080);
  const [wrapStyle, setWrapStyle] = useState(0);
  const [scaledBorderAndShadow, setScaledBorderAndShadow] = useState(true);
  const [extraRows, setExtraRows] = useState<ExtraRow[]>([]);

  useEffect(() => {
    if (!open || !scriptInfo) return;
    setTitle(scriptInfo.title);
    setPlayResX(scriptInfo.playResX);
    setPlayResY(scriptInfo.playResY);
    setWrapStyle(scriptInfo.wrapStyle);
    setScaledBorderAndShadow(scriptInfo.scaledBorderAndShadow);
    setExtraRows(Object.entries(scriptInfo.rawExtra).map(([key, value]) => ({ key, value })));
  }, [open, scriptInfo]);

  if (!open || !scriptInfo) return null;

  function updateExtra(i: number, patch: Partial<ExtraRow>) {
    setExtraRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function removeExtra(i: number) {
    setExtraRows((prev) => prev.filter((_, idx) => idx !== i));
  }
  function addExtra() {
    setExtraRows((prev) => [...prev, { key: '', value: '' }]);
  }

  function handleSave() {
    const rawExtra: Record<string, string> = {};
    for (const row of extraRows) {
      if (row.key.trim()) rawExtra[row.key.trim()] = row.value;
    }
    onSave({ title, playResX, playResY, wrapStyle, scaledBorderAndShadow, rawExtra });
    onClose();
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
      <div
        className="ms-panel"
        style={{ padding: 16, width: 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{t('scriptInfoModal.title')}</h3>
        <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
          {t('scriptInfoModal.description')}
        </p>
        <div style={{ display: 'grid', gap: 8, fontSize: 12 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 150 }}>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1 }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 150 }}>PlayResX</span>
            <input
              type="number"
              value={playResX}
              onChange={(e) => setPlayResX(Number(e.target.value) || 0)}
              style={{ flex: 1 }}
            />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 150 }}>PlayResY</span>
            <input
              type="number"
              value={playResY}
              onChange={(e) => setPlayResY(Number(e.target.value) || 0)}
              style={{ flex: 1 }}
            />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 150 }}>WrapStyle</span>
            <select
              value={wrapStyle}
              onChange={(e) => setWrapStyle(Number(e.target.value))}
              style={{ flex: 1 }}
            >
              <option value={0}>{t('scriptInfoModal.wrapStyle.opt0')}</option>
              <option value={1}>{t('scriptInfoModal.wrapStyle.opt1')}</option>
              <option value={2}>{t('scriptInfoModal.wrapStyle.opt2')}</option>
              <option value={3}>{t('scriptInfoModal.wrapStyle.opt3')}</option>
            </select>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 150 }}>ScaledBorderAndShadow</span>
            <input
              type="checkbox"
              checked={scaledBorderAndShadow}
              onChange={(e) => setScaledBorderAndShadow(e.target.checked)}
            />
          </label>
        </div>
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 12 }}>{t('scriptInfoModal.otherKeys')}</strong>
            <button type="button" onClick={addExtra}>
              {t('scriptInfoModal.add')}
            </button>
          </div>
          <div style={{ display: 'grid', gap: 4, marginTop: 4 }}>
            {extraRows.map((row, i) => (
              <div key={i} style={{ display: 'flex', gap: 4 }}>
                <input
                  value={row.key}
                  onChange={(e) => updateExtra(i, { key: e.target.value })}
                  placeholder={t('scriptInfoModal.keyPlaceholder')}
                  style={{ width: 150 }}
                />
                <input
                  value={row.value}
                  onChange={(e) => updateExtra(i, { value: e.target.value })}
                  placeholder={t('scriptInfoModal.valuePlaceholder')}
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => removeExtra(i)}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button onClick={handleSave}>{t('scriptInfoModal.save')}</button>
          <button onClick={onClose}>{t('scriptInfoModal.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
