# Stone Assignment and Stone Spreadsheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let merchants assign stones to whole products (and single variants) from a table on the Overview page, and create or update stones in bulk from an Excel/CSV sheet.

**Architecture:** Stone validation moves out of the stones route into `app/lib/stones.js`, shared by the stones page and the new sheet import. A new service `app/services/stoneAssign.server.js` writes `setup.stones` through the existing `saveSetups` and queues a price update. The overview gets a paginated, expandable product table backed by a resource route per product. The sheet lives in `app/services/stoneSheet.server.js`, with an import page and a download route.

**Tech Stack:** React Router 7 (Shopify app template), Polaris web components (`s-*`), Prisma on Postgres (PGlite in tests), exceljs, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-24-stone-assignment-design.md`

## Global Constraints

- A variant's stones are `setup.stones = [{ code, weight, count }]`, validated only by `parseSetup` stone rules in `app/lib/setup.js`. Never add another stone format.
- Writing stones must keep every other field of the saved setup (metal, weight, charges, notes).
- All variant writes go through `saveSetups` (`app/services/setups.server.js`) so `ProductStatus` stays right.
- After an overview save: `enqueueJob({ shop, type: "update", params: { productIds: [product.id] } })`, toast exactly `Saved. The price is updating.`
- The carat column is labelled `Carats each`; picking a stone whose `placement === "side"` and `stoneCount` is set fills Count with `stoneCount`, otherwise Count defaults to 1.
- Stone features check `plan.stones`; the sheet also checks `plan.spreadsheet`.
- The stone sheet never deletes stones. A code that already exists has its details and **all** weight ranges replaced.
- If any sheet row has a problem, nothing is saved.
- Copy is plain English, sentence case, in the style of the existing pages.

## Review Focus

1. **A stone deleted between page load and save** → the row shows `There is no stone called "X"` and nothing is written for that product.
2. **Apply to all with no stone rows** (all removed) → clears stones on every variant, after the confirm. Other fields stay.
3. **A product whose variants have no saved setup** → apply creates setups that hold only stones, `ready: false`, and the product does not count as set up.
4. **The same code on several sheet rows with different details** (e.g. one says Round, one says Oval) → a problem naming both rows; codes are matched after trimming and turning spaces into dashes, like the stones page.
5. **Re-importing an unedited export that has an older stone** (blank `kind`, free-text grade) → imports cleanly, stone unchanged.

Each has a test in the task that owns the code (marked RF1–RF5).

---

### Task 1: Shared stone rules in `app/lib/stones.js`

**Files:**
- Create: `app/lib/stones.js`
- Modify: `app/routes/app.stones.$id.jsx` (remove `readSlabs`, `readDetails`, the code regex; import from the lib)
- Test: `tests/stone-rules.test.js`

**Interfaces:**
- Produces:
  - `normalizeStoneCode(text: string) -> string`: trims and turns runs of whitespace into `-`.
  - `checkStoneCode(code: string) -> string | null`: error message or null. Rule `/^[\w.+-]{1,40}$/`, message `Use letters, numbers and dashes, up to 40`.
  - `checkSlabs(rows: Array<{from, to, price}>) -> { slabs } | { error }`: drops all-null rows, sorts by `from`, then applies exactly the current `readSlabs` checks and messages.
  - `readStoneDetails(read: (name) => string, saved: Stone | null, { keepSavedKind = false } = {}) -> { details, errors }`: the current `readDetails`. With `keepSavedKind` and a blank `kind` on a saved stone, it keeps `saved.kind` and `saved.type` without an error.
  - `slabsFromForm(form: FormData) -> Array<{from, to, price}>`: the `slab.N.field` parsing from `readSlabs`.

- [ ] **Step 1: Write failing tests** in `tests/stone-rules.test.js`:
  - `checkStoneCode("RD VVS")` returns the error. `checkStoneCode(normalizeStoneCode(" RD VVS "))` returns null, and the normalized value is `"RD-VVS"`.
  - `checkSlabs([{from:0.2,to:0.5,price:2},{from:0.01,to:0.2,price:1}])` returns `{ slabs }` sorted, with `from` 0.01 first.
  - `checkSlabs([{from:0,to:0.3,price:1},{from:0.2,to:0.5,price:1}]).error` equals `The ranges starting at 0 and 0.2 overlap.`
  - `checkSlabs([]).error` equals `Add at least one weight range with a price.`
  - `readStoneDetails(get({kind:"natural-diamond", shape:"Round", color:"G", clarity:"VS1", cut:"Ideal"}), null)` gives `details.type === "diamond"` and no errors.
  - `readStoneDetails(get({kind:"", shape:"Round"}), null).errors.kind` equals `Choose the stone type`.
  - **RF5:** with `saved = {kind:"", type:"gemstone", clarity:"Eye clean"}`, `readStoneDetails(get({kind:"", clarity:"Eye clean"}), saved, {keepSavedKind:true})` gives no errors, `details.type === "gemstone"`, `details.kind === ""` and `details.clarity === "Eye clean"`.

  Use `const get = (o) => (n) => o[n] ?? "";`.
- [ ] **Step 2:** Run `node --test tests/stone-rules.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3:** Create `app/lib/stones.js` by moving the logic out of the route. The route keeps its behaviour (no `keepSavedKind`) and calls `normalizeStoneCode`, `checkStoneCode`, `readStoneDetails`, and `checkSlabs(slabsFromForm(form))`.
- [ ] **Step 4:** Run `npm test`. Expected: all pass, including the existing `tests/stones.test.js`.
- [ ] **Step 5:** Commit `Move stone rules into app/lib/stones.js`.

### Task 2: Stone assignment service

**Files:**
- Create: `app/lib/stoneAssign.js` (pure helpers)
- Create: `app/services/stoneAssign.server.js`
- Test: `tests/stone-rules.test.js` (pure), `tests/engine.test.js` (DB, uses its existing `start`, `configure` and `SHOP`)

**Interfaces:**
- Consumes: `parseSetup`, `emptySetup` (`app/lib/setup.js`); `saveSetups`, `stonesByCode` (`setups.server.js`); `getProduct` (`catalog.server.js`); `enqueueJob` (`jobs.server.js`).
- Produces:
  - `sameStones(a, b) -> boolean`: order-sensitive compare of `{code, weight, count}` lists.
  - `productStoneSummary(variantCount: number, setups: Array<{stones}>) -> { text, stones }`:
    - `text` is `No stones` when no saved setup has stones.
    - Otherwise, when every one of `variantCount` variants has identical non-empty stones: `"<CODE> · <w> ct ×<n>"` (rows joined with `, `) plus ` on all <N> variants`, and `stones` is that list.
    - Otherwise `text` is `Mixed` and `stones` is `[]`.
  - `applyStonesToProduct({ shop, gql, productId, rows }) -> { ok: true, changed: number } | { errors: { stones } }`:
    - `rows` are raw `{code, weight, count}`, validated with `parseSetup({ stones: rows }, { stoneCodes })`.
    - It loads the product with `getProduct`, then for every variant sets `{ ...(variant.setup ?? emptySetup()), stones }` and saves through `saveSetups`.
    - It enqueues the update job. `changed` is how many variants' stones differed before.
  - `saveVariantStones({ shop, gql, productId, changes: Array<{variantId, rows}> }) -> same shape`: only the listed variants, which must belong to the product (ignore others), then the same merge, save and enqueue.

- [ ] **Step 1: Write failing pure tests**:
  - `productStoneSummary(2, [{stones:[{code:"DIA-1",weight:0.5,count:1}]},{stones:[{code:"DIA-1",weight:0.5,count:1}]}]).text === "DIA-1 · 0.5 ct ×1 on all 2 variants"`
  - the same data with `variantCount` 3 gives `Mixed`
  - `[]` gives `No stones`
- [ ] **Step 2: Write failing DB tests** in `tests/engine.test.js`:
  - `applying stones to a product sets every variant and keeps other details`. Configure RING variant 11 with gold details and create stone `DIA-1` (`db.stone.create`). Call `applyStonesToProduct` with `[{code:"DIA-1",weight:"0.5",count:"1"}]`. Assert:
    - all three RING variants have `setup.stones` deep-equal to `[{code:"DIA-1",weight:0.5,count:1}]`
    - variant 11 still has `metal === "gold"` and `weight === 5.23`
    - **RF3:** variants 12 and 13 exist with `ready === false`; `productStatus` shows `configured === 1`
    - one queued `update` job exists with `params.productIds === ["gid://shopify/Product/1"]`
  - **RF2:** `applying no stone rows clears stones only`. After the test above, apply `[]`. Every variant has `stones` `[]` and variant 11 is still `ready`.
  - **RF1:** `a stone that no longer exists is refused`. Apply `[{code:"GONE",weight:1,count:1}]` and get back `errors.stones === 'There is no stone called "GONE"'`, with no setup rows written.
  - `saving one variant's stones leaves the others alone`. `saveVariantStones` with a change for variant 12 only; variants 11 and 13 are unchanged.
- [ ] **Step 3:** Run `npm test`. Expected: the new tests FAIL.
- [ ] **Step 4:** Implement both files.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit `Add stone assignment service`.

### Task 3: Stones table on the Overview page

**Files:**
- Create: `app/routes/app.stones.assign.$productId.jsx` (resource route: loader and action, no default export)
- Create: `app/components/stone-assign.jsx`
- Modify: `app/routes/app._index.jsx` (loader and a new section below "Your store")
- Modify: `app/routes.js` (add `stones/assign/:productId` **before** `stones/:id`)

**Interfaces:**
- Consumes: `listProducts`, `getProduct`, `productGid` (catalog); `stonesByCode`; `productStoneSummary`, `applyStonesToProduct`, `saveVariantStones` (Task 2); `startingVariant` (`app/lib/sizing.js`) and the product's size rule from `sizeRules.server.js`.
- Produces:
  - Overview loader adds `stoneTable: null | { stones: Array<{code, title, placement, stoneCount}>, products: Array<{id, title, image, variants, summary}>, next, previous, search }`.
    - It is `null` when `!plan.stones`.
    - `summary` is `productStoneSummary` over that product's saved setups, from one `db.variantSetup.findMany` for the page's product gids.
    - Paging uses the `stoneSearch`, `stoneAfter` and `stoneBefore` URL params, so the Products page params are never touched.
  - `GET /app/stones/assign/:productId` returns `{ product: {id, title}, variants: Array<{id, title, stones, editable}> }`. `editable` is false when the size rule has `fromStart` and the variant isn't the starting one (`startingVariant(rule, v, variants).id !== v.id`).
  - `POST` the same route with `intent=apply` and `stone.N.{code,weight,count}` fields, or `intent=variants` and `variant.<variantId>.N.{code,weight,count}` fields. It returns the service result plus `toast` on success.

- [ ] **Step 1:** Add the route to `app/routes.js`, then write the resource route: loader and action call the Task 2 service with `appContext(request)` (`shop`, `gql`, `plan`). Refuse with `{ problem: "Stone prices are not part of your plan." }` when `!plan.stones`.
- [ ] **Step 2:** Build `app/components/stone-assign.jsx`:
  - `StoneTable({ table })` holds the search field (debounced like `app.products._index.jsx`), the paginated `s-table`, and the empty state when there are no stones: `Add a stone to start using it on your products.` with a button to `/app/stones/new`.
  - `ProductStoneRow` shows thumbnail, title, summary, `StoneRowsEditor` (starting with `summary.stones`), `Apply to all variants`, and a disclosure to show variants.
    - Apply asks for confirmation when the summary is not `No stones` and is different from the rows being applied: `This changes the stones on <N> variants.`
    - Expanding uses `useFetcher().load("/app/stones/assign/<id>")`.
    - The variant rows get one `Save` per product, which posts `intent=variants` with changed variants only.
    - Read-only variants show their stones as text with `Priced from the starting size`.
  - `StoneRowsEditor({ namePrefix, rows, stones, error })` holds the stone `Select`, `Carats each` `NumberInput`, `Count` `NumberInput`, a remove button, and `Add stone`. Picking a side stone with a `stoneCount` sets Count to it.
  - Toasts use `useToast(fetcher)`.
- [ ] **Step 3:** Change the overview loader and render `<StoneTable>` when `stoneTable` is set.
- [ ] **Step 4:** Run `npm run lint`, `npm run typecheck` and `npm test`. Expected: clean, all pass.
- [ ] **Step 5:** Manual check with `shopify app dev` on a test store. Confirm:
  - the table pages and searches
  - apply fills every variant (open one variant page and see the stone)
  - expanding shows the variants, and a single-variant save works
  - a starting-size product shows read-only rows
  - the toast reads `Saved. The price is updating.`
- [ ] **Step 6:** Commit `Add stones table to the overview`.

### Task 4: Stone sheet service

**Files:**
- Create: `app/services/stoneSheet.server.js`
- Modify: `app/services/spreadsheet.server.js` (export `readTable`)
- Test: `tests/engine.test.js` (DB), `tests/stone-rules.test.js` (parsing from CSV buffers, no DB)

**Interfaces:**
- Consumes: Task 1 rules (with `keepSavedKind: true`); `readTable`; `toCsv` (`app/lib/csv.js`); `STONE_KINDS`, `STONE_PLACEMENTS`, `stoneOptions` (`app/lib/metals.js`).
- Produces:
  - `STONE_COLUMNS` holds these headers in this order: `Stone ID`, `Name`, `Stone type`, `Main or side`, `Number of stones`, `Shape`, `Colour`, `Clarity`, `Cut`, `From ct`, `To ct`, `Price per ct`.
  - `stoneRows(stones) -> Array<row>`: one row per slab.
    - `Stone type` is the kind's label; when `kind` is blank it is left blank.
    - `Main or side` is `Main` or `Side`.
  - `readStoneSheet(buffer, { fileName, saved: Record<code, Stone> }) -> { stones: Array<{code, title, ...details, slabs, isNew}>, problems: Array<{row, message}> } | { error }`.
    - Headers are matched case-insensitively.
    - Kind is accepted as an id or a label, case-insensitive. Placement is accepted as `main`/`side`, `Main stone`/`Side stones`, case-insensitive.
    - Rows are grouped by normalized code. Detail cells come from the first row that fills them, and a later row with a different non-blank value is a problem.
    - Details go through `readStoneDetails(..., saved[code], { keepSavedKind: true })` and slabs through `checkSlabs`. Every message is prefixed `Row <n>: `.
  - `importStones({ shop, stones }) -> { added, updated }` upserts in one `db.$transaction` on `shop_code`.
  - `stoneWorkbook(stones, { template }) -> Promise<Buffer>` (xlsx).
    - With `template`, sheet 1 holds one example stone (`RD-G-VS1`, Natural diamond, Main, Round, G, VS1, Excellent, two ranges), and sheet 2, `Allowed values`, lists the kinds, placements, shapes, colours, clarities and cuts.
    - Without `template`, it writes every stone.
  - `stoneCsv(stones) -> string`.

- [ ] **Step 1: Write failing tests:**
  - **Parse:** a CSV with two rows for `DIA-1` (ranges 0.01–0.2 and 0.2–0.5) and one row for `SIDE-1` (Side, 24 stones) gives 2 stones and no problems. `DIA-1` has 2 slabs.
  - **RF4:** `DIA-1` rows with `Shape` `Round` and `Oval` give a problem whose message contains `Row 3`.
  - Overlapping ranges for one code give a problem. A new code with blank `Stone type` gives `Choose the stone type`.
  - **DB:** `stones round-trip through the sheet`.
    - Create 2 stones, one of them older (`kind: ""`, `type: "gemstone"`, `clarity: "Eye clean"`, which is RF5).
    - Run `stoneWorkbook` (no template), then `readStoneSheet`, then `importStones`. Expect `{added:0, updated:2}` and stones deep-equal to before, ignoring `id` and `updatedAt`.
  - **DB:** `importing replaces an existing stone's ranges and adds new stones`.
  - **DB:** `a sheet with any problem saves nothing`. The route enforces this, but `importStones` is only called when `problems` is empty, so test it at the service level: assert `readStoneSheet` returns problems, then assert `db.stone.count()` is unchanged.
- [ ] **Step 2:** Run `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `Add stone spreadsheet import and export`.

### Task 5: Stone import page, downloads and dashboard buttons

**Files:**
- Create: `app/routes/app.stones.import.jsx` (page)
- Create: `app/routes/app.stones.sheet.jsx` (download resource route)
- Modify: `app/routes.js` (add `stones/import` and `stones/sheet` before `stones/:id`)
- Modify: `app/routes/app.dashboard.jsx` (`StonePrices` section: `Import stones`, `Export stones` buttons next to `Add a stone`; show `Import stones` in the empty state too)

**Interfaces:**
- Consumes: Task 4.
- Produces:
  - `GET /app/stones/sheet?format=xlsx|csv&template=1`: a file download.
    - Template is xlsx only, named `stone-template.xlsx`.
    - Export is named `stones.xlsx` or `stones.csv`.
    - Same headers and auth as `app.jobs.$id.download.jsx`.
  - The import page action takes `intent=check|import` and the file (size limit `MAX_FILE_BYTES`).
    - `check` returns `{ preview: { add: [codes], update: [codes], problems } }`.
    - `import` re-reads the same file. If there are problems, it returns them and saves nothing. Otherwise it calls `importStones` and returns toast `Imported. <added> added, <updated> updated. They apply at the next price update.`

- [ ] **Step 1:** Add the routes and write the download route.
- [ ] **Step 2:** Write the import page in the style of `app.settings.import.jsx`:
  - the page holds a `Download template` link, a file input, `Check file`, and the preview list (problems first, each with its row)
  - `Import` is enabled only when the preview has no problems
  - the breadcrumb goes to the dashboard
  - it redirects to `/app/settings/plan` when `!plan.stones || !plan.spreadsheet`
- [ ] **Step 3:** Add the dashboard buttons.
- [ ] **Step 4:** Run `npm run lint`, `npm run typecheck` and `npm test`. Expected: clean, all pass.
- [ ] **Step 5:** Manual check on a test store:
  - download the template, fill two stones, check and import them, and confirm they show on the dashboard
  - export, edit a price, re-import, and confirm the price changed
  - upload a file with an overlap and confirm the problem shows and nothing changes
- [ ] **Step 6:** Commit `Add stone import page and dashboard buttons`.
