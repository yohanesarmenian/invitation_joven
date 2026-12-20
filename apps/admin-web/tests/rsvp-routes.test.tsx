import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const { session, read } = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
}));
vi.mock("../src/auth/server-session", () => ({ getServerSession: session }));
vi.mock("../src/rsvps/server-rsvps", () => ({
  getRsvpEvents: read,
  getRsvps: read,
  getRsvpDetail: read,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

vi.mock(
  "../components/ui/select",
  async () => (await import("./inline-ui")).inlineSelect,
);

import RsvpsPage from "../app/(protected)/rsvps/page";
import { RsvpDetailContent } from "../components/rsvp-detail-content";
import { RsvpFilters } from "../components/rsvp-filters";
import { RsvpDetail } from "../components/rsvp-detail";
import { RsvpList, RsvpResults } from "../components/rsvp-list";
import { SessionEndedRedirect } from "../components/session-ended-redirect";
import { parseRsvpQuery, rsvpListHref } from "../src/rsvps/query";
import { auth } from "./fixtures";
import { rsvpDetail, rsvpEvents, rsvpList } from "./rsvp-fixtures";

const query = parseRsvpQuery({})!;

beforeEach(() => {
  session.mockReset();
  read.mockReset();
});

it("gives the owner a settings link and an active-only follow-up link apart from the tabs", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  const html = renderToStaticMarkup(
    await RsvpsPage({
      searchParams: Promise.resolve({ status: "invalid" }),
    }),
  );
  // Phones show "Atur batas"; the accessible name stays "Atur batas RSVP".
  expect(html).toMatch(
    /href="\/settings\/rsvp"[^>]*>Atur batas<span class="max-sm:sr-only"> RSVP<\/span><\/a>/,
  );
  expect(html).toMatch(
    /href="\/invitations\?status=ACTIVE&amp;rsvpStatus=PENDING"[^>]*>Tindak lanjuti undangan aktif<\/a>/,
  );
  expect(html).toContain("termasuk undangan yang diarsipkan");
});

it("invalid RSVP URL does not request backend data or echo contents", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  const html = renderToStaticMarkup(
    await RsvpsPage({
      searchParams: Promise.resolve({ search: "private".repeat(100) }),
    }),
  );
  expect(html).toContain("Pencarian atau filter tidak valid");
  expect(html).not.toContain("private");
  expect(read).not.toHaveBeenCalled();
});

it("maps RSVP list fields and excludes pending invitation synthesis", () => {
  const html = renderToStaticMarkup(<RsvpList query={query} data={rsvpList} />);
  for (const value of [
    "Sample household",
    "Owner override household",
    "Hadir",
    "Tidak hadir",
    ">4<",
    ">1<",
    "Tamu",
    "Pemilik",
    "2 Okt 2026, 00.30 WIB",
  ])
    expect(html).toContain(value);
  expect(html).not.toContain("No RSVP");
  expect(html).not.toContain(`>${rsvpList.items[0]!.id}<`);
  expect(html).not.toContain("qrPayload");
});

it("shows no headcount for an RSVP nobody answered yet", () => {
  const html = renderToStaticMarkup(
    <RsvpList
      query={query}
      data={{
        ...rsvpList,
        items: [{ ...rsvpList.items[0]!, status: "PENDING", attendeeCount: 7 }],
      }}
    />,
  );
  expect(html).not.toContain(">7<");
  expect(html).not.toContain("7 orang");
  expect(html).toContain("Belum menjawab");
});

it("renders the RSVP list on the shadcn table and pagination", () => {
  const html = renderToStaticMarkup(
    <RsvpList
      query={query}
      data={{
        ...rsvpList,
        page: { ...rsvpList.page, number: 2, totalPages: 3 },
      }}
    />,
  );
  expect(html).toMatch(
    /<div data-slot="table-container"[^>]*role="region" aria-label="Tabel RSVP"[^>]*><table data-slot="table"/,
  );
  const nav = html.match(
    /<nav [^>]*aria-label="Navigasi halaman RSVP"[^>]*>[\s\S]*?<\/nav>/,
  )?.[0];
  expect(nav).toContain('data-slot="pagination"');
  for (const [page, label] of [
    [1, "Halaman sebelumnya"],
    [3, "Halaman berikutnya"],
  ] as const) {
    const href = rsvpListHref(query, page)
      .replaceAll("&", "&amp;")
      .replace(/[?+]/g, "\\$&");
    expect(nav).toMatch(
      new RegExp(`<a (?=[^>]*href="${href}")(?=[^>]*aria-label="${label}")`),
    );
  }
});

it("late RSVP backend 401 redirects; 403 remains bounded", async () => {
  read.mockResolvedValue({ kind: "unauthenticated" });
  const expired = await RsvpResults({ query });
  expect(expired.type).toBe(SessionEndedRedirect);
  expect(() => renderToStaticMarkup(expired)).toThrow(
    /^redirect:\/login\?session=ended$/,
  );
  read.mockResolvedValue({ kind: "forbidden" });
  expect(renderToStaticMarkup(await RsvpResults({ query }))).toContain(
    "Akses tidak tersedia",
  );
});

it("renders RSVP filter event labels from backend catalog", () => {
  const html = renderToStaticMarkup(
    <RsvpFilters events={rsvpEvents} query={query} />,
  );
  expect(html).toContain("Reception");
  expect(html).toContain("Ceremony");
});

it("maps RSVP detail snapshots, selections, notes, and attribution", () => {
  const html = renderToStaticMarkup(<RsvpDetail rsvp={rsvpDetail.rsvp} />);
  for (const value of [
    "Sample household",
    "Hadir",
    "Snapshot Guest",
    "Snapshot Companion",
    "Anak tambahan",
    ">2<",
    "Reception",
    "Ceremony",
    "Kehadiran",
    "Akan hadir",
    "Tidak hadir",
    "Vegetarian",
    "Please seat us near family",
    "owner@example.com",
    "Guest replied by phone",
  ])
    expect(html).toContain(value);
  expect(html).not.toContain("Current Guest Name");
  expect(html).not.toContain("Check-in pass lifecycle");
  for (const value of ["qrPayload", "tokenHash", "publicTokenHash", "csrf"])
    expect(html).not.toContain(value);
});

it("renders authorized history with WIB timestamps, escaped changes, and no visible RSVP revisions", () => {
  const html = renderToStaticMarkup(
    <RsvpDetail
      rsvp={rsvpDetail.rsvp}
      history={[
        {
          id: "33333333-3333-4333-8333-333333333333",
          createdAt: "2026-11-10T01:00:00Z",
          action: "INITIAL_SUBMISSION",
          actorCategory: "GUEST_LINK",
          actorRole: null,
          actorAdminUserId: null,
          actorEmail: null,
          revision: 1,
          overrideReason: null,
          summary: [
            "Hadir · 3 orang (2 dewasa, 1 anak) · Reception 3",
            "Catatan makanan: None",
          ],
          changes: [],
        },
        {
          id: "11111111-1111-4111-8111-111111111111",
          createdAt: "2026-11-11T03:15:00Z",
          action: "OWNER_OVERRIDE",
          actorCategory: "ADMIN",
          actorRole: "OWNER",
          actorAdminUserId: "22222222-2222-4222-8222-222222222222",
          actorEmail: "owner@example.com",
          revision: 123,
          overrideReason: "Reception assistance",
          summary: [],
          changes: [
            {
              field: "dietaryNotes",
              label: "Dietary requirements",
              before: "None",
              after: "<script>synthetic</script>",
            },
          ],
        },
      ]}
    />,
  );
  for (const value of [
    "Riwayat perubahan RSVP",
    "11 Nov 2026, 10.15",
    "WIB",
    "Diubah oleh pemilik",
    "Reception assistance",
    "Dietary requirements",
    "&lt;script&gt;",
  ])
    expect(html).toContain(value);
  const [first, second] = html.split("<li").slice(1);
  // The first answer reads as a summary, with the guest link as the actor and no arrows.
  expect(first).toContain("RSVP pertama");
  expect(first).toContain("Pemegang tautan undangan");
  expect(first).toContain("Hadir · 3 orang (2 dewasa, 1 anak) · Reception 3");
  expect(first).not.toContain("→");
  // Later entries name the admin by email and list only what changed.
  expect(second).toContain("owner@example.com");
  expect(second).toContain("None → &lt;script&gt;synthetic&lt;/script&gt;");
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("v123");
  expect(html).not.toContain("Accepted v3");
});

it.each([
  ["EXCEL_IMPORT", 1, "Diisi lewat impor Excel"],
  ["OWNER_OVERRIDE", 1, "Diisi oleh pemilik"],
  ["OWNER_OVERRIDE", 2, "Diubah oleh pemilik"],
  ["INITIAL_SUBMISSION", 1, "RSVP pertama"],
  ["GUEST_UPDATE", 2, "Diubah oleh tamu"],
])("names who gave history entry %s revision %i", (action, revision, label) => {
  const html = renderToStaticMarkup(
    <RsvpDetail
      rsvp={rsvpDetail.rsvp}
      history={[
        {
          id: "44444444-4444-4444-8444-444444444444",
          createdAt: "2026-11-10T01:00:00Z",
          action,
          actorCategory: action === "GUEST_UPDATE" ? "GUEST_LINK" : "ADMIN",
          actorRole: null,
          actorAdminUserId: null,
          actorEmail: null,
          revision,
          overrideReason: null,
          summary: [],
          changes: [],
        },
      ]}
    />,
  );
  expect(html.split("<li")[1]).toContain(label);
});

it.each([
  ["not-found", "RSVP tidak ditemukan"],
  ["forbidden", "Akses tidak tersedia"],
  ["unavailable", "Belum dapat memuat RSVP"],
] as const)("renders bounded RSVP detail read state %s", async (kind, copy) => {
  read.mockResolvedValue({ kind });
  const html = renderToStaticMarkup(
    await RsvpDetailContent({
      csrfToken: auth.csrfToken,
      id: rsvpDetail.rsvp.id,
    }),
  );
  expect(html).toContain(copy);
  expect(html).not.toContain("Private backend diagnostic");
  expect(html).not.toContain("qrPayload");
});

it("withholds override form when supporting invitation context is unavailable", () => {
  const html = renderToStaticMarkup(<RsvpDetail rsvp={rsvpDetail.rsvp} />);
  expect(html).toMatch(/<h1[^>]*>Detail RSVP<\/h1>/);
  // The header action stays in place but cannot open without the invitation.
  expect(html).toMatch(
    /data-slot="page-header-actions"[^]*<button[^>]*disabled=""[^>]*>Ubah RSVP<\/button>/,
  );
  expect(html).toContain(
    "Muat ulang detail RSVP sebelum mengubahnya sebagai pemilik.",
  );
  expect(html).not.toContain("<form");
});

it("renders RSVP detail as one summary card plus the tables and history", () => {
  const html = renderToStaticMarkup(<RsvpDetail rsvp={rsvpDetail.rsvp} />);
  // Sessions and guests come before history, in this order.
  const order = [
    "Ringkasan RSVP",
    "Pilihan acara",
    "Tamu dalam RSVP ini",
    "Riwayat perubahan RSVP",
  ].map((heading) =>
    html.search(
      new RegExp(`<h2 [^>]*data-slot="card-title"[^>]*>${heading}</h2>`),
    ),
  );
  expect(order.every((at, index) => at > (order[index - 1] ?? -1))).toBe(true);
  for (const merged of [
    "Undangan terkait",
    "Catatan",
    "Pembaruan pemilik",
    "Ubah RSVP sebagai pemilik",
  ])
    expect(html).not.toMatch(new RegExp(`<h2[^>]*>${merged}</h2>`));
  // The summary keeps what the owner acts on; timestamps and the actor move into the history.
  const [summary, history] = html.split("Riwayat perubahan RSVP</h2>") as [
    string,
    string,
  ];
  for (const label of [
    "Nama undangan",
    "Status",
    "Status undangan",
    "Catatan makanan",
    "Catatan tamu",
  ])
    expect(summary).toContain(`>${label}</dt>`);
  for (const label of [
    "Dikirim",
    "Dibuat",
    "Diperbarui",
    "Diubah oleh pemilik",
    "Email pengubah",
    "Alasan perubahan",
  ])
    expect(html).not.toContain(`>${label}</dt>`);
  // The current answer's author is one line, with the reason only when given.
  expect(history).toContain("Diubah oleh owner@example.com · ");
  expect(history).toContain("Alasan: Guest replied by phone");
  expect(summary).not.toContain("owner@example.com");
  expect(history).toMatch(
    new RegExp(`datetime="${rsvpDetail.rsvp.updatedAt}"`, "i"),
  );
  expect(html).toContain(
    `href="/invitations/${rsvpDetail.rsvp.invitation.id}"`,
  );
  expect(html).toMatch(
    /<section (?=[^>]*data-slot="card")(?=[^>]*aria-label="Riwayat perubahan RSVP")/,
  );
  expect(html).not.toMatch(
    /class="[^"]*\b(detail-(section|list|table)|notice)\b/,
  );
});
