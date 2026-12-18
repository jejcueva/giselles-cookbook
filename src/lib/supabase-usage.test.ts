import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SELF = "src/lib/supabase-usage.test.ts";
const PATTERN = /supabase|storage-images/i;

// The files still allowed to use Supabase. A task that moves a file off Supabase deletes its entry
// first, which fails the first test until the swap is done. Never add an entry.
const ALLOWED = [
  "next.config.ts",
  "package.json",
  "src/app/ai-assistant/page.tsx",
  "src/app/api/chat/route.ts",
  "src/app/categories/[id]/page.tsx",
  "src/app/categories/page.tsx",
  "src/app/favorites/page.tsx",
  "src/app/page.tsx",
  "src/app/recipes/[id]/edit/page.tsx",
  "src/app/recipes/[id]/page.tsx",
  "src/app/recipes/new/page.tsx",
  "src/app/recipes/page.tsx",
  "src/app/share/[id]/page.tsx",
  "src/components/app-shell.tsx",
  "src/lib/supabase.ts",
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const scanned = [...sourceFiles(join(ROOT, "src")), join(ROOT, "next.config.ts"), join(ROOT, "package.json")]
  .map((path) => relative(ROOT, path).split(sep).join("/"))
  .filter((path) => path !== SELF);
const matching = scanned.filter((path) => PATTERN.test(readFileSync(join(ROOT, path), "utf8"))).sort();

it("finds no Supabase use outside the allowed files", () => {
  expect(matching.filter((path) => !ALLOWED.includes(path))).toEqual([]);
});

it("lists only files that still use Supabase", () => {
  expect(ALLOWED.filter((path) => !matching.includes(path))).toEqual([]);
});
