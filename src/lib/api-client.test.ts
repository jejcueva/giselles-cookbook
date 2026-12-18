import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { api, ApiError } from "@/lib/api-client";
import type { Category, CreateRecipeInput, Recipe, RecipeSummary, SharedRecipe } from "@/lib/types";

const id = "11111111-1111-4111-8111-111111111111";
const oddId = "a/b c?d#e";
const encodedOddId = "a%2Fb%20c%3Fd%23e";
const recipeInput: CreateRecipeInput = {
  title: "Soup", ingredients: [{ name: "Water", amount: "1", unit: "cup" }], instructions: [{ stepNumber: 1, text: "Boil" }],
  notes: null, sourceUrl: null, cookTime: 10, prepTime: null, servings: 2, calories: null, protein: null, carbs: null, fat: null,
  isFavorite: false, categoryIds: [id], tags: [], photos: [], coverImage: null,
};

const fetchMock = vi.fn<typeof fetch>();
function jsonReply(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}
function lastRequest(): { url: unknown; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
  return { url, init: init ?? {} };
}
async function failure(run: () => Promise<unknown>): Promise<ApiError> {
  const error = await run().then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => jsonReply(200, { ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); });

type Call = { name: string; run: () => Promise<unknown>; method: string; path: string; body?: unknown };
const calls: Call[] = [
  { name: "recipes.list", run: () => api.recipes.list(), method: "GET", path: "/api/recipes" },
  { name: "recipes.get", run: () => api.recipes.get(oddId), method: "GET", path: `/api/recipes/${encodedOddId}` },
  { name: "recipes.create", run: () => api.recipes.create(recipeInput), method: "POST", path: "/api/recipes", body: recipeInput },
  { name: "recipes.update", run: () => api.recipes.update(oddId, { title: "Stew" }), method: "PATCH", path: `/api/recipes/${encodedOddId}`, body: { title: "Stew" } },
  { name: "recipes.remove", run: () => api.recipes.remove(oddId), method: "DELETE", path: `/api/recipes/${encodedOddId}` },
  { name: "recipes.setFavorite", run: () => api.recipes.setFavorite(oddId, true), method: "POST", path: `/api/recipes/${encodedOddId}/favorite`, body: { value: true } },
  { name: "categories.list", run: () => api.categories.list(), method: "GET", path: "/api/categories" },
  { name: "categories.get", run: () => api.categories.get(oddId), method: "GET", path: `/api/categories/${encodedOddId}` },
  { name: "categories.create", run: () => api.categories.create({ name: "Soups", emoji: null }), method: "POST", path: "/api/categories", body: { name: "Soups", emoji: null } },
  { name: "categories.update", run: () => api.categories.update(oddId, { emoji: null }), method: "PATCH", path: `/api/categories/${encodedOddId}`, body: { emoji: null } },
  { name: "categories.remove", run: () => api.categories.remove(oddId), method: "DELETE", path: `/api/categories/${encodedOddId}` },
  { name: "uploads.presign", run: () => api.uploads.presign({ name: "a.png", type: "image/png", size: 123 }), method: "POST", path: "/api/uploads/presign", body: { fileName: "a.png", contentType: "image/png", size: 123 } },
  { name: "share.get", run: () => api.share.get(oddId), method: "GET", path: `/api/share/${encodedOddId}` },
];

describe("requests", () => {
  it("covers all 13 client methods", () => {
    expect(calls).toHaveLength(13);
    const methods = Object.values(api).flatMap((group) => Object.keys(group));
    expect(methods).toHaveLength(13);
  });

  it.each(calls)("$name sends $method $path", async ({ run, method, path, body }) => {
    await expect(run()).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { url, init } = lastRequest();
    expect(url).toBe(path);
    expect(init.method).toBe(method);
    expect(init.cache).toBe("no-store");
    if (body === undefined) {
      expect(init.body).toBeUndefined();
      expect(init.headers).toBeUndefined();
    } else {
      expect(JSON.parse(init.body as string)).toEqual(body);
      expect(init.headers).toEqual({ "Content-Type": "application/json" });
    }
  });

  it.each(calls)("$name sets no Origin header and leaves credentials at the same-origin default", async ({ run }) => {
    await run();
    const { init } = lastRequest();
    expect(new Headers(init.headers).has("origin")).toBe(false);
    expect(init.credentials).toBeUndefined();
    expect(init.mode).toBeUndefined();
  });

  it("sends only the three presign fields, renamed for the route", async () => {
    const file = { name: "photo.jpg", type: "image/jpeg", size: 5, lastModified: 1, webkitRelativePath: "x" };
    await api.uploads.presign(file);
    expect(JSON.parse(lastRequest().init.body as string)).toEqual({ fileName: "photo.jpg", contentType: "image/jpeg", size: 5 });
  });
});

describe("recipes.list filters", () => {
  it.each([
    [undefined, "/api/recipes"],
    [{}, "/api/recipes"],
    [{ favorite: false }, "/api/recipes"],
    [{ favorite: true }, "/api/recipes?favorite=1"],
    [{ categoryId: id }, `/api/recipes?category=${id}`],
    [{ favorite: true, categoryId: id }, `/api/recipes?favorite=1&category=${id}`],
    [{ favorite: false, categoryId: id }, `/api/recipes?category=${id}`],
    [{ categoryId: "a&b=c" }, "/api/recipes?category=a%26b%3Dc"],
  ])("list(%j) requests %s", async (filters, path) => {
    await api.recipes.list(filters);
    expect(lastRequest().url).toBe(path);
  });
});

describe("responses", () => {
  it("returns the parsed body of a 2xx", async () => {
    fetchMock.mockResolvedValue(jsonReply(201, { id, title: "Soup" }));
    await expect(api.recipes.create(recipeInput)).resolves.toEqual({ id, title: "Soup" });
  });

  it("resolves a 204 to undefined without reading the body", async () => {
    const response = new Response(null, { status: 204 });
    const json = vi.spyOn(response, "json");
    const text = vi.spyOn(response, "text");
    fetchMock.mockResolvedValue(response);
    await expect(api.recipes.remove(id)).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
  });

  it("throws ApiError with the status and the body's error text", async () => {
    fetchMock.mockResolvedValue(jsonReply(404, { error: "Recipe not found" }));
    const error = await failure(() => api.recipes.get(id));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ApiError");
    expect(error.status).toBe(404);
    expect(error.message).toBe("Recipe not found");
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it.each([
    ["an HTML body", new Response("<html>Bad gateway</html>", { status: 502 }), "Request failed (502)"],
    ["an empty body", new Response(null, { status: 500 }), "Request failed (500)"],
    ["JSON without an error field", jsonReply(400, { message: "nope" }), "Request failed (400)"],
    ["a non-string error field", jsonReply(400, { error: { code: 1 } }), "Request failed (400)"],
    ["a blank error field", jsonReply(400, { error: "  " }), "Request failed (400)"],
    ["a JSON null body", jsonReply(500, null), "Request failed (500)"],
  ])("falls back to a status message for %s", async (_label, response, message) => {
    fetchMock.mockResolvedValue(response);
    const error = await failure(() => api.categories.list());
    expect(error.status).toBe(response.status);
    expect(error.message).toBe(message);
  });

  it("exposes Retry-After seconds on a 429", async () => {
    fetchMock.mockResolvedValue(jsonReply(429, { error: "Too many requests" }, { "Retry-After": "17" }));
    const error = await failure(() => api.recipes.list());
    expect(error.status).toBe(429);
    expect(error.message).toBe("Too many requests");
    expect(error.retryAfterSeconds).toBe(17);
  });

  it.each([
    ["no header", {}],
    ["a date", { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" }],
    ["a negative number", { "Retry-After": "-5" }],
    ["a blank value", { "Retry-After": " " }],
  ])("leaves retryAfterSeconds undefined on a 429 with %s", async (_label, headers) => {
    fetchMock.mockResolvedValue(jsonReply(429, { error: "Too many requests" }, headers));
    expect((await failure(() => api.recipes.list())).retryAfterSeconds).toBeUndefined();
  });

  it("ignores Retry-After on other statuses", async () => {
    fetchMock.mockResolvedValue(jsonReply(503, { error: "Down" }, { "Retry-After": "30" }));
    expect((await failure(() => api.recipes.list())).retryAfterSeconds).toBeUndefined();
  });

  it("turns a rejected fetch into ApiError with status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await failure(() => api.recipes.list());
    expect(error.status).toBe(0);
    expect(error.message).not.toContain("Failed to fetch");
    expect(error.message.length).toBeGreaterThan(0);
  });

  it("throws ApiError when a 2xx body is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Login</html>", { status: 200 }));
    const error = await failure(() => api.recipes.list());
    expect(error.status).toBe(200);
    expect(error.message).toBe("Unexpected response from the server");
  });
});

describe("a 401", () => {
  const unauthorized = () => jsonReply(401, { error: "Unauthorized" });

  it("sends the browser to /login, then throws", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    fetchMock.mockImplementation(async () => unauthorized());
    for (const run of [() => api.recipes.list(), () => api.recipes.setFavorite(id, true), () => api.uploads.presign({ name: "a.png", type: "image/png", size: 1 })]) {
      assign.mockClear();
      const error = await failure(run);
      expect(error.status).toBe(401);
      expect(error.message).toBe("Unauthorized");
      expect(assign).toHaveBeenCalledExactlyOnceWith("/login");
    }
  });

  it("does not redirect for share.get", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    fetchMock.mockResolvedValue(unauthorized());
    expect((await failure(() => api.share.get(id))).status).toBe(401);
    expect(assign).not.toHaveBeenCalled();
  });

  it("still throws ApiError when window is absent", async () => {
    expect(typeof window).toBe("undefined");
    fetchMock.mockResolvedValue(unauthorized());
    const error = await failure(() => api.recipes.list());
    expect(error.status).toBe(401);
    expect(error.message).toBe("Unauthorized");
  });

  it("does not redirect on other statuses", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    fetchMock.mockResolvedValue(jsonReply(403, { error: "Forbidden" }));
    expect((await failure(() => api.recipes.remove(id))).status).toBe(403);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("types", () => {
  it("SharedRecipe is the 13 fields the share route returns", () => {
    expectTypeOf<SharedRecipe>().toEqualTypeOf<Pick<Recipe,
      "id" | "title" | "coverImage" | "ingredients" | "instructions" | "notes" | "cookTime" | "prepTime"
      | "servings" | "calories" | "protein" | "carbs" | "fat"
    >>();
  });

  it("methods resolve to the documented types", () => {
    expectTypeOf(api.recipes.list).returns.resolves.toEqualTypeOf<RecipeSummary[]>();
    expectTypeOf(api.recipes.get).returns.resolves.toEqualTypeOf<Recipe>();
    expectTypeOf(api.recipes.create).returns.resolves.toEqualTypeOf<Recipe>();
    expectTypeOf(api.recipes.update).returns.resolves.toEqualTypeOf<Recipe>();
    expectTypeOf(api.recipes.remove).returns.resolves.toEqualTypeOf<void>();
    expectTypeOf(api.recipes.setFavorite).returns.resolves.toEqualTypeOf<Recipe>();
    expectTypeOf(api.categories.list).returns.resolves.toEqualTypeOf<Category[]>();
    expectTypeOf(api.categories.get).returns.resolves.toEqualTypeOf<Category>();
    expectTypeOf(api.categories.create).returns.resolves.toEqualTypeOf<Category>();
    expectTypeOf(api.categories.update).returns.resolves.toEqualTypeOf<Category>();
    expectTypeOf(api.categories.remove).returns.resolves.toEqualTypeOf<void>();
    expectTypeOf(api.uploads.presign).returns.resolves.toEqualTypeOf<{ key: string; uploadUrl: string }>();
    expectTypeOf(api.share.get).returns.resolves.toEqualTypeOf<SharedRecipe>();
  });
});
