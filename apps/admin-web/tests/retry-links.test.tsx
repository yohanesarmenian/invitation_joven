import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardError } from "../components/dashboard";
import { InvitationReadError } from "../components/invitation-list";

// Every full-reload retry shares one secondary button pattern.
it.each([
  ["dashboard", <DashboardError key="d" />],
  ["invitation list", <InvitationReadError key="i" href="/invitations" />],
])("renders the %s retry as a secondary button link", (_, element) => {
  expect(renderToStaticMarkup(element)).toMatch(
    /<a [^>]*data-variant="secondary"[^>]*>Coba lagi<\/a>/,
  );
});
