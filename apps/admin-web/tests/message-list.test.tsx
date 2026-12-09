import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
}));
vi.mock(
  "../components/ui/dropdown-menu",
  async () => (await import("./inline-ui")).inlineDropdownMenu,
);
vi.mock(
  "../components/ui/select",
  async () => (await import("./inline-ui")).inlineSelect,
);

import { MessageFilters } from "../components/message-filters";
import { MessageList } from "../components/message-list";
import { parseMessageQuery } from "../src/messages/query";
import { messageList } from "./message-fixtures";

const query = parseMessageQuery({})!;

it("keeps moderation inline and moves delete into the row menu", () => {
  const html = renderToStaticMarkup(
    <MessageList csrfToken="csrf" data={messageList} query={query} />,
  );
  expect(html).toContain(">Sembunyikan ucapan<");
  expect(
    html.match(/aria-label="Aksi untuk ucapan dari Sample household"/g),
  ).toHaveLength(messageList.items.length);
  expect(html).toMatch(/role="menuitem"[^>]*>Hapus</);
  expect(html).not.toContain(">Hapus ucapan<");
  expect(html).toContain('scope="col">Ucapan</th>');
});

it("labels the message filters with the glossary terms", () => {
  const html = renderToStaticMarkup(<MessageFilters query={query} />);
  for (const label of [
    'aria-label="Filter ucapan tamu"',
    ">/ halaman<",
    ">Semua ucapan<",
    ">Terbaru<",
    ">Terlama<",
  ])
    expect(html).toContain(label);
  expect(html).not.toMatch(/pesan|dahulu/i);
});
