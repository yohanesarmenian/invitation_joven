import { randomInt, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { describe, expect, it, afterAll, afterEach } from "vitest";
import {
  AdminRole,
  CheckinMethod,
  CheckinPassStatus,
  InviteeCategory,
  PrismaClient,
  RSVPAttendeeType,
} from "../generated/prisma/client.js";
import { getDatabaseUrl } from "./database-url.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg(getDatabaseUrl()),
});
const invitationIds: string[] = [];
const eventIds: string[] = [];
const adminUserIds: string[] = [];

async function cleanupFixtures() {
  await prisma.$transaction(async (tx) => {
    const invitations = { invitationId: { in: invitationIds } };
    await tx.checkinRecord.deleteMany({ where: invitations });
    await tx.checkinPass.deleteMany({ where: invitations });
    await tx.rSVP.deleteMany({ where: invitations });
    await tx.invitee.deleteMany({ where: invitations });
    await tx.invitation.deleteMany({ where: { id: { in: invitationIds } } });
    await tx.event.deleteMany({ where: { id: { in: eventIds } } });
    await tx.adminActivityEvent.deleteMany({
      where: { actorAdminUserId: { in: adminUserIds } },
    });
    await tx.adminUser.deleteMany({ where: { id: { in: adminUserIds } } });
  });
  invitationIds.length = 0;
  eventIds.length = 0;
  adminUserIds.length = 0;
}

afterEach(cleanupFixtures);

afterAll(async () => {
  try {
    await cleanupFixtures();
  } finally {
    await prisma.$disconnect();
  }
});

async function createInvitationGraph() {
  const suffix = randomUUID();
  const adminUser = await prisma.adminUser.create({
    data: {
      email: `owner-${suffix}@example.test`,
      passwordHash: `argon2id-placeholder-${suffix}`,
      roles: [AdminRole.OWNER],
    },
  });
  adminUserIds.push(adminUser.id);
  const invitation = await prisma.invitation.create({
    data: {
      displayName: `Constraint Household ${suffix}`,
      publicTokenHash: `public-token-${suffix}`,
    },
  });
  invitationIds.push(invitation.id);
  const event = await prisma.event.create({
    data: {
      slug: `event-${suffix}`,
      name: "Constraint Test Event",
      displayOrder: randomInt(1, 2_000_000_000),
    },
  });
  eventIds.push(event.id);
  const rsvp = await prisma.rSVP.create({
    data: {
      invitationId: invitation.id,
    },
  });

  return { adminUser, event, invitation, rsvp };
}

describe("database constraints", () => {
  it("cleans owned fixture rows without removing an unrelated event", async () => {
    const suffix = randomUUID();
    const witness = await prisma.event.create({
      data: {
        name: "Cleanup isolation witness",
        slug: `witness-${suffix}`,
        displayOrder: randomInt(1, 2_000_000_000),
      },
    });
    try {
      const owned = await createInvitationGraph();
      await cleanupFixtures();
      expect(await prisma.event.count({ where: { id: owned.event.id } })).toBe(
        0,
      );
      expect(
        await prisma.invitation.count({ where: { id: owned.invitation.id } }),
      ).toBe(0);
      expect(await prisma.rSVP.count({ where: { id: owned.rsvp.id } })).toBe(0);
      expect(
        await prisma.adminUser.count({ where: { id: owned.adminUser.id } }),
      ).toBe(0);
      expect(await prisma.event.count({ where: { id: witness.id } })).toBe(1);
    } finally {
      await prisma.event.deleteMany({ where: { id: witness.id } });
    }
  });

  it("keeps role sets valid and exactly one protected primary owner", async () => {
    const admin = async (data: {
      roles?: AdminRole[];
      role?: AdminRole;
      isPrimaryOwner?: boolean;
    }) => {
      const suffix = randomUUID();
      const user = await prisma.adminUser.create({
        data: {
          email: `access-${suffix}@example.test`,
          passwordHash: `hash-${suffix}`,
          ...data,
        },
      });
      adminUserIds.push(user.id);
      return user;
    };
    const primary = await admin({
      isPrimaryOwner: true,
      roles: [AdminRole.OWNER],
    });
    const other = await admin({ roles: [AdminRole.OWNER] });
    const setPrimary = (id: string, isPrimaryOwner: boolean) =>
      prisma.adminUser.update({ data: { isPrimaryOwner }, where: { id } });

    // The trigger's fixed messages, not the CHECKs: a CHECK failure logs the row, password_hash included.
    const invalidRoles = /admin_users: invalid role set/;
    const primaryStays =
      /admin_users: the primary owner must stay an active owner/;
    await expect(
      admin({ roles: [AdminRole.OWNER, AdminRole.INVITATION_MANAGER] }),
    ).rejects.toThrow(invalidRoles);
    await expect(admin({ roles: [] })).rejects.toThrow(invalidRoles);
    await expect(
      admin({
        roles: [AdminRole.INVITATION_MANAGER, AdminRole.INVITATION_MANAGER],
      }),
    ).rejects.toThrow(invalidRoles);
    // A previous image writes only the legacy column.
    expect((await admin({ role: AdminRole.INVITATION_MANAGER })).roles).toEqual(
      [AdminRole.INVITATION_MANAGER],
    );

    await expect(setPrimary(other.id, true)).rejects.toThrow();
    await expect(setPrimary(primary.id, false)).rejects.toThrow(
      /primary owner cannot change/,
    );
    // Raw SQL only: Prisma refuses null here, and a NOT NULL failure would log the row.
    await expect(
      prisma.$executeRaw`UPDATE admin_users SET is_primary_owner = NULL WHERE id = ${primary.id}::uuid`,
    ).rejects.toThrow(/primary owner cannot change/);
    await expect(
      prisma.$executeRaw`UPDATE admin_users SET access_version = NULL WHERE id = ${other.id}::uuid`,
    ).rejects.toThrow(/access fields cannot be null/);
    await expect(
      prisma.$executeRaw`UPDATE admin_users SET status = NULL WHERE id = ${primary.id}::uuid`,
    ).rejects.toThrow(/access fields cannot be null/);
    await expect(
      prisma.adminUser.update({
        data: { status: "DISABLED" },
        where: { id: primary.id },
      }),
    ).rejects.toThrow(primaryStays);
    await expect(
      prisma.adminUser.update({
        data: { roles: [AdminRole.INVITATION_MANAGER] },
        where: { id: primary.id },
      }),
    ).rejects.toThrow(primaryStays);

    // An owner's decision goes stale on roles, status or an issued temporary password, not on the
    // staff member's own password change or login.
    const version = async (
      data: Parameters<typeof prisma.adminUser.update>[0]["data"],
    ) =>
      (await prisma.adminUser.update({ data, where: { id: other.id } }))
        .accessVersion;
    const start = other.accessVersion;
    expect(
      await version({ mustChangePassword: true, passwordHash: "temporary" }),
    ).toBe(start + 1);
    expect(
      await version({ mustChangePassword: true, passwordHash: "temporary-2" }),
    ).toBe(start + 2);
    expect(
      await version({ mustChangePassword: false, passwordHash: "own" }),
    ).toBe(start + 2);
    expect(await version({ lastLoginAt: new Date() })).toBe(start + 2);
    expect(await version({ status: "DISABLED" })).toBe(start + 3);
    expect(await version({ status: "ACTIVE" })).toBe(start + 4);

    // The reviewed repair in docs/ADMIN-OWNER-RECOVERY.md: only once no primary exists.
    await prisma.adminUser.delete({ where: { id: primary.id } });
    expect((await setPrimary(other.id, true)).isPrimaryOwner).toBe(true);
  });

  it("names a target account only on access events, beside the template deletion rules", async () => {
    const { adminUser: actor, invitation } = await createInvitationGraph();
    const base = { actorAdminUserId: actor.id, actorRole: AdminRole.OWNER };
    const event = (data: Record<string, unknown>) =>
      prisma.adminActivityEvent.create({
        data: { ...base, ...data } as Parameters<
          typeof prisma.adminActivityEvent.create
        >[0]["data"],
      });
    const deleted = {
      action: "MESSAGE_TEMPLATE_DELETED",
      messageTemplateId: randomUUID(),
      messageTemplateName: "Kerabat Lama",
    };
    const access = {
      action: "STAFF_ROLES_CHANGED",
      newRoles: [AdminRole.INVITATION_MANAGER, AdminRole.INVITATION_SENDER],
      previousRoles: [AdminRole.INVITATION_MANAGER],
      targetAdminUserId: actor.id,
    };

    await expect(event(deleted)).resolves.toBeDefined();
    await expect(event(access)).resolves.toBeDefined();
    await expect(
      event({ action: "INVITATION_UPDATED", invitationId: invitation.id }),
    ).resolves.toBeDefined();

    await expect(
      event({ ...deleted, targetAdminUserId: actor.id }),
    ).rejects.toThrow(/admin_activity_events_target/);
    await expect(
      event({
        action: "INVITATION_UPDATED",
        invitationId: invitation.id,
        targetAdminUserId: actor.id,
      }),
    ).rejects.toThrow(/admin_activity_events_target/);
    await expect(
      event({ ...access, targetAdminUserId: undefined }),
    ).rejects.toThrow(/admin_activity_events_target/);
    await expect(
      event({ ...access, messageTemplateName: "Kerabat Lama" }),
    ).rejects.toThrow(/admin_activity_events_target/);
    await expect(
      event({ ...deleted, messageTemplateName: undefined }),
    ).rejects.toThrow(/admin_activity_events_target/);
  });

  it("rejects a second active CheckinPass for one Invitation", async () => {
    const { invitation, rsvp } = await createInvitationGraph();

    await prisma.checkinPass.create({
      data: {
        invitationId: invitation.id,
        rsvpId: rsvp.id,
        tokenHash: `checkin-token-${randomUUID()}`,
      },
    });

    await expect(
      prisma.checkinPass.create({
        data: {
          invitationId: invitation.id,
          rsvpId: rsvp.id,
          tokenHash: `checkin-token-${randomUUID()}`,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate CheckinRecord for one Invitation and Event", async () => {
    const { adminUser, event, invitation, rsvp } =
      await createInvitationGraph();
    const pass = await prisma.checkinPass.create({
      data: {
        invitationId: invitation.id,
        rsvpId: rsvp.id,
        tokenHash: `checkin-token-${randomUUID()}`,
      },
    });

    await prisma.checkinRecord.create({
      data: {
        attendeeCount: 1,
        checkinPassId: pass.id,
        confirmedByAdminUserId: adminUser.id,
        eventId: event.id,
        invitationId: invitation.id,
        method: CheckinMethod.QR,
      },
    });

    await expect(
      prisma.checkinRecord.create({
        data: {
          attendeeCount: 1,
          checkinPassId: pass.id,
          confirmedByAdminUserId: adminUser.id,
          eventId: event.id,
          invitationId: invitation.id,
          method: CheckinMethod.QR,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate named Invitee within one RSVP", async () => {
    const { invitation, rsvp } = await createInvitationGraph();
    const invitee = await prisma.invitee.create({
      data: {
        category: InviteeCategory.ADULT,
        displayOrder: 0,
        fullName: "Named Guest",
        invitationId: invitation.id,
      },
    });

    await prisma.rSVPAttendee.create({
      data: {
        attendeeType: RSVPAttendeeType.NAMED_INVITEE,
        inviteeId: invitee.id,
        quantity: 1,
        rsvpId: rsvp.id,
      },
    });

    await expect(
      prisma.rSVPAttendee.create({
        data: {
          attendeeType: RSVPAttendeeType.NAMED_INVITEE,
          inviteeId: invitee.id,
          quantity: 1,
          rsvpId: rsvp.id,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a second PLUS_ONE attendee row", async () => {
    const { rsvp } = await createInvitationGraph();

    await prisma.rSVPAttendee.create({
      data: {
        attendeeType: RSVPAttendeeType.PLUS_ONE,
        quantity: 1,
        rsvpId: rsvp.id,
      },
    });

    await expect(
      prisma.rSVPAttendee.create({
        data: {
          attendeeType: RSVPAttendeeType.PLUS_ONE,
          quantity: 1,
          rsvpId: rsvp.id,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects invalid RSVPAttendee type/reference/quantity combinations", async () => {
    const { rsvp } = await createInvitationGraph();

    await expect(
      prisma.rSVPAttendee.create({
        data: {
          attendeeType: RSVPAttendeeType.NAMED_INVITEE,
          quantity: 1,
          rsvpId: rsvp.id,
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.rSVPAttendee.create({
        data: {
          attendeeType: RSVPAttendeeType.PLUS_ONE,
          quantity: 2,
          rsvpId: rsvp.id,
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.rSVPAttendee.create({
        data: {
          attendeeType: RSVPAttendeeType.ADDITIONAL_CHILD,
          quantity: 0,
          rsvpId: rsvp.id,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects QR CheckinRecord rows without a CheckinPass", async () => {
    const { adminUser, event, invitation } = await createInvitationGraph();

    await expect(
      prisma.checkinRecord.create({
        data: {
          attendeeCount: 1,
          confirmedByAdminUserId: adminUser.id,
          eventId: event.id,
          invitationId: invitation.id,
          method: CheckinMethod.QR,
        },
      }),
    ).rejects.toThrow();
  });

  it("allows historical non-active CheckinPass rows for one Invitation", async () => {
    const { invitation, rsvp } = await createInvitationGraph();

    await prisma.checkinPass.create({
      data: {
        invitationId: invitation.id,
        revokedAt: new Date(),
        rsvpId: rsvp.id,
        status: CheckinPassStatus.REVOKED,
        tokenHash: `checkin-token-${randomUUID()}`,
      },
    });

    await prisma.checkinPass.create({
      data: {
        invitationId: invitation.id,
        revokedAt: new Date(),
        rsvpId: rsvp.id,
        status: CheckinPassStatus.REVOKED,
        tokenHash: `checkin-token-${randomUUID()}`,
      },
    });
  });
});
