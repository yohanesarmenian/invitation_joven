import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const { session, read } = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
}));
vi.mock("../src/auth/server-session", () => ({ getServerSession: session }));
vi.mock("../src/invitations/server-invitations", () => ({
  getInvitations: read,
  getEvents: read,
  getInvitationDetail: read,
  getImportDeadlineHint: read,
}));
vi.mock("../src/rsvps/server-rsvps", () => ({
  getRsvps: read,
  getRsvpDetail: read,
  getRsvpEvents: read,
}));
vi.mock("../src/messages/server-messages", () => ({ getGuestMessages: read }));
vi.mock("../src/dashboard/server-dashboard", () => ({ getDashboard: read }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
import DashboardPage from "../app/(protected)/page";
import InvitationsPage from "../app/(protected)/invitations/page";
import NewInvitationPage from "../app/(protected)/invitations/new/page";
import ImportPage from "../app/(protected)/invitations/import/page";
import InvitationDetailPage from "../app/(protected)/invitations/[id]/page";
import EditInvitationPage from "../app/(protected)/invitations/[id]/edit/page";
import RsvpsPage from "../app/(protected)/rsvps/page";
import RsvpDetailPage from "../app/(protected)/rsvps/[id]/page";
import MessagesPage from "../app/(protected)/messages/page";

it("keeps late list redirects behind a client boundary", () => {
  // Static rendering alone cannot distinguish a Server Component from a client entry.
  const source = readFileSync("components/session-ended-redirect.tsx", "utf8");
  expect(source).toMatch(/^\s*(["'])use client\1\s*;/);
});

const id = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const searchParams = Promise.resolve({});
const params = Promise.resolve({ id });
// Client-side navigation re-renders only the page segment, so each page must
// handle an ended session itself instead of rendering a blank screen.
const pages: [string, () => Promise<unknown>][] = [
  ["dashboard", () => DashboardPage()],
  ["invitations", () => InvitationsPage({ searchParams })],
  ["new invitation", () => NewInvitationPage()],
  ["import", () => ImportPage()],
  ["invitation detail", () => InvitationDetailPage({ params, searchParams })],
  ["edit invitation", () => EditInvitationPage({ params, searchParams })],
  ["rsvps", () => RsvpsPage({ searchParams })],
  ["rsvp detail", () => RsvpDetailPage({ params, searchParams })],
  ["messages", () => MessagesPage({ searchParams })],
];
beforeEach(() => {
  session.mockReset();
  read.mockReset();
  // Pages start their reads before the session check (the API enforces auth);
  // a read that never settles proves nothing protected reaches the output.
  read.mockReturnValue(new Promise(() => {}));
});
it.each(pages)(
  "%s page redirects an ended session to login",
  async (_, render) => {
    session.mockResolvedValue({ kind: "unauthenticated" });
    await expect(render()).rejects.toThrow("redirect:/login?session=ended");
  },
);
it.each(pages)(
  "%s page explains an unavailable or forbidden session",
  async (_, render) => {
    for (const kind of ["unavailable", "forbidden"]) {
      session.mockResolvedValue({ kind });
      const html = renderToStaticMarkup((await render()) as React.ReactElement);
      expect(html).toContain("Akses tidak tersedia");
    }
  },
);
