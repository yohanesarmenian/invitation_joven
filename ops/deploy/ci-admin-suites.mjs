import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const admin = fileURLToPath(new URL("../../apps/admin-web/", import.meta.url));
const requireAdmin = createRequire(resolve(admin, "package.json"));
const groups = ["a", "b"];

export function validate(manifest, files) {
  if (Object.keys(manifest).length !== groups.length)
    throw Error("Expected only admin suites a and b");
  const remaining = new Set(files);
  for (const group of groups) {
    const entries = manifest[group];
    if (!Array.isArray(entries) || !entries.length)
      throw Error(`Empty or missing admin suite ${group}`);
    for (const file of entries) {
      if (!remaining.delete(file))
        throw Error(`Unknown or duplicate admin spec in ${group}: ${file}`);
    }
  }
  if (remaining.size)
    throw Error(`Unassigned admin specs: ${[...remaining].join(", ")}`);
}

export function run(args, spawn = spawnSync) {
  const manifest = JSON.parse(
    readFileSync(new URL("./ci-admin-suites.json", import.meta.url), "utf8"),
  );
  const files = readdirSync(resolve(admin, "e2e"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".e2e.ts"))
    .map((entry) =>
      relative(admin, resolve(entry.parentPath, entry.name))
        .split(sep)
        .join("/"),
    );
  validate(manifest, files);
  if (args.length === 1 && args[0] === "--check") return 0;
  if (args.length !== 2 || args[0] !== "--suite" || !groups.includes(args[1]))
    throw Error("Expected --check or --suite a|b");

  // Playwright matches CLI filters as regexes against absolute paths.
  const selectors = manifest[args[1]].map(
    (file) =>
      "^" + resolve(admin, file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
  );
  const result = spawn(
    process.execPath,
    [requireAdmin.resolve("@playwright/test/cli"), "test", ...selectors],
    { cwd: admin, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = run(process.argv.slice(2));
