import { apiFetch } from '../../lib/http';
import { useEffect, useState } from 'react';
import type { CpsPreset } from '@kumolys/subtitle-core';
import type { AuthUser } from '../../state/authStore';
import { useCpsSettingsStore } from '../../state/cpsSettingsStore';
import { t, useT } from '../../lib/i18n';

interface Props {
  open: boolean;
  onClose: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: 8,
  marginBottom: 10,
  background: 'var(--ms-bg-panel-raised)',
  border: '1px solid var(--ms-border)',
  color: 'var(--ms-text)',
  borderRadius: 4,
};

const numberInputStyle: React.CSSProperties = { ...inputStyle, width: 90, marginBottom: 0 };

interface PresetFormState {
  name: string;
  maxCharsPerLine: string;
  cpsWarningThreshold: string;
  cpsErrorThreshold: string;
  ignoreWhitespace: boolean;
  ignorePunctuation: boolean;
}

const BLANK_FORM: PresetFormState = {
  name: '',
  maxCharsPerLine: '42',
  cpsWarningThreshold: '17',
  cpsErrorThreshold: '19',
  ignoreWhitespace: true,
  ignorePunctuation: true,
};

function presetToForm(p: CpsPreset): PresetFormState {
  return {
    name: p.name,
    maxCharsPerLine: String(p.maxCharsPerLine),
    cpsWarningThreshold: String(p.cpsWarningThreshold),
    cpsErrorThreshold: String(p.cpsErrorThreshold),
    ignoreWhitespace: p.ignoreWhitespace,
    ignorePunctuation: p.ignorePunctuation,
  };
}

/** Corps de requête pour POST/PATCH — `undefined` si un champ numérique ne parse pas
 * (le serveur validera de toute façon, ce n'est qu'un filet côté client pour éviter un
 * `NaN` silencieux dans le JSON envoyé). */
function formToBody(f: PresetFormState) {
  return {
    name: f.name.trim(),
    maxCharsPerLine: Number(f.maxCharsPerLine),
    cpsWarningThreshold: Number(f.cpsWarningThreshold),
    cpsErrorThreshold: Number(f.cpsErrorThreshold),
    ignoreWhitespace: f.ignoreWhitespace,
    ignorePunctuation: f.ignorePunctuation,
  };
}

/** Un formulaire "Compteur de caractères" (nom + les 5 champs de `CpsSettings`), utilisé à la
 * fois pour créer un nouveau préréglage et pour en éditer un existant — reprend fidèlement la
 * maquette fournie par l'utilisateur (mêmes libellés, même disposition) pour cette fonctionnalité. */
function PresetForm({
  value,
  onChange,
  disabled,
}: {
  value: PresetFormState;
  onChange: (next: PresetFormState) => void;
  disabled: boolean;
}) {
  const tr = useT();
  return (
    <fieldset
      disabled={disabled}
      style={{
        border: '1px solid var(--ms-border)',
        borderRadius: 4,
        padding: 12,
        marginBottom: 10,
      }}
    >
      <legend style={{ padding: '0 4px', fontSize: 13 }}>{tr('cpsPresets.form.legend')}</legend>

      <label
        style={{ display: 'block', fontSize: 12, color: 'var(--ms-text-muted)', marginBottom: 4 }}
      >
        {tr('cpsPresets.form.nameLabel')}
      </label>
      <input
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
        placeholder={tr('cpsPresets.form.namePlaceholder')}
        style={inputStyle}
      />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
          gap: 10,
        }}
      >
        <span style={{ fontSize: 13 }}>{tr('cpsPresets.form.maxCharsLabel')}</span>
        <input
          type="number"
          value={value.maxCharsPerLine}
          onChange={(e) => onChange({ ...value, maxCharsPerLine: e.target.value })}
          style={numberInputStyle}
        />
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
          gap: 10,
        }}
      >
        <span style={{ fontSize: 13 }}>{tr('cpsPresets.form.warningThresholdLabel')}</span>
        <input
          type="number"
          value={value.cpsWarningThreshold}
          onChange={(e) => onChange({ ...value, cpsWarningThreshold: e.target.value })}
          style={numberInputStyle}
        />
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
          gap: 10,
        }}
      >
        <span style={{ fontSize: 13 }}>{tr('cpsPresets.form.errorThresholdLabel')}</span>
        <input
          type="number"
          value={value.cpsErrorThreshold}
          onChange={(e) => onChange({ ...value, cpsErrorThreshold: e.target.value })}
          style={numberInputStyle}
        />
      </div>
      <div style={{ display: 'flex', gap: 20 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={value.ignoreWhitespace}
            onChange={(e) => onChange({ ...value, ignoreWhitespace: e.target.checked })}
          />
          {tr('cpsPresets.form.ignoreWhitespace')}
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={value.ignorePunctuation}
            onChange={(e) => onChange({ ...value, ignorePunctuation: e.target.checked })}
          />
          {tr('cpsPresets.form.ignorePunctuation')}
        </label>
      </div>
    </fieldset>
  );
}

/** Réglage global du compteur de caractères (CPS) par préréglages nommés (§9 "Compteur de
 * caractères (CPS)", Ajouté 13/09/2026, sur demande : "possibilité de paramétrage du cps
 * global sur l'administration avec plusieurs préréglages nommés qu'on peut attribuer aux
 * utilisateurs avec un qu'on défini par défaut pour tout nouvel utilisateur (qu'il soit local
 * ou avec oauth 2), ne pas le mettre dans le paramétrage de l'app mais dans une modal à part
 * accessible aux administrateurs via le menu compte") — modale dédiée, séparée
 * d'`AdminSettingsModal`, ouverte depuis le menu Compte comme "Gérer les utilisateurs...".
 *
 * Un compte SANS assignation explicite (`cpsPresetId: null`, le cas de tout nouveau compte,
 * local ou Nextcloud — voir authStore.createUser/upsertNextcloudUser côté serveur) suit
 * dynamiquement le préréglage marqué "par défaut" ci-dessous, quel qu'il soit à l'instant
 * considéré — pas figé à la création. C'est cette dynamique qui réalise "un qu'on défini par
 * défaut pour tout nouvel utilisateur" sans code dédié à la création de compte : voir
 * apps/server/src/store/cpsPresetStore.ts `getEffectivePresetForUser`.
 *
 * Les seuils eux-mêmes (utilisés par la grille pour colorer le CPS de chaque ligne) sont
 * exposés via `GET /api/cps-settings/effective` (public), consommé par
 * `useEffectiveCpsSettings.ts` — pas lus depuis cette modale. */
export function CpsPresetsModal({ open, onClose }: Props) {
  const tr = useT();
  const [presets, setPresets] = useState<CpsPreset[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState<PresetFormState>(BLANK_FORM);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<PresetFormState>(BLANK_FORM);
  const [savingEditId, setSavingEditId] = useState<string | null>(null);

  const [busyPresetId, setBusyPresetId] = useState<string | null>(null);
  const [assigningUserId, setAssigningUserId] = useState<string | null>(null);

  const fetchEffective = useCpsSettingsStore((s) => s.fetchEffective);

  function loadAll() {
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch('/api/admin/cps-presets').then((res) => (res.ok ? res.json() : Promise.reject())),
      apiFetch('/api/admin/users').then((res) => (res.ok ? res.json() : Promise.reject())),
    ])
      .then(([presetsBody, usersBody]: [CpsPreset[], { users: AuthUser[] }]) => {
        setPresets(presetsBody);
        setUsers(usersBody.users);
      })
      .catch(() => setError(t('cpsPresets.error.loadFailed')))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (!open) return;
    setCreating(false);
    setEditingId(null);
    loadAll();
  }, [open]);

  if (!open) return null;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/cps-presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formToBody(createForm)),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? t('cpsPresets.error.createFailed'));
        return;
      }
      setPresets((prev) => [...prev, body].sort((a, b) => a.name.localeCompare(b.name)));
      setCreateForm(BLANK_FORM);
      setCreating(false);
    } catch {
      setError(t('cpsPresets.error.createFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(id: string) {
    setSavingEditId(id);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/cps-presets/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formToBody(editForm)),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? t('common.error.save'));
        return;
      }
      setPresets((prev) =>
        prev.map((p) => (p.id === id ? body : p)).sort((a, b) => a.name.localeCompare(b.name)),
      );
      setEditingId(null);
      // Le préréglage édité peut être celui appliqué à l'utilisateur courant (assigné ou par
      // défaut) : rafraîchit les seuils effectifs pour que la grille reflète tout de suite le
      // changement, sans attendre un rechargement de page.
      void fetchEffective();
    } catch {
      setError(t('common.error.save'));
    } finally {
      setSavingEditId(null);
    }
  }

  async function handleSetDefault(id: string) {
    setBusyPresetId(id);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/cps-presets/${id}/default`, { method: 'POST' });
      if (!res.ok) {
        setError(t('cpsPresets.error.setDefaultFailed'));
        return;
      }
      setPresets((prev) => prev.map((p) => ({ ...p, isDefault: p.id === id })));
      void fetchEffective();
    } catch {
      setError(t('cpsPresets.error.setDefaultFailed'));
    } finally {
      setBusyPresetId(null);
    }
  }

  async function handleDelete(preset: CpsPreset) {
    if (preset.isDefault) return;
    setBusyPresetId(preset.id);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/cps-presets/${preset.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) {
        setError(body.message ?? t('cpsPresets.error.deleteFailed'));
        return;
      }
      setPresets((prev) => prev.filter((p) => p.id !== preset.id));
      // Les comptes assignés à ce préréglage retombent sur le défaut côté serveur (ON DELETE
      // SET NULL) — reflète ça dans la liste locale sans tout recharger.
      setUsers((prev) =>
        prev.map((u) => (u.cpsPresetId === preset.id ? { ...u, cpsPresetId: null } : u)),
      );
    } catch {
      setError(t('cpsPresets.error.deleteFailed'));
    } finally {
      setBusyPresetId(null);
    }
  }

  async function handleAssign(userId: string, cpsPresetId: string | null) {
    setAssigningUserId(userId);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/cps-preset`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cpsPresetId }),
      });
      if (!res.ok) {
        setError(t('cpsPresets.error.assignFailed'));
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, cpsPresetId } : u)));
    } catch {
      setError(t('cpsPresets.error.assignFailed'));
    } finally {
      setAssigningUserId(null);
    }
  }

  const defaultPreset = presets.find((p) => p.isDefault) ?? null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 50,
      }}
      onClick={onClose}
    >
      <div
        className="ms-panel"
        style={{
          padding: 20,
          width: 480,
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0, marginBottom: 12, flexShrink: 0 }}>
          {tr('menu.view.cpsPresets')}
        </h3>

        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {loading && (
            <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>{tr('common.loading')}</p>
          )}
          {error && <p style={{ color: 'var(--ms-error)', fontSize: 12 }}>{error}</p>}

          {!loading && (
            <>
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 12px' }}>
                {presets.map((p) =>
                  editingId === p.id ? (
                    <li key={p.id} style={{ marginBottom: 10 }}>
                      <PresetForm
                        value={editForm}
                        onChange={setEditForm}
                        disabled={savingEditId === p.id}
                      />
                      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                        <button
                          type="button"
                          disabled={savingEditId === p.id}
                          onClick={() => handleSaveEdit(p.id)}
                        >
                          {savingEditId === p.id ? tr('common.saving') : tr('common.save')}
                        </button>
                        <button
                          type="button"
                          disabled={savingEditId === p.id}
                          onClick={() => setEditingId(null)}
                        >
                          {tr('common.cancel')}
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li
                      key={p.id}
                      style={{
                        padding: '8px 0',
                        borderBottom: '1px solid var(--ms-border)',
                        fontSize: 13,
                      }}
                    >
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}
                      >
                        <strong>{p.name}</strong>
                        {p.isDefault && (
                          <span style={{ fontSize: 11, color: 'var(--ms-accent)' }}>
                            {tr('cpsPresets.defaultBadge')}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ms-text-muted)', marginBottom: 6 }}>
                        {tr('cpsPresets.summary.base', {
                          maxChars: p.maxCharsPerLine,
                          warn: p.cpsWarningThreshold,
                          err: p.cpsErrorThreshold,
                          whitespace: p.ignoreWhitespace
                            ? tr('cpsPresets.summary.ignoreWhitespaceSuffix')
                            : '',
                          punctuation: p.ignorePunctuation
                            ? tr('cpsPresets.summary.ignorePunctuationSuffix')
                            : '',
                        })}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          style={{ fontSize: 11 }}
                          onClick={() => {
                            setEditingId(p.id);
                            setEditForm(presetToForm(p));
                          }}
                        >
                          {tr('cpsPresets.edit')}
                        </button>
                        {!p.isDefault && (
                          <button
                            type="button"
                            style={{ fontSize: 11 }}
                            disabled={busyPresetId === p.id}
                            onClick={() => handleSetDefault(p.id)}
                          >
                            {tr('cpsPresets.setDefault')}
                          </button>
                        )}
                        <button
                          type="button"
                          style={{ fontSize: 11 }}
                          disabled={p.isDefault || busyPresetId === p.id}
                          title={p.isDefault ? tr('cpsPresets.deleteDisabledTitle') : undefined}
                          onClick={() => handleDelete(p)}
                        >
                          {tr('cpsPresets.delete')}
                        </button>
                      </div>
                    </li>
                  ),
                )}
              </ul>

              {creating ? (
                <>
                  <form onSubmit={handleCreate}>
                    <PresetForm value={createForm} onChange={setCreateForm} disabled={submitting} />
                    <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
                      <button type="submit" disabled={submitting || !createForm.name.trim()}>
                        {submitting ? tr('cpsPresets.creating') : tr('cpsPresets.create')}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setCreating(false)}
                      >
                        {tr('common.cancel')}
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCreateForm(BLANK_FORM);
                    setCreating(true);
                  }}
                  style={{ marginBottom: 16 }}
                >
                  {tr('cpsPresets.newPreset')}
                </button>
              )}

              <h4 style={{ marginBottom: 8 }}>{tr('cpsPresets.assignmentHeading')}</h4>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {users.map((u) => (
                  <li
                    key={u.id}
                    style={{
                      padding: '6px 0',
                      borderBottom: '1px solid var(--ms-border)',
                      fontSize: 13,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {u.displayName || u.username}
                    </span>
                    <select
                      value={u.cpsPresetId ?? ''}
                      disabled={assigningUserId === u.id}
                      onChange={(e) => handleAssign(u.id, e.target.value || null)}
                      style={{
                        fontSize: 12,
                        padding: 4,
                        background: 'var(--ms-bg-panel-raised)',
                        border: '1px solid var(--ms-border)',
                        color: 'var(--ms-text)',
                        borderRadius: 4,
                      }}
                    >
                      <option value="">
                        {tr('cpsPresets.defaultOption', {
                          suffix: defaultPreset ? ` (${defaultPreset.name})` : '',
                        })}
                      </option>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
                {users.length === 0 && (
                  <li style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>
                    {tr('cpsPresets.noUsers')}
                  </li>
                )}
              </ul>
            </>
          )}
        </div>

        <div style={{ marginTop: 16, flexShrink: 0 }}>
          <button type="button" onClick={onClose}>
            {tr('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
