import { PrismaPg } from "@prisma/adapter-pg";
import { getDatabaseUrl } from "../database/database-url.js";
import { AdminRole, PrismaClient } from "../generated/prisma/client.js";
import { validateAdminPassword } from "./admin-credentials.js";
import { AdminPasswordService } from "./password.service.js";
import { STAFF_ACCESS_LOCK_ID } from "./staff-access-lock.js";

export type RecoverOwnerResult =
  { recovered: true } | { recovered: false; reason: "NO_PRIMARY_OWNER" };

/**
 * Operator-only: sets a temporary password on the primary owner, forces a change at next login,
 * ends its sessions, and records OWNER_PASSWORD_RECOVERED. Reachable only from a shell with
 * database credentials; there is no HTTP route. An empty install uses bootstrapOwner instead.
 */
export async function recoverPrimaryOwnerPassword(input: {
  password: unknown;
  prisma?: PrismaClient;
  passwordService?: AdminPasswordService;
}): Promise<RecoverOwnerResult> {
  const password = validateAdminPassword(input.password);
  const prisma =
    input.prisma ??
    new PrismaClient({ adapter: new PrismaPg(getDatabaseUrl()) });
  const passwordHash = await (
    input.passwordService ?? new AdminPasswordService()
  ).hashPassword(password);

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STAFF_ACCESS_LOCK_ID})`;
      const primary = await tx.adminUser.findFirst({
        select: { id: true },
        where: { isPrimaryOwner: true },
      });
      if (primary === null) {
        return { reason: "NO_PRIMARY_OWNER", recovered: false } as const;
      }
      await tx.adminUser.update({
        data: { mustChangePassword: true, passwordHash },
        where: { id: primary.id },
      });
      await tx.adminSession.updateMany({
        data: { revokedAt: new Date() },
        where: { adminUserId: primary.id, revokedAt: null },
      });
      // Actor is the account itself: the operator has no admin identity, and the record says what happened to whom.
      await tx.adminActivityEvent.create({
        data: {
          action: "OWNER_PASSWORD_RECOVERED",
          actorAdminUserId: primary.id,
          actorRole: AdminRole.OWNER,
          targetAdminUserId: primary.id,
        },
      });
      return { recovered: true } as const;
    });
  } finally {
    if (input.prisma === undefined) {
      await prisma.$disconnect();
    }
  }
}

/** Reads a secret without echo on a terminal (asked twice), or the whole of piped stdin. */
export async function readOperatorSecret(prompt: string): Promise<string> {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) {
    let data = "";
    for await (const chunk of stdin) data += chunk;
    const secret = data.replace(/\r?\n$/, "");
    // One line only: a password piped twice, as the terminal asks, would store one nobody can type.
    if (/[\r\n]/.test(secret))
      throw new Error("Pipe the password once, on one line.");
    return secret;
  }
  const ask = (text: string) =>
    new Promise<string>((resolve, reject) => {
      let value = "";
      const onData = (chunk: string) => {
        for (const char of chunk) {
          if (char === "\r" || char === "\n") return done(() => resolve(value));
          if (char === "\u0003")
            return done(() => reject(new Error("Cancelled.")));
          value =
            char === "\u007f" || char === "\b"
              ? value.slice(0, -1)
              : value + char;
        }
      };
      const done = (finish: () => void) => {
        stdin.off("data", onData);
        stdin.setRawMode(false);
        stdin.pause();
        stderr.write("\n");
        finish();
      };
      stderr.write(text);
      stdin.setEncoding("utf8");
      stdin.setRawMode(true);
      stdin.resume();
      stdin.on("data", onData);
    });
  const first = await ask(prompt);
  if ((await ask("Repeat: ")) !== first) {
    throw new Error("Entries differ.");
  }
  return first;
}
