# Ring size pricing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-product size rule (size option, starting size, amount per size, what smaller sizes do) that adds a GST-inclusive charge to each variant's price.

**Architecture:** The rule is stored per product in a new `SizeRule` table. A variant's size is read from Shopify (`selectedOptions`) whenever a price is worked out, never stored, so copying details between sizes cannot carry a size across. `calculatePrice` takes the resulting charge as an input and adds it after markup, with GST taken out of it.

**Tech Stack:** React Router 7, Prisma (SQLite in development), Shopify Admin GraphQL, Polaris web components, node:test.

**Spec:** `docs/superpowers/specs/2026-12-17-ring-size-pricing-design.md`

## Global Constraints

- The amount per size is GST-inclusive: each size step changes the shop price by exactly the amount (before rounding to the price step).
- Markup never applies to the size charge.
- Products with no rule are priced exactly as before: every existing test must still pass unchanged.
- A variant whose size cannot be read as a number is not priced and keeps its current price.
- Smaller sizes: `"same"` (default, no charge) or `"lower"` (negative charge).

## Review Focus

- Option value with text around the number ("Size 7", "7 US", "7.5"): the number is read; "Custom" or "7/8" is a problem.
- The option the rule names was renamed or removed in Shopify: every variant is reported as a problem, prices untouched.
- "Lower the price" taking the price to zero or below: reported, nothing published.
- A sheet where two rows of one product give different rules: those rows are reported, the rule is not changed.
- Tax switched off (`taxEnabled: false`): the charge is added in full with no GST taken out.

---

### Task 1: Size charge in the price formula

**Files:**
- Create: `app/lib/sizing.js`
- Modify: `app/lib/pricing.js` (`calculatePrice`, `buildBreakup`)
- Test: `tests/sizing.test.js`

**Interfaces:**
- Produces: `parseSizeRule(raw) -> { rule: { option, start, step, smaller } | null, errors }` (blank step means no rule; `smaller` is `"same" | "lower"`).
- Produces: `readSize(text) -> number | NaN` (first number in the text, whole value must be a number with optional words like "Size"/"US"; "7/8" is NaN).
- Produces: `sizeChargeFor(rule, selectedOptions) -> { amount } | { problem }`.
- Produces: `calculatePrice(setup, { rates, settings, stones, sizeCharge = 0 })` where `parts.size` is the GST-less part and the breakup gets a `{ key: "size", label: "Size charge" }` row.

- [ ] Tests: `(size − start) × step` for 6 → 400 and 18 → 5200; 6.5 → 600; size 4 gives 0 with `"same"` and −400 with `"lower"`; "Custom" → problem naming the size; missing option → problem naming the option; price of a ring at size 6 minus size 5 is exactly 400 with 3% GST and with tax off; markup 10% does not touch the charge; breakup rows still add up to the price; a "lower" charge that takes the price to 0 fails.
- [ ] Run `node --test tests/sizing.test.js`, expect FAIL, implement, expect PASS, run `npm test` for no regressions.

### Task 2: Store rules and use them in updates

**Files:**
- Modify: `prisma/schema.prisma`; Create: `prisma/migrations/20261217120000_size_rules/migration.sql`
- Create: `app/services/sizeRules.server.js`
- Modify: `app/services/priceUpdate.server.js` (`LIVE_PRICES` adds `selectedOptions { name value }`; `runPriceUpdate` passes `sizeCharge`)
- Modify: `app/services/shop.server.js` (`deleteShopData`), `app/routes/webhooks.products.delete.jsx`
- Modify: `tests/fake-store.js` (variants accept `options: { "Ring size": "7" }`, answered as `selectedOptions`)
- Test: `tests/engine.test.js`

**Interfaces:**
- Produces: model `SizeRule { shop, productId, option, start Float, step Float, smaller String @default("same"), @@id([shop, productId]) }`.
- Produces: `sizeRulesFor(shop, productIds?) -> Map<productId, rule>`, `saveSizeRule({ shop, productId, rule | null })` (null deletes).

- [ ] Test "ring sizes are priced from the product's size rule": sizes 5, 6, 18 and "Custom"; after an update the prices are base, base+400, base+5200 and "Custom" keeps its price and is listed in `issues`.
- [ ] Fail, implement, pass, full `npm test`.

### Task 3: Product page and variant page

**Files:**
- Modify: `app/services/catalog.server.js` (`PRODUCT_VARIANTS` adds `options { name }` on the product and `selectedOptions { name value }` on variants; `getProduct` returns `options` and each variant's `selectedOptions`)
- Modify: `app/routes/app.products.$id._index.jsx` (loader returns the rule; "Size pricing" section; `intent=size` saves via `parseSizeRule` + `saveSizeRule`; "Calculated" column includes the charge)
- Modify: `app/routes/app.products.$id.$variantId.jsx`, `app/components/price-preview.jsx` (preview includes the charge and shows the size)

- [ ] `npm run lint`, `npm run typecheck`, `npm run build` clean; check the page in the admin.

### Task 4: Excel columns

**Files:**
- Modify: `app/lib/spreadsheet.js` (columns `sizeOption` "Size option", `sizeStart` "Starting size", `sizeStep` "Add per size", `sizeSmaller` "Smaller sizes" with values "Same price" / "Lower price"; these are not variant details for the `blank` check)
- Modify: `app/services/spreadsheet.server.js` (export fills the rule on each row of its product; import reads one rule per product from its rows; rows of one product that disagree are reported; all-blank rule cells leave the saved rule as it is)
- Test: `tests/engine.test.js` (extend "export then import round-trips")

- [ ] Fail, implement, pass, full `npm test`, lint, typecheck, build.
