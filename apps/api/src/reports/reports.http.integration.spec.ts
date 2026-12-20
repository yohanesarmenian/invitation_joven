import "reflect-metadata";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { PrismaService } from "../database/prisma.service.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { AdminSessionTokenService } from "../auth/session-token.service.js";
describe("OWNER reporting with PostgreSQL", () => {
  let app: NestFastifyApplication,
    prisma: PrismaService,
    ownerId: string,
    staffId: string,
    ownerCookie: string,
    ownerCsrf: string,
    staffCookie: string,
    eventId: string,
    otherEventId: string;
  const ids: string[] = [];
  async function household(
    name: string,
    status: "ACTIVE" | "ARCHIVED",
    rsvpStatus: "ACCEPTED" | "DECLINED" | null,
    expected: number,
    actual: number | null,
  ) {
    const id = randomUUID();
    ids.push(id);
    await prisma.invitation.create({
      data: {
        id,
        displayName: name,
        status,
        publicTokenHash: createHash("sha256").update(id).digest("hex"),
        invitationEvents: { create: { eventId } },
      },
    });
    if (rsvpStatus) {
      const r = await prisma.rSVP.create({
        data: {
          invitationId: id,
          status: rsvpStatus,
          dietaryNotes: '  =HYPERLINK("synthetic")',
          ...(rsvpStatus === "ACCEPTED"
            ? {
                eventSelections: {
                  create: {
                    eventId,
                    attending: true,
                    expectedAttendeeCount: expected,
                  },
                },
                attendees: {
                  create: [
                    { attendeeType: "PLUS_ONE", quantity: 1 },
                    { attendeeType: "ADDITIONAL_CHILD", quantity: 2 },
                  ],
                },
              }
            : {}),
        },
      });
      if (name === "Accepted A")
        await prisma.rSVPEventSelection.create({
          data: {
            rsvpId: r.id,
            eventId: otherEventId,
            attending: true,
            expectedAttendeeCount: 1,
          },
        });
    }
    if (actual !== null)
      await prisma.checkinRecord.create({
        data: {
          invitationId: id,
          eventId,
          confirmedByAdminUserId: ownerId,
          method: "MANUAL",
          attendeeCount: actual,
        },
      });
  }
  beforeAll(async () => {
    process.env.CREDENTIAL_SECRET ??=
      "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    process.env.ADMIN_ORIGIN = "http://localhost:3001";
    process.env.PUBLIC_INVITATION_BASE_URL = "http://localhost:3000";
    process.env.NODE_ENV = "test";
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { logger: false },
    );
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const hash = await new AdminPasswordService().hashPassword(
        "synthetic reporting password",
      ),
      tokens = new AdminSessionTokenService();
    for (const role of ["OWNER", "CHECKIN_STAFF"] as const) {
      const user = await prisma.adminUser.create({
          data: {
            email: `reports-${role}-${randomUUID()}@example.com`,
            role,
            passwordHash: hash,
          },
        }),
        session = tokens.generateSessionTokens();
      await prisma.adminSession.create({
        data: {
          adminUserId: user.id,
          sessionTokenHash: session.sessionTokenHash,
          csrfTokenHash: session.csrfTokenHash,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      if (role === "OWNER") {
        ownerId = user.id;
        ownerCookie = `admin_session=${session.sessionToken}`;
        ownerCsrf = session.csrfToken;
      } else {
        staffId = user.id;
        staffCookie = `admin_session=${session.sessionToken}`;
      }
    }
    const base = randomInt(1, 900_000_000);
    eventId = (
      await prisma.event.create({
        data: {
          slug: `reports-${randomUUID()}`,
          name: "Report Event",
          displayOrder: base,
        },
      })
    ).id;
    otherEventId = (
      await prisma.event.create({
        data: {
          slug: `reports-${randomUUID()}`,
          name: "Other report event",
          displayOrder: base + 1,
          isActive: false,
        },
      })
    ).id;
    await household("Accepted A", "ACTIVE", "ACCEPTED", 3, 2);
    await household("Accepted B", "ACTIVE", "ACCEPTED", 4, null);
    await household("Archived A", "ARCHIVED", "ACCEPTED", 5, 5);
    await household("No response", "ACTIVE", null, 0, null);
    await household("Declined", "ACTIVE", "DECLINED", 0, null);
  });
  afterAll(async () => {
    if (prisma) {
      await prisma.cateringSnapshot.deleteMany({
        where: { capturedById: ownerId },
      });
      await prisma.checkinRecord.deleteMany({
        where: { invitationId: { in: ids } },
      });
      await prisma.rSVP.deleteMany({ where: { invitationId: { in: ids } } });
      await prisma.invitationEvent.deleteMany({
        where: { invitationId: { in: ids } },
      });
      await prisma.invitation.deleteMany({ where: { id: { in: ids } } });
      await prisma.event.deleteMany({
        where: { id: { in: [eventId, otherEventId] } },
      });
      await prisma.adminSession.deleteMany({
        where: { adminUserId: { in: [ownerId, staffId] } },
      });
      await prisma.adminActivityEvent.deleteMany({
        where: { actorAdminUserId: { in: [ownerId, staffId] } },
      });
      await prisma.adminUser.deleteMany({
        where: { id: { in: [ownerId, staffId] } },
      });
    }
    await app?.close();
  });
  const get = (path: string, cookie = ownerCookie) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: "GET", url: path, headers: { cookie } });

  const write = (
    method: "POST" | "PUT",
    url: string,
    payload: object,
    cookie = ownerCookie,
    csrf = ownerCsrf,
  ) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method,
        url,
        payload,
        headers: {
          cookie,
          origin: "http://localhost:3001",
          "x-csrf-token": csrf,
        },
      });

  it("updates the OWNER wedding policy without overwriting explicit invitation deadlines", async () => {
    const url = "/api/admin/rsvp-policy";
    const baseline = await prisma.weddingRsvpPolicy.findUniqueOrThrow({
      where: { id: 1 },
    });
    const id = ids[0]!;
    const override = new Date("2034-01-01T12:34:56.123Z");
    await prisma.invitation.update({
      where: { id },
      data: { rsvpDeadlineAt: override },
    });
    const input = {
      expectedVersion: baseline.version,
      initialDeadlineAt: "2034-01-01T17:30:00.000Z",
      finalEditDeadlineAt: "2034-01-02T17:30:00.000Z",
      allowLateEdits: true,
    };
    try {
      expect((await write("PUT", url, input, staffCookie)).statusCode).toBe(
        403,
      );
      expect(
        (await write("PUT", url, input, ownerCookie, "wrong")).statusCode,
      ).toBe(403);
      expect(
        (
          await write("PUT", url, {
            ...input,
            finalEditDeadlineAt: override.toISOString(),
          })
        ).statusCode,
      ).toBe(400);
      const saved = await write("PUT", url, input);
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({
        version: baseline.version + 1,
        activeExceptionCount: 1,
        activeExceptions: [{ id, rsvpDeadlineAt: override.toISOString() }],
      });
      expect((await get(url)).json()).toEqual(saved.json());
      expect(
        await prisma.weddingRsvpPolicy.findUniqueOrThrow({ where: { id: 1 } }),
      ).toMatchObject({
        initialDeadlineAt: new Date(input.initialDeadlineAt),
        finalEditDeadlineAt: new Date(input.finalEditDeadlineAt),
        allowLateEdits: true,
      });
      expect(
        (await prisma.invitation.findUniqueOrThrow({ where: { id } }))
          .rsvpDeadlineAt,
      ).toEqual(override);
      expect((await write("PUT", url, input)).statusCode).toBe(409);
    } finally {
      const { id, ...data } = baseline;
      await prisma.weddingRsvpPolicy.update({ where: { id }, data });
    }
  });

  it("saves, keeps, clears and rejects the opt-in RSVP contact without echoing it", async () => {
    const url = "/api/admin/rsvp-policy";
    const baseline = await prisma.weddingRsvpPolicy.findUniqueOrThrow({
      where: { id: 1 },
    });
    const input = (version: number) => ({
      expectedVersion: version,
      initialDeadlineAt: baseline.initialDeadlineAt?.toISOString() ?? null,
      finalEditDeadlineAt: baseline.finalEditDeadlineAt?.toISOString() ?? null,
      allowLateEdits: baseline.allowLateEdits,
    });
    try {
      const saved = await write("PUT", url, {
        ...input(baseline.version),
        rsvpContactPhone: "0812-3456-7890",
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().rsvpContactPhone).toBe("6281234567890");

      const kept = await write("PUT", url, input(baseline.version + 1));
      expect(kept.json().rsvpContactPhone).toBe("6281234567890");

      for (const rsvpContactPhone of ["12", "", 6281234567890]) {
        const rejected = await write("PUT", url, {
          ...input(baseline.version + 2),
          rsvpContactPhone,
        });
        expect(rejected.statusCode).toBe(400);
        expect(rejected.json().error).toMatchObject({
          code: "VALIDATION_ERROR",
          details: { field: "rsvpContactPhone" },
        });
        expect(rejected.body).not.toContain("6281234567890");
      }
      expect(
        (
          await write("PUT", url, {
            ...input(baseline.version + 2),
            rsvpContactPhone: null,
            extra: true,
          })
        ).statusCode,
      ).toBe(400);

      const cleared = await write("PUT", url, {
        ...input(baseline.version + 2),
        rsvpContactPhone: null,
      });
      expect(cleared.json()).toMatchObject({
        version: baseline.version + 3,
        rsvpContactPhone: null,
      });
    } finally {
      const { id, ...data } = baseline;
      await prisma.weddingRsvpPolicy.update({ where: { id }, data });
    }
  });

  it("freezes independently reproducible versions and reconciles deltas under the same session and archive scope", async () => {
    const url = "/api/admin/reports/catering";
    const latest = (await get(url + "/snapshots")).json()[0]?.version ?? 0;
    const first = {
      operationId: randomUUID(),
      eventId: null,
      includeArchived: false,
      expectedVersion: latest,
    };
    expect(
      (await write("POST", url + "/snapshots", first, staffCookie)).statusCode,
    ).toBe(403);
    expect(
      (await write("POST", url + "/snapshots", first, ownerCookie, "wrong"))
        .statusCode,
    ).toBe(403);
    const [a, replay] = await Promise.all([
      write("POST", url + "/snapshots", first),
      write("POST", url + "/snapshots", first),
    ]);
    expect(a.statusCode).toBe(201);
    expect(replay.statusCode).toBe(201);
    expect(a.json()).toEqual(replay.json());
    const stored = await prisma.cateringSnapshot.findUniqueOrThrow({
      where: { operationId: first.operationId },
    });
    expect(stored).toMatchObject({
      version: latest + 1,
      capturedById: ownerId,
      schemaVersion: 1,
    });
    expect(stored.payload).toMatchObject({
      scope: { includeArchived: false, eventId: null },
      rows: expect.arrayContaining([
        expect.objectContaining({
          invitationId: ids[0],
          eventId,
          rsvpExpected: 3,
        }),
        expect.objectContaining({ invitationId: ids[3], status: "PENDING" }),
        expect.objectContaining({ invitationId: ids[4], status: "DECLINED" }),
      ]),
    });
    const frozenUrl = url + "/snapshots/" + stored.version;
    expect(
      (await get(frozenUrl + "/export?kind=summary", staffCookie)).statusCode,
    ).toBe(403);
    expect((await get(frozenUrl + "/export?kind=summary", "")).statusCode).toBe(
      401,
    );
    const summary1 = await get(frozenUrl + "/export?kind=summary");
    const detail1 = await get(frozenUrl + "/export?kind=households");
    expect(summary1.statusCode).toBe(200);
    expect(detail1.statusCode).toBe(200);
    expect(detail1.body).not.toContain(ids[2]!);
    await prisma.rSVPEventSelection.updateMany({
      where: { rsvp: { invitationId: ids[1]! }, eventId },
      data: { expectedAttendeeCount: 2 },
    });
    try {
      const comparison = (await get(frozenUrl)).json();
      const frozen = comparison.frozen.events.find(
        (event: { id: string }) => event.id === eventId,
      );
      const live = comparison.live.events.find(
        (event: { id: string }) => event.id === eventId,
      );
      expect(frozen).toMatchObject({
        expected: 7,
        actual: 2,
        partialHouseholds: 1,
      });
      expect(live.expected).toBe(5);
      expect(comparison.changes).toEqual([
        expect.objectContaining({
          invitationId: ids[1],
          netChange: -2,
          evidence: ["CHANGE_CAUSE_NOT_VERIFIABLE"],
        }),
      ]);
      const changesCsv = await get(frozenUrl + "/export?kind=changes");
      expect(changesCsv.statusCode).toBe(200);
      expect(changesCsv.body).toContain("EXPECTED_DECREASED");
      const second = {
        operationId: randomUUID(),
        eventId,
        includeArchived: true,
        expectedVersion: stored.version,
      };
      const attempts = [second, { ...second, operationId: randomUUID() }];
      const requests = await Promise.all(
        attempts.map((attempt) => write("POST", url + "/snapshots", attempt)),
      );
      expect(requests.map((result) => result.statusCode).sort()).toEqual([
        201, 409,
      ]);
      const nextVersion = stored.version + 1;
      const loserIndex = requests.findIndex(
        (result) => result.statusCode === 409,
      );
      const winnerIndex = 1 - loserIndex;
      const rejection = {
        error: {
          code: "CATERING_SNAPSHOT_VERSION_CONFLICT",
          details: { latestVersion: nextVersion },
        },
      };
      expect(requests[loserIndex]!.json()).toMatchObject(rejection);
      const recoveredLoser = await write(
        "POST",
        url + "/snapshots",
        attempts[loserIndex]!,
      );
      expect(recoveredLoser.statusCode).toBe(409);
      expect(recoveredLoser.json()).toMatchObject(rejection);
      const recoveredWinner = await write(
        "POST",
        url + "/snapshots",
        attempts[winnerIndex]!,
      );
      expect(recoveredWinner.statusCode).toBe(201);
      expect(recoveredWinner.json()).toEqual(requests[winnerIndex]!.json());
      expect(
        await prisma.cateringSnapshot.findMany({
          where: {
            operationId: { in: attempts.map((attempt) => attempt.operationId) },
          },
          select: { operationId: true, version: true },
        }),
      ).toEqual([
        {
          operationId: attempts[winnerIndex]!.operationId,
          version: nextVersion,
        },
      ]);
      const version2 = (
        await get(url + "/snapshots/" + (stored.version + 1))
      ).json();
      expect(version2.snapshot.includeArchived).toBe(true);
      expect(version2.frozen.events).toEqual([
        expect.objectContaining({ id: eventId, expected: 10, actual: 7 }),
      ]);
      expect((await get(frozenUrl + "/export?kind=summary")).body).toBe(
        summary1.body,
      );
      expect((await get(frozenUrl + "/export?kind=households")).body).toBe(
        detail1.body,
      );
      expect(
        await prisma.cateringSnapshot.findUniqueOrThrow({
          where: { version: stored.version },
        }),
      ).toEqual(stored);
    } finally {
      await prisma.rSVPEventSelection.updateMany({
        where: { rsvp: { invitationId: ids[1]! }, eventId },
        data: { expectedAttendeeCount: 4 },
      });
    }
  });

  it("captures a consistent view while an RSVP commits and leaves no version on a failed insert", async () => {
    const path = "/api/admin/reports/catering/snapshots";
    const expectedVersion = (await get(path)).json()[0]?.version ?? 0;
    const operationId = randomUUID();
    const options = {
      eventId,
      includeArchived: false,
      expectedVersion,
      operationId,
    };
    let signalLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locker = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE events IN ACCESS EXCLUSIVE MODE`;
      signalLocked();
      await released;
    });
    await Promise.race([locker, locked]);
    const freezing = write("POST", path, options);
    try {
      await vi.waitFor(async () => {
        const [waiting] = await prisma.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation='events'::regclass AND NOT granted) AS waiting
        `;
        expect(waiting?.waiting).toBe(true);
      });
      await prisma.rSVPEventSelection.updateMany({
        where: { rsvp: { invitationId: ids[1]! }, eventId },
        data: { expectedAttendeeCount: 2 },
      });
    } finally {
      release();
      await locker;
    }
    try {
      expect((await freezing).statusCode).toBe(201);
      const read = (await get(path + "/" + (expectedVersion + 1))).json();
      expect(read.frozen.events[0].expected).toBe(7);
      expect(read.live.events[0].expected).toBe(5);
    } finally {
      await prisma.rSVPEventSelection.updateMany({
        where: { rsvp: { invitationId: ids[1]! }, eventId },
        data: { expectedAttendeeCount: 4 },
      });
    }

    // Synthetic fault on this disposable database, at the snapshot write boundary.
    const rejectedId = "416ededf-c47b-41a8-abfe-a09e42d08cbc";
    await prisma.$executeRaw`ALTER TABLE catering_snapshots ADD CONSTRAINT qa_reject_capture
      CHECK (operation_id <> '416ededf-c47b-41a8-abfe-a09e42d08cbc'::uuid)`;
    try {
      const failed = await write("POST", path, {
        ...options,
        expectedVersion: expectedVersion + 1,
        operationId: rejectedId,
      });
      expect(failed.statusCode).toBe(500);
      expect(
        await prisma.cateringSnapshot.findUnique({
          where: { operationId: rejectedId },
        }),
      ).toBeNull();
      expect((await get(path)).json()[0].version).toBe(expectedVersion + 1);
    } finally {
      await prisma.$executeRaw`ALTER TABLE catering_snapshots DROP CONSTRAINT qa_reject_capture`;
    }
  });

  it("protects stored snapshots from runtime update, deletion and truncation", async () => {
    const path = "/api/admin/reports/catering/snapshots";
    const expectedVersion = (await get(path)).json()[0]?.version ?? 0;
    const operationId = randomUUID();
    expect(
      (
        await write("POST", path, {
          eventId,
          includeArchived: false,
          expectedVersion,
          operationId,
        })
      ).statusCode,
    ).toBe(201);
    const role = "catering_qa_" + randomUUID().replaceAll("-", "");
    await prisma.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN`);
    try {
      await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await prisma.$executeRawUnsafe(
        `GRANT SELECT,UPDATE,DELETE,TRUNCATE ON catering_snapshots TO ${role}`,
      );
      for (const mutation of [
        "UPDATE catering_snapshots SET schema_version = schema_version",
        "DELETE FROM catering_snapshots",
        "TRUNCATE catering_snapshots",
      ]) {
        await expect(
          prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
            await tx.$executeRawUnsafe(mutation);
            throw new Error("Unexpected runtime mutation would have succeeded");
          }),
        ).rejects.toThrow(/Catering snapshots are immutable/);
      }
      expect(
        await prisma.cateringSnapshot.count({ where: { operationId } }),
      ).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe(`DROP OWNED BY ${role}`);
      await prisma.$executeRawUnsafe(`DROP ROLE ${role}`);
    }
  });
  it("aggregates selections and actual records independently; archived inclusion is explicit", async () => {
    const result = await get(`/api/admin/reports/summary?eventId=${eventId}`);
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.json().events).toEqual([
      expect.objectContaining({
        expectedAttendeeCount: 7,
        expectedHouseholds: 2,
        actualAttendeeCount: 2,
        checkedInHouseholds: 1,
        notArrivedHouseholds: 1,
      }),
    ]);
    const history = await get(
      `/api/admin/reports/summary?eventId=${eventId}&archived=include`,
    );
    expect(history.json().events[0]).toMatchObject({
      expectedAttendeeCount: 12,
      actualAttendeeCount: 7,
      checkedInHouseholds: 2,
      notArrivedHouseholds: 1,
    });
    const defaultSummary = await get("/api/admin/reports/summary");
    expect(defaultSummary.json().events).not.toContainEqual(
      expect.objectContaining({ id: otherEventId }),
    );
    const defaultCatering = await get("/api/admin/reports/catering/live");
    expect(defaultCatering.json().totals.events).not.toContainEqual(
      expect.objectContaining({ id: otherEventId }),
    );
    const historicalCatering = await get(
      "/api/admin/reports/catering/live?archived=include",
    );
    expect(historicalCatering.json().totals.events).toContainEqual(
      expect.objectContaining({ id: otherEventId }),
    );
    const inactive = await get(
      `/api/admin/reports/summary?eventId=${otherEventId}`,
    );
    expect(inactive.json().events[0]).toMatchObject({
      isActive: false,
      expectedAttendeeCount: 1,
      actualAttendeeCount: 0,
      notArrivedHouseholds: 1,
    });
  });
  it("totals invitations, RSVP states, and attending headcount per side", async () => {
    const [acceptedA, acceptedB, , , declined] = ids;
    const setSide = (id: string, side: "GROOM" | "BRIDE" | null) =>
      prisma.invitation.update({ where: { id }, data: { side } });
    await setSide(acceptedA!, "GROOM");
    await setSide(acceptedB!, "BRIDE");
    await setSide(declined!, "BRIDE");
    try {
      const result = await get(`/api/admin/reports/summary?eventId=${eventId}`);
      const zero = { pending: 0, notRequired: 0, accepted: 0, declined: 0 };
      expect(result.json().sides).toEqual([
        {
          ...zero,
          side: "GROOM",
          invitations: 1,
          accepted: 1,
          attendingHeadcount: 3,
        },
        {
          ...zero,
          side: "BRIDE",
          invitations: 2,
          accepted: 1,
          declined: 1,
          attendingHeadcount: 3,
        },
        { ...zero, side: "SHARED", invitations: 0, attendingHeadcount: 0 },
        {
          ...zero,
          side: null,
          invitations: 1,
          pending: 1,
          attendingHeadcount: 0,
        },
      ]);
    } finally {
      for (const id of [acceptedA!, acceptedB!, declined!])
        await setSide(id, null);
    }
  });
  it("omits inactive events from default attendance detail and CSV but keeps historical access", async () => {
    const path = "/api/admin/reports";
    const query = "kind=NOT_ARRIVED";
    const historicalRow = expect.objectContaining({
      eventId: otherEventId,
      displayName: "Accepted A",
    });
    const current = await get(`${path}/households?${query}`);
    expect(current.statusCode).toBe(200);
    expect(current.json().items).not.toContainEqual(historicalRow);
    const currentCsv = await get(`${path}/export?${query}`);
    expect(currentCsv.statusCode).toBe(200);
    expect(currentCsv.body).not.toContain("Other report event");

    const history = await get(`${path}/households?${query}&archived=include`);
    expect(history.json().items).toContainEqual(historicalRow);
    const selected = await get(
      `${path}/households?${query}&eventId=${otherEventId}`,
    );
    expect(selected.json().items).toContainEqual(historicalRow);
    const historyCsv = await get(`${path}/export?${query}&archived=include`);
    expect(historyCsv.body).toContain("Other report event");
  });
  it("excludes historical walk-in RSVPs and capacity overrides from RSVP estimates", async () => {
    const invite = await prisma.invitation.findFirstOrThrow({
      where: { displayName: "Accepted A" },
    });
    await household("Historical walk-in", "ACTIVE", "ACCEPTED", 2, 1);
    const id = ids.at(-1)!;
    const action = {
      eventId,
      operatorId: ownerId,
      actorRole: "OWNER",
      payloadHash: "synthetic",
      reason: "Historical attendance",
      verificationMethod: "PHYSICAL_INVITATION",
      receipt: {},
    };
    try {
      await prisma.receptionAction.create({
        data: {
          ...action,
          operationId: randomUUID(),
          invitationId: invite.id,
          kind: "EXCEPTION",
          capacityDelta: 2,
        },
      });
      const registration = await prisma.receptionAction.create({
        data: {
          ...action,
          operationId: randomUUID(),
          invitationId: id,
          kind: "WALKIN",
        },
      });
      await prisma.walkinRegistration.create({
        data: {
          invitationId: id,
          operationId: registration.operationId,
          leadName: "Historical walk-in",
          companionCount: 1,
          expectedCount: 2,
          arrivingCount: 1,
          affiliation: "Synthetic",
          reviewedMatchIds: [],
        },
      });

      const dashboard = (await get("/api/admin/dashboard")).json();
      expect(
        dashboard.expectedByEvent.find(
          (row: { event: { id: string } }) => row.event.id === eventId,
        ),
      ).toMatchObject({ expectedAttendeeCount: 7 });
      const report = (
        await get("/api/admin/reports/summary?eventId=" + eventId)
      ).json();
      expect(report.events[0]).toMatchObject({
        expectedAttendeeCount: 7,
        actualAttendeeCount: 3,
      });
      const catering = await get(
        "/api/admin/reports/catering/live?eventId=" + eventId,
      );
      expect(catering.statusCode).toBe(200);
      expect(catering.json().totals.events[0]).toMatchObject({
        expected: 11,
        rsvpExpected: 7,
        capacityAdjustment: 2,
        actual: 3,
        walkinActual: 1,
        partialHouseholds: 2,
      });
    } finally {
      await prisma.walkinRegistration.deleteMany({
        where: { invitationId: id },
      });
      await prisma.receptionAction.deleteMany({
        where: { invitationId: { in: [id, invite.id] } },
      });
      await prisma.checkinRecord.deleteMany({ where: { invitationId: id } });
      await prisma.rSVP.deleteMany({ where: { invitationId: id } });
      await prisma.invitationEvent.deleteMany({ where: { invitationId: id } });
      await prisma.invitation.delete({ where: { id } });
    }
  });
  it("projects pending, dietary and missing households with stable pagination and no bearer fields", async () => {
    const list = await get(
      `/api/admin/reports/households?eventId=${eventId}&pageSize=2`,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().page).toMatchObject({
      number: 1,
      pageSize: 2,
      totalItems: 4,
      totalPages: 2,
    });
    expect(list.json().items[0]).toMatchObject({
      displayName: "Accepted A",
      rsvpHouseholdSize: 3,
      eventId: null,
      actualAttendeeCount: null,
    });
    const missing = await get(
      `/api/admin/reports/households?kind=NOT_ARRIVED&eventId=${eventId}`,
    );
    expect(missing.json().items).toEqual([
      expect.objectContaining({
        displayName: "Accepted B",
        expectedAttendeeCount: 4,
        actualAttendeeCount: null,
      }),
    ]);
    const page2 = await get(
      `/api/admin/reports/households?eventId=${eventId}&pageSize=2&page=2`,
    );
    expect(page2.json().items).toContainEqual(
      expect.objectContaining({
        displayName: "No response",
        rsvpStatus: "PENDING",
        rsvpHouseholdSize: 0,
      }),
    );
    for (const key of [
      "qrPayload",
      "publicTokenHash",
      "tokenHash",
      "checkinPass",
      "guestNote",
    ])
      expect(list.body.includes(key)).toBe(false);
  });
  it("filters Rincian rows by RSVP status and counts adults, children and people per event", async () => {
    const list = async (query: string) => {
      const response = await get(`/api/admin/reports/households?${query}`);
      expect(response.statusCode, query).toBe(200);
      return response.json();
    };
    const accepted = await list(`rsvpStatus=ACCEPTED&eventId=${eventId}`);
    expect(accepted.page.totalItems).toBe(2);
    expect(accepted.items).toEqual([
      expect.objectContaining({
        displayName: "Accepted A",
        rsvpId: expect.any(String),
        adultCount: 1,
        childCount: 2,
        eventCounts: [{ eventId, rsvpRequired: true, expectedAttendeeCount: 3 }],
      }),
      expect.objectContaining({
        displayName: "Accepted B",
        eventCounts: [{ eventId, rsvpRequired: true, expectedAttendeeCount: 4 }],
      }),
    ]);
    const pending = await list(`rsvpStatus=PENDING&eventId=${eventId}`);
    expect(pending.items).toEqual([
      expect.objectContaining({
        displayName: "No response",
        rsvpId: null,
        adultCount: 0,
        childCount: 0,
        eventCounts: [],
      }),
    ]);
    expect(
      (await list(`rsvpStatus=DECLINED&eventId=${eventId}`)).items.map(
        (row: { displayName: string }) => row.displayName,
      ),
    ).toEqual(["Declined"]);
    // Without an event filter every in-scope event is listed, in display order.
    const historical = await list(
      "rsvpStatus=ACCEPTED&archived=include&pageSize=100",
    );
    expect(
      historical.items.find(
        (row: { displayName: string }) => row.displayName === "Accepted A",
      ).eventCounts,
    ).toEqual([
      { eventId, rsvpRequired: true, expectedAttendeeCount: 3 },
      // An inactive event never asks for an RSVP.
      { eventId: otherEventId, rsvpRequired: false, expectedAttendeeCount: 1 },
    ]);
    for (const status of ["accepted", "MAYBE", ""])
      expect(
        (await get(`/api/admin/reports/households?rsvpStatus=${status}`))
          .statusCode,
        status,
      ).toBe(400);

    // A named invitee in the CHILD category counts as a child.
    const id = randomUUID();
    await prisma.invitation.create({
      data: {
        id,
        displayName: "Named child household",
        publicTokenHash: createHash("sha256").update(id).digest("hex"),
        invitationEvents: { create: { eventId } },
      },
    });
    try {
      const [adult, child] = await Promise.all(
        (["ADULT", "CHILD"] as const).map((category, displayOrder) =>
          prisma.invitee.create({
            data: {
              invitationId: id,
              fullName: category,
              category,
              displayOrder,
            },
          }),
        ),
      );
      await prisma.rSVP.create({
        data: {
          invitationId: id,
          status: "ACCEPTED",
          eventSelections: {
            create: { eventId, attending: true, expectedAttendeeCount: 3 },
          },
          attendees: {
            create: [
              {
                attendeeType: "NAMED_INVITEE",
                inviteeId: adult!.id,
                quantity: 1,
              },
              {
                attendeeType: "NAMED_INVITEE",
                inviteeId: child!.id,
                quantity: 1,
              },
              { attendeeType: "ADDITIONAL_CHILD", quantity: 1 },
            ],
          },
        },
      });
      expect(
        (await list(`rsvpStatus=ACCEPTED&eventId=${eventId}`)).items,
      ).toContainEqual(
        expect.objectContaining({
          displayName: "Named child household",
          adultCount: 1,
          childCount: 2,
        }),
      );
    } finally {
      await prisma.rSVP.deleteMany({ where: { invitationId: id } });
      await prisma.invitee.deleteMany({ where: { invitationId: id } });
      await prisma.invitationEvent.deleteMany({ where: { invitationId: id } });
      await prisma.invitation.delete({ where: { id } });
    }

    const exported = await get(
      `/api/admin/reports/export?kind=RSVP&eventId=${eventId}`,
    );
    const lines = exported.body.split("\r\n");
    expect(lines[0]).toMatch(/"adultCount","childCount","Report Event"$/);
    expect(lines.find((line) => line.includes("Accepted A"))).toMatch(
      /"1","2","3"$/,
    );
  });
  it("keeps Rincian, Katering and dashboard per-event totals equal", async () => {
    let rincian = 0;
    for (let page = 1, pages = 1; page <= pages; page++) {
      const body = (
        await get(
          `/api/admin/reports/households?rsvpStatus=ACCEPTED&pageSize=100&page=${page}`,
        )
      ).json();
      pages = body.page.totalPages;
      for (const row of body.items as {
        eventCounts: { eventId: string; expectedAttendeeCount: number }[];
      }[])
        rincian +=
          row.eventCounts.find((count) => count.eventId === eventId)
            ?.expectedAttendeeCount ?? 0;
    }
    const catering = (
      await get(`/api/admin/reports/catering/live?eventId=${eventId}`)
    ).json();
    const dashboard = (await get("/api/admin/dashboard")).json();
    expect(rincian).toBe(7);
    expect(catering.totals.events[0].rsvpExpected).toBe(rincian);
    expect(
      dashboard.expectedByEvent.find(
        (row: { event: { id: string } }) => row.event.id === eventId,
      ).expectedAttendeeCount,
    ).toBe(rincian);
  });
  it("estimates pending invitations per active event on the dashboard", async () => {
    const base = randomInt(1, 900_000_000);
    const [estimate, empty] = await Promise.all(
      ["Estimate", "Empty"].map((name, offset) =>
        prisma.event.create({
          data: {
            slug: `reports-${randomUUID()}`,
            name,
            displayOrder: base + offset,
          },
        }),
      ),
    );
    const created: string[] = [];
    const invite = async (
      data: {
        status?: "ACTIVE" | "ARCHIVED";
        allowPlusOne?: boolean;
        maxAdditionalChildren?: number;
      },
      rsvp?: "ACCEPTED" | "DECLINED",
    ) => {
      const id = randomUUID();
      created.push(id);
      await prisma.invitation.create({
        data: {
          id,
          ...data,
          displayName: `Estimate ${created.length}`,
          publicTokenHash: createHash("sha256").update(id).digest("hex"),
          invitationEvents: { create: { eventId: estimate!.id } },
        },
      });
      if (rsvp)
        await prisma.rSVP.create({
          data: {
            invitationId: id,
            status: rsvp,
            ...(rsvp === "ACCEPTED"
              ? {
                  eventSelections: {
                    create: {
                      eventId: estimate!.id,
                      attending: true,
                      expectedAttendeeCount: 5,
                    },
                  },
                }
              : {}),
          },
        });
    };
    try {
      await invite({ allowPlusOne: true }); // partner: 2
      await invite({ maxAdditionalChildren: 3 }); // children: 4
      await invite({}); // neither: 1
      await invite(
        { allowPlusOne: true, maxAdditionalChildren: 2 },
        "DECLINED",
      );
      await invite({ status: "ARCHIVED", allowPlusOne: true });
      await invite({ maxAdditionalChildren: 4 }, "ACCEPTED");
      const rows = (await get("/api/admin/dashboard")).json().expectedByEvent;
      const row = (id: string) =>
        rows.find((r: { event: { id: string } }) => r.event.id === id);
      expect(row(estimate!.id)).toMatchObject({
        expectedAttendeeCount: 5,
        acceptedInvitations: 1,
        pendingInvitations: 3,
        pendingEstimate: 7,
        estimatedTotal: 12,
      });
      expect(row(empty!.id)).toMatchObject({
        expectedAttendeeCount: 0,
        acceptedInvitations: 0,
        pendingInvitations: 0,
        pendingEstimate: 0,
        estimatedTotal: 0,
      });
      expect(row(otherEventId)).toBeUndefined();
    } finally {
      await prisma.rSVP.deleteMany({
        where: { invitationId: { in: created } },
      });
      await prisma.invitationEvent.deleteMany({
        where: { invitationId: { in: created } },
      });
      await prisma.invitation.deleteMany({ where: { id: { in: created } } });
      await prisma.event.deleteMany({
        where: { id: { in: [estimate!.id, empty!.id] } },
      });
    }
  });
  it("exports the same filtered rows with formula safety and blocks staff/anonymous/invalid queries", async () => {
    const result = await get(
      `/api/admin/reports/export?kind=CHECKIN&eventId=${eventId}`,
    );
    expect(result.statusCode).toBe(200);
    expect(result.headers["content-type"]).toContain("text/csv");
    expect(result.body).toContain("Accepted A");
    expect(result.body).not.toContain("Archived A");
    expect(result.body).toContain("'  =HYPERLINK");
    expect(result.body).toContain("checkedInAtUtc");
    for (const path of ["summary", "households", "export"]) {
      expect(
        (await get(`/api/admin/reports/${path}`, staffCookie)).statusCode,
      ).toBe(403);
      expect((await get(`/api/admin/reports/${path}`, "")).statusCode).toBe(
        401,
      );
    }
    for (const query of [
      "archived=true",
      "eventId=bad",
      "kind=OTHER",
      "page=0",
      "extra=value",
    ])
      expect(
        (await get(`/api/admin/reports/households?${query}`)).statusCode,
      ).toBe(400);
  });

  it("exports private Excel RSVP details and consistent per-session counts for the selected filters", async () => {
    const path = "/api/admin/reports/export.xlsx";
    const accepted = await prisma.invitation.findFirstOrThrow({
      where: { id: { in: ids }, displayName: "Accepted A" },
      select: { id: true },
    });
    await prisma.invitationEvent.create({
      data: { invitationId: accepted.id, eventId: otherEventId },
    });
    async function download(query: string) {
      const response = await get(`${path}?${query}`);
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["content-disposition"]).toBe(
        'attachment; filename="wedding-report-rsvp.xlsx"',
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        response.rawPayload as unknown as Parameters<
          typeof workbook.xlsx.load
        >[0],
      );
      expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
        "Detail RSVP",
        "Ringkasan per sesi",
      ]);
      const [detail, summary] = workbook.worksheets;
      if (!detail || !summary) throw new Error("Missing RSVP export sheets");
      return [detail, summary] as const;
    }
    const [active, activeSummary] = await download(`eventId=${eventId}`);
    expect(active.getRow(1).values).toEqual([
      undefined,
      "Nama undangan",
      "Status RSVP",
      "Status undangan",
      "Dewasa",
      "Anak",
      "Report Event",
      "Catatan makanan",
    ]);
    expect(active.rowCount).toBe(5);
    expect(active.getColumn(1).values.slice(2)).toEqual([
      "Accepted A",
      "Accepted B",
      "Declined",
      "No response",
    ]);
    expect(active.getColumn(2).values.slice(2)).toEqual([
      "Hadir",
      "Hadir",
      "Tidak Hadir",
      "Belum Menjawab",
    ]);
    expect(active.getColumn(4).values.slice(2)).toEqual([1, 1, 0, 0]);
    expect(active.getColumn(5).values.slice(2)).toEqual([2, 2, 0, 0]);
    expect(active.getColumn(6).values.slice(2)).toEqual([3, 4, 0, 0]);
    expect(active.getCell("G2").value).toBe('  =HYPERLINK("synthetic")');
    expect(active.getCell("G2").type).toBe(ExcelJS.ValueType.String);
    expect(activeSummary.getRow(2).values).toEqual([
      undefined,
      "Report Event",
      7,
      2,
    ]);
    expect(activeSummary.rowCount).toBe(2);

    const [archived, archivedSummary] = await download(
      `eventId=${eventId}&archived=include`,
    );
    expect(archived.getRow(4).values).toEqual([
      undefined,
      "Archived A",
      "Hadir",
      "Arsip",
      1,
      2,
      5,
      '  =HYPERLINK("synthetic")',
    ]);
    expect(archivedSummary.getRow(2).values).toEqual([
      undefined,
      "Report Event",
      12,
      3,
    ]);

    const [other, otherSummary] = await download(`eventId=${otherEventId}`);
    expect(other.rowCount).toBe(2);
    expect(other.getCell("F1").value).toBe("Other report event");
    expect(other.getCell("F2").value).toBe(1);
    expect(otherSummary.getRow(2).values).toEqual([
      undefined,
      "Other report event",
      1,
      1,
    ]);

    const [both, bothSummary] = await download("archived=include");
    const householdRow = both.getColumn(1).values.indexOf("Accepted A");
    const headers = both.getRow(1).values;
    if (!Array.isArray(headers)) throw new Error("Missing RSVP export headers");
    expect(
      both.getCell(householdRow, headers.indexOf("Report Event")).value,
    ).toBe(3);
    expect(
      both.getCell(householdRow, headers.indexOf("Other report event")).value,
    ).toBe(1);
    expect(bothSummary.getSheetValues()).toContainEqual([
      undefined,
      "Report Event",
      12,
      3,
    ]);
    expect(bothSummary.getSheetValues()).toContainEqual([
      undefined,
      "Other report event",
      1,
      1,
    ]);
    expect((await get(path, staffCookie)).statusCode).toBe(403);
    expect((await get(path, "")).statusCode).toBe(401);
    expect((await get(`${path}?eventId=invalid`)).statusCode).toBe(400);
    expect((await get(`${path}?page=1`)).statusCode).toBe(400);
  });
  it("counts unanswered households of an event that asks for no RSVP apart from pending", async () => {
    await prisma.event.update({
      where: { id: eventId },
      data: { rsvpRequired: false },
    });
    try {
      const rows = async (status: string) =>
        (
          await get(
            `/api/admin/reports/households?rsvpStatus=${status}&eventId=${eventId}`,
          )
        ).json().items;
      expect(await rows("PENDING")).toEqual([]);
      expect(await rows("NOT_REQUIRED")).toEqual([
        expect.objectContaining({
          displayName: "No response",
          rsvpStatus: "PENDING",
          rsvpRequired: false,
        }),
      ]);
      expect((await rows("ACCEPTED"))[0].eventCounts).toEqual([
        { eventId, rsvpRequired: false, expectedAttendeeCount: 3 },
      ]);

      const summary = await get(`/api/admin/reports/summary?eventId=${eventId}`);
      expect(
        summary.json().sides.find(({ side }: { side: string | null }) => side === null),
      ).toMatchObject({ pending: 0, notRequired: 1 });

      const catering = (
        await get(`/api/admin/reports/catering/live?eventId=${eventId}`)
      ).json().totals;
      expect(catering).toMatchObject({ pending: 0, notRequired: 1 });
      expect(catering.events).toEqual([
        expect.objectContaining({ id: eventId, rsvpRequired: false }),
      ]);
    } finally {
      await prisma.event.update({
        where: { id: eventId },
        data: { rsvpRequired: true },
      });
    }
  });
});
