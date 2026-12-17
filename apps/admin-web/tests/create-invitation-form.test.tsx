import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  usePathname: () => "/invitations/new",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const prepared = vi.hoisted(() => vi.fn());
vi.mock("../components/send-confirmation", async (original) => ({
  ...(await original<typeof import("../components/send-confirmation")>()),
  usePrepared: prepared,
}));
import {
  CreateInvitationForm,
  InvitationCreated,
} from "../components/create-invitation-form";
import { EditInvitationForm } from "../components/edit-invitation-form";
import { WeddingSessionDetails } from "../components/wedding-session-option";
import {
  deadlineHelp,
  deadlineSummary,
  type GeneralDeadline,
} from "../src/invitations/deadline-help";
import { formatWib } from "../src/forms/wib-date-time";
import { detail, events } from "./invitation-fixtures";

const render = (list = events) =>
  renderToStaticMarkup(<CreateInvitationForm events={list} csrfToken="c" />);

it("puts the guest first, then sessions, then the optional phone, without steps or a cover photo", () => {
  const html = render();
  const at = (marker: string) => {
    const index = html.indexOf(marker);
    expect(index, marker).toBeGreaterThan(-1);
    return index;
  };
  expect(at('id="invitee-0"')).toBeLessThan(at('id="category-0"'));
  expect(at('id="category-0"')).toBeLessThan(at("Acara</legend>"));
  expect(at("Acara</legend>")).toBeLessThan(at('id="recipientPhone"'));
  expect(at('id="recipientPhone"')).toBeLessThan(at("Pendamping dan anak"));
  expect(at("Pendamping dan anak")).toBeLessThan(
    at("Nama di undangan dan pesan"),
  );
  expect(at("Nama di undangan dan pesan")).toBeLessThan(
    at("Batas RSVP dan catatan"),
  );
  expect(at('type="submit"')).toBeLessThan(at('id="create-summary-title"'));
  expect(html).not.toContain("create-step");
  expect(html).not.toContain("<img");
});

it("names the single session as included instead of asking to pick it", () => {
  const html = render(events.slice(0, 1));
  expect(html).toContain(
    "<strong>Reception</strong> disertakan secara otomatis",
  );
  expect(html).not.toContain("wedding-session-option");
  expect(html).not.toContain("dari 2 dipilih");
});

it("leaves empty summary rows out until they hold a value", () => {
  const html = render();
  const summary = html.slice(html.indexOf('id="create-summary-title"'));
  expect(summary).toContain("Nama tamu");
  for (const row of ["Acara", "Tamu", "Pihak", "Template pesan", "Batas RSVP"])
    expect(summary).not.toContain(`<dt>${row}</dt>`);
});

it("says what a session is missing in one line", () => {
  const empty = renderToStaticMarkup(
    <WeddingSessionDetails session={events[0]!} compact />,
  );
  expect(empty).toContain("Jadwal dan lokasi belum diisi");
  expect(empty).not.toContain("Tanggal dan jam");
  const known = renderToStaticMarkup(
    <WeddingSessionDetails
      session={{
        ...events[0]!,
        startsAt: "2026-12-25T12:00:00.000Z",
        endsAt: "2026-12-25T14:00:00.000Z",
        venueName: "Balai",
        address: "",
      }}
      compact
    />,
  );
  expect(known).toContain("25 Des 2026 · 19.00–21.00 WIB · Balai");
  expect(known).toContain("Alamat belum diisi");
  expect(known).not.toContain("Jadwal");
});

it("asks for 1 or 2 sessions and counts only once something is picked", () => {
  const html = render();
  expect(html).toContain("Pilih 1 atau 2 acara.");
  expect(html).not.toContain("Pilih satu atau dua acara");
  expect(html).not.toMatch(/\d+ (dari \d+ )?dipilih/);
});

const general = "2026-12-25T16:59:00.000Z";
const at = formatWib(general);

it("names the deadline an invitation follows, telling unset from unavailable", () => {
  const set: GeneralDeadline = { kind: "set", at: general };
  expect(deadlineSummary(null, false, set)).toBe("Batas umum · " + at);
  expect(deadlineSummary(null, false, { kind: "unset" })).toBe(
    "Belum ada batas umum",
  );
  expect(deadlineSummary(null, false, { kind: "unavailable" })).toBe(
    "Batas umum belum bisa dimuat",
  );
  expect(deadlineSummary(null, false)).toBe("Mengikuti batas umum");
  const custom = "2026-12-20T05:00:00.000Z";
  expect(deadlineSummary(custom, false, set)).toBe(
    "Khusus undangan ini · " + formatWib(custom),
  );
  expect(deadlineSummary(null, true, set)).toBe(
    "Tanggal dan jam belum lengkap",
  );
  expect(deadlineHelp(true, set)).toBe(
    `Khusus undangan ini. Kosongkan untuk kembali ke batas umum (${at}).`,
  );
  expect(deadlineHelp(false, set)).toContain(at);
  expect(deadlineHelp(false, { kind: "unset" })).toContain(
    "Belum ada batas umum",
  );
  expect(deadlineHelp(false, { kind: "unavailable" })).toContain(
    "belum bisa dimuat",
  );
  expect(deadlineHelp(false)).toBe("Kosongkan untuk mengikuti batas umum.");
});

it("shows the general deadline on the closed create section", () => {
  const html = renderToStaticMarkup(
    <CreateInvitationForm
      events={events}
      csrfToken="c"
      generalDeadline={{ kind: "set", at: general }}
    />,
  );
  expect(html).toContain('id="deadline-notes-value"');
  expect(html).toContain("Batas umum · " + at);
  expect(html).toContain("Mengikuti batas umum: " + at);
});

const renderEdit = (
  invitation = detail.invitation,
  generalDeadline?: GeneralDeadline,
) =>
  renderToStaticMarkup(
    <EditInvitationForm
      csrfToken="c"
      invitation={invitation}
      generalDeadline={generalDeadline}
    />,
  );

it("edits name and WhatsApp first, with other settings in groups showing current values", () => {
  const html = renderEdit(
    {
      ...detail.invitation,
      allowPlusOne: true,
      maxAdditionalChildren: 2,
      rsvpDeadlineAt: null,
    },
    { kind: "unset" },
  );
  const index = (marker: string) => {
    const i = html.indexOf(marker);
    expect(i, marker).toBeGreaterThan(-1);
    return i;
  };
  expect(index('id="displayName"')).toBeLessThan(index('id="recipientPhone"'));
  expect(index('id="recipientPhone"')).toBeLessThan(
    index("Pendamping dan anak"),
  );
  expect(index("Pendamping dan anak")).toBeLessThan(
    index("Nama di undangan dan pesan"),
  );
  expect(index("Nama di undangan dan pesan")).toBeLessThan(
    index("Batas RSVP dan catatan"),
  );
  expect(html).toContain("1 pendamping · 2 anak tambahan");
  expect(html).toContain("Belum ada batas umum · Ada catatan");
  expect(html).not.toContain("diperbarui oleh pengguna lain");
});

it("marks a saved custom deadline and offers the way back to the general one", () => {
  const custom = "2026-12-20T05:00:00.000Z";
  const html = renderEdit(
    { ...detail.invitation, rsvpDeadlineAt: custom },
    { kind: "set", at: general },
  );
  expect(html).toContain("Khusus undangan ini · " + formatWib(custom));
  expect(html).toContain(`Kosongkan untuk kembali ke batas umum (${at}).`);
});

const invitationId = "11111111-1111-4111-8111-111111111111";
const publicUrl = "https://invite.example.com/i/" + "A".repeat(43);
const created = (owner: boolean) =>
  renderToStaticMarkup(
    <InvitationCreated
      invitationId={invitationId}
      publicUrl={publicUrl}
      guestName="Dita"
      owner={owner}
      csrfToken="c"
    />,
  );
const genericWhatsApp = (html: string) => {
  expect(html).not.toContain("tidak dicatat");
  expect(html).not.toContain("You are invited");
  expect(html).not.toMatch(
    /href="(whatsapp:|https:\/\/(wa\.me|web\.whatsapp\.com|api\.whatsapp\.com))/,
  );
};

it("success offers OWNER the recorded WhatsApp send to the stored number before the link", () => {
  prepared.mockReturnValue([
    {
      invitationId,
      recipientPhone: "6281234567890",
      status: "PENDING",
      needsCheck: false,
    },
    vi.fn(),
    undefined,
  ]);
  const html = created(true);
  expect(prepared).toHaveBeenCalledWith(invitationId, true);
  expect(html).toContain("Dita");
  expect(html).toContain("+6281234567890");
  const send = html.indexOf("Siapkan pesan WhatsApp");
  expect(send).toBeGreaterThan(html.indexOf("Kirim lewat WhatsApp"));
  expect(send).toBeLessThan(html.indexOf('id="created-public-url"'));
  // One primary action: copying the link steps back once WhatsApp leads.
  expect(html).toMatch(/data-variant="secondary"[^>]*>Salin tautan</);
  expect(html).toContain("Bagikan hanya kepada tamu yang dituju.");
  expect(html).toContain(">Buka undangan<");
  expect(html.indexOf("Buat undangan lain")).toBeGreaterThan(send);
  expect(html).toContain(`href="/invitations/${invitationId}"`);
  genericWhatsApp(html);
});

it("success without a stored number, or before it loads, offers only the link to OWNER", () => {
  prepared.mockReturnValue([
    { invitationId, recipientPhone: null },
    vi.fn(),
    undefined,
  ]);
  const blank = created(true);
  expect(blank).toContain("Nomor WhatsApp belum diisi.");
  expect(blank).not.toContain("Siapkan pesan WhatsApp");
  expect(blank).toMatch(/data-variant="default"[^>]*>Salin tautan</);
  genericWhatsApp(blank);
  prepared.mockReturnValue([undefined, vi.fn(), { kind: "unavailable" }]);
  expect(created(true)).toContain("Nomor WhatsApp belum dapat dimuat.");
  prepared.mockReturnValue([undefined, vi.fn(), undefined]);
  const loading = created(true);
  expect(loading).toContain("Memuat nomor WhatsApp…");
  expect(loading).not.toContain("Siapkan pesan WhatsApp");
});

it("success gives other roles the link and the way to manage it, never WhatsApp", () => {
  prepared.mockClear();
  const html = created(false);
  expect(prepared).not.toHaveBeenCalled();
  expect(html).not.toContain("WhatsApp");
  expect(html).toMatch(/data-variant="default"[^>]*>Salin tautan</);
  expect(html).toContain("Bagikan hanya kepada tamu yang dituju.");
  expect(html).toContain(
    `href="/invitations/${invitationId}">Kelola undangan ini</a>`,
  );
  genericWhatsApp(html);
});
