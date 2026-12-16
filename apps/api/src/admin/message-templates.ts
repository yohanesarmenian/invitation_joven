import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { notFound, validationError } from "../auth/auth-errors.js";
import { PrismaService } from "../database/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { InvitationSide } from "../generated/prisma/client.js";
import { DEFAULT_MESSAGE_TEMPLATE } from "./admin-message-template.controller.js";
import { type AdminActor, recordAdminActivity } from "./admin-activity.js";
import {
  MAX_MESSAGE_TEMPLATE_BODY_LENGTH,
  MAX_MESSAGE_TEMPLATE_NAME_LENGTH,
  type MessageTemplateItemDto,
  type MessageTemplateLibraryDto,
  type MessageTemplateSideDefaultsDto,
  type UpdateMessageTemplateResponseDto,
} from "./dto/message-templates.dto.js";
import { lockMessageTemplates } from "./household-lock.js";

export const MAX_MESSAGE_TEMPLATES = 200;

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const sides = Object.values(InvitationSide);
const sideLabels: Record<InvitationSide, string> = {
  BRIDE: "Wanita",
  GROOM: "Pria",
  SHARED: "Bersama",
};

/** The one compatibility rule: a sideless template or invitation fits anything. */
export function compatible(
  templateSide: InvitationSide | null,
  invitationSide: InvitationSide | null,
): boolean {
  return (
    templateSide === null ||
    invitationSide === null ||
    templateSide === invitationSide
  );
}

/** Collapses whitespace first so "Kerabat  Mama" and "kerabat mama" are one name. */
export function messageTemplateNameKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("id-ID");
}

export function messageTemplateConflict(code: string, message: string): never {
  throw new ConflictException({ code, details: null, message });
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function parseInvitationSide(value: unknown): InvitationSide {
  if (typeof value !== "string" || !sides.includes(value as InvitationSide)) {
    validationError();
  }
  return value as InvitationSide;
}

function parseNullableSide(value: unknown): InvitationSide | null {
  return value === null ? null : parseInvitationSide(value);
}

function parseName(value: unknown): string {
  if (typeof value !== "string") validationError();
  const name = value.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (
    name.length === 0 ||
    name.length > MAX_MESSAGE_TEMPLATE_NAME_LENGTH ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(name)
  ) {
    validationError();
  }
  return name;
}

function parseBody(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > MAX_MESSAGE_TEMPLATE_BODY_LENGTH ||
    value.includes("\0") // Postgres text rejects NUL; keep it a 400.
  ) {
    validationError();
  }
  return value;
}

function parseVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    validationError();
  }
  return value;
}

function plainObject(value: unknown, allowed: readonly string[]) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    validationError();
  }
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    validationError();
  }
  return body;
}

export type MessageTemplateRef = {
  archivedAt: Date | null;
  id: string;
  name: string;
  nameKey: string;
  side: InvitationSide | null;
};

const refSelect = {
  archivedAt: true,
  id: true,
  name: true,
  nameKey: true,
  side: true,
} as const;

export type MessageTemplateCatalog = {
  byId: ReadonlyMap<string, MessageTemplateRef>;
  byKey: ReadonlyMap<string, MessageTemplateRef>;
  sideDefaults: ReadonlyMap<InvitationSide, string>;
};

export async function loadMessageTemplateCatalog(
  db: Prisma.TransactionClient,
): Promise<MessageTemplateCatalog> {
  const [templates, defaults] = await Promise.all([
    db.messageTemplate.findMany({ select: refSelect }),
    db.messageTemplateSideDefault.findMany(),
  ]);
  return {
    byId: new Map(templates.map((template) => [template.id, template])),
    byKey: new Map(templates.map((template) => [template.nameKey, template])),
    sideDefaults: new Map(
      defaults.map((row) => [row.side, row.messageTemplateId]),
    ),
  };
}

/**
 * Loads a template for an assignment and enforces the assignment rules:
 * 404 when missing, 409 when archived or incompatible with any of `sides`.
 * Callers hold lockMessageTemplates(tx, "assign").
 */
export async function assignableMessageTemplate(
  tx: Prisma.TransactionClient,
  id: string,
  invitationSides: readonly (InvitationSide | null)[],
): Promise<MessageTemplateRef> {
  const template = await tx.messageTemplate.findUnique({
    select: refSelect,
    where: { id },
  });
  if (template === null) notFound();
  if (template.archivedAt !== null) {
    messageTemplateConflict(
      "MESSAGE_TEMPLATE_ARCHIVED",
      "Message template is archived.",
    );
  }
  if (invitationSides.some((side) => !compatible(template.side, side))) {
    messageTemplateConflict(
      "MESSAGE_TEMPLATE_INCOMPATIBLE",
      "Message template does not fit the invitation side.",
    );
  }
  return template;
}

export type ImportTemplateSource =
  "ROW" | "MAPPING" | "IMPORT_DEFAULT" | "SIDE_DEFAULT";

export type ImportTemplateErrorReason =
  "NOT_FOUND" | "RENAMED" | "AMBIGUOUS" | "ARCHIVED" | "INCOMPATIBLE";

export type ImportTemplateResolution =
  | { source: ImportTemplateSource; template: MessageTemplateRef }
  | { source: "MAPPING" | null; template: null }
  | {
      error: {
        message: string;
        reason: ImportTemplateErrorReason;
        suggestion?: { id: string; name: string };
      };
    };

export type ImportTemplateContext = {
  /** nameKey -> id, read from the workbook's hidden "Pilihan templat" sheet. */
  bindings: ReadonlyMap<string, string>;
  catalog: MessageTemplateCatalog;
  importDefault: MessageTemplateRef | null;
  /** nameKey of the raw row value -> chosen id, or null for "leave unassigned". */
  mappings: ReadonlyMap<string, string | null>;
};

/**
 * Template precedence for one imported household:
 * row name (or its mapping) -> import default -> side default -> unassigned.
 * A row name that does not resolve is an error and never falls through.
 */
export function resolveImportTemplate(
  context: ImportTemplateContext,
  rawName: string | undefined,
  side: InvitationSide | null,
): ImportTemplateResolution {
  const { catalog } = context;
  const name = rawName?.trim();

  if (name) {
    const key = messageTemplateNameKey(name);
    const quoted = `Template "${name}"`;
    const check = (
      template: MessageTemplateRef,
      source: "ROW" | "MAPPING",
    ): ImportTemplateResolution => {
      // A mapped name points at another template: name that one, not the file's text.
      const label =
        source === "MAPPING" ? `Template "${template.name}"` : quoted;
      if (template.archivedAt !== null) {
        return {
          error: { message: `${label} diarsipkan.`, reason: "ARCHIVED" },
        };
      }
      if (!compatible(template.side, side)) {
        return {
          error: {
            message: `${label} khusus pihak ${sideLabels[template.side!]}, sedangkan undangan ini pihak ${sideLabels[side!]}.`,
            reason: "INCOMPATIBLE",
          },
        };
      }
      return { source, template };
    };

    if (context.mappings.has(key)) {
      const mappedId = context.mappings.get(key)!;
      if (mappedId === null) return { source: "MAPPING", template: null };
      return check(catalog.byId.get(mappedId)!, "MAPPING");
    }

    const found = catalog.byKey.get(key);
    const boundId = context.bindings.get(key);
    if (boundId !== undefined && found?.id !== boundId) {
      if (found !== undefined) {
        return {
          error: {
            message: `${quoted} kini merujuk ke template yang berbeda dari saat file diunduh.`,
            reason: "AMBIGUOUS",
          },
        };
      }
      const renamed = catalog.byId.get(boundId);
      if (renamed !== undefined) {
        return {
          error: {
            message: `${quoted} telah diganti namanya menjadi "${renamed.name}".`,
            reason: "RENAMED",
            suggestion: { id: renamed.id, name: renamed.name },
          },
        };
      }
    }
    if (found === undefined) {
      return {
        error: { message: `${quoted} tidak ditemukan.`, reason: "NOT_FOUND" },
      };
    }
    return check(found, "ROW");
  }

  if (
    context.importDefault !== null &&
    compatible(context.importDefault.side, side)
  ) {
    return { source: "IMPORT_DEFAULT", template: context.importDefault };
  }

  const sideDefaultId =
    side === null ? undefined : catalog.sideDefaults.get(side);
  if (sideDefaultId !== undefined) {
    return {
      source: "SIDE_DEFAULT",
      template: catalog.byId.get(sideDefaultId)!,
    };
  }

  return { source: null, template: null };
}

type TemplateRow = {
  archivedAt: Date | null;
  body: string;
  createdAt: Date;
  id: string;
  name: string;
  side: InvitationSide | null;
  updatedAt: Date;
  version: number;
};

@Injectable()
export class MessageTemplateService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(): Promise<MessageTemplateLibraryDto> {
    const [general, templates, counts, defaults] = await Promise.all([
      this.prisma.invitationMessageTemplate.findUnique({ where: { id: 1 } }),
      this.prisma.messageTemplate.findMany({
        orderBy: [{ nameKey: "asc" }, { id: "asc" }],
      }),
      this.assignedCounts(this.prisma),
      this.prisma.messageTemplateSideDefault.findMany(),
    ]);
    return {
      general: { template: general?.template ?? DEFAULT_MESSAGE_TEMPLATE },
      sideDefaults: sideDefaultsDto(defaults),
      templates: templates.map((template) =>
        mapTemplate(template, counts, defaults),
      ),
    };
  }

  async create(
    body: unknown,
    actor: AdminActor,
  ): Promise<MessageTemplateItemDto> {
    const input = plainObject(body, ["body", "name", "side"]);
    const name = parseName(input.name);
    const side =
      input.side === undefined ? null : parseNullableSide(input.side);
    const text = parseBody(input.body);

    return this.prisma.$transaction(async (tx) => {
      await lockMessageTemplates(tx, "edit");
      if ((await tx.messageTemplate.count()) >= MAX_MESSAGE_TEMPLATES) {
        messageTemplateConflict(
          "MESSAGE_TEMPLATE_LIMIT",
          `At most ${MAX_MESSAGE_TEMPLATES} message templates are allowed.`,
        );
      }
      await this.assertNameFree(tx, name, null);
      const created = await tx.messageTemplate.create({
        data: { body: text, name, nameKey: messageTemplateNameKey(name), side },
      });
      await recordAdminActivity(tx, actor, {
        action: "MESSAGE_TEMPLATE_CREATED",
        messageTemplateId: created.id,
      });
      return mapTemplate(created, new Map(), []);
    });
  }

  async update(
    id: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<UpdateMessageTemplateResponseDto> {
    if (!isUuid(id)) validationError();
    const input = plainObject(body, [
      "archived",
      "body",
      "expectedVersion",
      "name",
      "side",
    ]);
    const expectedVersion = parseVersion(input.expectedVersion);
    const edits: {
      body?: string;
      name?: string;
      side?: InvitationSide | null;
    } = {};
    if (input.name !== undefined) edits.name = parseName(input.name);
    if (input.side !== undefined) edits.side = parseNullableSide(input.side);
    if (input.body !== undefined) edits.body = parseBody(input.body);
    if (input.archived !== undefined && typeof input.archived !== "boolean") {
      validationError();
    }
    const archived = input.archived as boolean | undefined;
    if (Object.keys(edits).length === 0 && archived === undefined) {
      validationError();
    }

    return this.prisma.$transaction(async (tx) => {
      await lockMessageTemplates(tx, "edit");
      const current = await tx.messageTemplate.findUnique({ where: { id } });
      if (current === null) notFound();
      if (current.version !== expectedVersion) {
        messageTemplateConflict(
          "MESSAGE_TEMPLATE_CHANGED",
          "Message template has changed.",
        );
      }
      if (current.archivedAt !== null && Object.keys(edits).length > 0) {
        messageTemplateConflict(
          "MESSAGE_TEMPLATE_ARCHIVED",
          "Restore the message template before editing it.",
        );
      }

      const changedFields = (["body", "name", "side"] as const).filter(
        (field) =>
          edits[field] !== undefined && edits[field] !== current[field],
      );
      if (
        edits.name !== undefined &&
        messageTemplateNameKey(edits.name) !== current.nameKey
      ) {
        await this.assertNameFree(tx, edits.name, id);
      }
      if (changedFields.includes("side") && edits.side !== null) {
        await this.assertSideFree(tx, id, edits.side!);
      }
      const archiveChange =
        archived === undefined || archived === (current.archivedAt !== null)
          ? null
          : archived
            ? ("MESSAGE_TEMPLATE_ARCHIVED" as const)
            : ("MESSAGE_TEMPLATE_RESTORED" as const);

      let clearedDefaultSides: InvitationSide[] = [];
      let saved: TemplateRow = current;
      if (changedFields.length > 0 || archiveChange !== null) {
        if (archiveChange === "MESSAGE_TEMPLATE_ARCHIVED") {
          const cleared = await tx.messageTemplateSideDefault.findMany({
            where: { messageTemplateId: id },
          });
          clearedDefaultSides = cleared.map((row) => row.side).sort();
          await tx.messageTemplateSideDefault.deleteMany({
            where: { messageTemplateId: id },
          });
        }
        saved = await tx.messageTemplate.update({
          data: {
            ...Object.fromEntries(
              changedFields.map((field) => [field, edits[field]]),
            ),
            ...(edits.name !== undefined && changedFields.includes("name")
              ? { nameKey: messageTemplateNameKey(edits.name) }
              : {}),
            ...(archiveChange === null
              ? {}
              : {
                  archivedAt:
                    archiveChange === "MESSAGE_TEMPLATE_ARCHIVED"
                      ? new Date()
                      : null,
                }),
            version: { increment: 1 },
          },
          where: { id },
        });
        if (changedFields.length > 0) {
          await recordAdminActivity(tx, actor, {
            action: "MESSAGE_TEMPLATE_UPDATED",
            changedFields: [...changedFields],
            messageTemplateId: id,
          });
        }
        if (archiveChange !== null) {
          await recordAdminActivity(tx, actor, {
            action: archiveChange,
            changedFields:
              clearedDefaultSides.length > 0 ? ["sideDefault"] : [],
            messageTemplateId: id,
          });
        }
      }

      const [counts, defaults] = await Promise.all([
        this.assignedCounts(tx, id),
        tx.messageTemplateSideDefault.findMany({
          where: { messageTemplateId: id },
        }),
      ]);
      return { ...mapTemplate(saved, counts, defaults), clearedDefaultSides };
    });
  }

  /**
   * Permanently deletes an archived template nothing uses. Never detaches invitations or defaults:
   * any reference blocks the delete. The edit lock excludes assignment, edits and default changes.
   */
  async remove(id: string, body: unknown, actor: AdminActor): Promise<void> {
    if (!isUuid(id)) validationError();
    const expectedVersion = parseVersion(
      plainObject(body, ["expectedVersion"]).expectedVersion,
    );

    await this.prisma.$transaction(async (tx) => {
      await lockMessageTemplates(tx, "edit");
      const current = await tx.messageTemplate.findUnique({ where: { id } });
      if (current === null) notFound();
      if (current.version !== expectedVersion) {
        messageTemplateConflict(
          "MESSAGE_TEMPLATE_CHANGED",
          "Message template has changed.",
        );
      }
      if (current.archivedAt === null) {
        messageTemplateConflict(
          "MESSAGE_TEMPLATE_NOT_ARCHIVED",
          "Archive the message template before deleting it.",
        );
      }
      // Archived invitations count too: their assignment would otherwise vanish.
      const assignedCount = await tx.invitation.count({
        where: { messageTemplateId: id },
      });
      const defaultSides = (
        await tx.messageTemplateSideDefault.findMany({
          select: { side: true },
          where: { messageTemplateId: id },
        })
      )
        .map((row) => row.side)
        .sort();
      if (assignedCount > 0 || defaultSides.length > 0) {
        throw new ConflictException({
          code: "MESSAGE_TEMPLATE_IN_USE",
          details: { assignedCount, defaultSides },
          message: "Invitations or side defaults still use this template.",
        });
      }
      await tx.messageTemplate.delete({ where: { id } });
      await recordAdminActivity(tx, actor, {
        action: "MESSAGE_TEMPLATE_DELETED",
        messageTemplateId: id,
        messageTemplateName: current.name,
      });
    });
  }

  async setSideDefault(
    rawSide: string,
    body: unknown,
    actor: AdminActor,
  ): Promise<MessageTemplateSideDefaultsDto> {
    const side = parseInvitationSide(rawSide);
    const input = plainObject(body, ["messageTemplateId"]);
    if (input.messageTemplateId !== null && !isUuid(input.messageTemplateId)) {
      validationError();
    }
    const templateId = input.messageTemplateId?.toLowerCase() ?? null;

    return this.prisma.$transaction(async (tx) => {
      await lockMessageTemplates(tx, "edit");
      if (templateId !== null) {
        await assignableMessageTemplate(tx, templateId, [side]);
      }
      const previous = await tx.messageTemplateSideDefault.findUnique({
        where: { side },
      });
      const previousId = previous?.messageTemplateId ?? null;
      if (previousId !== templateId) {
        if (templateId === null) {
          await tx.messageTemplateSideDefault.delete({ where: { side } });
        } else {
          await tx.messageTemplateSideDefault.upsert({
            create: { messageTemplateId: templateId, side },
            update: { messageTemplateId: templateId },
            where: { side },
          });
        }
        for (const changedId of [previousId, templateId]) {
          if (changedId === null) continue;
          await recordAdminActivity(tx, actor, {
            action: "MESSAGE_TEMPLATE_UPDATED",
            changedFields: ["sideDefault"],
            messageTemplateId: changedId,
          });
        }
      }
      return sideDefaultsDto(await tx.messageTemplateSideDefault.findMany());
    });
  }

  private async assertNameFree(
    tx: Prisma.TransactionClient,
    name: string,
    selfId: string | null,
  ): Promise<void> {
    const owner = await tx.messageTemplate.findUnique({
      select: { id: true },
      where: { nameKey: messageTemplateNameKey(name) },
    });
    if (owner !== null && owner.id !== selfId) {
      messageTemplateConflict(
        "MESSAGE_TEMPLATE_NAME_TAKEN",
        "Another message template already uses this name.",
      );
    }
  }

  /** A side change must keep every assignment and side default compatible. */
  private async assertSideFree(
    tx: Prisma.TransactionClient,
    id: string,
    side: InvitationSide,
  ): Promise<void> {
    const [assigned, defaulted] = await Promise.all([
      tx.invitation.count({
        where: {
          messageTemplateId: id,
          side: { not: side },
        },
      }),
      tx.messageTemplateSideDefault.count({
        where: { messageTemplateId: id, side: { not: side } },
      }),
    ]);
    if (assigned > 0 || defaulted > 0) {
      messageTemplateConflict(
        "MESSAGE_TEMPLATE_SIDE_IN_USE",
        "Invitations or side defaults of another side use this template.",
      );
    }
  }

  private async assignedCounts(
    db: Prisma.TransactionClient,
    id?: string,
  ): Promise<Map<string, number>> {
    const groups = await db.invitation.groupBy({
      _count: { _all: true },
      by: ["messageTemplateId"],
      where: { messageTemplateId: id ?? { not: null } },
    });
    return new Map(
      groups.map((group) => [group.messageTemplateId!, group._count._all]),
    );
  }
}

function sideDefaultsDto(
  defaults: readonly { messageTemplateId: string; side: InvitationSide }[],
): MessageTemplateSideDefaultsDto {
  const bySide = new Map(
    defaults.map((row) => [row.side, row.messageTemplateId]),
  );
  return {
    BRIDE: bySide.get("BRIDE") ?? null,
    GROOM: bySide.get("GROOM") ?? null,
    SHARED: bySide.get("SHARED") ?? null,
  };
}

function mapTemplate(
  template: TemplateRow,
  counts: ReadonlyMap<string, number>,
  defaults: readonly { messageTemplateId: string; side: InvitationSide }[],
): MessageTemplateItemDto {
  return {
    archivedAt: template.archivedAt?.toISOString() ?? null,
    assignedCount: counts.get(template.id) ?? 0,
    body: template.body,
    createdAt: template.createdAt.toISOString(),
    id: template.id,
    isDefaultFor: defaults
      .filter((row) => row.messageTemplateId === template.id)
      .map((row) => row.side)
      .sort(),
    name: template.name,
    side: template.side,
    updatedAt: template.updatedAt.toISOString(),
    version: template.version,
  };
}
