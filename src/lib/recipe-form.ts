import type { ZodType } from "zod";
import { recipeCreateSchema, recipePatchSchema } from "@/lib/api-schemas";
import type { CreateRecipeInput, Ingredient, InstructionStep, Recipe, RecipePatch } from "@/lib/types";

export type RecipeFormValues = {
  title: string;
  notes: string;
  sourceUrl: string;
  cookTime: string;
  prepTime: string;
  servings: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  ingredients: Ingredient[];
  instructions: string[];
  categoryId: string;
};

export type NewCover =
  | { kind: "none" }
  | { kind: "key"; key: string }
  | { kind: "url"; url: string };
export type CoverChoice = NewCover | { kind: "keep" };

type EditableFields = Pick<CreateRecipeInput,
  "title" | "ingredients" | "instructions" | "notes" | "sourceUrl" | "cookTime" | "prepTime" | "servings"
  | "calories" | "protein" | "carbs" | "fat"
>;
type RawFields = {
  [K in keyof EditableFields]: K extends "ingredients" | "instructions" ? readonly unknown[] : unknown;
};

const MAX_URL_LENGTH = 2048;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toText(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

function textOrNull(value: unknown): string | null {
  return toText(value).trim() || null;
}

function toAmount(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number.parseFloat(toText(value));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

// Times, servings and calories are whole numbers: their inputs step by 1 and the pages always parsed them as integers.
function toWhole(value: unknown, minimum = 0): number | null {
  const amount = toAmount(value);
  if (amount === null) return null;
  const whole = Math.trunc(amount);
  return whole >= minimum ? whole : null;
}

function cleanIngredients(rows: readonly unknown[]): Ingredient[] {
  return rows.flatMap((row) => {
    const source = typeof row === "string" ? { name: row } : row;
    if (!isRecord(source)) return [];
    const name = toText(source.name).trim();
    return name ? [{ name, amount: toText(source.amount), unit: toText(source.unit) }] : [];
  });
}

function cleanSteps(rows: readonly unknown[]): InstructionStep[] {
  return rows
    .map((row) => toText(isRecord(row) ? row.text : row).trim())
    .filter(Boolean)
    .map((text, index) => ({ stepNumber: index + 1, text }));
}

function cleanFields(raw: RawFields): EditableFields {
  return {
    title: toText(raw.title).trim(),
    ingredients: cleanIngredients(raw.ingredients),
    instructions: cleanSteps(raw.instructions),
    notes: textOrNull(raw.notes),
    sourceUrl: textOrNull(raw.sourceUrl),
    cookTime: toWhole(raw.cookTime),
    prepTime: toWhole(raw.prepTime),
    servings: toWhole(raw.servings, 1),
    calories: toWhole(raw.calories),
    protein: toAmount(raw.protein),
    carbs: toAmount(raw.carbs),
    fat: toAmount(raw.fat),
  };
}

export function normalizeCoverUrl(url: string | null | undefined): string | null {
  const candidate = (url ?? "").trim().replace(/^http:\/\//i, "https://");
  if (!/^https:\/\//i.test(candidate)) return null;
  try {
    const { href } = new URL(candidate);
    return href.length <= MAX_URL_LENGTH ? href : null;
  } catch {
    return null;
  }
}

function coverValue(cover: NewCover): string | null {
  if (cover.kind === "key") return cover.key;
  return cover.kind === "url" ? normalizeCoverUrl(cover.url) : null;
}

function categoryIdsFor(categoryId: string): string[] {
  return categoryId ? [categoryId] : [];
}

export function toCreateInput(values: RecipeFormValues, cover: NewCover): CreateRecipeInput {
  return {
    ...cleanFields(values),
    isFavorite: false,
    categoryIds: categoryIdsFor(values.categoryId),
    tags: [],
    photos: [],
    coverImage: coverValue(cover),
  };
}

export function toPatch(values: RecipeFormValues, cover: CoverChoice, loaded: Pick<Recipe, "categoryIds">): RecipePatch {
  // The form shows one category. Sending categoryIds only on a change keeps a recipe's other categories.
  const categoryChanged = values.categoryId !== (loaded.categoryIds[0] ?? "");
  return {
    ...cleanFields(values),
    ...(categoryChanged ? { categoryIds: categoryIdsFor(values.categoryId) } : {}),
    ...(cover.kind === "keep" ? {} : { coverImage: coverValue(cover) }),
  };
}

function numberText(value: number | null): string {
  return value === null ? "" : String(value);
}

export function fromRecipe(recipe: Recipe): RecipeFormValues {
  return {
    title: recipe.title,
    notes: recipe.notes ?? "",
    sourceUrl: recipe.sourceUrl ?? "",
    cookTime: numberText(recipe.cookTime),
    prepTime: numberText(recipe.prepTime),
    servings: numberText(recipe.servings),
    calories: numberText(recipe.calories),
    protein: numberText(recipe.protein),
    carbs: numberText(recipe.carbs),
    fat: numberText(recipe.fat),
    ingredients: recipe.ingredients.length
      ? recipe.ingredients.map(({ name, amount, unit }) => ({ name, amount, unit }))
      : [{ name: "", amount: "", unit: "" }],
    instructions: recipe.instructions.length ? recipe.instructions.map((step) => step.text) : [""],
    categoryId: recipe.categoryIds[0] ?? "",
  };
}

export function fromAiRecipe(raw: unknown): CreateRecipeInput | null {
  if (!isRecord(raw) || !Array.isArray(raw.ingredients) || !Array.isArray(raw.instructions)) return null;
  const input: CreateRecipeInput = {
    ...cleanFields({
      title: raw.title, ingredients: raw.ingredients, instructions: raw.instructions, notes: null, sourceUrl: null,
      cookTime: raw.cookTime, prepTime: raw.prepTime, servings: raw.servings,
      calories: raw.calories, protein: raw.protein, carbs: raw.carbs, fat: raw.fat,
    }),
    isFavorite: false,
    categoryIds: [],
    tags: [],
    photos: [],
    coverImage: null,
  };
  return recipeCreateSchema.safeParse(input).success ? input : null;
}

type Problem = { readonly code?: string; readonly origin?: string; readonly path: readonly PropertyKey[] };

const SUBJECTS = new Map([
  ["title", "The title is"],
  ["ingredients", "The ingredient list is"],
  ["instructions", "The step list is"],
  ["notes", "The notes are"],
  ["sourceUrl", "The source URL is"],
  ["cookTime", "The cook time is"],
  ["prepTime", "The prep time is"],
  ["servings", "The number of servings is"],
  ["calories", "The calories value is"],
  ["protein", "The protein value is"],
  ["carbs", "The carbs value is"],
  ["fat", "The fat value is"],
  ["categoryIds", "The category is"],
  ["coverImage", "The cover photo is"],
]);

function subjectOf([field, index, part]: readonly PropertyKey[]): string {
  if (typeof index === "number" && field === "instructions") return `Step ${index + 1} is`;
  if (typeof index === "number" && field === "ingredients") {
    return part === "amount" || part === "unit" ? `The ${part} of ingredient ${index + 1} is` : `Ingredient ${index + 1} is`;
  }
  return SUBJECTS.get(String(field)) ?? "The recipe is";
}

function explain(problem: Problem): string {
  const subject = subjectOf(problem.path);
  if (problem.code === "too_big") return `${subject} too long`;
  if (problem.code === "too_small" && problem.origin === "string") return `${subject} missing`;
  if (problem.code === "invalid_format" && problem.path[0] === "sourceUrl") {
    return "The source URL must start with http:// or https://";
  }
  return `${subject} not valid`;
}

function firstProblem(schema: ZodType<unknown>, input: unknown): string | null {
  const result = schema.safeParse(input);
  return result.success ? null : explain(result.error.issues[0]);
}

// The routes answer every validation failure with "Invalid request", so the forms run the same schemas first.
export function describeProblem(input: CreateRecipeInput): string | null {
  return firstProblem(recipeCreateSchema, input);
}

export function describePatchProblem(patch: RecipePatch): string | null {
  return firstProblem(recipePatchSchema, patch);
}
