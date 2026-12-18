import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "@/lib/api-client";
import { coverProblem, uploadCover } from "@/lib/cover-upload";

const MAX = 10 * 1024 * 1024;
const key = "covers/11111111-1111-4111-8111-111111111111.jpg";
const uploadUrl = "https://bucket.s3.us-east-2.amazonaws.com/covers/x.jpg?X-Amz-Signature=abc";

function fileOf(type: string, size: number, name = "photo"): File {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}
async function failure(run: () => Promise<unknown>): Promise<ApiError> {
  const error = await run().then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe("coverProblem", () => {
  it.each(["image/jpeg", "image/png", "image/webp", "image/heic"])("accepts %s at exactly 10 MiB", (type) => {
    expect(coverProblem({ type, size: MAX })).toBeNull();
    expect(coverProblem({ type, size: 1 })).toBeNull();
  });

  it.each([
    ["a GIF", "image/gif", 100],
    ["an empty type", "", 100],
    ["a non-image", "application/pdf", 100],
    ["an upper-case type", "IMAGE/JPEG", 100],
  ])("rejects %s with a message naming the allowed types", (_label, type, size) => {
    const problem = coverProblem({ type, size });
    expect(problem).toMatch(/JPEG, PNG, WebP or HEIC/);
  });

  it.each([
    ["size 0", 0, /empty/i],
    ["a size that is not a whole number of bytes", 1.5, /empty|read/i],
    ["a size that is not a number", Number.NaN, /empty|read/i],
    ["10 MiB plus one byte", MAX + 1, /10 MB/],
  ])("rejects %s with a message", (_label, size, pattern) => {
    const problem = coverProblem({ type: "image/jpeg", size });
    expect(problem).toMatch(pattern);
  });

  it("reports the type before the size", () => {
    expect(coverProblem({ type: "image/gif", size: MAX + 1 })).toMatch(/JPEG, PNG, WebP or HEIC/);
  });
});

describe("uploadCover", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(api.uploads, "presign").mockResolvedValue({ key, uploadUrl });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("presigns with the file's name, type and size, PUTs the same file, and returns the key", async () => {
    const file = fileOf("image/jpeg", 2048, "dinner.jpg");
    await expect(uploadCover(file)).resolves.toBe(key);
    expect(api.uploads.presign).toHaveBeenCalledExactlyOnceWith({ name: "dinner.jpg", type: "image/jpeg", size: 2048 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(uploadUrl);
    expect(init).toEqual({ method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: file, credentials: "omit" });
    expect(init?.body).toBe(file);
  });

  it("sends exactly the file's Content-Type for each allowed type", async () => {
    for (const type of ["image/png", "image/webp", "image/heic"]) {
      fetchMock.mockClear();
      await uploadCover(fileOf(type, 10));
      expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ "Content-Type": type });
    }
  });

  it.each([
    ["a GIF", fileOf("image/gif", 100)],
    ["an empty file", fileOf("image/png", 0)],
    ["a file over 10 MiB", fileOf("image/png", MAX + 1)],
  ])("makes no request for %s", async (_label, file) => {
    const error = await failure(() => uploadCover(file));
    expect(error.status).toBe(400);
    expect(error.message).toBe(coverProblem(file));
    expect(api.uploads.presign).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes a presign failure through and does not PUT", async () => {
    const denied = new ApiError(403, "Forbidden");
    vi.mocked(api.uploads.presign).mockRejectedValue(denied);
    await expect(uploadCover(fileOf("image/png", 10))).rejects.toBe(denied);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws ApiError with the storage status when the PUT is refused", async () => {
    fetchMock.mockResolvedValue(new Response("<Error><Code>SignatureDoesNotMatch</Code></Error>", { status: 403 }));
    const error = await failure(() => uploadCover(fileOf("image/png", 10)));
    expect(error.status).toBe(403);
    expect(error.message).not.toContain("SignatureDoesNotMatch");
    expect(error.message).toMatch(/photo/i);
  });

  it("throws ApiError with status 0 when the PUT cannot be sent", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await failure(() => uploadCover(fileOf("image/png", 10)));
    expect(error.status).toBe(0);
    expect(error.message).toMatch(/photo/i);
  });

  it("never signs the visitor out over a storage 401", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    expect((await failure(() => uploadCover(fileOf("image/png", 10)))).status).toBe(401);
    expect(assign).not.toHaveBeenCalled();
  });
});
