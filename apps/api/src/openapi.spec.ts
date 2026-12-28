import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminModule } from "./admin/admin.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CheckinModule } from "./checkin/checkin.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { ImportsModule } from "./imports/imports.module.js";
import { MessagesModule } from "./messages/messages.module.js";
import { createOpenApiDocument } from "./openapi.js";
import { ReportsModule } from "./reports/reports.module.js";
import { EventContentModule } from "./event-content/event-content.module.js";

@Module({
  imports: [
    AuthModule,
    AdminModule,
    CheckinModule,
    ImportsModule,
    InvitationsModule,
    MessagesModule,
    ReportsModule,
    EventContentModule,
  ],
})
class OpenApiTestModule {}

const PUBLIC_LINK_SCHEMA = {
  maxLength: 64,
  minLength: 9,
  pattern:
    "^(?:(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?[1-9][0-9]{0,8}[0-9a-z]{8}|[A-Za-z0-9_-]{43})$",
  type: "string",
};

describe("OpenAPI contract", () => {
  it("documents one guest-link segment schema on every public invitation route", () => {
    const document = createOpenApiDocument(app);
    const params = Object.entries(document.paths)
      .filter(([path]) =>
        path.startsWith("/api/public/invitations/{publicCredential}"),
      )
      .flatMap(([, item]) =>
        Object.values(
          item as Record<
            string,
            { parameters?: Array<{ name?: string; schema?: unknown }> }
          >,
        ).flatMap((operation) => operation.parameters ?? []),
      )
      .filter((param) => param.name === "publicCredential");
    expect(params.length).toBeGreaterThan(0);
    for (const param of params) {
      expect(param.schema).toEqual(PUBLIC_LINK_SCHEMA);
    }
    const pattern = new RegExp(PUBLIC_LINK_SCHEMA.pattern);
    expect(pattern.test("yohanes-armenian-putra-42k3f9xq2m")).toBe(true);
    expect(pattern.test("A".repeat(43))).toBe(true);
    expect(pattern.test("Yohanes-42k3f9xq2m")).toBe(false);
  });

  it("documents invitation-scoped wish reads and revision-checked writes", () => {
    const path =
      createOpenApiDocument(app).paths[
        "/api/public/invitations/{publicCredential}/wishes"
      ];
    expect(path?.get?.responses).toHaveProperty("200");
    expect(path?.put?.responses).toHaveProperty("200");
    expect(path?.put?.responses).toHaveProperty("409");
    expect(path?.put?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          in: "path",
          name: "publicCredential",
          required: true,
        }),
      ]),
    );
    expect(path?.delete).toBeUndefined();
  });

  it("documents OWNER event creation, versioned edits and guarded deletion", () => {
    const document = createOpenApiDocument(app);
    const list = document.paths["/api/admin/event-management"];
    const item = document.paths["/api/admin/event-management/{eventId}"];
    expect(list?.get?.responses).toHaveProperty("200");
    expect(list?.post?.requestBody).toHaveProperty(
      "content.application/json.schema.$ref",
      "#/components/schemas/EventFieldsDto",
    );
    expect(item?.put?.requestBody).toHaveProperty(
      "content.application/json.schema.$ref",
      "#/components/schemas/SaveEventDto",
    );
    for (const resource of [
      item,
      document.paths["/api/admin/invitations/{invitationId}"],
    ]) {
      for (const status of ["204", "400", "401", "403", "404", "409"])
        expect(resource?.delete?.responses).toHaveProperty(status);
    }
    expect(document.components?.schemas?.SaveEventDto).toHaveProperty(
      "properties.expectedVersion.minimum",
      1,
    );
    expect(document.components?.schemas?.ManagedEventDto).toHaveProperty(
      "properties.usage",
    );
    expect(document.components?.schemas?.ManagedEventDto).not.toHaveProperty(
      "properties.overview",
    );
    expect(document.components?.schemas?.ManagedEventsDto).toHaveProperty(
      "properties.items.items.$ref",
      "#/components/schemas/ManagedEventOverviewDto",
    );
    expect(document.components?.schemas?.EventMaterialState).toHaveProperty(
      "enum",
      ["missing", "draft", "published", "changed", "unavailable"],
    );
  });
  it("documents typed OWNER content, multipart upload and public credential-bound media contracts", () => {
    const document = createOpenApiDocument(app);
    for (const [path, method] of [
      ["/api/admin/event-content/{eventId}", "get"],
      ["/api/admin/event-content/{eventId}", "put"],
      ["/api/admin/event-content/{eventId}/publish", "post"],
      ["/api/admin/event-content/{eventId}/hide", "post"],
      ["/api/admin/event-content/{eventId}/assets", "post"],
      ["/api/admin/event-content/{eventId}/assets/{assetId}", "delete"],
      ["/api/admin/event-content/{eventId}/assets/{assetId}", "get"],
      ["/api/public/invitations/{publicCredential}/venue-content", "get"],
      [
        "/api/public/invitations/{publicCredential}/venue-assets/{assetId}",
        "get",
      ],
    ] as const) {
      const operation = document.paths[path]?.[method];
      expect(operation).toBeDefined();
      expect(operation?.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ in: "path", required: true }),
        ]),
      );
    }
    const upload =
      document.paths["/api/admin/event-content/{eventId}/assets"]?.post;
    expect(upload?.requestBody).toHaveProperty("content.multipart/form-data");
    const adminState = document.components?.schemas?.AdminEventContentDto;
    expect(adminState).toHaveProperty("properties.version");
    expect(adminState).toHaveProperty(
      "properties.eventIsActive.type",
      "boolean",
    );
    expect(adminState).toHaveProperty(
      "required",
      expect.arrayContaining(["eventIsActive"]),
    );
    expect(
      document.components?.schemas?.PublicEventContentItemDto,
    ).not.toHaveProperty("properties.eventIsActive");
  });
  let app: NestFastifyApplication;

  beforeAll(async () => {
    process.env.CREDENTIAL_SECRET ??=
      "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    app = await NestFactory.create<NestFastifyApplication>(
      OpenApiTestModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("documents the locked public invitation and RSVP contracts", () => {
    const document = createOpenApiDocument(app);
    const publicInvitationPath =
      document.paths["/api/public/invitations/{publicCredential}"];
    const getOperation = publicInvitationPath?.get;
    const publicRsvpPath =
      document.paths["/api/public/invitations/{publicCredential}/rsvp"];
    const getRsvpOperation = publicRsvpPath?.get;
    const putRsvpOperation = publicRsvpPath?.put;
    expect(publicRsvpPath?.patch).toMatchObject({
      requestBody: {
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/EditPublicRsvpDietaryRequestDto",
            },
          },
        },
      },
      responses: expect.objectContaining({
        "200": expect.any(Object),
        "409": expect.any(Object),
      }),
    });
    const publicGuestMessagePath =
      document.paths["/api/public/invitations/{publicCredential}/messages"];
    const postMessageOperation = publicGuestMessagePath?.post;
    const adminLoginPath = document.paths["/api/admin/auth/login"];
    const adminMePath = document.paths["/api/admin/auth/me"];
    const adminLogoutPath = document.paths["/api/admin/auth/logout"];
    const adminChangePasswordPath =
      document.paths["/api/admin/auth/change-password"];
    const adminStaffPath = document.paths["/api/admin/staff"];
    const adminStaffMemberPath = document.paths["/api/admin/staff/{staffId}"];
    const adminStaffResetPath =
      document.paths["/api/admin/staff/{staffId}/reset-password"];
    const adminStaffRolesPath =
      document.paths["/api/admin/staff/{staffId}/roles"];
    const adminDashboardPath = document.paths["/api/admin/dashboard"];
    const adminEventsPath = document.paths["/api/admin/events"];
    const adminInvitationsPath = document.paths["/api/admin/invitations"];
    const invitationFilters = adminInvitationsPath?.get?.parameters ?? [];
    expect(
      invitationFilters.filter(
        (parameter) => "name" in parameter && parameter.name === "eligibility",
      ),
    ).toEqual([
      {
        in: "query",
        name: "eligibility",
        required: false,
        schema: {
          type: "string",
          enum: ["includes", "exact", "none", "legacy"],
        },
      },
    ]);
    expect(
      invitationFilters.filter(
        (parameter) => "name" in parameter && parameter.name === "opening",
      ),
    ).toEqual([
      {
        in: "query",
        name: "opening",
        required: false,
        schema: { type: "string", enum: ["opened", "unopened"] },
      },
    ]);
    const adminInvitationDetailPath =
      document.paths["/api/admin/invitations/{invitationId}"];
    const adminInvitationPublicUrlPath =
      document.paths["/api/admin/invitations/{invitationId}/public-url"];
    const adminInvitationArchivePath =
      document.paths["/api/admin/invitations/{invitationId}/archive"];
    const adminInvitationRegenerateTokenPath =
      document.paths["/api/admin/invitations/{invitationId}/regenerate-token"];
    const adminInviteePath = document.paths["/api/admin/invitees/{inviteeId}"];
    const adminInvitationEventsPath =
      document.paths["/api/admin/invitations/{invitationId}/events"];
    const adminRsvpsPath = document.paths["/api/admin/rsvps"];
    const adminRsvpDetailPath = document.paths["/api/admin/rsvps/{rsvpId}"];
    const adminInvitationRsvpPath =
      document.paths["/api/admin/invitations/{invitationId}/rsvp"];
    const adminMessagesPath = document.paths["/api/admin/messages"];
    const adminInvitationMessagesPath =
      document.paths["/api/admin/invitations/{invitationId}/messages"];
    const adminMessagePath = document.paths["/api/admin/messages/{messageId}"];
    const adminGuestImportValidatePath =
      document.paths["/api/admin/imports/guest/validate"];
    const adminGuestImportCommitPath =
      document.paths["/api/admin/imports/guest/commit"];
    const adminCheckinEventsPath = document.paths["/api/admin/checkin/events"];
    const adminCheckinValidatePath =
      document.paths["/api/admin/checkin/validate"];
    const adminCheckinConfirmPath =
      document.paths["/api/admin/checkin/confirm"];
    const adminCheckinSearchPath = document.paths["/api/admin/checkin/search"];
    const adminCheckinManualConfirmPath =
      document.paths["/api/admin/checkin/manual-confirm"];
    const adminCheckinManualStatusPath =
      document.paths["/api/admin/checkin/manual-status"];
    const schemas = document.components?.schemas ?? {};

    for (const operation of [
      adminStaffMemberPath?.patch,
      adminStaffResetPath?.post,
      adminStaffRolesPath?.put,
    ]) {
      expect(operation).toBeDefined();
      expect(operation?.parameters).toContainEqual(
        expect.objectContaining({
          in: "path",
          name: "staffId",
          required: true,
          schema: expect.objectContaining({ type: "string", format: "uuid" }),
        }),
      );
    }

    expect(getOperation).toBeDefined();
    expect(getOperation?.parameters).toContainEqual(
      expect.objectContaining({
        in: "path",
        name: "publicCredential",
        required: true,
        schema: PUBLIC_LINK_SCHEMA,
      }),
    );
    expect(getOperation?.responses).toHaveProperty("200");
    expect(getOperation?.responses).toHaveProperty("404");
    expect(getRsvpOperation).toBeDefined();
    expect(getRsvpOperation?.responses).toHaveProperty("200");
    expect(getRsvpOperation?.responses).toHaveProperty("404");
    expect(putRsvpOperation).toBeDefined();
    expect(putRsvpOperation?.requestBody).toBeDefined();
    expect(putRsvpOperation?.responses).toHaveProperty("200");
    expect(putRsvpOperation?.responses).toHaveProperty("400");
    expect(putRsvpOperation?.responses).toHaveProperty("404");
    expect(putRsvpOperation?.responses).toHaveProperty("409");
    expect(putRsvpOperation?.responses).toHaveProperty("422");
    expect(postMessageOperation).toBeDefined();
    expect(postMessageOperation?.requestBody).toBeDefined();
    expect(postMessageOperation?.responses).toHaveProperty("201");
    expect(postMessageOperation?.responses).toHaveProperty("400");
    expect(postMessageOperation?.responses).toHaveProperty("404");
    expect(adminLoginPath?.post).toBeDefined();
    expect(adminLoginPath?.post?.requestBody).toBeDefined();
    expect(adminLoginPath?.post?.responses).toHaveProperty("200");
    expect(adminLoginPath?.post?.responses).toHaveProperty("400");
    expect(adminLoginPath?.post?.responses).toHaveProperty("401");
    expect(adminLoginPath?.post?.responses).toHaveProperty("403");
    expect(adminLoginPath?.post?.responses).toHaveProperty("429");
    expect(adminMePath?.get).toBeDefined();
    expect(adminMePath?.get?.responses).toHaveProperty("200");
    expect(adminMePath?.get?.responses).toHaveProperty("401");
    const adminActivityPath = document.paths["/api/admin/auth/activity"];
    expect(adminActivityPath?.post?.responses).toHaveProperty("200");
    expect(adminActivityPath?.post?.responses).toHaveProperty("401");
    expect(adminActivityPath?.post?.responses).toHaveProperty("403");
    const bulkArchivePath =
      document.paths["/api/admin/invitations/bulk-archive"];
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(bulkArchivePath?.post?.responses).toHaveProperty(status);
    }
    for (const [path, response] of [
      ["", "RsvpWithoutGuestApplyResponseDto"],
      ["/preview", "RsvpWithoutGuestPreviewResponseDto"],
    ] as const) {
      const post =
        document.paths[`/api/admin/invitations/rsvp-without-guest${path}`]
          ?.post;
      for (const status of ["200", "400", "401", "403"]) {
        expect(post?.responses).toHaveProperty(status);
      }
      expect(post?.responses["200"]).toHaveProperty(
        "content.application/json.schema.$ref",
        `#/components/schemas/${response}`,
      );
    }
    expect(
      document.components?.schemas?.RsvpWithoutGuestPreviewResponseDto,
    ).toMatchObject({
      properties: {
        items: {
          items: {
            oneOf: [
              { $ref: "#/components/schemas/RsvpWithoutGuestEligibleItemDto" },
              { $ref: "#/components/schemas/RsvpWithoutGuestSkippedItemDto" },
            ],
          },
        },
      },
    });
    const unarchivePath =
      document.paths["/api/admin/invitations/{invitationId}/unarchive"];
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(unarchivePath?.post?.responses).toHaveProperty(status);
    }
    expect(unarchivePath?.post?.responses["200"]).toHaveProperty(
      "content.application/json.schema.$ref",
      "#/components/schemas/UnarchiveAdminInvitationResponseDto",
    );
    expect(adminLogoutPath?.post).toBeDefined();
    expect(adminLogoutPath?.post?.responses).toHaveProperty("204");
    expect(adminLogoutPath?.post?.responses).toHaveProperty("401");
    expect(adminLogoutPath?.post?.responses).toHaveProperty("403");
    expect(adminChangePasswordPath?.post).toBeDefined();
    expect(adminChangePasswordPath?.post?.requestBody).toBeDefined();
    expect(adminChangePasswordPath?.post?.responses).toHaveProperty("204");
    expect(adminChangePasswordPath?.post?.responses).toHaveProperty("400");
    expect(adminChangePasswordPath?.post?.responses).toHaveProperty("401");
    expect(adminChangePasswordPath?.post?.responses).toHaveProperty("403");
    expect(adminStaffPath?.get).toBeDefined();
    expect(adminStaffPath?.get?.responses).toHaveProperty("200");
    expect(adminStaffPath?.get?.responses).toHaveProperty("401");
    expect(adminStaffPath?.get?.responses).toHaveProperty("403");
    expect(adminStaffPath?.post).toBeDefined();
    expect(adminStaffPath?.post?.requestBody).toBeDefined();
    expect(adminStaffPath?.post?.responses).toHaveProperty("201");
    expect(adminStaffPath?.post?.responses).toHaveProperty("400");
    expect(adminStaffPath?.post?.responses).toHaveProperty("401");
    expect(adminStaffPath?.post?.responses).toHaveProperty("403");
    expect(adminStaffPath?.post?.responses).toHaveProperty("409");
    expect(adminStaffMemberPath?.patch).toBeDefined();
    expect(adminStaffMemberPath?.patch?.requestBody).toBeDefined();
    expect(adminStaffMemberPath?.patch?.responses).toHaveProperty("200");
    expect(adminStaffMemberPath?.patch?.responses).toHaveProperty("400");
    expect(adminStaffMemberPath?.patch?.responses).toHaveProperty("401");
    expect(adminStaffMemberPath?.patch?.responses).toHaveProperty("403");
    expect(adminStaffMemberPath?.patch?.responses).toHaveProperty("404");
    expect(adminStaffResetPath?.post).toBeDefined();
    expect(adminStaffResetPath?.post?.responses).toHaveProperty("200");
    expect(adminStaffResetPath?.post?.responses).toHaveProperty("401");
    expect(adminStaffResetPath?.post?.responses).toHaveProperty("403");
    expect(adminStaffResetPath?.post?.responses).toHaveProperty("404");
    expect(adminDashboardPath?.get).toBeDefined();
    expect(adminDashboardPath?.get?.responses).toHaveProperty("200");
    expect(adminDashboardPath?.post).toBeUndefined();
    expect(adminEventsPath?.get).toBeDefined();
    expect(adminEventsPath?.get?.responses).toHaveProperty("200");
    expect(adminEventsPath?.post).toBeUndefined();
    expect(adminInvitationsPath?.get).toBeDefined();
    expect(adminInvitationsPath?.get?.responses).toHaveProperty("200");
    expect(adminInvitationsPath?.post).toBeDefined();
    expect(adminInvitationsPath?.post?.requestBody).toBeDefined();
    expect(adminInvitationsPath?.post?.responses).toHaveProperty("201");
    expect(adminInvitationsPath?.post?.responses).toHaveProperty("400");
    expect(adminInvitationsPath?.post?.responses).toHaveProperty("401");
    expect(adminInvitationsPath?.post?.responses).toHaveProperty("403");
    expect(adminInvitationsPath?.post?.responses).toHaveProperty("409");
    expect(adminInvitationDetailPath?.get).toBeDefined();
    expect(adminInvitationDetailPath?.get?.responses).toHaveProperty("200");
    expect(adminInvitationDetailPath?.patch).toBeDefined();
    expect(adminInvitationDetailPath?.patch?.requestBody).toBeDefined();
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("200");
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("400");
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("401");
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("403");
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("404");
    expect(adminInvitationDetailPath?.patch?.responses).toHaveProperty("409");
    expect(adminInvitationPublicUrlPath?.get).toBeDefined();
    expect(adminInvitationPublicUrlPath?.get?.responses).toHaveProperty("200");
    expect(adminInvitationPublicUrlPath?.post).toBeUndefined();
    expect(adminInvitationArchivePath?.post).toBeDefined();
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("200");
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("400");
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("401");
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("403");
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("404");
    expect(adminInvitationArchivePath?.post?.responses).toHaveProperty("409");
    expect(adminInvitationRegenerateTokenPath?.post).toBeDefined();
    expect(adminInvitationRegenerateTokenPath?.post?.requestBody).toBeDefined();
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "200",
    );
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "400",
    );
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "401",
    );
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "403",
    );
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "404",
    );
    expect(adminInvitationRegenerateTokenPath?.post?.responses).toHaveProperty(
      "409",
    );
    // One named guest per invitation: invitees are only renamed, never added or removed.
    expect(
      document.paths["/api/admin/invitations/{invitationId}/invitees"],
    ).toBeUndefined();
    expect(adminInviteePath?.patch).toBeDefined();
    expect(adminInviteePath?.patch?.requestBody).toBeDefined();
    expect(adminInviteePath?.patch?.responses).toHaveProperty("200");
    expect(adminInviteePath?.patch?.responses).toHaveProperty("400");
    expect(adminInviteePath?.patch?.responses).toHaveProperty("401");
    expect(adminInviteePath?.patch?.responses).toHaveProperty("403");
    expect(adminInviteePath?.patch?.responses).toHaveProperty("404");
    expect(adminInviteePath?.patch?.responses).toHaveProperty("409");
    expect(adminInviteePath?.delete).toBeUndefined();
    expect(adminInvitationEventsPath?.put).toBeDefined();
    expect(adminInvitationEventsPath?.put?.requestBody).toBeDefined();
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("200");
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("400");
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("401");
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("403");
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("404");
    expect(adminInvitationEventsPath?.put?.responses).toHaveProperty("409");
    expect(adminRsvpsPath?.get).toBeDefined();
    expect(adminRsvpsPath?.get?.responses).toHaveProperty("200");
    expect(adminRsvpsPath?.get?.responses).toHaveProperty("400");
    expect(adminRsvpsPath?.get?.responses).toHaveProperty("401");
    expect(adminRsvpDetailPath?.get).toBeDefined();
    expect(adminRsvpDetailPath?.get?.responses).toHaveProperty("200");
    expect(adminRsvpDetailPath?.get?.responses).toHaveProperty("400");
    expect(adminRsvpDetailPath?.get?.responses).toHaveProperty("401");
    expect(adminRsvpDetailPath?.get?.responses).toHaveProperty("404");
    expect(adminInvitationRsvpPath?.put).toBeDefined();
    expect(adminInvitationRsvpPath?.put?.requestBody).toBeDefined();
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("200");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("400");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("401");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("403");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("404");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("409");
    expect(adminInvitationRsvpPath?.put?.responses).toHaveProperty("422");
    expect(adminMessagesPath?.get).toBeDefined();
    expect(adminMessagesPath?.get?.responses).toHaveProperty("200");
    expect(adminMessagesPath?.get?.responses).toHaveProperty("400");
    expect(adminMessagesPath?.get?.responses).toHaveProperty("401");
    expect(adminMessagesPath?.delete).toBeUndefined();
    expect(adminMessagesPath?.post).toBeUndefined();
    expect(adminInvitationMessagesPath?.get).toBeDefined();
    expect(adminInvitationMessagesPath?.get?.responses).toHaveProperty("200");
    expect(adminInvitationMessagesPath?.get?.responses).toHaveProperty("400");
    expect(adminInvitationMessagesPath?.get?.responses).toHaveProperty("401");
    expect(adminInvitationMessagesPath?.get?.responses).toHaveProperty("404");
    expect(adminInvitationMessagesPath?.delete).toBeUndefined();
    expect(adminInvitationMessagesPath?.post).toBeUndefined();
    expect(adminMessagePath?.patch).toBeDefined();
    expect(adminMessagePath?.patch?.requestBody).toBeDefined();
    expect(adminMessagePath?.patch?.responses).toHaveProperty("200");
    expect(adminMessagePath?.patch?.responses).toHaveProperty("400");
    expect(adminMessagePath?.patch?.responses).toHaveProperty("401");
    expect(adminMessagePath?.patch?.responses).toHaveProperty("403");
    expect(adminMessagePath?.patch?.responses).toHaveProperty("404");
    expect(adminMessagePath?.delete?.responses).toHaveProperty("204");
    expect(adminMessagePath?.delete?.responses).toHaveProperty("400");
    expect(adminMessagePath?.delete?.responses).toHaveProperty("401");
    expect(adminMessagePath?.delete?.responses).toHaveProperty("403");
    expect(adminMessagePath?.delete?.responses).toHaveProperty("404");
    expect(adminGuestImportValidatePath?.post).toBeDefined();
    expect(adminGuestImportValidatePath?.post?.requestBody).toBeDefined();
    expect(adminGuestImportValidatePath?.post?.responses).toHaveProperty("201");
    expect(adminGuestImportValidatePath?.post?.responses).toHaveProperty("400");
    expect(adminGuestImportValidatePath?.post?.responses).toHaveProperty("401");
    expect(adminGuestImportValidatePath?.post?.responses).toHaveProperty("403");
    expect(adminGuestImportCommitPath?.post).toBeDefined();
    expect(adminGuestImportCommitPath?.post?.requestBody).toBeDefined();
    expect(adminGuestImportCommitPath?.post?.responses).toHaveProperty("200");
    expect(adminGuestImportCommitPath?.post?.responses).toHaveProperty("400");
    expect(adminGuestImportCommitPath?.post?.responses).toHaveProperty("401");
    expect(adminGuestImportCommitPath?.post?.responses).toHaveProperty("403");
    expect(adminGuestImportCommitPath?.post?.responses).toHaveProperty("409");
    expect(adminGuestImportCommitPath?.get).toBeUndefined();
    expect(adminGuestImportCommitPath?.put).toBeUndefined();
    expect(adminGuestImportCommitPath?.patch).toBeUndefined();
    expect(adminGuestImportCommitPath?.delete).toBeUndefined();
    expect(adminCheckinEventsPath?.get).toBeDefined();
    expect(adminCheckinEventsPath?.get?.responses).toHaveProperty("200");
    expect(adminCheckinEventsPath?.get?.responses).toHaveProperty("401");
    expect(adminCheckinEventsPath?.get?.responses).toHaveProperty("403");
    expect(adminCheckinValidatePath?.post).toBeDefined();
    expect(adminCheckinValidatePath?.post?.requestBody).toBeDefined();
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("200");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("400");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("401");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("403");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("404");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("409");
    expect(adminCheckinValidatePath?.post?.responses).toHaveProperty("422");
    expect(adminCheckinConfirmPath?.post).toBeDefined();
    expect(adminCheckinConfirmPath?.post?.requestBody).toBeDefined();
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("201");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("400");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("401");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("403");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("404");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("409");
    expect(adminCheckinConfirmPath?.post?.responses).toHaveProperty("422");
    expect(adminCheckinSearchPath?.get).toBeDefined();
    expect(adminCheckinSearchPath?.get?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ in: "query", name: "eventId" }),
        expect.objectContaining({ in: "query", name: "query" }),
      ]),
    );
    expect(adminCheckinSearchPath?.get?.responses).toHaveProperty("200");
    expect(adminCheckinSearchPath?.get?.responses).toHaveProperty("400");
    expect(adminCheckinSearchPath?.get?.responses).toHaveProperty("401");
    expect(adminCheckinSearchPath?.get?.responses).toHaveProperty("403");
    expect(adminCheckinSearchPath?.get?.responses).toHaveProperty("422");
    expect(adminCheckinManualConfirmPath?.post).toBeDefined();
    expect(adminCheckinManualConfirmPath?.post?.requestBody).toBeDefined();
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "201",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "400",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "401",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "403",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "404",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "409",
    );
    expect(adminCheckinManualConfirmPath?.post?.responses).toHaveProperty(
      "422",
    );
    expect(adminCheckinManualStatusPath?.post).toBeDefined();
    expect(adminCheckinManualStatusPath?.post?.requestBody).toBeDefined();
    expect(adminCheckinManualStatusPath?.post?.responses).toHaveProperty("200");
    expect(adminCheckinManualStatusPath?.post?.responses).toHaveProperty("400");
    expect(adminCheckinManualStatusPath?.post?.responses).toHaveProperty("401");
    expect(adminCheckinManualStatusPath?.post?.responses).toHaveProperty("403");
    expect(adminCheckinManualStatusPath?.post?.responses).toHaveProperty("404");
    expect(adminMessagesPath?.get?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          in: "query",
          name: "hidden",
          schema: expect.objectContaining({
            enum: ["all", "visible", "hidden"],
          }),
        }),
        expect.objectContaining({
          in: "query",
          name: "invitationId",
          schema: expect.objectContaining({ format: "uuid" }),
        }),
        expect.objectContaining({
          in: "query",
          name: "sortBy",
          schema: expect.objectContaining({ enum: ["createdAt"] }),
        }),
        expect.objectContaining({
          in: "query",
          name: "sortOrder",
          schema: expect.objectContaining({ enum: ["asc", "desc"] }),
        }),
      ]),
    );
    expect(document.paths["/api/admin/auth/bootstrap"]).toBeUndefined();
    expect(document.paths["/api/admin/events/{eventId}"]).toBeUndefined();
    expect(
      document.paths["/api/admin/invitations/{invitationId}/invitees/order"],
    ).toBeUndefined();
    expect(publicGuestMessagePath?.get).toBeUndefined();
    expect(publicGuestMessagePath?.put).toBeUndefined();
    expect(publicGuestMessagePath?.patch).toBeUndefined();
    expect(publicGuestMessagePath?.delete).toBeUndefined();
    expect(
      document.paths[
        "/api/public/invitations/{publicCredential}/messages/receipt"
      ]?.get,
    ).toMatchObject({
      parameters: expect.arrayContaining([
        expect.objectContaining({
          in: "header",
          name: "x-message-submission-id",
          required: true,
          schema: expect.objectContaining({ format: "uuid" }),
        }),
      ]),
      responses: {
        "200": {
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/PublicGuestMessageResponseDto",
              },
            },
          },
        },
      },
    });
    expect(schemas).toHaveProperty("PublicInvitationResponseDto");
    expect(schemas).toHaveProperty("SubmitPublicRsvpRequestDto");
    expect(schemas).toHaveProperty("PublicRsvpMutationResponseDto");
    expect(schemas).toHaveProperty("PublicRsvpReadResponseDto");
    expect(schemas).toHaveProperty("SubmitPublicGuestMessageRequestDto");
    expect(schemas).toHaveProperty("PublicGuestMessageResponseDto");
    expect(schemas).toHaveProperty("AdminLoginRequestDto");
    expect(schemas).toHaveProperty("AdminAuthResponseDto");
    expect(schemas).toHaveProperty("AdminChangePasswordRequestDto");
    expect(schemas).toHaveProperty("AdminStaffDto");
    expect(schemas).toHaveProperty("AdminStaffListItemDto");
    expect(schemas).toHaveProperty("AdminStaffListResponseDto");
    expect(schemas).toHaveProperty("AdminStaffProvisionResponseDto");
    expect(schemas).toHaveProperty("CreateAdminStaffRequestDto");
    expect(schemas).toHaveProperty("UpdateAdminStaffRequestDto");
    expect(schemas).toHaveProperty("AdminDashboardResponseDto");
    expect(schemas).toHaveProperty("AdminEventsResponseDto");
    expect(schemas).toHaveProperty("AdminInvitationListResponseDto");
    expect(schemas).toHaveProperty("AdminInvitationDetailResponseDto");
    expect(schemas).toHaveProperty("AdminInvitationPublicUrlResponseDto");
    expect(schemas).toHaveProperty("CreateAdminInvitationRequestDto");
    expect(schemas).toHaveProperty("CreateAdminInvitationResponseDto");
    expect(schemas).toHaveProperty("UpdateAdminInvitationRequestDto");
    expect(schemas).toHaveProperty("ArchiveAdminInvitationResponseDto");
    expect(schemas).toHaveProperty("RegenerateInvitationTokenRequestDto");
    expect(schemas).not.toHaveProperty("CreateAdminInviteeRequestDto");
    expect(schemas).toHaveProperty("UpdateAdminInviteeRequestDto");
    expect(schemas).toHaveProperty("AdminInviteeMutationDto");
    expect(schemas).toHaveProperty("ReplaceAdminInvitationEventsRequestDto");
    expect(schemas).toHaveProperty("ReplaceAdminInvitationEventsResponseDto");
    expect(schemas).toHaveProperty("AdminRsvpListResponseDto");
    expect(schemas).toHaveProperty("AdminRsvpDetailResponseDto");
    expect(schemas).toHaveProperty("OverrideAdminRsvpRequestDto");
    expect(schemas).toHaveProperty("AdminGuestMessageListResponseDto");
    expect(schemas).toHaveProperty("AdminGuestMessageItemDto");
    expect(schemas).toHaveProperty("UpdateAdminGuestMessageRequestDto");
    expect(schemas).toHaveProperty("GuestImportValidateResponseDto");
    expect(schemas).toHaveProperty("GuestImportParsedInviteeDto");
    expect(schemas).toHaveProperty("GuestImportParsedRowDto");
    expect(schemas).toHaveProperty("GuestImportCommitRequestDto");
    expect(schemas).toHaveProperty("GuestImportCommitResponseDto");
    expect(schemas).toHaveProperty("AdminCheckinEventsResponseDto");
    expect(schemas).toHaveProperty("ValidateAdminCheckinRequestDto");
    expect(schemas).toHaveProperty("ConfirmAdminCheckinRequestDto");
    expect(schemas).toHaveProperty("AdminCheckinValidateResponseDto");
    expect(schemas).toHaveProperty("AdminCheckinConfirmResponseDto");
    expect(schemas).toHaveProperty("AdminCheckinSearchResponseDto");
    expect(schemas).toHaveProperty("ManualConfirmAdminCheckinRequestDto");
    expect(schemas).toHaveProperty("ManualStatusAdminCheckinRequestDto");
    expect(schemas).toHaveProperty("AdminCheckinManualStatusResponseDto");
    expect(schemas).toHaveProperty("ApiErrorEnvelopeDto");
    const adminSchemas = Object.fromEntries(
      Object.entries(schemas).filter(([name]) => name.startsWith("Admin")),
    );
    expect(JSON.stringify(schemas)).not.toContain("publicTokenHash");
    expect(JSON.stringify(schemas)).not.toContain("tokenHash");
    expect(JSON.stringify(adminSchemas)).not.toContain("qrPayload");
    expect(JSON.stringify(adminSchemas)).not.toContain("passwordHash");
    expect(JSON.stringify(adminSchemas)).not.toContain("sessionTokenHash");
    expect(JSON.stringify(adminSchemas)).not.toContain("csrfTokenHash");

    expect(schemas.PublicInvitationDto).toMatchObject({
      properties: expect.objectContaining({
        displayName: expect.objectContaining({ type: "string" }),
        rsvp: expect.objectContaining({ nullable: true }),
        rsvpDeadlineAt: expect.objectContaining({
          format: "date-time",
          nullable: true,
          type: "string",
        }),
      }),
    });
    expect(schemas.SubmitPublicRsvpRequestDto).toMatchObject({
      properties: expect.objectContaining({
        expectedVersion: expect.objectContaining({ nullable: true }),
        partyMode: expect.objectContaining({
          enum: ["ALONE", "FAMILY", "PLUS_ONE"],
        }),
        status: expect.objectContaining({
          enum: ["ACCEPTED", "DECLINED"],
        }),
      }),
    });
    expect(schemas.PublicRsvpStateDto).toMatchObject({
      properties: expect.objectContaining({
        attendees: expect.objectContaining({ type: "array" }),
        dietaryNotes: expect.objectContaining({ nullable: true }),
        partyMode: expect.objectContaining({
          enum: ["ALONE", "FAMILY", "PLUS_ONE"],
        }),
        eventSelections: expect.objectContaining({ type: "array" }),
        status: expect.objectContaining({
          enum: ["PENDING", "ACCEPTED", "DECLINED"],
        }),
      }),
    });
    expect(schemas.PublicCheckinPassDto).toMatchObject({
      properties: {
        issuedAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
        qrPayload: expect.objectContaining({
          maxLength: 43,
          minLength: 43,
          pattern: "^[A-Za-z0-9_-]{43}$",
          type: "string",
        }),
        status: expect.objectContaining({
          enum: ["ACTIVE"],
          type: "string",
        }),
      },
      required: expect.arrayContaining(["status", "issuedAt", "qrPayload"]),
    });
    expect(schemas.ValidateAdminCheckinRequestDto).toMatchObject({
      properties: expect.objectContaining({
        eventId: expect.objectContaining({
          format: "uuid",
          type: "string",
        }),
        qrPayload: expect.objectContaining({
          maxLength: 43,
          minLength: 43,
          pattern: "^[A-Za-z0-9_-]{43}$",
          type: "string",
        }),
      }),
      required: expect.arrayContaining(["qrPayload", "eventId"]),
    });
    expect(schemas.ConfirmAdminCheckinRequestDto).toMatchObject({
      properties: expect.objectContaining({
        attendeeCount: expect.objectContaining({
          minimum: 1,
          type: "number",
        }),
      }),
      required: expect.arrayContaining([
        "qrPayload",
        "eventId",
        "attendeeCount",
      ]),
    });
    expect(schemas.ManualStatusAdminCheckinRequestDto).toMatchObject({
      properties: expect.objectContaining({
        eventId: expect.objectContaining({
          format: "uuid",
          type: "string",
        }),
        invitationId: expect.objectContaining({
          format: "uuid",
          type: "string",
        }),
      }),
      required: expect.arrayContaining(["invitationId", "eventId"]),
    });
    expect(schemas.AdminCheckinManualStatusResponseDto).toMatchObject({
      properties: expect.objectContaining({
        alreadyCheckedIn: expect.objectContaining({ type: "boolean" }),
        previousCheckin: expect.objectContaining({ nullable: true }),
        status: expect.objectContaining({
          enum: ["ALREADY_CONFIRMED", "NOT_CONFIRMED"],
        }),
      }),
    });
    expect(schemas.AdminCheckinValidateResponseDto).toMatchObject({
      properties: expect.objectContaining({
        alreadyCheckedIn: expect.objectContaining({ type: "boolean" }),
        expectedAttendeeCount: expect.objectContaining({
          minimum: 1,
          type: "number",
        }),
        previousCheckin: expect.objectContaining({ nullable: true }),
        status: expect.objectContaining({
          enum: ["VALID", "ALREADY_CONFIRMED"],
        }),
      }),
    });
    expect(
      JSON.stringify(schemas.AdminCheckinValidateResponseDto),
    ).not.toContain("qrPayload");
    expect(
      JSON.stringify(schemas.AdminCheckinConfirmResponseDto),
    ).not.toContain("qrPayload");
    expect(
      JSON.stringify(schemas.AdminCheckinManualStatusResponseDto),
    ).not.toContain("qrPayload");
    expect(schemas.SubmitPublicGuestMessageRequestDto).toMatchObject({
      properties: {
        authorName: expect.objectContaining({
          maxLength: 100,
          nullable: true,
          type: "string",
        }),
        message: expect.objectContaining({
          maxLength: 1000,
          type: "string",
        }),
        submissionId: expect.objectContaining({
          format: "uuid",
          type: "string",
        }),
      },
      required: ["message"],
    });
    expect(schemas.PublicGuestMessageDto).toMatchObject({
      properties: {
        createdAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
      },
      required: ["createdAt"],
    });
    expect(schemas.PublicGuestMessageResponseDto).toMatchObject({
      properties: {
        message: expect.objectContaining({
          $ref: "#/components/schemas/PublicGuestMessageDto",
        }),
      },
      required: ["message"],
    });
    expect(JSON.stringify(schemas.PublicGuestMessageResponseDto)).not.toContain(
      "id",
    );
    expect(JSON.stringify(schemas.PublicGuestMessageResponseDto)).not.toContain(
      "invitationId",
    );
    expect(JSON.stringify(schemas.PublicGuestMessageResponseDto)).not.toContain(
      "isHidden",
    );
    expect(schemas.AdminLoginRequestDto).toMatchObject({
      properties: {
        email: expect.objectContaining({
          maxLength: 254,
          type: "string",
        }),
        password: expect.objectContaining({
          maxLength: 128,
          minLength: 15,
          type: "string",
        }),
      },
      required: ["email", "password"],
    });
    expect(schemas.AdminAuthResponseDto).toMatchObject({
      properties: {
        csrfToken: expect.objectContaining({ type: "string" }),
        session: expect.objectContaining({
          $ref: "#/components/schemas/AdminAuthSessionDto",
        }),
        user: expect.objectContaining({
          $ref: "#/components/schemas/AdminAuthUserDto",
        }),
      },
      required: ["user", "session", "csrfToken"],
    });
    expect(JSON.stringify(schemas.AdminAuthResponseDto)).not.toContain(
      "passwordHash",
    );
    expect(JSON.stringify(schemas.AdminAuthResponseDto)).not.toContain(
      "sessionToken",
    );
    expect(JSON.stringify(schemas.AdminAuthResponseDto)).not.toContain(
      "sessionTokenHash",
    );
    expect(JSON.stringify(schemas.AdminAuthResponseDto)).not.toContain(
      "csrfTokenHash",
    );
    expect(schemas.AdminAuthUserDto).toMatchObject({
      properties: expect.objectContaining({
        mustChangePassword: expect.objectContaining({ type: "boolean" }),
        role: expect.objectContaining({
          enum: [
            "OWNER",
            "CHECKIN_STAFF",
            "GUEST_MANAGER",
            "INVITATION_MANAGER",
            "INVITATION_SENDER",
          ],
        }),
      }),
      required: expect.arrayContaining([
        "isPrimaryOwner",
        "mustChangePassword",
        "role",
        "roles",
      ]),
    });
    expect(schemas.AdminChangePasswordRequestDto).toMatchObject({
      properties: {
        currentPassword: expect.objectContaining({
          maxLength: 128,
          minLength: 15,
          type: "string",
        }),
        newPassword: expect.objectContaining({
          maxLength: 128,
          minLength: 15,
          type: "string",
        }),
      },
      required: ["currentPassword", "newPassword"],
    });
    expect(schemas.AdminStaffDto).toMatchObject({
      properties: expect.objectContaining({
        email: expect.objectContaining({ type: "string" }),
        mustChangePassword: expect.objectContaining({ type: "boolean" }),
        accessVersion: expect.objectContaining({ type: "number" }),
        isPrimaryOwner: expect.objectContaining({ type: "boolean" }),
        roles: expect.objectContaining({
          items: expect.objectContaining({
            enum: expect.arrayContaining(["OWNER", "INVITATION_SENDER"]),
          }),
          type: "array",
        }),
        status: expect.objectContaining({ enum: ["ACTIVE", "DISABLED"] }),
      }),
      required: expect.arrayContaining([
        "accessVersion",
        "email",
        "id",
        "isPrimaryOwner",
        "mustChangePassword",
        "roles",
        "status",
      ]),
    });
    expect(schemas.AdminStaffListResponseDto).toMatchObject({
      properties: {
        items: expect.objectContaining({
          items: expect.objectContaining({
            $ref: "#/components/schemas/AdminStaffListItemDto",
          }),
          type: "array",
        }),
        page: expect.objectContaining({
          $ref: "#/components/schemas/AdminPageMetadataDto",
        }),
        assignableRoles: expect.objectContaining({ type: "array" }),
      },
      required: ["items", "page", "assignableRoles"],
    });
    expect(
      JSON.stringify(schemas.AdminStaffProvisionResponseDto),
    ).not.toContain("passwordHash");
    expect(
      JSON.stringify(schemas.AdminStaffProvisionResponseDto),
    ).not.toContain("sessionToken");
    expect(schemas.AdminInvitationListItemDto).toMatchObject({
      properties: expect.objectContaining({
        displayName: expect.objectContaining({ type: "string" }),
        rsvpStatus: expect.objectContaining({
          enum: ["PENDING", "ACCEPTED", "DECLINED"],
        }),
      }),
    });
    expect(JSON.stringify(schemas.AdminInvitationListItemDto)).not.toContain(
      "notes",
    );
    expect(JSON.stringify(schemas.AdminInvitationListItemDto)).not.toContain(
      "publicTokenVersion",
    );
    expect(schemas.AdminInvitationDetailDto).toMatchObject({
      properties: expect.objectContaining({
        notes: expect.objectContaining({ nullable: true }),
        publicTokenVersion: expect.objectContaining({ type: "number" }),
      }),
    });
    expect(schemas).toHaveProperty("AdminInvitationRsvpSummaryDto");
    expect(schemas).toHaveProperty("AdminRsvpDetailDto");
    const adminInvitationRsvpSummarySchema =
      schemas.AdminInvitationRsvpSummaryDto as
        | {
            properties: Record<string, unknown>;
            required: string[];
          }
        | undefined;

    expect(adminInvitationRsvpSummarySchema).toBeDefined();
    expect(schemas.AdminInvitationDetailDto).toMatchObject({
      properties: expect.objectContaining({
        rsvp: expect.objectContaining({
          allOf: [
            {
              $ref: "#/components/schemas/AdminInvitationRsvpSummaryDto",
            },
          ],
          nullable: true,
        }),
      }),
    });
    expect(
      Object.keys(adminInvitationRsvpSummarySchema!.properties).sort(),
    ).toEqual([
      "attendingEvents",
      "guestSelfServiceDisabled",
      "lastUpdatedAt",
      "status",
      "submittedAt",
      "version",
    ]);
    expect([...adminInvitationRsvpSummarySchema!.required].sort()).toEqual([
      "attendingEvents",
      "guestSelfServiceDisabled",
      "lastUpdatedAt",
      "status",
      "submittedAt",
      "version",
    ]);
    expect(
      adminInvitationRsvpSummarySchema!.properties.attendingEvents,
    ).toEqual({
      type: "array",
      items: { $ref: "#/components/schemas/AdminAttendingEventDto" },
    });
    expect(schemas.AdminAttendingEventDto).toMatchObject({
      properties: {
        expectedAttendeeCount: { type: "number", minimum: 0 },
        rsvpRequired: { type: "boolean" },
      },
      required: expect.arrayContaining([
        "expectedAttendeeCount",
        "rsvpRequired",
      ]),
    });
    expect(schemas.AdminEventDto).toEqual({
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        slug: { type: "string" },
        name: { type: "string" },
        isActive: { type: "boolean" },
        displayOrder: { type: "number" },
      },
      required: ["id", "slug", "name", "isActive", "displayOrder"],
    });
    for (const field of [
      "attendeeQuantityTotal",
      "attendees",
      "eventSelections",
      "dietaryNotes",
      "guestNote",
      "adminOverrideReason",
      "submittedByAdminUserId",
      "adminUser",
    ]) {
      expect(adminInvitationRsvpSummarySchema!.properties).not.toHaveProperty(
        field,
      );
    }
    expect(schemas.AdminInvitationPublicUrlResponseDto).toMatchObject({
      properties: {
        publicTokenVersion: expect.objectContaining({ type: "number" }),
        publicUrl: expect.objectContaining({ type: "string" }),
      },
      required: ["publicUrl", "publicTokenVersion"],
    });
    expect(schemas.CreateAdminInvitationRequestDto).toMatchObject({
      properties: expect.objectContaining({
        eventIds: expect.objectContaining({ type: "array" }),
        invitees: expect.objectContaining({ type: "array" }),
      }),
      required: [
        "displayName",
        "greetingName",
        "allowPlusOne",
        "maxAdditionalChildren",
        "rsvpDeadlineAt",
        "notes",
        "eventIds",
        "invitees",
      ],
    });
    expect(schemas.UpdateAdminInvitationRequestDto).toMatchObject({
      properties: expect.objectContaining({
        expectedUpdatedAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
      }),
      required: ["expectedUpdatedAt"],
    });
    expect(schemas.RegenerateInvitationTokenRequestDto).toMatchObject({
      properties: {
        expectedTokenVersion: expect.objectContaining({
          minimum: 1,
          type: "number",
        }),
      },
      required: ["expectedTokenVersion"],
    });
    expect(schemas.UpdateAdminInviteeRequestDto).toMatchObject({
      properties: expect.objectContaining({
        expectedUpdatedAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
      }),
      required: ["expectedUpdatedAt"],
    });
    expect(schemas.AdminInviteeDetailDto).toMatchObject({
      properties: expect.objectContaining({
        displayOrder: expect.objectContaining({ type: "number" }),
        updatedAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
      }),
      required: [
        "id",
        "fullName",
        "category",
        "label",
        "displayOrder",
        "updatedAt",
      ],
    });
    expect(schemas.AdminInviteeMutationDto).toMatchObject({
      properties: expect.objectContaining({
        createdAt: expect.objectContaining({ format: "date-time" }),
        displayOrder: expect.objectContaining({ type: "number" }),
        invitationId: expect.objectContaining({ format: "uuid" }),
        updatedAt: expect.objectContaining({ format: "date-time" }),
      }),
    });
    expect(schemas.ReplaceAdminInvitationEventsRequestDto).toMatchObject({
      properties: {
        eventIds: expect.objectContaining({ type: "array" }),
      },
      required: ["eventIds"],
    });
    expect(schemas.ReplaceAdminInvitationEventsResponseDto).toMatchObject({
      properties: {
        eligibility: expect.objectContaining({ type: "array" }),
      },
      required: ["eligibility"],
    });
    expect(schemas.AdminRsvpListItemDto).toMatchObject({
      properties: expect.objectContaining({
        attendeeCount: expect.objectContaining({ type: "number" }),
        attendingEventCount: expect.objectContaining({ type: "number" }),
        submittedByAdmin: expect.objectContaining({ type: "boolean" }),
      }),
    });
    expect(JSON.stringify(schemas.AdminRsvpListItemDto)).not.toContain(
      "dietaryNotes",
    );
    expect(JSON.stringify(schemas.AdminRsvpListItemDto)).not.toContain(
      "guestNote",
    );
    expect(schemas.AdminRsvpDetailDto).toMatchObject({
      properties: expect.objectContaining({
        adminUser: expect.objectContaining({
          $ref: "#/components/schemas/AdminRsvpAdminUserDto",
        }),
        attendees: expect.objectContaining({ type: "array" }),
        checkinPasses: expect.objectContaining({ type: "array" }),
        dietaryNotes: expect.objectContaining({ nullable: true }),
        eventSelections: expect.objectContaining({ type: "array" }),
        guestNote: expect.objectContaining({ nullable: true }),
        guestSelfServiceDisabled: expect.objectContaining({ type: "boolean" }),
        overrideReason: expect.objectContaining({ type: "string" }),
      }),
    });
    expect(schemas.OverrideAdminRsvpRequestDto).toMatchObject({
      properties: expect.objectContaining({
        expectedVersion: expect.objectContaining({ nullable: true }),
        guestSelfServiceDisabled: expect.objectContaining({ type: "boolean" }),
        overrideReason: expect.objectContaining({
          maxLength: 500,
          type: "string",
        }),
        status: expect.objectContaining({ enum: ["ACCEPTED", "DECLINED"] }),
      }),
      required: expect.arrayContaining(["expectedVersion", "overrideReason"]),
    });
    expect(
      JSON.stringify(schemas.ArchiveAdminInvitationResponseDto),
    ).not.toContain("reason");
    expect(schemas.AdminGuestMessageItemDto).toMatchObject({
      properties: expect.objectContaining({
        authorName: expect.objectContaining({ nullable: true, type: "string" }),
        createdAt: expect.objectContaining({
          format: "date-time",
          type: "string",
        }),
        id: expect.objectContaining({ format: "uuid", type: "string" }),
        invitation: expect.objectContaining({
          $ref: "#/components/schemas/AdminGuestMessageInvitationSummaryDto",
        }),
        isHidden: expect.objectContaining({ type: "boolean" }),
        message: expect.objectContaining({ type: "string" }),
      }),
    });
    expect(schemas.AdminGuestMessageListResponseDto).toMatchObject({
      properties: {
        items: expect.objectContaining({
          items: expect.objectContaining({
            $ref: "#/components/schemas/AdminGuestMessageItemDto",
          }),
          type: "array",
        }),
        page: expect.objectContaining({
          $ref: "#/components/schemas/AdminPageMetadataDto",
        }),
      },
      required: ["items", "page"],
    });
    expect(schemas.UpdateAdminGuestMessageRequestDto).toMatchObject({
      properties: {
        isHidden: expect.objectContaining({ type: "boolean" }),
      },
      required: ["isHidden"],
    });
    expect(JSON.stringify(schemas.AdminGuestMessageItemDto)).not.toContain(
      "hiddenAt",
    );
    expect(JSON.stringify(schemas.AdminGuestMessageItemDto)).not.toContain(
      "moderationReason",
    );
    expect(
      JSON.stringify(schemas.UpdateAdminGuestMessageRequestDto),
    ).not.toContain("message");
    expect(
      JSON.stringify(schemas.UpdateAdminGuestMessageRequestDto),
    ).not.toContain("authorName");
    expect(schemas.GuestImportCommitRequestDto).toMatchObject({
      properties: {
        acknowledgedWarningRowNumbers: expect.objectContaining({
          type: "array",
        }),
        includeRowNumbers: expect.objectContaining({ type: "array" }),
        previewId: expect.objectContaining({
          format: "uuid",
          type: "string",
        }),
      },
      required: [
        "previewId",
        "includeRowNumbers",
        "acknowledgedWarningRowNumbers",
      ],
    });
    expect(schemas.GuestImportBatchReceiptDto).toMatchObject({
      properties: expect.objectContaining({
        createdInvitationCount: expect.objectContaining({ type: "number" }),
        createdInviteeCount: expect.objectContaining({ type: "number" }),
        status: expect.objectContaining({ enum: ["COMMITTED"] }),
        warningCount: expect.objectContaining({ type: "number" }),
      }),
    });
    expect(schemas.GuestImportParsedInviteeDto).toMatchObject({
      properties: {
        fullName: expect.objectContaining({ type: "string" }),
        label: expect.objectContaining({ nullable: true, type: "string" }),
      },
      required: ["fullName", "label"],
    });
    expect(schemas.GuestImportParsedRowDto).toMatchObject({
      properties: expect.objectContaining({
        allowPlusOne: expect.objectContaining({ type: "boolean" }),
        displayName: expect.objectContaining({ type: "string" }),
        eligibleEventSlugs: expect.objectContaining({ type: "array" }),
        greetingName: expect.objectContaining({
          nullable: true,
          type: "string",
        }),
        invitees: expect.objectContaining({ type: "array" }),
        maxAdditionalChildren: expect.objectContaining({ type: "number" }),
        rsvpDeadlineAt: expect.objectContaining({
          format: "date-time",
          nullable: true,
          type: "string",
        }),
        rsvpDeadlineLocal: expect.objectContaining({
          nullable: true,
          type: "string",
        }),
      }),
      required: [
        "displayName",
        "greetingName",
        "allowPlusOne",
        "maxAdditionalChildren",
        "rsvpDeadlineLocal",
        "rsvpDeadlineAt",
        "invitees",
        "eligibleEventSlugs",
      ],
    });
    expect(JSON.stringify(schemas.GuestImportParsedRowDto)).not.toContain(
      "notes",
    );
    // Match the quoted key: "side" contains the letters id.
    expect(JSON.stringify(schemas.GuestImportParsedRowDto)).not.toContain(
      '"id"',
    );
    expect(JSON.stringify(schemas.GuestImportParsedRowDto)).not.toContain(
      "publicTokenHash",
    );
    expect(JSON.stringify(schemas.GuestImportCommitResponseDto)).not.toContain(
      "publicCredential",
    );
    expect(JSON.stringify(schemas.GuestImportCommitResponseDto)).not.toContain(
      "publicUrl",
    );
    expect(JSON.stringify(schemas.GuestImportCommitResponseDto)).not.toContain(
      "publicTokenHash",
    );
  });
});
