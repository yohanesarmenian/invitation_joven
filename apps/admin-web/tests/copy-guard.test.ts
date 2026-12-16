import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const root = join(__dirname, "..");
const glossary = readFileSync(
  join(root, "../../docs/design/admin-copy-glossary.md"),
  "utf8",
);
// The terms are the backticked items of the "Dilarang" paragraph in §6.
const section = glossary.split(/^## 6\. Dilarang.*$/m)[1]!.split(/^## /m)[0]!;
const terms = [
  ...section
    .split("\n")
    .find((line) => line.startsWith("`"))!
    .matchAll(/`([^`]+)`/g),
].map(([, term]) => term!);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

// Visible copy is JSX text or a string literal. Enum values like "OWNER" and
// IANA time zones like "Asia/Jakarta" are code, so they are blanked first.
const code = /(["'])([A-Z][A-Z_]*|[A-Z][a-z]+\/[A-Z][a-z_]+)\1/g;
function copy(source: string): string[] {
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(code, '""');
  const literals = [
    ...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g),
  ].map(([, a, b, c]) => a ?? b ?? c ?? "");
  // JSX text sits between a tag's ">" and the next "<"; "=>" and code with ";" or "=" are not text.
  const jsx = [...text.matchAll(/(?<![=-])>([^<>{};=]+)</g)].map(
    ([, t]) => t ?? "",
  );
  return [...literals, ...jsx];
}

// The import template's column names and values are parsed literally by
// apps/api (simple-guest-list.ts), so they stay until the API renames them.
// The session-reliability brief fixes these two strings verbatim (owner copy decision).
const mandated = [
  "Lanjutkan sesi",
  "Sesi Anda telah berakhir. Masuk kembali untuk melanjutkan pekerjaan.",
];
// The owner-approved admin audits (2026-12-16) fix these strings verbatim.
const audited = ["Daftar template gagal dimuat.", "Tunda di sesi ini"];
const allowed = (file: string, term: string, value: string) =>
  audited.includes(value.trim()) ||
  (/^[Ss]esi$/.test(term) &&
    (/guest-import\.tsx$/.test(file) ||
      (/session-guard\.tsx$/.test(file) && mandated.includes(value.trim()))));

it("reads the forbidden terms from the glossary", () => {
  expect(terms).toContain("Dasbor");
  expect(terms).not.toContain("Dashboard");
  expect(terms).toContain("Asia/Jakarta");
  expect(terms.length).toBeGreaterThan(20);
});

it("keeps the glossary's forbidden terms out of admin copy", () => {
  const hits = ["app", "components"].flatMap((dir) =>
    sources(join(root, dir)).flatMap((file) =>
      copy(readFileSync(file, "utf8")).flatMap((value) =>
        terms
          .filter((term) => value.includes(term) && !allowed(file, term, value))
          .map((term) => `${relative(root, file)}: ${term} ← ${value.trim()}`),
      ),
    ),
  );
  expect(hits).toEqual([]);
});
