import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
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
import { MessageList, MessageResults } from "../components/message-list";
import { SessionEndedRedirect } from "../components/session-ended-redirect";
import { parseMessageQuery } from "../src/messages/query";
import { messageList } from "./message-fixtures";

const query = parseMessageQuery({})!;

it("renders the session-ended redirect after a late message 401", async () => {
  const expired = await MessageResults({
    csrfToken: "csrf",
    query,
    read: Promise.resolve({ kind: "unauthenticated" }),
  });
  expect(expired.type).toBe(SessionEndedRedirect);
  expect(() => renderToStaticMarkup(expired)).toThrow(
    /^redirect:\/login\?session=ended$/,
  );
});

it("puts moderation and delete in one row menu, no row buttons", () => {
  const html = renderToStaticMarkup(
    <MessageList csrfToken="csrf" data={messageList} query={query} />,
  );
  expect(
    html.match(/aria-label="Aksi untuk ucapan dari Sample household"/g),
  ).toHaveLength(messageList.items.length);
  expect(html).toMatch(/role="menuitem"[^>]*>(Sembunyikan|Tampilkan)</);
  expect(html).toMatch(/role="menuitem"[^>]*>Hapus</);
  expect(html).not.toContain(">Sembunyikan ucapan<");
  expect(html).not.toContain(">Hapus ucapan<");
  expect(html).toMatch(/>(Tampil|Tersembunyi)</);
  expect(html).not.toContain(messageList.items[0]!.invitation.id + "<");
  expect(html).toContain(">Ucapan</th>");
});

it("labels the message filters with the glossary terms", () => {
  const html = renderToStaticMarkup(<MessageFilters query={query} />);
  for (const label of [
    'aria-label="Filter ucapan tamu"',
    ">Tampil<",
    ">Tersembunyi<",
    ">Semua ucapan<",
    ">Terbaru<",
    ">Terlama<",
  ])
    expect(html).toContain(label);
  expect(html).not.toMatch(/pesan|dahulu/i);
});
