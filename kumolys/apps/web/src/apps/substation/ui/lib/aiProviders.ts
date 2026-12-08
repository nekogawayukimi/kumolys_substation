import type { AiProvider } from '@kumolys/subtitle-core';

/** Libellés affichés du sélecteur de fournisseur (§5.16 "Traduction IA", AiSettingsModal). */
export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  openai: 'OpenAI',
  claude: 'Claude (Anthropic)',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  mistral: 'Mistral',
};

export const AI_PROVIDERS: AiProvider[] = ['openai', 'claude', 'deepseek', 'openrouter', 'mistral'];

/**
 * Modèles proposés par défaut, par fournisseur (relevé 14/09/2026) — liste indicative, un
 * domaine qui évolue vite : l'option « Autre… » du sélecteur (voir AiSettingsModal) permet de
 * saisir n'importe quel modèle plus récent non encore listé ici, sans attendre une mise à jour
 * du logiciel (sur demande : "on choisira parmi les modèles existant avec possibilité d'en
 * écrire un autre si un nouveau modèle est dispo"). Le premier de chaque liste est la
 * suggestion par défaut du sélecteur.
 */
export const AI_PROVIDER_MODELS: Record<AiProvider, string[]> = {
  openai: ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6-astra'],
  claude: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
  deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
  openrouter: ['openai/gpt-5.6-sol', 'anthropic/claude-sonnet-5', 'deepseek/deepseek-flash'],
  mistral: ['mistral-large-latest', 'mistral-small-latest'],
};

/** Valeur spéciale du `<select>` de modèle pour basculer vers un champ de saisie libre. */
export const CUSTOM_MODEL_OPTION = '__custom__';
