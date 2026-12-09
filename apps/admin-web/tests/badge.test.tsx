import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../components/ui/badge";
import {
  InvitationStatusBadge,
  RsvpStatusBadge,
} from "../components/status-badge";

describe("Badge", () => {
  it("renders a span that exposes its variant", () => {
    expect(
      renderToStaticMarkup(<Badge variant="muted">Diarsipkan</Badge>),
    ).toMatch(
      /^<span data-slot="badge" data-variant="muted" class="[^"]+">Diarsipkan<\/span>$/,
    );
  });

  it("replaces every hand-rolled status-label pill", () => {
    const offenders = readdirSync("components")
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        readFileSync(join("components", file), "utf8").includes("status-label"),
      );
    expect(offenders).toEqual([]);
  });
});

describe("status badges", () => {
  const cases = [
    [
      <RsvpStatusBadge key="a" status="ACCEPTED" />,
      "default",
      "Hadir",
      "circle-check",
    ],
    [
      <RsvpStatusBadge key="d" status="DECLINED" />,
      "outline",
      "Tidak hadir",
      "circle-x",
    ],
    [
      <RsvpStatusBadge key="p" status="PENDING" />,
      "secondary",
      "Belum menjawab",
      "clock",
    ],
    [
      <InvitationStatusBadge key="r" status="ARCHIVED" />,
      "secondary",
      "Diarsipkan",
      "archive",
    ],
  ] as const;

  it.each(cases)(
    "renders an icon and the glossary label (%#)",
    (node, variant, label, icon) => {
      const html = renderToStaticMarkup(node);
      expect(html).toContain(`data-variant="${variant}"`);
      const svg = html.match(/<svg[^>]*>/)?.[0] ?? "";
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain(`lucide-${icon} `);
      expect(html).toMatch(new RegExp(`</svg>${label}</span>$`));
    },
  );

  it("renders an active invitation as an outline badge without icon", () => {
    const html = renderToStaticMarkup(
      <InvitationStatusBadge status="ACTIVE" />,
    );
    expect(html).toContain('data-variant="outline"');
    expect(html).not.toContain("<svg");
    expect(html).toMatch(/>Aktif<\/span>$/);
  });
});
