# App best-practice review — 17 December 2026

The app has a sound structure and useful tests, but it is not yet ready for an unqualified production sign-off. The main concerns are vulnerable runtime dependencies and correctness during undo, failure, and restart recovery.

This was a repository review, local build/test run, dependency audit, Shopify CLI security review, and targeted verification against a fake store and temporary SQLite database. Application code was not changed. No real merchant prices, Shopify configuration, deployment, or subscriptions were changed.

## Validation

| Check | Result |
| --- | --- |
| `npm.cmd test` | 58 passed, 0 failed |
| `npm.cmd run lint` | Passed |
| `npm.cmd run typecheck` | Passed; JavaScript semantic checking is not enabled, as explained below |
| `npm.cmd run build` | Passed; non-blocking React Router future-flag and chunk warnings |
| `npm.cmd audit --omit=dev --json` | 20 affected package entries: 8 high, 12 moderate, 0 critical |
| Shopify CLI security workflow | Completed with CLI/ruleset 4.9.4; 71 files scanned |
| Targeted failure/undo/replay probes | Confirmed the behavior described in findings 2–5 |

The npm counts include transitive dependency chains. They do not mean 20 independently exploitable vulnerabilities. In particular, ExcelJS's XLSX loader calls `JSZip.loadAsync`; the presence of an unzipper extraction advisory alone does not establish that this import path allows arbitrary file writes. Do not blindly apply npm's suggested major-version downgrades.

## Findings in priority order

### 1. High — vulnerable React Router runtime

Evidence: `package.json:41`, `app/entry.server.jsx:26`, `vite.config.js:51`, and installed `node_modules/react-router/package.json`.

The app pins React Router 7.18.2 and uses its framework server, SSR, and default lazy route discovery. This matches the affected configuration for unauthenticated resource exhaustion in route discovery. The installed version is also affected by the route-matching CPU exhaustion advisory. Routing happens before route-loader authentication, so authenticated page handlers alone do not eliminate this exposure.

References: [SSR route discovery advisory](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) and [route matching advisory](https://github.com/advisories/GHSA-x8j4-g9rr-8j87).

Action: update the React Router packages together to a compatible patched release, refresh the lockfile, and run tests, build, and authentication smoke checks. npm currently identifies 7.18.8 as an available update. Review the remaining advisory chains separately for reachable production use.

### 2. High — undo overwrites later compare-at edits

Evidence: `app/services/priceUpdate.server.js:504` and `:519`.

Undo checks whether the current selling price still equals the app's new selling price. It does not check whether the current compare-at price still equals the compare-at value written by the update before restoring that field.

Verified locally: after an update, changing only the fake merchant's compare-at price to `99999.00` and undoing restored the selling price but also replaced the merchant's compare-at edit with `null`.

Action: check both price fields against the recorded post-update values. Define whether to skip the entire variant or restore only fields that remain unchanged, and report conflicts accurately.

### 3. High — restart recovery can lose the usable undo operation

Evidence: `app/services/jobs.server.js:164`, `:293`; `app/services/priceUpdate.server.js:177`, `:308`, `:345`, `:411`.

An interrupted running job is requeued. Its runner recalculates work against current Shopify prices, instead of resuming a persisted update plan and aggregating earlier successful changes. Automatic jobs also do not persist their resolved rates before starting writes.

Verified locally by replaying the same job after its writes but before recording its final result: the first execution changed one price; the replay returned `changed: 0` while its original undo journal row still existed. `undoableJob()` rejects a job with zero recorded changes. The replay also replaced the original previous-rate baseline with the already-updated rates. If fresh rates or settings differ, repeated execution can instead create additional journal rows for the same variant.

Action: persist the rates, relevant settings, original baseline, and per-variant update intent before writing. Resume from durable progress, preserve the first before-values, make journal creation idempotent, and calculate the final result from the whole job rather than only its last attempt.

### 4. High — a failed update still commits and publishes its rates

Evidence: `app/services/priceUpdate.server.js:410` through the outcome returned at `:423`.

Every whole-store run updates `currentRates`, stamps `ratesUpdatedAt`, clears `pausedReason`, and publishes storefront rates before determining whether all writes failed.

Verified locally with Shopify rejecting the only variant: the job returned `failed`, the variant stayed at `100.00`, but the database and price bar both advanced to the submitted new metal rates. The rate timestamp consequently suggests an applied update, and future rate-move checks use a baseline that was not applied to product prices.

Action: distinguish attempted rates from successfully applied rates. Keep the previous applied baseline when all writes fail. Represent partial success explicitly so the dashboard and price bar do not imply that every product uses the new rate.

### 5. Medium — undo does not fully restore or clear related state

Evidence: `app/services/priceUpdate.server.js:522`, `:551`, `:565`; `extensions/price-blocks/blocks/price-breakup.liquid:53`.

When the old breakup is null, undo omits the metafield operation instead of removing the newly created breakup. When previous rates are an empty object, it leaves the new rates in the database and on the price bar. It also marks the source update undone even if every restore fails.

Verified locally: undoing a first update restored the selling price to `100.00`, but the fake store's breakup still described `7725`. The Liquid price equality check protects shoppers by hiding this mismatched breakup; the stored state is nevertheless incorrect, and the new rate baseline is retained.

Action: explicitly clear newly introduced metafields and rate state when the original state was absent. Retain a retryable undo state for failed restores and track success per variant.

### 6. Medium — upload limits apply after expensive parsing/allocation

Evidence: `app/routes/app.settings.import.jsx:37`, `:72`; `app/services/spreadsheet.server.js:224`, `:235`, `:264`.

The handler buffers multipart form data before checking the uploaded file's 15 MB limit. The spreadsheet parser loads/decompresses the workbook and builds its table before enforcing the row limit. Compressed size alone does not bound XLSX decompressed size or cell count. Multiple file-check requests can run outside the per-shop background-job lock and compete with the server performing price updates.

This is a source-confirmed resource-control gap; no destructive workbook or memory-exhaustion payload was executed.

Action: enforce request-body limits while receiving uploads, bound decompressed bytes/entries/cells and parse time, and limit concurrent imports. Prefer streaming or isolated parsing for large files. Apply a similar explicit size policy to exports, which currently accumulate all rows and the final workbook in memory.

### 7. Medium — production billing silently falls back to free Advanced access

Evidence: `app/services/plans.server.js:17`, `:28` and the README's billing-variable documentation.

If any one of the four Partner API settings is missing, all shops receive the Advanced plan. This is documented as a testing convenience, but the same behavior runs in production. A missing deployment variable can silently disable paid feature restrictions.

This is a production configuration risk, not evidence that billing is currently misconfigured on the live host; live environment values were not inspected.

Action: make unrestricted development mode explicit and prohibit it by default in production. Validate the complete billing configuration at startup and verify trial, cancellation, plan-change, and outage behavior before charging merchants.

### 8. Medium — the passing typecheck does not check JavaScript semantics

Evidence: `tsconfig.json:2` and its compiler options. Application source is `.js`/`.jsx`; `checkJs` is absent.

Generated route declarations pull application files into TypeScript's program, but `allowJs: true` alone does not enable checking their JavaScript types. A green `tsc --noEmit` therefore gives less coverage than the script name suggests.

Action: adopt `checkJs` with useful JSDoc incrementally, or migrate the pricing engine and service interfaces to TypeScript. Keep the existing behavioral tests; types do not replace them.

### 9. Low — no repository-defined CI or dependency update automation

Evidence: tracked repository files and Shopify's `MISSING_DEPENDENCY_SECURITY_AUTOMATION` result.

No `.github/workflows`, Dependabot, or Renovate configuration was present in the reviewed checkout. A hosted integration might exist, but that was not verified. Local checks passing today does not enforce those checks on future changes.

Action: add required pull-request checks for tests, lint, typecheck, build, and a reviewed dependency policy; configure dependency update automation or document existing hosted coverage.

## Shopify security workflow interpretation

The combined `shopify app security review` reports four checks with findings:

| Check | CLI severity | Source/count | Interpretation |
| --- | --- | --- | --- |
| `UNAUTHENTICATED_ENDPOINT` | High | 7 deterministic | The heuristic misses the shared wrapper. The reviewed handlers await `appContext(request)`, which awaits `authenticate.admin(request)` before protected access. No authentication bypass was established. |
| `DEPENDENCY_REACHABILITY` | Medium | 1 agent | Confirmed vulnerable React Router runtime path; prioritized as high in this report based on advisory impact. |
| `LIQUID_UNSAFE_RENDER` | Medium | 2 deterministic | Both hits are color settings in `metal-price-bar.liquid:10`. The schema defines them as typed color values. No executable text-input path was established; adding attribute escaping is still useful defense in depth. |
| `MISSING_DEPENDENCY_SECURITY_AUTOMATION` | Low | 1 deterministic | No recognized local dependency automation configuration. |

The combined CLI output also reports 29 passed checks and 3 not applicable checks. Raw heuristic findings were retained; none were silently suppressed. CLI artifacts are under `.shopify/app-security/shopify.app/` and are ignored by Git.

Security check references: [route authentication](https://shopify.dev/docs/apps/build/security/app-security-checks/unauthenticated-endpoint), [Liquid rendering](https://shopify.dev/docs/apps/build/security/app-security-checks/liquid-unsafe-render), and [dependency automation](https://shopify.dev/docs/apps/build/security/app-security-checks/missing-dependency-security-automation). These checks are informational and do not establish Shopify App Store approval.

## Practices already implemented well

- Pricing, sizing, rate resolution, and validation are separated from persistence and Shopify clients.
- Protected routes derive the shop from Shopify authentication; webhook handlers verify signatures through the SDK.
- Database reads/writes and export downloads are scoped to the authenticated shop. Import IDs are resolved through that shop's Shopify client instead of trusting sheet product assignments.
- API operations use GraphQL variables, pagination, bounded write batches, throttling awareness, and transient retries.
- Rate processing checks missing/stale data, unusual movements, locked rates, currency changes, and plan variant limits.
- The app uses expiring offline access tokens and persists refresh metadata; all three mandatory compliance webhook topics are configured.
- The SDK response-header helper supplies embedded-app CSP; storefront text uses escaping, and CSV output guards against spreadsheet formulas.
- Tests use a fake store and migrations applied to a temporary database. They include a 10,434-variant scenario, partial API rejection, currency changes, sizing, and spreadsheet round trips.
- The README explicitly documents SQLite's persistent volume, a single replica, and an always-on server. This is a reasonable constrained deployment model; PostgreSQL is not inherently required for a small single-instance app.

## Operational improvements and limits of this review

Before a wider rollout, document and exercise SQLite backup/restore, alerting for skipped/failed automatic jobs, and the deployment shutdown/recovery procedure. If adding workers or replicas, address shared persistence, durable checkpoints, and lock ownership before enabling concurrent instances. The Docker image also carries build tooling into runtime and uses the base image's default root user; a multi-stage build and a correctly permissioned non-root runtime would reduce its footprint and privileges. These are hardening recommendations, not demonstrated runtime failures.

Live embedded-admin/browser flows, real theme variant switching, OAuth installation/reinstallation, token refresh, Partner API billing responses, Railway volume/replica/backup settings, and a Docker container build were not exercised. Shopify TOML was inspected by the security workflow, but this review did not run the separate `shopify app config validate` command or deploy configuration. No load attack or live exploit was attempted. The full App Store submission checklist was outside this technical review.

Recommended sequence: patch runtime dependencies; fix update/undo/recovery semantics with focused regression coverage; bound import resources; make production billing mode explicit; then add enforced CI and verify the live operational flows above.
