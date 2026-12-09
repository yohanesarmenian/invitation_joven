import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const globals = readFileSync("app/globals.css", "utf8");
const root = globals.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";

describe("admin theme", () => {
  it("uses the neutral shadcn theme with a navy primary and ring", () => {
    expect(root).toMatch(/--primary:\s*#172b3d;/);
    expect(root).toMatch(/--ring:\s*#172b3d;/);
    expect(root).toMatch(/--radius:\s*0\.625rem;/);
  });

  it("has no dark mode", () => {
    expect(globals).not.toMatch(/\.dark\b/);
  });

  it("loads only Geist", () => {
    const fonts = readFileSync("app/fonts.ts", "utf8");
    expect(fonts).not.toMatch(/Spectral|TikTok_Sans/);
  });
});
