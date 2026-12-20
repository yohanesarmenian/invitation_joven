import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify, parse } from "yaml";
import { releaseManifest } from "./image-release.mjs";
import { diagnose } from "./production-preflight-diagnostic.mjs";
import { execute, restoreReceipt } from "./production-release.mjs";
import { repository, apps, imageKeys, owner } from "./release-authority.mjs";
import {
  target,
  sourceImages,
  assertCompose,
  validateResource,
  coolifyClient,
  protectedSeal,
  planDeployment,
  deployProduction,
  verifyDeploymentRecord,
  migrationSucceeded,
  checkPublicAvailability,
  DeploymentError,
} from "./coolify-production.mjs";

const sha = "a".repeat(40),
  previous = "b".repeat(40),
  secret = "synthetic-coolify-authority-not-a-real-token";
const source = await readFile(
  new URL("../../compose.production.yaml", import.meta.url),
  "utf8",
);
const manifest = releaseManifest({
  repository,
  sha,
  workflowSha: sha,
  runId: 456,
  runAttempt: 1,
  ciRunId: 123,
  digests: {
    api: `sha256:${"1".repeat(64)}`,
    "admin-web": `sha256:${"2".repeat(64)}`,
    "invitation-web": `sha256:${"3".repeat(64)}`,
  },
});
const nextImages = Object.fromEntries(
  apps.map((app) => [app, manifest.images[app].reference]),
);
const previousImages = Object.fromEntries(
  apps.map((app, i) => [
    app,
    `ghcr.io/${repository}/${app}@sha256:${String(i + 4).repeat(64)}`,
  ]),
);

function fixture(options = {}) {
  const app = {
    config_hash: "4".repeat(64),
    uuid: target.applicationUuid,
    build_pack: "dockercompose",
    destination: {
      uuid: "destination-existing",
      server: { uuid: target.serverUuid },
    },
    git_repository: repository,
    git_branch: "master",
    git_commit_sha: "HEAD",
    base_directory: "/",
    docker_compose_location: target.composeLocation,
    docker_compose_raw: source,
    docker_compose_domains: JSON.stringify({
      "admin-web": { domain: target.adminOrigin },
      "invitation-web": { domain: target.invitationOrigin },
    }),
    settings: {
      is_auto_deploy_enabled: false,
      is_preserve_repository_enabled: true,
      is_raw_compose_deployment_enabled: false,
      is_preview_deployments_enabled: false,
      connect_to_docker_network: false,
    },
    status: "running:healthy",
    additional_servers_count: 0,
  };
  const envs = apps.map((app) => ({
    key: imageKeys[app],
    value: previousImages[app],
    is_preview: false,
    is_literal: true,
    is_shown_once: false,
  }));
  envs.push({
    key: "DATABASE_URL",
    value: "postgresql://private:synthetic-db-password@postgres/db",
    is_preview: false,
  });
  envs.push({
    key: "CREDENTIAL_SECRET",
    value: "synthetic-invitation-signing-secret",
    is_preview: false,
  });
  envs.push({
    key: "CLOUDFLARE_TUNNEL_TOKEN",
    value: "synthetic-tunnel-token",
    is_preview: false,
  });
  const storages = {
    persistent_storages: [
      {
        name: "existing_invitation_postgres_data",
        mount_path: "/var/lib/postgresql",
      },
    ],
    file_storages: [
      {
        mount_path: "/docker-entrypoint-initdb.d/010-roles.sh",
        fs_path: "existing/production-init.sh",
        // v4.7.11 hides the owner relation and adds the path hash.
        fs_path_hash:
          "d5532cdb96cbdaf2286384a18ca87992ccd83fa5520de877885741ee6a09e322",
        resource_type: "App\\Models\\Application",
        resource_id: 42,
        is_directory: false,
        is_based_on_git: false,
      },
    ],
  };
  const history = [
    {
      deployment_uuid: "previousdeployment0000001",
      application_id: "42",
      status: "finished",
      commit: previous,
      finished_at: "2026-11-07T00:00:00Z",
      pull_request_id: 0,
      configuration_hash: "4".repeat(64),
    },
  ];
  const calls = [];
  const record = () => ({
    deployment_uuid: "newdeployment000000000001",
    application_id: "42",
    status: "finished",
    commit: sha,
    pull_request_id: 0,
    is_mcp: false,
    is_api: true,
    created_at: "2026-11-07T01:00:00Z",
    restart_only: false,
    rollback: false,
    // Coolify hides configuration_snapshot from the API.
    configuration_hash: "9".repeat(64),
    ...options.record,
  });
  let posted = false;
  const api = async (path, init = {}) => {
    calls.push({ path, ...init });
    if (init.method === "PATCH") {
      assert.equal(path, `/applications/${target.applicationUuid}/envs/bulk`);
      for (const [index, item] of init.body.data.entries()) {
        if (!options.partial || index === 0)
          envs.find((row) => row.key === item.key).value = item.value;
      }
      if (options.protectedDrift)
        envs.find((row) => row.key === "CREDENTIAL_SECRET").value =
          "unexpected-change";
      if (options.updateLost) throw Error("Simulated transport loss");
      return [];
    }
    if (init.method === "POST") {
      posted = true;
      assert.equal(path, `/applications/${target.applicationUuid}/start`);
      assert.deepEqual(init.body, { force: false, instant_deploy: false });
      if (options.postLost) throw Error("Simulated lost POST response");
      return { deployment_uuid: options.queueUuid ?? record().deployment_uuid };
    }
    if (path === "/version") return options.version ?? "4.7.13";
    if (path.endsWith("/envs")) return structuredClone(envs);
    if (path.endsWith("/storages")) return structuredClone(storages);
    if (path.startsWith("/deployments/applications/"))
      return {
        count: history.length + (posted && !options.unresolvedPost ? 1 : 0),
        deployments:
          posted && !options.unresolvedPost
            ? [record(), ...structuredClone(history)]
            : structuredClone(history),
      };
    if (path.includes("/logs?"))
      return {
        logs: options.staleMigration
          ? "2020-01-01T00:00:00Z Prisma migrate deploy succeeded."
          : "2026-11-07T01:00:01.000000000Z Prisma migrate deploy succeeded.",
      };
    if (path.startsWith("/deployments/")) {
      const historical = history.find((item) =>
        path.endsWith("/" + item.deployment_uuid),
      );
      if (historical) return structuredClone(historical);
      return { ...record(), ...options.record };
    }
    if (path === `/applications/${target.applicationUuid}`)
      return {
        ...structuredClone(app),
        config_hash:
          posted && options.record?.status !== "failed"
            ? (options.applicationHash ?? "9".repeat(64))
            : app.config_hash,
      };
    assert.fail("Unexpected Coolify endpoint");
  };
  return { app, envs, storages, history, calls, api, record };
}
async function planned(options = {}, f = fixture(options)) {
  const receipts = [];
  const plan = await planDeployment({
    manifest,
    api: f.api,
    secret,
    runId: 789,
    assertAuthority: async () => {},
    inspect: async () => ({ revision: options.revision ?? previous }),
    restore: options.restore,
  });
  const deploy = (overrides) =>
    deployProduction({
      plan,
      manifest,
      api: f.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      comparePrevious: async () => {},
      restore: options.restore,
      onReceipt: async (r) => receipts.push(structuredClone(r)),
      externalHealth: async () => {},
      wait: async () => {},
      maxPolls: 1,
      ...overrides,
    });
  return { ...f, plan, receipts, deploy };
}

test("production accepts the OVH clone and rejects either legacy resource identifier", () => {
  const { app } = fixture();
  app.uuid = "yhxwggulcadgd6nm3j1eawol";
  app.destination.server.uuid = "0y0todmdmphxqrqh8on3gfhq";
  assert.doesNotThrow(() => validateResource(app));
  assert.throws(
    () => validateResource({ ...app, uuid: "i1ny5d0qigqbvbybbabmzo7l" }),
    /Unexpected Coolify resource/,
  );
  app.destination.server.uuid = "3uv2zzczy8tmtbedsqvunkay";
  assert.throws(() => validateResource(app), /Unexpected Coolify resource/);
});

const restore = "d".repeat(64);
const first = { restore, revision: "7a41c9c44dc443f4c310be213535ca5f79e9c25a" };
function unusedClone(options) {
  const f = fileStorageApplicationFixture(options);
  f.history.length = 0;
  for (const app of apps)
    f.envs.find((row) => row.key === imageKeys[app]).value = sourceImages[app];
  f.app.status = "exited:unhealthy";
  f.app.config_hash = null;
  f.storages.persistent_storages[0].name =
    target.applicationUuid + "_invitation-postgres-data";
  f.envs.find((row) => row.key === "DATABASE_URL").value =
    "postgresql://invitation_app:fixture@postgres:5432/invitation?schema=public";
  for (const [key, value] of Object.entries({
    MIGRATION_DATABASE_URL:
      "postgresql://invitation_migrator:fixture@postgres:5432/invitation?schema=public",
    POSTGRES_DB: "invitation",
    POSTGRES_IMAGE:
      "postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328",
  }))
    f.envs.push({ key, value, is_preview: false });
  const api = f.api;
  f.api = async (path, init) => {
    const result = await api(path, init);
    if (init?.method === "POST") f.app.status = "running:healthy";
    return result;
  };
  return f;
}

test("pre-maintenance OVH diagnostic reads an unused clone without accepting ordinary releases", async () => {
  const f = unusedClone();
  const result = await diagnose(
    f.api,
    async () => {},
    async () => {},
    true,
  );
  assert.equal(result.status, "OBSERVATIONS_CAPTURED");
  assert.equal(result.reads.length, 4);
  assert.equal(result.comparisons.length, 3);
  assert.ok(
    result.comparisons.every(
      (pair) => pair.checks.protectedSealEqual && pair.checks.imagesEqual,
    ),
  );
  assert.equal((await diagnose(f.api)).status, "BLOCKED");
  f.history.push(fixture().history[0]);
  assert.equal(
    (
      await diagnose(
        f.api,
        async () => {},
        async () => {},
        true,
      )
    ).status,
    "BLOCKED",
  );
  assert.ok(f.calls.every((c) => !c.method));
});

test("first deployment requires manual dispatch and a matching production attestation bound to this release", () => {
  const env = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    OVH_RESTORE_ATTESTATION: sha + ":" + restore,
  };
  const event = { inputs: { ovh_restore_receipt: restore } };
  assert.equal(restoreReceipt(env, event, sha), restore);
  assert.equal(restoreReceipt({}, {}, sha), undefined);
  assert.throws(() =>
    restoreReceipt({ ...env, GITHUB_EVENT_NAME: "workflow_run" }, event, sha),
  );
  assert.throws(() => restoreReceipt(env, event, previous));
  assert.throws(() =>
    restoreReceipt({ ...env, OVH_RESTORE_ATTESTATION: "" }, event, sha),
  );
  assert.throws(() =>
    restoreReceipt(env, { inputs: { ovh_restore_receipt: "invalid" } }, sha),
  );
});

test("a stopped OVH clone may carry only the verified hash inherited before #172", async () => {
  const f = unusedClone();
  f.app.config_hash =
    "751c6bcfe434bd55631dd3d09d87aaaf9f44127553719907ae4fd5bef3f8ade5";
  const release = await planned(first, f);
  assert.equal(release.plan.previousConfigurationHash, f.app.config_hash);
  assert.deepEqual(release.plan.previousDeployments, []);
  f.app.config_hash = null;
  await assert.rejects(release.deploy(), /APPLIED_CONFIGURATION_HASH_MISMATCH/);
  assert.ok(f.calls.every((c) => !c.method));
  const same = unusedClone();
  same.app.config_hash =
    "751c6bcfe434bd55631dd3d09d87aaaf9f44127553719907ae4fd5bef3f8ade5";
  const { deploy } = await planned(first, same);
  assert.equal((await deploy()).status, "AWAITING_CUTOVER");
});

test("unused OVH diagnostics distinguish clone configuration failures without exposing values", async () => {
  for (const [change, code] of [
    [(f) => (f.app.config_hash = "0".repeat(64)), "OVH_CLONE_IDENTITY_FAILED"],
    [
      (f) => (f.storages.file_storages[0].resource_id = 24),
      "OVH_STORAGE_IDENTITY_FAILED",
    ],
    [
      (f) =>
        (f.envs.find((row) => row.key === "DATABASE_URL").value =
          "synthetic-secret"),
      "OVH_DATABASE_SETTINGS_FAILED",
    ],
    [(f) => f.history.push(fixture().history[0]), "OVH_HISTORY_FAILED"],
  ]) {
    const f = unusedClone();
    change(f);
    const d = await diagnose(
      f.api,
      async () => {},
      async () => {},
      true,
    );
    assert.equal(d.status, "BLOCKED");
    assert.equal(d.failure.code, code);
    assert.doesNotMatch(JSON.stringify(d), /synthetic-secret/);
    assert.ok(f.calls.every((c) => !c.method));
  }
  const d = await diagnose(
    async () => {
      throw Error("synthetic-secret");
    },
    async () => {},
    async () => {},
    true,
  );
  assert.equal(d.failure.code, "DIAGNOSTIC_SNAPSHOT_FAILED");
  assert.doesNotMatch(JSON.stringify(d), /synthetic-secret/);
});

test("first deployment seals restore evidence and verifies only the new origin before cutover", async () => {
  const f = await planned(first, unusedClone());
  assert.deepEqual(f.plan.previousDeployments, []);
  assert.equal(f.plan.restore, restore);
  assert.equal(f.plan.applicationId, "42");
  await assert.rejects(f.deploy({ restore: undefined }), /integrity/);
  assert.ok(f.calls.every((call) => !call.method));
  const result = await f.deploy({
    externalHealth: async () =>
      assert.fail("public hostname still points to source"),
  });
  assert.equal(result.status, "AWAITING_CUTOVER");
  assert.equal(result.externalAvailability, "PENDING_CUTOVER");
  assert.deepEqual(
    f.calls.filter((c) => c.method).map((c) => c.method),
    ["PATCH", "POST"],
  );
});

test("first deployment rejects history, live state, ambiguous storage, wrong DB and image drift before any write", async () => {
  for (const change of [
    (f) => f.history.push(fixture().history[0]),
    (f) =>
      (f.envs.find((row) => row.key === imageKeys.api).value =
        previousImages.api),
    (f) => (f.app.status = "running:healthy"),
    (f) => (f.app.config_hash = "1".repeat(64)),
    (f) => (f.storages.file_storages[0].resource.uuid = "different"),
    (f) => (f.storages.persistent_storages[0].name = "other"),
    (f) =>
      (f.envs.find((row) => row.key === "POSTGRES_IMAGE").value =
        "postgres:18"),
    (f) =>
      (f.envs.find((row) => row.key === "DATABASE_URL").value =
        "postgresql://invitation_app:fixture@other/invitation"),
    (f) =>
      (f.envs.find((row) => row.key === "MIGRATION_DATABASE_URL").value +=
        "&host=other"),
  ]) {
    const f = unusedClone();
    change(f);
    await assert.rejects(planned(first, f));
    assert.ok(f.calls.every((call) => !call.method));
  }
  await assert.rejects(planned({ restore }, unusedClone()));
  const f = await planned(first, unusedClone());
  f.history.push(fixture().history[0]);
  await assert.rejects(f.deploy());
  assert.ok(f.calls.every((call) => !call.method));
});

test("first deployment cannot accept stale migration logs or a different application", async () => {
  for (const options of [
    { staleMigration: true },
    { record: { application_id: 43 } },
  ]) {
    const f = await planned(first, unusedClone(options));
    await assert.rejects(f.deploy());
    assert.equal(f.calls.filter((c) => c.method === "POST").length, 1);
  }
});

test("normal releases cannot initialize an unused OVH clone", async () => {
  const f = fixture();
  f.app.status = "exited:unhealthy";
  f.app.config_hash = null;
  f.history.length = 0;
  await assert.rejects(
    planned({}, f),
    /deployment identity cannot be verified/,
  );
  assert.ok(f.calls.every((call) => !call.method));
});

test("production plan captures only immutable rollback refs and keyed integrity, never secrets or raw configuration", async () => {
  const f = await planned();
  assert.deepEqual(f.plan.previousImages, previousImages);
  assert.deepEqual(f.plan.nextImages, nextImages);
  const text = JSON.stringify(f.plan);
  for (const value of [
    secret,
    "synthetic-db-password",
    "synthetic-invitation-signing-secret",
    "synthetic-tunnel-token",
    "docker_compose_raw",
  ])
    assert.ok(!text.includes(value));
  assert.ok(f.calls.every((call) => !call.method));
});

test("reviewed Coolify 4.7.13 supports read-only planning with scoped resource fields", async () => {
  const f = fixture({ version: " \tv4.7.13\r\n" });
  const reads = [];
  const api = coolifyClient(secret, {
    fetchImpl: async (url, { method }) => {
      const path = url.slice(`${target.coolifyOrigin}/api/v1`.length);
      reads.push(`${method} ${path}`);
      const value = await f.api(path);
      return path === "/version" ? new Response(value) : Response.json(value);
    },
  });
  Object.assign(f.app.settings, {
    is_auto_cancel_queued_deployments_enabled: true,
    is_auto_cancel_building_deployments_enabled: false,
    include_network_hosts_in_build: false,
    is_image_scan_enabled: true,
  });
  f.history[0].is_mcp = false;
  let approvals = 0;
  const plan = await planDeployment({
    manifest,
    api,
    secret,
    runId: 789,
    assertAuthority: async () => {
      approvals++;
    },
    inspect: async () => ({ revision: previous }),
  });
  assert.equal(target.coolifyVersion, "4.7.13");
  assert.equal(approvals, 1);
  assert.deepEqual(plan.previousImages, previousImages);
  const resource = `/applications/${target.applicationUuid}`;
  assert.deepEqual(reads, [
    "GET /version",
    `GET ${resource}`,
    `GET ${resource}/envs`,
    `GET ${resource}/storages`,
    `GET /deployments${resource}?skip=0&take=20`,
    `GET /deployments/${f.history[0].deployment_uuid}`,
  ]);
  assert.equal(f.app.destination.server.private_key, undefined);
  assert.equal(f.history[0].configuration_snapshot, undefined);
});

test("unreviewed Coolify versions stop after the version read before resource access or mutation", async () => {
  for (const version of [
    "4.6.0",
    "4.7.2",
    "4.7.3",
    "4.7.4",
    "4.7.5",
    "4.7.6",
    "4.7.7",
    "4.7.8",
    "4.7.9",
    "4.7.10",
    "4.7.11",
    "4.7.12",
    "4.7.14",
    "4.8.0",
    "4.7.90",
  ]) {
    const f = fixture({ version });
    await assert.rejects(
      planDeployment({
        manifest,
        api: f.api,
        secret,
        runId: 789,
        assertAuthority: async () => {},
        inspect: async () => ({ revision: previous }),
      }),
      {
        message: `COOLIFY_VERSION_MISMATCH (expected=4.7.13, observed=${version}).`,
      },
    );
    assert.deepEqual(f.calls, [{ path: "/version", text: true }]);
  }
});

test("malformed version responses block after one HTTP GET", async () => {
  for (const body of [
    "",
    "null",
    '"4.7.13"',
    '{"version":"4.7.13"}',
    "<html>4.7.13</html>",
    "4.7.13\n4.7.13",
    "4.7.13-beta.1",
    `4.7.13+${secret}`,
    `https://example.invalid/?signature=${secret}`,
  ]) {
    const requests = [];
    const api = coolifyClient(secret, {
      fetchImpl: async (url, init) => {
        requests.push(`${init.method} ${url}`);
        return new Response(body, { status: 200 });
      },
    });
    await assert.rejects(
      planDeployment({
        manifest,
        api,
        secret,
        runId: 789,
        assertAuthority: async () => {},
        inspect: async () =>
          assert.fail("Version mismatch must precede image inspection"),
      }),
      {
        message:
          "COOLIFY_VERSION_MISMATCH (expected=4.7.13, observed=INVALID_RESPONSE).",
      },
    );
    assert.deepEqual(requests, [`GET ${target.coolifyOrigin}/api/v1/version`]);
  }
});

test("an unsupported upgrade blocks mutation or requires reconciliation after image writes", async () => {
  for (const afterImageWrite of [false, true]) {
    const f = await planned();
    const api = async (path, init) => {
      const value = await f.api(path, init);
      const imageWritten = f.calls.some((call) => call.method === "PATCH");
      return path === "/version" && (!afterImageWrite || imageWritten)
        ? "4.7.7"
        : value;
    };
    await assert.rejects(f.deploy({ api }), /COOLIFY_VERSION_MISMATCH/);
    assert.deepEqual(
      f.calls.filter((call) => call.method).map((call) => call.method),
      afterImageWrite ? ["PATCH"] : [],
    );
    assert.equal(
      f.receipts.at(-1).status,
      afterImageWrite ? "RECONCILIATION_REQUIRED" : "BLOCKED",
    );
  }
});

test("preflight reports only the failed comparison codes and makes no writes", async (t) => {
  const changes = [
    {
      name: "application settings",
      code: "PROTECTED_CONFIGURATION_MISMATCH",
      mutate(f) {
        f.app.settings.is_auto_cancel_queued_deployments_enabled = true;
      },
    },
    {
      name: "environment value",
      code: "PROTECTED_CONFIGURATION_MISMATCH",
      mutate(f) {
        f.envs.find((row) => row.key === "DATABASE_URL").value =
          "synthetic-private-value";
      },
    },
    {
      name: "storage identity",
      code: "PROTECTED_CONFIGURATION_MISMATCH",
      mutate(f) {
        f.storages.persistent_storages[0].name = "different-volume";
      },
    },
    {
      name: "application health",
      code: "APPLICATION_HEALTH_MISMATCH",
      mutate(f) {
        f.app.status = "running:unhealthy";
      },
    },
    {
      name: "applied configuration hash",
      code: "APPLIED_CONFIGURATION_HASH_MISMATCH",
      mutate(f) {
        f.app.config_hash = "2".repeat(64);
      },
    },
    {
      name: "previous images",
      code: "PREVIOUS_IMAGES_MISMATCH",
      mutate(f) {
        f.envs.find((row) => row.key === imageKeys.api).value = nextImages.api;
      },
    },
  ];
  const cases = changes.map((change) => [change.name, [change]]);
  cases.push(["simultaneous mismatches", [changes[1], ...changes.slice(3)]]);
  for (const [name, mismatches] of cases) {
    await t.test(name, async () => {
      const f = await planned();
      for (const change of mismatches) change.mutate(f);

      const codes = mismatches.map((change) => change.code);
      const reason = `Production changed after planning. No mutation is safe. Failed checks: ${codes.join(", ")}.`;
      await assert.rejects(
        f.deploy(),
        /Production release stopped at PREFLIGHT/,
      );
      assert.equal(f.receipts.length, 1);
      const [receipt] = f.receipts;
      assert.equal(receipt.stage, "PREFLIGHT");
      assert.equal(receipt.status, "BLOCKED");
      assert.equal(receipt.deploymentUuid, null);
      assert.deepEqual(receipt.preflightFailures, codes);
      assert.equal(receipt.reason, reason);
      assert.ok(f.calls.every((call) => !call.method));
    });
  }
});

test("MCP deployments cannot reconcile an uncertain API start", async () => {
  const f = await planned({ postLost: true });
  const api = async (path, init) => {
    const value = await f.api(path, init);
    if (
      path.startsWith("/deployments/applications/") &&
      f.calls.some((call) => call.method === "POST")
    ) {
      return {
        ...value,
        deployments: value.deployments.map((record) => ({
          ...record,
          is_api: false,
          is_mcp: true,
        })),
      };
    }
    return value;
  };
  await assert.rejects(f.deploy({ api }), /outcome is uncertain/);
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["PATCH", "POST"],
  );
});

test("Coolify starting health is never planning or rollout success", async () => {
  const starting = fixture();
  starting.app.status = "running:starting";
  await assert.rejects(
    planDeployment({
      manifest,
      api: starting.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      inspect: async () => ({ revision: previous }),
    }),
    /health is not verified/,
  );
  assert.ok(starting.calls.every((call) => !call.method));

  const f = await planned();
  let finalReads = 0;
  let waits = 0;
  let externalChecks = 0;
  const api = async (path, init) => {
    const value = await f.api(path, init);
    if (
      path === `/applications/${target.applicationUuid}` &&
      f.calls.some((call) => call.method === "POST")
    ) {
      finalReads++;
      if (finalReads === 1) return { ...value, status: "running:starting" };
    }
    return value;
  };
  const result = await f.deploy({
    api,
    maxPolls: 2,
    wait: async () => {
      waits++;
      assert.equal(externalChecks, 0);
    },
    externalHealth: async () => {
      externalChecks++;
    },
  });
  assert.equal(result.status, "SUCCESS");
  assert.equal(finalReads, 2);
  assert.equal(waits, 1);
  assert.equal(externalChecks, 1);
  assert.equal(f.calls.filter((call) => call.method === "PATCH").length, 1);
  assert.equal(f.calls.filter((call) => call.method === "POST").length, 1);
});

test("reviewed 4.7.13 HTTP contracts support one approved rollout with exact image updates, migration and applied hashes", async () => {
  const f = await planned();
  const beforeProtected = structuredClone(
    f.envs.filter((row) => !Object.values(imageKeys).includes(row.key)),
  );
  const requests = new Set();
  const api = coolifyClient(secret, {
    fetchImpl: async (url, init) => {
      const request = new URL(url);
      assert.equal(request.origin, target.coolifyOrigin);
      assert.ok(request.pathname.startsWith("/api/v1/"));
      const path = request.pathname.slice("/api/v1".length) + request.search;
      requests.add(`${init.method} ${path}`);
      const value = await f.api(
        path,
        init.method === "GET"
          ? {}
          : {
              method: init.method,
              body: JSON.parse(init.body),
            },
      );
      return path === "/version"
        ? new Response(value)
        : Response.json(value, { status: init.method === "PATCH" ? 201 : 200 });
    },
  });
  const result = await f.deploy({ api });
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.deploymentUuid, "newdeployment000000000001");
  const resource = `/applications/${target.applicationUuid}`;
  assert.deepEqual(
    requests,
    new Set([
      "GET /version",
      `GET ${resource}`,
      `GET ${resource}/envs`,
      `GET ${resource}/storages`,
      `GET /deployments/applications/${target.applicationUuid}?skip=0&take=20`,
      `GET /deployments/${result.deploymentUuid}`,
      `GET ${resource}/logs?service_name=migrate&lines=100&show_timestamps=true`,
      `PATCH ${resource}/envs/bulk`,
      `POST ${resource}/start`,
    ]),
  );
  const writes = f.calls.filter((call) => call.method);
  assert.deepEqual(
    writes.map((call) => call.method),
    ["PATCH", "POST"],
  );
  assert.deepEqual(
    writes[0].body.data,
    apps.map((app) => ({
      key: imageKeys[app],
      value: nextImages[app],
      is_preview: false,
    })),
  );
  assert.deepEqual(
    f.envs.filter((row) => !Object.values(imageKeys).includes(row.key)),
    beforeProtected,
  );
  assert.equal(
    f.receipts.at(-1).migration,
    "VERIFIED_FRESH_SUCCESS_AND_DEPENDENCY_GATE",
  );
});

test("unexpected resource, version, source, webhook, volume or migration settings fail before mutation", async () => {
  for (const mutate of [
    (f) => {
      f.app.uuid = "wrongresource000000000000";
    },
    (f) => {
      f.app.destination.server.uuid = "wrongserver00000000000000";
    },
    (f) => {
      f.app.settings.is_auto_deploy_enabled = true;
    },
    (f) => {
      f.app.git_branch = "feature";
    },
    (f) => {
      f.app.git_commit_sha = previous;
    },
    (f) => {
      f.app.additional_servers_count = 1;
    },
    (f) => {
      f.app.docker_compose_custom_start_command =
        "docker compose up -d --no-deps";
    },
    (f) => {
      f.app.docker_compose_raw = source.replace(
        "service_completed_successfully",
        "service_started",
      );
    },
    (f) => {
      f.app.docker_compose_raw = source.replace(
        "invitation_postgres_data:/var/lib/postgresql",
        "new_volume:/var/lib/postgresql",
      );
    },
    (f) => {
      f.app.docker_compose_domains = JSON.stringify({
        "admin-web": { domain: "https://unexpected.example.invalid" },
        "invitation-web": { domain: target.invitationOrigin },
      });
    },
    (f) => {
      f.app.docker_compose_raw = source.replace(
        "internal: true",
        "internal: false",
      );
    },
  ]) {
    const f = fixture();
    mutate(f);
    await assert.rejects(
      planDeployment({
        manifest,
        api: f.api,
        secret,
        runId: 789,
        assertAuthority: async () => {},
        inspect: async () => ({ revision: previous }),
      }),
    );
    assert.ok(f.calls.every((call) => !call.method));

    const afterPlan = await planned();
    mutate(afterPlan);
    await assert.rejects(afterPlan.deploy());
    assert.ok(afterPlan.calls.every((call) => !call.method));
  }
  const f = fixture({ version: "4.7.0" });
  await assert.rejects(
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      inspect: async () => ({ revision: previous }),
    }),
    /COOLIFY_VERSION_MISMATCH/,
  );
});

test("missing approval, old release or plan drift cannot perform any production write", async () => {
  for (const mode of ["approval", "stale", "newer", "drift"]) {
    const f = await planned();
    if (mode === "drift")
      f.envs.find((row) => row.key === "DATABASE_URL").value =
        "changed-private-url";
    await assert.rejects(
      f.deploy({
        assertAuthority: async () => {
          if (["approval", "stale"].includes(mode))
            throw Error("Authority no longer valid");
        },
        comparePrevious: async () => {
          if (mode === "newer") throw Error("Current production is newer");
        },
      }),
    );
    assert.ok(f.calls.every((call) => !call.method));
  }
  const f = await planned();
  await assert.rejects(
    f.deploy({ plan: { ...f.plan, sourceSha: "c".repeat(40) } }),
    /integrity/,
  );
  assert.ok(f.calls.every((call) => !call.method));
});

test("partial bulk update and protected-data drift are detected without deploying or retrying PATCH", async () => {
  for (const options of [
    { partial: true },
    { protectedDrift: true },
    { partial: true, updateLost: true },
  ]) {
    const f = await planned(options);
    await assert.rejects(
      f.deploy(),
      /partial, conflicted, or changed protected/,
    );
    assert.deepEqual(
      f.calls.filter((call) => call.method).map((call) => call.method),
      ["PATCH"],
    );
    assert.equal(f.receipts.at(-1).status, "RECONCILIATION_REQUIRED");
  }
});

test("lost PATCH and deployment responses are reconciled by exact reads without duplicate writes", async () => {
  const f = await planned({ updateLost: true, postLost: true });
  assert.equal((await f.deploy()).status, "SUCCESS");
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["PATCH", "POST"],
  );
  const unresolved = await planned({ postLost: true, unresolvedPost: true });
  await assert.rejects(unresolved.deploy(), /outcome is uncertain/);
  assert.equal(
    unresolved.calls.filter((call) => call.method === "POST").length,
    1,
  );
});

test("master moving after env update stops before deployment and retains a reconciliation receipt", async () => {
  const f = await planned();
  let checks = 0;
  await assert.rejects(
    f.deploy({
      assertAuthority: async () => {
        if (++checks === 2) throw new DeploymentError("Stale release");
      },
    }),
    /Stale/,
  );
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["PATCH"],
  );
  assert.equal(f.receipts.at(-1).stage, "ENV_UPDATE_VERIFIED");
});

test("finished API status alone is insufficient: wrong source/applied hashes, failed rollout and stale migration all fail", async () => {
  for (const options of [
    { record: { status: "failed" } },
    { record: { commit: previous } },
    { record: { configuration_hash: null } },
    { applicationHash: "7".repeat(64) },
    { staleMigration: true },
  ]) {
    const f = await planned(options);
    await assert.rejects(f.deploy());
    assert.equal(f.calls.filter((call) => call.method === "POST").length, 1);
    assert.equal(f.receipts.at(-1).status, "RECONCILIATION_REQUIRED");
  }
  const f = await planned();
  const wrong = f.record();
  wrong.configuration_hash = f.plan.previousConfigurationHash;
  assert.throws(
    () => verifyDeploymentRecord(wrong, f.plan),
    /previous applied configuration/,
  );
});

test("already-deployed exact release is read-reconciled without another PATCH or POST", async () => {
  const f = await planned();
  for (const row of f.envs) {
    const app = apps.find((app) => imageKeys[app] === row.key);
    if (app) row.value = nextImages[app];
  }
  f.history[0] = f.record();
  f.app.config_hash = f.history[0].configuration_hash;
  const plan = await planDeployment({
    manifest,
    api: f.api,
    secret,
    runId: 789,
    assertAuthority: async () => {},
    inspect: async () => ({ revision: sha }),
  });
  assert.equal((await f.deploy({ plan })).status, "ALREADY_DEPLOYED");
  assert.ok(f.calls.every((call) => !call.method));
});

test("migration proof must be a fresh timestamped success marker", () => {
  assert.equal(
    migrationSucceeded(
      "2026-11-07T01:00:01.000000000Z Prisma migrate deploy succeeded.",
      "2026-11-07T01:00:00Z",
    ),
    true,
  );
  for (const value of [
    "Prisma migrate deploy succeeded.",
    "2020-01-01T01:00:00Z Prisma migrate deploy succeeded.",
    "2026-11-07T01:00:01Z Migration gate failed.",
  ])
    assert.equal(migrationSucceeded(value, "2026-11-07T01:00:00Z"), false);
});

test("Coolify HTTP adapter enforces reviewed endpoints and never exposes token, env response or logs on errors", async () => {
  const calls = [];
  const client = coolifyClient(secret, {
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({
          message: `private ${secret}`,
          value: "synthetic-db-password",
        }),
        { status: 403 },
      );
    },
  });
  await assert.rejects(
    client(`/applications/${target.applicationUuid}/envs`),
    (error) =>
      !error.message.includes(secret) &&
      !error.message.includes("synthetic-db-password"),
  );
  assert.equal(
    calls[0].url,
    `${target.coolifyOrigin}/api/v1/applications/${target.applicationUuid}/envs`,
  );
  assert.equal(calls[0].init.redirect, "error");
  await assert.rejects(
    client("/applications/wrong-resource/start", { method: "POST", body: {} }),
    /allowlist/,
  );
  await assert.rejects(
    client(`/applications/${target.applicationUuid}/envs/bulk`, {
      method: "PATCH",
      body: { data: [{ key: "CREDENTIAL_SECRET", value: "unsafe" }] },
    }),
    /Only the three/,
  );
  assert.equal(calls.length, 1);
  assert.throws(() => coolifyClient(""), /authority is missing/);
});

test("Coolify GET failures report only the reviewed route template and HTTP status", async () => {
  const app = "/applications/" + target.applicationUuid;
  const routes = [
    ["/version", "/version"],
    [app, "/applications/{applicationUuid}"],
    [app + "/envs", "/applications/{applicationUuid}/envs"],
    [app + "/storages", "/applications/{applicationUuid}/storages"],
    [
      "/deployments/applications/" + target.applicationUuid + "?skip=0&take=20",
      "/deployments/applications/{applicationUuid}",
    ],
    [
      app + "/logs?service_name=migrate&lines=100&show_timestamps=true",
      "/applications/{applicationUuid}/logs",
    ],
    ["/deployments/privateDeployment123", "/deployments/{deploymentUuid}"],
  ];
  for (const [path, template] of routes) {
    const reported = [];
    const client = coolifyClient(secret, {
      onReadFailure: (message) => reported.push(message),
      fetchImpl: async (url, init) => {
        assert.equal(url, target.coolifyOrigin + "/api/v1" + path);
        assert.equal(init.headers.Authorization, "Bearer " + secret);
        return new Response("synthetic-response-body-password", {
          status: 503,
          statusText: "synthetic-status-text",
          headers: { "x-private": "synthetic-response-header" },
        });
      },
    });
    const expected =
      "COOLIFY_READ_FAILED method=GET endpoint=/api/v1" +
      template +
      " http=503 kind=HTTP_ERROR";
    await assert.rejects(client(path), { message: expected });
    assert.deepEqual(reported, [expected]);
  }
});

test("Coolify GET distinguishes missing responses, invalid JSON and failed body reads", async () => {
  const failures = [
    [
      "TIMEOUT",
      "none",
      async () => {
        throw new DOMException("synthetic-private-timeout", "TimeoutError");
      },
    ],
    [
      "TRANSPORT_ERROR",
      "none",
      async () => {
        throw new TypeError("synthetic-private-transport");
      },
    ],
    [
      "INVALID_RESPONSE",
      "200",
      async () => new Response("synthetic-private-json"),
    ],
    [
      "TRANSPORT_ERROR",
      "200",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error("synthetic-private-stream"));
            },
          }),
        ),
    ],
  ];
  for (const [kind, status, fetchImpl] of failures) {
    const reported = [];
    const client = coolifyClient(secret, {
      fetchImpl,
      onReadFailure: (message) => reported.push(message),
    });
    const expected =
      "COOLIFY_READ_FAILED method=GET endpoint=/api/v1/deployments/{deploymentUuid} http=" +
      status +
      " kind=" +
      kind;
    await assert.rejects(client("/deployments/privateDeployment123"), {
      message: expected,
    });
    assert.deepEqual(reported, [expected]);
  }
});

test("read-only availability checks use fixed HTTPS pages and prove the Admin API still requires auth", async () => {
  const calls = [];
  await checkPublicAvailability(async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, "error");
    return url.endsWith("/auth/me")
      ? new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED" } }), {
          status: 401,
        })
      : new Response("page", { status: 200 });
  });
  assert.deepEqual(calls, [
    `${target.adminOrigin}/login`,
    target.invitationOrigin,
    `${target.adminOrigin}/api/admin/auth/me`,
  ]);
  await assert.rejects(
    checkPublicAvailability(async () => new Response("page", { status: 200 })),
    /protected API/,
  );
});

test("production Compose volume and migration dependencies remain exactly the repository contract", () => {
  assertCompose(source);
  const copy = parse(source, { merge: true });
  copy.services.postgres.ports = ["5432:5432"];
  assert.throws(() => assertCompose(stringify(copy)), /host-published/);
  const app = fixture().app;
  assert.doesNotThrow(() => validateResource(app));
});

test("missing production activation or token fails before any network or Coolify configuration access", async () => {
  await assert.rejects(
    execute("plan", {
      GITHUB_REPOSITORY: repository,
      GITHUB_REF: "refs/heads/master",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "workflow_run",
    }),
    /Production is inactive/,
  );
});

test("missing installed applied-hash capability blocks before any mutation", async () => {
  const f = fixture();
  f.app.config_hash = null;
  await assert.rejects(
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      inspect: async () => ({ revision: previous }),
    }),
    /applied configuration hashes/,
  );
  assert.ok(f.calls.every((call) => !call.method));
});

test("routine server status and storage timestamps do not masquerade as protected configuration changes", async () => {
  const f = await planned();
  f.app.destination.server.last_online_at = "2026-11-07T01:00:01Z";
  f.storages.persistent_storages[0].updated_at = "2026-11-07T01:00:01Z";
  assert.equal((await f.deploy()).status, "SUCCESS");
});

function fileStorageApplicationFixture(options) {
  const f = fixture(options);
  Object.assign(f.storages.file_storages[0], {
    content: "synthetic init script",
    resource_type: "App\\Models\\Application",
    resource_id: 42,
    resource: {
      id: 42,
      uuid: f.app.uuid,
      environment_id: 7,
      git_branch: "master",
      config_hash: f.app.config_hash,
      last_online_at: "2026-11-07T01:00:00Z",
      updated_at: "2026-11-07T01:00:00Z",
      settings: { updated_at: "2026-11-07T01:00:00Z" },
    },
  });
  return f;
}

test("file storage application heartbeat timestamps preserve the seal during read-only planning", async () => {
  const f = fileStorageApplicationFixture();
  const plan = () =>
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      inspect: async () => ({ revision: previous }),
    });
  const { protectedConfiguration } = await plan();
  const { resource } = f.storages.file_storages[0];
  const later = "2026-11-07T01:00:01Z";

  for (const field of ["last_online_at", "updated_at"]) {
    resource[field] = later;
    assert.equal(
      (await plan()).protectedConfiguration,
      protectedConfiguration,
      field,
    );
    assert.equal(resource[field], later);
  }
  resource.config_hash = "9".repeat(64);
  resource.status = "running:degraded";
  resource.settings.updated_at = later;
  assert.equal((await plan()).protectedConfiguration, protectedConfiguration);
  f.app.settings.is_force_https_enabled = false;
  assert.notEqual(
    (await plan()).protectedConfiguration,
    protectedConfiguration,
  );
  assert.ok(f.calls.every((call) => !call.method));
});

test("file storage seal preserves contents, paths and resource ownership", () => {
  const { app, storages, envs, history } = fileStorageApplicationFixture();
  const snapshot = {
    app,
    storages,
    envs,
    history,
    document: assertCompose(source),
  };
  const seal = protectedSeal(snapshot, secret);
  const changes = {
    content: (row) => (row.content += " changed"),
    mount_path: (row) => (row.mount_path += ".changed"),
    fs_path: (row) => (row.fs_path += ".changed"),
    fs_path_hash: (row) => (row.fs_path_hash = "0".repeat(64)),
    resource_type: (row) => (row.resource_type = "App\\Models\\Service"),
    resource_id: (row) => (row.resource_id += 1),
    "resource.id": (row) => (row.resource.id += 1),
    "resource.uuid": (row) => (row.resource.uuid = "different-application"),
  };

  for (const [field, change] of Object.entries(changes)) {
    const changed = structuredClone(snapshot);
    change(changed.storages.file_storages[0]);
    assert.notEqual(protectedSeal(changed, secret), seal, field);
  }
});

test("storage seal keeps heartbeat fields for unverified relationships and other storage kinds", () => {
  const { app, storages, envs, history } = fileStorageApplicationFixture();
  const snapshot = {
    app,
    storages,
    envs,
    history,
    document: assertCompose(source),
  };
  const cases = {
    "other resource type": (current, row) => {
      row.resource_type = "App\\Models\\Service";
    },
    "different resource ID": (current, row) => {
      row.resource_id += 1;
    },
    "different application UUID": (current, row) => {
      row.resource.uuid = "different-application";
    },
    "other storage kind": (current, row) => {
      current.file_storages = [];
      current.persistent_storages = [row];
    },
  };

  for (const [scope, configure] of Object.entries(cases)) {
    const before = structuredClone(snapshot);
    const row = before.storages.file_storages[0];
    configure(before.storages, row);
    const seal = protectedSeal(before, secret);
    for (const field of ["last_online_at", "updated_at"]) {
      const original = row.resource[field];
      row.resource[field] = "2026-11-07T01:00:01Z";
      assert.notEqual(
        protectedSeal(before, secret),
        seal,
        `${scope}: ${field}`,
      );
      row.resource[field] = original;
    }
  }
});

test("matching applied deployment is required for the rollback image revision", async () => {
  const f = fixture();
  f.history[0].commit = "c".repeat(40);
  await assert.rejects(
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 789,
      assertAuthority: async () => {},
      inspect: async () => ({ revision: previous }),
    }),
    /not a coordinated release/,
  );
  assert.ok(f.calls.every((call) => !call.method));
});

async function interruptedRollout(options = {}) {
  const f = fixture();
  const old = await planned({}, f);
  const interruptedManifest = options.interruptedManifest ?? manifest;
  const interruptedPlan = await planDeployment({
    manifest: interruptedManifest,
    api: f.api,
    secret,
    runId: 789,
    assertAuthority: async () => {},
    inspect: async () => ({ revision: previous }),
  });
  for (const [app, key] of Object.entries(imageKeys)) {
    f.envs.find((row) => row.key === key).value =
      interruptedPlan.nextImages[app];
  }
  const interrupted = {
    ...f.record(),
    deployment_uuid: "interrupteddeployment001",
    commit: interruptedPlan.sourceSha,
    status: "failed",
    deploy_started_at: null,
    ...options.record,
  };
  f.history.unshift(interrupted);
  const outcome = {
    sourceSha: interruptedPlan.sourceSha,
    releaseId: interruptedPlan.releaseId,
    applicationUuid: interruptedPlan.applicationUuid,
    previousImages: interruptedPlan.previousImages,
    nextImages: interruptedPlan.nextImages,
    deploymentUuid: interrupted.deployment_uuid,
    stage: "DEPLOY_QUEUED",
    status: "RECONCILIATION_REQUIRED",
    ...options.outcome,
  };
  const plan = () =>
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 790,
      assertAuthority: async () => {},
      inspect: async (reference, app) => ({
        revision:
          reference === previousImages[app]
            ? previous
            : interruptedPlan.sourceSha,
      }),
      loadInterruptedRelease: async () => ({
        plan: { ...interruptedPlan, ...options.plan },
        outcome,
      }),
    });
  const deploy = (plan) => old.deploy({ plan, runId: 790 });
  return { ...f, interrupted, plan, deploy };
}

test("recovery resumes the verified pre-start failure with the true rollback refs and no redundant image write", async () => {
  const f = await interruptedRollout();
  const plan = await f.plan();
  assert.deepEqual(plan.previousImages, previousImages);
  assert.deepEqual(plan.configuredImages, nextImages);
  assert.ok(f.calls.every((call) => !call.method));

  const result = await f.deploy(plan);
  assert.equal(result.status, "SUCCESS");
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["POST"],
  );
});

const preCheckoutSshFailure = {
  commit: "HEAD",
  logs: JSON.stringify([
    {
      type: "stderr",
      command: null,
      output: "Deployment failed: SSH command failed with exit code: 255",
    },
  ]),
};

test("a failed unresolved HEAD with a pre-start SSH error recovers through the sealed release receipt", async () => {
  const f = await interruptedRollout({ record: preCheckoutSshFailure });
  const plan = await f.plan();
  assert.deepEqual(plan.previousImages, previousImages);
  assert.equal(plan.interrupted.sourceSha, sha);
  assert.ok(f.calls.every((call) => !call.method));
  const result = await f.deploy(plan);
  assert.equal(result.status, "SUCCESS");
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["POST"],
  );
});

test("an unresolved HEAD requires explicit SSH evidence, no rollout start, and matching artifacts", async () => {
  for (const options of [
    { record: { logs: null } },
    { record: { logs: "invalid JSON" } },
    {
      record: {
        logs: JSON.stringify([
          {
            type: "stdout",
            command: "echo",
            output: "Deployment failed: SSH command failed with exit code: 255",
          },
        ]),
      },
    },
    { record: { status: "cancelled" } },
    { record: { commit: "master" } },
    { record: { deploy_started_at: "2026-12-04T13:27:02Z" } },
    { outcome: { deploymentUuid: "differentdeployment001" } },
    { plan: { seal: "unverified" } },
  ]) {
    const f = await interruptedRollout({
      ...options,
      record: { ...preCheckoutSshFailure, ...options.record },
    });
    await assert.rejects(f.plan(), /interrupted rollout/i);
    assert.ok(f.calls.every((call) => !call.method));
  }
  const f = await interruptedRollout({ record: preCheckoutSshFailure });
  const plan = await f.plan();
  f.interrupted.logs = "[]";
  await assert.rejects(f.deploy(plan), /interrupted rollout/i);
  assert.ok(f.calls.every((call) => !call.method));
});

test("a newer approved release replaces interrupted digests once, including a same-commit republish", async (t) => {
  for (const [label, interruptedSha, record] of [
    ["different commit", "c".repeat(40)],
    [
      "different commit with unresolved SSH checkout",
      "c".repeat(40),
      preCheckoutSshFailure,
    ],
    ["same commit, different digests", previous],
  ]) {
    await t.test(label, async () => {
      const f = await interruptedRollout({
        record,
        interruptedManifest: releaseManifest({
          repository,
          sha: interruptedSha,
          workflowSha: interruptedSha,
          runId: 455,
          runAttempt: 1,
          ciRunId: 122,
          digests: {
            api: `sha256:${"7".repeat(64)}`,
            "admin-web": `sha256:${"8".repeat(64)}`,
            "invitation-web": `sha256:${"9".repeat(64)}`,
          },
        }),
      });
      const plan = await f.plan();
      assert.deepEqual(plan.previousImages, previousImages);
      assert.ok(plan.configuredImages);
      assert.notDeepEqual(plan.configuredImages, nextImages);
      assert.equal((await f.deploy(plan)).status, "SUCCESS");
      const writes = f.calls.filter((call) => call.method);
      assert.deepEqual(
        writes.map((call) => call.method),
        ["PATCH", "POST"],
      );
      assert.deepEqual(
        writes[0].body.data.map(({ value }) => value),
        Object.values(nextImages),
      );
    });
  }
});

test("recovery rejects missing pre-start evidence, mismatched receipts, and subsequent drift", async (t) => {
  for (const options of [
    { record: { deploy_started_at: undefined } },
    { record: { deploy_started_at: "2026-11-07T01:01:00Z" } },
    { record: { status: "cancelled", commit: "HEAD" } },
    { outcome: { deploymentUuid: "anotherdeployment00001" } },
    { plan: { previousImages: nextImages } },
  ]) {
    await t.test(JSON.stringify(options), async () => {
      const f = await interruptedRollout(options);
      await assert.rejects(f.plan(), /interrupted rollout/i);
      assert.ok(f.calls.every((call) => !call.method));
    });
  }
  const f = await interruptedRollout();
  const plan = await f.plan();
  f.interrupted.deploy_started_at = "2026-11-07T01:01:00Z";
  await assert.rejects(f.deploy(plan), /interrupted rollout/i);
  assert.ok(f.calls.every((call) => !call.method));
});

test("an unprovable interrupted rollout names the failed checks without values", async () => {
  for (const [record, codes] of [
    [{ deploy_started_at: "2026-11-07T01:01:00Z" }, "DEPLOY_STARTED"],
    [{ is_api: false }, "NOT_API_DEPLOYMENT"],
    [
      { status: "cancelled-by-user", commit: "d".repeat(40), is_api: false },
      "COMMIT_MISMATCH, NOT_API_DEPLOYMENT",
    ],
  ]) {
    const f = await interruptedRollout({ record });
    await assert.rejects(f.plan(), (error) => {
      assert.match(error.message, /interrupted rollout/i);
      assert.ok(error.message.endsWith(`Failed checks: ${codes}.`));
      assert.doesNotMatch(error.message, /dddd|2026-11-07/);
      return true;
    });
    assert.ok(f.calls.every((call) => !call.method));
  }
});

// Coolify clones master HEAD when the rollout starts, so a merge during an
// approved rollout leaves a finished record naming a newer commit.
async function lateSourceRollout(options = {}) {
  const f = fixture(options.fixture);
  const old = await planned({}, f);
  const approvedSha = "c".repeat(40),
    clonedSha = "d".repeat(40);
  const approvedManifest = releaseManifest({
    repository,
    sha: approvedSha,
    workflowSha: approvedSha,
    runId: 455,
    runAttempt: 1,
    ciRunId: 122,
    digests: {
      api: `sha256:${"7".repeat(64)}`,
      "admin-web": `sha256:${"8".repeat(64)}`,
      "invitation-web": `sha256:${"9".repeat(64)}`,
    },
  });
  const approvedPlan = await planDeployment({
    manifest: approvedManifest,
    api: f.api,
    secret,
    runId: 789,
    assertAuthority: async () => {},
    inspect: async () => ({ revision: previous }),
  });
  for (const [app, key] of Object.entries(imageKeys))
    f.envs.find((row) => row.key === key).value = approvedPlan.nextImages[app];
  options.drift?.(f);
  const finished = {
    ...f.record(),
    deployment_uuid: "latesourcedeployment001",
    commit: clonedSha,
    created_at: "2026-11-07T00:30:00Z",
    configuration_hash: "8".repeat(64),
    ...options.record,
  };
  f.history.unshift(finished);
  f.app.config_hash = finished.configuration_hash;
  const outcome = {
    sourceSha: approvedSha,
    releaseId: approvedPlan.releaseId,
    applicationUuid: approvedPlan.applicationUuid,
    previousImages: approvedPlan.previousImages,
    nextImages: approvedPlan.nextImages,
    deploymentUuid: finished.deployment_uuid,
    stage: "DEPLOY_QUEUED",
    status: "RECONCILIATION_REQUIRED",
    reason: "Deployed Git source does not match the approved release.",
    ...options.outcome,
  };
  const plan = () =>
    planDeployment({
      manifest,
      api: f.api,
      secret,
      runId: 790,
      assertAuthority: async () => {},
      inspect: async (reference, app) => ({
        revision: reference === previousImages[app] ? previous : approvedSha,
      }),
      loadInterruptedRelease: async () => ({
        plan: { ...approvedPlan, ...options.plan },
        outcome,
      }),
    });
  const deploy = (plan) => old.deploy({ plan, runId: 790 });
  return { ...f, approvedPlan, clonedSha, plan, deploy };
}

test("a finished rollout that cloned a newer master reconciles through the sealed receipt", async () => {
  const f = await lateSourceRollout();
  const plan = await f.plan();
  assert.deepEqual(plan.previousImages, f.approvedPlan.nextImages);
  // The cloned commit's code never ran: the rollback images set the floor.
  assert.equal(plan.previousSourceSha, f.approvedPlan.sourceSha);
  assert.equal(plan.reconciled.sourceSha, f.approvedPlan.sourceSha);
  assert.equal(plan.interrupted, undefined);
  assert.ok(f.calls.every((call) => !call.method));

  assert.equal((await f.deploy(plan)).status, "SUCCESS");
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["PATCH", "POST"],
  );
});

test("a finished newer-source rollout needs the exact receipt, unchanged configuration and fresh migration", async (t) => {
  for (const [label, options] of [
    [
      "other failure reason",
      {
        outcome: {
          reason: "Production configuration drifted during deployment.",
        },
      },
    ],
    [
      "other deployment",
      { outcome: { deploymentUuid: "otherdeployment000001" } },
    ],
    ["other stage", { outcome: { stage: "VERIFIED" } }],
    ["unsealed plan", { plan: { seal: "unverified" } }],
    [
      "changed protected configuration",
      {
        drift: (f) => {
          f.envs.find((row) => row.key === "CREDENTIAL_SECRET").value =
            "changed-after-approval";
        },
      },
    ],
    ["stale migration", { fixture: { staleMigration: true } }],
    ["other rollback receipt", { outcome: { previousImages: nextImages } }],
    [
      "superseded by another deployment",
      {
        drift: (f) =>
          f.history.unshift({
            ...f.history[0],
            deployment_uuid: "operatorchange0000000001",
          }),
      },
    ],
    [
      "configuration hash never applied",
      { record: { configuration_hash: "4".repeat(64) } },
    ],
    ["non-API deployment", { record: { is_api: false } }],
    ["MCP deployment", { record: { is_mcp: true } }],
    ["rollback deployment", { record: { rollback: true } }],
  ]) {
    await t.test(label, async () => {
      const f = await lateSourceRollout(options);
      await assert.rejects(f.plan(), /cannot be reconciled/);
      assert.ok(f.calls.every((call) => !call.method));
    });
  }
});

test("a changed latest deployment blocks a stale plan before writes", async () => {
  const f = await planned();
  f.history.unshift({
    ...f.history[0],
    deployment_uuid: "operatorchange0000000001",
    status: "failed",
  });
  await assert.rejects(f.deploy(), /DEPLOYMENT_HISTORY_CHANGED/);
  assert.ok(f.calls.every((call) => !call.method));
});

test("the fresh deployment must own the applied state and can tolerate storage-owner runtime drift", async () => {
  const base = fileStorageApplicationFixture();
  const f = await planned({}, base);
  let afterStart = false;
  const api = async (path, init) => {
    if (init?.method === "POST") afterStart = true;
    if (afterStart && path.endsWith("/storages")) {
      const owner = f.storages.file_storages[0].resource;
      owner.config_hash = "9".repeat(64);
      owner.status = "running:healthy";
      owner.last_online_at = "2026-11-07T01:00:15Z";
    }
    return f.api(path, init);
  };
  const outcome = await f.deploy({ api });
  assert.equal(outcome.status, "SUCCESS");
  assert.equal(outcome.configurationHash, "9".repeat(64));
});

test("a newer rollout prevents an earlier successful deployment from proving current state", async () => {
  const f = await planned();
  let afterStart = false;
  const api = async (path, init) => {
    if (init?.method === "POST") afterStart = true;
    const result = await f.api(path, init);
    if (afterStart && path.startsWith("/deployments/applications/"))
      result.deployments.unshift({
        ...f.record(),
        deployment_uuid: "neweroperator0000000001",
        status: "in_progress",
      });
    return result;
  };
  await assert.rejects(f.deploy({ api }), /superseded the requested rollout/);
  assert.equal(f.receipts.at(-1).status, "RECONCILIATION_REQUIRED");
  assert.equal(f.calls.filter((call) => call.method === "POST").length, 1);
});

test("a lost start acknowledgement can reconcile a delayed queue record without resending POST", async () => {
  const f = await planned({ postLost: true });
  let afterStart = false,
    firstHistory = true,
    waits = 0;
  const api = async (path, init) => {
    if (init?.method === "POST") afterStart = true;
    const value = await f.api(path, init);
    if (
      afterStart &&
      firstHistory &&
      path.startsWith("/deployments/applications/")
    ) {
      firstHistory = false;
      return { deployments: value.deployments.slice(1) };
    }
    return value;
  };
  const outcome = await f.deploy({
    api,
    maxPolls: 3,
    wait: async () => {
      waits++;
    },
  });
  assert.equal(outcome.status, "SUCCESS");
  assert.equal(waits, 1);
  assert.deepEqual(
    f.calls.filter((call) => call.method).map((call) => call.method),
    ["PATCH", "POST"],
  );
});

test("a failed Coolify GET after the rollout was queued records a safe reason without repeating any request", async () => {
  const f = await planned();
  const reported = [];
  const requests = [];
  const deploymentPath = "/deployments/" + f.record().deployment_uuid;
  const api = coolifyClient(secret, {
    onReadFailure: (message) => reported.push(message),
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      const path = parsed.pathname.replace(/^\/api\/v1/, "") + parsed.search;
      requests.push({ method: init.method, path });
      if (path === deploymentPath)
        return new Response("synthetic-private-release-data", {
          status: 502,
          headers: { "x-private": "synthetic-private-header" },
        });
      const value = await f.api(
        path,
        init.body ? { method: init.method, body: JSON.parse(init.body) } : {},
      );
      return path === "/version" ? new Response(value) : Response.json(value);
    },
  });
  await assert.rejects(f.deploy({ api }), /http=502 kind=HTTP_ERROR/);
  const outcome = f.receipts.at(-1);
  assert.equal(outcome.stage, "DEPLOY_QUEUED");
  assert.equal(outcome.status, "RECONCILIATION_REQUIRED");
  assert.equal(outcome.deploymentUuid, f.record().deployment_uuid);
  assert.equal(
    outcome.reason,
    "COOLIFY_READ_FAILED method=GET endpoint=/api/v1/deployments/{deploymentUuid} http=502 kind=HTTP_ERROR",
  );
  assert.deepEqual(reported, [outcome.reason]);
  assert.deepEqual(
    requests
      .filter(({ method }) => method !== "GET")
      .map(({ method }) => method),
    ["PATCH", "POST"],
  );
  assert.equal(
    requests.filter(({ path }) => path === deploymentPath).length,
    1,
  );
  assert.doesNotMatch(
    JSON.stringify(outcome),
    /synthetic-private|synthetic-coolify-authority/,
  );
});

test("reviewed Coolify queue-full rejects the start without searching for a different deployment", async () => {
  const f = await planned();
  const requests = [];
  const api = coolifyClient(secret, {
    onReadFailure: () => assert.fail("A rejected POST is not a GET failure"),
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      const path = parsed.pathname.replace(/^\/api\/v1/, "") + parsed.search;
      requests.push({ method: init.method, path });
      if (init.method === "POST") return new Response(secret, { status: 429 });
      const value = await f.api(
        path,
        init.method === "PATCH"
          ? { method: "PATCH", body: JSON.parse(init.body) }
          : {},
      );
      return path === "/version" ? new Response(value) : Response.json(value);
    },
  });
  await assert.rejects(f.deploy({ api }), /DEPLOY_QUEUE_FULL.*queue is full/);
  assert.equal(requests.at(-1).method, "POST");
  assert.equal(requests.filter((r) => r.method === "POST").length, 1);
  assert.equal(f.receipts.at(-1).deploymentUuid, null);
  assert.ok(!JSON.stringify(f.receipts).includes(secret));
});

test("a returned duplicate ID or a non-API deployment cannot be adopted", async () => {
  const duplicate = await planned({ queueUuid: "previousdeployment0000001" });
  await assert.rejects(duplicate.deploy(), /UUID was reused/);
  const manual = await planned({ record: { is_api: false, is_mcp: true } });
  await assert.rejects(manual.deploy(), /different deployment/);
  for (const f of [duplicate, manual]) {
    assert.equal(f.calls.filter((call) => call.method === "POST").length, 1);
    assert.equal(f.receipts.at(-1).status, "RECONCILIATION_REQUIRED");
  }
});

test("unexpected transport or library exceptions cannot put secrets into a receipt or public error", async () => {
  const f = await planned();
  await assert.rejects(
    f.deploy({
      externalHealth: async () => {
        throw Error(secret + " synthetic-db-password");
      },
    }),
    (error) =>
      !error.message.includes(secret) &&
      !error.message.includes("synthetic-db-password"),
  );
  const output = JSON.stringify(f.receipts);
  assert.ok(
    !output.includes(secret) && !output.includes("synthetic-db-password"),
  );
  assert.equal(
    f.receipts.at(-1).reason,
    "Authority or external verification failed; sensitive details omitted.",
  );
});

// Diverged-history guard through the checked-in plan/deploy entry point.
// Synthetic commit graph: O is served, N is its rewritten same-tree copy.
const O = previous,
  N = sha,
  rewrittenRoot = "c0".repeat(20),
  N2 = "c".repeat(40),
  O2 = "d".repeat(40),
  I = "e".repeat(40),
  X = "f".repeat(40),
  // An empty commit on top of N: same tree, but N is behind it.
  E = "a1".repeat(20);
const graph = {
  ["0".repeat(40)]: { tree: "10".repeat(20), parents: [] },
  [O]: { tree: "11".repeat(20), parents: ["0".repeat(40)] },
  [rewrittenRoot]: { tree: "10".repeat(20), parents: [] },
  [N]: { tree: "11".repeat(20), parents: [rewrittenRoot] },
  [N2]: { tree: "12".repeat(20), parents: [N] },
  [O2]: { tree: "13".repeat(20), parents: [O] },
  [I]: { tree: "11".repeat(20), parents: ["0".repeat(40)] },
  [X]: { tree: "14".repeat(20), parents: [rewrittenRoot] },
  [E]: { tree: "11".repeat(20), parents: [N] },
};
const lineage = (commit) => [commit, ...graph[commit].parents.flatMap(lineage)];
const pair = (from, to) => `history-transition ${from} ${to}`;
const approval = (
  comment,
  {
    user = owner,
    environment = { id: 7, name: "production" },
    state = "approved",
  } = {},
) => ({ state, comment, user: { ...user }, environments: [environment] });
const leak = /synthetic-secret|private\.invalid|synthetic-coolify/;

function fakeGitHub(world) {
  return (path) => {
    world.reads.push(path);
    const override = world.override?.(path);
    if (override === 500) return new Response(leak.source, { status: 500 });
    if (override) return override;
    if (path === "/environments/production")
      return {
        id: 7,
        name: "production",
        protection_rules: [
          {
            type: "required_reviewers",
            reviewers: [{ type: "User", reviewer: owner }],
          },
        ],
        deployment_branch_policy: {
          protected_branches: false,
          custom_branch_policies: true,
        },
      };
    if (path === "/environments/production/deployment-branch-policies")
      return { branch_policies: [{ name: "master", type: "branch" }] };
    let match = path.match(/^\/actions\/runs\/(\d+)$/);
    if (match)
      return {
        path: ".github/workflows/production-deploy.yml",
        head_branch: "master",
        head_repository: { full_name: repository },
        event: "workflow_run",
        run_attempt: 1,
      };
    match = path.match(/^\/actions\/runs\/(\d+)\/approvals$/);
    if (match) return world.approvals(match[1]);
    if (path === "/git/ref/heads/master")
      return {
        ref: "refs/heads/master",
        object: { type: "commit", sha: world.next },
      };
    match = path.match(/^\/compare\/([a-f0-9]{40})\.\.\.([a-f0-9]{40})$/);
    if (match && graph[match[1]] && graph[match[2]]) {
      const [, base, head] = match;
      let status = "diverged";
      if (base === head) status = "identical";
      else if (lineage(head).includes(base)) status = "ahead";
      else if (lineage(base).includes(head)) status = "behind";
      return { base_commit: { sha: base }, status };
    }
    if (path.startsWith("/actions/workflows/ci.yml/runs?"))
      return {
        workflow_runs: [
          {
            id: 123,
            head_sha: world.next,
            head_branch: "master",
            event: "push",
            status: "completed",
            conclusion: "success",
            head_repository: { full_name: repository },
          },
        ],
      };
    if (path === "/actions/runs/123/jobs?per_page=100")
      return {
        jobs: ["validate", "containers", "ready"].map((name) => ({
          name,
          status: "completed",
          conclusion: "success",
        })),
      };
    match = path.match(/^\/git\/commits\/([a-f0-9]{40})$/);
    if (match && graph[match[1]])
      return { sha: match[1], tree: { sha: graph[match[1]].tree } };
    return new Response("{}", { status: 404 });
  };
}

// One production workflow run (one GITHUB_RUN_ID) against a Coolify fake that
// serves world.serving. Steps are actions or callbacks between jobs.
async function runRelease(t, world, f, steps = ["plan", "deploy"]) {
  const directory = await mkdtemp(join(tmpdir(), "invitation-history-test-"));
  t.after(() => rm(directory, { recursive: true }));
  await writeFile(
    join(directory, "event.json"),
    JSON.stringify({
      workflow_run: {
        id: 456,
        head_branch: "master",
        head_repository: { full_name: repository },
        path: ".github/workflows/image-release.yml",
        status: "completed",
        conclusion: "success",
      },
    }),
  );
  const env = {
    GITHUB_REPOSITORY: repository,
    GITHUB_REF: "refs/heads/master",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_EVENT_NAME: "workflow_run",
    GITHUB_EVENT_PATH: join(directory, "event.json"),
    GITHUB_STEP_SUMMARY: join(directory, "summary"),
    GITHUB_RUN_ID: "789",
    RELEASE_RUN_ID: "456",
    GH_TOKEN: "synthetic-secret",
    PRODUCTION_DEPLOYMENT_ENABLED: "true",
    COOLIFY_API_TOKEN: secret,
  };
  const release = releaseManifest({
    repository,
    sha: world.next,
    workflowSha: world.next,
    runId: 456,
    runAttempt: 1,
    ciRunId: 123,
    digests: {
      api: `sha256:${"1".repeat(64)}`,
      "admin-web": `sha256:${"2".repeat(64)}`,
      "invitation-web": `sha256:${"3".repeat(64)}`,
    },
  });
  const dependencies = {
    loadRelease: async () => ({
      manifest: release,
      artifactDigest: `sha256:${"b".repeat(64)}`,
    }),
    verifyRegistry: async () => {},
    inspect: async (reference) => ({
      revision: Object.values(previousImages).includes(reference)
        ? world.serving
        : world.next,
    }),
  };
  const gh = fakeGitHub(world);
  const githubPrefix = `https://api.github.com/repos/${repository}`;
  const coolifyPrefix = `${target.coolifyOrigin}/api/v1`;
  const network = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.startsWith(githubPrefix)) {
      const value = gh(url.slice(githubPrefix.length));
      return value instanceof Response ? value : Response.json(value);
    }
    if (url.startsWith(coolifyPrefix)) {
      const path = url.slice(coolifyPrefix.length);
      const value = await f.api(
        path,
        init.method === "GET"
          ? {}
          : { method: init.method, body: JSON.parse(init.body) },
      );
      return path === "/version"
        ? new Response(value)
        : Response.json(value, { status: init.method === "PATCH" ? 201 : 200 });
    }
    if (url === `${target.adminOrigin}/api/admin/auth/me`)
      return Response.json(
        { error: { code: "UNAUTHENTICATED" } },
        { status: 401 },
      );
    if ([`${target.adminOrigin}/login`, target.invitationOrigin].includes(url))
      return new Response("ok");
    assert.fail("Unexpected network");
  });
  const cwd = process.cwd();
  process.chdir(directory);
  let error;
  try {
    for (const step of steps)
      await (typeof step === "function"
        ? step()
        : execute(step, env, dependencies));
  } catch (caught) {
    error = caught;
  } finally {
    process.chdir(cwd);
    network.mock.restore();
  }
  const receipt = (name) =>
    readFile(join(directory, "production-receipt", name), "utf8").then(
      JSON.parse,
      () => undefined,
    );
  return {
    error,
    plan: await receipt("plan.json"),
    outcome: await receipt("outcome.json"),
    summary: await readFile(env.GITHUB_STEP_SUMMARY, "utf8").catch(() => ""),
  };
}

function production(serving, next, approvals, options = {}) {
  const f = fixture({ ...options, record: { commit: next } });
  f.history[0].commit = serving;
  const world = {
    serving,
    next,
    reads: [],
    approvals: typeof approvals === "function" ? approvals : () => approvals,
  };
  return { f, world };
}

const writes = (f) =>
  f.calls.filter((call) => call.method).map((call) => call.method);

test("ordinary releases deploy by ancestry and never read history-transition evidence", async (t) => {
  const { f, world } = production(O, O2, [approval("")]);
  const result = await runRelease(t, world, f);
  assert.equal(result.error, undefined);
  assert.equal(result.outcome.status, "SUCCESS");
  assert.deepEqual(writes(f), ["PATCH", "POST"]);
  assert.ok(world.reads.every((path) => !path.startsWith("/git/commits/")));
});

test("an approved forward transition and its reverse on a separate run each permit the next ordinary release", async (t) => {
  for (const [serving, next, comment, expected] of [
    [O, N, pair(O, N), "SUCCESS"],
    [N, N2, "", "SUCCESS"],
    // The forward approval never authorizes the reverse direction.
    [N, O, pair(O, N), "REFUSED"],
    [N, O, pair(N, O), "SUCCESS"],
    [O, O2, "", "SUCCESS"],
  ]) {
    const { f, world } = production(serving, next, [approval(comment)]);
    const result = await runRelease(t, world, f);
    if (expected === "SUCCESS") {
      assert.equal(result.error, undefined);
      assert.equal(result.outcome.status, "SUCCESS");
      assert.deepEqual(writes(f), ["PATCH", "POST"]);
    } else {
      assert.match(result.error.message, /exact OWNER-approved same-tree/);
      assert.equal(result.plan, undefined);
      assert.deepEqual(writes(f), []);
    }
  }
});

test("wrong pair, impostor, direction, run, reviewer, environment, ambiguity or tree refuse before any write", async (t) => {
  const stranger = { login: "someone-else", id: 1 };
  const commit = (sha, body) => (path) =>
    path === `/git/commits/${sha}` ? body : undefined;
  for (const [serving, next, approvals, override] of [
    [O, I, [approval(pair(O, N))]],
    [I, N, [approval(pair(O, N))]],
    [O, N, [approval(pair(N, O))]],
    [O, N, [approval("")]],
    [O, N, [approval(null)]],
    [O, N, (run) => [approval(run === "790" ? pair(O, N) : "")]],
    [O, N, [approval(""), approval(pair(O, N), { user: stranger })]],
    [O, N, [approval(pair(O, N), { user: { ...owner, id: 2 } })]],
    [
      O,
      N,
      [
        approval(""),
        approval(pair(O, N), { environment: { id: 8, name: "staging" } }),
      ],
    ],
    [O, N, [approval(`${pair(O, N)}\n${pair(O, N)}`)]],
    [O, N, [approval(pair(O, N)), approval(pair(O, N))]],
    [O, N, [approval(`${pair(O, N)}\n${pair(O, I)}`)]],
    [O, N, [approval(pair(O.slice(0, 12), N))]],
    [O, N, [approval(pair(O.toUpperCase(), N))]],
    [O, N, [approval(`${pair(O, N)} please`)]],
    [O, N, [approval(pair(O, N), { state: "rejected" })]],
    [O, X, [approval(pair(O, X))]],
    [N2, N, [approval(pair(N2, N))]],
    [E, N, [approval(pair(E, N))]],
    [O, N, [approval(""), approval(pair(O, N), { user: { ...owner, id: 2 } })]],
    [
      O,
      N,
      [approval(pair(O, N))],
      (path) =>
        path === `/compare/${O}...${N}` && {
          base_commit: { sha: I },
          status: "diverged",
        },
    ],
    [
      O,
      N,
      [approval(pair(O, N))],
      commit(O, { sha: I, tree: { sha: graph[O].tree } }),
    ],
    [
      O,
      N,
      [approval(pair(O, N))],
      commit(N, { sha: I, tree: { sha: graph[N].tree } }),
    ],
    [
      O,
      N,
      [approval(pair(O, N))],
      (path) =>
        path.startsWith("/git/commits/")
          ? { sha: path.slice(-40), tree: { sha: "malformed" } }
          : undefined,
    ],
    [O, N, [approval(pair(O, N))], commit(O, 500)],
    [
      O,
      N,
      [approval(pair(O, N))],
      (path) => path.endsWith("/approvals") && 500,
    ],
  ]) {
    const { f, world } = production(serving, next, approvals);
    world.override = override;
    const result = await runRelease(t, world, f);
    assert.ok(result.error, `${serving}...${next} must be refused`);
    assert.match(
      result.error.message,
      /exact OWNER-approved same-tree|approval from OWNER|response details omitted/,
    );
    assert.doesNotMatch(String(result.error.stack) + result.summary, leak);
    assert.equal(result.plan, undefined);
    assert.deepEqual(writes(f), []);
  }
});

test("history evidence that changes or disappears before the image update leaves production untouched", async (t) => {
  for (const change of [
    (world) => (world.approvals = () => [approval("")]),
    (world) => (world.override = (path) => path.endsWith("/approvals") && 500),
    (world) =>
      (world.override = (path) => path.startsWith("/git/commits/") && 500),
  ]) {
    const { f, world } = production(O, N, [approval(pair(O, N))]);
    const result = await runRelease(t, world, f, [
      "plan",
      () => change(world),
      "deploy",
    ]);
    assert.ok(result.plan);
    assert.ok(result.error);
    assert.deepEqual(writes(f), []);
    if (result.outcome)
      assert.deepEqual(
        [result.outcome.stage, result.outcome.status],
        ["PREFLIGHT", "BLOCKED"],
      );
    assert.doesNotMatch(
      String(result.error.stack) +
        result.summary +
        JSON.stringify(result.outcome),
      leak,
    );
  }
});

test("history evidence that changes after the image update never starts deployment and keeps rollback evidence", async (t) => {
  for (const [change, reason] of [
    [
      (world, patched) =>
        (world.approvals = () => [approval(patched() ? "" : pair(O, N))]),
      /exact OWNER-approved same-tree/,
    ],
    [
      (world, patched) =>
        (world.override = (path) =>
          patched() && path.endsWith("/approvals") && 500),
      /sensitive details omitted/,
    ],
    [
      (world, patched) =>
        (world.override = (path) =>
          patched() && path.startsWith("/git/commits/") && 500),
      /sensitive details omitted/,
    ],
  ]) {
    const { f, world } = production(O, N, [approval(pair(O, N))]);
    change(world, () => writes(f).includes("PATCH"));
    const result = await runRelease(t, world, f);
    assert.deepEqual(writes(f), ["PATCH"]);
    assert.deepEqual(
      [
        result.outcome.stage,
        result.outcome.status,
        result.outcome.deploymentUuid,
      ],
      ["ENV_UPDATE_VERIFIED", "RECONCILIATION_REQUIRED", null],
    );
    assert.match(result.outcome.reason, reason);
    assert.deepEqual(result.outcome.previousImages, previousImages);
    assert.deepEqual(result.outcome.nextImages, nextImages);
    assert.match(result.summary, /reconciliation required/);
    assert.doesNotMatch(result.summary + JSON.stringify(result.outcome), leak);
    // Configured images moved while Coolify still serves O.
    assert.equal(f.history[0].commit, O);

    // A fresh run may not deploy over the unreconciled configuration.
    world.approvals = () => [approval(pair(O, N))];
    world.override = undefined;
    const blocked = await runRelease(t, world, f);
    assert.ok(blocked.error);
    assert.equal(blocked.plan, undefined);
    assert.deepEqual(writes(f), ["PATCH"]);

    // Restoring the recorded previous digests returns planning to normal.
    for (const app of apps)
      f.envs.find((row) => row.key === imageKeys[app]).value =
        result.outcome.previousImages[app];
    const recovered = await runRelease(t, world, f);
    assert.equal(recovered.error, undefined);
    assert.equal(recovered.outcome.status, "SUCCESS");
    assert.deepEqual(writes(f), ["PATCH", "PATCH", "POST"]);
  }
});

test("lost responses during an approved transition start one deployment and a fresh run reconciles without writes", async (t) => {
  const { f, world } = production(O, N, [approval(pair(O, N))], {
    updateLost: true,
    postLost: true,
  });
  const first = await runRelease(t, world, f);
  assert.equal(first.error, undefined);
  assert.equal(first.outcome.status, "SUCCESS");
  assert.deepEqual(writes(f), ["PATCH", "POST"]);
  world.serving = N;
  const again = await runRelease(t, world, f);
  assert.equal(again.error, undefined);
  assert.equal(again.outcome.status, "ALREADY_DEPLOYED");
  assert.deepEqual(writes(f), ["PATCH", "POST"]);
});
