import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  AdminRole,
  InvitationSide,
  InvitationStatus,
  InviteeCategory,
  PrismaClient,
  RSVPAttendeeType,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { CredentialService } from "../security/credential.service.js";

const ADMIN_ORIGIN = "http://localhost:3001";
const PUBLIC_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner-8d4@example.com";
const OWNER_PASSWORD = "correct horse battery staple";
const CREDENTIAL_SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const passwordService = new AdminPasswordService();
const tokenService = new AdminSessionTokenService();

type OwnerSession = Awaited<ReturnType<typeof createOwnerAndSession>>;

async function cleanDatabase() {
  await prisma.walkinRegistration.deleteMany();
  await prisma.receptionAction.deleteMany();
  await prisma.checkinRecord.deleteMany();
  await prisma.guestImportPreview.deleteMany();
  await prisma.adminActivityEvent.deleteMany();
  await prisma.guestImportBatch.deleteMany();
  await prisma.checkinPass.deleteMany();
  await prisma.rSVPEventSelection.deleteMany();
  await prisma.rSVPAttendee.deleteMany();
  await prisma.rSVP.deleteMany();
  await prisma.guestMessage.deleteMany();
  await prisma.invitationEvent.deleteMany();
  await prisma.invitee.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.event.deleteMany();
  await prisma.adminSession.deleteMany();
  await prisma.adminUser.deleteMany();
}

async function createOwnerAndSession() {
  const owner = await prisma.adminUser.create({
    data: {
      email: OWNER_EMAIL,
      passwordHash: await passwordService.hashPassword(OWNER_PASSWORD),
      roles: [AdminRole.OWNER],
    },
  });
  const tokens = tokenService.generateSessionTokens();

  await prisma.adminSession.create({
    data: {
      adminUserId: owner.id,
      csrfTokenHash: tokens.csrfTokenHash,
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
      sessionTokenHash: tokens.sessionTokenHash,
    },
  });

  return {
    cookie: `admin_session=${tokens.sessionToken}`,
    csrfToken: tokens.csrfToken,
    owner,
  };
}

async function createEvent(displayOrder: number) {
  const suffix = randomUUID();

  return prisma.event.create({
    data: {
      displayOrder,
      name: `8D4 Event ${displayOrder}`,
      slug: `8d4-event-${displayOrder}-${suffix}`,
    },
  });
}

async function createInvitation(
  credentialService: CredentialService,
  input: {
    displayName?: string;
    eventIds?: string[];
    greetingName?: string | null;
    rsvpDeadlineAt?: Date | null;
    side?: InvitationSide;
    status?: InvitationStatus;
  } = {},
) {
  const id = randomUUID();
  const publicCredential = credentialService.deriveCredential({
    namespace: "invitation",
    stableId: id,
    version: 1,
  });
  const invitation = await prisma.invitation.create({
    data: {
      archivedAt:
        input.status === InvitationStatus.ARCHIVED
          ? new Date("2026-10-01T01:00:00.000Z")
          : null,
      displayName: input.displayName ?? `8D4 Household ${id}`,
      greetingName: input.greetingName ?? null,
      id,
      publicTokenHash: credentialService.hashCredential(publicCredential),
      publicTokenVersion: 1,
      rsvpDeadlineAt: input.rsvpDeadlineAt ?? null,
      side: input.side ?? null,
      status: input.status ?? InvitationStatus.ACTIVE,
    },
  });

  if (input.eventIds !== undefined) {
    await prisma.invitationEvent.createMany({
      data: input.eventIds.map((eventId) => ({
        eventId,
        invitationId: invitation.id,
      })),
    });
  }

  return { invitation, publicCredential };
}

async function createInvitee(input: {
  displayOrder: number;
  fullName: string;
  invitationId: string;
  category?: InviteeCategory;
}) {
  return prisma.invitee.create({
    data: {
      category: input.category ?? InviteeCategory.ADULT,
      displayOrder: input.displayOrder,
      fullName: input.fullName,
      invitationId: input.invitationId,
    },
  });
}

function ownerHeaders(session: OwnerSession) {
  return {
    cookie: session.cookie,
    origin: ADMIN_ORIGIN,
    "x-csrf-token": session.csrfToken,
  };
}

function acceptedPayload(input: {
  eventId: string;
  expectedVersion: number | null;
  inviteeId: string;
}) {
  return {
    attendees: [
      {
        inviteeId: input.inviteeId,
        quantity: 1,
        type: "NAMED_INVITEE",
      },
    ],
    dietaryNotes: "No seafood",
    eventSelections: [
      {
        attending: true,
        eventId: input.eventId,
        expectedAttendeeCount: 1,
      },
    ],
    expectedVersion: input.expectedVersion,
    overrideReason: "Guest replied by phone",
    status: "ACCEPTED",
  };
}

function publicAcceptedPayload(input: {
  eventId: string;
  expectedVersion: number | null;
  inviteeId: string;
}) {
  const payload = acceptedPayload(input);

  return {
    attendees: payload.attendees,
    dietaryNotes: payload.dietaryNotes,
    eventSelections: payload.eventSelections,
    expectedVersion: payload.expectedVersion,
    status: payload.status,
  };
}

function declinedPayload(expectedVersion: number | null) {
  return {
    attendees: [],
    dietaryNotes: "Ignored on decline",
    eventSelections: [],
    expectedVersion,
    overrideReason: "Guest cancelled by phone",
    status: "DECLINED",
  };
}

function responseKeys(value: unknown): string[] {
  const keys = new Set<string>();

  function visit(input: unknown): void {
    if (Array.isArray(input)) {
      input.forEach(visit);
      return;
    }

    if (typeof input !== "object" || input === null) {
      return;
    }

    for (const [key, nested] of Object.entries(input)) {
      keys.add(key);
      visit(nested);
    }
  }

  visit(value);

  return [...keys].sort();
}

describe("admin RSVP HTTP integration", () => {
  let app: NestFastifyApplication;
  let credentialService: CredentialService;

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.CREDENTIAL_SECRET = CREDENTIAL_SECRET;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;

    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { bufferLogs: true },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    credentialService = app.get(CredentialService);
  });

  beforeEach(async () => {
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.NODE_ENV = "test";
    process.env.PUBLIC_INVITATION_BASE_URL = PUBLIC_ORIGIN;
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await app.close();
    await prisma.$disconnect();
  });

  it("enforces admin security for 8D4 routes", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const { invitation } = await createInvitation(credentialService, {
      eventIds: [event.id],
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Security Guest",
      invitationId: invitation.id,
    });
    const create = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    const rsvpId = create.json().rsvp.id as string;

    for (const url of ["/api/admin/rsvps", `/api/admin/rsvps/${rsvpId}`]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            headers: { cookie: session.cookie },
            method: "GET",
            url,
          })
        ).statusCode,
      ).toBe(200);
    }

    const overrideUrl = `/api/admin/invitations/${invitation.id}/rsvp`;
    const payload = declinedPayload(1);

    expect(
      (await app.inject({ method: "PUT", payload, url: overrideUrl }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie, origin: ADMIN_ORIGIN },
          method: "PUT",
          payload,
          url: overrideUrl,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          headers: {
            cookie: session.cookie,
            origin: ADMIN_ORIGIN,
            "x-csrf-token": "wrong",
          },
          method: "PUT",
          payload,
          url: overrideUrl,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          headers: {
            cookie: session.cookie,
            origin: "http://evil.example",
            "x-csrf-token": session.csrfToken,
          },
          method: "PUT",
          payload,
          url: overrideUrl,
        })
      ).statusCode,
    ).toBe(403);
  });

  it("lists persisted RSVPs with filters, counts, de-duplication, and privacy", async () => {
    const session = await createOwnerAndSession();
    const firstEvent = await createEvent(1);
    const secondEvent = await createEvent(2);
    const empty = await app.inject({
      headers: { cookie: session.cookie },
      method: "GET",
      url: "/api/admin/rsvps",
    });

    expect(empty.json()).toMatchObject({
      items: [],
      page: { number: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
    });

    const { invitation } = await createInvitation(credentialService, {
      displayName: "Smith Household",
      eventIds: [firstEvent.id, secondEvent.id],
      greetingName: "The Smiths",
      status: InvitationStatus.ARCHIVED,
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Jane Smith",
      invitationId: invitation.id,
    });
    await createInvitee({
      displayOrder: 1,
      fullName: "John Smith",
      invitationId: invitation.id,
    });
    await prisma.rSVP.create({
      data: {
        attendees: {
          // Count contract: list attendeeCount is SUM(quantity), not row count.
          create: [
            {
              attendeeType: RSVPAttendeeType.NAMED_INVITEE,
              inviteeId: invitee.id,
              quantity: 1,
            },
            {
              attendeeType: RSVPAttendeeType.ADDITIONAL_CHILD,
              quantity: 3,
            },
          ],
        },
        dietaryNotes: "Private food note",
        eventSelections: {
          // Count contract: list attendingEventCount counts only attending=true rows.
          create: [
            {
              attending: true,
              eventId: firstEvent.id,
              expectedAttendeeCount: 2,
            },
            {
              attending: false,
              eventId: secondEvent.id,
              expectedAttendeeCount: 0,
            },
          ],
        },
        guestNote: "Private guest note",
        invitationId: invitation.id,
        status: RSVPStatus.ACCEPTED,
        submittedAt: new Date("2026-10-01T01:00:00.000Z"),
      },
    });

    const list = await app.inject({
      headers: { cookie: session.cookie },
      method: "GET",
      url: `/api/admin/rsvps?status=ACCEPTED&eventId=${firstEvent.id}&search=smith&pageSize=100`,
    });
    const body = list.json();

    expect(list.statusCode).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.page.totalItems).toBe(1);
    expect(body.items[0]).toMatchObject({
      attendeeCount: 4,
      attendingEventCount: 1,
      invitation: {
        displayName: "Smith Household",
        status: "ARCHIVED",
      },
      status: "ACCEPTED",
      submittedByAdmin: false,
    });
    expect(responseKeys(body)).not.toContain("dietaryNotes");
    expect(responseKeys(body)).not.toContain("guestNote");
    expect(responseKeys(body)).not.toContain("overrideReason");
    expect(responseKeys(body)).not.toContain("qrPayload");
    expect(responseKeys(body)).not.toContain("tokenHash");
    expect(responseKeys(body)).not.toContain("publicTokenHash");

    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: "/api/admin/rsvps?pageSize=101",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: "/api/admin/rsvps?sortBy=displayName",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: `/api/admin/rsvps?search=${"a".repeat(101)}`,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("filters RSVPs by the invitation side, including unassigned", async () => {
    const session = await createOwnerAndSession();
    const rsvpIds: Record<string, string> = {};
    for (const side of ["GROOM", "BRIDE", null] as const) {
      const { invitation } = await createInvitation(credentialService, {
        side: side ?? undefined,
      });
      rsvpIds[side ?? "UNASSIGNED"] = (
        await prisma.rSVP.create({
          data: { invitationId: invitation.id, status: RSVPStatus.DECLINED },
        })
      ).id;
    }
    const list = (side: string) =>
      app.inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: `/api/admin/rsvps?side=${side}`,
      });

    for (const side of ["GROOM", "BRIDE", "UNASSIGNED"]) {
      expect(
        (await list(side)).json().items.map((item: { id: string }) => item.id),
        side,
      ).toEqual([rsvpIds[side]]);
    }
    expect((await list("SHARED")).json().items).toEqual([]);
    expect((await list("bride")).statusCode).toBe(400);
  });

  it("returns safe RSVP detail and admin attribution", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const { invitation } = await createInvitation(credentialService, {
      eventIds: [event.id],
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Detail Guest",
      invitationId: invitation.id,
    });
    const created = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    const body = created.json();

    expect(created.statusCode).toBe(200);
    expect(body.history).toMatchObject([
      {
        action: "OWNER_OVERRIDE",
        actorCategory: "ADMIN",
        actorRole: "OWNER",
        actorAdminUserId: session.owner.id,
        revision: 1,
        overrideReason: "Guest replied by phone",
      },
    ]);
    expect(body.rsvp).toMatchObject({
      dietaryNotes: "No seafood",
      guestNote: null,
      overrideReason: "Guest replied by phone",
      submittedByAdmin: true,
      adminUser: { email: OWNER_EMAIL, id: session.owner.id },
    });
    expect(body.rsvp.attendees).toHaveLength(1);
    expect(body.rsvp.eventSelections[0]).toMatchObject({
      attending: true,
      expectedAttendeeCount: 1,
    });
    expect(body.rsvp.checkinPasses).toEqual([]);
    expect(responseKeys(body)).not.toContain("qrPayload");
    expect(responseKeys(body)).not.toContain("tokenHash");
    expect(responseKeys(body)).not.toContain("publicTokenHash");
    expect(responseKeys(body)).not.toContain("passwordHash");
    expect(responseKeys(body)).not.toContain("sessionTokenHash");

    const detail = await app.inject({
      headers: { cookie: session.cookie },
      method: "GET",
      url: `/api/admin/rsvps/${body.rsvp.id}`,
    });

    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toEqual(body);
    expect(body.history[0]).toMatchObject({
      actorEmail: OWNER_EMAIL,
      changes: [],
      summary: [
        expect.stringMatching(/^Hadir · 1 orang \(1 dewasa\) · .+ 1$/),
        "Catatan makanan: No seafood",
      ],
    });
    // A legacy-shaped stored snapshot still renders.
    await prisma.rsvpChangeEvent.updateMany({
      where: { rsvpId: body.rsvp.id },
      data: {
        updatedValues: {
          status: "ACCEPTED",
          attendees: [{ type: "CHILD" }, { type: "PLUS_ONE", quantity: 2 }],
          eventSelections: [{ name: "Resepsi", attending: true }],
        },
      },
    });
    const legacy = await app.inject({
      headers: { cookie: session.cookie },
      method: "GET",
      url: `/api/admin/rsvps/${body.rsvp.id}`,
    });
    expect(legacy.json().history[0]).toMatchObject({
      changes: [],
      summary: ["Hadir · 3 orang (2 dewasa, 1 anak) · Resepsi 0"],
    });
    await prisma.adminUser.update({
      where: { id: session.owner.id },
      data: { role: "CHECKIN_STAFF" },
    });
    const denied = await app.inject({
      method: "GET",
      headers: { cookie: session.cookie },
      url: `/api/admin/rsvps/${body.rsvp.id}`,
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.body).not.toContain("history");
    await prisma.adminUser.update({
      where: { id: session.owner.id },
      data: { role: "OWNER" },
    });
    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: `/api/admin/rsvps/${randomUUID()}`,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          headers: { cookie: session.cookie },
          method: "GET",
          url: "/api/admin/rsvps/not-a-uuid",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("clears current admin attribution after a successful public RSVP and preserves it on failed public mutations", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const alternateEvent = await createEvent(2);
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      {
        eventIds: [event.id],
      },
    );
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Attribution Guest",
      invitationId: invitation.id,
    });

    const ownerOverride = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    const ownerBody = ownerOverride.json();
    const adminConfirmed = async () => {
      const list = await app.inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: "/api/admin/rsvps?status=ADMIN_CONFIRMED",
      });
      expect(list.statusCode, list.body).toBe(200);
      return {
        ids: list.json().items.map((item: { id: string }) => item.id),
        total: list.json().page.totalItems,
      };
    };

    expect(ownerOverride.statusCode).toBe(200);
    expect(await adminConfirmed()).toEqual({
      ids: [ownerBody.rsvp.id],
      total: 1,
    });
    expect(ownerBody.rsvp).toMatchObject({
      overrideReason: "Guest replied by phone",
      submittedByAdmin: true,
      version: 1,
    });

    const afterOwner = await prisma.rSVP.update({
      data: { guestNote: "Public update must preserve this" },
      include: { checkinPasses: true },
      where: { invitationId: invitation.id },
    });
    expect(afterOwner.submittedByAdminUserId).toBe(session.owner.id);
    expect(afterOwner.adminOverrideReason).toBe("Guest replied by phone");
    expect(
      afterOwner.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);

    const stalePublic = await app.inject({
      method: "PUT",
      payload: publicAcceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/public/invitations/${publicCredential}/rsvp`,
    });
    expect(stalePublic.statusCode).toBe(409);
    expect(stalePublic.json()).toMatchObject({
      error: { code: "RSVP_VERSION_CONFLICT" },
    });

    const afterStale = await prisma.rSVP.findUniqueOrThrow({
      include: { checkinPasses: true },
      where: { invitationId: invitation.id },
    });
    expect(afterStale.version).toBe(1);
    expect(afterStale.submittedByAdminUserId).toBe(session.owner.id);
    expect(afterStale.adminOverrideReason).toBe("Guest replied by phone");
    expect(
      afterStale.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);

    const invalidEligibility = await app.inject({
      method: "PUT",
      payload: publicAcceptedPayload({
        eventId: alternateEvent.id,
        expectedVersion: 1,
        inviteeId: invitee.id,
      }),
      url: `/api/public/invitations/${publicCredential}/rsvp`,
    });
    expect(invalidEligibility.statusCode).toBe(422);

    const afterInvalid = await prisma.rSVP.findUniqueOrThrow({
      include: { checkinPasses: true },
      where: { invitationId: invitation.id },
    });
    expect(afterInvalid.version).toBe(1);
    expect(afterInvalid.submittedByAdminUserId).toBe(session.owner.id);
    expect(afterInvalid.adminOverrideReason).toBe("Guest replied by phone");
    expect(
      afterInvalid.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);

    const publicUpdate = await app.inject({
      method: "PUT",
      payload: publicAcceptedPayload({
        eventId: event.id,
        expectedVersion: 1,
        inviteeId: invitee.id,
      }),
      url: `/api/public/invitations/${publicCredential}/rsvp`,
    });
    expect(publicUpdate.statusCode).toBe(200);
    expect(publicUpdate.json().rsvp.version).toBe(2);
    expect(publicUpdate.json().checkinPass).toBeNull();

    const afterPublic = await prisma.rSVP.findUniqueOrThrow({
      include: { checkinPasses: true },
      where: { invitationId: invitation.id },
    });
    expect(afterPublic.version).toBe(2);
    expect(afterPublic.guestNote).toBe("Public update must preserve this");
    expect(afterPublic.submittedByAdminUserId).toBeNull();
    expect(afterPublic.adminOverrideReason).toBeNull();
    // The guest's own answer leaves the Dikonfirmasi Admin filter.
    expect(await adminConfirmed()).toEqual({ ids: [], total: 0 });
    expect(
      afterPublic.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);

    const clearedDetail = await app.inject({
      headers: { cookie: session.cookie },
      method: "GET",
      url: `/api/admin/rsvps/${ownerBody.rsvp.id}`,
    });
    expect(clearedDetail.statusCode).toBe(200);
    expect(clearedDetail.json().rsvp).toMatchObject({
      submittedByAdmin: false,
      version: 2,
    });
    expect(clearedDetail.json().rsvp.adminUser).toBeUndefined();
    const guestEntry = clearedDetail
      .json()
      .history.find((entry: { revision: number }) => entry.revision === 2);
    expect(guestEntry.actorEmail).toBeNull();
    for (const change of guestEntry.changes)
      expect(change.before).not.toBe(change.after);
    expect(clearedDetail.json().rsvp.overrideReason).toBeUndefined();

    const laterOwnerOverride = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: {
        ...acceptedPayload({
          eventId: event.id,
          expectedVersion: 2,
          inviteeId: invitee.id,
        }),
        overrideReason: "Guest called again",
      },
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(laterOwnerOverride.statusCode).toBe(200);
    expect((await adminConfirmed()).total).toBe(1);
    expect(laterOwnerOverride.json().rsvp).toMatchObject({
      overrideReason: "Guest called again",
      submittedByAdmin: true,
      version: 3,
    });
  });

  it("overrides RSVP after the public deadline without bypassing other rules", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      {
        eventIds: [event.id],
        rsvpDeadlineAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    );
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Deadline Guest",
      invitationId: invitation.id,
    });

    const publicAttempt = await app.inject({
      method: "PUT",
      payload: {
        ...acceptedPayload({
          eventId: event.id,
          expectedVersion: null,
          inviteeId: invitee.id,
        }),
        overrideReason: undefined,
      },
      url: `/api/public/invitations/${publicCredential}/rsvp`,
    });
    expect(publicAttempt.statusCode).toBe(422);

    const adminAttempt = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });

    expect(adminAttempt.statusCode).toBe(200);
    expect(adminAttempt.json().rsvp.version).toBe(1);

    for (const payload of [
      {
        ...acceptedPayload({
          eventId: event.id,
          expectedVersion: 1,
          inviteeId: invitee.id,
        }),
        overrideReason: "",
      },
      {
        ...acceptedPayload({
          eventId: event.id,
          expectedVersion: 1,
          inviteeId: invitee.id,
        }),
        overrideReason: "a".repeat(501),
      },
      {
        ...acceptedPayload({
          eventId: event.id,
          expectedVersion: 1,
          inviteeId: invitee.id,
        }),
        guestNote: "not writable",
      },
      {
        ...acceptedPayload({
          eventId: randomUUID(),
          expectedVersion: 1,
          inviteeId: invitee.id,
        }),
      },
    ]) {
      const failed = await app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload,
        url: `/api/admin/invitations/${invitation.id}/rsvp`,
      });
      expect([400, 422]).toContain(failed.statusCode);
    }

    // Stored 0 children still allows up to the floor of 5, never more.
    const base = acceptedPayload({
      eventId: event.id,
      expectedVersion: 1,
      inviteeId: invitee.id,
    });
    const overLimit = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: {
        ...base,
        attendees: [
          ...base.attendees,
          { quantity: 6, type: "ADDITIONAL_CHILD" },
        ],
        eventSelections: [
          { attending: true, eventId: event.id, expectedAttendeeCount: 7 },
        ],
      },
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(overLimit.statusCode).toBe(422);
    expect(overLimit.json()).toMatchObject({
      error: { code: "ADDITIONAL_CHILD_LIMIT_EXCEEDED" },
    });

    const after = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: invitation.id },
      include: { attendees: true, checkinPasses: true, eventSelections: true },
    });
    expect(after.version).toBe(1);
    expect(after.submittedByAdminUserId).toBe(session.owner.id);
    expect(after.adminOverrideReason).toBe("Guest replied by phone");
    expect(after.guestNote).toBeNull();
    expect(
      after.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);
  });

  it("preserves canonical versioning, guestNote, and no check-in credential issuance", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const { invitation } = await createInvitation(credentialService, {
      eventIds: [event.id],
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Version Guest",
      invitationId: invitation.id,
    });
    const accepted = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    const rsvpId = accepted.json().rsvp.id as string;
    await prisma.rSVP.update({
      data: { guestNote: "Do not overwrite" },
      where: { id: rsvpId },
    });
    const stale = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: declinedPayload(1),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(stale.statusCode).toBe(200);

    const staleRetry = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: 1,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(staleRetry.statusCode).toBe(409);

    const declined = await prisma.rSVP.findUniqueOrThrow({
      where: { id: rsvpId },
      include: { attendees: true, checkinPasses: true, eventSelections: true },
    });
    expect(declined.version).toBe(2);
    expect(declined.guestNote).toBe("Do not overwrite");
    expect(declined.dietaryNotes).toBeNull();
    expect(declined.attendees).toHaveLength(0);
    expect(declined.eventSelections).toHaveLength(0);
    expect(
      declined.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);
    expect(
      declined.checkinPasses.filter((pass) => pass.status === "REVOKED"),
    ).toHaveLength(0);

    const reaccepted = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: acceptedPayload({
        eventId: event.id,
        expectedVersion: 2,
        inviteeId: invitee.id,
      }),
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(reaccepted.statusCode).toBe(200);
    const final = await prisma.rSVP.findUniqueOrThrow({
      where: { id: rsvpId },
      include: { checkinPasses: true },
    });
    expect(final.version).toBe(3);
    expect(final.guestNote).toBe("Do not overwrite");
    expect(
      final.checkinPasses.filter((pass) => pass.status === "ACTIVE"),
    ).toHaveLength(0);
    expect(
      final.checkinPasses.filter((pass) => pass.status === "REVOKED"),
    ).toHaveLength(0);
  });

  it("serializes OWNER/public/eligibility races through the Invitation lock", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      { eventIds: [event.id] },
    );
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Race Guest",
      invitationId: invitation.id,
    });
    const payload = acceptedPayload({
      eventId: event.id,
      expectedVersion: null,
      inviteeId: invitee.id,
    });
    const [ownerLeft, ownerRight] = await Promise.all([
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload,
        url: `/api/admin/invitations/${invitation.id}/rsvp`,
      }),
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload: { ...payload, overrideReason: "Second call" },
        url: `/api/admin/invitations/${invitation.id}/rsvp`,
      }),
    ]);
    expect([ownerLeft.statusCode, ownerRight.statusCode].sort()).toEqual([
      200, 409,
    ]);

    const existing = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: invitation.id },
    });
    const publicPayload = {
      ...acceptedPayload({
        eventId: event.id,
        expectedVersion: existing.version,
        inviteeId: invitee.id,
      }),
      overrideReason: undefined,
    };
    const [publicUpdate, ownerUpdate] = await Promise.all([
      app.inject({
        method: "PUT",
        payload: publicPayload,
        url: `/api/public/invitations/${publicCredential}/rsvp`,
      }),
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload: {
          ...acceptedPayload({
            eventId: event.id,
            expectedVersion: existing.version,
            inviteeId: invitee.id,
          }),
          overrideReason: "Concurrent owner update",
        },
        url: `/api/admin/invitations/${invitation.id}/rsvp`,
      }),
    ]);
    expect([publicUpdate.statusCode, ownerUpdate.statusCode].sort()).toEqual([
      200, 409,
    ]);

    const current = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: invitation.id },
    });
    const [eligibilityUpdate, ownerWithSelection] = await Promise.all([
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload: { eventIds: [] },
        url: `/api/admin/invitations/${invitation.id}/events`,
      }),
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload: acceptedPayload({
          eventId: event.id,
          expectedVersion: current.version,
          inviteeId: invitee.id,
        }),
        url: `/api/admin/invitations/${invitation.id}/rsvp`,
      }),
    ]);
    expect([
      eligibilityUpdate.statusCode,
      ownerWithSelection.statusCode,
    ]).toEqual(expect.arrayContaining([409]));
    const selection = await prisma.rSVPEventSelection.findFirst({
      where: { eventId: event.id, rsvp: { invitationId: invitation.id } },
    });
    const eligibility = await prisma.invitationEvent.findUnique({
      where: {
        invitationId_eventId: {
          eventId: event.id,
          invitationId: invitation.id,
        },
      },
    });
    expect(selection === null || eligibility !== null).toBe(true);
  });

  it("fills a first RSVP for OWNER only once, races a guest, and keeps archive, restore and walk-in rules", async () => {
    const session = await createOwnerAndSession();
    const [blessing, reception] = [await createEvent(1), await createEvent(2)];
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      { eventIds: [blessing.id, reception.id] },
    );
    await prisma.invitation.update({
      data: { allowPlusOne: true, maxAdditionalChildren: 2 },
      where: { id: invitation.id },
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Race First Guest",
      invitationId: invitation.id,
    });
    const url = `/api/admin/invitations/${invitation.id}/rsvp`;
    const ownerFirst = {
      ...acceptedPayload({
        eventId: blessing.id,
        expectedVersion: null,
        inviteeId: invitee.id,
      }),
      overrideReason: "Dikonfirmasi lewat telepon",
    };
    const [guest, owner] = await Promise.all([
      app.inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: null,
          status: "DECLINED",
        },
        url: `/api/public/invitations/${publicCredential}/rsvp`,
      }),
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload: ownerFirst,
        url,
      }),
    ]);
    expect([guest.statusCode, owner.statusCode].sort()).toEqual([200, 409]);
    const loser = guest.statusCode === 409 ? guest : owner;
    expect(loser.json()).toMatchObject({
      error: { code: "RSVP_VERSION_CONFLICT" },
    });
    const winner = await prisma.rSVP.findUniqueOrThrow({
      include: { attendees: true, changes: true, eventSelections: true },
      where: { invitationId: invitation.id },
    });
    // The losing write left nothing behind.
    expect(winner.version).toBe(1);
    expect(winner.changes).toHaveLength(1);
    const guestWon = guest.statusCode === 200;
    expect(winner.status).toBe(
      guestWon ? RSVPStatus.DECLINED : RSVPStatus.ACCEPTED,
    );
    expect(winner.changes[0]!.action).toBe(
      guestWon ? "INITIAL_SUBMISSION" : "OWNER_OVERRIDE",
    );
    expect(winner.submittedByAdminUserId).toBe(
      guestWon ? null : session.owner.id,
    );

    // Create-only: a second first answer is refused, never silently replacing it.
    const again = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: ownerFirst,
      url,
    });
    expect(again.statusCode).toBe(409);
    expect(
      (await prisma.rSVP.findUniqueOrThrow({ where: { id: winner.id } }))
        .version,
    ).toBe(1);

    // 2 at the first session and 4 at the second stay as entered.
    const perSession = {
      attendees: [
        { inviteeId: invitee.id, quantity: 1, type: "NAMED_INVITEE" },
        { quantity: 1, type: "PLUS_ONE" },
        { quantity: 2, type: "ADDITIONAL_CHILD" },
      ],
      dietaryNotes: null,
      eventSelections: [
        { attending: true, eventId: blessing.id, expectedAttendeeCount: 2 },
        { attending: true, eventId: reception.id, expectedAttendeeCount: 4 },
      ],
      expectedVersion: 1,
      overrideReason: "Tamu mengubah jawaban lewat telepon",
      status: "ACCEPTED",
    };
    const edited = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: perSession,
      url,
    });
    expect(edited.statusCode, edited.body).toBe(200);
    const counts = await prisma.rSVPEventSelection.findMany({
      select: { eventId: true, expectedAttendeeCount: true },
      where: { rsvpId: winner.id },
    });
    expect(
      Object.fromEntries(
        counts.map((c) => [c.eventId, c.expectedAttendeeCount]),
      ),
    ).toEqual({ [blessing.id]: 2, [reception.id]: 4 });

    const archive = await app.inject({
      headers: ownerHeaders(session),
      method: "POST",
      payload: {},
      url: `/api/admin/invitations/${invitation.id}/archive`,
    });
    expect(archive.statusCode, archive.body).toBe(200);
    const whileArchived = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: {
        ...perSession,
        expectedVersion: 2,
        status: "DECLINED",
        attendees: [],
        eventSelections: [],
      },
      url,
    });
    expect(whileArchived.statusCode).toBe(409);
    expect(
      (await prisma.rSVP.findUniqueOrThrow({ where: { id: winner.id } }))
        .status,
    ).toBe(RSVPStatus.ACCEPTED);
    const restore = await app.inject({
      headers: ownerHeaders(session),
      method: "POST",
      payload: {},
      url: `/api/admin/invitations/${invitation.id}/unarchive`,
    });
    expect(restore.statusCode, restore.body).toBe(200);
    const afterRestore = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: {
        ...perSession,
        dietaryNotes: "Tanpa kacang",
        expectedVersion: 2,
      },
      url,
    });
    expect(afterRestore.statusCode, afterRestore.body).toBe(200);

    const operationId = randomUUID();
    await prisma.receptionAction.create({
      data: {
        actorRole: "OWNER",
        eventId: reception.id,
        invitationId: invitation.id,
        kind: "WALKIN",
        operationId,
        operatorId: session.owner.id,
        payloadHash: "synthetic",
        reason: "synthetic",
        receipt: {},
        verificationMethod: "MANUAL",
      },
    });
    await prisma.walkinRegistration.create({
      data: {
        affiliation: "synthetic",
        arrivingCount: 1,
        companionCount: 0,
        expectedCount: 1,
        invitationId: invitation.id,
        leadName: "Race First Guest",
        operationId,
        reviewedMatchIds: [],
      },
    });
    const locked = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: { ...perSession, expectedVersion: 3 },
      url,
    });
    expect(locked.statusCode).toBe(409);
    expect(locked.json()).toMatchObject({
      error: { code: "RSVP_LOCKED_AFTER_CHECKIN" },
    });
    expect(
      (await prisma.rSVP.findUniqueOrThrow({ where: { id: winner.id } }))
        .version,
    ).toBe(3);
  });

  it("keeps the first answer and rejects the second in either guest/OWNER order", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    for (const ownerFirst of [false, true]) {
      const { invitation, publicCredential } = await createInvitation(
        credentialService,
        { eventIds: [event.id] },
      );
      const invitee = await createInvitee({
        displayOrder: 0,
        fullName: "Order Guest",
        invitationId: invitation.id,
      });
      const guestWrite = () =>
        app.inject({
          method: "PUT",
          payload: {
            attendees: [],
            eventSelections: [],
            expectedVersion: null,
            status: "DECLINED",
          },
          url: `/api/public/invitations/${publicCredential}/rsvp`,
        });
      const ownerWrite = () =>
        app.inject({
          headers: ownerHeaders(session),
          method: "PUT",
          payload: acceptedPayload({
            eventId: event.id,
            expectedVersion: null,
            inviteeId: invitee.id,
          }),
          url: `/api/admin/invitations/${invitation.id}/rsvp`,
        });
      const [first, second] = ownerFirst
        ? [ownerWrite, guestWrite]
        : [guestWrite, ownerWrite];
      expect((await first()).statusCode).toBe(200);
      const late = await second();
      expect(late.statusCode).toBe(409);
      expect(late.json()).toMatchObject({
        error: { code: "RSVP_VERSION_CONFLICT" },
      });
      const rsvp = await prisma.rSVP.findUniqueOrThrow({
        include: { attendees: true, changes: true, eventSelections: true },
        where: { invitationId: invitation.id },
      });
      expect({
        actions: rsvp.changes.map((change) => change.action),
        admin: rsvp.submittedByAdminUserId,
        attendees: rsvp.attendees.length,
        selections: rsvp.eventSelections.length,
        status: rsvp.status,
        version: rsvp.version,
      }).toEqual(
        ownerFirst
          ? {
              actions: ["OWNER_OVERRIDE"],
              admin: session.owner.id,
              attendees: 1,
              selections: 1,
              status: RSVPStatus.ACCEPTED,
              version: 1,
            }
          : {
              actions: ["INITIAL_SUBMISSION"],
              admin: null,
              attendees: 0,
              selections: 0,
              status: RSVPStatus.DECLINED,
              version: 1,
            },
      );
    }
  });

  it("reports an OWNER answer per acara and a later guest change in Rincian, Katering, dashboard and export", async () => {
    const session = await createOwnerAndSession();
    const [blessing, reception] = [await createEvent(1), await createEvent(2)];
    const { invitation, publicCredential } = await createInvitation(
      credentialService,
      { eventIds: [blessing.id, reception.id] },
    );
    await prisma.invitation.update({
      data: { allowPlusOne: true, maxAdditionalChildren: 2 },
      where: { id: invitation.id },
    });
    const invitee = await createInvitee({
      displayOrder: 0,
      fullName: "Report Guest",
      invitationId: invitation.id,
    });
    const owner = await app.inject({
      headers: ownerHeaders(session),
      method: "PUT",
      payload: {
        attendees: [
          { inviteeId: invitee.id, quantity: 1, type: "NAMED_INVITEE" },
          { quantity: 1, type: "PLUS_ONE" },
          { quantity: 2, type: "ADDITIONAL_CHILD" },
        ],
        eventSelections: [
          { attending: true, eventId: blessing.id, expectedAttendeeCount: 2 },
          { attending: true, eventId: reception.id, expectedAttendeeCount: 4 },
        ],
        expectedVersion: null,
        overrideReason: "Dikonfirmasi lewat telepon",
        status: "ACCEPTED",
      },
      url: `/api/admin/invitations/${invitation.id}/rsvp`,
    });
    expect(owner.statusCode, owner.body).toBe(200);
    const get = async (url: string) => {
      const response = await app.inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response;
    };
    async function surfaces() {
      const rincian = (
        await get("/api/admin/reports/households?rsvpStatus=ACCEPTED")
      ).json().items[0].eventCounts as {
        eventId: string;
        expectedAttendeeCount: number;
      }[];
      const catering = (await get("/api/admin/reports/catering/live")).json()
        .totals.events as { id: string; rsvpExpected: number }[];
      const dashboard = (await get("/api/admin/dashboard")).json()
        .expectedByEvent as {
        event: { id: string };
        expectedAttendeeCount: number;
      }[];
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        (await get("/api/admin/reports/export.xlsx")).rawPayload as never,
      );
      const detail = workbook.getWorksheet("Detail RSVP")!;
      const header = detail.getRow(1).values as unknown[];
      const row = detail.getRow(2).values as unknown[];
      return [blessing, reception].map((event) => ({
        catering: catering.find(({ id }) => id === event.id)?.rsvpExpected,
        dashboard: dashboard.find((entry) => entry.event.id === event.id)
          ?.expectedAttendeeCount,
        export: row[header.indexOf(event.name)],
        rincian: rincian.find(({ eventId }) => eventId === event.id)
          ?.expectedAttendeeCount,
      }));
    }
    expect(await surfaces()).toEqual([
      { catering: 2, dashboard: 2, export: 2, rincian: 2 },
      { catering: 4, dashboard: 4, export: 4, rincian: 4 },
    ]);

    // The guest trims 4 to 2: every surface follows and admin attribution clears.
    const guest = await app.inject({
      method: "PUT",
      payload: {
        attendees: [
          { inviteeId: invitee.id, quantity: 1, type: "NAMED_INVITEE" },
          { quantity: 1, type: "PLUS_ONE" },
        ],
        eventSelections: [
          { attending: true, eventId: blessing.id, expectedAttendeeCount: 2 },
          { attending: true, eventId: reception.id, expectedAttendeeCount: 2 },
        ],
        expectedVersion: 1,
        status: "ACCEPTED",
      },
      url: `/api/public/invitations/${publicCredential}/rsvp`,
    });
    expect(guest.statusCode, guest.body).toBe(200);
    expect(await surfaces()).toEqual([
      { catering: 2, dashboard: 2, export: 2, rincian: 2 },
      { catering: 2, dashboard: 2, export: 2, rincian: 2 },
    ]);
    const rsvp = await prisma.rSVP.findUniqueOrThrow({
      include: { changes: { orderBy: { revision: "asc" } } },
      where: { invitationId: invitation.id },
    });
    expect(rsvp.submittedByAdminUserId).toBeNull();
    expect(rsvp.changes.map((change) => change.action)).toEqual([
      "OWNER_OVERRIDE",
      "GUEST_UPDATE",
    ]);
  });

  it("lets the OWNER record Hadir without guest RSVP and turn the guest form back on", async () => {
    const session = await createOwnerAndSession();
    const event = await createEvent(1);
    const deadline = new Date("2099-01-09T07:00:00.000Z");
    const known = await createInvitation(credentialService, {
      eventIds: [event.id],
      rsvpDeadlineAt: deadline,
    });
    const ordinary = await createInvitation(credentialService, {
      eventIds: [event.id],
      rsvpDeadlineAt: deadline,
    });
    const knownGuest = await createInvitee({
      displayOrder: 0,
      fullName: "Known Guest",
      invitationId: known.invitation.id,
    });
    const ordinaryGuest = await createInvitee({
      displayOrder: 0,
      fullName: "Ordinary Guest",
      invitationId: ordinary.invitation.id,
    });
    const url = `/api/admin/invitations/${known.invitation.id}/rsvp`;
    const publicUrl = `/api/public/invitations/${known.publicCredential}`;
    const put = (payload: object) =>
      app.inject({
        headers: ownerHeaders(session),
        method: "PUT",
        payload,
        url,
      });
    const get = (path: string) =>
      app.inject({
        headers: { cookie: session.cookie },
        method: "GET",
        url: path,
      });
    const stored = () =>
      prisma.rSVP.findUniqueOrThrow({
        include: { changes: { orderBy: { revision: "asc" } } },
        where: { invitationId: known.invitation.id },
      });
    const accepted = (expectedVersion: number | null) =>
      acceptedPayload({
        eventId: event.id,
        expectedVersion,
        inviteeId: knownGuest.id,
      });

    // Only Hadir can turn off guest RSVP; the field is named and nothing is written.
    const declinedWithFlag = await put({
      ...declinedPayload(null),
      guestSelfServiceDisabled: true,
    });
    expect(declinedWithFlag.statusCode).toBe(400);
    expect(declinedWithFlag.json()).toMatchObject({
      error: {
        code: "VALIDATION_ERROR",
        details: { field: "guestSelfServiceDisabled" },
      },
    });
    expect(
      await prisma.rSVP.count({ where: { invitationId: known.invitation.id } }),
    ).toBe(0);
    expect(
      (await put({ ...accepted(null), guestSelfServiceDisabled: "yes" }))
        .statusCode,
    ).toBe(400);

    const optIn = await put({
      ...accepted(null),
      guestSelfServiceDisabled: true,
    });
    expect(optIn.statusCode, optIn.body).toBe(200);
    expect(optIn.json().rsvp).toMatchObject({
      guestSelfServiceDisabled: true,
      status: "ACCEPTED",
      version: 1,
    });
    expect(optIn.json().history[0].summary).toContain("Tanpa RSVP dari tamu");
    let row = await stored();
    expect(row.guestSelfServiceDisabled).toBe(true);
    expect(row.changes[0]).toMatchObject({
      action: "OWNER_OVERRIDE",
      updatedValues: { guestSelfServiceDisabled: true },
    });
    expect(
      (await get(`/api/admin/invitations/${known.invitation.id}`)).json()
        .invitation.rsvp,
    ).toMatchObject({ guestSelfServiceDisabled: true, status: "ACCEPTED" });

    // The guest sees an invitation without RSVP, and every RSVP route is closed with no write.
    const page = (await app.inject({ method: "GET", url: publicUrl })).json();
    expect(page.invitation).toMatchObject({
      rsvpDeadlineAt: null,
      rsvpRequired: false,
    });
    const closed = [
      await app.inject({ method: "GET", url: `${publicUrl}/rsvp` }),
      await app.inject({
        method: "PUT",
        payload: publicAcceptedPayload({
          eventId: event.id,
          expectedVersion: 1,
          inviteeId: knownGuest.id,
        }),
        url: `${publicUrl}/rsvp`,
      }),
      await app.inject({
        method: "PUT",
        payload: {
          attendees: [],
          eventSelections: [],
          expectedVersion: 1,
          status: "DECLINED",
        },
        url: `${publicUrl}/rsvp`,
      }),
      await app.inject({
        method: "PATCH",
        payload: { dietaryNotes: "Vegetarian", expectedVersion: 1 },
        url: `${publicUrl}/rsvp`,
      }),
    ];
    for (const response of closed) {
      expect(response.statusCode, response.body).toBe(422);
      expect(response.json()).toMatchObject({
        error: { code: "RSVP_NOT_REQUIRED" },
      });
    }
    row = await stored();
    expect(row).toMatchObject({ dietaryNotes: "No seafood", version: 1 });
    expect(row.changes).toHaveLength(1);

    // An ordinary invitation in the same event keeps its guest form.
    const ordinaryUrl = `/api/public/invitations/${ordinary.publicCredential}`;
    expect(
      (await app.inject({ method: "GET", url: ordinaryUrl })).json().invitation,
    ).toMatchObject({
      rsvpDeadlineAt: deadline.toISOString(),
      rsvpRequired: true,
    });
    const ordinaryAnswer = await app.inject({
      method: "PUT",
      payload: publicAcceptedPayload({
        eventId: event.id,
        expectedVersion: null,
        inviteeId: ordinaryGuest.id,
      }),
      url: `${ordinaryUrl}/rsvp`,
    });
    expect(ordinaryAnswer.statusCode, ordinaryAnswer.body).toBe(200);

    // Counts treat the known guest like any other Hadir answer.
    const dashboard = (await get("/api/admin/dashboard")).json();
    expect(dashboard.rsvp).toMatchObject({ accepted: 2, pending: 0 });
    expect(
      dashboard.expectedByEvent.find(
        (entry: { event: { id: string } }) => entry.event.id === event.id,
      ),
    ).toMatchObject({ acceptedInvitations: 2, expectedAttendeeCount: 2 });

    // An OWNER correction that omits the field keeps it.
    const corrected = await put({
      ...accepted(1),
      dietaryNotes: "Tanpa kacang",
    });
    expect(corrected.statusCode, corrected.body).toBe(200);
    expect(corrected.json().rsvp).toMatchObject({
      dietaryNotes: "Tanpa kacang",
      guestSelfServiceDisabled: true,
      version: 2,
    });
    const stale = await put({
      ...accepted(1),
      guestSelfServiceDisabled: false,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: { code: "RSVP_VERSION_CONFLICT" },
    });
    expect((await stored()).guestSelfServiceDisabled).toBe(true);

    // Turning it off alone is a real revision, and the guest form returns.
    const optOut = await put({
      ...accepted(2),
      dietaryNotes: "Tanpa kacang",
      guestSelfServiceDisabled: false,
    });
    expect(optOut.statusCode, optOut.body).toBe(200);
    expect(optOut.json().rsvp).toMatchObject({
      guestSelfServiceDisabled: false,
      version: 3,
    });
    expect(
      optOut
        .json()
        .history.find((entry: { revision: number }) => entry.revision === 3)
        .changes,
    ).toEqual([expect.objectContaining({ field: "guestSelfServiceDisabled" })]);
    expect(
      (await app.inject({ method: "GET", url: publicUrl })).json().invitation,
    ).toMatchObject({
      rsvpDeadlineAt: deadline.toISOString(),
      rsvpRequired: true,
    });
    const reopened = await app.inject({
      method: "GET",
      url: `${publicUrl}/rsvp`,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(reopened.json()).toMatchObject({
      canEdit: true,
      rsvp: { version: 3 },
    });

    // Tidak hadir always clears it.
    expect(
      (await put({ ...accepted(3), guestSelfServiceDisabled: true }))
        .statusCode,
    ).toBe(200);
    const declined = await put(declinedPayload(4));
    expect(declined.statusCode, declined.body).toBe(200);
    expect(declined.json().rsvp).toMatchObject({
      guestSelfServiceDisabled: false,
      status: "DECLINED",
      version: 5,
    });

    // PostgreSQL refuses the flag on anything but Hadir.
    await expect(
      prisma.rSVP.update({
        data: { guestSelfServiceDisabled: true },
        where: { invitationId: known.invitation.id },
      }),
    ).rejects.toThrow();
  });
});
