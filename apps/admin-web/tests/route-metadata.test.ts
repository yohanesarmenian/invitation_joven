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
import { metadata as rsvp } from "../app/(protected)/rsvps/[id]/page";
import { metadata as music } from "../app/(protected)/settings/music/page";
import { metadata as staff } from "../app/(protected)/settings/staff/page";
import { metadata as messageTemplate } from "../app/(protected)/settings/message-template/page";
import { metadata as password } from "../app/account/password/page";
import { metadata as checkin } from "../app/checkin/page";
import { metadata as login } from "../app/login/page";
import { metadata as reception } from "../app/reception/page";

// Page names from the copy glossary (docs/design/admin-copy-glossary.md §2 and §5).
it.each([
  [dashboard, "Dashboard"],
  [eventContent, "Materi acara"],
  [events, "Acara"],
  [invitations, "Undangan"],
  [importPage, "Impor undangan"],
  [newInvitation, "Buat undangan"],
  [invitation, "Detail undangan"],
  [editInvitation, "Ubah undangan"],
  [messages, "Ucapan"],
  [reports, "Laporan"],
  [rsvps, "RSVP"],
  [rsvp, "Detail RSVP"],
  [music, "Musik undangan"],
  [staff, "Staf"],
  [messageTemplate, "Templat pesan"],
  [password, "Ubah kata sandi"],
  [checkin, "Buku tamu"],
  [login, "Masuk"],
  [reception, "Penerima tamu"],
])("route title is %j → %s", (metadata, title) => {
  expect(metadata.title).toBe(title);
});
