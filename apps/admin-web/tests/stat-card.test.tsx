import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StatCard } from "../components/stat-card";

it("a linked KPI card shows a corner arrow and a hover border; a plain one does not", () => {
  const linked = renderToStaticMarkup(
    <StatCard
      label="Diarsipkan"
      value={2}
      href="/invitations?status=ARCHIVED"
    />,
  );
  const plain = renderToStaticMarkup(<StatCard label="Tamu" value={196} />);
  expect(linked).toMatch(
    /<svg[^>]*lucide-arrow-up-right[^>]*aria-hidden="true"/,
  );
  expect(linked).toContain("has-[a:hover]:border-");
  expect(plain).not.toContain("<svg");
  expect(plain).not.toContain("has-[a:hover]");
});
