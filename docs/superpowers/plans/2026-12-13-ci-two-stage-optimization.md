# Two-stage CI Optimization Implementation Plan

> After explicit implementation authorization, use `superpowers:executing-plans` to implement this plan task by task. Do not dispatch subagents without separate authorization. Checked items record completed work. Unchecked items remain pending.

**Goal:** Reduce CI elapsed time without reducing test coverage, fixture isolation, or release authority checks.

Stage one separates execution jobs and retains strict `validate` and `ready` gates. The approved stage-two pilot adds two admin groups and splits the existing public commands between two runners. Database-backed jobs keep their own PostgreSQL services and existing serial lifecycle.

**Tech Stack:** Existing GitHub Actions Ubuntu runners, Node 22, pnpm 12.4.2, PostgreSQL 18, repository-pinned Playwright and Node test runner. No dependency upgrades.

The initial plan proposed three admin groups. After reviewing the stage-one timings on 2026-12-13, the owner authorized a local implementation of the revised two-admin, two-public design. Hosted validation and release decisions remain separate.

## Status and global constraints

- Stage one shipped through [PR #161](https://github.com/yohanesarmenian/invitation_joven/pull/161). Stage two uses branch `codex/ci-stage-two` in the same checkout, based on `69b5fabbd1bc2a45660681e0b694d0d9c10f2080`. No stage-two push, merge or deployment is authorized by the implementation request.
- At planning time the checkout was detached at `bc6482799771b3494ffc0b2ca550098e0aa5a087`. Implementation uses branch `codex/ci-stage-one` in the same workspace, based on refreshed master `0a2f32238d9613363161d8b573902ee2e1bbaa83`. The preexisting local documents were preserved byte-for-byte; two now appear as tracked differences against the newer base and are excluded from this CI change.
- Audited release/reference source is `35baa35d8f9bb92ac7e68242552166eed4e44b01`. Refresh against the approved implementation candidate before editing. The older local fixture code is not the reference: retain the newer audit-event cleanup and invitation-manager journey coverage.
- Keep every existing check, test identity, intentional skip policy, timeout/assertion strength, one-worker browser setting, zero retries, and API `--no-file-parallelism` behavior. No new skip, quarantine, or `continue-on-error` escape.
- Retain workflow permissions, concurrency cancellation, exact release SHA checks, immutable image verification, backup/restore requirements, OWNER approval, migrations, rollback preparation, and production health checks. Image publishing and production deployment workflows are outside scope.

## Evidence and measurement limits

Reference [CI run 48910731168](https://github.com/yohanesarmenian/invitation_joven/actions/runs/48910731168) completed in **20m20s**. The sequential browser steps inside `validate` took **10m10s** for admin mock tests, **5m26s** for real journeys, and **21s** for real import. Separate public-browser and containers jobs took **8m05s** and **5m01s**, respectively.

The reference admin suite has 213 tests across 22 spec files; journey has 56 tests and import has 5. These are historical observations, not permanent hard-coded acceptance counts. Compare discovered test identities and outcomes at the same candidate revision.

The initial CI target was 8–12 minutes. Production approval, queueing and rollout time are outside the CI measurement.

Measure workflow creation to `ready` completion, each job's queue/provisioning and execution times where exposed, setup time, test-step duration, and summed runner minutes. Do not equate summed individual test durations with job wall time. Compare the same runner class and materially equivalent application/test code; record cold/warm cache conditions and incomplete telemetry.

## Stage one: independent jobs, unchanged suites

All six execution jobs can start independently. None waits for `checks` or receives another job's build output.

| Job | Responsibility | Database / service isolation |
| --- | --- | --- |
| `checks` | Existing Prisma generation/validation, migrations/status, OpenAPI/client generation and drift check, lint, deployment-tool tests, typecheck, unit/integration tests, full build | Own PG18 container, database `invitation_qa_checks` |
| `admin-browser` | Entire existing admin mock browser suite | Own admin dev server and mock API; no PostgreSQL or DATABASE_URL |
| `real-journey` | Entire current journey suite, including invitation-manager coverage | Own PG18 container, database `invitation_qa_journey`, API/admin/public processes |
| `real-import` | Entire real import suite, retaining serial scenario lifecycle | Own PG18 container, database `invitation_qa_import`, API/admin processes |
| `public-browser` | Existing production-build smoke, public regression, venue checks | Existing synthetic setup on its own runner; unchanged |
| `containers` | Existing image build/smoke, production Compose, role initialization and restore proof | Existing disposable Docker resources on its own runner; unchanged |

Each new execution job installs locked dependencies independently. `checks` keeps the former non-browser validation commands and their ordering. Both database browser jobs generate Prisma and apply/check existing migrations against their own empty databases. Journey must additionally build API output before starting tests and fixtures; it currently consumes `dist`. Import keeps its existing API dev startup. Admin mock uses the checked-in generated client; the `checks` drift check still gates the result.

**Gate contract:** `validate` becomes an `if: always()` aggregator requiring exactly `checks`, `admin-browser`, `real-journey`, and `real-import` to succeed. `ready` continues requiring `validate`, `public-browser`, and `containers` to succeed. Failure, cancellation, skip, missing result, and unknown result never count as success. Preserve exactly one successful job named `validate`, `containers`, and `ready`, as required by the existing publisher. A cancelled workflow must not become publishable even if an aggregator never runs.

### Database and fixture contract, both stages

1. **Separate infrastructure:** The three database jobs each get their own GitHub-hosted Ubuntu runner and fresh PG18 service container. Database names alone are not the isolation boundary. Use the existing synthetic role `invitation_ci`, a CI-only password, and explicit loopback connection values. Reusing port 5432 is safe only because the runners are separate. No production/staging service or shared persistent volume is permitted.
2. **Fail before mutation.** A CI guard checks the exact expected database name for the job, role, loopback host, port and both existing test flags before migrations or fixtures. It rejects nonempty `PGOPTIONS` from the supplied or inherited environment before creating a client. A read-only `SELECT current_database(), current_user` must match the expected identity. An unknown job, remote host, missing configuration or identity mismatch exits nonzero without logging credentials. CI uses no `.env` fallback. Existing fixture safety checks remain in force.
3. **Scoped fixture lifecycle:** Journey retains UUID-scoped owner/staff/event/invitation fixtures. Import retains a unique run marker, its serial tests, transactional cleanup, and the master fix deleting fixture-owned audit events before related records. Preserve unrelated records. Do not introduce shared seed state or broad table truncation. Failed teardown remains a test failure; runner disposal does not hide it.
4. **Independent processes:** Keep exact existing loopback origins and matching runner/server environment. Keep `reuseExistingServer: false`. Mock state is private to each runner process; no shared cookies, authentication state files, uploaded CSVs, or mutable fixture objects across jobs. Use local temporary paths scoped to the scenario when filenames are reused.
5. **Restricted reuse and output:** Retain the existing pnpm dependency cache. Do not share database dumps, volumes, `.env`, sessions, `.next`, `node_modules`, or built application artifacts between jobs. Keep capture settings disabled. If timing/coverage evidence is saved, whitelist synthetic test IDs, status, timings, revision and job names; exclude passwords, tokens, guest data and attachments. Ephemeral service disposal applies on failure/cancellation too; fixture cleanup must still be verified on normal completion.

### Task 1: split execution and enforce isolation

**Files:**

- Modify `.github/workflows/ci.yml` for six execution jobs and the strict `validate` aggregator.
- Create `ops/deploy/ci-workflow.test.mjs` for command coverage, job dependencies, mandatory gates, and prohibited bypasses.
- Create `ops/deploy/ci-database-guard.mjs` and `ops/deploy/ci-database-guard.test.mjs` for environment/connected database identity checks.
- Update this plan's evidence section after an authorized pilot; do not mark unexecuted steps complete.

**Interfaces:** `ci-database-guard.mjs --job checks|real-journey|real-import` reads the existing database/test environment and resolves the exact expected name from a fixed mapping above. It performs only a read-only identity query, exits 0 on agreement and nonzero on rejection, and prints no connection string. Keep environment validation and connected-identity validation separately testable. Use the repository's installed database driver; no new dependency is required.

- [x] Add failing contract tests proving every former `validate` command is assigned to the intended new job, all gates require success, and browser jobs are not accidentally serialized behind `checks`.
- [x] Add failing guard tests for remote host, missing flags, wrong role/name, wrong connected identity, and unknown job; a rejected environment must not attempt a connection. Add the valid synthetic cases.
- [x] Implement the guard and workflow split, preserving existing migration/fixture checks and master cleanup fixes. Confirm no production workflow or publisher mutation.
- [x] Run `pnpm deploy:lint` and `pnpm deploy:test`, including existing image-release authority regressions. Compare candidate test inventories against the unsplit commands, then run each assigned suite on fresh isolated infrastructure. Prove real import works without data left by API or journey tests.
- [x] Measure PR CI and subsequent master CI from the authorized stage-one release. The two available results are recorded below. Do not trigger historical deployments or synthetic releases for timing.

## Original entry criteria for the admin-only split

The following decision rules applied to the original three-admin proposal. The measurements below explain why the owner chose a different local pilot. The eight-runner capacity check and hosted performance decision remain open.

1. **Correctness and independence:** Three consecutive representative stage-one CI runs pass without added retries or unexplained intermittent failures. All original test identities remain present, intentional skips are unchanged, fixture teardown succeeds, and import/journey each start from their own empty migrated database. A material code/config change resets affected evidence only.
2. **Admin remains the bottleneck:** Its median job duration exceeds the next-longest execution job by at least **90 seconds**. If another job already controls completion, stop and reassess rather than adding ineffective admin parallelism.
3. **Runner capacity is available:** The observed median queue/provisioning delay is at most **60 seconds**, and available concurrency can accommodate eight execution jobs in stage two. Do not assume the account's concurrency quota. If capacity is unknown or busy, resolve that evidence before enabling more jobs.
4. **Benefit is plausible:** Using measured stage-one setup/test timings, forecast at least **90 seconds and 10%** improvement in total CI elapsed time, with no more than **30%** increase in summed runner minutes. If the forecast misses either speed threshold or the cost ceiling, retain stage one and revisit the proposal.
5. **Owner authorizes stage two:** Present the timing, coverage, fixture and cost evidence with the exact candidate revision. Passing criteria is not itself permission to change workflows. No automatic promotion, merge or deployment.

## Stage two with two admin and two public jobs

### Hosted stage-one baseline

Both first attempts succeeded on the same source tree and Ubuntu runner image. Times run from workflow creation to completion of `ready`. Runner time sums job durations including gates, before billing adjustments.

| Run | Elapsed | Admin job | Public job | Journey job | Summed runner time |
| --- | ---: | ---: | ---: | ---: | ---: |
| [PR #161](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49123485499) | 10m53s | 10m35s | 8m12s | 4m44s | 32m23s |
| [Master](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49125411501) | 8m52s | 8m35s | 8m35s | 6m26s | 33m26s |

The six execution jobs began 3–4 seconds after workflow creation. These timestamps combine scheduling and startup. Actual capacity for eight simultaneous jobs and comparable cache warmth remain unverified. Only two representative runs were available. The median admin lead was 71.5 seconds, below 90 seconds. On master the public job ended one second before admin. Even an instant admin job would have saved at most eight seconds with other durations held fixed. Stage one already met the original target.

The owner approved testing the revised split locally despite the incomplete baseline. The preliminary estimate of about seven minutes and 8% more runner time assumes comparable startup times, spare capacity, and modest extra cold compilation. It is a forecast. Before enabling a hosted pilot, confirm capacity and obtain authorization. Use the acceptance criteria below to decide whether to retain the change.

### Task 2 — deterministic allocation and coverage

| Execution job | Selection | Reference timing on PR / master |
| --- | --- | ---: |
| `admin-browser-a` | Manifest group A, including invitations, auth, import and messages | 291 / 229 s |
| `admin-browser-b` | Manifest group B, including admin layout, RSVPs and filters | 290 / 216 s |
| `public-browser-regression` | Full default public dev-server regression command | 360 / 376 s |
| `public-browser-smoke` | Build once, run the optimized production suite, then the published-venue suite with its own fixtures | 94 / 97 s |

Admin estimates sum reported test durations by whole file. Public estimates sum step times. Both exclude runner setup. Public regression uses `pnpm run dev`. Only the production configuration runs `pnpm start` and requires the build. The separate venue command starts its own dev server and mock. Files shared between configurations exercise different modes and must remain in each one.

`ops/deploy/ci-admin-suites.json` owns the exact file allocation. Run `node ops/deploy/ci-admin-suites.mjs --check` to check membership, or use `--suite a` or `--suite b` to validate then execute a group. Assign any new spec to one group. The runner invokes the installed Playwright CLI from `apps/admin-web` with escaped, anchored paths. The default local command still runs the whole suite.

Each execution job installs independently and starts fresh mock and web processes. The admin session map is process-local. Hooks and serial order within a file stay together. The public request counter stays serial. No mock job receives a database. The two strict `always()` gates retain the names `admin-browser` and `public-browser`. The dependencies of `validate`, `ready` and the publisher are unchanged.

- [x] Reject invalid groups, incomplete or duplicate assignments, extra CLI arguments and child failures. Compare the actual selected Playwright listings against unsplit discovery, including project, file, location, title path and expected status.
- [x] Require eight independent jobs and the original public commands. Execute the four actual gate scripts with successful, failed, cancelled, skipped, empty and unknown results.
- [x] Verify all four browser jobs on isolated runners and compare the outcomes with stage one.
- [ ] After separate authorization, collect three comparable hosted pilot runs and record queue time, total elapsed time, runner time and the retain/revert decision.

### Local stage-two verification on 2026-12-13

The four jobs ran sequentially in separate Linux containers on one Docker Desktop host. Each used its own frozen install, Node 22.23.4, pnpm 12.4.2 and Playwright 1.63.0 with the matching preinstalled Chromium. Only dependency caches were reused. Each test command used one worker and zero retries. The first local public harness omitted the tracked audio asset read by the mock API. After that process failed with `ENOENT`, the full regression command ran on a fresh runner with the original file. No application, fixture or Playwright configuration changed.

| Selection | Passed | Existing skips | Playwright time |
| --- | ---: | ---: | ---: |
| Admin A | 121 | 0 | 6.0 min |
| Admin B | 92 | 0 | 4.5 min |
| Public regression | 168 | 1 | 6.3 min |
| Public production | 56 | 0 | 1.4 min |
| Public venue | 2 | 0 | 9.3 s |

The local production build succeeded. All 440 browser selections matched discovery and master run 49125411501 by mode, project, file, location, title path and outcome. The performance test skipped in dev passed under the optimized build. Counts describe this revision only. These local times exclude setup and cannot establish GitHub Actions speed or cost.

Deployment lint, all 178 deployment-tool tests, actionlint and scoped formatting checks passed. The four admin runner tests and seven workflow tests also passed in Linux. The unchanged journey and import listings matched the 56 and 5 passing tests in that master run. The database suites, application unit tests and image builds retain their master evidence. They were not rerun. The owner's unrelated local documents were excluded. Temporary validation containers and their dependency cache were removed.

## Stage-two acceptance and fallback

- Exact test-identity coverage and existing skip policy are preserved. Every group is independently repeatable on an empty runner; no new race, retry, cross-group state leak, or cleanup failure remains unexplained.
- Median end-to-end CI elapsed time improves by at least **90 seconds and 10%** versus the stage-one baseline under comparable conditions; summed runner minutes increase by at most **30%**. Report queue and execution changes separately.
- All gates and release-authority regression tests pass. An unsuccessful, skipped, cancelled, or absent required group cannot produce a publishable CI result.
- If stage two fails correctness or performance acceptance, retain/restore the stage-one workflow in the proposed change. Reverting a deployed configuration or merging any fallback still requires its normal authorization. No rollback of the application or database is part of this CI plan.
- Keep further public splitting, database-suite changes, worker increases and Docker cache changes outside this pilot.

## Review focus

| Failure mode | Planned proof |
| --- | --- |
| Aggregator hides a skipped/cancelled/missing job | Task 1/2 YAML contract tests and synthetic result cases; publisher authority regressions |
| CI connects to unintended database before fixture guard | Task 1 rejects environment before connection, validates actual identity before migration |
| Audit-event cleanup regresses or import depends on earlier suites | Task 1 starts from empty per-job databases and preserves the newer master cleanup order |
| Sharding omits new files or depends on another mock's state | Task 2 manifest rejection tests, identity union check, and fresh-process group runs |
| More runners increase cost/queue time without speeding completion | Stage-two entry criteria and post-pilot acceptance compare full workflow and runner minutes |

## References and capability limits

- [Reference workflow at audited SHA](https://github.com/yohanesarmenian/invitation_joven/blob/35baa35d8f9bb92ac7e68242552166eed4e44b01/.github/workflows/ci.yml) and [admin specs at that SHA](https://github.com/yohanesarmenian/invitation_joven/tree/35baa35d8f9bb92ac7e68242552166eed4e44b01/apps/admin-web/e2e) were read using authenticated GitHub CLI; no remote state was changed.
- [GitHub service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers) documents per-job service creation/destruction and Linux runner requirements.
- [Playwright sharding](https://playwright.dev/docs/test-sharding) documents file-level partitioning without `fullyParallel`; this plan uses an explicit allocation to balance historical durations while retaining whole files.
- Direct Context7 tools were unavailable. Official documentation was consulted instead; execution must verify behavior against the installed lockfile version. Documentation lookup and historical logs do not establish new implementation correctness or performance.

**Original planning task:** Only this Markdown document was added at that time. The later implementation authorization and evidence are recorded below.


## Stage-one implementation evidence (2026-12-13)

The following sections record the local evidence available before PR #161. The later hosted measurements appear in the stage-two section above.

### Initial CI split before the redirect fix and independent review

- The initial patch covered the CI workflow, database identity guard, their regression tests and this plan. Fixtures, browser tests, Playwright configuration, lockfile, publisher and deployment workflow remain unchanged through the subsequent fixes.
- The initial deployment-tool suite passed 171 tests, including ten new tests for guard behavior, teardown, command assignment, independent jobs and the actual gate scripts. The author strengthened the gate assertions and reran the suite successfully.
- Actionlint and deployment lint passed. Linux Node 22.23.4 / pnpm 12.4.2 validation passed Prisma generation/validation, fresh PG18 migration and status, generated contract drift check, repository lint/typecheck, and full build.
- All 1,214 unit and integration tests passed on the initial CI split (API 451, admin 508, invitation 248, generated client 7). At that point the application and its tests were unchanged. Browser inventories were admin mock 213 in 22 files, journey 56 in 12 files and import 5 in one file.
- Validation uses separate disposable Linux runner filesystems and three separate PG18 containers. Each DB guard connects through its own PG network namespace at localhost:5432 before migrations. Only dependency content/metadata caches are reused; no node_modules, application builds, fixture data or sessions are shared between jobs. The admin mock runner receives no DATABASE_URL.

Environment notes: Windows reserved port 5432, so Linux containers were used rather than relaxing the guard. The first read-only mount attempt could not verify the target; subsequent installed Linux runtimes verified it successfully. The first unit run accidentally included the preserved local glossary and failed two copy-guard assertions; the validation snapshot was corrected to the base revision's unrelated docs, the two assertions passed, then the entire interrupted unit suite passed. Original workspace document bytes remain unchanged. An offline install initially lacked pnpm metadata; copying the dependency metadata cache resolved installation without bypassing supply-chain policies.

The initial author review checked aggregate steps and the order of migration, status and test commands. The owner subsequently authorized an independent review of the complete split and redirect fix.

The retained [CI run 49098862684](https://github.com/yohanesarmenian/invitation_joven/actions/runs/49098862684) at base `0a2f322` recorded public-browser SUCCESS (8m13s) and containers SUCCESS (4m30s). Both job definitions remain unchanged. The admin image now has changed application input, so the containers result is historical only. Hosted verification of the candidate, including the image smoke tests, queue/setup/test times and summed runner minutes, still requires separately authorized CI. The three-run entry criteria for stage two remain in force.

### Initial browser results before the redirect change

| Suite | Result | Local test-step wall time (not hosted CI) |
| --- | --- | --- |
| Real import | 5/5 passed on its own fresh PG18 database | 33.5 s |
| Real journey | 56/56 passed on its own fresh PG18 database | 317.9 s |
| Admin mock, full suite | 211 passed / 2 failed | 537.5 s |
| Admin mock, two failed cases only | 2/2 passed, no source/config changes | 5.9 s Playwright report |
| Admin mock, complete affected files | 27/27 passed, no source/config changes | 1.0 min Playwright report |

The failing full-run cases were `messages.e2e.ts:444` (message 401 session-ended route) and `rsvps.e2e.ts:315` (RSVP 401 session-ended route). Both retained their strict page-error assertions and failed on `Performance.measure` negative timestamps for the corresponding RSC components. The focused runs used fresh mock/server processes, unchanged workers/retries/assertions, and the existing dev compilation cache. They do not substitute for a clean full-suite run or prove that cold-start/order/resource effects are resolved.

Both database-backed browser suites restored exact before/after row counts across all 26 public tables, including empty fixture-owned audit/admin/import tables and the existing singleton defaults. This is row-count/teardown evidence, not a claim of a complete data-content comparison.

### Admin 401 investigation on 2026-12-13

The session check and list reads start concurrently. In the failing sequence, the mock authenticated the session, then the list returned 401 and invalidated it. Both documents streamed with status 200. Calling `redirect()` in the async list rejected its Flight chunk with `NEXT_REDIRECT`. A request that instead sees an expired session before streaming can return a 307 and miss this path. Both the cold and cache-warm two-case controls passed, with the RSVP request taking the 307 path.

The four-case reproducer selects each immediately preceding malformed-response test and the corresponding 401 test with `--grep "malformed@|401 reads use generic session-ended route"` in the two affected files. This warms each route in the same server process. The comparison used Node 22.23.4, pnpm 12.4.2, Playwright 1.63.0 with its pinned Chromium, Next 16.4.6 and React 19.3.0. The former preparation ran the pre-browser checks through the full build on an isolated PG18 service, using the guarded QA database, a checksum comparison for generated outputs and the job environment. The split preparation had no database, generated Prisma client or production build. Both used fresh server and mock processes per experiment.

| Preparation | Server debug time origin | Outcome | Message / RSVP end in ms |
| --- | --- | --- | --- |
| Split, original code | Unmodified | 4 passed | 62.66 / 92.53 |
| Former, original code | Unmodified | 4 passed | 91.13 / 96.39 |
| Split, original code | 150 ms earlier | Both 401 tests failed, 2 passed | −65.50 / −67.83 |
| Former, original code | 150 ms earlier | Both 401 tests failed, 2 passed | −55.81 / −42.87 |
| Split, corrected code | 150 ms earlier | 4 passed, both chunks fulfilled | −67.20 / −42.26 |

Only the disposable server's emitted Flight `:N` timestamp was shifted for the clock experiment. Temporary observers captured request order, redirect state, times and the original browser stack. Neither the browser timing API nor the strict exception path was changed. In Next's bundled `react-server-dom-turbopack-client.browser.development.js`, lines 4630 and 3673 convert server debug times to the browser timeline. In `flushComponentPerformance` (3987–4045), the rejected component path bounded the start at zero but passed a negative end to `performance.measure`. Chromium threw the [User Timing TypeError](https://www.w3.org/TR/user-timing/#convert-a-mark-to-a-timestamp) and the original pageerror listener failed. Both reproductions showed a redirect rejection distinct from the stream closure reason. Neither needed a destination-stream error. That log also occurred in a passing 27-case control.

This establishes a sufficient trigger in both preparations. The original contended run did not record its time origins. The magnitude and source of that run's offset, including any contribution from Docker host load, remain unknown. The [React report](https://github.com/react/react/issues/37561) and [Next report](https://github.com/vercel/next.js/issues/99032) provide context. The comparison gives no reason to add a build to the mock job.

### Redirect fix and local regression evidence before independent review

The redirect fix changed two admin list components, added one shared redirect component and updated the message and RSVP unit tests.

Only a late 401 in `MessageResults` or `RsvpResults` returns the no-props `SessionEndedRedirect` Client Component. The server still decides access. The component calls Next's [render-time redirect](https://nextjs.org/docs/app/api-reference/functions/redirect#client-component), including during initial SSR, to the existing `/login?session=ended` destination. This lets each list complete its Flight response without passing any protected data to the redirect. The loading boundaries, earlier session checks and 403 handling remain intact.

Both unit regressions failed before the change and then passed (15/15 across both files). Each requires the async list to resolve and the rendered result to throw the exact session-ended redirect. Admin lint, formatting, typecheck with the normal generated Prisma client, all 509 admin unit tests and the admin production build passed. The first standalone typecheck caught a missing return in the component and missing generated types for real fixtures. The component now returns the redirect and the checks runner supplied the generated types. No generation step was added to the mock job.

The uninstrumented affected files passed 27/27 in 63.2 s. Fresh Playwright listings matched the retained ordered file/title/test multiplicities for admin (213), journey (56) and import (5), with unique full identities, one worker and zero retries. The original journey and import results remain prior evidence for their unaffected scenarios. Deployment lint and all 171 tooling tests passed again in the preparation comparison. The unchanged API, invitation and generated-client suites also passed there. These checks use base documents in disposable Linux filesystems. The owner's divergent glossary still has the two previously recorded copy-guard failures when included, and no all-working-tree pass is claimed.

**Full admin verification.** A fresh solo Linux runner used a frozen install with cached dependency content, the pinned browser image and no preexisting dev output, production build, database URL or diagnostic changes. `pnpm --filter admin-web exec playwright test` exited 0 in 441.881 s with **213 passed, zero failures, zero skips, one worker and zero retries**. The ordered results matched all 213 discovered identities. Messages (#184) and RSVP (#208) passed with their original strict listeners. The log contained zero negative timestamp errors and one destination-stream error. This single full local pass establishes the candidate result under these conditions. It cannot establish long-run stability or hosted performance.

All task-owned validation containers, anonymous PostgreSQL volumes and the task-specific dependency-cache volume were removed. The preexisting `invitation-saas-testdb` was preserved. Sanitized `diagnosis-*` records, input hashes, the full result inventory and the original local document backups remain in `.git/codex-ci-stage-one-backup`. No commit, push, PR, merge, deployment or stage-two implementation was performed.

### Independent review and corrections on 2026-12-13

A fresh reviewer examined the ten-file candidate against `0a2f322`. The review found one important test gap and no critical defect. Three minor findings and a separate check of inherited PostgreSQL options brought the total to five.

| Finding | Correction and evidence |
| --- | --- |
| Guard tests could pass after client creation | Each invalid input now requires zero factory calls outside the guard's error handler. The counter exposed both previously accepted option cases before the guard fix. |
| Inherited PostgreSQL options | The guard rejects nonempty `PGOPTIONS` even when a supplied environment omits it. With Node 22.23.4, pg 8.23.0 and a disposable PG18 checks database, the CLI verified one authorized connection for the valid case. The inherited-option case exited 1 with a sanitized error and zero additional authorized connections. Both containers were removed. |
| Workflow prerequisites | Tests now require dependency installation before Chromium, Chromium before the first browser suite, and identity verification before migration, status and tests in that order. Execution steps cannot override `DATABASE_URL`. The original tests missed 15 simulated workflow errors. The updated tests caught all 15. |
| Redirect client boundary | The protected-page session test checks the leading `"use client"` directive. Both late 401 tests require the shared component and the exact rendered redirect. In-memory controls caught deletion, commenting out and moving the directive after executable code. |
| Evidence chronology | Initial CI results, redirect verification and post-review checks are recorded separately. |

Post-review checks passed on Windows with Node 22.19.0 and pnpm 12.4.2. All 172 deployment-tool tests and 34 tests across the three affected admin files passed. Deployment lint, focused admin lint, formatting and admin typecheck passed. The initial local typecheck found stale generated Prisma types. Regenerating the ignored client from the current schema resolved those errors without a migration.

This follow-up changed the database guard, tests and plan. The earlier 213/213 browser result remains applicable because the workflow, browser inputs and application runtime did not change. The full admin unit and browser suites were not rerun during this follow-up. Hosted candidate results remain unverified.
