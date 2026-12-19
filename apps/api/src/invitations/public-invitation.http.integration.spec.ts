import "reflect-metadata";
import { randomInt, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Global, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { configureApp } from "../app.setup.js";
import { getDatabaseUrl } from "../database/database-url.js";
import { PrismaClient } from "../generated/prisma/client.js";
import {
  CheckinPassStatus,
  InvitationStatus,
  InviteeCategory,
  RSVPStatus,
} from "../generated/prisma/enums.js";
import {
  deriveCredentialWithSecret,
  hashDerivedCredential,
} from "../security/credential.service.js";
import type {
  CredentialLookupHash,
  DerivedCredential,
} from "../security/credential.types.js";
import { AppLogger } from "../logging/app-logger.js";
import { deriveShortTag, formatShortSegment } from "../security/short-link.js";
import { InvitationsModule } from "./invitations.module.js";
import { PUBLIC_RSVP_CLOCK } from "./public-rsvp.service.js";

const TEST_NOW = new Date("2026-10-01T00:00:00.000Z");
const FIXTURE_DEADLINE = new Date(
  TEST_NOW.getTime() + 30 * 24 * 60 * 60 * 1000,
);
const FIXTURE_EVENT = new Date(TEST_NOW.getTime() + 60 * 24 * 60 * 60 * 1000);
let rsvpNow = new Date(TEST_NOW);

// App-scoped DI clock; the process clock and unrelated suites are unaffected.
@Global()
@Module({
  providers: [
    { provide: PUBLIC_RSVP_CLOCK, useValue: () => new Date(rsvpNow) },
  ],
  exports: [PUBLIC_RSVP_CLOCK],
})
class PublicRsvpHttpClockModule {}

const TEST_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
const TEST_SECRET_BYTES = Buffer.from(TEST_SECRET, "base64url");
const VALID_UNKNOWN_CREDENTIAL = deriveCredentialWithSecret(
  {
    namespace: "invitation",
    stableId: "00000000-0000-0000-0000-000000000001",
    version: 1,
  },
  TEST_SECRET_BYTES,
);

process.env.CREDENTIAL_SECRET ??= TEST_SECRET;

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});

const createdInvitationIds: string[] = [];
const createdEventIds: string[] = [];
const logEntries: Array<Record<string, unknown>> = [];

const testLogger = {
  debug: () => {},
  error: () => {},
  fatal: () => {},
  info: (fields: Record<string, unknown>) => {
    logEntries.push(fields);
  },
  log: () => {},
  verbose: () => {},
  warn: () => {},
};

@Module({
  imports: [PublicRsvpHttpClockModule, InvitationsModule],
  providers: [
    {
      provide: AppLogger,
      useValue: testLogger,
    },
  ],
})
class PublicInvitationHttpTestModule {}

interface PublicInvitationHttpFixture {
  adultInviteeId: string;
  childInviteeId: string;
  credential: DerivedCredential;
  invitationId: string;
  linkedEventIdsByDisplayOrder: string[];
  lookupHash: CredentialLookupHash;
}

function createCredential(stableId: string, version = 1): DerivedCredential {
  return deriveCredentialWithSecret(
    {
      namespace: "invitation",
      stableId,
      version,
    },
    TEST_SECRET_BYTES,
  );
}

function uniqueDisplayOrderBase(): number {
  return randomInt(1, 1_000_000_000);
}

async function createFixture(
  options: {
    rsvpDeadlineAt?: Date | null;
    status?: InvitationStatus;
    tokenVersion?: number;
    withNullableProjection?: boolean;
    withRsvp?: boolean;
  } = {},
): Promise<PublicInvitationHttpFixture> {
  const invitationId = randomUUID();
  const tokenVersion = options.tokenVersion ?? 1;
  const credential = createCredential(invitationId, tokenVersion);
  const lookupHash = hashDerivedCredential(credential);
  const suffix = randomUUID();
  const displayOrderBase = uniqueDisplayOrderBase();

  const invitation = await prisma.invitation.create({
    data: {
      id: invitationId,
      allowPlusOne: true,
      displayName: `Slice 4 Household ${suffix}`,
      greetingName: options.withNullableProjection ? null : "Slice 4 Guests",
      maxAdditionalChildren: 2,
      publicTokenHash: lookupHash,
      publicTokenVersion: tokenVersion,
      rsvpDeadlineAt: options.withNullableProjection
        ? null
        : (options.rsvpDeadlineAt ?? FIXTURE_DEADLINE),
      status: options.status ?? InvitationStatus.ACTIVE,
    },
  });
  createdInvitationIds.push(invitation.id);

  const reception = await prisma.event.create({
    data: {
      address: options.withNullableProjection ? null : "456 Reception Avenue",
      displayOrder: displayOrderBase + 20,
      googleMapsUrl: options.withNullableProjection
        ? null
        : "https://maps.example/reception",
      name: "Reception",
      slug: `slice4-reception-${suffix}`,
      endsAt: null,
      startsAt: options.withNullableProjection ? null : FIXTURE_EVENT,
      venueName: options.withNullableProjection ? null : "Grand Ballroom",
    },
  });
  const ceremony = await prisma.event.create({
    data: {
      displayOrder: displayOrderBase + 10,
      name: "Ceremony",
      slug: `slice4-ceremony-${suffix}`,
    },
  });
  createdEventIds.push(reception.id, ceremony.id);

  await prisma.invitationEvent.createMany({
    data: [
      {
        eventId: reception.id,
        invitationId: invitation.id,
      },
      {
        eventId: ceremony.id,
        invitationId: invitation.id,
      },
    ],
  });

  const adultInvitee = await prisma.invitee.create({
    data: {
      category: InviteeCategory.ADULT,
      displayOrder: 10,
      fullName: "First Guest",
      invitationId: invitation.id,
    },
  });
  const childInvitee = await prisma.invitee.create({
    data: {
      category: InviteeCategory.CHILD,
      displayOrder: 20,
      fullName: "Second Guest",
      invitationId: invitation.id,
    },
  });

  if (options.withRsvp) {
    await prisma.rSVP.create({
      data: {
        invitationId: invitation.id,
        status: RSVPStatus.ACCEPTED,
        version: 3,
      },
    });
  }

  return {
    adultInviteeId: adultInvitee.id,
    childInviteeId: childInvitee.id,
    credential,
    invitationId: invitation.id,
    linkedEventIdsByDisplayOrder: [ceremony.id, reception.id],
    lookupHash,
  };
}

async function getInvitationState(invitationId: string) {
  return prisma.invitation.findUniqueOrThrow({
    where: {
      id: invitationId,
    },
    select: {
      firstOpenedAt: true,
      lastOpenedAt: true,
      openCount: true,
      publicTokenHash: true,
      status: true,
      updatedAt: true,
    },
  });
}

async function cleanupFixtures() {
  if (createdInvitationIds.length === 0 && createdEventIds.length === 0) {
    return;
  }

  await prisma.checkinRecord.deleteMany({
    where: {
      invitationId: {
        in: createdInvitationIds,
      },
    },
  });
  await prisma.checkinPass.deleteMany({
    where: {
      invitationId: {
        in: createdInvitationIds,
      },
    },
  });
  await prisma.rSVP.deleteMany({
    where: {
      invitationId: {
        in: createdInvitationIds,
      },
    },
  });
  await prisma.invitationEvent.deleteMany({
    where: {
      OR: [
        {
          invitationId: {
            in: createdInvitationIds,
          },
        },
        {
          eventId: {
            in: createdEventIds,
          },
        },
      ],
    },
  });
  await prisma.invitee.deleteMany({
    where: {
      invitationId: {
        in: createdInvitationIds,
      },
    },
  });
  await prisma.invitation.deleteMany({
    where: {
      id: {
        in: createdInvitationIds,
      },
    },
  });
  await prisma.event.deleteMany({
    where: {
      id: {
        in: createdEventIds,
      },
    },
  });

  createdInvitationIds.length = 0;
  createdEventIds.length = 0;
}

describe("GET /api/public/invitations/:publicCredential", () => {
  let app: NestFastifyApplication;

  beforeEach(() => {
    rsvpNow = new Date(TEST_NOW);
  });

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      PublicInvitationHttpTestModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await cleanupFixtures();
    await app.close();
    await prisma.$disconnect();
  });

  it("returns the public invitation response, propagates request IDs, and records exactly one open", async () => {
    const fixture = await createFixture({ withRsvp: true });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fixture.credential}`,
        headers: {
          "x-invitation-open": "1",
          "x-request-id": "req-public-success",
        },
      });
    const state = await getInvitationState(fixture.invitationId);

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toBe("req-public-success");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      invitation: {
        displayName: expect.stringContaining("Slice 4 Household"),
        greetingName: "Slice 4 Guests",
        rsvp: {
          status: RSVPStatus.ACCEPTED,
          version: 3,
        },
        rules: {
          allowPlusOne: true,
          maxAdditionalChildren: 2,
        },
      },
    });
    expect(
      response.json().invitation.events.map(({ id }: { id: string }) => id),
    ).toEqual(fixture.linkedEventIdsByDisplayOrder);
    expect(
      response
        .json()
        .invitation.invitees.map(
          ({ fullName }: { fullName: string }) => fullName,
        ),
    ).toEqual(["First Guest", "Second Guest"]);
    expect(response.body).not.toContain(fixture.lookupHash);
    expect(response.body).not.toContain("publicTokenHash");
    expect(response.body).not.toContain("publicTokenVersion");
    expect(response.body).not.toContain("openCount");

    expect(state.openCount).toBe(1);
    expect(state.firstOpenedAt).toBeInstanceOf(Date);
    expect(state.lastOpenedAt).toBeInstanceOf(Date);
  });

  it("serves reads without the invitation-web view marker without recording an open", async () => {
    const fixture = await createFixture();
    const before = await getInvitationState(fixture.invitationId);

    for (const headers of [{}, { "x-invitation-open": "0" }]) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "GET",
          url: `/api/public/invitations/${fixture.credential}`,
          headers,
        });
      expect(response.statusCode).toBe(200);
    }

    expect(await getInvitationState(fixture.invitationId)).toEqual(before);
  });

  it("preserves nullable public projection fields over HTTP", async () => {
    const fixture = await createFixture({ withNullableProjection: true });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fixture.credential}`,
      });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      invitation: {
        greetingName: null,
        rsvp: null,
        rsvpDeadlineAt: null,
      },
    });
    expect(response.json().invitation.events[1]).toMatchObject({
      address: null,
      googleMapsUrl: null,
      endsAt: null,
      startsAt: null,
      venueName: null,
    });
  });

  it("serves the same invitation via its named short segment", async () => {
    const fixture = await createFixture();
    const { referenceCode } = await prisma.invitation.findUniqueOrThrow({
      where: { id: fixture.invitationId },
      select: { referenceCode: true },
    });
    const segment = formatShortSegment({
      name: "Yohanes Armenian Putra",
      referenceCode,
      tag: deriveShortTag(fixture.credential),
    });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: "GET", url: `/api/public/invitations/${segment}` });

    expect(response.statusCode).toBe(200);
    expect(response.json().invitation.greetingName).toBe("Slice 4 Guests");
  });

  it("answers 429 to a client after 30 failed links without blocking other clients", async () => {
    const fixture = await createFixture();
    const send = (method: "GET" | "PUT", url: string, address: string) =>
      app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method,
          url,
          headers: { "x-forwarded-for": address },
          ...(method === "PUT"
            ? {
                payload: {
                  attendees: [],
                  eventSelections: [],
                  expectedVersion: null,
                  status: RSVPStatus.DECLINED,
                },
              }
            : {}),
        });
    for (let i = 1; i <= 30; i++) {
      // Half go through a body-parsing route, where the failure mark must still reach the hook.
      const guess = await send(
        i % 2 ? "GET" : "PUT",
        `/api/public/invitations/guess-${i}zzzzzzzz${i % 2 ? "" : "/rsvp"}`,
        "198.51.100.66",
      );
      expect(guess.statusCode).toBe(404);
    }
    const valid = `/api/public/invitations/${fixture.credential}`;

    const blocked = await send("GET", valid, "198.51.100.66");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("TOO_MANY_REQUESTS");
    expect((await send("GET", valid, "198.51.100.67")).statusCode).toBe(200);
  });

  it("does not count 404s for a link that resolved", async () => {
    const archived = await createFixture({ status: InvitationStatus.ARCHIVED });
    const { referenceCode } = await prisma.invitation.findUniqueOrThrow({
      where: { id: archived.invitationId },
      select: { referenceCode: true },
    });
    const url = `/api/public/invitations/${formatShortSegment({
      name: "Slice 4 Guests",
      referenceCode,
      tag: deriveShortTag(archived.credential),
    })}`;
    for (let i = 0; i < 31; i++) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({ url, headers: { "x-forwarded-for": "198.51.100.68" } });
      expect(response.statusCode).toBe(404);
    }
  });

  it("treats malformed, unknown, stale, and archived credentials as the same 404 classification", async () => {
    const staleFixture = await createFixture({ tokenVersion: 2 });
    const archivedFixture = await createFixture({
      status: InvitationStatus.ARCHIVED,
    });
    const staleCredential = createCredential(staleFixture.invitationId, 1);
    const shortSegment = async (
      invitationId: string,
      credential: DerivedCredential,
    ) =>
      formatShortSegment({
        name: "Slice 4 Guests",
        referenceCode: (
          await prisma.invitation.findUniqueOrThrow({
            where: { id: invitationId },
            select: { referenceCode: true },
          })
        ).referenceCode,
        tag: deriveShortTag(credential),
      });

    const cases = [
      {
        label: "malformed",
        credential: "bad",
      },
      {
        label: "unknown",
        credential: VALID_UNKNOWN_CREDENTIAL,
      },
      {
        label: "stale",
        credential: staleCredential,
      },
      {
        label: "archived",
        credential: archivedFixture.credential,
      },
      {
        label: "stale short",
        credential: await shortSegment(
          staleFixture.invitationId,
          staleCredential,
        ),
      },
      {
        label: "archived short",
        credential: await shortSegment(
          archivedFixture.invitationId,
          archivedFixture.credential,
        ),
      },
    ] as const;

    for (const [index, testCase] of cases.entries()) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "GET",
          url: `/api/public/invitations/${testCase.credential}`,
          headers: {
            "x-request-id": `req-unavailable-${index}`,
          },
        });

      expect(response.statusCode).toBe(404);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json()).toEqual({
        error: {
          code: "INVITATION_NOT_AVAILABLE",
          details: null,
          message: "Resource not found",
        },
        requestId: `req-unavailable-${index}`,
        timestamp: expect.any(String),
      });
      expect(response.body).not.toContain(testCase.credential);
      expect(response.body).not.toContain("ARCHIVED");
      expect(response.body).not.toContain("stale");
    }

    await expect(
      getInvitationState(staleFixture.invitationId),
    ).resolves.toMatchObject({
      openCount: 0,
    });
    await expect(
      getInvitationState(archivedFixture.invitationId),
    ).resolves.toMatchObject({
      openCount: 0,
      status: InvitationStatus.ARCHIVED,
    });
  });

  it("redacts credential-bearing URLs in structured request logs", async () => {
    logEntries.length = 0;

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${VALID_UNKNOWN_CREDENTIAL}?token=QUERY-SECRET`,
        headers: {
          "x-request-id": "req-log-redaction",
        },
      });
    const logEntry = logEntries.at(-1);

    expect(response.statusCode).toBe(404);
    expect(logEntry).toMatchObject({
      method: "GET",
      requestId: "req-log-redaction",
      statusCode: 404,
      url: "/api/public/invitations/[REDACTED]?token=%5BREDACTED%5D",
    });
    expect(JSON.stringify(logEntry)).not.toContain(VALID_UNKNOWN_CREDENTIAL);
    expect(JSON.stringify(logEntry)).not.toContain("QUERY-SECRET");
  });

  it("creates an accepted RSVP over HTTP and does not expose credential-bearing pass fields", async () => {
    const fixture = await createFixture();

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          "x-request-id": "req-rsvp-accepted",
        },
        method: "PUT",
        payload: {
          attendees: [
            {
              inviteeId: fixture.adultInviteeId,
              quantity: 1,
              type: "NAMED_INVITEE",
            },
            {
              quantity: 1,
              type: "PLUS_ONE",
            },
          ],
          dietaryNotes: "  Vegetarian  ",
          eventSelections: [
            {
              attending: true,
              eventId: fixture.linkedEventIdsByDisplayOrder[0],
              expectedAttendeeCount: 2,
            },
            {
              attending: false,
              eventId: fixture.linkedEventIdsByDisplayOrder[1],
              expectedAttendeeCount: 0,
            },
          ],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });
    const activePasses = await prisma.checkinPass.findMany({
      where: {
        invitationId: fixture.invitationId,
        status: CheckinPassStatus.ACTIVE,
      },
    });
    const invitationState = await getInvitationState(fixture.invitationId);

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toBe("req-rsvp-accepted");
    expect(response.json()).toMatchObject({
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: 2,
        attendees: [
          {
            inviteeId: fixture.adultInviteeId,
            quantity: 1,
            type: "NAMED_INVITEE",
          },
          {
            inviteeId: null,
            quantity: 1,
            type: "PLUS_ONE",
          },
        ],
        dietaryNotes: "Vegetarian",
        status: RSVPStatus.ACCEPTED,
        version: 1,
      },
    });
    expect(response.json().rsvp.eventSelections).toEqual([
      {
        attending: true,
        eventId: fixture.linkedEventIdsByDisplayOrder[0],
        expectedAttendeeCount: 2,
      },
      {
        attending: false,
        eventId: fixture.linkedEventIdsByDisplayOrder[1],
        expectedAttendeeCount: 0,
      },
    ]);
    expect(activePasses).toHaveLength(0);
    expect(invitationState.openCount).toBe(0);
    expect(response.body).not.toContain("tokenHash");
    expect(response.body).not.toContain("credentialVersion");
    expect(response.body).not.toContain(fixture.invitationId);
  });

  it("returns the current RSVP state over HTTP without recording an invitation open", async () => {
    const fixture = await createFixture();
    const putResponse = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(putResponse.statusCode).toBe(200);
    expect(putResponse.headers["cache-control"]).toBe("no-store");

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });
    const invitationState = await getInvitationState(fixture.invitationId);

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toEqual({
      checkinPass: null,
      canEdit: true,
      editBlockedReason: null,
      rsvp: {
        attendeeQuantityTotal: 0,
        attendees: [],
        dietaryNotes: null,
        eventSelections: [],
        status: RSVPStatus.DECLINED,
        version: 1,
      },
    });
    expect(invitationState.openCount).toBe(0);
    expect(response.body).not.toContain("tokenHash");
    expect(response.body).not.toContain("credentialVersion");
    expect(response.body).not.toContain("qrPayload");
  });

  it("returns null RSVP state from the dedicated RSVP GET before a household responds", async () => {
    const fixture = await createFixture();

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checkinPass: null,
      rsvp: null,
      canEdit: true,
      editBlockedReason: null,
    });
    expect(response.body).not.toContain("tokenHash");
    expect(response.body).not.toContain("credentialVersion");
    expect(response.body).not.toContain("qrPayload");
  });

  it("returns accepted RSVP state from the dedicated RSVP GET", async () => {
    const fixture = await createFixture();
    const accepted = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [
            {
              inviteeId: fixture.adultInviteeId,
              quantity: 1,
              type: "NAMED_INVITEE",
            },
          ],
          eventSelections: [
            {
              attending: true,
              eventId: fixture.linkedEventIdsByDisplayOrder[0],
              expectedAttendeeCount: 1,
            },
          ],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });
    expect(accepted.statusCode).toBe(200);
    const saved = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: fixture.invitationId },
    });
    const legacy = await prisma.checkinPass.create({
      data: {
        invitationId: fixture.invitationId,
        rsvpId: saved.id,
        tokenHash: "f".repeat(64),
        credentialVersion: 1,
        status: CheckinPassStatus.ACTIVE,
      },
    });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "GET",
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: 1,
        attendees: [
          {
            inviteeId: fixture.adultInviteeId,
            quantity: 1,
            type: "NAMED_INVITEE",
          },
        ],
        dietaryNotes: null,
        status: RSVPStatus.ACCEPTED,
        version: 1,
      },
    });
    expect(response.body).not.toContain("qrPayload");
    expect(response.body).not.toContain("tokenHash");
    expect(response.body).not.toContain("credentialVersion");
    expect(response.body).not.toContain(legacy.id);
    expect(response.body).not.toContain(fixture.invitationId);
  });

  it("maps unavailable dedicated RSVP GET credentials to the generic 404 envelope", async () => {
    const requestId = "req-rsvp-get-unavailable";
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { "x-request-id": requestId },
        method: "GET",
        url: "/api/public/invitations/bad/rsvp",
      });

    expect(response.statusCode).toBe(404);
    expect(response.headers["x-request-id"]).toBe(requestId);
    expect(response.json()).toMatchObject({
      error: {
        code: "INVITATION_NOT_AVAILABLE",
        details: null,
        message: "Resource not found",
      },
      requestId,
      timestamp: expect.any(String),
    });
    expect(response.body).not.toContain("bad");
  });

  it("updates an existing public RSVP with the current expectedVersion", async () => {
    const fixture = await createFixture();
    await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [
            {
              inviteeId: fixture.childInviteeId,
              quantity: 1,
              type: "NAMED_INVITEE",
            },
          ],
          dietaryNotes: null,
          eventSelections: [
            {
              attending: true,
              eventId: fixture.linkedEventIdsByDisplayOrder[0],
              expectedAttendeeCount: 1,
            },
          ],
          expectedVersion: 1,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: 1,
        status: RSVPStatus.ACCEPTED,
        version: 2,
      },
    });
  });

  it("rejects public RSVP submissions after the persisted deadline", async () => {
    const fixture = await createFixture({
      rsvpDeadlineAt: new Date(TEST_NOW.getTime() - 1),
    });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: "RSVP_DEADLINE_PASSED",
        details: null,
        message: "RSVP deadline passed",
      },
    });
  });

  it.each([
    { label: "before", offset: -1, status: 200 },
    { label: "at", offset: 0, status: 200 },
    { label: "after", offset: 1, status: 422 },
  ])(
    "enforces the inclusive UTC deadline $label the cutoff",
    async ({ offset, status }) => {
      const fixture = await createFixture({ rsvpDeadlineAt: FIXTURE_DEADLINE });
      rsvpNow = new Date(FIXTURE_DEADLINE.getTime() + offset);
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "PUT",
          payload: {
            attendees: [],
            eventSelections: [],
            expectedVersion: null,
            status: RSVPStatus.DECLINED,
          },
          url: `/api/public/invitations/${fixture.credential}/rsvp`,
        });
      expect(response.statusCode).toBe(status);
      const rsvp = await prisma.rSVP.findUnique({
        where: { invitationId: fixture.invitationId },
      });
      if (offset > 0) {
        expect(response.json().error.code).toBe("RSVP_DEADLINE_PASSED");
        expect(rsvp).toBeNull();
      } else {
        expect(rsvp?.status).toBe(RSVPStatus.DECLINED);
        expect(rsvp?.version).toBe(1);
      }
      await expect(
        prisma.checkinPass.count({
          where: { invitationId: fixture.invitationId },
        }),
      ).resolves.toBe(0);
    },
  );

  it("rejects event selections outside the invitation eligibility list", async () => {
    const fixture = await createFixture();

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [
            {
              inviteeId: fixture.adultInviteeId,
              quantity: 1,
              type: "NAMED_INVITEE",
            },
          ],
          eventSelections: [
            {
              attending: true,
              eventId: randomUUID(),
              expectedAttendeeCount: 1,
            },
          ],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: "EVENT_NOT_ALLOWED",
        details: null,
        message: "Event is not allowed",
      },
    });
  });

  it("transitions an accepted public RSVP to declined and removes active pass exposure", async () => {
    const fixture = await createFixture();
    await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [
            {
              inviteeId: fixture.adultInviteeId,
              quantity: 1,
              type: "NAMED_INVITEE",
            },
          ],
          eventSelections: [
            {
              attending: true,
              eventId: fixture.linkedEventIdsByDisplayOrder[0],
              expectedAttendeeCount: 1,
            },
          ],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: 1,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });
    const activePasses = await prisma.checkinPass.findMany({
      where: {
        invitationId: fixture.invitationId,
        status: CheckinPassStatus.ACTIVE,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: 0,
        attendees: [],
        dietaryNotes: null,
        eventSelections: [],
        status: RSVPStatus.DECLINED,
        version: 2,
      },
    });
    expect(activePasses).toHaveLength(0);
    expect(response.body).not.toContain("tokenHash");
    expect(response.body).not.toContain("credentialVersion");
    expect(response.body).not.toContain("qrPayload");
  });

  it("maps stale public RSVP versions to a 409 error envelope", async () => {
    const fixture = await createFixture();
    await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "RSVP_VERSION_CONFLICT",
        details: null,
        message: "RSVP version conflict",
      },
    });
  });

  it("maps public RSVP domain validation failures to a 422 error envelope", async () => {
    const fixture = await createFixture();

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: "EVENT_NOT_SELECTED",
        details: null,
        message: "Event is not selected",
      },
    });
  });

  it("maps malformed public RSVP payloads to a 400 error envelope", async () => {
    const fixture = await createFixture();

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [
            {
              attending: true,
              eventId: "not-a-uuid",
              expectedAttendeeCount: 1,
            },
          ],
          expectedVersion: null,
          status: RSVPStatus.ACCEPTED,
        },
        url: `/api/public/invitations/${fixture.credential}/rsvp`,
      });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: "BAD_REQUEST",
        details: null,
        message: "Bad request",
      },
    });
    expect(response.body).not.toContain(fixture.credential);
  });

  it("treats unavailable RSVP credentials as the same 404 classification", async () => {
    const requestId = "req-rsvp-put-unavailable";
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: { "x-request-id": requestId },
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: RSVPStatus.DECLINED,
        },
        url: `/api/public/invitations/bad/rsvp`,
      });

    expect(response.statusCode).toBe(404);
    expect(response.headers["x-request-id"]).toBe(requestId);
    expect(response.json()).toMatchObject({
      error: {
        code: "INVITATION_NOT_AVAILABLE",
        details: null,
        message: "Resource not found",
      },
      requestId,
      timestamp: expect.any(String),
    });
    expect(response.body).not.toContain("bad");
  });

  describe("events that ask for no RSVP", () => {
    const putRsvp = (
      fixture: PublicInvitationHttpFixture,
      eventIds: string[],
      expectedVersion: number | null = null,
      dietaryNotes: string | null = null,
    ) =>
      app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "PUT",
          payload: {
            attendees: [
              {
                inviteeId: fixture.adultInviteeId,
                quantity: 1,
                type: "NAMED_INVITEE",
              },
            ],
            dietaryNotes,
            eventSelections: eventIds.map((eventId) => ({
              attending: true,
              eventId,
              expectedAttendeeCount: 1,
            })),
            expectedVersion,
            status: RSVPStatus.ACCEPTED,
          },
          url: `/api/public/invitations/${fixture.credential}/rsvp`,
        });
    const turnOff = (eventIds: string[]) =>
      prisma.event.updateMany({
        data: { rsvpRequired: false },
        where: { id: { in: eventIds } },
      });

    it("flags each event and the invitation, and hides the deadline when none asks", async () => {
      const fixture = await createFixture();
      const [ceremonyId, receptionId] = fixture.linkedEventIdsByDisplayOrder;
      const read = async () =>
        (
          await app
            .getHttpAdapter()
            .getInstance()
            .inject({
              method: "GET",
              url: `/api/public/invitations/${fixture.credential}`,
            })
        ).json().invitation;

      await turnOff([ceremonyId!]);
      const mixed = await read();
      expect(mixed).toMatchObject({
        rsvpRequired: true,
        rsvpDeadlineAt: FIXTURE_DEADLINE.toISOString(),
      });
      expect(mixed.events).toEqual([
        expect.objectContaining({ id: ceremonyId, rsvpRequired: false }),
        expect.objectContaining({ id: receptionId, rsvpRequired: true }),
      ]);

      await turnOff([receptionId!]);
      const none = await read();
      expect(none).toMatchObject({ rsvpRequired: false, rsvpDeadlineAt: null });
      expect(none.events).toHaveLength(2);
    });

    it("refuses an RSVP for an invitation whose events ask for none", async () => {
      const fixture = await createFixture();
      await turnOff(fixture.linkedEventIdsByDisplayOrder);

      const response = await putRsvp(fixture, []);

      expect(response.statusCode).toBe(422);
      expect(response.json().error).toMatchObject({
        code: "RSVP_NOT_REQUIRED",
      });
      expect(
        await prisma.rSVP.count({
          where: { invitationId: fixture.invitationId },
        }),
      ).toBe(0);
    });

    it("refuses a selection for an event that asks for no RSVP", async () => {
      const fixture = await createFixture();
      const [ceremonyId, receptionId] = fixture.linkedEventIdsByDisplayOrder;
      await turnOff([ceremonyId!]);

      const response = await putRsvp(fixture, [ceremonyId!, receptionId!]);

      expect(response.statusCode).toBe(422);
      expect(response.json().error).toMatchObject({
        code: "EVENT_NOT_ALLOWED",
      });
    });

    it("keeps an earlier answer for an event that no longer asks for an RSVP", async () => {
      const fixture = await createFixture();
      const [ceremonyId, receptionId] = fixture.linkedEventIdsByDisplayOrder;
      expect((await putRsvp(fixture, [ceremonyId!, receptionId!])).statusCode).toBe(200);
      await turnOff([ceremonyId!]);

      const updated = await putRsvp(fixture, [receptionId!], 1, "Vegetarian");

      expect(updated.statusCode).toBe(200);
      expect(updated.json().rsvp).toMatchObject({ version: 2 });
      expect(
        updated.json().rsvp.eventSelections.map(
          ({ eventId }: { eventId: string }) => eventId,
        ),
      ).toEqual([receptionId]);
      const stored = await prisma.rSVPEventSelection.findMany({
        where: { rsvp: { invitationId: fixture.invitationId } },
        select: { eventId: true, attending: true },
      });
      expect(stored).toEqual(
        expect.arrayContaining([
          { eventId: ceremonyId, attending: true },
          { eventId: receptionId, attending: true },
        ]),
      );
      expect(stored).toHaveLength(2);
    });
  });
});
