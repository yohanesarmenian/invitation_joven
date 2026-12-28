import { childLimit } from "./child-limit.js";
import { isSupportedInvitationSessionCount } from "./eligibility-policy.js";
import {
  eventNeedsRsvp,
  invitationNeedsRsvp,
  rsvpEventWhere,
} from "./rsvp-required.js";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import {
  InvitationStatus,
  InviteeCategory,
  RSVPAttendeeType,
  RSVPPublicPartyMode,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { conflict, notFound } from "../auth/auth-errors.js";
import { PrismaService } from "../database/prisma.service.js";
import { CredentialService } from "../security/credential.service.js";
import type { CredentialLookupHash } from "../security/credential.types.js";
import { InvitationNotAvailableError } from "./invitation-not-available.error.js";
import { resolvePublicLookupHash } from "./public-credential-resolver.js";
import {
  readRsvpPolicy,
  rsvpEditBlockedReason,
  type RsvpEditBlockedReason,
} from "./rsvp-policy.js";
import {
  readConfirmedPartyMode,
  readRsvpHistoryValues,
  sameRsvpAttendance,
  sameRsvpValues,
  rsvpHistoryDiff,
  type RsvpHistoryValues,
} from "./rsvp-history.js";
import {
  PublicRsvpDomainError,
  type PublicRsvpErrorCode,
} from "./public-rsvp.errors.js";

export const PUBLIC_RSVP_CLOCK = Symbol("PUBLIC_RSVP_CLOCK");
export type PublicRsvpClock = () => Date;

const DIETARY_NOTES_MAX_LENGTH = 500;
const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export type PublicRsvpMutationStatus =
  typeof RSVPStatus.ACCEPTED | typeof RSVPStatus.DECLINED;

export type PublicRsvpAttendeeInput = {
  type: RSVPAttendeeType;
  inviteeId?: string | null;
  quantity: number;
};

export type PublicRsvpEventSelectionInput = {
  eventId: string;
  attending: boolean;
  expectedAttendeeCount: number;
};

export type SubmitPublicRsvpCommand = {
  publicCredential: string;
  expectedVersion: number | null;
  status: PublicRsvpMutationStatus;
  eventSelections: PublicRsvpEventSelectionInput[];
  attendees: PublicRsvpAttendeeInput[];
  dietaryNotes?: string | null;
  partyMode?: RSVPPublicPartyMode;
};

export type EditPublicRsvpDietaryCommand = {
  kind: "dietary";
  publicCredential: string;
  expectedVersion: number;
  dietaryNotes: string | null;
};

export type SubmitAdminRsvpOverrideCommand = {
  invitationId: string;
  submittedByAdminUserId: string;
  overrideReason: string;
  expectedVersion: number | null;
  status: PublicRsvpMutationStatus;
  eventSelections: PublicRsvpEventSelectionInput[];
  attendees: PublicRsvpAttendeeInput[];
  dietaryNotes?: string | null;
  /** OWNER override and Excel import; on-site callers leave it out, keeping the current value. */
  guestSelfServiceDisabled?: boolean;
  /** Bulk Tanpa RSVP: refuse an invitation that already has an ACCEPTED or DECLINED answer. */
  createOnly?: boolean;
};

export type PublicRsvpMutationResult = {
  rsvp: {
    status: RSVPStatus;
    version: number;
    dietaryNotes: string | null;
    partyMode?: RSVPPublicPartyMode;
    attendeeQuantityTotal: number;
    eventSelections: Array<{
      eventId: string;
      attending: boolean;
      expectedAttendeeCount: number;
    }>;
    attendees: Array<{
      type: RSVPAttendeeType;
      inviteeId: string | null;
      quantity: number;
    }>;
  };
  // Retain the legacy response key without issuing or projecting credentials.
  checkinPass: null;
};

export type PublicRsvpReadResult = {
  canEdit: boolean;
  editBlockedReason: RsvpEditBlockedReason;
  rsvp: PublicRsvpMutationResult["rsvp"] | null;
  checkinPass: PublicRsvpMutationResult["checkinPass"];
};

type RsvpLifecycleCommand = {
  expectedVersion: number | null;
  status: PublicRsvpMutationStatus;
  eventSelections: PublicRsvpEventSelectionInput[];
  attendees: PublicRsvpAttendeeInput[];
  dietaryNotes?: string | null;
  partyMode?: RSVPPublicPartyMode;
  guestSelfServiceDisabled?: boolean;
  createOnly?: boolean;
};

type AdminRsvpAttribution = {
  submittedByAdminUserId: string;
  adminOverrideReason: string;
};

type RsvpAttributionPolicy =
  | { mode: "PUBLIC" }
  | {
      mode: "ADMIN";
      attribution: AdminRsvpAttribution;
      onSiteVerification?: string;
      excelImport?: true;
    };

type RsvpLifecycleMutationResult = PublicRsvpMutationResult & {
  rsvpId: string;
};

interface LockedInvitationForRsvpRow {
  id: string;
  status: string;
  rsvpDeadlineAt: Date | null;
  allowPlusOne: boolean;
  maxAdditionalChildren: number;
  unnamedCompanionAllowance: number;
}

type ExistingRsvpState = {
  id: string;
  status: RSVPStatus;
  version: number;
  guestSelfServiceDisabled: boolean;
} | null;

type InvitationMutationState = {
  readonly needsRsvp: boolean;
  /** Eligible events that ask for an RSVP; the only events a write may answer. */
  readonly rsvpEventIds: ReadonlySet<string>;
  readonly inviteeCategories: ReadonlyMap<string, InviteeCategory>;
  readonly rsvp: ExistingRsvpState;
};

type AcceptedValidation = {
  dietaryNotes: string | null;
  attendeeQuantityTotal: number;
  eventSelections: PublicRsvpEventSelectionInput[];
  partyMode?: RSVPPublicPartyMode;
  attendees: Array<{
    type: RSVPAttendeeType;
    inviteeId: string | null;
    quantity: number;
  }>;
};

function throwPublicRsvpError(code: PublicRsvpErrorCode): never {
  throw new PublicRsvpDomainError(code);
}

function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function assertSafePositiveInteger(value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
  }
}

function assertNoInviteeId(inviteeId: string | null | undefined): void {
  if (inviteeId !== null && inviteeId !== undefined) {
    throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
  }
}

function normalizeDietaryNotes(
  value: string | null | undefined,
): string | null {
  const normalized = value?.trim() ?? "";

  if (normalized.length === 0) {
    return null;
  }

  if (normalized.length > DIETARY_NOTES_MAX_LENGTH) {
    throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
  }

  return normalized;
}

function validateExpectedVersion(
  expectedVersion: number | null,
  rsvp: ExistingRsvpState,
): void {
  if (rsvp === null) {
    if (expectedVersion !== null) {
      throwPublicRsvpError("RSVP_VERSION_CONFLICT");
    }

    return;
  }

  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion !== rsvp.version
  ) {
    throwPublicRsvpError("RSVP_VERSION_CONFLICT");
  }
}

function validateAcceptedInput(
  command: RsvpLifecycleCommand,
  invitation: LockedInvitationForRsvpRow,
  state: InvitationMutationState,
): AcceptedValidation {
  const dietaryNotes = normalizeDietaryNotes(command.dietaryNotes);
  const attendees = validateAttendees(command.attendees, invitation, state);
  const attendeeQuantityTotal = attendees.reduce(
    (total, attendee) => total + attendee.quantity,
    0,
  );
  const eventSelections = validateEventSelections(
    command.eventSelections,
    state,
    attendeeQuantityTotal,
  );

  return {
    attendeeQuantityTotal,
    attendees,
    dietaryNotes,
    eventSelections,
  };
}

function validatePublicParty(
  accepted: AcceptedValidation,
  state: InvitationMutationState,
  mode?: RSVPPublicPartyMode,
): AcceptedValidation {
  const party = accepted.attendees;
  const named = party.filter(
    ({ type }) => type === RSVPAttendeeType.NAMED_INVITEE,
  );
  const adults = named.filter(
    ({ inviteeId }) =>
      state.inviteeCategories.get(inviteeId!) === InviteeCategory.ADULT,
  ).length;
  const companion = party.some(
    ({ type }) => type === RSVPAttendeeType.PLUS_ONE,
  );
  const hasUnnamed = party.some(
    ({ type }) => type === RSVPAttendeeType.UNNAMED_COMPANION,
  );
  const validModes = {
    ALONE: party.length === 1 && named.length === 1,
    FAMILY: adults >= 1 && adults + Number(companion) <= 2,
    PLUS_ONE:
      adults === 1 && named.length === 1 && companion && party.length === 2,
  };
  if (
    hasUnnamed ||
    party.filter(({ type }) => type === RSVPAttendeeType.ADDITIONAL_CHILD)
      .length > 1 ||
    (mode ? !validModes[mode] : !Object.values(validModes).some(Boolean))
  ) {
    throwPublicRsvpError("RSVP_PARTY_INVALID");
  }
  if (
    accepted.eventSelections.some(
      ({ attending, expectedAttendeeCount }) =>
        attending && expectedAttendeeCount !== accepted.attendeeQuantityTotal,
    )
  ) {
    throwPublicRsvpError("RSVP_SESSION_COUNTS_MISMATCH");
  }
  return { ...accepted, ...(mode ? { partyMode: mode } : {}) };
}

function validateAttendees(
  attendees: readonly PublicRsvpAttendeeInput[],
  invitation: LockedInvitationForRsvpRow,
  state: InvitationMutationState,
): AcceptedValidation["attendees"] {
  const namedInviteeIds = new Set<string>();
  let hasPlusOne = false;
  let companionQuantity = 0;
  let additionalChildrenQuantity = 0;

  return attendees.map((attendee) => {
    assertSafePositiveInteger(attendee.quantity);

    switch (attendee.type) {
      case RSVPAttendeeType.NAMED_INVITEE: {
        if (
          !isUuid(attendee.inviteeId) ||
          attendee.quantity !== 1 ||
          !state.inviteeCategories.has(attendee.inviteeId) ||
          namedInviteeIds.has(attendee.inviteeId)
        ) {
          throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
        }

        namedInviteeIds.add(attendee.inviteeId);

        return {
          inviteeId: attendee.inviteeId,
          quantity: attendee.quantity,
          type: attendee.type,
        };
      }

      case RSVPAttendeeType.PLUS_ONE:
        assertNoInviteeId(attendee.inviteeId);

        if (!invitation.allowPlusOne) {
          throwPublicRsvpError("PLUS_ONE_NOT_ALLOWED");
        }

        if (attendee.quantity !== 1 || hasPlusOne) {
          throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
        }

        hasPlusOne = true;

        return {
          inviteeId: null,
          quantity: attendee.quantity,
          type: attendee.type,
        };

      case RSVPAttendeeType.UNNAMED_COMPANION:
        assertNoInviteeId(attendee.inviteeId);
        companionQuantity += attendee.quantity;
        if (companionQuantity > invitation.unnamedCompanionAllowance)
          throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
        return {
          inviteeId: null,
          quantity: attendee.quantity,
          type: attendee.type,
        };
      case RSVPAttendeeType.ADDITIONAL_CHILD:
        assertNoInviteeId(attendee.inviteeId);
        additionalChildrenQuantity += attendee.quantity;

        if (
          additionalChildrenQuantity >
          childLimit(invitation.maxAdditionalChildren)
        ) {
          throwPublicRsvpError("ADDITIONAL_CHILD_LIMIT_EXCEEDED");
        }

        return {
          inviteeId: null,
          quantity: attendee.quantity,
          type: attendee.type,
        };

      default:
        throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
    }
  });
}

function validateEventSelections(
  eventSelections: readonly PublicRsvpEventSelectionInput[],
  state: InvitationMutationState,
  attendeeQuantityTotal: number,
): PublicRsvpEventSelectionInput[] {
  const eventIds = new Set<string>();
  let attendingEventCount = 0;

  const validated = eventSelections.map((selection) => {
    if (
      !isUuid(selection.eventId) ||
      eventIds.has(selection.eventId) ||
      !state.rsvpEventIds.has(selection.eventId)
    ) {
      throwPublicRsvpError("EVENT_NOT_ALLOWED");
    }

    eventIds.add(selection.eventId);

    if (!Number.isSafeInteger(selection.expectedAttendeeCount)) {
      throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
    }

    if (!selection.attending) {
      if (selection.expectedAttendeeCount !== 0) {
        throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
      }

      return {
        attending: false,
        eventId: selection.eventId,
        expectedAttendeeCount: 0,
      };
    }

    attendingEventCount += 1;

    if (
      selection.expectedAttendeeCount < 1 ||
      selection.expectedAttendeeCount > attendeeQuantityTotal
    ) {
      throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
    }

    return {
      attending: true,
      eventId: selection.eventId,
      expectedAttendeeCount: selection.expectedAttendeeCount,
    };
  });

  if (attendingEventCount === 0) {
    throwPublicRsvpError("EVENT_NOT_SELECTED");
  }

  return validated;
}

async function lockInvitationForRsvp(
  tx: Prisma.TransactionClient,
  lookupHash: CredentialLookupHash,
): Promise<LockedInvitationForRsvpRow> {
  const rows = await tx.$queryRaw<LockedInvitationForRsvpRow[]>`
    SELECT
      "id",
      "status"::text AS "status",
      "rsvp_deadline_at" AS "rsvpDeadlineAt",
      "allow_plus_one" AS "allowPlusOne",
      "max_additional_children" AS "maxAdditionalChildren",
      "unnamed_companion_allowance" AS "unnamedCompanionAllowance"
    FROM "invitations"
    WHERE "public_token_hash" = ${lookupHash}
    FOR UPDATE
  `;
  const invitation = rows[0];

  if (!invitation || invitation.status !== InvitationStatus.ACTIVE) {
    throw new InvitationNotAvailableError();
  }

  return invitation;
}

async function lockInvitationForAdminRsvp(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<LockedInvitationForRsvpRow> {
  const rows = await tx.$queryRaw<LockedInvitationForRsvpRow[]>`
    SELECT
      "id",
      "status"::text AS "status",
      "rsvp_deadline_at" AS "rsvpDeadlineAt",
      "allow_plus_one" AS "allowPlusOne",
      "max_additional_children" AS "maxAdditionalChildren",
      "unnamed_companion_allowance" AS "unnamedCompanionAllowance"
    FROM "invitations"
    WHERE "id" = ${invitationId}::uuid
    FOR UPDATE
  `;
  const invitation = rows[0];

  if (!invitation) {
    notFound();
  }

  if (invitation.status !== InvitationStatus.ACTIVE) {
    conflict("Invitation is archived.");
  }

  return invitation;
}

async function readMutationState(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<InvitationMutationState> {
  const [rsvp, invitationEvents, invitees] = await Promise.all([
    tx.rSVP.findUnique({
      where: { invitationId },
      select: {
        id: true,
        status: true,
        version: true,
        guestSelfServiceDisabled: true,
      },
    }),
    tx.invitationEvent.findMany({
      where: { invitationId },
      select: {
        eventId: true,
        event: { select: { isActive: true, rsvpRequired: true } },
      },
    }),
    tx.invitee.findMany({
      where: { invitationId },
      select: { id: true, category: true },
    }),
  ]);

  return {
    needsRsvp: invitationNeedsRsvp(invitationEvents.map(({ event }) => event)),
    rsvpEventIds: new Set(
      invitationEvents
        .filter(({ event }) => eventNeedsRsvp(event))
        .map(({ eventId }) => eventId),
    ),
    inviteeCategories: new Map(
      invitees.map(({ id, category }) => [id, category]),
    ),
    rsvp,
  };
}

function toPublicMutationResult(
  result: RsvpLifecycleMutationResult,
): PublicRsvpMutationResult {
  return {
    checkinPass: result.checkinPass,
    rsvp: result.rsvp,
  };
}

async function readPublicRsvpState(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<Pick<PublicRsvpReadResult, "rsvp" | "checkinPass">> {
  const rsvp = await tx.rSVP.findUnique({
    where: { invitationId },
    select: {
      attendees: {
        orderBy: [{ createdAt: "asc" }, { attendeeType: "asc" }],
        select: {
          attendeeType: true,
          inviteeId: true,
          quantity: true,
        },
      },
      dietaryNotes: true,
      id: true,
      publicPartyMode: true,
      eventSelections: {
        // Kept answers for events that no longer ask for an RSVP stay off the guest form.
        where: { event: rsvpEventWhere },
        orderBy: [{ createdAt: "asc" }, { eventId: "asc" }],
        select: {
          attending: true,
          eventId: true,
          expectedAttendeeCount: true,
        },
      },
      status: true,
      version: true,
    },
  });

  if (rsvp === null) {
    return {
      checkinPass: null,
      rsvp: null,
    };
  }

  const partyMode =
    rsvp.status === RSVPStatus.ACCEPTED
      ? await readConfirmedPartyMode(
          tx,
          rsvp.id,
          rsvp.version,
          rsvp.publicPartyMode,
        )
      : undefined;

  return {
    checkinPass: null,
    rsvp: {
      attendeeQuantityTotal: rsvp.attendees.reduce(
        (total, attendee) => total + attendee.quantity,
        0,
      ),
      attendees: rsvp.attendees.map((attendee) => ({
        inviteeId: attendee.inviteeId,
        quantity: attendee.quantity,
        type: attendee.attendeeType,
      })),
      dietaryNotes: rsvp.dietaryNotes,
      ...(partyMode ? { partyMode } : {}),
      eventSelections: rsvp.eventSelections.map((selection) => ({
        attending: selection.attending,
        eventId: selection.eventId,
        expectedAttendeeCount: selection.expectedAttendeeCount,
      })),
      status: rsvp.status,
      version: rsvp.version,
    },
  };
}

@Injectable()
export class PublicRsvpService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialService: CredentialService,
    @Optional()
    @Inject(PUBLIC_RSVP_CLOCK)
    private readonly currentTime: PublicRsvpClock = () => new Date(),
  ) {}

  async submitOnSiteInTransaction(
    tx: Prisma.TransactionClient,
    command: SubmitAdminRsvpOverrideCommand,
    verificationMethod:
      | "PHYSICAL_INVITATION"
      | "HOUSEHOLD_DETAILS"
      | "VERBAL_IDENTIFICATION"
      | "FAMILY_REFERENCE"
      | "OTHER",
  ): Promise<void> {
    const invitation = await lockInvitationForAdminRsvp(
      tx,
      command.invitationId,
    );
    await this.submitRsvpForLockedInvitation(tx, invitation, command, {
      attributionPolicy: {
        mode: "ADMIN",
        onSiteVerification: verificationMethod,
        attribution: {
          submittedByAdminUserId: command.submittedByAdminUserId,
          adminOverrideReason: command.overrideReason,
        },
      },
      enforceDeadline: false,
    });
  }

  /** First answer for an invitation the import transaction just created. */
  async submitImportInTransaction(
    tx: Prisma.TransactionClient,
    command: Omit<SubmitAdminRsvpOverrideCommand, "expectedVersion">,
  ): Promise<void> {
    const invitation = await lockInvitationForAdminRsvp(
      tx,
      command.invitationId,
    );
    await this.submitRsvpForLockedInvitation(
      tx,
      invitation,
      { ...command, expectedVersion: null },
      {
        attributionPolicy: {
          mode: "ADMIN",
          excelImport: true,
          attribution: {
            submittedByAdminUserId: command.submittedByAdminUserId,
            adminOverrideReason: command.overrideReason,
          },
        },
        enforceDeadline: false,
      },
    );
  }

  async submitPublicRsvp(
    command: SubmitPublicRsvpCommand,
  ): Promise<PublicRsvpMutationResult> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      command.publicCredential,
    );

    const result = await this.prisma.$transaction((tx) =>
      this.submitPublicRsvpInTransaction(tx, lookupHash, command),
    );

    return toPublicMutationResult(result);
  }

  async editPublicRsvpDietary(
    command: EditPublicRsvpDietaryCommand,
  ): Promise<PublicRsvpMutationResult> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      command.publicCredential,
    );
    return toPublicMutationResult(
      await this.prisma.$transaction((tx) =>
        this.submitPublicRsvpInTransaction(tx, lookupHash, command),
      ),
    );
  }

  async submitAdminRsvpOverride(
    command: SubmitAdminRsvpOverrideCommand,
  ): Promise<{ rsvpId: string; version: number }> {
    const result = await this.prisma.$transaction(async (tx) => {
      const invitation = await lockInvitationForAdminRsvp(
        tx,
        command.invitationId,
      );

      return this.submitRsvpForLockedInvitation(tx, invitation, command, {
        attributionPolicy: {
          attribution: {
            adminOverrideReason: command.overrideReason,
            submittedByAdminUserId: command.submittedByAdminUserId,
          },
          mode: "ADMIN",
        },
        enforceDeadline: false,
      });
    });

    return { rsvpId: result.rsvpId, version: result.rsvp.version };
  }

  async retrievePublicRsvp(
    publicCredential: string,
  ): Promise<PublicRsvpReadResult> {
    const lookupHash = await resolvePublicLookupHash(
      this.prisma,
      this.credentialService,
      publicCredential,
    );

    return this.prisma.$transaction(async (tx) => {
      const invitation = await lockInvitationForRsvp(tx, lookupHash);
      if (
        await tx.rSVP.count({
          where: {
            invitationId: invitation.id,
            guestSelfServiceDisabled: true,
          },
        })
      )
        throwPublicRsvpError("RSVP_NOT_REQUIRED");

      const state = await readPublicRsvpState(tx, invitation.id);
      // Walk-in RSVPs describe a historical registration rather than a guest reply.
      if (
        await tx.walkinRegistration.count({
          where: { invitationId: invitation.id },
        })
      ) {
        return { ...state, canEdit: false, editBlockedReason: "CHECKED_IN" };
      }
      const settings = await readRsvpPolicy(tx, true);
      const editBlockedReason = rsvpEditBlockedReason(
        this.currentTime(),
        invitation.rsvpDeadlineAt,
        settings,
        state.rsvp?.status,
      );
      return {
        ...state,
        canEdit: editBlockedReason === null,
        editBlockedReason,
      };
    });
  }

  private async submitPublicRsvpInTransaction(
    tx: Prisma.TransactionClient,
    lookupHash: CredentialLookupHash,
    command: SubmitPublicRsvpCommand | EditPublicRsvpDietaryCommand,
  ): Promise<RsvpLifecycleMutationResult> {
    const invitation = await lockInvitationForRsvp(tx, lookupHash);

    return this.submitRsvpForLockedInvitation(tx, invitation, command, {
      attributionPolicy: { mode: "PUBLIC" },
      enforceDeadline: true,
    });
  }

  private async submitRsvpForLockedInvitation(
    tx: Prisma.TransactionClient,
    invitation: LockedInvitationForRsvpRow,
    command: RsvpLifecycleCommand | EditPublicRsvpDietaryCommand,
    policy: {
      attributionPolicy: RsvpAttributionPolicy;
      enforceDeadline: boolean;
    },
  ): Promise<RsvpLifecycleMutationResult> {
    if (
      await tx.walkinRegistration.count({
        where: { invitationId: invitation.id },
      })
    ) {
      throwPublicRsvpError("RSVP_LOCKED_AFTER_CHECKIN");
    }
    const state = await readMutationState(tx, invitation.id);
    if (
      !("kind" in command) &&
      command.createOnly &&
      state.rsvp &&
      state.rsvp.status !== RSVPStatus.PENDING
    )
      throwPublicRsvpError("RSVP_ALREADY_ANSWERED");
    const isPublic = policy.attributionPolicy.mode === "PUBLIC";
    if (!state.needsRsvp || (isPublic && state.rsvp?.guestSelfServiceDisabled))
      throwPublicRsvpError("RSVP_NOT_REQUIRED");
    const settings = policy.enforceDeadline
      ? await readRsvpPolicy(tx, true)
      : null;
    const mutationTime = this.currentTime();
    const blocked =
      settings &&
      rsvpEditBlockedReason(
        mutationTime,
        invitation.rsvpDeadlineAt,
        settings,
        state.rsvp?.status,
      );
    if (blocked === "DEADLINE_PASSED")
      throwPublicRsvpError("RSVP_DEADLINE_PASSED");
    validateExpectedVersion(command.expectedVersion, state.rsvp);

    const before = await readRsvpHistoryValues(tx, invitation.id);
    if (
      before?.values.partyMode &&
      (before.values.status !== RSVPStatus.ACCEPTED ||
        !(await readConfirmedPartyMode(
          tx,
          before.id,
          before.version,
          before.values.partyMode,
        )))
    )
      delete before.values.partyMode;
    const dietaryOnly = "kind" in command;
    const status = dietaryOnly ? RSVPStatus.ACCEPTED : command.status;
    const ownerChoice =
      policy.attributionPolicy.mode === "ADMIN" &&
      !policy.attributionPolicy.onSiteVerification &&
      !("kind" in command)
        ? command.guestSelfServiceDisabled
        : undefined;
    const guestSelfServiceDisabled =
      status === RSVPStatus.ACCEPTED &&
      (ownerChoice ?? state.rsvp?.guestSelfServiceDisabled ?? false);
    if (dietaryOnly) {
      if (!before || before.values.status !== RSVPStatus.ACCEPTED)
        throwPublicRsvpError("RSVP_PARTY_INVALID");
    } else if (
      status === RSVPStatus.DECLINED &&
      isPublic &&
      (command.attendees.length ||
        command.eventSelections.length ||
        command.dietaryNotes != null ||
        command.partyMode)
    ) {
      throwPublicRsvpError("RSVP_PARTY_INVALID");
    } else if (
      status !== RSVPStatus.ACCEPTED &&
      status !== RSVPStatus.DECLINED
    ) {
      throwPublicRsvpError("RSVP_ATTENDEE_INVALID");
    }
    if (
      !dietaryOnly &&
      isPublic &&
      status === RSVPStatus.ACCEPTED &&
      !isSupportedInvitationSessionCount(state.rsvpEventIds.size)
    ) {
      throwPublicRsvpError("RSVP_SESSION_CONFIGURATION_UNSUPPORTED");
    }
    let accepted =
      !dietaryOnly && status === RSVPStatus.ACCEPTED
        ? validateAcceptedInput(command, invitation, state)
        : null;
    if (accepted && isPublic && !dietaryOnly) {
      accepted = validatePublicParty(accepted, state, command.partyMode);
    }
    const attribution =
      policy.attributionPolicy.mode === "ADMIN"
        ? policy.attributionPolicy.attribution
        : null;
    // Answers for events that no longer ask for an RSVP are kept untouched.
    const keptSelections =
      before?.values.eventSelections.filter(
        ({ eventId }) => !state.rsvpEventIds.has(eventId),
      ) ?? [];
    const desired: RsvpHistoryValues = dietaryOnly
      ? {
          ...before!.values,
          dietaryNotes: normalizeDietaryNotes(command.dietaryNotes),
        }
      : {
          status,
          ...(accepted?.partyMode ? { partyMode: accepted.partyMode } : {}),
          attendees:
            accepted?.attendees.map((item) => ({ ...item, name: "" })) ?? [],
          eventSelections: [
            ...(accepted?.eventSelections.map((item) => ({
              ...item,
              name: "",
            })) ?? []),
            ...keptSelections,
          ],
          dietaryNotes: accepted?.dietaryNotes ?? null,
          ...(guestSelfServiceDisabled
            ? { guestSelfServiceDisabled: true as const }
            : {}),
          submittedByAdminUserId: attribution?.submittedByAdminUserId ?? null,
          overrideReason: attribution?.adminOverrideReason ?? null,
        };
    // Older callers and Admin do not supply a guest's mode. Preserve it on
    // unchanged attendance, and clear it when those callers replace attendance.
    if (
      accepted &&
      !accepted.partyMode &&
      before?.values.partyMode &&
      sameRsvpAttendance(before.values, desired)
    ) {
      desired.partyMode = before.values.partyMode;
      accepted.partyMode = before.values.partyMode;
    }
    // Stale versions and closed deadlines are rejected before no-op detection.
    if (before && sameRsvpValues(before.values, desired)) {
      const current = await readPublicRsvpState(tx, invitation.id);
      if (!current.rsvp)
        throw new Error("RSVP disappeared inside its locked transaction.");
      return { ...current, rsvp: current.rsvp, rsvpId: before.id };
    }
    if (dietaryOnly) {
      await tx.rSVP.update({
        where: { id: before!.id },
        data: {
          dietaryNotes: desired.dietaryNotes,
          lastUpdatedAt: mutationTime,
          version: { increment: 1 },
        },
      });
    }
    const result = dietaryOnly
      ? null
      : accepted
        ? await this.applyAcceptedMutation(
            tx,
            invitation.id,
            state,
            accepted,
            mutationTime,
            policy.attributionPolicy,
            guestSelfServiceDisabled,
          )
        : await this.applyDeclinedMutation(
            tx,
            invitation.id,
            state,
            mutationTime,
            policy.attributionPolicy,
          );
    const after = await readRsvpHistoryValues(tx, invitation.id);
    if (!after) throw new Error("RSVP mutation did not persist.");
    // A dietary revision must not endorse a raw mode left by a legacy writer.
    if (dietaryOnly && !desired.partyMode) delete after.values.partyMode;
    const actor = attribution
      ? await tx.adminUser.findUniqueOrThrow({
          where: { id: attribution.submittedByAdminUserId },
          select: { role: true },
        })
      : null;
    const changes = rsvpHistoryDiff(before?.values ?? null, after.values);
    await tx.rsvpChangeEvent.create({
      data: {
        rsvpId: after.id,
        invitationId: invitation.id,
        revision: after.version,
        action: attribution
          ? policy.attributionPolicy.mode === "ADMIN" &&
            policy.attributionPolicy.onSiteVerification
            ? "ON_SITE_RSVP"
            : policy.attributionPolicy.mode === "ADMIN" &&
                policy.attributionPolicy.excelImport
              ? "EXCEL_IMPORT"
              : "OWNER_OVERRIDE"
          : !before ||
              (before.values.status === RSVPStatus.PENDING &&
                before.submittedAt === null)
            ? "INITIAL_SUBMISSION"
            : "GUEST_UPDATE",
        actorCategory: attribution ? "ADMIN" : "GUEST_LINK",
        actorRole: actor?.role ?? null,
        actorAdminUserId: attribution?.submittedByAdminUserId ?? null,
        previousValues: before?.values,
        updatedValues: after.values,
        changes,
        overrideReason: attribution?.adminOverrideReason ?? null,
        verificationMethod:
          policy.attributionPolicy.mode === "ADMIN"
            ? (policy.attributionPolicy.onSiteVerification ?? null)
            : null,
      },
    });
    if (result) return result;
    const current = await readPublicRsvpState(tx, invitation.id);
    if (!current.rsvp)
      throw new Error("RSVP disappeared inside its locked transaction.");
    return { ...current, rsvp: current.rsvp, rsvpId: after.id };
  }

  private async applyAcceptedMutation(
    tx: Prisma.TransactionClient,
    invitationId: string,
    state: InvitationMutationState,
    accepted: AcceptedValidation,
    mutationTime: Date,
    attributionPolicy: RsvpAttributionPolicy,
    guestSelfServiceDisabled: boolean,
  ): Promise<RsvpLifecycleMutationResult> {
    const rsvp = await this.createOrUpdateRsvp(tx, {
      attributionPolicy,
      dietaryNotes: accepted.dietaryNotes,
      guestSelfServiceDisabled,
      publicPartyMode: accepted.partyMode ?? null,
      invitationId,
      mutationTime,
      state,
      status: RSVPStatus.ACCEPTED,
    });

    await Promise.all([
      tx.rSVPEventSelection.deleteMany({
        where: { rsvpId: rsvp.id, eventId: { in: [...state.rsvpEventIds] } },
      }),
      tx.rSVPAttendee.deleteMany({ where: { rsvpId: rsvp.id } }),
    ]);

    if (accepted.eventSelections.length > 0) {
      await tx.rSVPEventSelection.createMany({
        data: accepted.eventSelections.map((selection) => ({
          attending: selection.attending,
          eventId: selection.eventId,
          expectedAttendeeCount: selection.expectedAttendeeCount,
          rsvpId: rsvp.id,
        })),
      });
    }

    if (accepted.attendees.length > 0) {
      await tx.rSVPAttendee.createMany({
        data: accepted.attendees.map((attendee) => ({
          attendeeType: attendee.type,
          inviteeId: attendee.inviteeId,
          quantity: attendee.quantity,
          rsvpId: rsvp.id,
        })),
      });
    }

    return {
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: accepted.attendeeQuantityTotal,
        attendees: accepted.attendees,
        dietaryNotes: accepted.dietaryNotes,
        ...(accepted.partyMode ? { partyMode: accepted.partyMode } : {}),
        eventSelections: accepted.eventSelections,
        status: RSVPStatus.ACCEPTED,
        version: rsvp.version,
      },
      rsvpId: rsvp.id,
    };
  }

  private async applyDeclinedMutation(
    tx: Prisma.TransactionClient,
    invitationId: string,
    state: InvitationMutationState,
    mutationTime: Date,
    attributionPolicy: RsvpAttributionPolicy,
  ): Promise<RsvpLifecycleMutationResult> {
    const rsvp = await this.createOrUpdateRsvp(tx, {
      attributionPolicy,
      dietaryNotes: null,
      guestSelfServiceDisabled: false,
      invitationId,
      mutationTime,
      state,
      status: RSVPStatus.DECLINED,
    });

    await Promise.all([
      tx.rSVPEventSelection.deleteMany({
        where: { rsvpId: rsvp.id, eventId: { in: [...state.rsvpEventIds] } },
      }),
      tx.rSVPAttendee.deleteMany({ where: { rsvpId: rsvp.id } }),
    ]);

    return {
      checkinPass: null,
      rsvp: {
        attendeeQuantityTotal: 0,
        attendees: [],
        dietaryNotes: null,
        eventSelections: [],
        status: RSVPStatus.DECLINED,
        version: rsvp.version,
      },
      rsvpId: rsvp.id,
    };
  }

  private async createOrUpdateRsvp(
    tx: Prisma.TransactionClient,
    input: {
      dietaryNotes: string | null;
      guestSelfServiceDisabled: boolean;
      publicPartyMode?: RSVPPublicPartyMode | null;
      invitationId: string;
      mutationTime: Date;
      state: InvitationMutationState;
      status: PublicRsvpMutationStatus;
      attributionPolicy: RsvpAttributionPolicy;
    },
  ): Promise<{ id: string; version: number }> {
    const adminAttributionData =
      input.attributionPolicy.mode === "PUBLIC"
        ? {
            adminOverrideReason: null,
            submittedByAdminUserId: null,
          }
        : {
            adminOverrideReason:
              input.attributionPolicy.attribution.adminOverrideReason,
            submittedByAdminUserId:
              input.attributionPolicy.attribution.submittedByAdminUserId,
          };

    if (input.state.rsvp === null) {
      return tx.rSVP.create({
        data: {
          ...adminAttributionData,
          dietaryNotes: input.dietaryNotes,
          guestSelfServiceDisabled: input.guestSelfServiceDisabled,
          publicPartyMode: input.publicPartyMode ?? null,
          invitationId: input.invitationId,
          lastUpdatedAt: input.mutationTime,
          status: input.status,
          submittedAt: input.mutationTime,
          version: 1,
        },
        select: {
          id: true,
          version: true,
        },
      });
    }

    return tx.rSVP.update({
      data: {
        ...adminAttributionData,
        dietaryNotes: input.dietaryNotes,
        guestSelfServiceDisabled: input.guestSelfServiceDisabled,
        publicPartyMode: input.publicPartyMode ?? null,
        lastUpdatedAt: input.mutationTime,
        status: input.status,
        version: input.state.rsvp.version + 1,
      },
      where: {
        id: input.state.rsvp.id,
      },
      select: {
        id: true,
        version: true,
      },
    });
  }
}
