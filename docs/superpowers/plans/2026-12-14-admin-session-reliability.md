# Admin session reliability and draft protection (Mind 6 worker brief)

Goal: the owner stops losing the admin session unexpectedly and stops losing unsaved work. Keep the fixed 12-hour absolute lifetime and raise the idle timeout to 60 minutes. Only genuine interaction counts as activity. Warn 5 minutes before expiry, recover from connection drops, and let the user sign in again without losing the page.

Coordinator: Mind 6 (Orca chat in the main checkout). This file is the worker brief. Leave it uncommitted with the rest of the work.

## Workspace (verified by Mind 6, 2026-12-14)

- Worktree: `C:/Users/yohan/orca/workspaces/invitation_joven/admin-session-reliability`
- Branch: `yohanesarmenian/admin-session-reliability`
- Base: `origin/master` = `7d5e48080de2d032555a41f7ed37f0d69e019f03`. The tree was clean at creation.
- Disk: C: has about 11 GB free (98% used). Keep artifacts lean and delete heavy temp output (traces, videos, `.next` caches you created) when done. Report it if you run out of space.
- Run `pnpm install --frozen-lockfile` once in this worktree. Setup hooks were skipped.

## Reported problem

1. The owner is logged out after about 30 minutes inactive, then a refresh.
2. The owner is logged out unexpectedly during apparently active work, especially after editing configuration, switching tabs or refreshing.

Don't assume the idle timeout explains scenario 2. Find the real causes with evidence. Classify each finding as a confirmed defect, expected current behavior, or an unreproducible hypothesis.

Current code (verify yourself): `apps/api/src/auth/admin-session.service.ts` has `ABSOLUTE_SESSION_MS` 12h, `IDLE_TIMEOUT_MS` 30m, `LAST_SEEN_UPDATE_THRESHOLD_MS` 5m. Look at what the 5-minute write threshold does to the effective idle window. Ask whether `lastSeenAt` lags actual activity, and whether SSR/RSC requests, prefetches, polling or background fetches touch or skip the session. Also check whether server-side rendering in `apps/admin-web/src/auth/server-session.ts` and client code treat 401, 403, network error, timeout and 5xx the same way on every path. That includes `(protected)/layout.tsx`, `session-ended-redirect.tsx`, `browser-client.ts`, `auth-state.ts`, every client fetch helper under `apps/admin-web/src/**`, CSRF failure recovery, and Next middleware/proxy if any. Also check cookie attributes and expiry (Max-Age vs session expiry, `__Host-` prefix, and anything that would drop the cookie on refresh), plus multi-tab and concurrent request races.

Docs to read: `docs/TECHNICAL-ARCHITECTURE.md` (auth section), `docs/OPEN-QUESTIONS.md`.

## Approved policy

1. Fixed 12-hour absolute lifetime from successful authentication. Ordinary activity never extends it. A fresh login may create a new session.
2. Idle timeout 60 minutes.
3. Genuine interaction counts as activity: typing, clicking, scrolling, editing. Background polling, prefetch, visibility changes and an unattended open tab do not.
4. Warn 5 minutes before whichever expiry applies first.
5. Preserve unsaved work during connectivity problems and auth expiry.
6. Reauthenticate without needlessly discarding the editing context.
7. Same behavior for every admin role (OWNER, INVITATION_MANAGER, guest manager, CHECKIN_STAFF, and any others in the schema).
8. Production security protections stay intact.

Prefer the existing `AdminSession` model (`expiresAt`, `lastSeenAt`, `createdAt`). If you truly need a schema change or migration, stop that portion and report it to Mind 6 with the reason. Don't implement it.

## Phase A: investigation and session reliability

- Reproduce with synthetic accounts in an isolated environment. Trace login and cookie issuance, SSR and refresh, API requests and activity timestamps, client navigation and expiry redirects, tab switching and backgrounding, connection recovery, temporary failures (offline, timeout, 5xx), multiple tabs, concurrent requests, CSRF recovery and revocation.
- Activity tracking: explicit and throttled. For example, a client heartbeat or activity ping is sent only after real user input, at most once per N minutes, coordinated across tabs (BroadcastChannel or storage event, no sensitive data). Server validation stays authoritative. The server-side activity write must be bounded: no DB write per request, and a write threshold that cannot shorten the effective 60-minute window. Pick the design and justify it in the receipt.
- Revoked, disabled, expired or password-changed sessions must never be revived by an activity call.
- The client needs to know both expiry deadlines for the warnings. Expose them from the existing session endpoint if possible; adding fields is fine. Don't expose tokens.

## Phase B: expiry and connection recovery (Indonesian copy)

1. Idle expiry approaching: warn 5 minutes before, with a "Lanjutkan sesi" action that records legitimate activity.
2. Absolute expiry approaching: explain that sign-in will be needed again. Offer no action that extends the absolute lifetime.
3. Network failure: keep the editing state, e.g. "Koneksi internet terputus. Perubahan Anda belum tersimpan.", with retry or recovery. Network errors, 5xx, an unavailable auth service and ordinary 403s are never treated as logout.
4. Confirmed expiry (401): "Sesi Anda telah berakhir. Masuk kembali untuk melanjutkan pekerjaan." Prefer reauth that keeps the current page and editing state, such as an in-place sign-in dialog, over a hard redirect that drops the form. Hide sensitive content while unauthenticated. Restore editing state only after successful sign-in as the same account, with current permissions revalidated. Handle a different account, a role change, a disabled account, a password change and a revoked session safely. A different account must never see the previous account's state.
5. Interrupted saves: never auto-replay a mutation with an uncertain outcome. Prevent duplicate invitations, imports, RSVP updates, messages and destructive operations. Reconcile using existing mechanisms (refetch, version/concurrency checks, import batch state).

## Phase C: unsaved-work protection

Audit protection for: create/edit invitation, event management, event content, RSVP editing and policy settings, music settings, message templates, guest import configuration. Give each consistent protection against accidental navigation, refresh and session expiry.

Recoverable drafts:
- Never store passwords, tokens, CSRF values or other auth material in browser storage.
- No plaintext guest personal data (names, phones, addresses, notes) in persistent browser storage. In-memory preservation across in-place reauth is fine.
- Key drafts by account id + workflow + record. Clear them on confirmed save, explicit discard and explicit logout.
- Keep optimistic concurrency and stale-data checks. Respect import-preview expiry and ownership. Never silently retain uploaded files.
- If recovery across a full browser reload needs a new retention policy, a persistent draft schema or another architecture decision, stop that portion and report the exact decision needed. Finish the in-memory and in-place-reauth protections first.

## Parallel boundaries (read-only overlap check done by Mind 6)

Other active worktrees with uncommitted work, under `C:/Users/yohan/orca/workspaces/invitation_joven/`:

- Mind 4 `admin-ui-consistency` changes most admin components. These include `components/unsaved-changes.tsx`, every form component, `app/layout.tsx`, `e2e/mock-auth-api.ts` and `tests/admin-shell.test.tsx`.
- Mind 5 `invitation-message-templates` changes invitation, template and import forms, `src/imports/*`, `src/invitations/*`, `e2e/mock-auth-api.ts`, the route inventories in `admin-read.http.integration.spec.ts`, `openapi.json`, generated schema, and a Prisma migration.
- Main checkout has uncommitted "Fix CI" changes: bulk actions, admin mutations, generated contracts.

Rules:

- Never modify another worktree or the main checkout. Read-only inspection is allowed.
- Put new logic in new auth-owned modules, e.g. `src/auth/session-activity.ts`, a session-expiry provider and reauth dialog component, a draft store. Keep edits to shared files (`unsaved-changes.tsx`, forms, admin shell, layout, `mock-auth-api.ts`) small and additive, so the other Minds can rebase onto them. Prefer a new mock module (the `e2e/mock-settings.ts` pattern) over reworking `mock-auth-api.ts`.
- If a new API route forces route-inventory and OpenAPI updates, make them, and list the exact lines in the receipt as a merge-conflict risk with Mind 5 and Fix CI.
- Keep PR #162 (bulk delete) and PR #163 (CI stage two) behavior intact.
- Keep the shadcn design system, Indonesian terms and accessible patterns (focus trap in dialogs, `aria-live` for status). See `docs/design/admin-copy-glossary.md`.

## Security

Keep these: opaque random session tokens, server-side validation, Secure/HttpOnly/SameSite and the `__Host-` cookie, CSRF validation, revocation, account status and role checks, and the login throttle (`login-throttle.service.ts`, `common/client-address.ts`). No 7-day sessions, no JWT, no indefinite sliding expiry, no bypasses. Never log credentials, tokens or form contents. Update `docs/TECHNICAL-ARCHITECTURE.md` (and `OPEN-QUESTIONS.md` if an item is resolved) to the 60-minute idle and 12-hour absolute policy.

## Environment (isolated, non-conflicting)

Ports in use by other sessions at launch: 3001, 3201, 4011, 4200, 5994, 53661, 55432, 55433. Check again before you start servers.

- Postgres: a throwaway Docker container named `inv-session-rel` on host port 5993 (postgres:18). Use DB `invitation_test_session` for API vitest and `invitation_qa_session` for e2e-real. Stop and remove it at the end.
- e2e-real / real browser: use a local, never-committed Playwright config with admin :3401, invitation :3400, api :4400 (the recovery spec hardcodes :3100 for the public origin, so check that first). For mock E2E on alternate ports, mock API :4411. See the memory recipes in `C:/Users/yohan/.claude/projects/D--Projects-invitation-joven/memory/` (`admin-audit-env.md`, `api-test-env.md`, `admin-e2e-real-quirks.md`). The exact-CI Docker Playwright recipe in `admin-e2e-real-quirks.md` uses no host ports.
- Env for API tests: `DATABASE_URL`, `CREDENTIAL_SECRET` (test value from `.github/workflows/ci.yml`), `INVITATION_DATABASE_TESTS=1`, and `INVITATION_WORKFLOW_TEST=1` for the journey.
- Use a controllable clock for the time-based criteria (the session service already has `currentTime()`; Playwright `page.clock`). No live DB or prod access.

## Acceptance criteria (report each as PASS / FAIL / DEFERRED / UNVERIFIED with evidence)

1. A newly authenticated admin can refresh repeatedly without losing the session.
2. A user actively editing for more than 60 minutes stays authenticated within the absolute lifetime.
3. 40 minutes inactive does not expire a valid session.
4. A genuinely inactive session expires at the 60-minute boundary.
5. The session expires at 12 hours even with continuous activity.
6. The right warning appears 5 minutes before the applicable expiry.
7. Switching tabs and returning does not invalidate the session.
8. An unattended open tab does not keep itself authenticated.
9. Offline, timeout and 5xx do not cause a false logout.
10. 401 and 403 get distinct, appropriate handling.
11. Revoked, disabled or expired sessions cannot be revived by activity updates.
12. Same-account reauth preserves supported unsaved work.
13. Signing in as another account cannot reveal the previous account's drafts.
14. Interrupted mutations do not create duplicates.
15. Multiple tabs behave consistently without request or DB-write amplification. Measure it.
16. Existing login, logout, password change, permissions and CSRF protections still work.

Cover desktop and mobile viewports, including the warning dialogs and recovery states. Take screenshots of the new dialogs and states at desktop and mobile widths and save them under the scratch folder, not the repo.

## Required checks

- `pnpm --filter api typecheck`, lint, and the API vitest suite (full, against the throwaway DB).
- `pnpm --filter admin-web typecheck`, lint, unit tests, and the mock Playwright suite. Run the full suite once at the end, and the relevant e2e-real specs.
- New tests cover behavior: the session service idle and absolute boundaries plus no revive, the activity throttle and multi-tab, and client handling of 401, 403, network and 5xx.
- Don't weaken existing tests, security assertions or CI gates.
- One independent security and correctness review of the diff, by a fresh reviewer that gets the code, not your conclusions. Fix confirmed findings and re-review only the delta.

## Stopping point

Leave everything uncommitted in this worktree. No commit, push, PR, merge, deploy, live DB access or production config change. No unrelated refactors or dependency upgrades. No Claude, Anthropic or AI attribution in any artifact.

## Final receipt to Mind 6

1. Worktree, branch, base SHA, `git status --short`.
2. Confirmed root causes of both reported scenarios, with evidence class.
3. Before/after behavior and policy.
4. Implementation summary and affected files.
5. Unsaved-work coverage per workflow.
6. Acceptance matrix 1–16.
7. Security and independent-review findings and remediation.
8. Test and browser evidence (commands, counts, screenshot paths).
9. Deferred integration list for Mind 4, Mind 5 and Fix CI (exact files and lines).
10. Owner decisions needed and unresolved risks.
11. Readiness for Main review.

Keep local verification separate from claims about production behavior.

## Round 2: integrate master 7c19996 and close Main's review findings

Goal: bring this worktree up to master `7c199961dbb83267a7eb7ffee7f7b0f153c64cbf` (PR #164, bulk archive, merged and deployed) without losing any of your uncommitted work. Then fix the route inventory and close the post-reauth draft-loss gap. This is targeted remediation. Reuse your round-1 receipt, evidence and review. Don't restart discovery or redesign the session architecture.

### State verified by Mind 6

- HEAD `7d5e480`, branch `yohanesarmenian/admin-session-reliability`. `origin/master` is `7c19996` (fetched). HEAD is an ancestor, so a fast-forward is possible.
- 57 status entries, 8 of them untracked (`session-guard.tsx` among them).
- Files changed both locally and upstream: `apps/admin-web/components/bulk-delete.tsx` (you modified it, upstream renamed it to `bulk-actions.tsx` and rewrote it), `apps/admin-web/e2e/invitations.e2e.ts`, `apps/api/openapi.json`, `apps/api/src/admin/admin-read.http.integration.spec.ts`, `packages/api-client/src/generated/schema.ts`. `git merge --ff-only` will refuse while these are dirty.
- The git stash stack is shared by all worktrees. `stash@{0}` (`msgtpl-pre-integration`) belongs to Mind 5. Never run `git stash push/pop/drop/clear/apply stash@{n}` and never `--autostash`.
- C: has 24 GB free.

### 1. Safe sync

1. Make a recoverable copy before touching anything. Write `git diff HEAD --binary` to a patch file and copy all 8 untracked files into a folder outside the repo, e.g. `C:/Users/yohan/AppData/Roaming/orca/chat-scratch/mind6-pre-7c19996/`. Also pin the state as a dangling-safe ref: `git stash create` → `git update-ref refs/mind6/pre-7c19996 <sha>`. That writes no stash entry. Record the SHA and the patch path in the receipt.
2. Restore only the 5 overlapping files to HEAD (`git restore --source=HEAD -- <files>`). They are in the backup. Then `git merge --ff-only origin/master`. No merge commit, no reset, no clean.
3. Re-apply your changes to the 5 files by hand or with `git apply --3way` from the per-file backup diff:
   - Port your session-expiry handling from `bulk-delete.tsx` into upstream's `bulk-actions.tsx`. Keep PR #164's archive and permanent-delete behavior, confirmation styling and selection rules exactly.
   - Reconcile `invitations.e2e.ts` and `admin-read.http.integration.spec.ts` (and `openapi.spec.ts`) by keeping both sides.
   - Don't hand-merge `openapi.json` or `schema.ts`. Take upstream's versions, then regenerate both from the integrated source (`pnpm api:contract:generate` and the api-client generator; see the `api-test-env` memory for env).
4. Confirm with `git status` and a diff of backup vs result that nothing from round 1 went missing (all 8 untracked files present, every round-1 hunk accounted for).

### 2. Route inventory

Base had 80 admin routes. PR #164 added `POST /api/admin/invitations/bulk-archive` and you added `POST /api/admin/auth/activity`. Count the actual integrated inventory, which should be 82, and update every assertion: count, sorted list, unsafe-routes list, and the OpenAPI spec inventory. Both endpoints keep explicit coverage in the shared security checks (origin, CSRF, roles, password-change allowlist where relevant). No weakened assertions.

### 3. Draft loss after reauth (reviewer finding 3)

Problem: after a successful in-place sign-in, `router.refresh()` can hit a temporary server failure. The protected page is then replaced by `SessionUnavailable`, which unmounts the in-memory draft. This applies to same-tab reauth and to cross-tab recovery.

Fix the cause, not the symptom. Recovery should not depend on a full RSC refresh succeeding while a draft is mounted. A suggested direction (your call):
- Revalidate through the session endpoint: same account id, same role, ACTIVE, no forced password change. Then refresh the CSRF token and keep the page mounted without `router.refresh()`.
- Any mismatch (different account, role change, disabled, revoked) takes the existing discard-and-leave path.
- If revalidation itself fails (5xx, timeout, offline, auth unavailable), keep the backdrop and the draft, and show retry copy in Indonesian.
- Never auto-replay the failed mutation. The user re-submits.

Also required:
- The reauth backdrop hides all protected content, including open dialogs, portals and toasts. Make them inert or covered, and verify with a screenshot.
- In-memory only. No new browser persistence of guest data, passwords, tokens or CSRF values. Persistent reload recovery stays deferred.

### 4. Policy unchanged

12h absolute, 60m idle, 5-minute warning, genuine activity only, bounded writes, cross-tab coordination. Passive polling never extends idle. Ordinary 403 and network errors never log out. Keep the password-change, revocation, CSRF and account-isolation protections. Leave the import-preview TTL unchanged.

### 5. Verification (rerun only what the delta affects, against the integrated tree)

- API: route inventory and shared security integration tests, session expiry, activity, revocation and account isolation. Run the full API suite once on your `inv-session-rel` DB (recreate it if gone) with `--no-file-parallelism`.
- Browser regressions:
  - Same-tab: draft typed, reauth, the revalidation/refresh returns 5xx, then offline, then recovery. The draft survives and retry works.
  - Cross-tab: the same sequence, recovered via the other tab.
  - Different account after reauth: no draft or protected content.
  - Bulk archive and permanent delete hitting a 401 mid-action: reauth works and the mutation is not replayed (mock request count).
- e2e-real journey plus the bulk-delete/archive real spec. CI suite allocation `--check` (`ops/deploy/ci-admin-suites.json`). The exact-CI Docker mock run for suites A and B if your changes touch them.
- Typecheck, lint, contract regeneration produces no diff on a second run, and `git diff --check`.
- One focused independent delta review by a fresh reviewer given the code, not your conclusions. Scope it to the integration, the finding-3 remediation, account isolation, draft preservation and the backdrop. Fix material findings and re-check only that delta.

### 6. Stop point and receipt

Uncommitted, no push, PR, merge, deploy, live DB or workspace cleanup. Leave the backup ref and patch in place for Main. Receipt to Mind 6:
1. Worktree, branch, integrated base SHA, `git status --short` summary.
2. Proof that round-1 work was preserved (backup ref SHA, patch path, file/hunk accounting).
3. Findings resolved and affected files.
4. Actual integrated admin route count.
5. Draft-preservation regression evidence (spec names, results, screenshots).
6. Tests run vs reused evidence, and limitations.
7. Delta review outcome.
8. Conflicts or dependencies remaining with Mind 4 and Mind 5 (exact files).
9. READY FOR PR or BLOCKED, with reasons.
