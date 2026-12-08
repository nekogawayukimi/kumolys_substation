/**
 * Retire les tags de mise en forme ASS ({...}) d'un texte de ligne pour un affichage
 * brut (aperçu vidéo, avant l'intégration d'un rendu ASS fidèle — voir §5.3/§5.10).
 * Convertit les retours à la ligne ASS (\N forcé, \n conditionnel) en vrais retours à la ligne.
 */
export function stripAssTags(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n');
}
