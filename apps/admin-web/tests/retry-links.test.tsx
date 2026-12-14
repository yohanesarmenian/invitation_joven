import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardError } from "../components/dashboard";
import { InvitationReadError } from "../components/invitation-list";
import { MessageReadError } from "../components/message-list";

// Every full-reload retry shares one secondary button pattern.
it.each([
  ["dashboard", <DashboardError key="d" />],
  ["invitation list", <InvitationReadError key="i" href="/invitations" />],
])("renders the %s retry as a secondary button link", (_, element) => {
  expect(renderToStaticMarkup(element)).toMatch(
    /<a [^>]*data-variant="secondary"[^>]*>Coba lagi<\/a>/,
  );
});

it("leads an access-denied read to the role's home instead of retrying", () => {
  const html = renderToStaticMarkup(
    <InvitationReadError forbidden href="/invitations" />,
  );
  expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Buka halaman utama<\/a>/);
  expect(html).not.toContain("Coba lagi");
});

it("leads a missing invitation's messages to all messages instead of retrying", () => {
  const html = renderToStaticMarkup(
    <MessageReadError notFound href="/messages?invitationId=missing" />,
  );
  expect(html).toMatch(
    /<a [^>]*href="\/messages"[^>]*>Lihat semua ucapan<\/a>/,
  );
  expect(html).not.toContain("Coba lagi");
});
