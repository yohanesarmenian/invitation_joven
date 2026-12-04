import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureApp } from "../app.setup.js";
import { getDatabaseUrl } from "../database/database-url.js";
import {
  InvitationStatus,
  PrismaClient,
  RSVPStatus,
} from "../generated/prisma/client.js";
import { AppLogger } from "../logging/app-logger.js";
import {
  deriveCredentialWithSecret,
  hashDerivedCredential,
} from "../security/credential.service.js";
import type { DerivedCredential } from "../security/credential.types.js";
import { MessagesModule } from "./messages.module.js";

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
  imports: [MessagesModule],
  providers: [
    {
      provide: AppLogger,
      useValue: testLogger,
    },
  ],
})
class PublicGuestMessageHttpTestModule {}

type Fixture = {
  credential: DerivedCredential;
  invitationId: string;
};

function createCredential(stableId: string): DerivedCredential {
  return deriveCredentialWithSecret(
    {
      namespace: "invitation",
      stableId,
      version: 1,
    },
    TEST_SECRET_BYTES,
  );
}

async function createFixture(
  options: {
    rsvpDeadlineAt?: Date | null;
    rsvpStatus?: RSVPStatus;
    status?: InvitationStatus;
  } = {},
): Promise<Fixture> {
  const invitationId = randomUUID();
  const credential = createCredential(invitationId);
  const invitation = await prisma.invitation.create({
    data: {
      displayName: `HTTP Message Household ${randomUUID()}`,
      id: invitationId,
      publicTokenHash: hashDerivedCredential(credential),
      rsvpDeadlineAt:
        options.rsvpDeadlineAt ?? new Date("2026-12-25T16:59:59.000Z"),
      status: options.status ?? InvitationStatus.ACTIVE,
    },
  });
  createdInvitationIds.push(invitation.id);

  if (options.rsvpStatus !== undefined) {
    await prisma.rSVP.create({
      data: {
        invitationId: invitation.id,
        status: options.rsvpStatus,
        version: 1,
      },
    });
  }

  return {
    credential,
    invitationId: invitation.id,
  };
}

async function getMessages(invitationId: string) {
  return prisma.guestMessage.findMany({
    where: { invitationId },
    orderBy: { createdAt: "asc" },
  });
}

async function cleanupFixtures() {
  if (createdInvitationIds.length === 0) {
    return;
  }

  await prisma.guestMessage.deleteMany({
    where: { invitationId: { in: createdInvitationIds } },
  });
  await prisma.rSVP.deleteMany({
    where: { invitationId: { in: createdInvitationIds } },
  });
  await prisma.invitation.deleteMany({
    where: { id: { in: createdInvitationIds } },
  });

  createdInvitationIds.length = 0;
}

describe("public invitation messages and wishes", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      PublicGuestMessageHttpTestModule,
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

  it("creates a message with 201, a minimal response, request ID propagation, and no echoed content", async () => {
    const fixture = await createFixture();
    logEntries.length = 0;

    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        headers: {
          "x-request-id": "req-message-success",
        },
        method: "POST",
        payload: {
          authorName: "  Jo  ",
          message: "  Congratulations!\nHave a wonderful life.  ",
        },
        url: `/api/public/invitations/${fixture.credential}/messages`,
      });
    const messages = await getMessages(fixture.invitationId);
    const logEntry = logEntries.at(-1);

    expect(response.statusCode).toBe(201);
    expect(response.headers["x-request-id"]).toBe("req-message-success");
    expect(response.json()).toEqual({
      message: {
        createdAt: expect.any(String),
      },
    });
    expect(Object.keys(response.json().message)).toEqual(["createdAt"]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      authorName: "Jo",
      invitationId: fixture.invitationId,
      isHidden: false,
      message: "Congratulations!\nHave a wonderful life.",
    });
    expect(response.body).not.toContain(messages[0]!.id);
    expect(response.body).not.toContain(fixture.invitationId);
    expect(response.body).not.toContain("isHidden");
    expect(response.body).not.toContain("Congratulations");
    expect(response.body).not.toContain("Jo");
    expect(JSON.stringify(logEntry)).not.toContain("Congratulations");
    expect(JSON.stringify(logEntry)).not.toContain("Jo");
    expect(JSON.stringify(logEntry)).not.toContain(fixture.credential);
  });

  it("maps validation failures to VALIDATION_ERROR without writing rows", async () => {
    const fixture = await createFixture();
    const invalidPayloads: Array<Record<string, unknown>> = [
      {},
      { message: "" },
      { message: "   " },
      { message: "\n\n" },
      { message: "🙂".repeat(1001) },
      { authorName: "🎉".repeat(101), message: "Hello" },
      { authorName: 1, message: "Hello" },
      { message: 1 },
      { invitationId: randomUUID(), isHidden: true, message: "Hello" },
    ];

    for (const [index, payload] of invalidPayloads.entries()) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "POST",
          payload,
          url: `/api/public/invitations/${fixture.credential}/messages`,
        });

      expect(response.statusCode, `case ${index}`).toBe(400);
      expect(response.json()).toMatchObject({
        error: {
          code: "VALIDATION_ERROR",
          details: null,
          message: "Validation error",
        },
      });
      expect(response.body).not.toContain(fixture.credential);
    }

    await expect(getMessages(fixture.invitationId)).resolves.toHaveLength(0);
  });

  it("treats unknown and archived invitations as the same unavailable response", async () => {
    const archived = await createFixture({ status: InvitationStatus.ARCHIVED });

    for (const credential of [VALID_UNKNOWN_CREDENTIAL, archived.credential]) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "POST",
          payload: {
            message: "Best wishes",
          },
          url: `/api/public/invitations/${credential}/messages`,
        });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        error: {
          code: "INVITATION_NOT_AVAILABLE",
          details: null,
          message: "Resource not found",
        },
      });
      expect(response.body).not.toContain(credential);
      expect(response.body).not.toContain("ARCHIVED");
    }

    await expect(getMessages(archived.invitationId)).resolves.toHaveLength(0);
  });

  it("allows active invitations regardless of RSVP state or past RSVP deadline", async () => {
    const accepted = await createFixture({ rsvpStatus: RSVPStatus.ACCEPTED });
    const declined = await createFixture({ rsvpStatus: RSVPStatus.DECLINED });
    const pastDeadline = await createFixture({
      rsvpDeadlineAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    for (const fixture of [accepted, declined, pastDeadline]) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: "POST",
          payload: {
            authorName: "  ",
            message: "Best wishes",
          },
          url: `/api/public/invitations/${fixture.credential}/messages`,
        });

      expect(response.statusCode).toBe(201);
      await expect(getMessages(fixture.invitationId)).resolves.toMatchObject([
        {
          authorName: null,
          message: "Best wishes",
        },
      ]);
    }
  });

  it("blocks repeat unkeyed POST and preserves the first private message", async () => {
    const fixture = await createFixture();
    const post = () =>
      app.inject({
        method: "POST",
        url: `/api/public/invitations/${fixture.credential}/messages`,
        payload: { authorName: "Jo", message: "Again" },
      });
    expect((await post()).statusCode).toBe(201);
    expect((await post()).statusCode).toBe(409);
    await expect(getMessages(fixture.invitationId)).resolves.toHaveLength(1);
  });

  it("deduplicates simultaneous keyed submissions and scopes a content-free receipt", async () => {
    const fixture = await createFixture();
    const other = await createFixture();
    const server = app.getHttpAdapter().getInstance();
    const path = (credential: DerivedCredential) =>
      `/api/public/invitations/${credential}/messages`;
    const submissionId = randomUUID();
    const payload = {
      authorName: "Synthetic author",
      message: "Synthetic message",
      submissionId,
    };
    const post = (credential: DerivedCredential, message = payload.message) =>
      server.inject({
        method: "POST",
        url: path(credential),
        payload: { ...payload, message },
      });
    const [first, replay] = await Promise.all([
      post(fixture.credential),
      post(fixture.credential),
    ]);
    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(first.json());
    expect((await post(fixture.credential, "Changed message")).statusCode).toBe(
      404,
    );
    expect((await post(other.credential)).statusCode).toBe(404);
    const read = (credential: DerivedCredential, id: string) =>
      server.inject({
        method: "GET",
        url: `${path(credential)}/receipt`,
        headers: { "x-message-submission-id": id },
      });
    const receipt = await read(fixture.credential, submissionId);
    expect(receipt.statusCode).toBe(200);
    expect(receipt.headers["cache-control"]).toBe("no-store");
    const [row] = await getMessages(fixture.invitationId);
    expect(row).toMatchObject({
      invitationId: fixture.invitationId,
      authorName: payload.authorName,
      message: payload.message,
    });
    expect(receipt.json()).toEqual({
      message: { createdAt: row!.createdAt.toISOString() },
    });
    expect((await getMessages(fixture.invitationId)).length).toBe(1);
    expect((await read(other.credential, submissionId)).statusCode).toBe(404);
    expect((await read(fixture.credential, randomUUID())).statusCode).toBe(404);
    expect((await read(fixture.credential, "invalid")).statusCode).toBe(400);
  });

  const wishes = (fixture: Fixture) =>
    `/api/public/invitations/${fixture.credential}/wishes`;
  const create = () => ({
    message: randomUUID() as string,
    nameMode: "ANONYMOUS",
    expectedRevision: 0,
    submissionId: randomUUID(),
  });

  it("returns the same occupied-invitation conflict for foreign and unused POST keys", async () => {
    const occupied = await createFixture();
    const other = await createFixture();
    const foreignId = randomUUID();
    const post = (fixture: Fixture, submissionId: string) =>
      app.inject({
        method: "POST",
        url: `/api/public/invitations/${fixture.credential}/messages`,
        payload: { message: "Same normalized input", submissionId },
      });
    expect((await post(occupied, randomUUID())).statusCode).toBe(201);
    expect((await post(other, foreignId)).statusCode).toBe(201);
    const foreign = await post(occupied, foreignId);
    const unused = await post(occupied, randomUUID());
    expect([foreign.statusCode, unused.statusCode]).toEqual([409, 409]);
    expect(foreign.json().error).toEqual(unused.json().error);
    expect(await getMessages(occupied.invitationId)).toHaveLength(1);
  });

  it("replays the original POST receipt after adoption and edits with separate PUT keys", async () => {
    const owner = await createFixture();
    const originalId = randomUUID();
    // A pre-upgrade keyed submission has only its row ID and normalized content.
    const original = await prisma.guestMessage.create({
      data: {
        id: originalId,
        invitationId: owner.invitationId,
        message: "Original",
        authorName: "Jo",
      },
    });
    const postUrl = `/api/public/invitations/${owner.credential}/messages`;
    const post = (message: string, authorName: string) =>
      app.inject({
        method: "POST",
        url: postUrl,
        payload: { submissionId: originalId, message, authorName },
      });
    const edit = (revision: number, submissionId: string) =>
      app.inject({
        method: "PUT",
        url: wishes(owner),
        payload: {
          message: `Edit ${revision}`,
          nameMode: "CUSTOM",
          authorName: "Edited name",
          expectedRevision: revision,
          submissionId,
        },
      });
    // Even the identical UUID is a different logical operation on PUT.
    expect((await edit(1, originalId)).statusCode).toBe(200);
    expect((await edit(2, randomUUID())).statusCode).toBe(200);
    expect((await edit(1, originalId)).json().own.revision).toBe(3);
    const receipt = await post("  Original  ", "  Jo  ");
    expect(receipt.statusCode).toBe(201);
    expect(receipt.json()).toEqual({
      message: { createdAt: original.createdAt.toISOString() },
    });
    expect((await post("Original", "Edited name")).statusCode).toBe(404);
    expect((await post("Edit 2", "Edited name")).statusCode).toBe(404);
    expect(
      (await getMessages(owner.invitationId)).map(({ message, revision }) => ({
        message,
        revision,
      })),
    ).toEqual([{ message: "Edit 2", revision: 3 }]);
  });

  it("scopes own wishes, validates publication fields and hides anonymous attribution", async () => {
    const owner = await createFixture();
    const viewer = await createFixture();
    const payload = create();
    for (const invalid of [
      { ...payload, published: true },
      { ...payload, isHidden: false },
      { ...payload, invitationId: viewer.invitationId },
      { ...payload, expectedRevision: -1 },
      { ...payload, expectedRevision: "0" },
      { ...payload, nameMode: null },
      { ...payload, nameMode: "CUSTOM", authorName: " " },
      { ...payload, submissionId: "invalid" },
    ]) {
      expect(
        (
          await app.inject({
            method: "PUT",
            url: wishes(owner),
            payload: invalid,
          })
        ).statusCode,
      ).toBe(400);
    }
    const put = await app.inject({
      method: "PUT",
      url: wishes(owner),
      payload,
    });
    expect(put.statusCode).toBe(200);
    const card = { message: payload.message, authorName: null };
    expect(put.json().own).toEqual({
      ...card,
      revision: 1,
      nameMode: "ANONYMOUS",
      published: true,
    });
    const get = await app.inject({ url: wishes(owner) });
    expect(get.headers["cache-control"]).toBe("no-store");
    expect(get.json()).toEqual(put.json());
    const view = (await app.inject({ url: wishes(viewer) })).json();
    expect(view.own).toBeNull();
    expect(view.multipleLegacy).toBe(false);
    expect(view.cards).toContainEqual(card);
    const archived = await prisma.invitation.update({
      where: { id: owner.invitationId },
      data: { status: "ARCHIVED" },
    });
    expect(archived.status).toBe("ARCHIVED");
    expect((await app.inject({ url: wishes(owner) })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: "PUT", url: wishes(owner), payload }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ url: wishes(viewer) })).json().cards,
    ).not.toContainEqual(card);
  });

  it("serializes competing editors and recognizes lost responses even after another edit", async () => {
    const owner = await createFixture();
    const put = (payload: ReturnType<typeof create>) =>
      app.inject({ method: "PUT", url: wishes(owner), payload });
    const first = create();
    const simultaneous = await Promise.all([put(first), put(first)]);
    expect(simultaneous.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(simultaneous[0]!.json().own.revision).toBe(1);
    const edits = [create(), create()].map((data) => ({
      ...data,
      expectedRevision: 1,
    }));
    const raced = await Promise.all(edits.map(put));
    expect(raced.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const latest = raced.find((r) => r.statusCode === 200)!.json();
    expect(latest.own.revision).toBe(2);
    expect((await put(first)).json()).toEqual(latest);
    expect((await put({ ...first, message: "different" })).statusCode).toBe(
      409,
    );
    expect(await getMessages(owner.invitationId)).toHaveLength(1);
    expect(
      (
        await app.inject({
          method: "POST",
          url: wishes(owner).replace("/wishes", "/messages"),
          payload: { message: "extra" },
        })
      ).statusCode,
    ).toBe(409);
  });

  it("serializes legacy POST against canonical create", async () => {
    const owner = await createFixture();
    const [post, put] = await Promise.all([
      app.inject({
        method: "POST",
        url: wishes(owner).replace("/wishes", "/messages"),
        payload: { message: "private" },
      }),
      app.inject({ method: "PUT", url: wishes(owner), payload: create() }),
    ]);
    expect([
      [201, 409],
      [409, 200],
    ]).toContainEqual([post.statusCode, put.statusCode]);
    const rows = await getMessages(owner.invitationId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nameMode).toBe(
      post.statusCode === 201 ? null : "ANONYMOUS",
    );
  });

  it("keeps old messages private, promotes one in place, and preserves moderation", async () => {
    const owner = await createFixture();
    const viewer = await createFixture();
    const message = randomUUID();
    const row = await prisma.guestMessage.create({
      data: {
        invitationId: owner.invitationId,
        message,
        authorName: "Original",
      },
    });
    const get = async (f: Fixture) =>
      (await app.inject({ url: wishes(f) })).json();
    expect((await get(owner)).own).toEqual({
      message,
      authorName: "Original",
      nameMode: null,
      revision: 1,
      published: false,
    });
    expect((await get(viewer)).cards).not.toContainEqual({
      message,
      authorName: "Original",
    });
    await prisma.invitation.update({
      where: { id: owner.invitationId },
      data: { displayName: "DB household", greetingName: "DB greeting" },
    });
    const save = (
      nameMode: string,
      expectedRevision: number,
      authorName?: string,
    ) =>
      app.inject({
        method: "PUT",
        url: wishes(owner),
        payload: {
          message,
          nameMode,
          expectedRevision,
          authorName,
          submissionId: randomUUID(),
        },
      });
    const promoted = await save("INVITATION", 1);
    expect(promoted.json().own).toEqual({
      message,
      authorName: "DB greeting",
      nameMode: "INVITATION",
      revision: 2,
      published: true,
    });
    expect((await get(viewer)).cards).toContainEqual({
      message,
      authorName: "DB greeting",
    });
    await prisma.guestMessage.update({
      where: { id: row.id },
      data: { isHidden: true },
    });
    const hidden = await save("CUSTOM", 2, "Custom");
    expect(hidden.json().own).toEqual({
      message,
      authorName: "Custom",
      nameMode: "CUSTOM",
      revision: 3,
      published: false,
    });
    expect(
      (await get(viewer)).cards.some(
        (card: { message: string }) => card.message === message,
      ),
    ).toBe(false);
    expect((await getMessages(owner.invitationId)).map((r) => r.id)).toEqual([
      row.id,
    ]);
  });

  it("blocks edits to multiple legacy rows without choosing or destroying either", async () => {
    const owner = await createFixture();
    await prisma.guestMessage.createMany({
      data: ["First", "Second"].map((message) => ({
        message,
        invitationId: owner.invitationId,
      })),
    });
    const before = await getMessages(owner.invitationId);
    const view = (await app.inject({ url: wishes(owner) })).json();
    expect(view.own).toBeNull();
    expect(view.multipleLegacy).toBe(true);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: wishes(owner),
          payload: create(),
        })
      ).statusCode,
    ).toBe(409);
    expect(await getMessages(owner.invitationId)).toEqual(before);
  });
});
