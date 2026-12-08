/** Découpe un champ acteur multi-acteurs ("acteur1;acteur2") en tokens propres, CASSE
 *  PRÉSERVÉE (contrairement à `parseActorTokens` de `@kumolys/subtitle-core`, qui met tout en
 *  minuscules pour la détection des jetons spéciaux sign/title/credits, §5.2 — ici il s'agit au
 *  contraire d'afficher et de proposer des noms d'acteurs tels que l'utilisateur les a saisis).
 *  Factorisé (28/09/2026) depuis `LineEditor.tsx` (`splitActors`, renommée `splitActorTokens`
 *  ici) pour être réutilisé aussi par `lib/categoryActors.ts`. */
export function splitActorTokens(value: string): string[] {
  return value
    .split(';')
    .map((t) => t.trim())
    .filter(Boolean);
}
