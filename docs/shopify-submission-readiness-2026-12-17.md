# Shopify submission readiness — 17 December 2026

**Decision: not ready to submit yet.** The three local engineering blockers identified in the initial review have been fixed and regression-tested. Paid-plan behavior, production install flows, and the actual App Store submission checklist still need verification by an account with the required Partner Dashboard permissions.

This review uses Shopify's live [AI self-review requirements](https://shopify.dev/docs/apps/launch/app-store-review/app-store-ai-self-review-requirements), downloaded with Shopify CLI on 17 December 2026. It also checks two additional functionality requirements from the [full App Store requirements](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements). The previous [technical audit](app-review-2026-12-17.md) contains the reproduction details for the underlying defects.

Application source and a local database migration were updated to address the engineering blockers. No billing settings, merchant products, installation state, or submission settings were changed. Nothing was deployed or submitted.

## Summary

- **Likely passing: 28 requirements.**
- **Remediated locally: 2 additional requirements, pending live validation.**
- **Needs review: 6 requirements.**
- **Groups skipped: 9** from the AI self-review checklist.

The live AI checklist contributes 34 applicable requirements: 28 likely passing and 6 needing review. The two additional functionality requirements below were failing in the initial review and are now remediated locally, but still need live Shopify validation. Submission-form and listing items are tracked separately below and are not included in those counts.

Shopify's local self-review checklist covers a selected subset. These and additional requirements remain subject to Shopify's official review; passing local checks is not App Store approval.

## Requirements that need review

### 1.1.4 — Use only factual information

**Why this needs attention:** Product certification text must be true for the products displaying it. Error messages should also describe the real outcome of a job.

**What was detected:** The theme block defaults its extra detail to `Hallmark: BIS hallmarked` without checking product certification (`extensions/price-blocks/blocks/price-breakup.liquid:466`). This does not prove any actual product claim is false, but the default should be removed or made an explicit merchant opt-in with guidance to verify the claim. The job failure message also says nothing else was changed even though a failure can occur after some writes (`app/services/jobs.server.js:223`). There are no fake review or fake sales notification features in the reviewed source.

### 1.2.1 — Use Shopify App Pricing or the Shopify Billing API

**Why this needs attention:** The submitted pricing model and deployed behavior must agree. A genuinely free app is allowed; external app charges cannot be disguised as a free listing.

**What was detected:** The code uses Shopify's supported hosted pricing-page URL and Partner API `activeSubscription`, with no external payment processor. However, missing any of four environment settings grants Advanced access to every shop. Partner Dashboard plans and the submitted free/paid model were not accessible for verification (`app/services/plans.server.js:17–28`).

### 1.2.2 — Implement billing correctly

**Why this needs attention:** Approval, decline, cancellation, trials, reinstalls, and effective plan changes need to work before a paid submission.

**What was detected:** Subscription lookup and plan caching exist, but the production configuration and Partner Dashboard plan handles were not verified. Plan selection uses substring matching on handles (`app/services/plans.server.js:79`), which should be checked against the actual configured handles. No live billing lifecycle test was performed. Use Shopify App Pricing's no-charge development-store testing; do not add a separate external checkout.

### 1.2.3 — Allow pricing plan changes

**Why this needs attention:** Upgrade and downgrade must be accessible without support or reinstall, with features following the effective billed plan.

**What was detected:** A Change plan button exists and opens Shopify's pricing page (`app/routes/app.settings.plan.jsx`). The button is absent when billing configuration is incomplete. Verify every configured plan, immediate upgrades, deferred downgrades, and the displayed limits against the actual subscription.

### 2.3.3 — Redirect to the app UI after installation

**Why this needs attention:** Reviewers must reach a working production app after installation and approval.

**What was detected:** `/` routes to `/app`, protected pages use Shopify authentication, and the configured URL points to the permanent Railway domain. However, the already-open oneCARAT test-store tab currently renders a browser error for an obsolete `trycloudflare.com` development preview. This proves that preview is stale, not that the production app is down. A clean production launch after installation remains unverified.

### 2.3.4 — Authenticate immediately after reinstall

**Why this needs attention:** Reinstallation must refresh authorization and restore a usable app without stale credentials or broken billing redirects.

**What was detected:** The uninstall webhook removes sessions and disables automation. `loadShop()` supports an existing shop record after reinstall (`app/services/shop.server.js`). The connected dashboard shows one install and no uninstall events in its displayed period; an actual uninstall/reinstall cycle was not performed because it would change the current installation.

## Functionality requirements remediated locally; live validation pending

### 2.1.2 — Build apps without even minor errors that impede review

**Why this matters:** The advertised core pricing workflow needs to behave correctly beyond the successful-update case.

**What was found:** The initial local review reproduced undo overwriting a later compare-at edit, interruption replay hiding undo, and incomplete restoration of related state. These code defects have since been addressed with durable per-variant journals, live-state conflict checks, retryable undo, and regression coverage. The full local test suite now passes (29 tests); a live development-store update/undo/restart check is still needed before calling this requirement verified.

**Before submission:** demonstrate update/undo/recovery behavior in a development store and verify the deployed version.

### 2.1.4 — Synchronize data accurately

**Why this matters:** Shopify product prices, the app's applied-rate state, and storefront displays must accurately represent the same update outcome.

**What was found:** The initial review found applied rates could advance despite refused prices, and undo could leave introduced breakup metafields behind. The code now keeps the prior applied-rate baseline on failed or partial updates, hides the global rate bar when the store has mixed outcomes, and restores or deletes managed breakup metafields during undo. Fake-store regressions cover all-refused, partial, interruption, and undo-retry cases. Verify the same behavior against a Shopify development store before submission.

**Before submission:** verify partial-success behavior and metafield restoration against Shopify, including a store-wide update and undo.

## Submission and operational gates outside those counts

| Gate | Result | Action before submission |
| --- | --- | --- |
| Local app and extension config | **Passed** | `shopify app config validate --json --no-input` returned `valid: true`, with no issues. |
| Public HTTPS | **Basic check passed** | HTTPS certificate validation succeeded; HTTP redirects to HTTPS. This is not an authenticated install test. |
| Tests/build/lint | **Passed locally after fixes** | 69 tests passed, including restart and undo regressions and the 10,434-variant stress case; lint, typecheck, and production build passed on the clean 7.18.8 install. The typecheck has limited JavaScript coverage, as documented in the technical audit. |
| Security dependencies | **Passed locally** | `npm audit --omit=dev` reports zero production vulnerabilities. Scoped overrides update vulnerable Prisma configuration and ExcelJS archive dependency chains; the vulnerable filesystem-routes package was removed and its generated routes replaced with an explicit route tree. |
| Privacy webhooks | **Configured in code** | All three compliance topics and signed-webhook handling are present; verify the published version and Shopify's automated HMAC/privacy checks. |
| Expiring offline tokens | **Configured in code** | Enabled; session schema and migrations include refresh metadata. Exercise refresh during background updates. |
| Production embedded launch | **Needs live verification** | Launch without the stale development preview; check navigation, forms, save bar, downloads, and storefront setup in the deployed build. |
| Incognito/mobile/storefront | **Needs live verification** | Check third-party-cookie blocking, Shopify mobile layout, supported theme variant changes, and currency behavior. |
| App Store listing and automated checks | **Access blocked** | The connected account's Manage Shopify App Store listing page explicitly returned “You don't have access” and “You're missing the permissions required to view this page.” An authorized owner must verify completion and automated test results. |
| Billing plans and listing prices | **Not verified** | Confirm free/paid choice, plan prices, trial details, variant limits, handles, and required environment settings. |
| Privacy policy/support information | **Not verified** | Confirm the public policy URL, support contact, and truthful description of stored shop/session/product data. Absence of a repository page does not prove the listing lacks these. |
| Submission materials | **Not verified** | Supply an English demo screencast or English subtitles, complete testing steps, representative sample products, and any external test access needed. This app has no separate merchant account login; do not provide personal Shopify credentials. |
| Listing classification | **Not verified** | Submit as a regular app; describe Online Store/theme-block requirements and geographic/rate-source limits accurately. Only claim fully supported languages. |
| Branding and contacts | **Not verified** | Check listing/app name similarity, unique branding, a 1200×1200 PNG/JPEG icon, screenshots, API/submission contacts, and an emergency developer contact. |
| Organization submission eligibility | **Not verified** | Check the Partner Dashboard for submission limits or cooldowns. These cannot be inferred from the local repository. |

The anonymous command-line request to `/app` returned 410. The installed Shopify SDK explicitly rejects bot user agents with that status (`reject-bot-request.mjs`), so this was not treated as proof of a production outage.

The Dev Dashboard shows the matching client ID and an active `onecarat-8` version. This confirms an active Shopify version exists, but does not establish that the App Store submission form or automated review checks are complete. No claims are made about unpublished listing contents that the connected account cannot access.

## Skipped groups

- **5.2 Payment** — No payment extension or payment-gateway scope.
- **5.3 Payment facilitator** — Opt-in group, not requested.
- **5.4 Purchase option** — No customer payment-method, subscription-contract, or payment-mandate scopes. The app's own paid plans do not make it a product-subscription app.
- **5.5 Product sourcing** — Opt-in group, not requested.
- **5.6 Checkout customization** — No checkout UI extension.
- **5.7 Sales channel** — No channel configuration extension.
- **5.8 Post purchase** — No post-purchase extension.
- **5.9 Mobile app builders** — Opt-in group, not requested.
- **5.10 Donation** — Opt-in group, not requested.

The broader requirements' blockchain category is also outside this app's functionality. It is not part of the nine skipped groups in the downloaded AI checklist.

## Recommended submission sequence

1. Verify update, undo, partial failure, metafield cleanup, and restart recovery against a dedicated Shopify development store.
2. Verify the zero-advisory production dependency audit against the exact release artifact before submission.
3. Decide the submitted free/paid model and verify Shopify-hosted billing end to end if paid.
4. Run a clean production installation/launch and an uninstall/reinstall test on a dedicated development store; verify privacy webhooks and token refresh.
5. Complete the listing and review materials using an account with App Store distribution permissions; run and pass Shopify's submission-page automated checks.
6. Record a demo of the final deployed build, then submit.

## Resources

- [App Store requirements](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements)
- [Best practices for apps](https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices)
- [About billing for your app](https://shopify.dev/docs/apps/launch/billing)
- [Shopify App Pricing](https://shopify.dev/docs/apps/launch/billing/shopify-app-pricing)
- [Submitting your app for review](https://shopify.dev/docs/apps/launch/app-store-review/submit-app-for-review)
