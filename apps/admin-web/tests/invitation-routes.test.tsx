import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const { session, read, general } = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
  general: vi.fn(),
}));
vi.mock("../src/invitations/general-deadline", () => ({
  getGeneralDeadline: general,
}));
vi.mock("../src/auth/server-session", () => ({ getServerSession: session }));
vi.mock("../src/invitations/server-invitations", () => ({
  getInvitations: read,
  getEvents: read,
  getInvitationDetail: read,
  getMessageTemplateOptions: async () => ({ kind: "loaded", templates: [] }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/invitations",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock(
  "../components/ui/dropdown-menu",
  async () => (await import("./inline-ui")).inlineDropdownMenu,
);
import InvitationsPage from "../app/(protected)/invitations/page";
import InvitationDetailPage from "../app/(protected)/invitations/[id]/page";
import { DetailContent } from "../components/invitation-detail-content";
import { InvitationDetail } from "../components/invitation-detail";
import {
  InvitationList,
  InvitationResults,
} from "../components/invitation-list";
import { listHref, parseInvitationQuery } from "../src/invitations/query";
import { withListReturn } from "../lib/list-return";
import type { GeneralDeadline } from "../src/invitations/deadline-help";
import { formatWib } from "../src/forms/wib-date-time";
import { auth } from "./fixtures";
import { detail, events, list } from "./invitation-fixtures";
const query = parseInvitationQuery({})!;
beforeEach(() => {
  session.mockReset();
  read.mockReset();
  general.mockReset();
});
it("invalid URL does not request backend data or echo its contents", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  const html = renderToStaticMarkup(
    await InvitationsPage({
      searchParams: Promise.resolve({ search: "private".repeat(100) }),
    }),
  );
  expect(html).toContain("Pencarian atau filter tidak valid");
  expect(html).not.toContain("private");
  expect(read).not.toHaveBeenCalled();
});
it("maps distinct fields with Jakarta dates and no raw IDs or credentials", () => {
  const html = renderToStaticMarkup(
    <InvitationList csrfToken="test-csrf" owner query={query} data={list} />,
  );
  for (const value of [
    "Sample household",
    "Dear sample guests",
    "Mempelai Pria",
    "Aktif",
    "Hadir",
    ">3<",
    ">7 kali<time",
    ">2 Okt, 00.30</time>",
    "WIB",
  ])
    expect(html).toContain(value);
  expect(html).not.toContain(`>${list.items[0]!.id}<`);
  expect(html).not.toContain("publicUrl");
});
it("keeps one semantic table and one detail link per invitation for responsive rows", () => {
  const html = renderToStaticMarkup(
    <InvitationList csrfToken="test-csrf" owner query={query} data={list} />,
  );
  expect(html.match(/<table\b/g)).toHaveLength(1);
  expect(html.match(/<tbody\b/g)).toHaveLength(1);
  expect(html.match(/scope="col"/g)).toHaveLength(8);
  expect(html.match(/scope="row"/g)).toHaveLength(list.items.length);
  expect(html).toMatch(/<table data-slot="table" [^>]*role="table"/);
  expect(html).toContain('aria-label="Tabel undangan"');
  expect(html).toContain('aria-label="Tabel undangan" tabindex="0"');
  expect(html).not.toContain("invitation-table--responsive");
  expect(html).not.toContain("data-label=");
  const identities =
    html.match(/<th [^>]*scope="row" role="rowheader"[\s\S]*?<\/th>/g) ?? [];
  expect(identities).toHaveLength(list.items.length);
  expect(identities[0]?.match(/<a\b/g)).toHaveLength(1);
  // Row links carry this list page as the detail's way back.
  const back = listHref(query, query.page);
  const detail = withListReturn(`/invitations/${list.items[0]!.id}`, back);
  expect(identities[0]).toContain(`href="${detail}"`);
  // Every row action, sharing included, sits in the one "Aksi untuk {nama}" menu.
  expect(html).toContain('aria-label="Aksi untuk Sample household"');
  for (const [href, label] of [
    [detail, "Lihat"],
    [withListReturn(`/invitations/${list.items[0]!.id}/edit`, back), "Ubah"],
  ])
    expect(html).toContain(`href="${href}">${label}</a>`);
  expect(html).not.toContain("#sharing");
  for (const label of ["Salin tautan", "Salin pesan", "Kirim WhatsApp"])
    expect(html).toMatch(new RegExp(`role="menuitem"[^>]*>${label}<`));
  // The test id rides on the link: no wrapper node per row (DOM budget).
  expect(identities[0]).toMatch(
    /<a [^>]*data-testid="invitation-name"[^>]*>Sample household<\/a>/,
  );
  expect(html.match(/>Sample household</g)).toHaveLength(1);
  expect(html.match(/Dear sample guests/g)).toHaveLength(1);
  for (const label of ["Undangan", "Status", "Acara", "RSVP", "Tamu"])
    expect(html).toMatch(
      new RegExp(`<th [^>]*scope="col" role="columnheader">${label}</th>`),
    );
  expect(html).toMatch(
    /<th [^>]*scope="col" role="columnheader"><span[^>]*>Dibuka<button[^>]*aria-label="Tentang kolom Dibuka"/,
  );
  expect(html).toMatch(
    /<th [^>]*scope="col" role="columnheader"><span class="sr-only">Aksi<\/span><\/th>/,
  );
  expect(html).toMatch(/<td [^>]*data-testid="invitation-eligibility"/);
  expect(html).not.toContain("scroll the table horizontally");
});
it.each([
  ["ACTIVE", "PENDING", "Aktif", "Belum menjawab"],
  ["ARCHIVED", "ACCEPTED", "Diarsipkan", "Hadir"],
  ["ACTIVE", "DECLINED", "Aktif", "Tidak hadir"],
] as const)(
  "retains %s/%s status, zero counts and missing activity",
  (status, rsvpStatus, statusLabel, rsvpLabel) => {
    const html = renderToStaticMarkup(
      <InvitationList
        csrfToken="test-csrf"
        owner
        query={query}
        data={{
          ...list,
          items: [
            {
              ...list.items[0]!,
              status,
              rsvpStatus,
              greetingName: null,
              inviteeCount: 0,
              openCount: 0,
              lastOpenedAt: null,
              rsvpDeadlineAt: null,
            },
          ],
        }}
      />,
    );
    expect(html).toMatch(
      new RegExp(
        `data-slot="badge" data-variant="${status === "ARCHIVED" ? "muted" : "outline"}" class="[^"]*">(<svg[^]*?</svg>)?${statusLabel}</span>`,
      ),
    );
    expect(html).toMatch(
      new RegExp(
        `data-rsvp-status="${rsvpStatus}"><svg[^>]*aria-hidden="true"[^]*?</svg>${rsvpLabel}</span>`,
      ),
    );
    expect(html).toMatch(/<td [^>]*role="cell">0<\/td>/);
    expect(html).toMatch(
      /<td [^>]*role="cell"><span class="text-muted-foreground">Belum dibuka<\/span>/,
    );
    expect(html).not.toContain("Dear sample guests");
    expect(html).not.toContain("<time");
  },
);
it("names an archived invitation in its row while the Status column is hidden", () => {
  const archived = { ...list.items[0]!, status: "ARCHIVED" as const };
  const html = renderToStaticMarkup(
    <InvitationList
      csrfToken="test-csrf"
      owner
      query={query}
      data={{ ...list, items: [archived, list.items[0]!] }}
    />,
  );
  const [archivedRow, activeRow] =
    html.match(/<th [^>]*scope="row"[\s\S]*?<\/th>/g) ?? [];
  expect(archivedRow).toMatch(/class="xl:hidden">Diarsipkan · </);
  expect(activeRow).not.toContain("Diarsipkan");
});

it.each([
  { owner: true, statuses: ["ARCHIVED", "ACTIVE"], selectable: [true, true] },
  { owner: true, statuses: ["ACTIVE", "ACTIVE"], selectable: [true, true] },
  {
    owner: false,
    statuses: ["ACTIVE", "ARCHIVED"],
    selectable: [false, false],
  },
  {
    owner: false,
    statuses: ["ARCHIVED", "ARCHIVED"],
    selectable: [false, false],
  },
] as const)(
  "offers selection on active and archived rows for owners only (owner $owner, $statuses)",
  ({ owner, statuses, selectable }) => {
    const items = statuses.map((status, index) => ({
      ...list.items[0]!,
      id: `${index}${list.items[0]!.id.slice(1)}`,
      displayName: `Row ${index}`,
      status,
    }));
    const html = renderToStaticMarkup(
      <InvitationList
        csrfToken="test-csrf"
        owner={owner}
        query={query}
        data={{ ...list, items }}
      />,
    );
    items.forEach(({ displayName }, index) =>
      expect(html.includes(`aria-label="Pilih ${displayName}"`)).toBe(
        selectable[index],
      ),
    );
    // No eligible row means no selection column at all: the table starts with the name.
    const firstHeader = html.match(
      /<th [^>]*scope="col"[^>]*>([\s\S]*?)<\/th>/,
    )![1];
    if (selectable.some(Boolean))
      expect(firstHeader).toContain(
        statuses[0] !== statuses[1]
          ? 'aria-label="Pilih semua undangan aktif di halaman ini"'
          : 'aria-label="Pilih semua di halaman ini"',
      );
    else expect(firstHeader).toBe("Undangan");
  },
);

it("retains filtered totals and query parameters in both pagination links", () => {
  const filteredQuery = parseInvitationQuery({
    search: "Sample & family",
    status: "ARCHIVED",
    rsvpStatus: "PENDING",
    page: "2",
  })!;
  const html = renderToStaticMarkup(
    <InvitationList
      csrfToken="test-csrf"
      owner
      query={filteredQuery}
      data={{
        ...list,
        page: { ...list.page, number: 2, totalPages: 3, totalItems: 51 },
      }}
    />,
  );
  expect(html).toContain("26–26 dari 51 undangan");
  for (const [page, label] of [
    [1, "Halaman sebelumnya"],
    [3, "Halaman berikutnya"],
  ] as const) {
    const link = html
      .split("<a ")
      .find((tag) =>
        tag.includes(
          `href="/invitations?page=${page}&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc&amp;status=ARCHIVED&amp;rsvpStatus=PENDING&amp;search=Sample+%26+family"`,
        ),
      );
    // The aria-label names the link. Phones show only the decorative chevron.
    expect(link?.split("</a>")[0]).toContain(`aria-label="${label}"`);
    expect(link?.split("</a>")[0]).toMatch(/<svg[^>]*aria-hidden="true"/);
  }
});
it("opens with a four-card KPI row above the list", async () => {
  read.mockResolvedValue({ kind: "ready", data: list });
  const html = renderToStaticMarkup(
    await InvitationResults({ query, owner: true, csrfToken: "test-csrf" }),
  );
  const grid = html.match(
    /aria-label="Ringkasan undangan aktif"><dl[\s\S]*?<\/dl>/,
  )?.[0];
  const cards = [
    ...(grid ?? "").matchAll(
      /data-testid="metric"[^>]*><dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g,
    ),
  ].map((match) => [match[1], match[2]]);
  expect(cards).toEqual([
    ["Undangan", "1"],
    ["Tamu diundang", "3"],
    ["Sudah dibuka", "1"],
    ["Belum menjawab", "0"],
  ]);
  expect(html.indexOf("Ringkasan undangan aktif")).toBeLessThan(
    html.indexOf("Tabel undangan"),
  );
});
it.each([
  [false, 0, "Belum ada undangan", "/invitations/new", "Buat undangan"],
  [true, 0, "Tidak ada undangan yang cocok", "/invitations", "Hapus filter"],
  [
    true,
    1,
    "Tidak ada undangan di halaman ini",
    "/invitations?page=1&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc&amp;search=Sample",
    "Halaman pertama",
  ],
] as const)(
  "retains the empty result recovery for filtered=%s total=%s",
  (filtered, totalItems, heading, href, action) => {
    const html = renderToStaticMarkup(
      <InvitationList
        csrfToken="test-csrf"
        owner
        query={
          filtered
            ? parseInvitationQuery({ search: "Sample", page: "2" })!
            : query
        }
        data={{ ...list, items: [], page: { ...list.page, totalItems } }}
      />,
    );
    expect(html).toContain(`<h2>${heading}</h2>`);
    expect(html).toContain(`href="${href}">${action}</a>`);
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Aksi untuk");
  },
);
it("late backend 401 redirects; 403 remains bounded", async () => {
  read.mockResolvedValue({ kind: "unauthenticated" });
  await expect(
    InvitationResults({ query, owner: true, csrfToken: "test-csrf" }),
  ).rejects.toThrow("redirect:/login?session=ended");
  read.mockResolvedValue({ kind: "forbidden" });
  expect(
    renderToStaticMarkup(
      await InvitationResults({ query, owner: true, csrfToken: "test-csrf" }),
    ),
  ).toContain("Akses tidak tersedia");
});
it("maps detail fields and excludes sensitive values", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      owner
      csrfToken="csrf"
      events={events}
      invitation={detail.invitation}
    />,
  );
  for (const value of [
    "Internal note",
    "Sample guest",
    "Reception",
    "Old event",
    "Nonaktif",
    "Daftar tamu",
    "Simpan pilihan acara",
    "Hadir",
    "2 seluruhnya, 1 disembunyikan",
  ])
    expect(html).toContain(value);
  for (const value of [
    // Internal rotation counter; owners act on it via the link actions, not a number.
    "Versi token publik",
    "publicTokenHash",
    "tokenHash",
    "qrPayload",
    "sessionToken",
    "csrf",
    "publicUrl",
  ])
    expect(html).not.toContain(value);
});
it.each<[string, Partial<typeof detail.invitation>, boolean, boolean]>([
  ["an unanswered active invitation", { rsvp: null }, true, true],
  [
    "a pending answer row",
    { rsvp: { ...detail.invitation.rsvp!, status: "PENDING" } },
    true,
    true,
  ],
  ["a saved answer", {}, true, false],
  ["an archived invitation", { rsvp: null, status: "ARCHIVED" }, true, false],
  ["sessions without RSVP", { rsvp: null, rsvpRequired: false }, true, false],
  ["a non-owner", { rsvp: null }, false, false],
])("offers Isi RSVP for %s: %s", (_, change, owner, shown) => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      owner={owner}
      csrfToken="csrf"
      events={events}
      invitation={{ ...detail.invitation, rsvpRequired: true, ...change }}
    />,
  );
  expect(html.includes("Isi RSVP")).toBe(shown);
  // A first answer never offers to replace one: edits live on the RSVP detail page.
  expect(html).not.toContain("Ubah RSVP");
});
it.each<[string, string | null, GeneralDeadline | undefined, string]>([
  [
    "a custom deadline",
    "2027-01-09T12:30:00.000Z",
    { kind: "set", at: "2026-12-25T16:59:59.000Z" },
    "Khusus undangan ini · " + formatWib("2027-01-09T12:30:00.000Z"),
  ],
  [
    "the general deadline",
    null,
    { kind: "set", at: "2026-12-25T16:59:59.000Z" },
    "Batas umum · " + formatWib("2026-12-25T16:59:59.000Z"),
  ],
  ["no general deadline", null, { kind: "unset" }, "Belum ada batas umum"],
  [
    "an unreadable policy",
    null,
    { kind: "unavailable" },
    "Batas waktu umum belum dapat dimuat",
  ],
  ["a non-owner", null, undefined, "Mengikuti batas umum"],
])(
  "shows the effective RSVP deadline for %s",
  (_, rsvpDeadlineAt, generalDeadline, text) => {
    const html = renderToStaticMarkup(
      <InvitationDetail
        owner
        csrfToken="csrf"
        events={events}
        invitation={{ ...detail.invitation, rsvpDeadlineAt }}
        generalDeadline={generalDeadline}
      />,
    );
    expect(html).toContain(text);
  },
);
it("reads the general deadline on the detail page for owners only", async () => {
  const params = Promise.resolve({ id: detail.invitation.id });
  const searchParams = Promise.resolve({});
  general.mockResolvedValue({ kind: "unset" });
  session.mockResolvedValue({
    kind: "authenticated",
    auth: {
      ...auth,
      user: {
        ...auth.user,
        role: "INVITATION_MANAGER",
        roles: ["INVITATION_MANAGER"],
        isPrimaryOwner: false,
      },
    },
  });
  await InvitationDetailPage({ params, searchParams });
  expect(general).not.toHaveBeenCalled();
  session.mockResolvedValue({ kind: "authenticated", auth });
  await InvitationDetailPage({ params, searchParams });
  expect(general).toHaveBeenCalledOnce();
});
it("passes the owner's general deadline into the detail body", async () => {
  read
    .mockResolvedValueOnce({
      kind: "ready",
      data: {
        ...detail,
        invitation: { ...detail.invitation, rsvpDeadlineAt: null },
      },
    })
    .mockResolvedValueOnce({ kind: "ready", data: { events } });
  const html = renderToStaticMarkup(
    await DetailContent({
      owner: true,
      csrfToken: auth.csrfToken,
      id: detail.invitation.id,
      generalDeadline: Promise.resolve({ kind: "unavailable" }),
    }),
  );
  expect(html).toContain("Batas waktu umum belum dapat dimuat");
});
it.each([
  ["a Tanpa RSVP invitation", true, true, 2],
  ["an ordinary Hadir invitation", true, false, 0],
  ["a non-owner", false, true, 0],
])(
  "marks Tanpa RSVP next to Hadir for %s",
  async (_, owner, guestSelfServiceDisabled, badges) => {
    read
      .mockResolvedValueOnce({
        kind: "ready",
        data: {
          ...detail,
          invitation: {
            ...detail.invitation,
            rsvp: { ...detail.invitation.rsvp!, guestSelfServiceDisabled },
          },
        },
      })
      .mockResolvedValueOnce({ kind: "ready", data: { events } });
    const html = renderToStaticMarkup(
      await DetailContent({
        owner,
        csrfToken: auth.csrfToken,
        id: detail.invitation.id,
      }),
    );
    expect(
      html.match(/data-guest-rsvp-off[^>]*>Tanpa RSVP dari tamu</g) ?? [],
    ).toHaveLength(badges);
  },
);
it("leads with the edit action and reserves danger styling for destructive actions", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      owner
      csrfToken="csrf"
      events={events}
      invitation={detail.invitation}
    />,
  );
  expect(html.indexOf("Ubah undangan")).toBeLessThan(
    html.indexOf("Tamu dan acara"),
  );
  // Archive is reversible (Pulihkan), so it stays neutral; a new link breaks the old one, so it is danger.
  expect(html).toMatch(/data-variant="secondary"[^>]*>Arsipkan undangan/);
  expect(html).toMatch(
    /data-variant="destructive-outline"[^>]*>Ganti tautan undangan/,
  );
});
it.each([
  ["not-found", "Undangan tidak ditemukan"],
  ["forbidden", "Akses tidak tersedia"],
  ["unavailable", "Belum dapat memuat undangan"],
] as const)("renders bounded detail read state %s", async (kind, copy) => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  read.mockResolvedValue({ kind });
  const html = renderToStaticMarkup(
    await DetailContent({
      owner: true,
      csrfToken: auth.csrfToken,
      id: detail.invitation.id,
    }),
  );
  expect(html).toContain(copy);
  expect(html).toMatch(/<h1[^>]*>Detail Undangan<\/h1>/);
  expect(html).not.toContain("Private backend diagnostic");
  expect(html).not.toContain("publicUrl");
  expect(html).not.toContain("qrPayload");
});
it("titles a loaded detail page with the invitation name", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  read
    .mockResolvedValueOnce({ kind: "ready", data: detail })
    .mockResolvedValueOnce({ kind: "ready", data: { events } });
  const html = renderToStaticMarkup(
    await DetailContent({
      owner: true,
      csrfToken: auth.csrfToken,
      id: detail.invitation.id,
    }),
  );
  expect(html.match(/<h1[^>]*>([^<]*)<\/h1>/g)).toEqual([
    expect.stringContaining(`>${detail.invitation.displayName}</h1>`),
  ]);
  expect(html).not.toContain("Detail Undangan");
});
it("renders the shadcn table, pagination and empty state", () => {
  const html = renderToStaticMarkup(
    <InvitationList
      csrfToken="test-csrf"
      owner
      query={query}
      data={{ ...list, page: { ...list.page, number: 2, totalPages: 3 } }}
    />,
  );
  expect(html).toMatch(
    /<div data-slot="table-container"[^>]*role="region" aria-label="Tabel undangan"[^>]*><table data-slot="table"/,
  );
  const nav = html.match(
    /<nav [^>]*aria-label="Navigasi halaman undangan"[^>]*>[\s\S]*?<\/nav>/,
  )?.[0];
  expect(nav).toContain('data-slot="pagination"');
  for (const [page, label] of [
    [1, "Halaman sebelumnya"],
    [3, "Halaman berikutnya"],
  ] as const)
    expect(nav).toMatch(
      new RegExp(
        String.raw`<a (?=[^>]*href="/invitations\?page=${page}&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc")(?=[^>]*aria-label="${label}")`,
      ),
    );

  const empty = renderToStaticMarkup(
    <InvitationList
      csrfToken="test-csrf"
      owner
      query={query}
      data={{ ...list, items: [], page: { ...list.page, totalItems: 0 } }}
    />,
  );
  expect(empty).toMatch(/data-slot="empty"[\s\S]*Belum ada undangan/);
  expect(empty).toContain("Buat undangan satu per satu atau impor dari Excel.");
  expect(empty).toContain('href="/invitations/import">Impor dari Excel</a>');
});
it("renders every detail section as a shadcn card titled by its original heading", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      owner
      csrfToken="csrf"
      events={events}
      invitation={detail.invitation}
    />,
  );
  for (const id of [
    "invitation-overview",
    "invitation-sharing-heading",
    "invitation-activity",
  ]) {
    expect(html).toMatch(
      new RegExp(
        `<section (?=[^>]*data-slot="card")(?=[^>]*aria-labelledby="${id}")`,
      ),
    );
    expect(html).toMatch(
      new RegExp(
        `<h2 (?=[^>]*data-slot="card-title")(?=[^>]*id="${id}")(?=[^>]*tabindex="-1")`,
      ),
    );
  }
  expect(html).toMatch(
    /<section (?=[^>]*data-slot="card")(?=[^>]*id="sharing")/,
  );
  for (const heading of [
    "Riwayat undangan",
    "Pengaturan undangan",
    "Tautan, arsip, dan penghapusan",
  ])
    expect(html).toMatch(
      new RegExp(`<h2 [^>]*data-slot="card-title"[^>]*>${heading}</h2>`),
    );
  // InviteeEventManagement still renders its own legacy sections.
  expect(html).not.toMatch(/class="[^"]*\bdetail-list\b/);
});
