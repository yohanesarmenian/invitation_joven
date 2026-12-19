import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  usePathname: () => "/events",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock(
  "../components/ui/dropdown-menu",
  async () => (await import("./inline-ui")).inlineDropdownMenu,
);
import { RsvpStatusBadge, rsvpDisplayStatus } from "../components/status-badge";
import {
  confirmationFor,
  EventManagement,
} from "../components/event-management";
import { InvitationFilters } from "../components/invitation-filters";
import { InvitationList } from "../components/invitation-list";
import { parseInvitationQuery } from "../src/invitations/query";
import type { ManagedEventOverview } from "../src/events/contract";
import { item, list } from "./invitation-fixtures";

describe("rsvpDisplayStatus", () => {
  it.each([
    ["PENDING", false, "NOT_REQUIRED"],
    ["PENDING", true, "PENDING"],
    // Managers get no flag: an unknown requirement keeps today's status.
    ["PENDING", undefined, "PENDING"],
    ["ACCEPTED", false, "ACCEPTED"],
    ["DECLINED", false, "DECLINED"],
  ] as const)("%s with rsvpRequired %s shows %s", (status, required, shown) => {
    expect(rsvpDisplayStatus(status, required)).toBe(shown);
  });

  it("renders a neutral Tanpa RSVP badge", () => {
    const html = renderToStaticMarkup(
      <RsvpStatusBadge status="PENDING" rsvpRequired={false} />,
    );
    expect(html).toContain('data-variant="outline"');
    expect(html).toContain('data-rsvp-status="NOT_REQUIRED"');
    expect(html).toContain("lucide-circle-minus ");
    expect(html).toMatch(/<\/svg>Tanpa RSVP<\/span>$/);
  });
});

const event: ManagedEventOverview = {
  id: "cccccccc-cccc-4ccc-8ccc-000000000002",
  slug: "pemberkatan",
  name: "Pemberkatan",
  description: null,
  startsAt: null,
  endsAt: null,
  venueName: null,
  address: null,
  googleMapsUrl: null,
  displayOrder: 2,
  version: 1,
  isActive: true,
  rsvpRequired: true,
  usage: { invitations: 4, rsvps: 3, checkins: 0 },
  overview: {
    activeEligibleHouseholds: 4,
    acceptedHouseholds: 2,
    confirmedPeople: 5,
    parking: "missing",
    rundown: "missing",
  },
};

describe("Acara RSVP switch", () => {
  it("asks before switching RSVP off for an event with answers", () => {
    expect(confirmationFor(event, { ...event, rsvpRequired: false })).toBe(
      "stopRsvp",
    );
  });
  it("saves without asking when nothing was answered or RSVP stays on", () => {
    const unanswered = { ...event, usage: { ...event.usage, rsvps: 0 } };
    expect(
      confirmationFor(unanswered, { ...event, rsvpRequired: false }),
    ).toBeNull();
    expect(confirmationFor(event, event)).toBeNull();
    expect(confirmationFor(null, { ...event, rsvpRequired: false })).toBeNull();
  });
  it("lets deactivation's own confirmation cover RSVP too", () => {
    expect(
      confirmationFor(event, {
        ...event,
        isActive: false,
        rsvpRequired: false,
      }),
    ).toBe("deactivate");
  });
  it("marks an event without RSVP in the table instead of its RSVP count", () => {
    const html = renderToStaticMarkup(
      <EventManagement
        csrfToken="test-csrf"
        initialSelection={null}
        initialItems={[
          { ...event, rsvpRequired: false },
          {
            ...event,
            id: "cccccccc-cccc-4ccc-8ccc-000000000001",
            slug: "resepsi",
            name: "Resepsi",
          },
        ]}
      />,
    );
    expect(html.match(/data-rsvp-status="NOT_REQUIRED"/g)).toHaveLength(1);
    expect(html).toContain(">5</td>");
  });
});

describe("Undangan list", () => {
  const query = parseInvitationQuery({})!;
  const data = {
    ...list,
    items: [{ ...item, rsvpStatus: "PENDING" as const, rsvpRequired: false }],
    overview: {
      ...list.overview,
      rsvp: { pending: 0, accepted: 0, declined: 0, notRequired: 1 },
    },
  };
  it("shows Tanpa RSVP, its tab count and no reminder", () => {
    const html = renderToStaticMarkup(
      <InvitationList csrfToken="test-csrf" owner query={query} data={data} />,
    );
    expect(html).toContain('data-rsvp-status="NOT_REQUIRED"');
    expect(html).not.toContain("Kirim pengingat RSVP");
    const tabs = renderToStaticMarkup(
      <InvitationFilters query={query} events={[]} rsvp={data.overview.rsvp} />,
    );
    expect(tabs).toMatch(/rsvpStatus=NOT_REQUIRED[^>]*>.*?Tanpa RSVP.*?>1</);
  });
  it("keeps four RSVP tabs while no event skips RSVP", () => {
    const tabs = renderToStaticMarkup(
      <InvitationFilters query={query} events={[]} rsvp={list.overview.rsvp} />,
    );
    expect(tabs).toContain("Belum menjawab");
    expect(tabs).not.toContain("Tanpa RSVP");
  });
});
