# Approved GitHub Actions → Coolify releases

Normal delivery is now **merge to master → CI succeeds → three GHCR images publish → OWNER reviews the production deployment → Coolify receives the matching immutable image trio → deployment, migration and health verification**. Normal releases require no manual digest edits. This changes deployment tooling only; it does not change application code, database models, volumes, secrets or routing.

## Trust and approval boundaries

- `ci.yml` remains the source of CI authority. Publication requires the latest exact master-push run and its real `validate`, `containers`, and `ready` jobs, all completed successfully. A successful PR run, fork run, skipped job, failed run or old master SHA cannot authorize publication.
- `image-release.yml` automatically receives completed CI runs. Its verifier binds the CI event, repository, workflow path, run ID and source SHA to GitHub API evidence. Manual publication remains available for the current verified master SHA. Tooling and image source must have the same revision. Existing action commit pins, `image-release` environment and least-privilege package publisher remain.
- The publisher verifies each actual registry digest, linux/amd64 platform, source revision, repository label, non-root user, healthcheck and production entrypoint before uploading the coordinated release receipt. Partial publication is not deployable.
- `production-deploy.yml` receives successful publisher runs. Its read-only `prepare` job checks the authenticated publisher/artifact record, ZIP SHA-256, `SHA256SUMS`, full manifest provenance, current master/CI and image registry/runtime metadata. It has no Coolify token.
- The mutation job uses **GitHub Environment `production`** and a single resource-specific concurrency group with cancellation disabled. Environment secrets are released only after the native review gate. Code independently checks the environment's required OWNER reviewer, master-only branch policy and this workflow run's recorded OWNER approval before planning, before changing image values and before requesting deployment. A missing/deleted rule, wrong reviewer, non-master run or unrecorded approval fails closed.
- Fresh production workflow runs only: `run_attempt=1`. Do not use **Re-run jobs** for deployment recovery; it could reuse an old approval or lose context. After reconciling state, use a new manual dispatch with the exact successful publisher run ID, which receives a new production review.
- Legacy `promote.yml`/`promote.mjs` is staging-only. It cannot move a production source ref as an alternative deployment path.

Repository administrators can change workflows, secrets and protection rules. The workflow does not claim to constrain a malicious repository administrator or a human using Coolify directly. Keep workflow changes reviewed, keep the Coolify token environment-scoped, disable native admin bypass, and coordinate other production writers. There is no automatic approval API call.

## SYS-01 When two production releases are waiting

Use the **Deploy approved production release** run number and full source SHA to identify the candidate. A green prepare establishes eligibility at prepare time. A later merge can supersede a run while it waits for the OWNER or the resource concurrency slot.

1. Read the current `master` SHA. Match it to the successful push CI, the successful **Publish production images** run, the prepared three-image receipt and the intended attempt-1 production run. Inspect **both** production runs before reviewing a deployment.
2. If the older SHA is superseded, verify that its production job is still waiting, has no recorded approval, no assigned runner and no executed deploy steps. Have the authorized operator cancel **only that stale GitHub run**. Refresh both runs and confirm the older deploy job ended cancelled with zero steps. Leave the intended run queued for its own review.
3. If an older job was approved, started, produced a plan or has ambiguous status, hold the newer approval. Inspect that run's plan/outcome and the target application's Coolify history, applied hash, configured image trio and in-flight operations. Follow [failure reconciliation](#reading-summaries-and-responding-to-failures) before continuing. Cancelling Actions cannot withdraw a request already received by Coolify.
4. Recheck the winning SHA against current `master` and review the [backup evidence](PRODUCTION-INVITATION-RECOVERY.md#sys-02-production-backup-evidence). Approve only the intended run in the native `production` environment. If the queue already contains that run, use it. A fresh dispatch with the exact publisher `release_run_id` is for a missing eligible run after reconciliation. Never use **Re-run jobs**, approve the stale SHA to clear the queue, or click Redeploy in Coolify.
5. Verify completion from the winning run's protected deploy job and its outcome for the expected SHA. Check migration, health and external availability. If the outcome is uncertain, reconcile before another start.

**Observed handoff, 4 December 2026 (WIB).** These are production workflow run numbers. The run IDs below can be opened in Actions or inspected with `gh run view <run-id>` in this repository.

| Run                 | Source (short SHA) | Push CI / publisher run IDs   | Production evidence                                                                                                                                                                                                      |
| ------------------- | ------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #45 · `46994519168` | `db16003b7727`     | `46990885843` / `46993353738` | Prepare succeeded. No recorded approval, deploy runner, deploy steps or plan/outcome artifacts. Cancelled at 23:48:03 UTC on 3 December.                                                                                 |
| #46 · `47229898303` | `3f22b900f663`     | `47225811792` / `47228823183` | Prepare succeeded before #45 ended. Native production approval recorded. Deploy started at 23:48:17 UTC and finished at 23:54:32 UTC on 3 December. The preserved outcome records `VERIFIED` and `SUCCESS` for this SHA. |

## Read-only prepare diagnostics

Preparation emits JSON with fixed local stage identifiers and `STARTED`,
`SUCCEEDED`, or `FAILED` status. A failure also records its code in the Actions
summary, without the underlying exception, URL, credentials or API body:

- `WORKFLOW_IDENTITY_FAILED`: trusted workflow context or publisher trigger.
- `RELEASE_AUTHORITY_FAILED`: publisher identity, current master or successful CI.
- `ARTIFACT_VALIDATION_FAILED`: artifact identity/download, ZIP digest, entries or manifest.
- `REGISTRY_VERIFICATION_FAILED`: immutable registry images and runtime metadata.
- `PRODUCTION_PROTECTION_FAILED`: GitHub protection reads or OWNER/master policy.
- `PREPARE_OUTPUT_FAILED`: writing the verified preparation outputs/summary.

A stage code identifies the failed validation, not necessarily its underlying
cause. An unavailable GitHub read must still fail closed even when an independent
read shows correct environment settings. Use authenticated read-only probes to
separate transport/permission failures from policy violations; do not dump raw
responses or infer a cause from elapsed time alone.

Protection failures include a typed, sanitized diagnostic: a fixed endpoint name,
`API_HTTP_ERROR` with numeric HTTP status, `API_TRANSPORT_ERROR` with an allowlisted
transport code when available, `API_JSON_ERROR`, `MALFORMED_RESPONSE`, or
`POLICY_MISMATCH` with a fixed policy-field identifier. Exception text, causes,
response bodies, credentials and URLs remain omitted.

GitHub API reads use `Connection: close`. Synchronous registry inspection can
block Node's event loop while the remote peer expires an idle keep-alive socket;
the next protection request must not reuse that socket. This changes connection
lifetime only: no retry, longer timeout, permission expansion or skipped check.
The read-only protection PR workflow tests the same Actions/Contents/Packages
read token model before and after a controlled registry-length synchronous gap.
It has no production environment binding, Coolify credential or write operation.

Do not rerun a failed production workflow: attempt 2 is forbidden. After merging
a code correction, require fresh successful master-push CI and a successful
publisher for that new master SHA before a fresh production run. Keep the native
OWNER approval gate. A local read-only replay is not hosted CI or deployment proof.

## One-time setup — historical observations and setup steps

On 7 November 2026, live read-only UI inspection verified Coolify **v4.6.0**, resource `i1ny5d0qigqbvbybbabmzo7l`, VPS `vps.heyjo.my.id`, managed Compose `/compose.production.yaml`, and preserved repository mode. **Deploy on push (webhooks) was still enabled. No live settings were changed.** API tokens were not available to the development session; authenticated live API reads/writes and a real rollout have not been tested. The adapter is based on the installed version's official source and tested with isolated API fixtures. The first live plan rechecks version, schema and settings before permitting writes.

GitHub Environment `production` was created through the authorized API and read back: required reviewer `yohanesarmenian` (ID `78153807`), deployment branch policy only `master`. Self-review is intentionally allowed: this repository has one designated OWNER, who must be able to approve their own merged release. Approval is still a separate explicit action. The REST/GraphQL APIs used here do not expose the administrator-bypass control; it is **not claimed configured or verified**. No Coolify token or activation variable was configured by this implementation.

## OVH cutover prerequisites

The release target is the Invitation clone on OVH (server 0y0todmdmphxqrqh8on3gfhq). The resource in the historical inspection above is the rollback source. Keep its database and encrypted backups intact. Drain older deployment jobs before switching resources because the concurrency groups differ.

### First start only

1. Keep traffic on the source and drain earlier release jobs. Confirm that both Cloudflare routes can be changed and rolled back. Match the source to [the approved release](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49487660916). Set the inactive clone's three image variables to the exact `sourceImages` digests in `ops/deploy/coolify-production.mjs`. Pin `POSTGRES_IMAGE` to `postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`. Verify secret parity privately. Restrict the production Coolify token to the new resource and preserve the old rollback path. Do not approve an automatic rollout for the first start.
2. After merge and successful publication, run the protected read-only diagnostic on current master with `unused_ovh` selected. Require all four observations, stable protected state and images, and the unused app, owner, storage and database checks. Verify the generated volume name and mount independently on OVH. Stop before maintenance if any check fails. The diagnostic does not prove a restore.
3. Drain source writers. Verify a fresh encrypted backup and off-server copy, then restore into the reviewed, empty OVH volume using only an isolated PostgreSQL helper. Compare table and schema digests, sequence state, privileges, all 22 migrations and the active primary owner. Confirm a clean shutdown and detach the helper. Keep the source frozen. Never use a rehearsal snapshot for cutover.
4. Retain a private final verification receipt binding the approved source and destination, snapshot, schema, restored cluster, successful checks and current release SHA. Set the GitHub production environment variable `OVH_RESTORE_ATTESTATION` to `<40-character-release-sha>:<64-character-receipt-sha256>`. Dispatch the production workflow manually with the matching publisher run and only the lower-case receipt hash as `ovh_restore_receipt`. The hash is public. Never upload backup material, credentials or guest data. The OWNER must independently verify the receipt and approve this specific run. Matching the operator-provided hash is an attestation, not independent inspection of the volume by Actions.
5. Require `AWAITING_CUTOVER` with a fresh migration result and healthy containers. Independently verify the actual mounted cluster, installed digests, both origins and API behavior directly on OVH before switching both Cloudflare routes. Check public availability and the serving origin after switching. Install and verify the new backup worker with the new cluster identity. Clear the attestation before routine releases. If any write reached OVH, reconcile it before any return to the source.

An ordinary release still needs a healthy application and existing applied history. Only the manual first start accepts confirmed empty history. The migration process checks the production baseline before Prisma runs. Only the disposable Compose fixtures `invitation_ci` and `invitation_failure_qa` can start empty. The latter must reach the deliberately invalid migration so the smoke test can verify the failed Prisma record. A failed first start, partial image change or ambiguous POST requires manual reconciliation. Do not fabricate deployment records or repeat a deployment blindly.

Coolify 4.7.10 [copies the source application fields during cloning](https://github.com/coollabsio/coolify/blob/v4.7.10/bootstrap/helpers/applications.php#L580-L594). For the unused OVH resource only, an absent configuration hash or the exact inherited value from the [approved source plan](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49487660916) is expected. The pinned fingerprint is SHA-256 over the lower-case hexadecimal `previousConfigurationHash` string, without a newline. This value establishes no deployment history. The stopped state, empty deployment list, image pins and storage identity remain required. The plan seals the actual initial value, checks it again before writes and requires a new applied hash after startup. Do not replace the pin to clear a diagnostic failure.

### Production configuration

Complete these one-time UI actions before enabling releases:

1. **Coolify → existing application `yhxwggulcadgd6nm3j1eawol` → Advanced → Auto deploy:** select the disabled/manual setting rather than **Deploy on push (webhooks)**. Save deliberately. Do not click Redeploy. This is required: a direct push webhook would bypass the GitHub review boundary. Ensure preview auto-deploy is disabled for this production resource as well. Keep managed Compose, `/compose.production.yaml`, preserve-repository mode, the same VPS/volume, domains, Cloudflare Tunnel, and existing empty pre/post-deploy hooks. Do not alter the other resource or any tunnel configuration.
2. **Coolify → Keys & Tokens → API tokens:** create an expiring dedicated integration token in the existing resource's team. On reviewed **v4.7.10** through **v4.7.13**, select `read`, `read:sensitive`, `write`, and `deploy`; do not grant `root`, `delete` or `write:sensitive`. Select resource scope **only** `yhxwggulcadgd6nm3j1eawol`, rather than team-wide access. Keep the complete issued token, including its numeric prefix, private. `read:sensitive` is necessary for comparing existing image values/Compose and privately reading migration logs; code never emits those sensitive responses. `write` permits the narrow env update, and `deploy` permits the one deployment request. The adapter itself has a method/path/body allowlist.
3. **GitHub repository → Settings → Environments → production:** verify required reviewer `yohanesarmenian`, selected deployment branch `master`, and **deselect “Allow administrators to bypass configured protection rules.”** Save and review the resulting setting. Do not remove required reviewers. Do not enable Prevent self-review while this OWNER is the only available reviewer.
4. In that same **production** environment, add environment secret **`COOLIFY_API_TOKEN`** directly from the private Coolify token UI. Never send it to chat, store it in the repository, put it in a URL/command, or create it as a repository-wide secret. The same environment should have **no** database passwords, OWNER password or invitation bearer URLs for this automation.
5. After the above is verified and backup/recovery readiness is confirmed, add environment variable **`PRODUCTION_DEPLOYMENT_ENABLED=true`** in **production**. Missing/false activation or a missing token blocks before Coolify access. Retain the existing VPS-side private GHCR pull identity with read access to all three packages; GitHub's short-lived publishing token is not a VPS registry credential. Keep `image-release` restricted to master; production approval belongs in `production` so ordinary image publication can remain automatic.

No ZIP download, source creation, workflow editing or normal-release digest copying is required from the user. Do not merge this PR until reviewing the code and setup. This development task does not authorize or perform a production deployment.

## Installed-version API contract

The adapter accepts exact Coolify **4.7.13**. [Production run 50576755445](https://github.com/yohanesarmenian/invitation_joven/actions/runs/50576755445) observed 4.7.13 against the 4.7.12 pin. It stopped in the protected plan, and image updates and deployment were skipped. The [4.7.12 to 4.7.13 source comparison](https://github.com/coollabsio/coolify/compare/v4.7.12...v4.7.13) changes 76 files under `app/`, `routes/` and `bootstrap/`, and none under `database/` or `config/`. `composer.lock` is unchanged. The files the adapter depends on stay compatible. [`routes/api.php`](https://github.com/coollabsio/coolify/blob/v4.7.13/routes/api.php) only adds read routes for volume backup executions. The `/logs` handler accepts new optional `since` and `until` parameters, and without them it runs the same `docker logs -n <lines> --timestamps` command, so the migration success line parses as before. Log redaction no longer hides plain numbers, IP addresses or environment names of unlocked variables with non-sensitive keys. The application, envs, bulk env, storages and start handlers, `DeployController`, `queue_application_deployment`, `Application::markDeploymentConfigurationApplied`, `DeploymentConfiguration`, `LocalFileVolume` and the `ApplicationDeploymentQueue` casts are unchanged, so the configuration hash and `file_storages` rows match 4.7.12. Protected seals and interrupted receipts recorded on 4.7.12 remain valid. `ApplicationDeploymentJob` now refuses to push a built image that another team resource runs, which never applies to this Docker Compose application. An unhealthy new container now fails the deployment through an exception instead of a direct status update, and it still ends as a failed deployment that the adapter treats as a failure.

Previously, the adapter accepted exact Coolify 4.7.12. [Production run 50223712572](https://github.com/yohanesarmenian/invitation_joven/actions/runs/50223712572) observed 4.7.12 against the 4.7.11 pin. It stopped in the protected plan, and image updates and deployment were skipped. The [4.7.11 to 4.7.12 source comparison](https://github.com/coollabsio/coolify/compare/v4.7.11...v4.7.12) is a security release. It changes only `CHANGELOG.md`, `composer.lock`, both Dockerfiles, the bundled DOMPurify, `release.json` and the notification link handling in `base.blade.php`. No file under `app/`, `routes/`, `bootstrap/` or `database/` changed, so the routes, handlers, models, deployment job, configuration hash and `file_storages` rows match 4.7.11. Protected seals and interrupted receipts recorded on 4.7.11 remain valid. The dependency updates include `laravel/framework` 12.74.0 to 12.77.0 and Symfony 7.4.27/8.1.15. The adapter checks response shapes strictly during the read-only plan, so a serialization change from those updates would block before writes.

Previously, the adapter accepted exact Coolify 4.7.11. [Production run 49693074870](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49693074870) observed 4.7.11 against the 4.7.10 pin. It stopped in the protected plan, and image updates and deployment were skipped. The [4.7.10 to 4.7.11 source comparison](https://github.com/coollabsio/coolify/compare/v4.7.10...v4.7.11) leaves [`routes/api.php`](https://github.com/coollabsio/coolify/blob/v4.7.11/routes/api.php) unchanged. The application, logs and start handlers have identical bodies, and the start request keeps HTTP 429 for a full queue and returns the existing ID for an already queued commit. [`Application::markDeploymentConfigurationApplied`](https://github.com/coollabsio/coolify/blob/v4.7.11/app/Models/Application.php) still stores the hash of the finished deployment, and the success handler in [`ApplicationDeploymentJob`](https://github.com/coollabsio/coolify/blob/v4.7.11/app/Jobs/ApplicationDeploymentJob.php) is unchanged. The new `variable_uuid` field in [`ApplicationConfigurationSnapshot`](https://github.com/coollabsio/coolify/blob/v4.7.11/app/Services/DeploymentConfiguration/ApplicationConfigurationSnapshot.php) is not hashed. The bulk env update, env serialization, deployment identity fields and `/logs` response are compatible. Deployment flags are now cast to booleans, which the strict checks already expect. One response changed. [`LocalFileVolume`](https://github.com/coollabsio/coolify/blob/v4.7.11/app/Models/LocalFileVolume.php) now hides the `resource` owner relation and adds `fs_path_hash`, so `file_storages` rows keep `resource_type` and `resource_id` but no `resource` object. Routine releases seal the row as returned, so planning and rollout behave as before. A protected seal or interrupted receipt recorded on 4.7.10 does not match 4.7.11 and blocks before writes. The historical unused-clone path requires `resource` and now stops with `OVH_STORAGE_IDENTITY_FAILED`. Do not use it on 4.7.11 without a new review.

Previously, the adapter accepted exact Coolify 4.7.10. [Production run 46213571903](https://github.com/yohanesarmenian/invitation_joven/actions/runs/46213571903) observed 4.7.10 against the old pin and stopped before image updates. The [4.7.9 to 4.7.10 source comparison](https://github.com/coollabsio/coolify/compare/v4.7.9...v4.7.10) confirms that the start endpoint can return the ID of an existing queued operation and explicitly returns HTTP 429 when the queue is full. The adapter rejects an already recorded ID, handles HTTP 429 as a rejected start, and reconciles ambiguous responses through deployment history without sending another start request.

Previously, [Production run 45911888586](https://github.com/yohanesarmenian/invitation_joven/actions/runs/45911888586) passed `prepare` and stopped in the protected read-only plan. Its authenticated version request reported 4.7.9 against the previous 4.7.6 pin. Rollback plan upload, image updates and deployment were skipped.

The [official 4.7.6 to 4.7.9 source comparison](https://github.com/coollabsio/coolify/compare/v4.7.6...v4.7.9) preserves the nine API routes and the fields consumed by the adapter. Eight handler bodies are identical. The deployment history handler changes the authorization condition for showing logs and documents its existing `count` and `deployments` response. The resource-sensitive helper still accepts the existing admin `read:sensitive` capability and supports delegated access when separately authorized. The adapter uses deployment identity, status, origin and applied hashes while leaving optional history logs unused.

The version parser accepts the exact reviewed number with optional surrounding whitespace and a single leading `v`. Other versions, JSON envelopes, empty responses, prereleases and build suffixes fail before resource access. `COOLIFY_VERSION_MISMATCH` reports the expected version and either a bounded numeric observed version or `INVALID_RESPONSE`. Each protected plan verifies the installed resource, Compose, storage, immutable images and applied configuration before writes. The [SYS-01 handoff](#sys-01-when-two-production-releases-are-waiting) records a subsequent verified rollout.

| Operation            | Reviewed endpoint                                                                          | Request and response contract                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Installed version    | `GET /api/v1/version`                                                                      | HTTP 200 plain version string                                                                                                         |
| Existing application | `GET /api/v1/applications/{uuid}`                                                          | Resource/server/repository/branch/settings, managed Compose, domains, health and `config_hash`                                        |
| Existing envs        | `GET /api/v1/applications/{uuid}/envs`                                                     | Env array with readable, unique production image values and preview/lock flags                                                        |
| Existing mounts      | `GET /api/v1/applications/{uuid}/storages`                                                 | `persistent_storages` and `file_storages` arrays for protected-state comparison                                                       |
| Deployment history   | `GET /api/v1/deployments/applications/{uuid}?skip=0&take=20`                               | `deployments` array with resource identity, queue status and origin flags                                                             |
| Image values only    | `PATCH /api/v1/applications/{uuid}/envs/bulk`                                              | Exact three `data` entries with `key`, immutable `value` and `is_preview=false`, HTTP 201 env array                                   |
| Queue once           | `POST /api/v1/applications/{uuid}/start`                                                   | `{ "force": false, "instant_deploy": false }`, HTTP 200 with a new or already queued deployment UUID, HTTP 429 when the queue is full |
| Exact operation      | `GET /api/v1/deployments/{deployment_uuid}`                                                | Status, commit, application ID, deployment UUID and applied `configuration_hash`                                                      |
| Migration proof      | `GET /api/v1/applications/{uuid}/logs?service_name=migrate&lines=100&show_timestamps=true` | `logs` text from the selected Compose service, checked for the fresh timestamped success marker                                       |

Bearer authorization retains resource-scoped `read`, `read:sensitive` for migration logs, `write` for the bulk update and `deploy` for start. The adapter uses server UUID identity and the authorized Compose/image fields, while nested server secrets and shown-once locks stay protected. See [routes](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/routes/api.php), [version handler](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Http/Controllers/Api/OtherController.php#L48), [application handlers](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Http/Controllers/Api/ApplicationsController.php), [deployment handlers](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Http/Controllers/Api/DeployController.php) and [scope middleware](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Http/Middleware/ApiAbility.php).

The source changes relevant to this review are bounded.

- **4.7.7–4.7.9** change Compose processing. Production uses a literal named PostgreSQL volume, no variable in the mount path, explicit internal database network membership for PostgreSQL, migrate and API, and the Compose default network for the web services. The adapter continues to validate that layout and the migration dependency chain. [4.7.7 notes](https://github.com/coollabsio/coolify/releases/tag/v4.7.7), [4.7.8 volume fix](https://github.com/coollabsio/coolify/releases/tag/v4.7.8) and [4.7.9 networking notes](https://github.com/coollabsio/coolify/releases/tag/v4.7.9).
- Queue behavior still defaults to no cancellation for API starts. MCP-origin records clear `is_api` and cannot reconcile an uncertain API start. Application `config_hash` and deployment `configuration_hash` must match, and snapshots remain hidden. One-shot Compose services stay outside aggregate health, so migration completion still requires the separate timestamped log marker. [Queue helper](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/bootstrap/helpers/applications.php), [applied snapshot](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Services/DeploymentConfiguration/ApplicationConfigurationSnapshot.php) and [health aggregation](https://github.com/coollabsio/coolify/blob/fb4bf6a3671e423e02e93591cd339b80f008d4f3/app/Services/ContainerStatusAggregator.php)

The storage seal keeps the file contents, mount paths, and owner identifiers. When the file response embeds the same application verified by the application and deployment endpoints, the embedded application contributes only its identity. The separate application and Compose reads protect configuration, and the application and deployment hashes independently prove applied state.

The bulk endpoint writes env rows individually. Full readback after a refused or lost response must confirm the exact three image values and protected configuration before start. An uncertain start is reconciled by reading fresh deployment records, without another POST. Tests exercise all nine HTTP routes with synthetic responses, including the plain version string and HTTP 201 bulk response. Additional cases cover malformed versions, unsupported upgrades, starting health, protected-state drift and uncertain outcomes. Live resource, storage, health and applied-hash checks run again in the next approved read-only plan.

## Coolify updates during releases

Automatic updates can install a newer control-plane version between release preparation and the approved plan. The update action checks the instance's automatic-update setting and compares the installed version with the available version. An update during rollout can also make the API temporarily unavailable. The release checks version at planning, mutation preflight, image readback and final verification. An unsupported version found before the first write blocks the release. If discovered at image readback, it stops before the deployment request and records reconciliation required. These checks cannot lock the Coolify instance between HTTP calls. [Versioned update action](https://github.com/coollabsio/coolify/blob/378ce3735c4522ebb6b68e93b909b0511f278763/app/Actions/Server/UpdateCoolify.php) and [official update guide](https://coolify.io/docs/core/instance-management/update)

Review **Settings → Updates → Automatic updates** before approving a production run. If `AUTOUPDATE` is managed in the instance configuration, verify that effective setting instead. Schedule control-plane changes outside the release window and recheck the authenticated installed version before approval. The effective automatic-update setting for the 4.7.9 upgrade is unverified.

After OWNER review and merge, require a successful `push` CI on the new `master` SHA with `validate`, `containers`, and `ready` green. That run triggers **Publish production images** for the same SHA. If the automatic publisher is missing, start a fresh `image-release.yml` dispatch on `master` with `source_sha` set to the new full SHA. A successful publisher triggers **Deploy approved production release**. If no fresh deployment run exists, dispatch `production-deploy.yml` on `master` with `release_run_id` set to that successful publisher run ID. Use one fresh deployment run at attempt 1, with new approval in the `production` environment for that SHA. Do not rerun [failed release 45911888586](https://github.com/yohanesarmenian/invitation_joven/actions/runs/45911888586) or reuse its approval.

## What the approved job verifies

The target file `ops/deploy/production-target.json` contains only non-secret identity and public origins. Wrong UUID/server, repository, branch, domains, version, non-immutable images, active deployments, unexpected startup hooks/commands, webhook mode, raw deployment mode or missing health evidence stops the release. Core services must match the reviewed production Compose; unrelated tunnel services/settings are preserved, not rewritten.

The plan captures previous immutable references, their verified common source revision, deployment IDs and keyed integrity seals. It contains no raw env values, Compose content, database credentials or log/API responses. The plan is uploaded **before** any Coolify write. Previous source must be an ancestor of or identical to the new source; divergent/newer production cannot be overwritten. The only exception is an OWNER-approved history transition for this run (see [Rewritten history transitions](#rewritten-history-transitions)). Current master/OWNER approval, the history check and all protected state are rechecked immediately before mutation and again before deployment. A protected-state change, history evidence change or master moving after env update yields `UPDATED_NOT_DEPLOYED`/reconciliation evidence, not a blind deployment or automatic compensation.

Only `API_IMAGE`, `ADMIN_WEB_IMAGE`, `INVITATION_WEB_IMAGE` change. No application settings, source refs, domains, Cloudflare configuration, PostgreSQL role/URL/password, `CREDENTIAL_SECRET`, OWNER, Event, invitation or volume is mutated. Database work is exclusively the existing approved image's migration gate:

**PostgreSQL healthy → migrate exit 0 → API healthy → Admin and invitation web healthy.**

A `200` from the deployment API is only queue acknowledgement. Success requires the exact requested API deployment to finish and remain the newest application deployment, its approved Git commit, matching applied configuration hashes, the three approved image values still read back, protected configuration still matching, a timestamped `Prisma migrate deploy succeeded.` log from that deployment, and Coolify `running:healthy`. Reviewed Coolify v4.7.5 excludes `restart: "no"` one-shot services from aggregate running-container health; the migration is checked separately. The four running core services may not be excluded from health checks. Read-only HTTPS probes check Admin `/login`, the public root and an unauthenticated Admin API rejection. They do **not** claim real OWNER login, a personal invitation design, RSVP business acceptance or public wedding-launch approval.

Despite its OpenAPI schema, reviewed v4.7.5 deliberately hides `configuration_snapshot`/`configuration_diff` in `ApplicationDeploymentQueue`, even for `read:sensitive`. The adapter does not invent those fields in live responses. The versioned successful-deployment handler computes a hash of its full internal configuration snapshot (including image environment values), writes `DeploymentQueue.configuration_hash`, and writes the same hash to `Application.config_hash`. The plan first confirms that the installed API exposes a matching existing applied record; missing evidence blocks **before** mutation. After deployment, those exposed SHA-256 hashes must match, and a changed image trio must produce a different applied hash. Raw encrypted/decrypted snapshots are never required or exported. Registry metadata, pre/post env readback and protected-state seals supply the remaining evidence under the exclusive-writer operating rule. Tests intentionally omit the hidden snapshots. If the installed API does not provide matching applied-hash evidence, stop and reconcile through supported Coolify operations; never fabricate or manually overwrite hash fields.

The Coolify start endpoint has no reviewed per-request Git-commit pin for a Compose resource tracking master. Therefore the workflow rechecks master before each write and verifies the actual cloned commit and applied configuration afterward. Do not merge another change or manually edit/redeploy the resource during an approved rollout. If master changes in the remaining server-side clone window, the rollout is reported unverified and requires reconciliation; the system does not pretend an API acknowledgement proves the selected source ran. GitHub concurrency serializes this automation, not an unrelated human/API client; the fingerprint/readback guards detect such external drift but Coolify's bulk endpoint does not provide compare-and-swap.

## PostgreSQL recovery evidence before approval

Before approving a production run, retain a recent custom-format PostgreSQL dump from the current Compose database, verify an encrypted off-server copy, and verify restoration to an isolated PostgreSQL 18 database on separate storage. Use the existing backup and recovery runbook. The production job receives the application-scoped Coolify API token and no database or host credential.

The Coolify application storage backup operation archives volume files. It cannot demonstrate a consistent logical dump or an isolated restore for this Compose application. Use an existing authorized database backup service or authenticated host execution path for those steps. Keep backup data and recovery credentials out of Actions artifacts and logs. Withhold OWNER approval if that evidence is unavailable. [Production backup and restore runbook](PRODUCTION-COOLIFY.md#backup-restore-and-rollback)

## Reading summaries and responding to failures

The Actions prepare summary shows the verified source, CI/publisher links and artifact SHA. Native **Review deployments → Approve and deploy** is the normal OWNER action. After approval, inspect the plan/outcome artifacts (90-day retention) and final summary. Archive these non-secret receipts outside Actions retention if needed. Do not publish raw Coolify configuration or logs in issue/PR comments.

- `BLOCKED`/preflight: no configuration write was attempted. Fix the stated setup/authority issue, inspect state, then use a fresh workflow run if appropriate.
  When post-plan comparison fails, `outcome.json` records all failed categories in `preflightFailures`. The summary includes the same fixed codes:
  - `PROTECTED_CONFIGURATION_MISMATCH`: inspect the protected application settings, Compose, destination, environment and storage privately. A seal mismatch alone does not identify a changed field or establish whether the change was semantic.
  - `APPLICATION_HEALTH_MISMATCH`: inspect the current container health for the approved resource.
  - `APPLIED_CONFIGURATION_HASH_MISMATCH`: inspect the applied application and deployment records against the captured plan.
  - `PREVIOUS_IMAGES_MISMATCH`: compare the three current immutable image values with the plan's expected configured references.
    The codes expose no observed configuration values. Keep the original plan and resolve the reported difference before approving another release.
- `ENV_UPDATE_REQUESTING` without complete readback, or any partial trio: inspect the three values in the existing resource and compare against the captured previous/next references. A timed-out request may still finish. Do not deploy while values are mixed.
- `ENV_UPDATE_VERIFIED` without deployment: envs changed but deployment was deliberately withheld (for example, master, approval or history evidence drift). Coolify still serves the previous source. Inspect for in-flight operations before deciding whether to restore the previous trio or approve a newer coordinated release. A fresh run refuses to plan while the configured trio differs from the serving release. After an ordinary plan, restoring the receipt's `previousImages` on the same resource returns planning to normal. If the stopped plan recorded `configuredImages` (it was recovering an interrupted rollout), the configured trio before the update was that plan's `configuredImages`. Investigate before restoring anything.
- `DEPLOY_REQUESTING`/`OUTCOME_UNCERTAIN`: inspect that exact application's deployment history and the captured known IDs before doing anything. Do not blindly resend the POST. A queue response may have been lost.
- `DEPLOY_QUEUED`/failed/timeout: the next fresh, OWNER-approved run can recover a failed or cancelled Coolify rollout that demonstrably stopped before container changes (`deploy_started_at` is null). Its Coolify record must contain the resolved commit SHA, with one pre-checkout exception: history and detail both report literal `HEAD`, the operation failed, and Coolify recorded its SSH exit-255 failure on stderr. Missing or malformed logs close that exception. GitHub source identity still comes from the verified immutable image trio and the sealed prior release receipt matched to this exact deployment UUID; a finished rollout always requires the actual SHA. The last applied hash, protected configuration, deployment history, full configured image trio and checksum-verified GitHub outcome must all match the earlier sealed plan. This also applies when the failed rollout and the applied release share a commit but have different digests. The new plan keeps the last applied image trio for rollback. It updates the three image values only if the approved release needs different digests and queues one rollout. If evidence is missing, an update was partial, or container changes may have started, leave the failure blocked for investigation. A blocked recovery ends with `Failed checks:` and fixed codes only: `NOT_FAILED_OR_CANCELLED`, `RECORD_IDENTITY_MISMATCH`, `COMMIT_MISMATCH`, `PULL_REQUEST_DEPLOYMENT`, `NOT_API_DEPLOYMENT` (for example a deployment started from the Coolify UI on top of the interrupted one), `RESTART_OR_ROLLBACK` and `DEPLOY_STARTED`. The workflow does not cancel, restart or roll back automatically.
- `DEPLOY_QUEUED` with "Deployed Git source does not match the approved release.": Coolify cloned a newer `master` commit because something merged during the rollout. The approved images are running. The next fresh, OWNER-approved run can reconcile this finished rollout without a separate step. Every check below must pass:
  - The configured trio is exactly the earlier sealed plan's next images, all from that plan's source SHA.
  - The checksum-verified outcome for this deployment UUID records that exact reason at `DEPLOY_QUEUED`.
  - Protected configuration, including the Compose Coolify applied, still equals the sealed plan's value.
  - No other deployment ran after it.
  - The finished API record has a fresh migration success.

  The new plan keeps the running trio for rollback and records its approved SHA as the previous source, because only the cloned commit's unchanged Compose ran. The new release must descend from that SHA. Any mismatch blocks the run; investigate privately. If the reconciling run is itself interrupted, it stays blocked for investigation rather than chaining recoveries.

- `ALREADY_DEPLOYED`: the exact source/images, applied configuration evidence, migration and current health were read-reconciled; no second mutation was made.

After reconciliation, manual **Deploy approved production release → Run workflow → master → release_run_id** can select the successful current-master publisher. It receives a fresh approval. It is not a CI override and cannot select a stale SHA. Never change the activation flag or protection rules merely to make a failing gate green.

## Read-only production drift diagnostic

Use **Diagnose production protected configuration drift** when a sealed production plan fails its protected configuration comparison. Dispatch it on `master` with `source_sha` set to the exact current reviewed master SHA. The job requires a fresh attempt and separate OWNER approval for the existing `production` environment. It verifies the recorded approval, master-only policy, and disabled administrator bypass before contacting Coolify. The protected token stays in the environment. If the GitHub API does not expose the bypass flag to the job, it fails closed.

Approve only the diagnostic run for this investigation. Leave any automatically prepared production release unapproved while investigating. Avoid queueing the diagnostic and another production operation at the same time because they share a concurrency group.

The diagnostic issues GET requests to the configured Coolify origin for version, the one approved application, its environment and storage, and its deployment history. It takes two consecutive snapshots, waits two minutes, and revalidates current master, workflow identity, OWNER approval, and environment protection before the delayed pair. Each snapshot also re-reads the application to compare application settings, destination, Compose, health, and applied hash during that window. The recheck covers only those fields. The full seal, environment, storage, and images are compared between complete snapshots. These sequential GETs cannot establish an atomic server snapshot.

Only `diagnostic-receipt/result.json` is published, along with an equivalent Actions summary. Both contain equality flags, a bounded list of fixed field categories and change types, and a delay. There are no API bodies, environment names or values, storage contents, record IDs, digests, or comparison keys. The report distinguishes ordered equality from membership and order changes. Diagnostic alignment uses numeric record IDs where available without changing the deployed fingerprint.

`OBSERVATIONS_CAPTURED` means all samples and application rechecks completed. `PARTIAL` preserves observations already collected, including full-snapshot comparisons when the closing application recheck fails. `BLOCKED` means no snapshot was captured. Both incomplete statuses fail the job and include a fixed sample and failure code. A missing or invalid applied hash yields an unavailable equality result. Health and destination comparisons also distinguish missing evidence from equality.

Use the reported category to investigate semantics before changing the fingerprint. An order-only observation requires matching membership and record contents. A computed value, missing field, or timestamp still requires evidence that it cannot affect deployment. Matching samples leave an earlier incident unconfirmed. The diagnostic does not publish images, build a rollback plan, or invoke the deployment entry point.

## Rewritten history transitions

Production normally moves forward along Git ancestry. When `master` was rewritten, for example to remove commit metadata, the serving commit and the new `master` commit can have diverged histories with byte-identical trees. The release refuses that move unless the OWNER authorizes the exact pair for this run.

Approval format. In the native **Review deployments → Approve and deploy** comment for the `production` environment of this run, write one line:

```text
history-transition <previous-full-sha> <next-full-sha>
```

- `previous` is the commit Coolify currently serves. `next` is the release on current `master`. Both are full 40-character lowercase SHAs.
- The pair is directional. A forward approval never authorizes the reverse.
- The approval belongs to one run. Another run, another reviewer or another environment does not count.
- Any second `history-transition` line, malformed line or abbreviated SHA disables the exception for the run.
- GitHub must report the two histories as diverged, and both commits must have the same tree. Ancestor and descendant moves use the ordinary rule, and a pair line does not change them.

The release rereads the approval and both commits at planning, before the image update and immediately before the deploy request. A missing, unreadable or different answer stops the run. A refusal before the image update makes no Coolify write. A refusal after it stops at `ENV_UPDATE_VERIFIED` (or `ENV_UPDATE_RECONCILED` after a lost update response) with `RECONCILIATION_REQUIRED` and keeps `previousImages` in the outcome. The next ordinary release from `next` needs no pair line.

Order of operations for a forward transition:

1. Back up the repository and confirm production serves `previous`.
2. Move `master` to `next` with a lease on `previous`. Wait for push CI and the publisher on `next`.
3. Approve the prepared deployment run with the pair line. Approve nothing else in that window.

Abort:

- Before approval, reject or leave the run unapproved. Nothing changes in Coolify.
- A submitted approval comment cannot be edited or withdrawn. To stop after approval, cancel the run. If it already stopped after the image update, follow the `ENV_UPDATE_VERIFIED` entry above.
- To abandon the transition, move `master` back to `previous` with a lease on `next` before anything else deploys. Production still serves `previous`.

Rollback after a completed transition:

1. Align Git first. Move `master` back to `previous` with a lease on `next`, then wait for push CI and the publisher on `previous`.
2. Approve that fresh run with `history-transition <next> <previous>`, the reverse direction.
3. Never restore image references across the transition while `master` points to the other history. Coolify clones `master`, and the rollout would not match its images.

## Rollback without data loss

1. Stop further release approvals and coordinate a maintenance window. Preserve the failed run's plan/outcome and exact deployment UUID. Confirm no queued/in-flight operation can overwrite recovery.
2. Review the previous image trio in `production-plan-<run>-1` against the last known successful rollout. A recovered plan records the separately verified last applied trio as `previousImages` and the interrupted rollout's configured trio as `configuredImages`.
3. Review schema compatibility and current database migration state privately. Image rollback does not reverse migrations; an incompatible application may require a reviewed forward fix instead. Keep the existing database, roles, credential secret and volume.
4. With explicit OWNER recovery approval, restore only the three reviewed previous immutable references on the **same** Coolify resource and deploy through the same complete Compose dependency graph. This exceptional rollback is manual; the normal automation deliberately rejects stale publisher SHAs. If the previous trio was built from the other side of a history transition, use [Rewritten history transitions](#rewritten-history-transitions) instead and align `master` before any image changes. Do not use mutable tags, selective starts, `--no-deps`, `down -v`, seeds, resets or OWNER bootstrap.
5. Verify migration exit, healthy API/webs, HTTPS and the authorized guest/Admin flows. Keep data backups/off-server recovery available under the existing production runbook. Never automatically restore a database backup over live RSVP writes. Any data restore requires separate approval, an isolated restore test and explicit cutover.

## Validation and activation boundary

Local deployment tests use synthetic manifests, registry outputs, deployment records and isolated mocked API mutations; they do not contact production for writes. Actionlint, deployment lint/tests and formatting validate source. The new read-only artifact/registry validator was also exercised successfully against the previously approved `ba7dbc3…` release (publisher `42255532624`, CI `42253642001`), including actual artifact/archive checksums, three registry images and the newly configured production reviewer policy. That test used no Coolify token, no Coolify API calls, no new image publication and no deployment. It is not hosted CI or a live rollout of this feature branch. Existing container/DB/Compose gates remain in CI.

At initial implementation, activation awaited OWNER setup and live deployment was unverified. Production run #46 subsequently completed the protected deployment and recorded a verified outcome. Public launch and authenticated business-flow acceptance require their own evidence.
