import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PageHeader } from "../components/page-header";

it("renders one h1 with the title, the eyebrow and the description", () => {
  const html = renderToStaticMarkup(
    <PageHeader
      eyebrow="Pengelolaan tamu"
      title="Pesan"
      description="Tinjau pesan dari tamu."
    />,
  );
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toMatch(/<h1 [^>]*>Pesan<\/h1>/);
  expect(html).toMatch(/<p [^>]*>Pengelolaan tamu<\/p>/);
  expect(html).toMatch(/<p [^>]*>Tinjau pesan dari tamu\.<\/p>/);
  expect(html).not.toContain('data-slot="page-header-actions"');
});

it("renders the actions container only when actions are given", () => {
  const html = renderToStaticMarkup(
    <PageHeader
      title="Undangan"
      actions={<button type="button">Buat undangan</button>}
    />,
  );
  expect(html).toMatch(
    /data-slot="page-header-actions"[^>]*><button type="button">Buat undangan<\/button>/,
  );
  expect(html.match(/<p\b/g)).toBeNull();
});
