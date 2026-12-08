import { apiFetch } from './http';
import type { SubtitleProject } from '@kumolys/subtitle-core';
import { splitActorTokens } from './actorTokens';

interface ProjectCategoriesPrefs {
  categories: { id: string; name: string }[];
  assignments: Record<string, string>;
}

async function fetchPrefs(): Promise<{ projectCategories?: Partial<ProjectCategoriesPrefs> }> {
  try {
    const res = await apiFetch('/api/preferences');
    if (!res.ok) return {};
    return (await res.json()) as { projectCategories?: Partial<ProjectCategoriesPrefs> };
  } catch {
    // Pas d'utilisateur connecté (accès par lien seul, §5.1), ou requête échouée : aucun acteur
    // de catégorie à proposer, comportement inchangé (repli sur les acteurs du fichier seul).
    return {};
  }
}

/**
 * Acteurs déjà utilisés dans les AUTRES projets rangés dans la MÊME catégorie que ce projet
 * (§9, Ajouté 28/09/2026, sur demande : « pouvoir réutiliser les acteurs des séries qu'on a mis
 * dans la même catégorie de projet de son compte »). Catégories définies dans `HomePage.tsx`
 * (clé `projectCategories` du blob `users.preferences`) — PAS une notion serveur (aucune
 * nouvelle table), un simple rangement personnel de « Mes projets » propre à ce compte,
 * indifféremment propriétaire ou simple collaborateur d'un projet (les catégories ne distinguent
 * déjà pas les deux, voir HomePage.tsx) : ce module suit donc exactement la même règle plutôt que
 * d'en inventer une nouvelle. Renvoie un tableau vide, sans requête supplémentaire, si ce projet
 * n'est rangé dans aucune catégorie ou si aucun autre projet ne partage la sienne.
 *
 * Chaque projet sœur est relu intégralement via `GET /api/projects/:shareToken` — route déjà
 * publique par jeton de partage (voir `apps/server/src/routes/projects.ts`), donc aucune
 * nouvelle route serveur nécessaire pour cette fonctionnalité. Acceptable pour la taille
 * habituelle d'une catégorie (quelques épisodes d'une même série), mais reste un aller-retour
 * réseau complet par projet plutôt qu'un point d'entrée dédié ne renvoyant que les acteurs — à
 * revoir si une catégorie venait à contenir un très grand nombre de projets.
 */
export async function fetchCategoryActors(shareToken: string): Promise<string[]> {
  const prefs = await fetchPrefs();
  const cats = prefs.projectCategories;
  const categoryId = cats?.assignments?.[shareToken];
  if (!cats?.assignments || !categoryId) return [];
  const siblingTokens = Object.entries(cats.assignments)
    .filter(([token, id]) => id === categoryId && token !== shareToken)
    .map(([token]) => token);
  if (siblingTokens.length === 0) return [];

  const perProjectActors = await Promise.all(
    siblingTokens.map(async (token) => {
      try {
        const res = await apiFetch(`/api/projects/${token}`);
        if (!res.ok) return [];
        const project = (await res.json()) as SubtitleProject;
        const set = new Set<string>();
        for (const line of project.lines) {
          for (const actorToken of splitActorTokens(line.actor)) set.add(actorToken);
        }
        return Array.from(set);
      } catch {
        // Un projet sœur inaccessible (supprimé depuis, erreur réseau ponctuelle...) ne doit
        // pas empêcher de proposer les acteurs des autres — simplement ignoré.
        return [];
      }
    }),
  );
  return Array.from(new Set(perProjectActors.flat())).sort((a, b) => a.localeCompare(b, 'fr'));
}
