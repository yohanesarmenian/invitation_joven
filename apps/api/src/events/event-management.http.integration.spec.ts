import "reflect-metadata";
import { randomInt, randomUUID } from "node:crypto";
import { Client } from "pg";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { PrismaService } from "../database/prisma.service.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
import { CredentialService } from "../security/credential.service.js";
import type {
  EventFieldsDto,
  ManagedEventsDto,
} from "./event-management.dto.js";

const origin = "http://localhost:3001";
const base = "/api/admin/event-management";
describe("OWNER event management with real PostgreSQL", () => {
  let app: NestFastifyApplication,
    prisma: PrismaService,
    credentials: CredentialService,
    eventId: string,
    ownerId: string;
  let owner: Record<string, string>,
    staff: Record<string, string>,
    guestManager: Record<string, string>;
  const events: string[] = [],
    users: string[] = [],
    invitations: string[] = [];
  const fields = (): EventFieldsDto => ({
    slug: `managed-${randomUUID()}`,
    name: "Synthetic wedding event",
    description: null,
    startsAt: "2028-01-10T08:30:00+07:00",
    endsAt: "2028-01-10T10:30:00+07:00",
    venueName: "Synthetic venue",
    address: "Synthetic address",
    googleMapsUrl: "https://www.google.com/maps?q=synthetic",
    displayOrder: randomInt(1_000_000_001, 2_000_000_000),
    isActive: true,
    rsvpRequired: true,
  });
  let original: EventFieldsDto;
  const save = (patch: Partial<EventFieldsDto> = {}, version = 1) =>
    app.inject({
      method: "PUT",
      url: `${base}/${eventId}`,
      headers: owner,
      payload: { ...original, ...patch, expectedVersion: version },
    });
  async function invite(accepted = false) {
    const id = randomUUID(),
      token = credentials.deriveCredential({
        namespace: "invitation",
        stableId: id,
        version: 1,
      });
    await prisma.invitation.create({
      data: {
        id,
        displayName: "Synthetic event household",
        publicTokenHash: credentials.hashCredential(token),
        invitationEvents: { create: { eventId } },
      },
    });
    invitations.push(id);
    if (accepted)
      await prisma.rSVP.create({
        data: {
          invitationId: id,
          status: "ACCEPTED",
          version: 1,
          eventSelections: {
            create: { eventId, attending: true, expectedAttendeeCount: 1 },
          },
        },
      });
    return { id, token };
  }
  beforeAll(async () => {
    process.env.CREDENTIAL_SECRET ??=
      "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    process.env.ADMIN_ORIGIN = origin;
    process.env.PUBLIC_INVITATION_BASE_URL = "http://localhost:3000";
    process.env.NODE_ENV = "test";
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { logger: false },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    prisma = app.get(PrismaService);
    credentials = app.get(CredentialService);
    const passwordHash = await new AdminPasswordService().hashPassword(
      "synthetic event password",
    );
    for (const role of ["OWNER", "CHECKIN_STAFF", "GUEST_MANAGER"] as const) {
      const user = await prisma.adminUser.create({
        data: {
          email: `managed-${randomUUID()}@example.com`,
          role,
          passwordHash,
        },
      });
      users.push(user.id);
      const tokens = new AdminSessionTokenService().generateSessionTokens();
      await prisma.adminSession.create({
        data: {
          adminUserId: user.id,
          sessionTokenHash: tokens.sessionTokenHash,
          csrfTokenHash: tokens.csrfTokenHash,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      const headers = {
        cookie: `admin_session=${tokens.sessionToken}`,
        origin,
        "x-csrf-token": tokens.csrfToken,
      };
      if (role === "OWNER") {
        owner = headers;
        ownerId = user.id;
      } else if (role === "CHECKIN_STAFF") staff = headers;
      else guestManager = headers;
    }
  });
  beforeEach(async () => {
    original = fields();
    const event = await prisma.event.create({ data: original });
    eventId = event.id;
    events.push(eventId);
  });
  afterAll(async () => {
    if (prisma) {
      for (const id of invitations) {
        await prisma.$queryRaw`SELECT public.delete_admin_invitation(${id}::uuid)`;
      }
      await prisma.event.deleteMany({ where: { id: { in: events } } });
      await prisma.adminSession.deleteMany({
        where: { adminUserId: { in: users } },
      });
      await prisma.adminActivityEvent.deleteMany({
        where: { actorAdminUserId: { in: users } },
      });
      await prisma.adminUser.deleteMany({ where: { id: { in: users } } });
    }
    await app?.close();
  });
  it("requires OWNER and CSRF and preserves catalog read shape", async () => {
    expect((await app.inject({ method: "GET", url: base })).statusCode).toBe(
      401,
    );
    expect(
      (await app.inject({ method: "GET", url: base, headers: guestManager }))
        .statusCode,
    ).toBe(403);
    for (const method of ["GET", "POST", "PUT"] as const)
      expect(
        (
          await app.inject({
            method,
            url: method === "PUT" ? `${base}/${eventId}` : base,
            headers: staff,
            ...(method !== "GET" ? { payload: original } : {}),
          })
        ).statusCode,
      ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: base,
          headers: { cookie: owner.cookie, origin },
          payload: original,
        })
      ).json().error.code,
    ).toBe("CSRF_INVALID");
    expect(
      (
        await app.inject({
          method: "POST",
          url: base,
          headers: { ...owner, origin: "http://localhost:3851" },
          payload: original,
        })
      ).statusCode,
    ).toBe(403);
    const list = await app.inject({ method: "GET", url: base, headers: owner });
    expect(list.statusCode).toBe(200);
    expect(list.headers["cache-control"]).toBe("no-store");
    expect(
      list.json().items.find((r: { id: string }) => r.id === eventId).usage,
    ).toEqual({ invitations: 0, rsvps: 0, checkins: 0 });
    const catalog = (
      await app.inject({
        method: "GET",
        url: "/api/admin/events",
        headers: owner,
      })
    ).json();
    expect(
      catalog.events.find((r: { id: string }) => r.id === eventId),
    ).not.toHaveProperty("version");
  });
  it("requires OWNER and CSRF for event deletion and returns 404 after delete", async () => {
    const url = base + "/" + eventId;
    for (const headers of [
      staff,
      guestManager,
      { cookie: owner.cookie, origin },
    ]) {
      expect(
        (await app.inject({ method: "DELETE", url, headers })).statusCode,
      ).toBe(403);
    }
    expect(
      (await app.inject({ method: "DELETE", url, headers: owner })).statusCode,
    ).toBe(204);
    expect(await prisma.event.count({ where: { id: eventId } })).toBe(0);
    expect(
      (await app.inject({ method: "DELETE", url, headers: owner })).statusCode,
    ).toBe(404);
  });

  it("deletes an event and its history while preserving invitations and other session answers", async () => {
    const surviving = await prisma.event.create({ data: fields() });
    events.push(surviving.id);
    const household = await invite(true);
    const onlyRemoved = await invite(true);
    await prisma.invitation.update({
      where: { id: household.id },
      data: { status: "ARCHIVED" },
    });
    await prisma.invitationEvent.createMany({
      data: [household, onlyRemoved].map(({ id }) => ({
        invitationId: id,
        eventId: surviving.id,
      })),
    });
    const rsvp = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: household.id },
    });
    await prisma.rSVPEventSelection.create({
      data: {
        rsvpId: rsvp.id,
        eventId: surviving.id,
        attending: true,
        expectedAttendeeCount: 2,
      },
    });
    const removedSelection = {
      eventId,
      name: original.name,
      attending: true,
      expectedAttendeeCount: 1,
    };
    const retainedSelection = {
      eventId: surviving.id,
      name: surviving.name,
      attending: true,
      expectedAttendeeCount: 2,
    };
    const onlyRemovedRsvp = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: onlyRemoved.id },
    });
    const obsoletePass = await prisma.checkinPass.create({
      data: {
        invitationId: onlyRemoved.id,
        rsvpId: onlyRemovedRsvp.id,
        tokenHash: randomUUID(),
      },
    });
    await prisma.rSVP.update({
      where: { id: rsvp.id },
      data: { publicPartyMode: "FAMILY", dietaryNotes: "Synthetic diet" },
    });
    await prisma.rsvpChangeEvent.createMany({
      data: [
        {
          rsvpId: rsvp.id,
          invitationId: household.id,
          revision: 1,
          action: "INITIAL_SUBMISSION",
          actorCategory: "GUEST_LINK",
          updatedValues: {
            status: "ACCEPTED",
            partyMode: "FAMILY",
            eventSelections: [removedSelection, retainedSelection],
          },
          changes: [{ field: "events", before: "None", after: original.name }],
        },
        {
          rsvpId: onlyRemovedRsvp.id,
          invitationId: onlyRemoved.id,
          revision: 1,
          action: "INITIAL_SUBMISSION",
          actorCategory: "GUEST_LINK",
          updatedValues: {
            status: "ACCEPTED",
            eventSelections: [removedSelection],
          },
          changes: [],
        },
      ],
    });
    const record = await prisma.checkinRecord.create({
      data: {
        invitationId: household.id,
        eventId,
        confirmedByAdminUserId: ownerId,
        method: "MANUAL",
        attendeeCount: 1,
        arrivals: {
          create: {
            operationId: randomUUID(),
            invitationId: household.id,
            eventId,
            attendeeCount: 1,
            expectedAttendeeCount: 1,
            totalAfter: 1,
            confirmedByAdminUserId: ownerId,
            actorRole: "OWNER",
            method: "MANUAL",
            verificationMethod: "PHYSICAL_INVITATION",
            payloadHash: "synthetic",
          },
        },
      },
    });
    const keptArrival = await prisma.checkinRecord.create({
      data: {
        invitationId: household.id,
        eventId: surviving.id,
        confirmedByAdminUserId: ownerId,
        method: "MANUAL",
        attendeeCount: 1,
      },
    });
    await prisma.eventContent.create({ data: { eventId, draft: {} } });
    await prisma.eventContentAsset.create({
      data: {
        eventId,
        bytes: Buffer.from([1]),
        byteSize: 1,
        mimeType: "image/png",
        kind: "IMAGE",
      },
    });
    const result = await app.inject({
      method: "DELETE",
      url: base + "/" + eventId,
      headers: owner,
    });
    expect(result.statusCode).toBe(204);
    expect(await prisma.event.count({ where: { id: eventId } })).toBe(0);
    expect(await prisma.eventContent.count({ where: { eventId } })).toBe(0);
    expect(await prisma.eventContentAsset.count({ where: { eventId } })).toBe(
      0,
    );
    expect(
      await prisma.invitation.count({
        where: { id: { in: [household.id, onlyRemoved.id] } },
      }),
    ).toBe(2);
    expect(
      await prisma.invitationEvent.count({ where: { eventId: surviving.id } }),
    ).toBe(2);
    expect(await prisma.rSVPEventSelection.count({ where: { eventId } })).toBe(
      0,
    );
    expect(
      await prisma.rSVPEventSelection.findFirst({ where: { rsvpId: rsvp.id } }),
    ).toMatchObject({
      eventId: surviving.id,
      attending: true,
      expectedAttendeeCount: 2,
    });
    expect(
      await prisma.rSVP.findUnique({ where: { id: onlyRemovedRsvp.id } }),
    ).toMatchObject({ status: "PENDING", version: 2, submittedAt: null });
    expect(
      await prisma.rSVP.findUnique({ where: { id: rsvp.id } }),
    ).toMatchObject({
      status: "ACCEPTED",
      version: 2,
      dietaryNotes: "Synthetic diet",
      publicPartyMode: "FAMILY",
    });
    expect(
      await prisma.rsvpChangeEvent.findMany({
        where: { rsvpId: rsvp.id },
        orderBy: { revision: "asc" },
      }),
    ).toMatchObject([
      {
        revision: 1,
        updatedValues: { eventSelections: [retainedSelection] },
        changes: [],
      },
      {
        revision: 2,
        action: "EVENT_REMOVED",
        actorAdminUserId: ownerId,
        updatedValues: {
          partyMode: "FAMILY",
          eventSelections: [retainedSelection],
        },
      },
    ]);
    expect(
      await prisma.rsvpChangeEvent.findMany({
        where: { rsvpId: onlyRemovedRsvp.id },
      }),
    ).toMatchObject([
      {
        revision: 2,
        action: "EVENT_REMOVED",
        updatedValues: { status: "PENDING", eventSelections: [] },
      },
    ]);
    expect(
      await prisma.checkinPass.count({ where: { id: obsoletePass.id } }),
    ).toBe(0);
    const reset = await app.inject({
      method: "GET",
      url: "/api/public/invitations/" + onlyRemoved.token + "/rsvp",
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({
      canEdit: true,
      rsvp: { status: "PENDING", version: 2, eventSelections: [] },
    });
    expect(
      await prisma.checkinArrival.count({
        where: { checkinRecordId: record.id },
      }),
    ).toBe(0);
    expect(await prisma.checkinRecord.count({ where: { eventId } })).toBe(0);
    expect(
      await prisma.checkinRecord.count({ where: { id: keptArrival.id } }),
    ).toBe(1);
  });

  it("gives a Tanpa RSVP guest the form back when their only session is deleted", async () => {
    const flagged = await invite(true);
    const ordinary = await invite(true);
    await prisma.rSVP.update({
      where: { invitationId: flagged.id },
      data: { guestSelfServiceDisabled: true },
    });
    const deleted = await app.inject({
      method: "DELETE",
      url: base + "/" + eventId,
      headers: owner,
    });
    expect(deleted.statusCode, deleted.body).toBe(204);
    for (const { id } of [flagged, ordinary])
      expect(
        await prisma.rSVP.findUnique({ where: { invitationId: id } }),
      ).toMatchObject({
        status: "PENDING",
        version: 2,
        guestSelfServiceDisabled: false,
      });
  });

  it("keeps Tanpa RSVP when another selected session survives an event deletion", async () => {
    const surviving = await prisma.event.create({ data: fields() });
    events.push(surviving.id);
    const flagged = await invite(true);
    await prisma.invitationEvent.create({
      data: { invitationId: flagged.id, eventId: surviving.id },
    });
    const rsvp = await prisma.rSVP.update({
      where: { invitationId: flagged.id },
      data: {
        guestSelfServiceDisabled: true,
        eventSelections: {
          create: {
            eventId: surviving.id,
            attending: true,
            expectedAttendeeCount: 1,
          },
        },
      },
    });
    const deleted = await app.inject({
      method: "DELETE",
      url: base + "/" + eventId,
      headers: owner,
    });
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect(
      await prisma.rSVP.findUnique({ where: { id: rsvp.id } }),
    ).toMatchObject({
      status: "ACCEPTED",
      version: 2,
      guestSelfServiceDisabled: true,
    });
    const submit = await app.inject({
      method: "PUT",
      url: "/api/public/invitations/" + flagged.token + "/rsvp",
      payload: {
        attendees: [],
        eventSelections: [],
        expectedVersion: 2,
        status: "DECLINED",
      },
    });
    expect(submit.statusCode, submit.body).toBe(422);
    expect(submit.json()).toMatchObject({
      error: { code: "RSVP_NOT_REQUIRED" },
    });
  });

  it("deletes a used invitation and its responses, guest wishes and access history", async () => {
    const { id, token } = await invite(true);
    const url = "/api/admin/invitations/" + id;
    await prisma.invitation.update({
      where: { id },
      data: { openCount: 1, firstOpenedAt: new Date() },
    });
    const invitee = await prisma.invitee.create({
      data: {
        invitationId: id,
        displayOrder: 0,
        fullName: "Synthetic guest",
        category: "ADULT",
      },
    });
    const rsvp = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: id },
    });
    await prisma.rSVPAttendee.create({
      data: {
        rsvpId: rsvp.id,
        inviteeId: invitee.id,
        attendeeType: "NAMED_INVITEE",
        quantity: 1,
      },
    });
    await prisma.rsvpChangeEvent.create({
      data: {
        invitationId: id,
        rsvpId: rsvp.id,
        revision: 1,
        action: "INITIAL_SUBMISSION",
        actorCategory: "GUEST_LINK",
        updatedValues: { status: "ACCEPTED" },
        changes: [],
      },
    });
    const message = await prisma.guestMessage.create({
      data: {
        invitationId: id,
        message: "Synthetic wish",
        submissions: {
          create: { submissionId: randomUUID(), requestHash: "synthetic" },
        },
      },
    });
    const action = await prisma.receptionAction.create({
      data: {
        operationId: randomUUID(),
        kind: "WALKIN",
        invitationId: id,
        eventId,
        operatorId: ownerId,
        actorRole: "OWNER",
        payloadHash: "synthetic",
        reason: "Synthetic",
        verificationMethod: "PHYSICAL_INVITATION",
        receipt: {},
      },
    });
    await prisma.walkinRegistration.create({
      data: {
        invitationId: id,
        operationId: action.operationId,
        leadName: "Synthetic guest",
        companionCount: 0,
        expectedCount: 1,
        arrivingCount: 1,
        affiliation: "Synthetic",
        reviewedMatchIds: [],
      },
    });
    await prisma.checkinPass.create({
      data: { invitationId: id, rsvpId: rsvp.id, tokenHash: randomUUID() },
    });
    expect(
      (await app.inject({ method: "DELETE", url, headers: staff })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "DELETE", url, headers: owner })).statusCode,
    ).toBe(204);
    expect(await prisma.invitation.count({ where: { id } })).toBe(0);
    expect(await prisma.invitee.count({ where: { invitationId: id } })).toBe(0);
    expect(
      await prisma.invitationEvent.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(await prisma.rSVP.count({ where: { invitationId: id } })).toBe(0);
    expect(
      await prisma.rsvpChangeEvent.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(
      await prisma.guestMessage.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(
      await prisma.wishSubmission.count({ where: { messageId: message.id } }),
    ).toBe(0);
    expect(
      await prisma.checkinPass.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(
      await prisma.walkinRegistration.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(
      await prisma.receptionAction.count({ where: { invitationId: id } }),
    ).toBe(0);
    expect(await prisma.event.count({ where: { id: eventId } })).toBe(1);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/public/invitations/" + token,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("leaves both records intact when an invitation writer holds its lock", async () => {
    const { id } = await invite(true);
    const connection = new Client({
      connectionString: process.env.DATABASE_URL,
    });
    await connection.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(
        "SELECT id FROM invitations WHERE id=$1 FOR UPDATE",
        [id],
      );
      for (const url of [
        base + "/" + eventId,
        "/api/admin/invitations/" + id,
      ]) {
        const response = await app.inject({
          method: "DELETE",
          url,
          headers: owner,
        });
        expect(response.statusCode).toBe(409);
        expect(response.json().error.code).toBe("CONFLICT");
      }
      expect(
        await prisma.invitationEvent.count({
          where: { invitationId: id, eventId },
        }),
      ).toBe(1);
      expect(
        await prisma.rSVP.count({
          where: { invitationId: id, status: "ACCEPTED" },
        }),
      ).toBe(1);
    } finally {
      await connection.query("ROLLBACK");
      await connection.end();
    }
  });

  it("purges target entries from a catering snapshot and keeps other rows and the snapshot version", async () => {
    const { id } = await invite();
    const retained = await invite();
    const other = await prisma.event.create({ data: fields() });
    events.push(other.id);
    const retainedRow = {
      invitationId: retained.id,
      eventId: other.id,
      rsvpExpected: 3,
    };
    const snapshot = await prisma.cateringSnapshot.create({
      data: {
        version: randomInt(1_000_000_001, 2_000_000_000),
        operationId: randomUUID(),
        capturedAt: new Date(),
        capturedById: ownerId,
        payload: {
          scope: { eventId: null, includeArchived: false },
          events: [
            { id: eventId, name: original.name },
            { id: other.id, name: other.name },
          ],
          rows: [
            { invitationId: id, eventId: other.id },
            { invitationId: retained.id, eventId },
            retainedRow,
          ],
        },
      },
    });
    try {
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/admin/invitations/" + id,
            headers: owner,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: base + "/" + eventId,
            headers: owner,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        await prisma.cateringSnapshot.findUnique({
          where: { version: snapshot.version },
        }),
      ).toMatchObject({
        operationId: snapshot.operationId,
        payload: {
          events: [{ id: other.id, name: other.name }],
          rows: [retainedRow],
        },
      });
    } finally {
      await prisma.cateringSnapshot.delete({
        where: { version: snapshot.version },
      });
    }
  });

  it("creates and persists all fields, nullable dates, inactive state and unique constraints", async () => {
    const body = {
      ...fields(),
      startsAt: null,
      endsAt: null,
      venueName: null,
      address: null,
      googleMapsUrl: null,
      isActive: false,
    };
    const response = await app.inject({
      method: "POST",
      url: base,
      headers: owner,
      payload: body,
    });
    expect(response.statusCode).toBe(200);
    const created = response.json();
    events.push(created.id);
    expect(created).toMatchObject({ ...body, version: 1 });
    expect(created).not.toHaveProperty("overview");
    expect(
      (
        await save({
          name: "Updated venue event",
          description: "Details",
          isActive: false,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: eventId } }),
    ).toMatchObject({
      name: "Updated venue event",
      version: 2,
      isActive: false,
    });
    for (const duplicate of [
      { ...fields(), slug: original.slug },
      { ...fields(), displayOrder: original.displayOrder },
    ]) {
      const result = await app.inject({
        method: "POST",
        url: base,
        headers: owner,
        payload: duplicate,
      });
      expect(result.statusCode).toBe(409);
      expect(result.json().error.code).toBe("EVENT_UNIQUE_CONFLICT");
    }
  });
  it("projects per-event active eligibility and saved attending RSVP counts without guest data", async () => {
    const inactive = await prisma.event.create({
      data: { ...fields(), isActive: false },
    });
    const unused = await prisma.event.create({ data: fields() });
    events.push(inactive.id, unused.id);
    const shared = await invite(true);
    await prisma.invitationEvent.create({
      data: { invitationId: shared.id, eventId: inactive.id },
    });
    const rsvp = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: shared.id },
    });
    await prisma.rSVPEventSelection.create({
      data: {
        rsvpId: rsvp.id,
        eventId: inactive.id,
        attending: true,
        expectedAttendeeCount: 2,
      },
    });
    const archived = await invite(true);
    await prisma.invitation.update({
      where: { id: archived.id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    await invite();
    for (const status of ["PENDING", "DECLINED", "ACCEPTED"] as const) {
      const household = await invite();
      await prisma.rSVP.create({
        data: {
          invitationId: household.id,
          status,
          eventSelections: {
            create: { eventId, attending: false, expectedAttendeeCount: 0 },
          },
        },
      });
    }
    const result = await app.inject({
      method: "GET",
      url: base,
      headers: owner,
    });
    expect(result.statusCode).toBe(200);
    const { items } = result.json<ManagedEventsDto>();
    expect(items.find((item) => item.id === eventId)).toMatchObject({
      overview: {
        activeEligibleHouseholds: 5,
        acceptedHouseholds: 1,
        confirmedPeople: 1,
      },
      usage: { invitations: 6, rsvps: 5, checkins: 0 },
    });
    expect(
      items.find((item) => item.id === inactive.id)?.overview,
    ).toMatchObject({
      activeEligibleHouseholds: 1,
      acceptedHouseholds: 1,
      confirmedPeople: 2,
    });
    expect(items.find((item) => item.id === unused.id)?.overview).toEqual({
      activeEligibleHouseholds: 0,
      acceptedHouseholds: 0,
      confirmedPeople: 0,
      parking: "missing",
      rundown: "missing",
    });
    expect(result.body).not.toContain("Synthetic event household");
    expect(result.body).not.toContain(shared.token);
  });
  it("reads saved draft, publication, divergence, hide and unavailable materials without assets", async () => {
    const materialsPath = `/api/admin/event-content/${eventId}`;
    const parking = {
      title: "Synthetic parking",
      instructions: ["Use the marked entrance"],
      mapAssetId: null,
      mapAlt: "",
      pdfAssetId: null,
      googleMapsUrl: null,
    };
    const rundown = {
      title: "Synthetic schedule",
      items: [
        {
          startsAt: "2028-01-10T08:30:00+07:00",
          title: "Arrival",
          description: "",
        },
      ],
    };
    const read = async (parkingState: string, rundownState: string) => {
      const result = await app.inject({
        method: "GET",
        url: base,
        headers: owner,
      });
      expect(result.statusCode).toBe(200);
      const item = result
        .json<ManagedEventsDto>()
        .items.find((row) => row.id === eventId);
      expect(item?.overview).toMatchObject({
        parking: parkingState,
        rundown: rundownState,
      });
      expect(item).not.toHaveProperty("assets");
      expect(result.body).not.toContain(parking.title);
    };
    const draft = async (expectedVersion: number, content: object) => {
      const result = await app.inject({
        method: "PUT",
        url: materialsPath,
        headers: owner,
        payload: { expectedVersion, content },
      });
      expect(result.statusCode).toBe(200);
      return result.json().version as number;
    };
    const publication = async (
      action: "publish" | "hide",
      expectedVersion: number,
    ) => {
      const result = await app.inject({
        method: "POST",
        url: `${materialsPath}/${action}`,
        headers: owner,
        payload: { expectedVersion },
      });
      expect(result.statusCode).toBe(200);
      return result.json().version as number;
    };
    await read("missing", "missing");
    let version = await draft(0, { parking, rundown: null });
    await read("draft", "missing");
    version = await publication("publish", version);
    await read("published", "missing");
    version = await draft(version, { parking, rundown });
    await read("published", "draft");
    version = await publication("publish", version);
    await read("published", "published");
    for (const startsAt of [
      "2028-01-10T01:30:00Z",
      "2028-01-10T02:30:00+01:00",
    ]) {
      version = await draft(version, {
        parking,
        rundown: { ...rundown, items: [{ ...rundown.items[0], startsAt }] },
      });
      await read("published", "published");
    }
    for (const change of [
      { startsAt: "2028-01-10T01:31:00Z" },
      { startsAt: "" },
      { title: "Changed activity title" },
      { description: "Changed activity description" },
    ]) {
      version = await draft(version, {
        parking,
        rundown: { ...rundown, items: [{ ...rundown.items[0], ...change }] },
      });
      await read("published", "changed");
    }
    version = await draft(version, {
      parking: { ...parking, instructions: ["Use a different entrance"] },
      rundown,
    });
    await read("changed", "published");
    const second = { ...rundown.items[0]!, title: "Second activity" };
    const sameTimeItems = [rundown.items[0]!, second];
    version = await draft(version, {
      parking,
      rundown: { ...rundown, items: sameTimeItems },
    });
    version = await publication("publish", version);
    version = await draft(version, {
      parking,
      rundown: { ...rundown, items: [...sameTimeItems].reverse() },
    });
    await read("published", "changed");
    version = await draft(version, { parking, rundown });
    version = await publication("publish", version);
    version = await draft(version, { parking: null, rundown });
    await read("changed", "published");
    await publication("hide", version);
    await read("missing", "draft");
    await prisma.eventContent.update({
      where: { eventId },
      data: { draft: {} },
    });
    await read("unavailable", "unavailable");
  });
  it("rejects invalid dates, unsafe URLs, extra/missing fields and invalid integer bounds atomically", async () => {
    const before = await prisma.event.findUniqueOrThrow({
      where: { id: eventId },
    });
    for (const patch of [
      { startsAt: "2028-02-30T08:00:00+07:00" },
      { startsAt: "2028-01-10T08:00:00" },
      { endsAt: original.startsAt },
      { startsAt: null },
      { googleMapsUrl: "javascript:alert(1)" },
      { googleMapsUrl: "https://google.com.evil.test/maps" },
      { googleMapsUrl: "https://user:pass@google.com/maps" },
      { displayOrder: -1 },
      { displayOrder: 2147483648 },
      { displayOrder: 1.1 },
      { slug: "Bad slug" },
      { name: " " },
      { expectedVersion: 0 },
      { unexpected: true },
      { rsvpRequired: "no" },
      { rsvpRequired: undefined },
    ]) {
      const response = await app.inject({
        method: "PUT",
        url: `${base}/${eventId}`,
        headers: owner,
        payload: { ...original, expectedVersion: 1, ...patch },
      });
      expect(response.statusCode).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: "POST",
          url: base,
          headers: owner,
          payload: { name: "Only name" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: eventId } }),
    ).toEqual(before);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${base}/not-a-uuid`,
          headers: owner,
          payload: { ...original, expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${base}/${randomUUID()}`,
          headers: owner,
          payload: { ...original, expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(404);
  });
  it("turns RSVP off for an event with saved answers and keeps the answers", async () => {
    await invite(true);
    const off = await save({ rsvpRequired: false });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({ rsvpRequired: false, version: 2 });
    expect(await prisma.rSVPEventSelection.count({ where: { eventId } })).toBe(
      1,
    );
    const on = await save({ rsvpRequired: true }, 2);
    expect(on.json()).toMatchObject({ rsvpRequired: true, version: 3 });
    expect(
      (await prisma.event.findUniqueOrThrow({ where: { id: eventId } }))
        .rsvpRequired,
    ).toBe(true);
  });
  it("serializes concurrent editors; stale version cannot overwrite saved fields", async () => {
    const results = await Promise.all([
      save({ name: "Editor A" }),
      save({ name: "Editor B" }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)?.json().error.code).toBe(
      "EVENT_VERSION_CONFLICT",
    );
    const persisted = await prisma.event.findUniqueOrThrow({
      where: { id: eventId },
    });
    expect(persisted.version).toBe(2);
    expect(persisted.name).toBe(
      results.find((r) => r.statusCode === 200)?.json().name,
    );
  });
  it("protects a declined RSVP reference and allows an inactive referenced event to be activated", async () => {
    await prisma.event.update({
      where: { id: eventId },
      data: { isActive: false },
    });
    const household = await invite();
    await prisma.invitationEvent.deleteMany({
      where: { invitationId: household.id, eventId },
    });
    await prisma.rSVP.create({
      data: {
        invitationId: household.id,
        status: "DECLINED",
        eventSelections: {
          create: { eventId, attending: false, expectedAttendeeCount: 0 },
        },
      },
    });
    const renamed = await save({
      slug: `different-${randomUUID()}`,
      isActive: false,
    });
    expect(renamed.statusCode).toBe(409);
    expect(renamed.json().error.code).toBe("EVENT_IN_USE");
    const activated = await save({ isActive: true });
    expect(activated.statusCode).toBe(200);
    expect(activated.json()).toMatchObject({
      isActive: true,
      version: 2,
      usage: { invitations: 0, rsvps: 1, checkins: 0 },
    });
    expect((await save({ isActive: false }, 2)).json().error.code).toBe(
      "EVENT_IN_USE",
    );
    expect(
      await prisma.event.findUniqueOrThrow({ where: { id: eventId } }),
    ).toMatchObject({
      slug: original.slug,
      isActive: true,
      version: 2,
    });
  });
  it("protects linked/archive history and check-in schedule while preserving RSVP/pass data", async () => {
    const guest = await invite(true);
    for (const patch of [{ isActive: false }, { slug: "changed-slug" }])
      expect((await save(patch)).json().error.code).toBe("EVENT_IN_USE");
    await prisma.checkinRecord.create({
      data: {
        eventId,
        invitationId: guest.id,
        confirmedByAdminUserId: ownerId,
        attendeeCount: 1,
        method: "MANUAL",
      },
    });
    expect(
      (await save({ startsAt: "2028-01-10T09:00:00+07:00" })).json().error.code,
    ).toBe("EVENT_SCHEDULE_LOCKED");
    const before = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: guest.id },
      include: { eventSelections: true },
    });
    const corrected = await save({
      name: "Corrected name",
      venueName: "Corrected venue",
    });
    expect(corrected.statusCode).toBe(200);
    expect(
      await prisma.rSVP.findUniqueOrThrow({
        where: { invitationId: guest.id },
        include: { eventSelections: true },
      }),
    ).toEqual(before);
    const archived = await app.inject({
      method: "POST",
      url: `/api/admin/invitations/${guest.id}/archive`,
      headers: owner,
    });
    expect(archived.statusCode).toBe(200);
    const retired = await save({ isActive: false }, 2);
    expect(retired.statusCode).toBe(200);
    expect(retired.json()).toMatchObject({
      isActive: false,
      usage: { invitations: 1, rsvps: 1, checkins: 1 },
    });
    expect(
      await prisma.rSVP.findUniqueOrThrow({
        where: { invitationId: guest.id },
        include: { eventSelections: true },
      }),
    ).toEqual(before);
    expect(
      await prisma.invitationEvent.count({
        where: { eventId, invitationId: guest.id },
      }),
    ).toBe(1);
    expect(
      await prisma.checkinRecord.count({
        where: { eventId, invitationId: guest.id },
      }),
    ).toBe(1);
  });
  // Observe actual PostgreSQL blocking, not elapsed-time guesses.
  async function blockedBy(pid: number) {
    for (let i = 0; i < 100; i++) {
      const rows = await prisma.$queryRaw<
        Array<{ waiting: boolean }>
      >`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid)) AND wait_event_type='Lock') AS waiting`;
      if (rows[0]?.waiting) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error("Expected a real PostgreSQL lock waiter");
  }
  async function blocker() {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query("BEGIN");
    const pid = Number(
      (await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
    );
    return { client, pid };
  }
  it("does not freeze a catering snapshot when a concurrent deletion wins the event lock", async () => {
    const { client, pid } = await blocker();
    const operationId = randomUUID();
    let freeze;
    try {
      await client.query("DELETE FROM events WHERE id=$1", [eventId]);
      freeze = app
        .inject({
          method: "POST",
          url: "/api/admin/reports/catering/snapshots",
          headers: owner,
          payload: {
            eventId,
            includeArchived: false,
            operationId,
            expectedVersion: 0,
          },
        })
        .then((response) => response);
      await blockedBy(pid);
      await client.query("COMMIT");
      expect((await freeze).statusCode).toBe(404);
      expect(
        await prisma.cateringSnapshot.count({ where: { operationId } }),
      ).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
      await freeze;
      await prisma.cateringSnapshot.deleteMany({ where: { operationId } });
    }
  });
  it("invitation creation waits for event update and rechecks active state after lock release", async () => {
    const { client, pid } = await blocker();
    let pending;
    const name = `Synthetic blocked creation ${randomUUID()}`;
    try {
      await client.query("SELECT id FROM events WHERE id=$1 FOR UPDATE", [
        eventId,
      ]);
      pending = app
        .inject({
          method: "POST",
          url: "/api/admin/invitations",
          headers: owner,
          payload: {
            displayName: name,
            greetingName: null,
            allowPlusOne: false,
            maxAdditionalChildren: 0,
            rsvpDeadlineAt: null,
            notes: null,
            eventIds: [eventId],
            invitees: [{ fullName: "Synthetic guest" }],
          },
        })
        .then((r) => r);
      await blockedBy(pid);
      await client.query(
        "UPDATE events SET is_active=false, version=version+1 WHERE id=$1",
        [eventId],
      );
      await client.query("COMMIT");
      expect((await pending).statusCode).toBe(400);
      expect(
        await prisma.invitation.count({ where: { displayName: name } }),
      ).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
      await pending;
    }
  });
  it("management waits for a linked invitation commit and refuses deactivation", async () => {
    const guest = await invite();
    await prisma.invitationEvent.deleteMany({
      where: { invitationId: guest.id },
    });
    const { client, pid } = await blocker();
    let pending;
    try {
      await client.query("SELECT id FROM events WHERE id=$1 FOR SHARE", [
        eventId,
      ]);
      await client.query(
        "INSERT INTO invitation_events (id, invitation_id, event_id) VALUES ($1,$2,$3)",
        [randomUUID(), guest.id, eventId],
      );
      pending = save({ isActive: false }).then((r) => r);
      await blockedBy(pid);
      await client.query("COMMIT");
      expect((await pending).json().error.code).toBe("EVENT_IN_USE");
      expect(
        (await prisma.event.findUniqueOrThrow({ where: { id: eventId } }))
          .isActive,
      ).toBe(true);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
      await pending;
    }
  });
  it("retired staff confirmation stops before acquiring the event lock", async () => {
    const guest = await invite(true),
      { client } = await blocker();
    let pending;
    try {
      await client.query("SELECT id FROM events WHERE id=$1 FOR UPDATE", [
        eventId,
      ]);
      pending = app
        .inject({
          method: "POST",
          url: "/api/admin/checkin/manual-confirm",
          headers: staff,
          payload: { invitationId: guest.id, eventId, attendeeCount: 1 },
        })
        .then((r) => r);
      expect((await pending).statusCode).toBe(410);
      await client.query("COMMIT");
      expect(
        await prisma.checkinRecord.count({
          where: { invitationId: guest.id, eventId },
        }),
      ).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
      await pending;
    }
  });
});
