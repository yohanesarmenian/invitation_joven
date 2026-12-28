import { createServer, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createWishesFixture,
  type WishesFixture,
  type WishWrite,
} from "./wishes-fixture";
import { typographyFixtures } from "./typography-fixtures";
import type {
  PublicInvitationResponse,
  PublicRsvpReadResponse,
  SubmitPublicRsvpRequest,
} from "../../../packages/api-client/src/index";

// Test-only harness. Not production API configuration: the real API uses port
// 4000 and is never started by this suite.
const MOCK_HOST = "127.0.0.1";
const MOCK_PORT = Number(process.env.INVITATION_MOCK_API_PORT ?? 4010);
const PUBLIC_INVITATION_PATH_PREFIX = "/api/public/invitations/";

// Test-only credentials. Not secrets, not derived from CREDENTIAL_SECRET.
// The per-mode credential selects the mock response; everything else succeeds.
export const TEST_PUBLIC_CREDENTIAL = "A".repeat(43);
export const TEST_UNAVAILABLE_CREDENTIAL = "B".repeat(43);
export const TEST_MALFORMED_CREDENTIAL = "C".repeat(43);
// Music is off unless the credential asks for it, as when an admin disables it.
export const TEST_MUSIC_CREDENTIAL = "M".repeat(43);
export const TEST_SILENT_MUSIC_CREDENTIAL = "S".repeat(43);
// Pemberkatan-only guests need no RSVP (N); mixed guests answer for the reception only (X).
export const TEST_NO_RSVP_CREDENTIAL = "N".repeat(43);
export const TEST_MIXED_RSVP_CREDENTIAL = "X".repeat(43);

const publicInvitationFixture: PublicInvitationResponse = {
  invitation: {
    displayName: "Test Household",
    greetingName: "Test Guest",
    // 4B2-A development baseline: the owner-approved temporary deadline.
    rsvpDeadlineAt: "2026-12-25T00:00:00.000Z",
    rsvpRequired: true,
    rsvpContactPhone: null,
    events: [
      {
        id: "event-test-1",
        slug: "holy-matrimony",
        name: "Holy Matrimony Test",
        endsAt: null,
        startsAt: "2027-01-09T01:00:00.000Z",
        venueName: "Test Church",
        address: "1 Test Street",
        googleMapsUrl: "https://maps.example.test/church",
        rsvpRequired: true,
      },
      {
        id: "event-test-2",
        slug: "reception",
        name: "Reception Test",
        endsAt: null,
        startsAt: "2027-01-09T05:00:00.000Z",
        venueName: "Test Ballroom",
        address: "2 Test Avenue",
        googleMapsUrl: "https://maps.example.test/reception",
        rsvpRequired: true,
      },
    ],
    invitees: [
      {
        id: "invitee-test-1",
        fullName: "Test Guest",
        category: "ADULT",
      },
    ],
    rules: {
      allowPlusOne: true,
      maxAdditionalChildren: 0,
    },
    rsvp: null,
  },
};

if (process.env.INVITATION_MOCK_PRESENTATION === "official-preview") {
  Object.assign(publicInvitationFixture.invitation, {
    rsvpDeadlineAt: "2027-01-08T16:59:00.000Z",
  });
  Object.assign(publicInvitationFixture.invitation.events[0]!, {
    name: "Sakramen Pernikahan",
    endsAt: "2027-01-09T03:00:00.000Z",
    venueName: "Gereja St. Paulus Depok",
    address:
      "Jl. Melati No. 4, Depok, Kec. Pancoran Mas, Kota Depok, Jawa Barat 16431",
  });
  Object.assign(publicInvitationFixture.invitation.events[1]!, {
    name: "Resepsi Pernikahan",
    startsAt: "2027-01-09T04:00:00.000Z",
    endsAt: "2027-01-09T07:00:00.000Z",
    venueName: "Ballroom The Margo Hotel",
    address:
      "Jl. Margonda No. 358, Kemiri Muka, Kecamatan Beji, Kota Depok, Jawa Barat 16424",
  });
}

// Explicit local owner preview only. Regression suites keep their deterministic
// test names/URLs. These Figma details are not persisted or published to the API.
if (process.env.INVITATION_MOCK_PRESENTATION === "figma") {
  Object.assign(publicInvitationFixture.invitation, {
    displayName: "Jo & Venta local preview",
    greetingName: "Family & Friends",
    rsvpDeadlineAt: "2026-12-25T16:59:59.000Z",
    rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
    invitees: [
      { id: "invitee-test-1", fullName: "Invited Guest", category: "ADULT" },
    ],
  });
  Object.assign(publicInvitationFixture.invitation.events[0]!, {
    name: "Holy Matrimony",
    venueName: "Gereja Katolik Paroki Santo Paulus, Depok",
    address: "Jl. Melati No.4, Depok, Kota Depok, Jawa Barat",
    googleMapsUrl: "https://maps.app.goo.gl/WuDNWnbfAvYZRmZU9",
  });
  Object.assign(publicInvitationFixture.invitation.events[1]!, {
    name: "Wedding Reception",
    venueName: "The Margo Hotel Ballroom",
    address: "Jl. Margonda No.358, Kota Depok, Jawa Barat",
    googleMapsUrl: "https://maps.app.goo.gl/rTYGg9rKUUkKBo8HA",
  });
}

// Mirrors the real public error envelope for an unavailable invitation. Carries
// no credential, no archive/expiry reason, and no invitation data.
const unavailableEnvelope = {
  error: {
    code: "INVITATION_NOT_AVAILABLE",
    message: "Resource not found",
    details: null,
  },
  requestId: "mock-request-id",
  timestamp: "2027-01-01T00:00:00.000Z",
};

// Structurally plausible but contract-violating: `events` must be an array, so
// the 5A runtime guard rejects this 200 and the error boundary must render.
const malformedInvitationFixture = {
  invitation: {
    ...publicInvitationFixture.invitation,
    events: "not-an-array",
  },
};

// Counts public invitation retrievals only; control endpoints never increment.
let publicInvitationRequestCount = 0;
let invitationFailing = false;
let rsvpState: PublicRsvpReadResponse["rsvp"] = null;
let editBlockedReason: PublicRsvpReadResponse["editBlockedReason"] = null;
let checkinPass: PublicRsvpReadResponse["checkinPass"] = null;
let passSequence = 0;
function syncPass() {
  if (rsvpState?.status !== "ACCEPTED") checkinPass = null;
  else if (!checkinPass) {
    passSequence += 1;
    checkinPass = {
      status: "ACTIVE",
      issuedAt: "2026-09-30T00:00:00Z",
      // Deliberately synthetic, local-only test credentials.
      qrPayload: `fixture-pass-${passSequence}-`.padEnd(43, "x"),
    };
  }
}
type RsvpWrite =
  | SubmitPublicRsvpRequest
  | { expectedVersion: number; dietaryNotes: string | null };
let rsvpRequests: RsvpWrite[] = [];
let rsvpRules = publicInvitationFixture.invitation.rules;
let rsvpDelayMs = 0;
let rsvpFailure: {
  status: number;
  code: string;
  method: "GET" | "PUT" | "PATCH";
} | null = null;
let dropRsvpReadResponse = false;
let rsvpReadFailure: Pick<
  NonNullable<typeof rsvpFailure>,
  "status" | "code"
> | null = null;
let nextRsvpVersion: number | null = null;
let rsvpReadCount = 0;
let dropRsvpResponse = false;
let rsvpDeadlineAt = publicInvitationFixture.invitation.rsvpDeadlineAt;
let rsvpContactPhone: string | null = null;
let guestSelfServiceDisabled = false;
let wishes = createWishesFixture();

function pemberkatanInvitation(withReception: boolean) {
  const [blessing, reception] = publicInvitationFixture.invitation.events;
  const pemberkatan = {
    ...blessing!,
    name: "Pemberkatan",
    rsvpRequired: false,
  };
  return withReception
    ? { events: [pemberkatan, reception!] }
    : { rsvpRequired: false, rsvpDeadlineAt: null, events: [pemberkatan] };
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", `http://${MOCK_HOST}`);

  const musicCredential = pathname.match(
    /^\/api\/public\/invitations\/([^/]+)\/music$/,
  )?.[1];
  if (request.method === "GET" && musicCredential) {
    const volume =
      musicCredential === TEST_MUSIC_CREDENTIAL
        ? 20
        : musicCredential === TEST_SILENT_MUSIC_CREDENTIAL
          ? 0
          : undefined;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(
        volume === undefined
          ? { track: null, volume: 20 }
          : { track: "default", volume },
      ),
    );
    return;
  }
  if (
    request.method === "GET" &&
    /^\/api\/public\/invitations\/[^/]+\/music\/default$/.test(pathname)
  ) {
    const audio = readFileSync(
      resolve(process.cwd(), "../api/assets/heyjo-piano-strings.wav"),
    );
    response.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": audio.length,
    });
    response.end(audio);
    return;
  }

  if (request.method === "GET" && pathname === "/__health") {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
    return;
  }

  if (request.method === "GET" && pathname === "/__count") {
    sendJson(response, 200, { count: publicInvitationRequestCount });
    return;
  }

  if (request.method === "POST" && pathname === "/__reset") {
    publicInvitationRequestCount = 0;
    invitationFailing = false;
    wishes = createWishesFixture();
    rsvpState = null;
    editBlockedReason = null;
    checkinPass = null;
    passSequence = 0;
    rsvpRequests = [];
    rsvpRules = publicInvitationFixture.invitation.rules;
    rsvpDelayMs = 0;
    rsvpFailure = null;
    rsvpReadFailure = null;
    dropRsvpReadResponse = false;
    nextRsvpVersion = null;
    rsvpReadCount = 0;
    dropRsvpResponse = false;
    rsvpDeadlineAt = publicInvitationFixture.invitation.rsvpDeadlineAt;
    rsvpContactPhone = null;
    guestSelfServiceDisabled = false;
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method === "POST" && pathname === "/__invitation-failure") {
    let json = "";
    for await (const chunk of request) json += String(chunk);
    invitationFailing = (JSON.parse(json) as { failing: boolean }).failing;
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && pathname === "/__wishes-fixture") {
    let json = "";
    for await (const chunk of request) json += String(chunk);
    wishes.configure(TEST_PUBLIC_CREDENTIAL, JSON.parse(json) as WishesFixture);
    sendJson(response, 200, { ok: true });
    return;
  }
  if (request.method === "GET" && pathname === "/__wishes-state") {
    sendJson(response, 200, wishes.state());
    return;
  }
  if (
    request.method === "GET" &&
    /^\/api\/public\/invitations\/[^/]+\/venue-content$/.test(pathname)
  ) {
    const directory = process.env.VENUE_CONTENT_DIRECTORY;
    const items: unknown[] = [];
    if (directory && pathname.includes("V".repeat(43))) {
      const parking = JSON.parse(
        readFileSync(resolve(directory, "parking.json"), "utf8"),
      );
      const rundown = JSON.parse(
        readFileSync(resolve(directory, "rundown.json"), "utf8"),
      );
      const eventId = "22222222-2222-4222-8222-222222222222";
      const guide = parking.guides.find(
        (guide: { eventId: string }) => guide.eventId === eventId,
      );
      const schedule = rundown.schedules.find(
        (schedule: { eventId: string }) => schedule.eventId === eventId,
      );
      items.push({
        eventId,
        eventName: "Reception Test",
        content: {
          parking:
            parking.status === "published" && guide
              ? {
                  title: guide.title,
                  instructions: guide.instructions,
                  mapAssetId: null,
                  mapAlt: "",
                  pdfAssetId: null,
                  googleMapsUrl: guide.googleMapsUrl,
                }
              : null,
          rundown:
            rundown.status === "published" && schedule
              ? { title: schedule.title, items: schedule.items }
              : null,
        },
      });
    }
    sendJson(response, 200, { items });
    return;
  }

  const wishPath = /^\/api\/public\/invitations\/([\w-]{43})\/wishes$/.exec(
    pathname,
  );
  if (wishPath) {
    const credential = wishPath[1]!;
    if (
      credential === TEST_UNAVAILABLE_CREDENTIAL ||
      credential === TEST_MALFORMED_CREDENTIAL
    ) {
      sendJson(response, 404, unavailableEnvelope);
    } else if (request.method === "GET") {
      const result = wishes.read(credential);
      sendJson(response, result.status, result.body);
    } else if (request.method === "PUT") {
      let json = "";
      for await (const chunk of request) json += String(chunk);
      const typography = typographyFixtures.find(
        (fixture) => fixture.credential === credential,
      );
      const invitationName = typography
        ? (typography.greetingName ?? typography.name)
        : (publicInvitationFixture.invitation.greetingName ??
          publicInvitationFixture.invitation.displayName);
      const result = wishes.write(
        credential,
        JSON.parse(json) as WishWrite,
        invitationName,
      );
      if ("drop" in result && result.drop) response.destroy();
      else sendJson(response, result.status, result.body);
    } else sendJson(response, 405, { error: { code: "METHOD_NOT_ALLOWED" } });
    return;
  }
  if (request.method === "POST" && pathname === "/__rsvp-fixture") {
    let json = "";
    for await (const chunk of request) json += String(chunk);
    const fixture = JSON.parse(json) as {
      rsvp?: PublicRsvpReadResponse["rsvp"];
      editBlockedReason?: PublicRsvpReadResponse["editBlockedReason"];
      checkinPass?: PublicRsvpReadResponse["checkinPass"];
      rules?: PublicInvitationResponse["invitation"]["rules"];
      delayMs?: number;
      failure?: typeof rsvpFailure;
      readFailure?: typeof rsvpReadFailure;
      dropReadResponse?: boolean;
      nextVersion?: number;
      dropResponse?: boolean;
      deadline?: string | null;
      contactPhone?: string | null;
      guestSelfServiceDisabled?: boolean;
    };
    if (fixture.rsvp !== undefined) rsvpState = fixture.rsvp;
    if (fixture.editBlockedReason !== undefined)
      editBlockedReason = fixture.editBlockedReason;
    syncPass();
    if (fixture.checkinPass !== undefined) checkinPass = fixture.checkinPass;
    if (fixture.rules) rsvpRules = fixture.rules;
    rsvpDelayMs = fixture.delayMs ?? 0;
    rsvpFailure = fixture.failure ?? null;
    rsvpReadFailure = fixture.readFailure ?? null;
    dropRsvpReadResponse = fixture.dropReadResponse ?? false;
    nextRsvpVersion = fixture.nextVersion ?? null;
    dropRsvpResponse = fixture.dropResponse ?? false;
    if (fixture.deadline !== undefined) rsvpDeadlineAt = fixture.deadline;
    if (fixture.contactPhone !== undefined)
      rsvpContactPhone = fixture.contactPhone;
    if (fixture.guestSelfServiceDisabled !== undefined)
      guestSelfServiceDisabled = fixture.guestSelfServiceDisabled;
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "GET" && pathname === "/__rsvp-state") {
    sendJson(response, 200, {
      rsvp: rsvpState,
      requests: rsvpRequests,
      reads: rsvpReadCount,
    });
    return;
  }

  if (
    pathname.startsWith(PUBLIC_INVITATION_PATH_PREFIX) &&
    pathname.endsWith("/rsvp")
  ) {
    if (guestSelfServiceDisabled) {
      sendJson(response, 422, {
        error: {
          code: "RSVP_NOT_REQUIRED",
          message: "Mock guest RSVP off",
          details: null,
        },
      });
      return;
    }
    if (request.method === "GET") {
      rsvpReadCount += 1;
      if (dropRsvpReadResponse) {
        response.destroy();
        return;
      }
      const failure =
        rsvpReadFailure ?? (rsvpFailure?.method === "GET" ? rsvpFailure : null);
      if (failure) {
        sendJson(response, failure.status, {
          error: {
            code: failure.code,
            message: "Mock read failure",
            details: null,
          },
        });
      } else {
        sendJson(response, 200, {
          canEdit: editBlockedReason === null,
          editBlockedReason,
          rsvp: rsvpState,
          checkinPass,
        });
      }
      return;
    }
    if (request.method === "PUT" || request.method === "PATCH") {
      let json = "";
      for await (const chunk of request) json += String(chunk);
      const body = JSON.parse(json) as RsvpWrite;
      rsvpRequests.push(body);
      if (rsvpDelayMs)
        await new Promise((resolve) => setTimeout(resolve, rsvpDelayMs));
      if (rsvpFailure?.method === request.method) {
        sendJson(response, rsvpFailure.status, {
          error: {
            code: rsvpFailure.code,
            message: "Mock mutation failure",
            details: null,
          },
        });
        return;
      }
      if (body.expectedVersion !== (rsvpState?.version ?? null)) {
        sendJson(response, 409, {
          error: {
            code: "RSVP_VERSION_CONFLICT",
            message: "Mock conflict",
            details: null,
          },
        });
        return;
      }
      // Mirrors the API child limit: max(5, stored expected child count).
      if (
        "status" in body &&
        body.attendees
          .filter(({ type }) => type === "ADDITIONAL_CHILD")
          .reduce((sum, { quantity }) => sum + quantity, 0) >
          Math.max(5, rsvpRules.maxAdditionalChildren)
      ) {
        sendJson(response, 422, {
          error: { code: "ADDITIONAL_CHILD_LIMIT_EXCEEDED" },
        });
        return;
      }
      if (!("status" in body)) {
        if (rsvpState?.status !== "ACCEPTED") {
          sendJson(response, 422, { error: { code: "RSVP_PARTY_INVALID" } });
          return;
        }
        rsvpState = {
          ...rsvpState,
          version: nextRsvpVersion ?? rsvpState.version + 1,
          dietaryNotes: body.dietaryNotes,
        };
      } else
        rsvpState = {
          status: body.status,
          ...(body.partyMode ? { partyMode: body.partyMode } : {}),
          version: nextRsvpVersion ?? (rsvpState?.version ?? 0) + 1,
          eventSelections: body.eventSelections,
          attendees: body.attendees.map((attendee) => ({
            ...attendee,
            inviteeId: attendee.inviteeId ?? null,
          })),
          dietaryNotes: body.dietaryNotes?.trim() || null,
          attendeeQuantityTotal: body.attendees.reduce(
            (sum, attendee) => sum + attendee.quantity,
            0,
          ),
        };
      nextRsvpVersion = null;
      syncPass();
      // Simulates a committed save whose response is lost in transit.
      if (dropRsvpResponse) {
        response.destroy();
        return;
      }
      sendJson(response, 200, {
        rsvp: rsvpState,
        checkinPass,
      });
      return;
    }
  }

  if (
    request.method === "GET" &&
    pathname.startsWith(PUBLIC_INVITATION_PATH_PREFIX)
  ) {
    publicInvitationRequestCount += 1;

    const publicCredential = pathname.slice(
      PUBLIC_INVITATION_PATH_PREFIX.length,
    );

    if (publicCredential === TEST_UNAVAILABLE_CREDENTIAL) {
      sendJson(response, 404, unavailableEnvelope);
      return;
    }

    if (invitationFailing && publicCredential === TEST_PUBLIC_CREDENTIAL) {
      sendJson(response, 500, {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "Mock outage",
          details: null,
        },
      });
      return;
    }

    if (publicCredential === TEST_MALFORMED_CREDENTIAL) {
      sendJson(response, 200, malformedInvitationFixture);
      return;
    }

    const typography = typographyFixtures.find(
      (fixture) => fixture.credential === publicCredential,
    );

    sendJson(response, 200, {
      invitation: {
        ...publicInvitationFixture.invitation,
        ...(typography
          ? {
              displayName: typography.name,
              greetingName: typography.greetingName,
              events: publicInvitationFixture.invitation.events.map(
                (event) => ({
                  ...event,
                  name: `${event.name} bersama Keluarga Besar dan Sahabat Terkasih`,
                  venueName:
                    "Gedung Pertemuan Keluarga dan Sahabat — Ruang Perayaan Utama",
                }),
              ),
            }
          : {}),
        ...(publicCredential === "V".repeat(43)
          ? {
              events: [
                {
                  ...publicInvitationFixture.invitation.events[1],
                  id: "22222222-2222-4222-8222-222222222222",
                },
              ],
            }
          : {}),
        rules: rsvpRules,
        rsvpDeadlineAt,
        rsvpContactPhone,
        ...(publicCredential === TEST_NO_RSVP_CREDENTIAL ||
        publicCredential === TEST_MIXED_RSVP_CREDENTIAL
          ? pemberkatanInvitation(
              publicCredential === TEST_MIXED_RSVP_CREDENTIAL,
            )
          : {}),
        ...(guestSelfServiceDisabled && {
          rsvpRequired: false,
          rsvpDeadlineAt: null,
        }),
      },
    });
    return;
  }

  sendJson(response, 404, {
    error: {
      code: "MOCK_ROUTE_NOT_FOUND",
      message: "No mock route.",
      details: null,
    },
  });
});

server.listen(MOCK_PORT, MOCK_HOST);
