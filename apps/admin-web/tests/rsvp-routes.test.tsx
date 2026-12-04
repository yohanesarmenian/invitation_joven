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

import RsvpsPage from "../app/(protected)/rsvps/page";
import RsvpDetailPage from "../app/(protected)/rsvps/[id]/page";
import { RsvpDetailContent } from "../components/rsvp-detail-content";
import { RsvpFilters } from "../components/rsvp-filters";
import { RsvpDetail } from "../components/rsvp-detail";
import { RsvpList, RsvpResults } from "../components/rsvp-list";
import { parseRsvpQuery } from "../src/rsvps/query";
import { auth } from "./fixtures";
import { rsvpDetail, rsvpEvents, rsvpList } from "./rsvp-fixtures";

const query = parseRsvpQuery({})!;

beforeEach(() => {
  session.mockReset();
  read.mockReset();
});

it("gates RSVP pages before data access", async () => {
  session.mockResolvedValue({ kind: "unauthenticated" });
  await expect(
    RsvpsPage({ searchParams: Promise.resolve({}) }),
  ).resolves.toBeNull();
  await expect(
    RsvpDetailPage({ params: Promise.resolve({ id: rsvpDetail.rsvp.id }) }),
  ).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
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
    "OWNER",
    "02 Okt 2026, 00.30",
  ])
    expect(html).toContain(value);
  expect(html).toContain("Tanggapan tersimpan");
  expect(html).not.toContain("No RSVP");
  expect(html).not.toContain(`>${rsvpList.items[0]!.id}<`);
  expect(html).not.toContain("qrPayload");
});

it("late RSVP backend 401 redirects; 403 remains bounded", async () => {
  read.mockResolvedValue({ kind: "unauthenticated" });
  await expect(RsvpResults({ query })).rejects.toThrow(
    "redirect:/login?session=ended",
  );
  read.mockResolvedValue({ kind: "forbidden" });
  expect(renderToStaticMarkup(await RsvpResults({ query }))).toContain(
    "Akses RSVP tidak tersedia",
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
    "Ya",
    "Tidak",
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
          id: "11111111-1111-4111-8111-111111111111",
          createdAt: "2026-11-11T03:15:00Z",
          action: "OWNER_OVERRIDE",
          actorCategory: "ADMIN",
          actorRole: "OWNER",
          actorAdminUserId: "22222222-2222-4222-8222-222222222222",
          revision: 123,
          overrideReason: "Reception assistance",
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
    "Perubahan oleh pemilik",
    "Admin terautentikasi (OWNER)",
    "Reception assistance",
    "Dietary requirements",
    "&lt;script&gt;",
  ])
    expect(html).toContain(value);
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("v123");
  expect(html).not.toContain("Accepted v3");
});

it.each([
  ["not-found", "RSVP tidak ditemukan"],
  ["forbidden", "Akses RSVP tidak tersedia"],
  ["unavailable", "RSVP belum dapat dimuat"],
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
  expect(html).toContain("Ubah RSVP sebagai pemilik");
  expect(html).toContain("Data undangan terkait belum tersedia");
  expect(html).not.toContain("<form");
});
