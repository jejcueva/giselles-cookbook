import type { Category, RecipeSummary } from "@/lib/types";

export type CategoryChip = Pick<Category, "id" | "name" | "emoji">;
export type RecipeSearchResult = { id: string; title: string; categoryName: string | null };

export function withCategories<T extends { categoryIds: readonly string[] }>(
  recipes: readonly T[],
  categories: readonly CategoryChip[],
): Array<T & { categories: CategoryChip[] }> {
  const byId = new Map(categories.map((category) => [category.id, category] as const));
  return recipes.map((recipe) => ({
    ...recipe,
    categories: [...new Set(recipe.categoryIds)].flatMap((id) => {
      const category = byId.get(id);
      return category ? [{ id: category.id, name: category.name, emoji: category.emoji }] : [];
    }),
  }));
}

export function pickByIds<T extends { id: string }>(items: readonly T[], ids: readonly string[], limit: number): T[] {
  const byId = new Map(items.map((item) => [item.id, item] as const));
  return [...new Set(ids)]
    .flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    })
    .slice(0, Math.max(0, limit));
}

export function searchRecipes(
  recipes: readonly Pick<RecipeSummary, "id" | "title" | "categoryIds">[],
  categories: readonly Pick<Category, "id" | "name">[],
  query: string,
  limit = 8,
): RecipeSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const names = new Map(categories.map((category) => [category.id, category.name] as const));
  return recipes
    .filter((recipe) => recipe.title.toLowerCase().includes(needle))
    .slice(0, Math.max(0, limit))
    .map((recipe) => ({
      id: recipe.id,
      title: recipe.title,
      categoryName: recipe.categoryIds.map((id) => names.get(id)).find((name) => name !== undefined) ?? null,
    }));
}
