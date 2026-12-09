import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/rsvps" }));

import { AdminShell } from "../components/admin-shell";

const html = renderToStaticMarkup(
  <AdminShell email="owner@example.test" csrfToken="test-csrf">
    <p>Content</p>
  </AdminShell>,
);

it("renders the shadcn sidebar shell with the skip link and main landmark", () => {
  expect(html).toContain('data-slot="sidebar"');
  expect(html).toMatch(
    /<a [^>]*href="#main-content"[^>]*>Langsung ke konten<\/a>/,
  );
  expect(html).toMatch(/<main [^>]*id="main-content"/);
  expect(html.match(/<main\b/g)).toHaveLength(1);
});

it("keeps every navigation destination inside the labelled nav", () => {
  const nav = html.match(
    /<nav [^>]*aria-label="Navigasi utama"[^>]*>([\s\S]*?)<\/nav>/,
  )?.[1];
  expect(nav).toBeDefined();
  for (const label of [
    "Dashboard",
    "Undangan",
    "RSVP",
    "Pesan",
    "Laporan",
    "Acara",
    "Materi acara",
    "Musik Undangan",
    "Staf",
    "Ubah kata sandi",
  ])
    expect(nav).toContain(`>${label}<`);
  expect(nav?.match(/<a [^>]*href="\/rsvps"[^>]*>/)?.[0]).toContain(
    'aria-current="page"',
  );
});

it("shows the signed-in email in the sidebar footer and a breadcrumb of the page", () => {
  const footer = html.match(
    /data-slot="sidebar-footer"[^>]*>([\s\S]*?)<\/div><\/div><\/div>/,
  )?.[1];
  expect(footer).toContain("owner@example.test");
  expect(html).toMatch(/data-slot="breadcrumb-page"[^>]*>RSVP</);
});
