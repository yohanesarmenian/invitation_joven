import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyDatabase } from "./ci-database-guard.mjs";

const environment = (database = "invitation_qa_checks") => ({
  DATABASE_URL: `postgresql://invitation_ci:synthetic@localhost:5432/${database}?schema=public`,
  INVITATION_WORKFLOW_TEST: "1",
  INVITATION_DATABASE_TESTS: "1",
});

test("each database job verifies its own connected identity and closes the client", async () => {
  for (const [job, database] of [
    ["checks", "invitation_qa_checks"],
    ["real-journey", "invitation_qa_journey"],
    ["real-import", "invitation_qa_import"],
  ]) {
    const calls = [];
    const identity = await verifyDatabase({
      job,
      env: environment(database),
      createClient: (config) => {
        assert.equal(config.host, "localhost");
        assert.equal(config.port, 5432);
        assert.equal(config.database, database);
        assert.equal(config.user, "invitation_ci");
        assert.equal(config.connectionString, undefined);
        return {
          connect: async () => calls.push("connect"),
          query: async (sql) => {
            calls.push(sql);
            return { rows: [{ database, username: "invitation_ci" }] };
          },
          end: async () => calls.push("end"),
        };
      },
    });
    assert.deepEqual(identity, { database, username: "invitation_ci" });
    assert.deepEqual(calls, [
      "connect",
      "SELECT current_database() AS database, current_user AS username",
      "end",
    ]);
  }
});

async function assertRejectedBeforeClient(job, env) {
  let calls = 0;
  await assert.rejects(
    verifyDatabase({
      job,
      env,
      createClient: () => {
        calls++;
        throw new Error("Unexpected client creation");
      },
    }),
    /CI database guard rejected/,
  );
  // The guard sanitizes factory errors, so rejection alone cannot prove this.
  assert.equal(calls, 0, "Invalid input reached the database driver");
}

test("unsafe or incomplete environment is rejected before creating a client", async () => {
  const valid = environment();
  const invalidUrls = [
    undefined,
    "not-a-url",
    valid.DATABASE_URL.replace("localhost", "production.example.test"),
    valid.DATABASE_URL.replace("localhost", "127.0.0.2"),
    valid.DATABASE_URL.replace("5432", "55432"),
    valid.DATABASE_URL.replace("invitation_qa_checks", "invitation_qa_import"),
    valid.DATABASE_URL.replace("invitation_ci:", "postgres:"),
    valid.DATABASE_URL.replace(":synthetic@", "@"),
    valid.DATABASE_URL.replace("postgresql:", "https:"),
    valid.DATABASE_URL + "&host=production.example.test",
    valid.DATABASE_URL + "&options=-crole=postgres",
    valid.DATABASE_URL + "&schema=other",
    valid.DATABASE_URL + "#fragment",
  ];
  for (const change of [
    ...invalidUrls.map((DATABASE_URL) => ({ DATABASE_URL })),
    { INVITATION_DATABASE_TESTS: undefined },
    { INVITATION_WORKFLOW_TEST: "0" },
    { PGOPTIONS: "-c search_path=other" },
  ]) {
    await assertRejectedBeforeClient("checks", { ...valid, ...change });
  }
  for (const job of [undefined, "production", "constructor", "__proto__"]) {
    await assertRejectedBeforeClient(job, valid);
  }
});

test("a supplied environment cannot hide PGOPTIONS inherited by pg", async () => {
  const previous = process.env.PGOPTIONS;
  try {
    process.env.PGOPTIONS = "-c application_name=synthetic";
    await assertRejectedBeforeClient("checks", environment());
  } finally {
    if (previous === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = previous;
  }
});

test("wrong connected database/user and malformed identity fail closed with teardown", async () => {
  for (const rows of [
    [{ database: "production", username: "invitation_ci" }],
    [{ database: "invitation_qa_checks", username: "postgres" }],
    [],
    [{}, {}],
  ]) {
    let closed = false;
    await assert.rejects(
      verifyDatabase({
        job: "checks",
        env: environment(),
        createClient: () => ({
          connect: async () => {},
          query: async () => ({ rows }),
          end: async () => {
            closed = true;
          },
        }),
      }),
      /CI database guard rejected/,
    );
    assert.equal(closed, true);
  }
});

test("connection/query/cleanup errors fail without exposing driver or credential details", async () => {
  for (const operation of ["connect", "query", "end"]) {
    let ended = false;
    const client = {
      connect: async () => {},
      query: async () => ({
        rows: [{ database: "invitation_qa_checks", username: "invitation_ci" }],
      }),
      end: async () => {
        ended = true;
      },
    };
    client[operation] = async () => {
      if (operation === "end") ended = true;
      throw new Error("sensitive-driver-detail synthetic-password");
    };
    await assert.rejects(
      verifyDatabase({
        job: "checks",
        env: environment(),
        createClient: () => client,
      }),
      (error) => {
        assert.match(error.message, /CI database guard rejected/);
        assert.doesNotMatch(
          error.stack,
          /sensitive-driver-detail|synthetic-password/,
        );
        return true;
      },
    );
    assert.equal(ended, true);
  }
});

test("CLI rejects malformed arguments and unsafe targets without printing the URL", () => {
  for (const args of [
    [],
    ["--job", "production"],
    ["--job", "checks", "extra"],
    ["--job", "checks"],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./ci-database-guard.mjs", import.meta.url)),
        ...args,
      ],
      {
        env: {
          ...process.env,
          ...environment(),
          DATABASE_URL:
            "postgresql://user:private-marker@remote.invalid/production",
        },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CI database guard rejected/);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /private-marker|remote.invalid/,
    );
  }
});
