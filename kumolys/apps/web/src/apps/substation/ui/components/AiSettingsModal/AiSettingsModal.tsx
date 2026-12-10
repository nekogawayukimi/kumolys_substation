import { apiFetch } from '../../lib/http';
import { useEffect, useState } from 'react';
import type { AiProvider, AiSettings } from '@kumolys/subtitle-core';
import {
  AI_PROVIDERS,
  AI_PROVIDER_LABELS,
  AI_PROVIDER_MODELS,
  CUSTOM_MODEL_OPTION,
} from '../../lib/aiProviders';
import { useT } from '../../lib/i18n';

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

const selectStyle: React.CSSProperties = { ...inputStyle };

/**
 * Menu Compte → « Paramètres IA » (§5.16 "Traduction IA", Ajouté 14/09/2026, sur demande : "Un
 * paramétrage API IA propre à chaque utilisateur sera disponible indépendamment des autres
 * modale dans le menu Compte avec le sélecteur de l'api voulu (openai, claude, etc…) et le
 * remplissage de la clé d'api et le modèle selon l'api") — modale VOLONTAIREMENT séparée
 * d'AdminSettingsModal/CpsPresetsModal (même principe que ces deux-là entre elles, §9) :
 * ceci est un réglage propre au COMPTE de l'utilisateur connecté, pas un réglage admin de
 * l'application. Disponible à tout compte connecté (pas réservé aux admins), local ou
 * Nextcloud — `GET`/`PATCH /api/me/ai-settings`, voir apps/server/src/routes/aiSettings.ts.
 * Un seul fournisseur actif à la fois (changer de fournisseur nécessite de resaisir la clé
 * correspondante — la clé précédente n'est jamais conservée pour un autre fournisseur). Clé
 * API traitée comme un mot de passe (jamais réaffichée, voir `apiKeySet` — même logique que le
 * Client Secret Nextcloud, AdminSettingsModal), champ modèle en liste déroulante de valeurs
 * courantes + option « Autre… » pour saisir un modèle plus récent non encore listé.
 */
export function AiSettingsModal({ open, onClose }: Props) {
  const t = useT();
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [apiKey, setApiKey] = useState('');
  const [apiKeySet, setApiKeySet] = useState(false);
  const [modelChoice, setModelChoice] = useState<string>(AI_PROVIDER_MODELS.openai[0]);
  const [customModel, setCustomModel] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Recharge depuis le serveur à CHAQUE ouverture (la modale reste montée conditionnellement,
  // voir `if (!open) return null` plus bas) — même raison qu'AdminSettingsModal : repartir des
  // dernières valeurs enregistrées, pas d'un remplissage précédent abandonné.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaved(false);
    setApiKey('');
    setLoading(true);
    apiFetch('/api/me/ai-settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AiSettings | null) => {
        if (!data) return;
        setApiKeySet(data.apiKeySet);
        if (data.provider) setProvider(data.provider);
        const knownModels = AI_PROVIDER_MODELS[data.provider ?? 'openai'];
        if (data.model && knownModels.includes(data.model)) {
          setModelChoice(data.model);
          setCustomModel('');
        } else if (data.model) {
          setModelChoice(CUSTOM_MODEL_OPTION);
          setCustomModel(data.model);
        } else {
          setModelChoice(knownModels[0]);
          setCustomModel('');
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  function handleProviderChange(next: AiProvider) {
    setProvider(next);
    // Changer de fournisseur réinitialise le choix de modèle sur la suggestion par défaut du
    // nouveau fournisseur (la liste de modèles n'a évidemment pas le même sens d'un fournisseur
    // à l'autre) — et la clé, puisqu'une clé API est spécifique à un fournisseur : resaisie
    // obligatoire, jamais conservée d'un fournisseur à l'autre (voir commentaire en tête de
    // fichier).
    setModelChoice(AI_PROVIDER_MODELS[next][0]);
    setCustomModel('');
    setApiKey('');
    setApiKeySet(false);
    setSaved(false);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const model = modelChoice === CUSTOM_MODEL_OPTION ? customModel.trim() : modelChoice;
    if (!model) {
      setError(t('aiSettings.error.noModel'));
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const body: { provider: AiProvider; model: string; apiKey?: string } = { provider, model };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const res = await apiFetch('/api/me/ai-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(t('aiSettings.error.save'));
        return;
      }
      const data: AiSettings = await res.json();
      setApiKeySet(data.apiKeySet);
      setApiKey('');
      setSaved(true);
    } catch {
      setError(t('aiSettings.error.save'));
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await apiFetch('/api/me/ai-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: '' }),
      });
      if (!res.ok) {
        setError(t('aiSettings.error.save'));
        return;
      }
      setApiKeySet(false);
      setApiKey('');
      setSaved(true);
    } catch {
      setError(t('aiSettings.error.save'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 41,
      }}
      onClick={onClose}
    >
      <div
        className="ms-panel"
        style={{ padding: 16, width: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ marginTop: 0 }}>{t('aiSettings.title')}</h3>
        <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', marginTop: 0 }}>
          {t('aiSettings.description')}
        </p>
        {loading ? (
          <p style={{ fontSize: 12, color: 'var(--ms-text-muted)' }}>{t('common.loading')}</p>
        ) : (
          <form onSubmit={handleSave}>
            <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
              {t('aiSettings.providerLabel')}
            </label>
            <select
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as AiProvider)}
              style={selectStyle}
            >
              {AI_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {AI_PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>

            <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
              {t('aiSettings.apiKeyLabel')}{' '}
              {apiKeySet && <span>{t('aiSettings.apiKeySavedHint')}</span>}
            </label>
            <input
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              type="password"
              placeholder={apiKeySet ? '••••••••••••' : ''}
              style={inputStyle}
              autoComplete="off"
            />
            {apiKeySet && (
              <button
                type="button"
                onClick={handleClearKey}
                disabled={saving}
                style={{ marginBottom: 10 }}
              >
                {t('aiSettings.clearKey')}
              </button>
            )}

            <label style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
              {t('aiSettings.modelLabel')}
            </label>
            <select
              value={modelChoice}
              onChange={(e) => setModelChoice(e.target.value)}
              style={selectStyle}
            >
              {AI_PROVIDER_MODELS[provider].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value={CUSTOM_MODEL_OPTION}>{t('aiSettings.customModelOption')}</option>
            </select>
            {modelChoice === CUSTOM_MODEL_OPTION && (
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder={t('aiSettings.customModelPlaceholder')}
                style={inputStyle}
              />
            )}

            {error && (
              <p style={{ fontSize: 12, color: 'var(--ms-danger, #e05252)', margin: '0 0 8px' }}>
                {error}
              </p>
            )}
            {saved && !error && (
              <p style={{ fontSize: 12, color: 'var(--ms-text-muted)', margin: '0 0 8px' }}>
                {t('aiSettings.saved')}
              </p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" onClick={onClose}>
                {t('common.close')}
              </button>
              <button type="submit" disabled={saving}>
                {saving ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
