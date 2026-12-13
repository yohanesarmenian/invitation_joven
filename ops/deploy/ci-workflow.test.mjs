import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parse } from "yaml";

const workflow = parse(
  await readFile(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  ),
);
const adminJobs = ["admin-browser-a", "admin-browser-b"];
const publicJobs = ["public-browser-regression", "public-browser-smoke"];
const executionJobs = [
  "checks",
  ...adminJobs,
  "real-journey",
  "real-import",
  ...publicJobs,
  "containers",
];
const commands = (job) =>
  job.steps
    .flatMap((step) => (step.run ?? "").trim().split("\n"))
    .filter(Boolean);

test("all eight execution jobs are independent and cannot bypass mandatory steps", () => {
  assert.deepEqual(
    Object.keys(workflow.jobs).sort(),
    [
      ...executionJobs,
      "admin-browser",
      "public-browser",
      "validate",
      "ready",
    ].sort(),
  );
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.equal(workflow.env?.DATABASE_URL, undefined);
  for (const id of executionJobs) {
    const job = workflow.jobs[id];
    assert.equal(job["runs-on"], "ubuntu-latest");
    assert.equal(job.needs, undefined);
    assert.equal(job.if, undefined);
    assert.equal(job["continue-on-error"], undefined);
    const runs = commands(job);
    const install = runs.indexOf("pnpm install --frozen-lockfile");
    assert.ok(install >= 0);
    const firstSuite = runs.findIndex(
      (run) =>
        run.includes("playwright test") || run.includes("ci-admin-suites.mjs"),
    );
    if (firstSuite >= 0) {
      const chromium = runs.indexOf(
        "pnpm exec playwright install --with-deps chromium",
      );
      assert.ok(
        install < chromium && chromium < firstSuite,
        `${id}: install Chromium after dependencies and before Playwright tests`,
      );
    }
    for (const step of job.steps) {
      assert.equal(step.if, undefined);
      assert.equal(step["continue-on-error"], undefined);
      assert.ok(
        !Object.hasOwn(step.env ?? {}, "DATABASE_URL"),
        `${id}: step ${step.name} must not override DATABASE_URL`,
      );
    }
  }
});

test("validation and each browser group remain required exactly once", () => {
  const assigned = {
    checks: [
      "pnpm db:validate",
      "pnpm api:contract:generate",
      "git diff --exit-code -- apps/api/openapi.json packages/api-client/src/generated/schema.ts",
      "pnpm lint",
      "pnpm deploy:lint",
      "pnpm deploy:test",
      "pnpm typecheck",
      "pnpm test",
      "pnpm build",
    ],
    "admin-browser-a": ["node ops/deploy/ci-admin-suites.mjs --suite a"],
    "admin-browser-b": ["node ops/deploy/ci-admin-suites.mjs --suite b"],
    "real-journey": [
      "pnpm --filter admin-web exec playwright test --config=playwright.journey.config.ts",
    ],
    "real-import": [
      "pnpm --filter admin-web exec playwright test --config=playwright.real-import.config.ts",
    ],
    "public-browser-regression": [
      "pnpm --filter invitation-web exec playwright test",
    ],
    "public-browser-smoke": [
      "pnpm --filter invitation-web build",
      "pnpm --filter invitation-web exec playwright test --config=playwright.production.config.ts",
      "pnpm --filter invitation-web exec playwright test --config=playwright.venue.config.ts",
    ],
    containers: [
      "pnpm deploy:containers",
      "node ops/deploy/production-smoke.mjs",
    ],
  };
  const all = executionJobs.flatMap((id) => commands(workflow.jobs[id]));
  for (const [id, required] of Object.entries(assigned)) {
    for (const command of required) {
      assert.ok(
        commands(workflow.jobs[id]).includes(command),
        `${id}: missing ${command}`,
      );
      assert.equal(all.filter((actual) => actual === command).length, 1);
    }
  }
  for (const id of [...adminJobs, ...publicJobs]) {
    const runs = commands(workflow.jobs[id]);
    assert.deepEqual(
      runs.filter(
        (command) =>
          ![
            "pnpm install --frozen-lockfile",
            "pnpm exec playwright install --with-deps chromium",
          ].includes(command),
      ),
      assigned[id],
    );
  }
  const smoke = commands(workflow.jobs["public-browser-smoke"]);
  assert.ok(
    smoke.indexOf("pnpm install --frozen-lockfile") <
      smoke.indexOf("pnpm --filter invitation-web build"),
  );
  const journey = commands(workflow.jobs["real-journey"]);
  assert.ok(journey.indexOf("pnpm --filter api build") > -1);
  assert.ok(
    journey.indexOf("pnpm --filter api build") <
      journey.indexOf(assigned["real-journey"][0]),
  );
});

test("database jobs guard their exact isolated target before migration or tests", () => {
  for (const [id, database] of [
    ["checks", "invitation_qa_checks"],
    ["real-journey", "invitation_qa_journey"],
    ["real-import", "invitation_qa_import"],
  ]) {
    const job = workflow.jobs[id];
    const service = job.services.postgres;
    assert.equal(service.image, "postgres:18");
    assert.equal(service.env.POSTGRES_DB, database);
    assert.equal(service.env.POSTGRES_USER, "invitation_ci");
    assert.equal(service.volumes, undefined);
    const url = new URL(job.env.DATABASE_URL);
    assert.equal(url.hostname, "localhost");
    assert.equal(url.port, "5432");
    assert.equal(url.pathname, `/${database}`);
    assert.equal(url.username, service.env.POSTGRES_USER);
    assert.equal(url.password, service.env.POSTGRES_PASSWORD);
    assert.equal(job.env.INVITATION_DATABASE_TESTS, "1");
    assert.equal(job.env.INVITATION_WORKFLOW_TEST, "1");
    const runs = commands(job);
    const guard = runs.indexOf(
      `node ops/deploy/ci-database-guard.mjs --job ${id}`,
    );
    assert.ok(guard > runs.indexOf("pnpm install --frozen-lockfile"));
    const migrate = runs.indexOf("pnpm db:migrate:deploy");
    const status = runs.indexOf("pnpm db:status");
    const firstTest = runs.findIndex(
      (command) =>
        command === "pnpm test" || command.includes("playwright test"),
    );
    assert.ok(
      guard < migrate && migrate < status && status < firstTest,
      `${id}: expected identity guard, migration, status, then tests`,
    );
    assert.ok(runs.includes("pnpm db:generate"));
  }
  for (const id of [...adminJobs, ...publicJobs]) {
    assert.equal(workflow.jobs[id].services, undefined);
    assert.equal(workflow.jobs[id].env?.DATABASE_URL, undefined);
  }
});

for (const [id, needs] of [
  ["admin-browser", adminJobs],
  ["public-browser", publicJobs],
  ["validate", ["checks", "admin-browser", "real-journey", "real-import"]],
  ["ready", ["validate", "public-browser", "containers"]],
]) {
  test(`${id} executes the real gate and rejects every unsuccessful or missing prerequisite`, () => {
    const job = workflow.jobs[id];
    assert.deepEqual(job.needs, needs);
    assert.equal(job.if, "always()");
    assert.equal(job["continue-on-error"], undefined);
    assert.equal(job.name, undefined);
    for (const gateStep of job.steps) {
      assert.equal(gateStep.if, undefined);
      assert.equal(gateStep["continue-on-error"], undefined);
    }
    const step = job.steps.at(-1);
    const bindings = Object.entries(step.env);
    assert.deepEqual(
      bindings.map(([, expression]) => expression).sort(),
      needs.map((name) => `\${{ needs.${name}.result }}`).sort(),
    );
    const bash =
      process.platform === "win32"
        ? "C:/Program Files/Git/bin/bash.exe"
        : "bash";
    const run = (env) => {
      const result = spawnSync(
        bash,
        ["--noprofile", "--norc", "-e", "-c", step.run],
        { env: { ...process.env, ...env }, encoding: "utf8" },
      );
      assert.equal(result.error, undefined);
      return result.status;
    };
    const success = Object.fromEntries(
      bindings.map(([key]) => [key, "success"]),
    );
    assert.equal(run(success), 0);
    for (const [key] of bindings) {
      for (const status of ["failure", "cancelled", "skipped", "", "unknown"]) {
        assert.notEqual(
          run({ ...success, [key]: status }),
          0,
          `${id} accepted ${key}=${status}`,
        );
      }
    }
  });
}
