import { api, ApiError } from "@/lib/api-client";

// Both limits mirror uploadSchema in api-schemas.ts; the presign route answers a mismatch with a bare "Invalid request".
const COVER_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/heic"];
const MAX_COVER_BYTES = 10 * 1024 * 1024;

export function coverProblem(file: { type: string; size: number }): string | null {
  if (!COVER_TYPES.includes(file.type)) return "That photo type is not supported. Choose a JPEG, PNG, WebP or HEIC image.";
  if (!Number.isInteger(file.size) || file.size <= 0) return "That photo is empty or could not be read. Choose another one.";
  if (file.size > MAX_COVER_BYTES) return "That photo is too large. Choose one that is 10 MB or smaller.";
  return null;
}

export async function uploadCover(file: File): Promise<string> {
  const problem = coverProblem(file);
  if (problem) throw new ApiError(400, problem);
  const { key, uploadUrl } = await api.uploads.presign({ name: file.name, type: file.type, size: file.size });
  let response: Response;
  try {
    // The URL is signed for this exact Content-Type, and it is a cross-origin bucket URL that must not receive cookies.
    response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
      credentials: "omit",
    });
  } catch {
    throw new ApiError(0, "The photo could not be uploaded. Check your connection and try again.");
  }
  if (!response.ok) throw new ApiError(response.status, "The photo could not be uploaded. Try again.");
  return key;
}
