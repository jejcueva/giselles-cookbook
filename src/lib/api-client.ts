import type {
  Category, CreateCategoryInput, CreateRecipeInput, Recipe, RecipePatch, RecipeSummary, SharedRecipe,
} from "@/lib/types";

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; loginOn401?: boolean };

async function errorText(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const text = (body as { error?: unknown } | null)?.error;
    if (typeof text === "string" && text.trim()) return text;
  } catch {
    // The body is not JSON (a proxy error page, an empty body); the status is all there is to report.
  }
  return `Request failed (${response.status})`;
}

function retryAfterSeconds(response: Response): number | undefined {
  if (response.status !== 429) return undefined;
  const header = response.headers.get("Retry-After")?.trim();
  if (!header) return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

async function request<T>(path: string, { method = "GET", body, loginOn401 = true }: RequestOptions = {}): Promise<T> {
  const init: RequestInit = { method, cache: "no-store" };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    const error = new ApiError(response.status, await errorText(response), retryAfterSeconds(response));
    // The session ended while the page was open; middleware only redirects page loads, not API calls.
    if (response.status === 401 && loginOn401 && typeof window !== "undefined") window.location.assign("/login");
    throw error;
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, "Unexpected response from the server");
  }
}

const segment = (id: string): string => encodeURIComponent(id);

export const api = {
  recipes: {
    list(filters: { favorite?: boolean; categoryId?: string } = {}): Promise<RecipeSummary[]> {
      const query = new URLSearchParams();
      // The route accepts only favorite=1, so "not favorite" is expressed by leaving it out.
      if (filters.favorite === true) query.set("favorite", "1");
      if (filters.categoryId) query.set("category", filters.categoryId);
      const search = query.toString();
      return request(search ? `/api/recipes?${search}` : "/api/recipes");
    },
    get(id: string): Promise<Recipe> {
      return request(`/api/recipes/${segment(id)}`);
    },
    create(input: CreateRecipeInput): Promise<Recipe> {
      return request("/api/recipes", { method: "POST", body: input });
    },
    update(id: string, patch: RecipePatch): Promise<Recipe> {
      return request(`/api/recipes/${segment(id)}`, { method: "PATCH", body: patch });
    },
    remove(id: string): Promise<void> {
      return request(`/api/recipes/${segment(id)}`, { method: "DELETE" });
    },
    setFavorite(id: string, value: boolean): Promise<Recipe> {
      return request(`/api/recipes/${segment(id)}/favorite`, { method: "POST", body: { value } });
    },
  },
  categories: {
    list(): Promise<Category[]> {
      return request("/api/categories");
    },
    get(id: string): Promise<Category> {
      return request(`/api/categories/${segment(id)}`);
    },
    create(input: CreateCategoryInput): Promise<Category> {
      return request("/api/categories", { method: "POST", body: input });
    },
    update(id: string, patch: { name?: string; emoji?: string | null }): Promise<Category> {
      return request(`/api/categories/${segment(id)}`, { method: "PATCH", body: patch });
    },
    remove(id: string): Promise<void> {
      return request(`/api/categories/${segment(id)}`, { method: "DELETE" });
    },
  },
  uploads: {
    presign(file: { name: string; type: string; size: number }): Promise<{ key: string; uploadUrl: string }> {
      return request("/api/uploads/presign", {
        method: "POST",
        body: { fileName: file.name, contentType: file.type, size: file.size },
      });
    },
  },
  share: {
    get(id: string): Promise<SharedRecipe> {
      // A shared recipe is public, so a 401 here is not an expired session and must not bounce the visitor to sign-in.
      return request(`/api/share/${segment(id)}`, { loginOn401: false });
    },
  },
};
