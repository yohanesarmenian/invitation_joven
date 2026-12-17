import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PublicRsvpForm, type PublicRsvpFormProps } from "./public-rsvp-form";
import {
  acceptedRsvp,
  activePass,
  rsvpInvitation,
} from "./public-rsvp.fixtures";

function render(props: Partial<PublicRsvpFormProps> = {}) {
  return renderToStaticMarkup(
    createElement(PublicRsvpForm, {
      invitation: rsvpInvitation,
      initialResult: {
        status: "success",
        data: {
          canEdit: true,
          editBlockedReason: null,
          rsvp: null,
          checkinPass: null,
        },
      },
      submitAction: vi.fn(),
      reloadAction: vi.fn(),
      ...props,
    }),
  );
}

describe("PublicRsvpForm rendering", () => {
  it("renders an unanswered semantic form with native mutually exclusive radios", () => {
    const html = render();
    expect(html).toContain("<form");
    expect(html).toContain('aria-label="RSVP Anda"');
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).not.toContain('checked=""');
    expect(html).not.toContain("<textarea");
    expect(html).toContain("Konfirmasi Kehadiran");
    expect(html).not.toContain("Sesi mana yang akan Anda hadiri?");
    expect(html).not.toContain("Siapa yang akan hadir?");
    expect(html).not.toContain("kebutuhan makanan khusus");
    expect(html).not.toContain("guest-checkin-pass");
    expect(html).toContain("Dengan senang hati hadir");
    expect(html).toContain("Mohon maaf, tidak dapat hadir");
  });
  it("renders accepted confirmation and physical arrival instructions without editable inputs", () => {
    const html = render({
      initialResult: {
        status: "success",
        data: {
          canEdit: true,
          editBlockedReason: null,
          rsvp: acceptedRsvp,
          checkinPass: activePass,
        },
      },
    });
    for (const text of [
      "Holy Matrimony",
      "Reception",
      "08.00–10.00 WIB",
      "11.00–14.00 WIB",
      "No seafood",
    ])
      expect(html).toContain(text);
    expect(html).toContain(
      "<strong>Holy Matrimony</strong><span>08.00–10.00 WIB</span>",
    );
    expect(html).toContain(
      "<strong>Reception</strong><span>11.00–14.00 WIB</span>",
    );
    expect(html).not.toContain("<form");
    expect(html).not.toMatch(
      /Alex Guest|Robin Guest|tamu terkonfirmasi|\d+ orang|Pendamping tambahan|[Pp]asangan|Anak tambahan/,
    );
    expect(html).not.toContain("<textarea");
    expect(html).toContain("Ubah konfirmasi");
    expect(html).toContain("Terima Kasih!");
    expect(html).toContain(
      "Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di lokasi acara.",
    );
    expect(html).not.toContain("QR Check-in");
    expect(html.includes(activePass.qrPayload)).toBe(false);
    expect(html).not.toMatch(
      /guestNote|qrPayload|checkinPass|issuedAt|PENDING/,
    );
  });
  it("omits the companion when the invitation does not permit one", () => {
    const html = render({
      invitation: {
        ...rsvpInvitation,
        rules: { allowPlusOne: false, maxAdditionalChildren: 0 },
      },
      initialResult: {
        status: "success",
        data: {
          canEdit: true,
          editBlockedReason: null,
          rsvp: null,
          checkinPass: null,
        },
      },
    });
    expect(html).not.toContain("Saya hadir bersama pasangan");
    expect(html).not.toContain("Pasangan ikut hadir");
    expect(html).not.toContain("Anak tambahan");
  });
  it("renders saved decline without editable controls or an active pass", () => {
    const html = render({
      initialResult: {
        status: "success",
        data: {
          canEdit: true,
          editBlockedReason: null,
          rsvp: { ...acceptedRsvp, status: "DECLINED" },
          checkinPass: null,
        },
      },
    });
    expect(html).toContain("Terima Kasih Sudah Memberi Kabar");
    expect(html).toContain("Ubah konfirmasi");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("No seafood");
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain("guest-checkin-pass");
    expect(html.includes(activePass.qrPayload)).toBe(false);
  });
  it.each([
    ["DEADLINE_PASSED", null],
    ["DEADLINE_PASSED", acceptedRsvp],
    ["CHECKED_IN", acceptedRsvp],
  ] as const)(
    "offers the couple WhatsApp contact when RSVP is %s",
    (editBlockedReason, rsvp) => {
      const html = render({
        contactPhone: "6281234567890",
        initialResult: {
          status: "success",
          data: { canEdit: false, editBlockedReason, rsvp, checkinPass: null },
        },
      });
      expect(html).toContain("Hubungi pengantin");
      expect(html).toContain(
        'href="whatsapp://send?phone=6281234567890&amp;text=',
      );
      expect(html).toContain(
        "https://web.whatsapp.com/send?phone=6281234567890",
      );
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain("wa.me");
    },
  );
  it("keeps the text fallback when no valid contact is configured", () => {
    for (const contactPhone of [undefined, null, "+6281234567890"]) {
      const html = render({
        contactPhone,
        initialResult: {
          status: "success",
          data: {
            canEdit: false,
            editBlockedReason: "CHECKED_IN",
            rsvp: acceptedRsvp,
            checkinPass: null,
          },
        },
      });
      expect(html).toContain("Hubungi kedua mempelai");
      expect(html).not.toContain("Hubungi pengantin");
      expect(html).not.toContain("whatsapp");
    }
  });
  it("does not offer contact while the guest can answer alone", () => {
    const html = render({ contactPhone: "6281234567890" });
    expect(html).toContain("<form");
    expect(html).not.toContain("Hubungi pengantin");
  });
  it("does not expose a submit form after a failed initial read", () => {
    const html = render({
      initialResult: {
        status: "error",
        error: {
          kind: "api",
          httpStatus: 404,
          code: "INVITATION_NOT_AVAILABLE",
        },
      },
    });
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<form");
    expect(html).not.toContain("guest-checkin-pass");
    expect(html).not.toContain("INVITATION_NOT_AVAILABLE");
    expect(html).toContain("Muat ulang RSVP");
  });
});
