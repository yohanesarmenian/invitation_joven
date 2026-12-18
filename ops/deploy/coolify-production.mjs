import { createHash, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import {
  apps,
  imageKeys,
  repository,
  shaPattern,
} from "./release-authority.mjs";

export const target = JSON.parse(
  await readFile(new URL("./production-target.json", import.meta.url), "utf8"),
);
const approvedCompose = parse(
  await readFile(
    new URL("../../compose.production.yaml", import.meta.url),
    "utf8",
  ),
  { merge: true },
);
export class DeploymentError extends Error {}
class QueueFullError extends DeploymentError {}

export const appliedConfigurationHashPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-zA-Z0-9]{8,64}$/;
const blank = (value) => value === undefined || value === null || value === "";
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}
function seal(value, secret) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}
function compose(raw) {
  try {
    const document = parse(raw, { merge: true, maxAliasCount: 100 });
    if (!document?.services) throw new DeploymentError();
    return document;
  } catch {
    throw new DeploymentError(
      "Coolify Compose content is unreadable or invalid.",
    );
  }
}

export function assertCompose(raw) {
  const document = compose(raw),
    s = document.services;
  if (
    !s.postgres ||
    !s.migrate ||
    !s.api ||
    !s["admin-web"] ||
    !s["invitation-web"]
  )
    throw new DeploymentError("Production services are missing.");
  if (
    Object.values(s).some(
      (service) => service.build || service.profiles || service.ports?.length,
    )
  )
    throw new DeploymentError(
      "Unexpected builds, profiles or host-published ports in production Compose.",
    );
  if (
    s.migrate.image !== "${API_IMAGE:?Set immutable API image digest}" ||
    s.api.image !== s.migrate.image ||
    s["admin-web"].image !==
      "${ADMIN_WEB_IMAGE:?Set immutable admin web image digest}" ||
    s["invitation-web"].image !==
      "${INVITATION_WEB_IMAGE:?Set immutable invitation web image digest}" ||
    s.migrate.restart !== "no" ||
    !isDeepStrictEqual(s.migrate.command, [
      "node",
      "/workspace/ops/deploy/migrate.mjs",
    ]) ||
    s.migrate.depends_on?.postgres?.condition !== "service_healthy" ||
    s.api.depends_on?.postgres?.condition !== "service_healthy" ||
    s.api.depends_on?.migrate?.condition !== "service_completed_successfully" ||
    s["admin-web"].depends_on?.api?.condition !== "service_healthy" ||
    s["invitation-web"].depends_on?.api?.condition !== "service_healthy" ||
    document.networks?.database?.internal !== true ||
    !isDeepStrictEqual(s.postgres.networks, ["database"]) ||
    !s.postgres.volumes?.includes(
      "invitation_postgres_data:/var/lib/postgresql",
    ) ||
    !Object.hasOwn(document.volumes ?? {}, "invitation_postgres_data") ||
    s.api.environment?.NODE_ENV !== "production" ||
    s["admin-web"].environment?.ADMIN_API_INTERNAL_BASE_URL !==
      "http://api:4000" ||
    s["invitation-web"].environment?.INVITATION_API_BASE_URL !==
      "http://api:4000" ||
    [s.api, s["admin-web"], s["invitation-web"]].some(
      (service) =>
        service.command ||
        service.entrypoint ||
        service.exclude_from_hc ||
        service.healthcheck?.disable,
    )
  )
    throw new DeploymentError(
      "PostgreSQL volume, migration or application health dependency contract changed.",
    );
  for (const name of ["postgres", "migrate", ...apps]) {
    const actual = structuredClone(s[name]);
    // Coolify's optional one-shot exclusion does not change native startup.
    if (name === "migrate" && actual.exclude_from_hc === true)
      delete actual.exclude_from_hc;
    if (!isDeepStrictEqual(actual, approvedCompose.services[name]))
      throw new DeploymentError(
        "Core production service differs from reviewed repository Compose.",
      );
  }
  if (
    !isDeepStrictEqual(
      document.networks.database,
      approvedCompose.networks.database,
    ) ||
    !isDeepStrictEqual(
      document.volumes.invitation_postgres_data,
      approvedCompose.volumes.invitation_postgres_data,
    )
  )
    throw new DeploymentError(
      "Production database network or volume definition changed.",
    );
  return document;
}

export function coolifyClient(
  token,
  { fetchImpl = fetch, onReadFailure } = {},
) {
  if (!token || /[\r\n]/.test(token))
    throw new DeploymentError("Coolify API authority is missing.");
  const appPath = `/applications/${target.applicationUuid}`;
  const readEndpoints = new Map([
    ["/version", "/version"],
    [appPath, "/applications/{applicationUuid}"],
    [`${appPath}/envs`, "/applications/{applicationUuid}/envs"],
    [`${appPath}/storages`, "/applications/{applicationUuid}/storages"],
    [
      `/deployments/applications/${target.applicationUuid}?skip=0&take=20`,
      "/deployments/applications/{applicationUuid}",
    ],
    [
      `${appPath}/logs?service_name=migrate&lines=100&show_timestamps=true`,
      "/applications/{applicationUuid}/logs",
    ],
  ]);
  return async (path, { method = "GET", body, text = false } = {}) => {
    // Use the same allowlist for authorization and the sanitized route label.
    const endpoint =
      method === "GET" &&
      (readEndpoints.get(path) ??
        (/^\/deployments\/[a-zA-Z0-9]{8,64}$/.test(path)
          ? "/deployments/{deploymentUuid}"
          : undefined));
    const allowed =
      endpoint ||
      (method === "PATCH" && path === `${appPath}/envs/bulk`) ||
      (method === "POST" && path === `${appPath}/start`);
    if (!allowed)
      throw new DeploymentError(
        "Coolify operation is outside the production release allowlist.",
      );
    if (
      method === "PATCH" &&
      (!Array.isArray(body?.data) ||
        body.data.length !== 3 ||
        !isDeepStrictEqual(
          body.data.map((item) => item.key).sort(),
          Object.values(imageKeys).sort(),
        ) ||
        body.data.some(
          (item) =>
            Object.keys(item).sort().join(",") !== "is_preview,key,value" ||
            item.is_preview !== false ||
            !apps.some(
              (app) =>
                imageKeys[app] === item.key &&
                typeof item.value === "string" &&
                item.value.startsWith(`ghcr.io/${repository}/${app}@sha256:`) &&
                /^[a-f0-9]{64}$/.test(item.value.split("@sha256:")[1] ?? ""),
            ),
        ))
    )
      throw new DeploymentError(
        "Only the three existing production image values may be updated.",
      );
    if (
      method === "POST" &&
      !isDeepStrictEqual(body, { force: false, instant_deploy: false })
    )
      throw new DeploymentError("Unexpected deployment request options.");
    const signal = AbortSignal.timeout(30_000);
    let response;
    try {
      response = await fetchImpl(`${target.coolifyOrigin}/api/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal,
      });
      if (method === "POST" && response.status === 429)
        throw new QueueFullError(
          "Coolify rejected the start because its deployment queue is full.",
        );
      if (!response.ok) throw new DeploymentError();
      return text ? await response.text() : await response.json();
    } catch (error) {
      if (error instanceof QueueFullError) throw error;
      if (endpoint) {
        let kind = "TRANSPORT_ERROR";
        if (response?.ok === false) kind = "HTTP_ERROR";
        else if (
          signal.aborted ||
          (error instanceof DOMException && error.name === "TimeoutError")
        )
          kind = "TIMEOUT";
        else if (response?.ok && !text && error instanceof SyntaxError)
          kind = "INVALID_RESPONSE";
        const status = response?.status;
        const http =
          Number.isInteger(status) && status >= 100 && status <= 599
            ? status
            : "none";
        const message = `COOLIFY_READ_FAILED method=GET endpoint=/api/v1${endpoint} http=${http} kind=${kind}`;
        onReadFailure?.(message);
        throw new DeploymentError(message);
      }
      throw new DeploymentError(
        "Coolify mutation outcome requires reconciliation; sensitive details omitted.",
      );
    }
  };
}

function imagesFrom(envs) {
  const images = {};
  for (const app of apps) {
    const rows = envs.filter(
      (row) => row.key === imageKeys[app] && row.is_preview === false,
    );
    if (
      rows.length !== 1 ||
      rows[0].is_shown_once ||
      typeof rows[0].value !== "string" ||
      !rows[0].value.startsWith(`ghcr.io/${repository}/${app}@sha256:`) ||
      !/^[a-f0-9]{64}$/.test(rows[0].value.split("@sha256:")[1] ?? "")
    )
      throw new DeploymentError(
        "Current production must contain three unique readable immutable image references.",
      );
    images[app] = rows[0].value;
  }
  return images;
}

export function validateResource(app) {
  if (
    app?.uuid !== target.applicationUuid ||
    app.build_pack !== "dockercompose" ||
    app.destination?.server?.uuid !== target.serverUuid ||
    ![
      repository,
      `https://github.com/${repository}`,
      `https://github.com/${repository}.git`,
    ].includes(app.git_repository) ||
    app.git_branch !== "master" ||
    (!blank(app.git_commit_sha) && app.git_commit_sha !== "HEAD") ||
    app.base_directory !== "/" ||
    app.docker_compose_location !== target.composeLocation ||
    app.settings?.is_auto_deploy_enabled !== false ||
    app.settings?.is_preserve_repository_enabled !== true ||
    app.settings?.is_raw_compose_deployment_enabled !== false ||
    app.settings?.is_preview_deployments_enabled !== false ||
    app.settings?.connect_to_docker_network !== false ||
    app.additional_servers_count !== 0 ||
    !blank(app.docker_compose_custom_build_command) ||
    ![undefined, null, "", "docker compose up -d"].includes(
      app.docker_compose_custom_start_command,
    ) ||
    !blank(app.pre_deployment_command) ||
    !blank(app.post_deployment_command) ||
    app.additional_servers?.length
  )
    throw new DeploymentError(
      "Unexpected Coolify resource, server, source, webhook or startup settings. No write allowed.",
    );
  const document = assertCompose(app.docker_compose_raw);
  let domains;
  try {
    domains =
      typeof app.docker_compose_domains === "string"
        ? JSON.parse(app.docker_compose_domains)
        : app.docker_compose_domains;
  } catch {
    throw new DeploymentError("Production domain mapping is unreadable.");
  }
  for (const [name, expected] of [
    ["admin-web", target.adminOrigin],
    ["invitation-web", target.invitationOrigin],
  ]) {
    const domain = domains?.[name]?.domain;
    if (
      domain !== expected &&
      domain !== `${expected}:${name === "admin-web" ? 3001 : 3000}`
    )
      throw new DeploymentError(
        "Production public domains differ from the approved resource.",
      );
  }
  if (!blank(domains?.api?.domain) || !blank(domains?.postgres?.domain))
    throw new DeploymentError(
      "API and PostgreSQL must not have public domains.",
    );
  return document;
}

export const sourceImages = Object.freeze({
  api: "ghcr.io/yohanesarmenian/invitation_joven/api@sha256:50b63ed30f9a303845081b3d7599d98514e78b703c3cdba02ff603e6d1fcf3dd",
  "admin-web":
    "ghcr.io/yohanesarmenian/invitation_joven/admin-web@sha256:721cf2e2eaf721fd334799e34991e5090eb891d85e2d00a28ad6e72f2c6a0e6e",
  "invitation-web":
    "ghcr.io/yohanesarmenian/invitation_joven/invitation-web@sha256:9596e3e1306c2a19b5640015ea3c491470145f76fa09dbbf4001ffecf09bc1c2",
});
const sourceRelease = "7a41c9c44dc443f4c310be213535ca5f79e9c25a";
// Coolify 4.7.10 replicates config_hash even without deployment history.
// Pin the fingerprint of previousConfigurationHash from approved run 49487660916.
const inheritedFingerprint =
  "1411f3222af2d56093da0f4c58f98de6e62a8aafb3e593c4aacb9a3fd528b8d0";
const cloneFailures = new WeakMap();
function rejectClone(code) {
  const error = new DeploymentError(code);
  cloneFailures.set(error, code);
  throw error;
}
export function cloneFailureCode(error) {
  return cloneFailures.get(error);
}

function initialOwner(app, storages, envs) {
  const [file] = storages.file_storages;
  const [volume] = storages.persistent_storages;
  const id = String(file?.resource_id);
  function value(key) {
    const rows = envs.filter(
      (row) => row.key === key && row.is_preview === false,
    );
    if (rows.length === 1 && !rows[0].is_shown_once) return rows[0].value;
  }
  function database(key, role) {
    try {
      const url = new URL(value(key));
      return (
        ["postgresql:", "postgres:"].includes(url.protocol) &&
        url.hostname === "postgres" &&
        ["", "5432"].includes(url.port) &&
        url.pathname === "/invitation" &&
        url.username === role &&
        !!url.password &&
        !url.hash &&
        ["", "?schema=public"].includes(url.search)
      );
    } catch {
      return false;
    }
  }
  if (
    target.applicationUuid !== "yhxwggulcadgd6nm3j1eawol" ||
    target.serverUuid !== "0y0todmdmphxqrqh8on3gfhq" ||
    app.status !== "exited:unhealthy" ||
    (app.config_hash != null &&
      (typeof app.config_hash !== "string" ||
        !appliedConfigurationHashPattern.test(app.config_hash) ||
        createHash("sha256").update(app.config_hash).digest("hex") !==
          inheritedFingerprint))
  )
    rejectClone("OVH_CLONE_IDENTITY_FAILED");
  if (
    storages.file_storages.length !== 1 ||
    !/^[1-9]\d*$/.test(id) ||
    file.resource_type !== "App\\Models\\Application" ||
    String(file.resource?.id) !== id ||
    file.resource.uuid !== app.uuid ||
    file.mount_path !== "/docker-entrypoint-initdb.d/010-roles.sh" ||
    storages.persistent_storages.length !== 1 ||
    volume.name !== app.uuid + "_invitation-postgres-data" ||
    volume.mount_path !== "/var/lib/postgresql"
  )
    rejectClone("OVH_STORAGE_IDENTITY_FAILED");
  if (
    value("POSTGRES_DB") !== "invitation" ||
    value("POSTGRES_IMAGE") !==
      "postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328" ||
    !database("DATABASE_URL", "invitation_app") ||
    !database("MIGRATION_DATABASE_URL", "invitation_migrator")
  )
    rejectClone("OVH_DATABASE_SETTINGS_FAILED");
  return id;
}
export async function readSnapshot(
  api,
  { unused = false, expectedImages = sourceImages } = {},
) {
  const base = `/applications/${target.applicationUuid}`;
  const response = await api("/version", { text: true });
  const version =
    typeof response === "string" ? response.trim().replace(/^v/, "") : "";
  if (version !== target.coolifyVersion) {
    const observed = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version)
      ? version
      : "INVALID_RESPONSE";
    throw new DeploymentError(
      `COOLIFY_VERSION_MISMATCH (expected=${target.coolifyVersion}, observed=${observed}).`,
    );
  }
  const app = await api(base);
  const document = validateResource(app);
  const envs = await api(`${base}/envs`),
    storages = await api(`${base}/storages`);
  if (
    !Array.isArray(envs) ||
    !Array.isArray(storages?.persistent_storages) ||
    !Array.isArray(storages?.file_storages)
  )
    throw new DeploymentError(
      "Installed Coolify configuration response is unsupported.",
    );
  const images = imagesFrom(envs);
  const history = await readDeploymentHistory(api, unused);
  if (unused && !isDeepStrictEqual(images, expectedImages))
    rejectClone("OVH_IMAGE_SET_FAILED");
  const initialId = unused ? initialOwner(app, storages, envs) : undefined;
  return { app, envs, storages, document, images, history, initialId };
}

async function readDeploymentHistory(api, unused) {
  const history = await api(
    "/deployments/applications/" + target.applicationUuid + "?skip=0&take=20",
  );
  if (unused) {
    if (
      history?.count !== 0 ||
      !Array.isArray(history.deployments) ||
      history.deployments.length !== 0
    )
      rejectClone("OVH_HISTORY_FAILED");
    return [];
  }
  if (
    !Array.isArray(history?.deployments) ||
    !history.deployments.length ||
    history.deployments.some(
      (item) =>
        !uuidPattern.test(item.deployment_uuid ?? "") ||
        !/^[1-9]\d*$/.test(String(item.application_id ?? "")),
    ) ||
    new Set(history.deployments.map((item) => String(item.application_id)))
      .size !== 1 ||
    new Set(history.deployments.map((item) => item.deployment_uuid)).size !==
      history.deployments.length
  )
    throw new DeploymentError(
      "Existing application deployment identity cannot be verified.",
    );
  return history.deployments;
}

function protectedStorage(row, kind, snapshot) {
  const storage = Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== "updated_at"),
  );
  const owner = String(
    snapshot.history?.[0]?.application_id ?? snapshot.initialId ?? "",
  );
  if (
    kind === "file_storages" &&
    row.resource_type === "App\\Models\\Application" &&
    /^[1-9]\d*$/.test(owner) &&
    String(row.resource_id) === owner &&
    String(row.resource?.id) === owner &&
    row.resource.uuid === snapshot.app.uuid
  ) {
    // The files API loads the Eloquent owner to authorize exposing content.
    // Its serialization includes runtime state and duplicates the application
    // endpoint. Preserve ownership; protect configuration from its own API.
    storage.resource = { id: owner, uuid: row.resource.uuid };
  }
  return storage;
}

const terminalDeploymentStatuses = new Set([
  "finished",
  "failed",
  "cancelled",
  "cancelled-by-user",
]);

export function protectedState(snapshot) {
  const fields = [
    "uuid",
    "environment_id",
    "source_id",
    "source_type",
    "private_key_id",
    "git_repository",
    "git_branch",
    "git_commit_sha",
    "build_pack",
    "base_directory",
    "docker_compose_location",
    "docker_compose_custom_start_command",
    "docker_compose_custom_build_command",
    "docker_compose_domains",
    "domain_port_overrides",
    "pre_deployment_command",
    "post_deployment_command",
    "settings",
    "custom_docker_run_options",
    "custom_labels",
    "ports_exposes",
    "ports_mappings",
    "custom_network_aliases",
    "health_check_enabled",
    "health_check_type",
    "health_check_path",
    "health_check_port",
    "health_check_command",
    "health_check_host",
    "health_check_method",
    "health_check_scheme",
    "health_check_return_code",
    "health_check_response_text",
    "health_check_interval",
    "health_check_timeout",
    "health_check_retries",
    "health_check_start_period",
    "pre_deployment_command_container",
    "post_deployment_command_container",
  ];
  return {
    app: Object.fromEntries(
      fields.map((key) => [
        key,
        key === "settings" && snapshot.app.settings
          ? Object.fromEntries(
              Object.entries(snapshot.app.settings).filter(
                ([name]) => name !== "updated_at",
              ),
            )
          : snapshot.app[key],
      ]),
    ),
    destination: {
      uuid: snapshot.app.destination?.uuid,
      serverUuid: snapshot.app.destination?.server?.uuid,
    },
    compose: snapshot.document,
    storages: Object.fromEntries(
      Object.entries(snapshot.storages).map(([kind, rows]) => [
        kind,
        rows.map((row) => protectedStorage(row, kind, snapshot)),
      ]),
    ),
    envs: snapshot.envs
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(
            ([key]) =>
              key !== "updated_at" &&
              !(
                Object.values(imageKeys).includes(row.key) &&
                row.is_preview === false &&
                ["value", "real_value"].includes(key)
              ),
          ),
        ),
      )
      .sort((a, b) =>
        `${a.key}:${a.is_preview}`.localeCompare(`${b.key}:${b.is_preview}`),
      ),
  };
}
export function protectedSeal(snapshot, secret) {
  return seal(protectedState(snapshot), secret);
}
function noActiveDeployment(snapshot) {
  if (
    snapshot.history.some(
      (item) => !terminalDeploymentStatuses.has(item.status),
    )
  )
    throw new DeploymentError(
      "Coolify already has a queued, active or unknown deployment.",
    );
}

// An early SSH failure can leave Coolify's checkout label unresolved. The
// digest trio and the sealed GitHub receipt still have to prove its identity.
function failedBeforeCheckout(latest, record) {
  if (
    latest.commit !== "HEAD" ||
    record.commit !== "HEAD" ||
    record.status !== "failed" ||
    typeof record.logs !== "string"
  )
    return false;
  try {
    const entries = JSON.parse(record.logs);
    return (
      Array.isArray(entries) &&
      entries.some(
        (entry) =>
          entry?.type === "stderr" &&
          entry.command === null &&
          entry.output ===
            "Deployment failed: SSH command failed with exit code: 255",
      )
    );
  } catch {
    return false;
  }
}

const lateSourceReason =
  "Deployed Git source does not match the approved release.";

// Coolify clones master HEAD when a rollout starts. A merge during an approved
// rollout leaves a finished record naming a newer commit than the approved
// images. Accept it only with that run's sealed plan and exact failure receipt,
// unchanged protected configuration (including the applied Compose) and a
// fresh migration success.
async function verifyLateSourceRollout({
  api,
  snapshot,
  appliedRecord,
  sourceSha,
  secret,
  protectedConfiguration,
  loadInterruptedRelease,
}) {
  const deploymentUuid = snapshot.history[0].deployment_uuid;
  const evidence = await loadInterruptedRelease(sourceSha, deploymentUuid);
  const { seal: signature, ...prior } = evidence?.plan ?? {};
  const outcome = evidence?.outcome;
  const migration = await api(
    `/applications/${target.applicationUuid}/logs?service_name=migrate&lines=100&show_timestamps=true`,
  );
  if (
    signature !== seal(prior, secret) ||
    prior.schemaVersion !== 1 ||
    prior.applicationUuid !== target.applicationUuid ||
    prior.serverUuid !== target.serverUuid ||
    prior.applicationId !== String(appliedRecord.application_id) ||
    prior.sourceSha !== sourceSha ||
    prior.protectedConfiguration !== protectedConfiguration ||
    prior.previousConfigurationHash === snapshot.app.config_hash ||
    !isDeepStrictEqual(prior.nextImages, snapshot.images) ||
    !snapshot.history
      .slice(1)
      .every(
        (item, index) =>
          item.deployment_uuid === prior.previousDeployments?.[index],
      ) ||
    outcome?.applicationUuid !== prior.applicationUuid ||
    outcome?.sourceSha !== sourceSha ||
    outcome?.releaseId !== prior.releaseId ||
    outcome?.deploymentUuid !== deploymentUuid ||
    outcome?.stage !== "DEPLOY_QUEUED" ||
    outcome?.status !== "RECONCILIATION_REQUIRED" ||
    outcome?.reason !== lateSourceReason ||
    !isDeepStrictEqual(outcome.previousImages, prior.previousImages) ||
    !isDeepStrictEqual(outcome.nextImages, prior.nextImages) ||
    appliedRecord.is_api !== true ||
    appliedRecord.is_mcp === true ||
    appliedRecord.restart_only === true ||
    appliedRecord.rollback === true ||
    !migrationSucceeded(migration?.logs, appliedRecord.created_at)
  )
    throw new DeploymentError(
      "The finished rollout cannot be reconciled with an approved release receipt.",
    );
  return { sourceSha, deploymentUuid, runId: prior.runId };
}

async function verifyInterruptedRollout(api, history, sourceSha) {
  const latest = history[0];
  const record = await api(`/deployments/${latest.deployment_uuid}`);
  // Fixed codes only: record values stay out of logs and summaries.
  const failures = [
    [
      "NOT_FAILED_OR_CANCELLED",
      !["failed", "cancelled", "cancelled-by-user"].includes(latest.status) ||
        record.status !== latest.status,
    ],
    [
      "RECORD_IDENTITY_MISMATCH",
      record.deployment_uuid !== latest.deployment_uuid ||
        String(record.application_id) !== String(latest.application_id),
    ],
    [
      "COMMIT_MISMATCH",
      record.commit !== sourceSha && !failedBeforeCheckout(latest, record),
    ],
    ["PULL_REQUEST_DEPLOYMENT", record.pull_request_id !== 0],
    ["NOT_API_DEPLOYMENT", record.is_api !== true || record.is_mcp === true],
    [
      "RESTART_OR_ROLLBACK",
      record.restart_only === true || record.rollback === true,
    ],
    ["DEPLOY_STARTED", record.deploy_started_at !== null],
  ]
    .filter(([, failed]) => failed)
    .map(([code]) => code);
  if (failures.length)
    throw new DeploymentError(
      `Coolify cannot prove the interrupted rollout stopped before container changes. Failed checks: ${failures.join(", ")}.`,
    );
}

export async function planDeployment({
  manifest,
  api,
  secret,
  runId,
  assertAuthority,
  inspect,
  loadInterruptedRelease,
  restore,
}) {
  await assertAuthority();
  if (restore !== undefined && !appliedConfigurationHashPattern.test(restore))
    throw new DeploymentError("Invalid OVH restore attestation.");
  const snapshot = await readSnapshot(api, { unused: !!restore });
  noActiveDeployment(snapshot);
  if (restore) {
    for (const app of apps) {
      if (
        (await inspect(snapshot.images[app], app)).revision !== sourceRelease ||
        snapshot.images[app] === manifest.images[app].reference
      )
        throw new DeploymentError(
          "OVH must be staged with the verified source release images.",
        );
    }
    return sealedPlan({
      manifest,
      runId,
      secret,
      snapshot,
      restore,
      previousImages: snapshot.images,
      previousSourceSha: sourceRelease,
      protectedConfiguration: protectedSeal(snapshot, secret),
    });
  }
  if (snapshot.app.status !== "running:healthy")
    throw new DeploymentError(
      "Existing resource health is not verified. No automatic rollout allowed.",
    );
  // Coolify hides configuration_snapshot for read:sensitive. It exposes the
  // applied SHA-256 on both Application and DeploymentQueue instead. Confirm
  // that real read capability before allowing any image mutation.
  const applied = snapshot.history.find(
    (item) =>
      item.status === "finished" &&
      item.configuration_hash === snapshot.app.config_hash,
  );
  if (
    !appliedConfigurationHashPattern.test(snapshot.app.config_hash ?? "") ||
    !applied
  )
    throw new DeploymentError(
      "Existing applied configuration hashes cannot be verified. No write allowed.",
    );
  const appliedRecord = await api(`/deployments/${applied.deployment_uuid}`);
  if (
    appliedRecord.deployment_uuid !== applied.deployment_uuid ||
    appliedRecord.status !== "finished" ||
    String(appliedRecord.application_id) !== String(applied.application_id) ||
    appliedRecord.configuration_hash !== snapshot.app.config_hash
  )
    throw new DeploymentError(
      "Installed deployment API did not expose matching applied configuration evidence.",
    );
  const configuredRevisions = [];
  for (const app of apps) {
    const image = await inspect(snapshot.images[app], app);
    if (!shaPattern.test(image.revision))
      throw new DeploymentError("Previous image revision is not verified.");
    configuredRevisions.push(image.revision);
  }
  const previousSourceSha = appliedRecord.commit;
  if (
    appliedRecord.pull_request_id !== 0 ||
    !shaPattern.test(previousSourceSha)
  )
    throw new DeploymentError("Applied master revision is not verified.");
  const protectedConfiguration = protectedSeal(snapshot, secret);
  let previousImages = snapshot.images;
  let interrupted, reconciled;
  const latestApplied =
    applied.deployment_uuid === snapshot.history[0].deployment_uuid;
  if (
    latestApplied &&
    loadInterruptedRelease &&
    new Set(configuredRevisions).size === 1 &&
    configuredRevisions[0] !== previousSourceSha
  ) {
    reconciled = await verifyLateSourceRollout({
      api,
      snapshot,
      appliedRecord,
      sourceSha: configuredRevisions[0],
      secret,
      protectedConfiguration,
      loadInterruptedRelease,
    });
    // Rebuilding the same commit can produce a new trio. A later deployment
    // record needs recovery evidence even when all OCI revisions still match.
  } else if (
    !latestApplied ||
    !configuredRevisions.every((revision) => revision === previousSourceSha)
  ) {
    if (!loadInterruptedRelease || new Set(configuredRevisions).size !== 1)
      throw new DeploymentError(
        "Current images are not a coordinated release. Reconcile first.",
      );
    const [sourceSha] = configuredRevisions;
    await verifyInterruptedRollout(api, snapshot.history, sourceSha);
    const deploymentUuid = snapshot.history[0].deployment_uuid;
    const evidence = await loadInterruptedRelease(sourceSha, deploymentUuid);
    const { seal: signature, ...prior } = evidence?.plan ?? {};
    const outcome = evidence?.outcome;
    if (
      signature !== seal(prior, secret) ||
      prior.schemaVersion !== 1 ||
      prior.applicationUuid !== target.applicationUuid ||
      prior.serverUuid !== target.serverUuid ||
      prior.applicationId !== String(applied.application_id) ||
      prior.previousSourceSha !== previousSourceSha ||
      prior.previousConfigurationHash !== snapshot.app.config_hash ||
      prior.protectedConfiguration !== protectedConfiguration ||
      !snapshot.history
        .slice(1)
        .every(
          (item, index) =>
            item.deployment_uuid === prior.previousDeployments?.[index],
        ) ||
      prior.sourceSha !== sourceSha ||
      !isDeepStrictEqual(prior.nextImages, snapshot.images) ||
      outcome?.applicationUuid !== prior.applicationUuid ||
      outcome?.sourceSha !== sourceSha ||
      outcome?.releaseId !== prior.releaseId ||
      outcome?.deploymentUuid !== deploymentUuid ||
      outcome?.stage !== "DEPLOY_QUEUED" ||
      outcome?.status !== "RECONCILIATION_REQUIRED" ||
      !isDeepStrictEqual(outcome.previousImages, prior.previousImages) ||
      !isDeepStrictEqual(outcome.nextImages, prior.nextImages)
    )
      throw new DeploymentError(
        "The interrupted rollout does not match an approved recovery receipt.",
      );
    for (const app of apps) {
      const image = await inspect(prior.previousImages[app], app);
      if (image.revision !== previousSourceSha)
        throw new DeploymentError(
          "The interrupted rollout rollback images do not match the applied release.",
        );
    }
    previousImages = prior.previousImages;
    interrupted = { sourceSha, deploymentUuid, runId: prior.runId };
  }
  return sealedPlan({
    manifest,
    runId,
    secret,
    snapshot,
    previousImages,
    previousSourceSha,
    protectedConfiguration,
    interrupted,
    reconciled,
  });
}
function sealedPlan({
  manifest,
  runId,
  secret,
  snapshot,
  previousImages,
  previousSourceSha,
  protectedConfiguration,
  interrupted,
  reconciled,
  restore,
}) {
  const plan = {
    schemaVersion: 1,
    ...(restore && { restore }),
    applicationUuid: target.applicationUuid,
    serverUuid: target.serverUuid,
    sourceSha: manifest.sourceSha,
    releaseId: manifest.releaseId,
    runId: String(runId),
    applicationId:
      snapshot.initialId ?? String(snapshot.history[0].application_id),
    previousImages,
    // Only the cloned commit's Compose ran; the sealed seal proved it unchanged.
    // The running images, and so the downgrade floor, are the approved source.
    previousSourceSha: reconciled?.sourceSha ?? previousSourceSha,
    ...(interrupted && { configuredImages: snapshot.images, interrupted }),
    ...(reconciled && { reconciled }),
    previousConfigurationHash: snapshot.app.config_hash,
    nextImages: Object.fromEntries(
      apps.map((app) => [app, manifest.images[app].reference]),
    ),
    protectedConfiguration,
    previousDeployments: snapshot.history.map((item) => item.deployment_uuid),
  };
  return { ...plan, seal: seal(plan, secret) };
}

export function verifyDeploymentRecord(record, plan) {
  if (
    String(record.application_id) !== plan.applicationId ||
    !uuidPattern.test(record.deployment_uuid ?? "") ||
    record.pull_request_id !== 0 ||
    record.restart_only === true ||
    record.rollback === true
  )
    throw new DeploymentError("Unexpected deployment identity or operation.");
  if (record.status !== "finished") return false;
  if (record.commit !== plan.sourceSha)
    throw new DeploymentError(lateSourceReason);
  // The successful-deployment handler updates this hash and Application.config_hash
  // from the same internal snapshot (which includes every image environment value).
  // Status can become finished immediately before those hash updates: poll reads.
  if (!appliedConfigurationHashPattern.test(record.configuration_hash ?? ""))
    return false;
  if (
    !isDeepStrictEqual(plan.previousImages, plan.nextImages) &&
    record.configuration_hash === plan.previousConfigurationHash
  )
    throw new DeploymentError(
      "Deployment retained the previous applied configuration hash.",
    );
  return true;
}

export function migrationSucceeded(logs, since) {
  if (typeof logs !== "string" || !Number.isFinite(Date.parse(since)))
    return false;
  return logs.split(/\r?\n/).some((line) => {
    const match = line.match(
      /^(\d{4}-\d\d-\d\dT\S+) Prisma migrate deploy succeeded\.$/,
    );
    return match && Date.parse(match[1]) >= Date.parse(since);
  });
}

export async function deployProduction({
  plan,
  manifest,
  api,
  secret,
  runId,
  assertAuthority,
  comparePrevious,
  onReceipt = async () => {},
  externalHealth,
  restore,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxPolls = 90,
}) {
  const { seal: signature, ...unsigned } = plan;
  if (
    signature !== seal(unsigned, secret) ||
    plan.restore !== restore ||
    plan.serverUuid !== target.serverUuid ||
    plan.runId !== String(runId) ||
    plan.applicationUuid !== target.applicationUuid ||
    plan.sourceSha !== manifest.sourceSha ||
    plan.releaseId !== manifest.releaseId ||
    !isDeepStrictEqual(
      plan.nextImages,
      Object.fromEntries(
        apps.map((app) => [app, manifest.images[app].reference]),
      ),
    )
  )
    throw new DeploymentError(
      "Deployment plan identity or integrity is invalid.",
    );
  const receipt = {
    sourceSha: plan.sourceSha,
    releaseId: plan.releaseId,
    applicationUuid: plan.applicationUuid,
    previousImages: plan.previousImages,
    nextImages: plan.nextImages,
    stage: "PREFLIGHT",
    deploymentUuid: null,
    status: "NOT_DEPLOYED",
  };
  const save = async (stage, status = receipt.status) => {
    receipt.stage = stage;
    receipt.status = status;
    await onReceipt({ ...receipt });
  };
  try {
    await assertAuthority();
    await comparePrevious(plan.previousSourceSha, plan.sourceSha);
    const before = await readSnapshot(api, { unused: !!restore });
    noActiveDeployment(before);
    const preflightFailures = [
      [
        "PROTECTED_CONFIGURATION_MISMATCH",
        protectedSeal(before, secret) !== plan.protectedConfiguration,
      ],
      [
        "APPLICATION_HEALTH_MISMATCH",
        before.app.status !==
          (restore ? "exited:unhealthy" : "running:healthy"),
      ],
      [
        "APPLIED_CONFIGURATION_HASH_MISMATCH",
        before.app.config_hash !== plan.previousConfigurationHash,
      ],
      [
        "PREVIOUS_IMAGES_MISMATCH",
        !isDeepStrictEqual(
          before.images,
          plan.configuredImages ?? plan.previousImages,
        ),
      ],
      [
        "DEPLOYMENT_HISTORY_CHANGED",
        before.history[0]?.deployment_uuid !== plan.previousDeployments[0],
      ],
    ]
      .filter(([, failed]) => failed)
      .map(([code]) => code);
    if (preflightFailures.length) {
      receipt.preflightFailures = preflightFailures;
      throw new DeploymentError(
        `Production changed after planning. No mutation is safe. Failed checks: ${preflightFailures.join(", ")}.`,
      );
    }
    if (plan.interrupted)
      await verifyInterruptedRollout(
        api,
        before.history,
        plan.interrupted.sourceSha,
      );
    const imagesAlreadyConfigured = isDeepStrictEqual(
      before.images,
      plan.nextImages,
    );
    // A second publisher for the same commit must not automatically redeploy a
    // release already proven running. Reconcile the exact snapshot and health.
    if (imagesAlreadyConfigured && !plan.interrupted) {
      const existing = before.history[0];
      if (
        existing.status === "finished" &&
        existing.commit === plan.sourceSha
      ) {
        const record = await api(`/deployments/${existing.deployment_uuid}`);
        if (verifyDeploymentRecord(record, plan)) {
          const migration = await api(
            `/applications/${target.applicationUuid}/logs?service_name=migrate&lines=100&show_timestamps=true`,
          );
          if (
            before.app.status === "running:healthy" &&
            before.app.config_hash === record.configuration_hash &&
            migrationSucceeded(migration.logs, record.created_at)
          ) {
            await externalHealth();
            receipt.deploymentUuid = existing.deployment_uuid;
            receipt.migration = "VERIFIED_EXISTING_RELEASE";
            receipt.containerHealth = "COOLIFY_RUNNING_HEALTHY";
            receipt.configurationHash = record.configuration_hash;
            receipt.externalAvailability = "VERIFIED";
            await save("VERIFIED", "ALREADY_DEPLOYED");
            return receipt;
          }
        }
        throw new DeploymentError(
          "Existing matching release is not verified healthy. Reconcile rather than redeploy automatically.",
        );
      }
      throw new DeploymentError(
        "Configured images already match, but the latest rollout does not prove this release. Reconcile rather than redeploy automatically.",
      );
    }
    let updateError = false;
    if (!imagesAlreadyConfigured) {
      await save("ENV_UPDATE_REQUESTING", "OUTCOME_UNCERTAIN");
      try {
        await api(`/applications/${target.applicationUuid}/envs/bulk`, {
          method: "PATCH",
          body: {
            data: apps.map((app) => ({
              key: imageKeys[app],
              value: plan.nextImages[app],
              is_preview: false,
            })),
          },
        });
      } catch {
        updateError = true;
      }
    }
    // Coolify bulk upsert is not transactional. Read back every
    // image and the protected configuration, even after a refused/lost response.
    const updated = await readSnapshot(api, {
      unused: !!restore,
      expectedImages: plan.nextImages,
    });
    if (
      !isDeepStrictEqual(updated.images, plan.nextImages) ||
      protectedSeal(updated, secret) !== plan.protectedConfiguration ||
      updated.app.config_hash !== plan.previousConfigurationHash ||
      updated.history[0]?.deployment_uuid !== plan.previousDeployments[0]
    )
      throw new DeploymentError(
        "Image update is partial, conflicted, or changed protected configuration. No deploy requested.",
      );
    await save(
      updateError ? "ENV_UPDATE_RECONCILED" : "ENV_UPDATE_VERIFIED",
      "UPDATED_NOT_DEPLOYED",
    );
    // Approval and history evidence must still hold for the deploy request
    // itself. A refusal here leaves the verified update for reconciliation.
    await assertAuthority();
    await comparePrevious(plan.previousSourceSha, plan.sourceSha);
    noActiveDeployment(updated);
    await save("DEPLOY_REQUESTING", "OUTCOME_UNCERTAIN");
    const knownDeployments = new Set([
      ...plan.previousDeployments,
      ...updated.history.map((item) => item.deployment_uuid),
    ]);
    let queued;
    try {
      queued = await api("/applications/" + target.applicationUuid + "/start", {
        method: "POST",
        body: { force: false, instant_deploy: false },
      });
    } catch (error) {
      if (error instanceof QueueFullError) {
        await save("DEPLOY_QUEUE_FULL", "UPDATED_NOT_DEPLOYED");
        throw error;
      }
      // An unacknowledged request can still be accepted. Never repeat POST.
    }
    if (queued?.deployment_uuid && uuidPattern.test(queued.deployment_uuid)) {
      receipt.deploymentUuid = queued.deployment_uuid;
    } else {
      for (let attempt = 0; attempt < Math.min(maxPolls, 3); attempt++) {
        const history = await readDeploymentHistory(api);
        const fresh = history.filter(
          (item) => !knownDeployments.has(item.deployment_uuid),
        );
        if (fresh.length > 0) {
          if (
            fresh.length === 1 &&
            fresh[0].is_api === true &&
            fresh[0].is_mcp !== true &&
            String(fresh[0].application_id) === plan.applicationId
          )
            receipt.deploymentUuid = fresh[0].deployment_uuid;
          break;
        }
        if (attempt + 1 < Math.min(maxPolls, 3)) await wait(10_000);
      }
      if (!receipt.deploymentUuid)
        throw new DeploymentError(
          "Deployment request outcome is uncertain. Inspect Coolify; do not retry automatically.",
        );
    }
    // v4.7.10 through v4.7.12 can acknowledge an already-queued deployment by returning its ID.
    if (knownDeployments.has(receipt.deploymentUuid))
      throw new DeploymentError("Deployment UUID was reused unexpectedly.");
    await save("DEPLOY_QUEUED", "DEPLOYING");
    for (let attempt = 0; attempt < maxPolls; attempt++) {
      const record = await api(`/deployments/${receipt.deploymentUuid}`);
      if (
        record.deployment_uuid !== receipt.deploymentUuid ||
        String(record.application_id) !== plan.applicationId ||
        record.is_api !== true ||
        record.is_mcp === true
      )
        throw new DeploymentError("Coolify returned a different deployment.");
      if (["failed", "cancelled", "cancelled-by-user"].includes(record.status))
        throw new DeploymentError(
          "Coolify deployment failed or was cancelled.",
        );
      if (!["queued", "in_progress", "finished"].includes(record.status))
        throw new DeploymentError(
          "Unknown deployment status; reconcile manually.",
        );
      if (verifyDeploymentRecord(record, plan)) {
        const final = await readSnapshot(api);
        if (
          protectedSeal(final, secret) !== plan.protectedConfiguration ||
          !isDeepStrictEqual(final.images, plan.nextImages)
        )
          throw new DeploymentError(
            "Production configuration drifted during deployment.",
          );
        const latest = final.history[0].deployment_uuid;
        if (latest !== receipt.deploymentUuid && !knownDeployments.has(latest))
          throw new DeploymentError(
            "A different deployment superseded the requested rollout. Reconcile manually.",
          );
        const migration = await api(
          `/applications/${target.applicationUuid}/logs?service_name=migrate&lines=100&show_timestamps=true`,
        );
        if (
          latest === receipt.deploymentUuid &&
          final.history[0].status === "finished" &&
          final.history.every((item) =>
            terminalDeploymentStatuses.has(item.status),
          ) &&
          final.app.status === "running:healthy" &&
          final.app.config_hash === record.configuration_hash &&
          migrationSucceeded(migration.logs, record.created_at)
        ) {
          if (!restore) await externalHealth();
          receipt.migration = "VERIFIED_FRESH_SUCCESS_AND_DEPENDENCY_GATE";
          receipt.containerHealth = "COOLIFY_RUNNING_HEALTHY";
          receipt.configurationHash = record.configuration_hash;
          if (restore) {
            receipt.externalAvailability = "PENDING_CUTOVER";
            await save("ORIGIN_VERIFIED", "AWAITING_CUTOVER");
          } else {
            receipt.externalAvailability = "VERIFIED";
            await save("VERIFIED", "SUCCESS");
          }
          return receipt;
        }
      }
      await wait(10_000);
    }
    throw new DeploymentError(
      "Deployment, fresh migration or healthy-container verification timed out.",
    );
  } catch (error) {
    // Only our fixed diagnostics may cross the receipt/log boundary. An injected
    // transport/library error can contain a token, URL or sensitive body.
    receipt.reason =
      error instanceof DeploymentError
        ? error.message
        : "Authority or external verification failed; sensitive details omitted.";
    const failure = new Error(
      `Production release stopped at ${receipt.stage}. ${receipt.reason} No automatic rollback or mutation retry was made.`,
    );
    await save(
      receipt.stage,
      receipt.status === "NOT_DEPLOYED" ? "BLOCKED" : "RECONCILIATION_REQUIRED",
    );
    throw failure;
  }
}

export async function checkPublicAvailability(fetchImpl = fetch) {
  for (const [url, expected] of [
    [`${target.adminOrigin}/login`, 200],
    [target.invitationOrigin, 200],
    [`${target.adminOrigin}/api/admin/auth/me`, 401],
  ]) {
    let response;
    try {
      response = await fetchImpl(url, {
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: { "Cache-Control": "no-cache" },
      });
    } catch {
      throw new DeploymentError(
        "External HTTPS availability could not be verified.",
      );
    }
    if (response.status !== expected)
      throw new DeploymentError(
        "External HTTPS or protected API availability check failed.",
      );
    if (expected === 401) {
      let envelope;
      try {
        envelope = await response.json();
      } catch {
        throw new DeploymentError("Protected API response is not verifiable.");
      }
      if (envelope.error?.code !== "UNAUTHENTICATED")
        throw new DeploymentError(
          "Protected API did not enforce authentication.",
        );
    }
  }
}
