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
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/invitations",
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
import { DetailContent } from "../components/invitation-detail-content";
import { InvitationDetail } from "../components/invitation-detail";
import {
  InvitationList,
  InvitationResults,
} from "../components/invitation-list";
import { parseInvitationQuery } from "../src/invitations/query";
import { auth } from "./fixtures";
import { detail, events, list } from "./invitation-fixtures";
const query = parseInvitationQuery({})!;
beforeEach(() => {
  session.mockReset();
  read.mockReset();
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
    <InvitationList query={query} data={list} />,
  );
  for (const value of [
    "Sample household",
    "Dear sample guests",
    "Pihak Pria",
    "Aktif",
    "Hadir",
    ">3<",
    ">7 kali dibuka<",
    "02 Okt 2026, 00.30",
    "25 Des 2026, 23.59",
  ])
    expect(html).toContain(value);
  expect(html).not.toContain(`>${list.items[0]!.id}<`);
  expect(html).not.toContain("publicUrl");
});
it("keeps one semantic table and one detail link per invitation for responsive rows", () => {
  const html = renderToStaticMarkup(
    <InvitationList query={query} data={list} />,
  );
  expect(html.match(/<table\b/g)).toHaveLength(1);
  expect(html.match(/<tbody\b/g)).toHaveLength(1);
  expect(html.match(/scope="col"/g)).toHaveLength(7);
  expect(html.match(/scope="row"/g)).toHaveLength(list.items.length);
  expect(html).toMatch(/<table data-slot="table" [^>]*role="table"/);
  expect(html).toContain('aria-label="Tabel undangan"');
  expect(html).toContain('aria-describedby="table-help" tabindex="0"');
  expect(html).not.toContain("invitation-table--responsive");
  expect(html).not.toContain("data-label=");
  const identities =
    html.match(/<th [^>]*scope="row" role="rowheader"[\s\S]*?<\/th>/g) ?? [];
  expect(identities).toHaveLength(list.items.length);
  expect(identities[0]?.match(/<a\b/g)).toHaveLength(1);
  expect(identities[0]).toContain(`href="/invitations/${list.items[0]!.id}"`);
  // Secondary row actions sit in the "Aksi untuk {nama}" menu next to the inline copy action.
  expect(html).toContain('aria-label="Aksi untuk Sample household"');
  for (const [href, label] of [
    [`/invitations/${list.items[0]!.id}`, "Lihat"],
    [`/invitations/${list.items[0]!.id}/edit`, "Ubah"],
    [`/invitations/${list.items[0]!.id}#sharing`, "Pesan WhatsApp"],
  ])
    expect(html).toContain(`href="${href}">${label}</a>`);
  expect(html).toMatch(/role="menuitem"[^>]*>Siapkan WhatsApp</);
  expect(identities[0]).toContain(
    '<span data-testid="invitation-name">Sample household</span>',
  );
  expect(html.match(/>Sample household</g)).toHaveLength(1);
  expect(html.match(/Dear sample guests/g)).toHaveLength(1);
  for (const label of [
    "Undangan",
    "Status",
    "Acara",
    "RSVP",
    "Tamu diundang",
    "Riwayat pembukaan",
    "Aksi",
  ])
    expect(html).toMatch(
      new RegExp(`<th [^>]*scope="col" role="columnheader">${label}</th>`),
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
        `data-slot="badge" data-variant="${status === "ARCHIVED" ? "secondary" : "outline"}" class="[^"]*">(<svg[^]*?</svg>)?${statusLabel}</span>`,
      ),
    );
    expect(html).toMatch(
      new RegExp(
        `data-rsvp-status="${rsvpStatus}"><svg[^>]*aria-hidden="true"[^]*?</svg>${rsvpLabel}</span>`,
      ),
    );
    expect(html).toMatch(/<td [^>]*role="cell">0<\/td>/);
    expect(html).toMatch(/<td [^>]*role="cell"><span>Belum dibuka<\/span>/);
    expect(html).toContain("Belum dibuka");
    expect(html).toContain("Ikuti batas waktu umum");
    expect(html).not.toContain("Dear sample guests");
    expect(html).not.toContain("<time");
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
      query={filteredQuery}
      data={{
        ...list,
        page: { ...list.page, number: 2, totalPages: 3, totalItems: 51 },
      }}
    />,
  );
  expect(html).toContain("51 undangan sesuai pencarian dan filter");
  expect(html).toContain("Halaman 2 dari 3");
  for (const [page, label] of [
    [1, "Sebelumnya"],
    [3, "Berikutnya"],
  ] as const) {
    const link = html
      .split("<a ")
      .find((tag) =>
        tag.includes(
          `href="/invitations?page=${page}&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc&amp;status=ARCHIVED&amp;rsvpStatus=PENDING&amp;search=Sample+%26+family"`,
        ),
      );
    expect(link?.split("</a>")[0]).toContain(label);
  }
  expect(html).toMatch(
    /<svg [^>]*data-icon="inline-start"[^>]*>.*?<\/svg>Sebelumnya<\/a>/,
  );
  expect(html).toMatch(/>Berikutnya<svg [^>]*data-icon="inline-end"/);
});
it("links the RSVP summary counts to the matching filter", async () => {
  read.mockResolvedValue({ kind: "ready", data: list });
  const html = renderToStaticMarkup(await InvitationResults({ query }));
  for (const [status, label] of [
    ["ACCEPTED", "Hadir"],
    ["PENDING", "Belum menjawab"],
    ["DECLINED", "Tidak hadir"],
  ])
    expect(html).toMatch(
      new RegExp(
        `href="/invitations[?]page=1&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc&amp;rsvpStatus=${status}#invitation-results-heading"[^>]*><span[^>]*>${label}</span>`,
      ),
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
        query={
          filtered
            ? parseInvitationQuery({ search: "Sample", page: "2" })!
            : query
        }
        data={{ ...list, items: [], page: { ...list.page, totalItems } }}
      />,
    );
    expect(html).toContain(`<h3>${heading}</h3>`);
    expect(html).toContain(`href="${href}">${action}</a>`);
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Aksi untuk");
  },
);
it("late backend 401 redirects; 403 remains bounded", async () => {
  read.mockResolvedValue({ kind: "unauthenticated" });
  await expect(InvitationResults({ query })).rejects.toThrow(
    "redirect:/login?session=ended",
  );
  read.mockResolvedValue({ kind: "forbidden" });
  expect(renderToStaticMarkup(await InvitationResults({ query }))).toContain(
    "Akses undangan tidak tersedia",
  );
});
it("maps detail fields and excludes sensitive values", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      csrfToken="csrf"
      events={events}
      invitation={detail.invitation}
    />,
  );
  for (const value of [
    "Internal note",
    "Sample guest",
    "Sample child",
    "Reception",
    "Old event",
    "Nonaktif",
    "Tambah tamu",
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
it("leads with the edit action and reserves danger styling for destructive actions", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
      csrfToken="csrf"
      events={events}
      invitation={detail.invitation}
    />,
  );
  expect(html.indexOf("Ubah undangan")).toBeLessThan(
    html.indexOf("Tamu dan acara yang dapat dihadiri"),
  );
  // Archiving is reversible, so it is a neutral action; only delete reads as danger.
  expect(html).toMatch(/data-variant="secondary"[^>]*>Arsipkan undangan/);
  expect(html).toMatch(
    /data-variant="destructive-outline"[^>]*>Ganti tautan undangan/,
  );
});
it.each([
  ["not-found", "Undangan tidak ditemukan"],
  ["forbidden", "Akses undangan tidak tersedia"],
  ["unavailable", "Undangan belum dapat dimuat"],
] as const)("renders bounded detail read state %s", async (kind, copy) => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  read.mockResolvedValue({ kind });
  const html = renderToStaticMarkup(
    await DetailContent({
      csrfToken: auth.csrfToken,
      id: detail.invitation.id,
    }),
  );
  expect(html).toContain(copy);
  expect(html).toMatch(/<h1[^>]*>Detail undangan<\/h1>/);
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
      csrfToken: auth.csrfToken,
      id: detail.invitation.id,
    }),
  );
  expect(html.match(/<h1[^>]*>([^<]*)<\/h1>/g)).toEqual([
    expect.stringContaining(`>${detail.invitation.displayName}</h1>`),
  ]);
  expect(html).not.toContain("Detail undangan");
});
it("renders the shadcn table, pagination and empty state", () => {
  const html = renderToStaticMarkup(
    <InvitationList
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
    [1, "Sebelumnya"],
    [3, "Berikutnya"],
  ] as const)
    expect(nav).toMatch(
      new RegExp(
        String.raw`<a (?=[^>]*href="/invitations\?page=${page}&amp;pageSize=25&amp;sortBy=createdAt&amp;sortOrder=desc")(?=[^>]*data-slot="pagination-link")[^>]*>(?:(?!</a>)[\s\S])*${label}`,
      ),
    );

  const empty = renderToStaticMarkup(
    <InvitationList
      query={query}
      data={{ ...list, items: [], page: { ...list.page, totalItems: 0 } }}
    />,
  );
  expect(empty).toMatch(/data-slot="empty"[\s\S]*Belum ada undangan/);
  expect(empty).toContain("Buat undangan pertama atau impor dari Excel.");
});
it("renders every detail section as a shadcn card titled by its original heading", () => {
  const html = renderToStaticMarkup(
    <InvitationDetail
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
