import { describe, expect, it } from "vitest";
import { recipeCreateSchema, recipePatchSchema } from "@/lib/api-schemas";
import {
  describePatchProblem, describeProblem, fromAiRecipe, fromRecipe, normalizeCoverUrl, toCreateInput, toPatch,
  type RecipeFormValues,
} from "@/lib/recipe-form";
import type { CreateRecipeInput, Ingredient, Recipe } from "@/lib/types";

const categoryId = "11111111-1111-4111-8111-111111111111";
const otherCategoryId = "22222222-2222-4222-8222-222222222222";
const coverKey = "covers/33333333-3333-4333-8333-333333333333.jpg";

const emptyForm: RecipeFormValues = {
  title: "", notes: "", sourceUrl: "", cookTime: "", prepTime: "", servings: "",
  calories: "", protein: "", carbs: "", fat: "",
  ingredients: [{ name: "", amount: "", unit: "" }], instructions: [""], categoryId: "",
};
const form = (overrides: Partial<RecipeFormValues> = {}): RecipeFormValues => ({ ...emptyForm, title: "Soup", ...overrides });

const emptyInput: CreateRecipeInput = {
  title: "Soup", ingredients: [], instructions: [], notes: null, sourceUrl: null,
  cookTime: null, prepTime: null, servings: null, calories: null, protein: null, carbs: null, fat: null,
  isFavorite: false, categoryIds: [], tags: [], photos: [], coverImage: null,
};

const recipe: Recipe = {
  id: "44444444-4444-4444-8444-444444444444", title: "Soup",
  ingredients: [{ name: "Water", amount: "2", unit: "cups" }, { name: "Salt", amount: "", unit: "" }],
  instructions: [{ stepNumber: 1, text: "Boil" }, { stepNumber: 2, text: "Serve" }],
  notes: "Good cold", sourceUrl: "https://blog.example/soup",
  cookTime: 20, prepTime: 0, servings: 4, calories: 250, protein: 12.5, carbs: 30.25, fat: 0,
  isFavorite: true, categoryIds: [categoryId, otherCategoryId], tags: ["easy"],
  photos: [{ key: "photos/a/b.jpg", sortOrder: 0 }],
  coverImage: "https://cdn.example/covers/33333333-3333-4333-8333-333333333333.jpg",
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-02T00:00:00.000Z",
};

describe("toCreateInput", () => {
  it("builds a complete input from an empty form with a title", () => {
    const input = toCreateInput(form(), { kind: "none" });
    expect(input).toEqual(emptyInput);
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("maps every field of a full form", () => {
    const input = toCreateInput(form({
      title: "  Tomato Soup  ", notes: "  Family favorite  ", sourceUrl: " https://blog.example/soup ",
      cookTime: "30", prepTime: "10", servings: "4", calories: "250", protein: "12.5", carbs: "30.25", fat: "8",
      ingredients: [{ name: "Tomatoes", amount: "4", unit: "whole" }, { name: "Salt", amount: "", unit: "" }],
      instructions: ["Chop", "Simmer"], categoryId,
    }), { kind: "key", key: coverKey });
    expect(input).toEqual({
      title: "Tomato Soup", notes: "Family favorite", sourceUrl: "https://blog.example/soup",
      cookTime: 30, prepTime: 10, servings: 4, calories: 250, protein: 12.5, carbs: 30.25, fat: 8,
      ingredients: [{ name: "Tomatoes", amount: "4", unit: "whole" }, { name: "Salt", amount: "", unit: "" }],
      instructions: [{ stepNumber: 1, text: "Chop" }, { stepNumber: 2, text: "Simmer" }],
      isFavorite: false, categoryIds: [categoryId], tags: [], photos: [], coverImage: coverKey,
    });
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("reduces scraped ingredients to name, amount and unit strings", () => {
    const scraped = [
      { name: " Flour ", amount: null, unit: undefined, note: "sifted", id: 7 },
      { name: "Eggs", amount: 2, unit: "large", optional: false },
      "Butter",
      { amount: "1", unit: "cup" },
      { name: null, amount: "1", unit: "cup" },
      null,
    ] as unknown as Ingredient[];
    const input = toCreateInput(form({ ingredients: scraped }), { kind: "none" });
    expect(input.ingredients).toEqual([
      { name: "Flour", amount: "", unit: "" },
      { name: "Eggs", amount: "2", unit: "large" },
      { name: "Butter", amount: "", unit: "" },
    ]);
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("drops blank rows and numbers the remaining steps from 1", () => {
    const input = toCreateInput(form({
      ingredients: [{ name: "  ", amount: "1", unit: "cup" }, { name: "Rice", amount: "1", unit: "cup" }, { name: "", amount: "", unit: "" }],
      instructions: ["", "  Rinse  ", "   ", "Cook"],
    }), { kind: "none" });
    expect(input.ingredients).toEqual([{ name: "Rice", amount: "1", unit: "cup" }]);
    expect(input.instructions).toEqual([{ stepNumber: 1, text: "Rinse" }, { stepNumber: 2, text: "Cook" }]);
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("accepts steps given as objects and skips steps with no text", () => {
    const steps = [{ stepNumber: 4, text: "Mix" }, { text: 5 }, 42, null, "Bake"] as unknown as string[];
    expect(toCreateInput(form({ instructions: steps }), { kind: "none" }).instructions).toEqual([
      { stepNumber: 1, text: "Mix" }, { stepNumber: 2, text: "5" }, { stepNumber: 3, text: "42" }, { stepNumber: 4, text: "Bake" },
    ]);
  });

  it("turns blank notes and a blank source URL into null", () => {
    expect(toCreateInput(form({ notes: "   ", sourceUrl: "  " }), { kind: "none" })).toMatchObject({ notes: null, sourceUrl: null });
  });

  it.each(["", "   ", "abc", "-1", "Infinity", "NaN"])("turns the number %j into null in every number field", (value) => {
    const input = toCreateInput(form({
      cookTime: value, prepTime: value, servings: value, calories: value, protein: value, carbs: value, fat: value,
    }), { kind: "none" });
    expect(input).toEqual(emptyInput);
  });

  it("turns servings below 1 into null but keeps zero elsewhere", () => {
    const input = toCreateInput(form({
      cookTime: "0", prepTime: "0", servings: "0", calories: "0", protein: "0", carbs: "0", fat: "0",
    }), { kind: "none" });
    expect(input).toMatchObject({ cookTime: 0, prepTime: 0, servings: null, calories: 0, protein: 0, carbs: 0, fat: 0 });
    expect(toCreateInput(form({ servings: "0.9" }), { kind: "none" }).servings).toBeNull();
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("keeps decimals in the macros and whole numbers in times, servings and calories", () => {
    const input = toCreateInput(form({
      cookTime: "12.7", prepTime: "5.2", servings: "2.9", calories: "250.6", protein: "12.5", carbs: "30.25", fat: "0.1",
    }), { kind: "none" });
    expect(input).toMatchObject({ cookTime: 12, prepTime: 5, servings: 2, calories: 250, protein: 12.5, carbs: 30.25, fat: 0.1 });
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("maps each cover choice", () => {
    expect(toCreateInput(form(), { kind: "none" }).coverImage).toBeNull();
    expect(toCreateInput(form(), { kind: "key", key: coverKey }).coverImage).toBe(coverKey);
    expect(toCreateInput(form(), { kind: "url", url: "http://blog.example/a.jpg" }).coverImage).toBe("https://blog.example/a.jpg");
    expect(toCreateInput(form(), { kind: "url", url: "data:image/png;base64,AAAA" }).coverImage).toBeNull();
  });
});

describe("normalizeCoverUrl", () => {
  it("keeps https URLs", () => {
    expect(normalizeCoverUrl("https://blog.example/a.jpg?w=640")).toBe("https://blog.example/a.jpg?w=640");
    expect(normalizeCoverUrl("  https://blog.example/a.jpg ")).toBe("https://blog.example/a.jpg");
  });

  it("upgrades http URLs to https", () => {
    expect(normalizeCoverUrl("http://blog.example/a.jpg")).toBe("https://blog.example/a.jpg");
    expect(normalizeCoverUrl("HTTP://blog.example/a.jpg")).toBe("https://blog.example/a.jpg");
  });

  it("returns the URL as the browser parses it", () => {
    expect(normalizeCoverUrl("https://Blog.Example/my soup.jpg")).toBe("https://blog.example/my%20soup.jpg");
    expect(normalizeCoverUrl("https://blog.example/a\n.jpg")).toBe("https://blog.example/a.jpg");
    expect(normalizeCoverUrl(`https://blog.example/${" ".repeat(700)}a.jpg`)).toBeNull();
  });

  it.each([
    "data:image/png;base64,AAAA", "/images/a.jpg", "images/a.jpg", "//cdn.example/a.jpg", "blob:https://app.example/1",
    "ftp://blog.example/a.jpg", "javascript:alert(1)", "https://", "https://bad host/a.jpg", "", "   ",
    `https://blog.example/${"a".repeat(2048)}`, null, undefined,
  ])("returns null for %j", (value) => {
    expect(normalizeCoverUrl(value)).toBeNull();
  });

  it.each(["https://blog.example/a b.jpg", "http://blog.example/a.jpg", "https://blog.example"])(
    "returns a value the API accepts for %j",
    (value) => {
      expect(recipePatchSchema.safeParse({ coverImage: normalizeCoverUrl(value) }).success).toBe(true);
    },
  );
});

describe("toPatch", () => {
  const loaded = { categoryIds: [categoryId, otherCategoryId] };

  it("sends the fields the edit form shows and nothing else", () => {
    const patch = toPatch(form({ categoryId, instructions: ["Boil"] }), { kind: "keep" }, loaded);
    expect(Object.keys(patch).sort()).toEqual([
      "calories", "carbs", "cookTime", "fat", "ingredients", "instructions", "notes",
      "prepTime", "protein", "servings", "sourceUrl", "title",
    ]);
    expect(patch).toMatchObject({ title: "Soup", instructions: [{ stepNumber: 1, text: "Boil" }] });
    expect(recipePatchSchema.safeParse(patch).success).toBe(true);
  });

  it.each([
    [{ kind: "keep" }], [{ kind: "none" }], [{ kind: "key", key: coverKey }], [{ kind: "url", url: "https://blog.example/a.jpg" }],
  ] as const)("never sends tags, photos or isFavorite with cover %j", (cover) => {
    const patch = toPatch(form({ categoryId: otherCategoryId }), cover, loaded);
    expect(patch).not.toHaveProperty("tags");
    expect(patch).not.toHaveProperty("photos");
    expect(patch).not.toHaveProperty("isFavorite");
  });

  it("omits coverImage only when the cover is kept", () => {
    expect(toPatch(form({ categoryId }), { kind: "keep" }, loaded)).not.toHaveProperty("coverImage");
    expect(toPatch(form({ categoryId }), { kind: "none" }, loaded)).toHaveProperty("coverImage", null);
    expect(toPatch(form({ categoryId }), { kind: "key", key: coverKey }, loaded)).toHaveProperty("coverImage", coverKey);
    expect(toPatch(form({ categoryId }), { kind: "url", url: "http://blog.example/a.jpg" }, loaded))
      .toHaveProperty("coverImage", "https://blog.example/a.jpg");
  });

  it("omits categoryIds while the dropdown still shows the loaded first category", () => {
    expect(toPatch(form({ categoryId }), { kind: "keep" }, loaded)).not.toHaveProperty("categoryIds");
    expect(toPatch(form({ categoryId: "" }), { kind: "keep" }, { categoryIds: [] })).not.toHaveProperty("categoryIds");
  });

  it("sends categoryIds when the dropdown changed", () => {
    expect(toPatch(form({ categoryId: otherCategoryId }), { kind: "keep" }, loaded).categoryIds).toEqual([otherCategoryId]);
    expect(toPatch(form({ categoryId: "" }), { kind: "keep" }, loaded).categoryIds).toEqual([]);
    expect(toPatch(form({ categoryId }), { kind: "keep" }, { categoryIds: [] }).categoryIds).toEqual([categoryId]);
  });
});

describe("fromRecipe", () => {
  it("fills the form from a recipe", () => {
    expect(fromRecipe(recipe)).toEqual({
      title: "Soup", notes: "Good cold", sourceUrl: "https://blog.example/soup",
      cookTime: "20", prepTime: "0", servings: "4", calories: "250", protein: "12.5", carbs: "30.25", fat: "0",
      ingredients: [{ name: "Water", amount: "2", unit: "cups" }, { name: "Salt", amount: "", unit: "" }],
      instructions: ["Boil", "Serve"], categoryId,
    });
  });

  it("gives one blank row for empty lists and blank text for null fields", () => {
    const bare: Recipe = { ...recipe, ...emptyInput };
    expect(fromRecipe(bare)).toEqual(form());
  });

  it("does not hand out the recipe's own ingredient objects", () => {
    expect(fromRecipe(recipe).ingredients[0]).not.toBe(recipe.ingredients[0]);
  });

  it.each([
    ["a full recipe", recipe],
    ["a bare recipe", { ...recipe, ...emptyInput }],
  ])("round-trips %s through toPatch with no edits", (_label, loaded) => {
    const patch = toPatch(fromRecipe(loaded), { kind: "keep" }, loaded);
    expect({ ...loaded, ...patch }).toEqual(loaded);
    expect(recipePatchSchema.safeParse(patch).success).toBe(true);
  });
});

describe("fromAiRecipe", () => {
  const block = {
    title: "Recipe Name", ingredients: [{ name: "ingredient", amount: "1", unit: "cup" }],
    instructions: ["Step 1 text", "Step 2 text"],
    cookTime: null, prepTime: null, servings: null, calories: null, protein: null, carbs: null, fat: null,
  };

  it("accepts the block shape the chat route asks for", () => {
    const input = fromAiRecipe(JSON.parse(JSON.stringify(block)));
    expect(input).toEqual({
      ...emptyInput, title: "Recipe Name", ingredients: [{ name: "ingredient", amount: "1", unit: "cup" }],
      instructions: [{ stepNumber: 1, text: "Step 1 text" }, { stepNumber: 2, text: "Step 2 text" }],
    });
    expect(recipeCreateSchema.safeParse(input).success).toBe(true);
  });

  it("coerces string numbers and plain numbers", () => {
    const input = fromAiRecipe({
      ...block, cookTime: "30", prepTime: 15, servings: "4", calories: "350 kcal", protein: "22.5", carbs: 40.5, fat: "-3",
    });
    expect(input).toMatchObject({ cookTime: 30, prepTime: 15, servings: 4, calories: 350, protein: 22.5, carbs: 40.5, fat: null });
  });

  it("cleans loose ingredients and ignores fields the recipe block does not carry", () => {
    const input = fromAiRecipe({
      ...block, title: "  Stew ", notes: "From the AI", sourceUrl: "not a url", isFavorite: true, tags: ["x"],
      ingredients: [{ name: "Beef", amount: 1, unit: null, optional: true }, { name: " " }, "Carrots"],
      instructions: ["", { text: "Brown the beef" }, "Simmer"],
    });
    expect(input).toEqual({
      ...emptyInput, title: "Stew",
      ingredients: [{ name: "Beef", amount: "1", unit: "" }, { name: "Carrots", amount: "", unit: "" }],
      instructions: [{ stepNumber: 1, text: "Brown the beef" }, { stepNumber: 2, text: "Simmer" }],
    });
  });

  it.each([
    ["no title", { ...block, title: undefined }],
    ["a blank title", { ...block, title: "   " }],
    ["a title that is not text", { ...block, title: { text: "Soup" } }],
    ["ingredients that are not a list", { ...block, ingredients: "flour, eggs" }],
    ["instructions that are not a list", { ...block, instructions: { 1: "Mix" } }],
    ["missing lists", { title: "Soup" }],
    ["a title the API would refuse", { ...block, title: "a".repeat(201) }],
    ["null", null],
    ["a string", "Soup"],
    ["an array", [block]],
  ])("returns null for %s", (_label, raw) => {
    expect(fromAiRecipe(raw)).toBeNull();
  });
});

describe("describeProblem", () => {
  const valid = toCreateInput(form({ instructions: ["Boil", "Stir", "Serve"], ingredients: [{ name: "Water", amount: "1", unit: "cup" }] }), { kind: "none" });

  it("returns null for valid input", () => {
    expect(describeProblem(valid)).toBeNull();
    expect(describeProblem(emptyInput)).toBeNull();
  });

  it("names the step that is too long", () => {
    const input = toCreateInput(form({ instructions: ["Boil", "Stir", "a".repeat(2001)] }), { kind: "none" });
    expect(describeProblem(input)).toBe("Step 3 is too long");
  });

  it("names an over-long title", () => {
    expect(describeProblem({ ...valid, title: "a".repeat(201) })).toBe("The title is too long");
  });

  it("names a source URL that is not http or https", () => {
    const message = "The source URL must start with http:// or https://";
    expect(describeProblem(toCreateInput(form({ sourceUrl: "blog.example/soup" }), { kind: "none" }))).toBe(message);
    expect(describeProblem({ ...valid, sourceUrl: "ftp://blog.example/soup" })).toBe(message);
  });

  it.each([
    [{ title: "" }, "The title is missing"],
    [{ sourceUrl: `https://blog.example/${"a".repeat(2048)}` }, "The source URL is too long"],
    [{ notes: "a".repeat(20001) }, "The notes are too long"],
    [{ ingredients: [{ name: "a".repeat(201), amount: "", unit: "" }] }, "Ingredient 1 is too long"],
    [{ ingredients: [{ name: "Water", amount: "", unit: "" }, { name: "Salt", amount: "a".repeat(81), unit: "" }] }, "The amount of ingredient 2 is too long"],
    [{ ingredients: [{ name: "Salt", amount: "", unit: "a".repeat(81) }] }, "The unit of ingredient 1 is too long"],
    [{ ingredients: Array.from({ length: 101 }, () => ({ name: "Salt", amount: "", unit: "" })) }, "The ingredient list is too long"],
    [{ instructions: Array.from({ length: 101 }, (_, index) => ({ stepNumber: index + 1, text: "Stir" })) }, "The step list is too long"],
    [{ cookTime: -1 }, "The cook time is not valid"],
    [{ servings: 1.5 }, "The number of servings is not valid"],
    [{ coverImage: "http://blog.example/a.jpg" }, "The cover photo is not valid"],
    [{ categoryIds: ["not-a-uuid"] }, "The category is not valid"],
    [{ unexpected: true }, "The recipe is not valid"],
  ])("describes %j as %j", (change, message) => {
    expect(describeProblem({ ...valid, ...change } as CreateRecipeInput)).toBe(message);
  });

  it("reports the first problem when there are several", () => {
    expect(describeProblem({ ...valid, title: "a".repeat(201), notes: "a".repeat(20001) })).toBe("The title is too long");
  });
});

describe("describePatchProblem", () => {
  it("returns null for a valid patch that leaves fields out", () => {
    expect(describePatchProblem(toPatch(fromRecipe(recipe), { kind: "keep" }, recipe))).toBeNull();
    expect(describePatchProblem({ notes: null })).toBeNull();
  });

  it("describes a problem in a patch the same way", () => {
    const patch = toPatch(form({ instructions: ["Boil", "a".repeat(2001)] }), { kind: "keep" }, recipe);
    expect(describePatchProblem(patch)).toBe("Step 2 is too long");
    expect(describePatchProblem({})).toBe("The recipe is not valid");
  });
});
