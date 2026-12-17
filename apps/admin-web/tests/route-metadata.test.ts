import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
vi.mock("../src/auth/server-session", () => ({ getServerSession: vi.fn() }));
import { metadata as dashboard } from "../app/(protected)/page";
import { metadata as eventContent } from "../app/(protected)/event-content/page";
import { metadata as events } from "../app/(protected)/events/page";
import { metadata as invitations } from "../app/(protected)/invitations/page";
import { metadata as importPage } from "../app/(protected)/invitations/import/page";
import { metadata as newInvitation } from "../app/(protected)/invitations/new/page";
import { metadata as invitation } from "../app/(protected)/invitations/[id]/page";
import { metadata as editInvitation } from "../app/(protected)/invitations/[id]/edit/page";
import { metadata as messages } from "../app/(protected)/messages/page";
import { metadata as reports } from "../app/(protected)/reports/page";
import { metadata as rsvps } from "../app/(protected)/rsvps/page";
import { metadata as distribution } from "../app/(protected)/pengiriman/page";
import { metadata as distributionQueue } from "../app/(protected)/pengiriman/antrean/page";
import { metadata as rsvp } from "../app/(protected)/rsvps/[id]/page";
import { metadata as music } from "../app/(protected)/settings/music/page";
import { metadata as rsvpPolicy } from "../app/(protected)/settings/rsvp/page";
import { metadata as staff } from "../app/(protected)/settings/staff/page";
import { metadata as activity } from "../app/(protected)/settings/activity/page";
import { metadata as messageTemplate } from "../app/(protected)/settings/message-template/page";
import { metadata as newMessageTemplate } from "../app/(protected)/settings/message-template/new/page";
import { metadata as editMessageTemplate } from "../app/(protected)/settings/message-template/[id]/page";
import { metadata as password } from "../app/account/password/page";
import { metadata as checkin } from "../app/checkin/page";
import { metadata as login } from "../app/login/page";
import { metadata as reception } from "../app/reception/page";
import { breadcrumbTrail, navigationGroups } from "../lib/navigation";

const id = "11111111-1111-4111-8111-111111111111";

// Page names from the copy glossary (docs/design/admin-copy-glossary.md §1, §2 and §5).
// The path, when given, is the route whose breadcrumb leaf must open the title.
const routes: [{ title: unknown }, string, string?][] = [
  [dashboard, "Dashboard", "/"],
  [eventContent, "Materi Acara", "/event-content"],
  [events, "Acara", "/events"],
  [invitations, "Undangan", "/invitations"],
  [importPage, "Impor Undangan", "/invitations/import"],
  [newInvitation, "Buat Undangan", "/invitations/new"],
  [invitation, "Detail Undangan", `/invitations/${id}`],
  [editInvitation, "Ubah Undangan", `/invitations/${id}/edit`],
  [distribution, "Pengiriman", "/pengiriman"],
  [distributionQueue, "Antrean Pengiriman", "/pengiriman/antrean"],
  [messages, "Ucapan", "/messages"],
  [reports, "Laporan", "/reports"],
  [rsvps, "RSVP", "/rsvps"],
  [rsvp, "Detail RSVP", `/rsvps/${id}`],
  [music, "Musik Undangan", "/settings/music"],
  [rsvpPolicy, "Aturan RSVP", "/settings/rsvp"],
  [staff, "Staf", "/settings/staff"],
  [messageTemplate, "Template Pesan", "/settings/message-template"],
  [newMessageTemplate, "Buat Template Pesan", "/settings/message-template/new"],
  [
    editMessageTemplate,
    "Ubah Template Pesan",
    `/settings/message-template/${id}`,
  ],
  [activity, "Aktivitas", "/settings/activity"],
  [password, "Ubah Kata Sandi"],
  [checkin, "Belum Punya Akses"],
  [login, "Masuk"],
  [reception, "Belum Punya Akses"],
];

// Owner rule 2026-12-13 (glossary §1): titles, menus and breadcrumbs are Title Case.
const minor = new Set([
  "dan",
  "di",
  "ke",
  "dari",
  "untuk",
  "yang",
  "atau",
  "dengan",
  "pada",
]);
function isIndonesianTitleCase(text: string) {
  return text
    .split(" ")
    .every((word, i) =>
      i > 0 && minor.has(word.toLowerCase())
        ? word === word.toLowerCase()
        : /^[A-Z0-9]/.test(word),
    );
}

it("recognises Indonesian Title Case", () => {
  expect(isIndonesianTitleCase("Ucapan dari Tamu")).toBe(true);
  expect(isIndonesianTitleCase("Detail RSVP")).toBe(true);
  expect(isIndonesianTitleCase("Buat undangan")).toBe(false);
  expect(isIndonesianTitleCase("Tamu Dan Acara")).toBe(false);
});

it.each(routes)("route title is %j → %s", (metadata, title, path) => {
  expect(metadata.title).toBe(title);
  expect(isIndonesianTitleCase(title)).toBe(true);
  if (!path) return;
  const trail = breadcrumbTrail(path);
  for (const crumb of trail)
    expect(isIndonesianTitleCase(crumb.label)).toBe(true);
  // The breadcrumb leaf names the page, so the document title starts with it.
  expect(title.startsWith(trail.at(-1)!.label)).toBe(true);
});

it("writes every navigation label in Title Case", () => {
  const labels = navigationGroups.flatMap((group) => [
    ...(group.label ? [group.label] : []),
    ...group.items.map((item) => item.label),
  ]);
  expect(labels.filter((label) => !isIndonesianTitleCase(label))).toEqual([]);
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

it("writes every literal page heading in Title Case", () => {
  const root = join(__dirname, "..");
  const titles = ["app", "components"]
    .flatMap((dir) =>
      sources(join(root, dir)).flatMap((file) => [
        ...readFileSync(file, "utf8").matchAll(
          /<PageHeader\s[^>]*?\btitle="([^"]+)"/g,
        ),
      ]),
    )
    .map(([, title]) => title!);
  expect(titles.length).toBeGreaterThan(10);
  expect(titles.filter((title) => !isIndonesianTitleCase(title))).toEqual([]);
});
