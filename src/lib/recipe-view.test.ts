import { describe, expect, it } from "vitest";
import { pickByIds, searchRecipes, withCategories } from "@/lib/recipe-view";
import type { Category, RecipeSummary } from "@/lib/types";

const dinner: Category = { id: "c-dinner", name: "Dinner", emoji: "🍝", createdAt: "2026-12-01T00:00:00.000Z" };
const dessert: Category = { id: "c-dessert", name: "Dessert", emoji: null, createdAt: "2026-12-02T00:00:00.000Z" };
const categories = [dinner, dessert];

const summary = (id: string, title: string, categoryIds: string[] = []): RecipeSummary => ({
  id, title, categoryIds, coverImage: null, isFavorite: false, createdAt: "2026-12-03T00:00:00.000Z",
});
const recipes = [
  summary("r1", "Tomato Soup", ["c-dinner"]),
  summary("r2", "Chocolate Cake", ["c-dessert", "c-dinner"]),
  summary("r3", "Plain Rice"),
  summary("r4", "Mystery Stew", ["c-gone", "c-dinner"]),
];

describe("withCategories", () => {
  it("adds id, name and emoji chips in recipe order", () => {
    const result = withCategories(recipes, categories);
    expect(result.map((recipe) => recipe.id)).toEqual(["r1", "r2", "r3", "r4"]);
    expect(result[0]).toEqual({ ...recipes[0], categories: [{ id: "c-dinner", name: "Dinner", emoji: "🍝" }] });
    expect(result[1].categories).toEqual([
      { id: "c-dessert", name: "Dessert", emoji: null },
      { id: "c-dinner", name: "Dinner", emoji: "🍝" },
    ]);
    expect(result[2].categories).toEqual([]);
  });

  it("skips category ids with no category and repeated ids", () => {
    expect(withCategories(recipes, categories)[3].categories).toEqual([{ id: "c-dinner", name: "Dinner", emoji: "🍝" }]);
    expect(withCategories([summary("r5", "Twice", ["c-dinner", "c-dinner"])], categories)[0].categories).toHaveLength(1);
    expect(withCategories(recipes, [])[0].categories).toEqual([]);
  });

  it("does not change its inputs", () => {
    const recipesBefore = structuredClone(recipes);
    const categoriesBefore = structuredClone(categories);
    const result = withCategories(recipes, categories);
    expect(recipes).toEqual(recipesBefore);
    expect(categories).toEqual(categoriesBefore);
    expect(result[0]).not.toBe(recipes[0]);
    expect(result[0].categories[0]).not.toBe(dinner);
    expect(recipes[0]).not.toHaveProperty("categories");
  });
});

describe("pickByIds", () => {
  it("returns the items in the order of the ids", () => {
    expect(pickByIds(recipes, ["r3", "r1", "r2"], 4).map((recipe) => recipe.id)).toEqual(["r3", "r1", "r2"]);
  });

  it("skips ids with no item and repeated ids", () => {
    expect(pickByIds(recipes, ["gone", "r2", "r2", "r1"], 4).map((recipe) => recipe.id)).toEqual(["r2", "r1"]);
    expect(pickByIds(recipes, [], 4)).toEqual([]);
    expect(pickByIds([], ["r1"], 4)).toEqual([]);
  });

  it("returns at most the limit, counted after missing ids are skipped", () => {
    expect(pickByIds(recipes, ["gone", "r4", "r3", "r2", "r1"], 2).map((recipe) => recipe.id)).toEqual(["r4", "r3"]);
    expect(pickByIds(recipes, ["r1", "r2"], 0)).toEqual([]);
    expect(pickByIds(recipes, ["r1", "r2"], -1)).toEqual([]);
  });
});

describe("searchRecipes", () => {
  it("matches the title without regard to case", () => {
    expect(searchRecipes(recipes, categories, "SOUP")).toEqual([{ id: "r1", title: "Tomato Soup", categoryName: "Dinner" }]);
    expect(searchRecipes(recipes, categories, "c").length).toBe(0);
    expect(searchRecipes(recipes, categories, "ce").map((result) => result.id)).toEqual(["r3"]);
  });

  it("returns nothing for a query under 2 characters", () => {
    expect(searchRecipes(recipes, categories, "")).toEqual([]);
    expect(searchRecipes(recipes, categories, "t")).toEqual([]);
    expect(searchRecipes(recipes, categories, " t ")).toEqual([]);
  });

  it("ignores spaces around the query and returns nothing when no title matches", () => {
    expect(searchRecipes(recipes, categories, "  cake ").map((result) => result.id)).toEqual(["r2"]);
    expect(searchRecipes(recipes, categories, "pizza")).toEqual([]);
  });

  it("reports the first known category name, or null", () => {
    expect(searchRecipes(recipes, categories, "cake")[0].categoryName).toBe("Dessert");
    expect(searchRecipes(recipes, categories, "rice")[0].categoryName).toBeNull();
    expect(searchRecipes(recipes, categories, "stew")[0].categoryName).toBe("Dinner");
    expect(searchRecipes(recipes, [], "soup")[0].categoryName).toBeNull();
  });

  it("returns at most 8 results by default, in list order, and respects a given limit", () => {
    const many = Array.from({ length: 12 }, (_, index) => summary(`s${index}`, `Soup ${index}`));
    expect(searchRecipes(many, categories, "soup").map((result) => result.id)).toEqual(["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
    expect(searchRecipes(many, categories, "soup", 3)).toHaveLength(3);
    expect(searchRecipes(many, categories, "soup", 0)).toEqual([]);
  });
});
