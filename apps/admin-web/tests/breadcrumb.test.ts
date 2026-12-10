import { expect, it } from "vitest";
import { breadcrumbTrail } from "../lib/navigation";

const id = "11111111-1111-4111-8111-111111111111";

it.each([
  ["/", [{ label: "Dashboard" }]],
  ["/invitations", [{ label: "Tamu" }, { label: "Undangan" }]],
  [
    "/invitations/import",
    [
      { label: "Tamu" },
      { label: "Undangan", href: "/invitations" },
      { label: "Impor" },
    ],
  ],
  [
    "/invitations/new",
    [
      { label: "Tamu" },
      { label: "Undangan", href: "/invitations" },
      { label: "Buat" },
    ],
  ],
  [
    `/invitations/${id}`,
    [
      { label: "Tamu" },
      { label: "Undangan", href: "/invitations" },
      { label: "Detail" },
    ],
  ],
  [
    `/invitations/${id}/edit`,
    [
      { label: "Tamu" },
      { label: "Undangan", href: "/invitations" },
      { label: "Detail", href: `/invitations/${id}` },
      { label: "Ubah" },
    ],
  ],
  ["/rsvps", [{ label: "Tamu" }, { label: "RSVP" }]],
  [
    `/rsvps/${id}`,
    [{ label: "Tamu" }, { label: "RSVP", href: "/rsvps" }, { label: "Detail" }],
  ],
  ["/messages", [{ label: "Tamu" }, { label: "Ucapan" }]],
  ["/reports", [{ label: "Tamu" }, { label: "Laporan" }]],
  ["/events", [{ label: "Pengaturan" }, { label: "Acara" }]],
  ["/event-content", [{ label: "Pengaturan" }, { label: "Materi acara" }]],
  ["/settings/music", [{ label: "Pengaturan" }, { label: "Musik" }]],
  ["/settings/staff", [{ label: "Pengaturan" }, { label: "Staf" }]],
])("breadcrumbTrail(%s)", (pathname, trail) => {
  expect(breadcrumbTrail(pathname)).toEqual(trail);
});
