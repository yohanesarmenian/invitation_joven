import { Inject, Injectable } from "@nestjs/common";
import { conflict, notFound, validationError } from "../auth/auth-errors.js";
import { isAdminDeletionConflict } from "../database/admin-deletion-conflict.js";
import { PrismaService } from "../database/prisma.service.js";
import {
  InvitationStatus,
  Prisma,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { readRsvpPolicy } from "../invitations/rsvp-policy.js";
import { invitationNeedsRsvp } from "../invitations/rsvp-required.js";
import type { AdminActor } from "./admin-activity.js";
import { AdminReadService } from "./admin-read.service.js";
import type {
  InvitationReminderDto,
  InvitationReminderPreparedDto,
} from "./dto/invitation-reminder.dto.js";
import { formatRsvpDeadline } from "./message-template.js";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value);

const invitationSelect = {
  displayName: true,
  greetingName: true,
  id: true,
  invitationEvents: {
    select: { event: { select: { isActive: true, rsvpRequired: true } } },
  },
  publicTokenHash: true,
  publicTokenVersion: true,
  recipientPhone: true,
  referenceCode: true,
  rsvp: { select: { status: true } },
  rsvpDeadlineAt: true,
  status: true,
} satisfies Prisma.InvitationSelect;

type InvitationRow = Prisma.InvitationGetPayload<{
  select: typeof invitationSelect;
}>;

export type ReminderBlockedReason =
  "ARCHIVED" | "ANSWERED" | "RSVP_NOT_REQUIRED" | "DEADLINE_PASSED";

const BLOCKED_MESSAGE: Record<ReminderBlockedReason, string> = {
  ANSWERED: "The guest already answered the RSVP.",
  ARCHIVED: "Invitation is archived.",
  DEADLINE_PASSED: "The RSVP deadline has passed.",
  RSVP_NOT_REQUIRED: "The invitation does not ask for an RSVP.",
};

/** Only an active, unanswered invitation before its effective initial deadline gets a reminder. */
export function reminderBlockedReason(
  now: Date,
  invitation: {
    invitationEvents: { event: { isActive: boolean; rsvpRequired: boolean } }[];
    rsvp: { status: RSVPStatus } | null;
    rsvpDeadlineAt: Date | null;
    status: InvitationStatus;
  },
  generalDeadlineAt: Date | null,
): ReminderBlockedReason | null {
  if (invitation.status !== InvitationStatus.ACTIVE) return "ARCHIVED";
  const status = invitation.rsvp?.status;
  if (status !== undefined && status !== RSVPStatus.PENDING) return "ANSWERED";
  if (
    !invitationNeedsRsvp(invitation.invitationEvents.map(({ event }) => event))
  )
    return "RSVP_NOT_REQUIRED";
  // Same boundary as the public RSVP: the deadline minute itself still counts.
  const deadline = invitation.rsvpDeadlineAt ?? generalDeadlineAt;
  return deadline !== null && now > deadline ? "DEADLINE_PASSED" : null;
}

/** Fixed wording; owners cannot edit it. Contains the bearer link, so never log it. */
export function reminderMessage(values: {
  deadlineAt: Date | null;
  link: string;
  name: string;
}): string {
  const until = values.deadlineAt
    ? ` sebelum ${formatRsvpDeadline(values.deadlineAt.toISOString())}`
    : "";
  return [
    `Halo ${values.name},`,
    "",
    `Kami belum menerima konfirmasi kehadiran untuk undangan pernikahan kami. Mohon isi konfirmasi kehadiran${until} melalui tautan berikut:`,
    values.link,
    "",
    "Terima kasih.",
  ].join("\n");
}

function parseOperationId(body: unknown): string {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !isUuid((body as { operationId?: unknown }).operationId)
  )
    validationError();
  return (body as { operationId: string }).operationId.toLowerCase();
}

const mapReminder = (row: {
  id: string;
  sentAt: Date;
}): InvitationReminderDto => ({
  id: row.id,
  sentAt: row.sentAt.toISOString(),
});

@Injectable()
export class InvitationReminderService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AdminReadService) private readonly reads: AdminReadService,
  ) {}

  async prepared(invitationId: string): Promise<InvitationReminderPreparedDto> {
    if (!isUuid(invitationId)) notFound();
    const [row, generalDeadlineAt, history] = await Promise.all([
      this.prisma.invitation.findUnique({
        select: invitationSelect,
        where: { id: invitationId },
      }),
      this.reads.readGeneralRsvpDeadline(),
      this.prisma.invitationReminder.findMany({
        orderBy: [{ sentAt: "desc" }, { id: "desc" }],
        select: { id: true, sentAt: true },
        where: { invitationId },
      }),
    ]);
    this.assertEligible(row, generalDeadlineAt);
    const publicUrl = this.reads.buildPublicUrl(row);
    return {
      history: history.map(mapReminder),
      message: reminderMessage({
        deadlineAt: row.rsvpDeadlineAt ?? generalDeadlineAt,
        link: publicUrl,
        name: row.greetingName ?? row.displayName,
      }),
      publicUrl,
      recipientPhone: row.recipientPhone,
    };
  }

  /** Records the owner's own "sent" mark. Distribution status is never touched. */
  async confirm(
    invitationId: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<InvitationReminderDto> {
    if (!isUuid(invitationId)) notFound();
    const operationId = parseOperationId(body);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock order matches the public RSVP: invitation row, then the policy row.
        await tx.$queryRaw`SELECT id FROM invitations WHERE id = ${invitationId}::uuid FOR UPDATE`;
        const row = await tx.invitation.findUnique({
          select: invitationSelect,
          where: { id: invitationId },
        });
        if (row === null) notFound();
        const policy = await readRsvpPolicy(tx, true);
        const replay = await tx.invitationReminder.findUnique({
          where: { id: operationId },
        });
        if (replay !== null) {
          // A retry returns the first answer even if the guest answered meanwhile.
          if (
            replay.invitationId !== invitationId ||
            replay.actorId !== actor.id
          )
            conflict("Operation id was already used.");
          return mapReminder(replay);
        }
        this.assertEligible(row, policy.initialDeadlineAt);
        return mapReminder(
          await tx.invitationReminder.create({
            data: { actorId: actor.id, id: operationId, invitationId },
          }),
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) conflict("Operation id was already used.");
      if (isAdminDeletionConflict(error))
        conflict("Invitation is being updated.");
      throw error;
    }
  }

  private assertEligible(
    row: InvitationRow | null,
    generalDeadlineAt: Date | null,
  ): asserts row is InvitationRow {
    if (row === null) notFound();
    const blocked = reminderBlockedReason(new Date(), row, generalDeadlineAt);
    if (blocked) conflict(BLOCKED_MESSAGE[blocked]);
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}
