import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WishNameFields } from "./wish-name-fields";
import { editableWish, type WishDraft } from "../../src/messages/state";
import { GuestMessageForm } from "./guest-message-form";
import type { WishRead, Wishes } from "../../src/messages/state";

const empty: Wishes = { own: null, multipleLegacy: false, cards: [] };
function render(initial: WishRead) {
  return renderToStaticMarkup(
    createElement(GuestMessageForm, {
      initial,
      invitationName: "Keluarga Contoh",
      submitAction: vi.fn(),
      reloadAction: vi.fn(),
    }),
  );
}
describe("guest wishes gallery", () => {
  it("offers composition on a verified empty gallery", () => {
    const html = render({ status: "success", data: empty });
    expect(html).toContain("Tulis ucapan");
    expect(html).toContain("Belum ada ucapan");
    expect(html).not.toContain("Edit ucapan");
  });
  it("isolates a failed read and offers recovery without allowing a blind create", () => {
    const html = render({ status: "unavailable" });
    expect(html).toContain("Muat ulang ucapan");
    expect(html).not.toContain("Tulis ucapan");
    expect(html).not.toContain("Belum ada ucapan");
  });
  it("keeps the read-only gallery when several private legacy messages exist", () => {
    const html = render({
      status: "success",
      data: {
        ...empty,
        multipleLegacy: true,
        cards: [{ message: "Visible card", authorName: "Contoh" }],
      },
    });
    expect(html).toContain("Visible card");
    expect(html).toContain("tetap pribadi");
    expect(html).not.toMatch(/Tulis ucapan|Edit ucapan/);
  });
  it("provides named navigation and an expansion control for long cards", () => {
    const html = render({
      status: "success",
      data: {
        ...empty,
        cards: [
          { message: "a".repeat(400), authorName: null },
          { message: "B", authorName: null },
        ],
      },
    });
    expect(html).toContain("Ucapan sebelumnya");
    expect(html).toContain("Ucapan berikutnya");
    const counter = html.indexOf("1 / 2");
    expect(counter).toBeGreaterThan(html.indexOf("Ucapan sebelumnya"));
    expect(counter).toBeLessThan(html.indexOf("Ucapan berikutnya"));
    expect(html).toContain("Baca selengkapnya");
    expect(html).not.toContain("a".repeat(171));
    expect(html).toContain('aria-expanded="false"');
  });
  it("renders the inline name entry and disclosure only for the selected mode", () => {
    const fields = (draft: WishDraft) =>
      renderToStaticMarkup(
        createElement(WishNameFields, {
          draft,
          author: { current: null },
          invitationName: "Keluarga Contoh",
          invalid: false,
          onChange: vi.fn(),
        }),
      );
    const initial = fields(editableWish(null));
    expect(initial).toContain("Tampilkan nama sebagai");
    expect(initial).toContain("Keluarga Contoh");
    expect(initial).not.toContain('id="wish-author"');
    const custom = fields({
      ...editableWish(null),
      nameMode: "CUSTOM",
      authorName: "Contoh",
    });
    expect(custom).toContain('class="wish-selected"');
    expect(custom).toContain("Nama yang akan ditampilkan");
    expect(custom).toContain("Nama ini akan terlihat oleh tamu lain.");
    const anonymous = fields({
      ...editableWish(null),
      nameMode: "ANONYMOUS",
      authorName: "Private draft",
    });
    expect(anonymous).toContain("tetap dapat mengetahui asal ucapan");
    expect(anonymous).not.toContain("Private draft");
  });
  it("renders only public cards and offers editing of a private legacy wish", () => {
    const html = render({
      status: "success",
      data: {
        own: {
          message: "Private original",
          authorName: null,
          published: false,
          revision: 1,
          nameMode: null,
        },
        multipleLegacy: false,
        cards: [{ message: "Public <3", authorName: null }],
      },
    });
    expect(html).toContain("Edit ucapan");
    expect(html).toContain("Public &lt;3");
    expect(html).toContain("Tanpa nama");
    expect(html).not.toContain("Private original");
  });
});
