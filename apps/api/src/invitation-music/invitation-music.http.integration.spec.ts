import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { configureApp } from "../app.setup.js";
import { AdminPasswordService } from "../auth/password.service.js";
import { PrismaService } from "../database/prisma.service.js";
import { CredentialService } from "../security/credential.service.js";

const adminPath = "/api/admin/invitation-music";
const origin = "http://localhost:3001";
const password = "synthetic music test password";
const mp3Frame = Buffer.alloc(417);
mp3Frame.set([0xff, 0xfb, 0x90, 0x64]);
const frames = Buffer.concat([mp3Frame, mp3Frame]);

describe("invitation music with PostgreSQL and real admin authentication", () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  let owner: Record<string, string>;
  let staff: Record<string, string>;
  let publicPath: string;
  let invitationId: string | undefined;

  beforeAll(async () => {
    process.env.ADMIN_ORIGIN = origin;
    process.env.CREDENTIAL_SECRET ??=
      "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      {
        logger: false,
      },
    );
    configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    prisma = app.get(PrismaService);
    const passwordHash = await new AdminPasswordService().hashPassword(
      password,
    );
    for (const role of ["OWNER", "CHECKIN_STAFF"] as const) {
      const user = await prisma.adminUser.create({
        data: {
          email: `music-${randomUUID()}@example.com`,
          role,
          passwordHash,
        },
      });
      users.push(user.id);
      const response = await app.inject({
        method: "POST",
        url: "/api/admin/auth/login",
        headers: { origin },
        payload: { email: user.email, password },
      });
      expect(response.statusCode).toBe(200);
      const cookie = response.cookies.find(
        (entry) => entry.name === "admin_session",
      )!;
      const headers = {
        cookie: `${cookie.name}=${cookie.value}`,
        origin,
        "x-csrf-token": response.json().csrfToken as string,
      };
      if (role === "OWNER") owner = headers;
      else staff = headers;
    }
    const credentials = app.get(CredentialService);
    const id = randomUUID();
    const credential = credentials.deriveCredential({
      namespace: "invitation",
      stableId: id,
      version: 1,
    });
    await prisma.invitation.create({
      data: {
        id,
        displayName: "Synthetic music household",
        status: "ACTIVE",
        publicTokenHash: credentials.hashCredential(credential),
      },
    });
    invitationId = id;
    publicPath = `/api/public/invitations/${credential}/music`;
  });

  afterAll(async () => {
    if (invitationId)
      await prisma.invitation.delete({ where: { id: invitationId } });
    if (users.length) {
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

  it("protects settings, atomically replaces audio, serves ranges, and disables guest playback", async () => {
    expect(
      (await app.inject({ method: "GET", url: adminPath })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: adminPath, headers: staff }))
        .statusCode,
    ).toBe(403);
    const read = await app.inject({
      method: "GET",
      url: adminPath,
      headers: owner,
    });
    expect(read.statusCode).toBe(200);
    const original = read.json();
    const update = (
      version: number,
      enabled: boolean,
      track: string,
      volume: number,
      headers = owner,
    ) =>
      app.inject({
        method: "PUT",
        url: adminPath,
        headers,
        payload: { version, enabled, track, volume },
      });
    const upload = (version: number, bytes: Buffer, headers = owner) => {
      const boundary = "synthetic-music-boundary";
      const settings = JSON.stringify({
        version,
        enabled: true,
        track: "uploaded",
        volume: 16,
      });
      const payload = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="settings"\r\n\r\n${settings}\r\n`,
        ),
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="synthetic.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n`,
        ),
        bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      return app.inject({
        method: "POST",
        url: `${adminPath}/upload`,
        headers: {
          ...headers,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });
    };
    const publicConfig = () => app.inject({ method: "GET", url: publicPath });
    const audio = (track: string, range?: string) =>
      app.inject({
        method: "GET",
        url: `${publicPath}/${track}`,
        headers: range ? { range } : {},
      });

    expect(original).toMatchObject({
      enabled: true,
      track: "default",
      volume: 20,
      uploadedId: null,
    });
    const defaults = await publicConfig();
    expect(defaults.headers["cache-control"]).toBe("no-store");
    expect(defaults.json()).toEqual({ track: "default", volume: 20 });
    const defaultClip = await audio("default", "bytes=0-11");
    expect(defaultClip.statusCode).toBe(206);
    expect(defaultClip.rawPayload.toString("ascii")).toMatch(/^RIFF.{4}WAVE$/s);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/public/invitations/${"Z".repeat(43)}/music/default`,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await update(original.version, false, "default", 20, {
          ...owner,
          "x-csrf-token": "",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await update(original.version, false, "default", 20, {
          ...owner,
          origin: "https://example.com",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await update(original.version, true, "default", 101)).statusCode,
    ).toBe(400);
    expect(
      (await update(original.version, true, "uploaded", 20)).statusCode,
    ).toBe(400);
    expect((await upload(original.version, frames, staff)).statusCode).toBe(
      403,
    );
    expect(
      (await upload(original.version, Buffer.from("<html>bad</html>")))
        .statusCode,
    ).toBe(400);
    expect(
      (await upload(original.version, Buffer.alloc(10 * 1024 * 1024 + 1)))
        .statusCode,
    ).toBe(400);
    expect(
      (await upload(original.version, frames.subarray(0, -1))).statusCode,
    ).toBe(400);

    try {
      const corrupt = Buffer.alloc(mp3Frame.length, 0xff);
      corrupt.set(mp3Frame.subarray(0, 4));
      expect(
        (await upload(original.version, Buffer.concat([corrupt, corrupt])))
          .statusCode,
      ).toBe(400);
      const tagged = Buffer.concat([
        Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 3]),
        Buffer.from("tag"),
        frames,
      ]);
      const saved = await upload(original.version, tagged);
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({
        enabled: true,
        track: "uploaded",
        volume: 16,
      });
      const uploadedId = saved.json().uploadedId as string;
      const publicSettings = (await publicConfig()).json();
      expect(publicSettings).toEqual({ track: uploadedId, volume: 16 });
      expect((await audio("default")).statusCode).toBe(404);
      expect((await audio(uploadedId)).rawPayload).toEqual(frames);
      const partial = await audio(uploadedId, "bytes=0-1");
      expect(partial.statusCode).toBe(206);
      expect(partial.headers).toMatchObject({
        "content-type": "audio/mpeg",
        "content-range": `bytes 0-1/${frames.length}`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      expect(partial.rawPayload).toEqual(frames.subarray(0, 2));
      expect((await audio(uploadedId, "bytes=-4")).rawPayload).toEqual(
        frames.subarray(-4),
      );
      expect((await audio(uploadedId, "bytes=3000-")).statusCode).toBe(416);
      expect((await upload(original.version, frames)).statusCode).toBe(409);
      expect(
        (await update(saved.json().version, false, "uploaded", 16)).statusCode,
      ).toBe(200);
      expect((await publicConfig()).json()).toEqual({
        track: null,
        volume: 16,
      });
      expect((await audio(uploadedId)).statusCode).toBe(404);
      const preview = await app.inject({
        method: "GET",
        url: `${adminPath}/audio/${uploadedId}`,
        headers: owner,
      });
      expect(preview.rawPayload).toEqual(frames);
      expect(
        (
          await app.inject({
            method: "GET",
            url: `${adminPath}/audio/${uploadedId}`,
          })
        ).statusCode,
      ).toBe(401);
      // Above the old 5 MiB limit, which the API and the SQL check both enforced.
      const large = Buffer.concat(
        Array<Buffer>(Math.ceil((6 * 1024 * 1024) / mp3Frame.length)).fill(
          mp3Frame,
        ),
      );
      const current = (
        await app.inject({ method: "GET", url: adminPath, headers: owner })
      ).json().version as number;
      expect((await upload(current, large)).statusCode).toBe(200);
    } finally {
      // This suite runs against disposable PostgreSQL as the other HTTP suites do.
      await prisma.$executeRaw`UPDATE "invitation_music" SET "enabled" = true, "volume" = 20, "track" = 'default', "uploaded_id" = NULL, "uploaded_bytes" = NULL, "version" = ${original.version} WHERE "id" = 1`;
    }
  });
});
