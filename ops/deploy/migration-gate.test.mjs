import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { verifyRestoredDatabase } from "./migrate.mjs";

test("production requires restored migration history and an active primary owner before Prisma runs", async () => {
  const fake = (ready) => ({
    query: async (sql) => {
      assert.match(sql, /20261216090000_admin_multi_role/);
      assert.match(sql, /is_primary_owner/);
      return { rows: [{ ready }] };
    },
  });
  await assert.rejects(
    verifyRestoredDatabase(fake(true), { database: "invitation", name: null }),
  );
  await assert.rejects(
    verifyRestoredDatabase(fake(false), {
      database: "invitation",
      name: "_prisma_migrations",
    }),
  );
  await verifyRestoredDatabase(fake(true), {
    database: "invitation",
    name: "_prisma_migrations",
  });
  await verifyRestoredDatabase(
    { query: async () => assert.fail("CI starts empty") },
    { database: "invitation_ci", name: null },
  );
});

test("only the two disposable Compose fixtures can reach Prisma on an empty database", async () => {
  const client = {
    query: async () => assert.fail("QA database has no restored baseline"),
  };
  await verifyRestoredDatabase(client, {
    database: "invitation_failure_qa",
    name: null,
  });
  for (const database of [
    "invitation",
    "invitation_restore_qa",
    "unrecognized",
    undefined,
  ]) {
    await assert.rejects(
      verifyRestoredDatabase(client, { database, name: null }),
      /Missing production baseline/,
    );
  }
});

test("migration gate rejects runtime/admin roles and malformed URLs without credential output", () => {
  const secret = "synthetic-credential-canary-never-production";
  for (const url of [
    `postgresql://invitation_app:${secret}@127.0.0.1:9/qa_gate`,
    `postgresql://postgres:${secret}@127.0.0.1:9/qa_gate`,
    `not-a-url-${secret}`,
  ]) {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./migrate.mjs", import.meta.url))],
      {
        env: { ...process.env, DATABASE_URL: url },
        encoding: "utf8",
        timeout: 15_000,
        windowsHide: true,
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Migration gate failed; rollout blocked/);
    assert.ok(!`${result.stdout}${result.stderr}`.includes(secret));
    assert.ok(!`${result.stdout}${result.stderr}`.includes(url));
    assert.doesNotMatch(result.stdout, /Prisma migrate deploy succeeded/);
  }
});
