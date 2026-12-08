import { useUiStore } from '../../state/uiStore';

/**
 * Toast éphémère générique (Implémenté 12/09/2026), pour l'instant utilisé uniquement par
 * Ctrl+S (§5.15) : un message bienveillant rappelant que la sauvegarde est déjà en temps
 * réel (chaque modification part directement au serveur via Socket.io/REST — voir
 * useRealtimeProject), plutôt que de laisser le navigateur ouvrir sa boîte de dialogue
 * "Enregistrer la page" native. Disparaît de lui-même après quelques secondes
 * (`showToast`/`hideToast` dans `apps/web/src/state/uiStore.ts`).
 */
export function Toast() {
  const message = useUiStore((s) => s.toastMessage);
  if (!message) return null;
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 24,
        transform: 'translateX(-50%)',
        zIndex: 70,
        background: 'var(--ms-bg-panel-raised)',
        border: '1px solid var(--ms-border)',
        borderRadius: 6,
        padding: '10px 16px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)',
        fontSize: 13,
        color: 'var(--ms-text)',
        maxWidth: '90vw',
        textAlign: 'center',
      }}
    >
      {message}
    </div>
  );
}
