# Assigning stones from the overview, and importing stones in bulk

Date: 2026-12-24

## Why

Merchants create stones (code, type, grades, per-carat prices by weight
range) on the stones page, but the only way to put a stone on a product
today is to open each variant's page one at a time, or fill the Stones
column of the product spreadsheet. The user wants:

1. A table on the **Overview** page listing every product, paginated, with
   each product's variants under it and a stone picker on every row. Picking
   a stone on a product puts it on all of that product's variants.
2. A **stone spreadsheet**, so a merchant with many stones can create them
   in bulk instead of one by one on the stones page.

Stones are still created on the stones page (or the new sheet) and assigned
on the overview. Nothing about how stones are priced changes.

## Goals

- Assign stones to a whole product in one action, and adjust single
  variants afterwards, without leaving the overview.
- Create and update many stones at once from an Excel or CSV file, with
  every option the stones page has.

## Non-goals

- No change to the pricing engine, the stone model's fields, or how a
  stone's price is worked out from its weight ranges.
- The overview table edits only stones. Metal, weight, charges etc. stay on
  the variant page and the product spreadsheet.
- The stone sheet does not assign stones to products (the product
  spreadsheet's Stones column already does that).
- The stone sheet never deletes stones that are missing from the file.

## Anti-goals

- The overview must not become slow for stores with large products: never
  fetch every variant of every product on page load.
- The overview, the variant page and the product spreadsheet must never
  disagree about a variant's stones. They all read and write the same
  `setup.stones` rows.
- "Apply to all variants" must never wipe a variant's other details (metal,
  weight, charges).

## Constraints (from the code)

- A variant's stones live in `VariantSetup.setup.stones` as
  `[{ code, weight, count }]`, validated by `parseSetup` in
  `app/lib/setup.js`. A stone's price needs the **carat weight and count**,
  so every assignment carries all three, not just the stone.
- A variant can hold several stone rows (main + side stones).
- `saveSetups` in `app/services/setups.server.js` upserts setups and
  refreshes `ProductStatus`. A variant whose only details are stones is
  saved with `ready: false` (it has no metal), which is correct.
- `listProducts` in `app/services/catalog.server.js` already pages products
  25 at a time with search and Shopify cursors; `getProduct` loads one
  product with every variant and its saved setup.
- Stone validation (`readDetails`, `readSlabs`) lives inside
  `app/routes/app.stones.$id.jsx`. The spreadsheet must apply exactly the
  same rules.
- Stone features are gated by `plan.stones`; spreadsheets by
  `plan.spreadsheet` (both on for every plan today, but keep the checks).
- `exceljs` is already used for the product sheet; `readTable` in
  `app/services/spreadsheet.server.js` reads xlsx and csv.

## Approaches

### Overview table

- **A. Expandable product rows (chosen).** Paginated product list; each
  product row has stone rows (stone, carat, count) and "Apply to all
  variants". Expanding a product loads its variants from Shopify on demand.
  Fast on any store size; matches "variants under products".
- B. Every variant shown up front. Simpler to scan, but a page of large
  products means thousands of rows and slow loads. Rejected.
- C. A popup per product. Tidy, but hides variants-under-products, which the
  user asked for. Rejected.

### Stone spreadsheet

- **A. Its own upload, with a template (chosen).** "Import stones" next to
  "Add a stone"; one row per weight range; matching code updates. Plus
  "Export stones".
- B. A tab inside the product workbook. One file, but harder to explain, and
  a problem in one tab blocks the other. Rejected.

The user picked A and A.

## Design

### 1. Overview: "Stones on your products" section

Shown on `app/routes/app._index.jsx` below "Your store" when `plan.stones`.
If the store has no stones yet, the section shows a short line and an "Add a
stone" button instead of the table.

```
Product / Variant          Stone        Carats each  Count
▸ Solitaire Ring           [DIA-1 ▾]    [0.50]       [1]   [+ Add stone] [Apply to all variants]
    Size 6 / Yellow Gold   DIA-1        0.50         1
    Size 7 / Yellow Gold   DIA-1        0.50         1
    Size 7 / Rose Gold     [DIA-2 ▾]    [0.40]       [1]   ← changed on its own
```

- **List:** search box and pages, reusing `listProducts` (25 per page,
  same search). Page state lives in the URL query (`?search=&after=` etc.),
  like the Products page, so the overview's stat cards keep loading as now.
- **Product row:** product title and thumbnail, a summary of what its
  variants carry ("DIA-1 · 0.5 ct ×1 on 12 of 12 variants", "Mixed", or
  "No stones"), and editable stone rows (stone dropdown of the shop's stone
  codes, carat, count, remove; "+ Add stone" adds a row). Starting values:
  the stone rows of the first variant if all variants share the same rows,
  otherwise empty.
- **Apply to all variants:** replaces `setup.stones` on **every** variant of
  the product with the product row's stone rows. All other setup fields are
  kept. Variants with no saved setup get a new setup containing only these
  stones. Before applying, if any variant currently has different stones,
  a confirm line states how many will change.
- **Expanding a product:** loads the product's variants (via `getProduct`)
  and shows one row per variant with its own editable stone rows. A "Save"
  button for that product saves every variant row that changed.
- **Carats each:** the carat column is carats per stone (pricing is
  `weight × count × price per ct`, and the range is looked up by `weight`),
  labelled "Carats each" like the variant page. Picking a side stone that has
  a "Number of stones" fills Count with it (still editable); otherwise Count
  defaults to 1.
- **Products priced from the starting size** (size rule with `fromStart`):
  every variant is priced from the starting variant's setup, so in the
  expanded rows only the starting variant is editable; the others show their
  stones read-only with the note "Priced from the starting size". Apply to
  all still writes every variant, so the data stays consistent if the rule is
  turned off later.
- Validation is `parseSetup`'s stone rules (code must exist, carat > 0,
  whole count > 0); errors show on the row.
- Saves go through `saveSetups`, so `ProductStatus` stays correct.
- **After a save, prices update straight away** (user's decision,
  2026-12-24), the same as the variant page: after `saveSetups`, enqueue an
  `update` job for that product (`enqueueJob({ type: "update", params: {
  productIds: [product.id] } })`, as in `app.products.$id.$variantId.jsx`)
  and toast "Saved. The price is updating." Only variants that are ready
  (have metal details) get a new price; stones on unready variants are just
  saved. Follow whatever the variant page does when a job is already running.

### 2. Stone spreadsheet

Buttons "Import stones" and "Export stones" in the dashboard's "Stone
prices" section, next to "Add a stone". Import opens a new page
`app/routes/app.stones.import.jsx`.

**Columns** (one row per weight range; a stone with three ranges takes three
rows with the same code; detail columns only need filling on the first row
of a code, and if repeated must match):

| Column | Rules (same as the stones page) |
|---|---|
| Stone ID | required; letters, numbers, dashes, up to 40 |
| Name | optional; defaults to the ID |
| Stone type | natural-diamond, lab-grown-diamond, moissanite, cubic-zirconia, gemstone (labels accepted too) |
| Main or side | main / side, default main |
| Number of stones | side stones only, whole 1–10,000 |
| Shape, Colour, Clarity, Cut | must be one of the stones page's choices for that type and placement |
| From ct, To ct, Price per ct | required on every row; ranges of one stone may touch, not overlap |

- **Template:** "Download template" gives an xlsx with the headers, one
  example stone, and a second sheet listing the allowed values.
- **Flow:** upload xlsx or csv (same size limit as the product sheet) →
  check → a preview lists stones to add, stones to update, and every problem
  with its row number → "Import" saves. If any row has a problem, nothing is
  saved until the file is fixed.
- **Older stones:** stones saved before the type list have a blank `kind`
  and may have free-text grades. Export writes the saved values as they are.
  On import, for a code that already exists, a blank Stone type keeps the
  saved kind/type, and a grade equal to the saved one is accepted (the same
  exception the stones page makes). So a shop can always re-import its own
  unedited export. A **new** code still needs a valid Stone type.
- A code that already exists is updated: its details and **all** its weight
  ranges are replaced by the sheet's. Codes not in the sheet are untouched.
- **Export** downloads every stone in the same layout, so a merchant can
  export, edit and re-import.
- Stone counts are small, so import and export run inside the request, not
  as background jobs.

### Shared code

Move the stone rules out of the route into `app/lib/stones.js`
(`readStoneDetails`, `readSlabs`, code check) and use them from both the
stones page and the sheet import, so the two can never disagree. A new
`app/services/stoneSheet.server.js` builds the template/export and reads an
upload, reusing `readTable`.

### Tests

Add to `tests/stones.test.js` (PGlite + fake store):

- apply-to-all replaces stones on every variant and keeps their other fields;
  creates setups for variants that had none; refreshes ProductStatus.
- saving a single variant's stones from the overview.
- sheet import: new stones, updates replacing ranges, multi-row stones,
  invalid type/grade/overlapping ranges reported with row numbers and
  nothing saved; export → import round-trip leaves stones unchanged.
- the stones page still saves through the moved rules.

## Calls made by Claude (not discussed)

- (User decided) overview saves start a price update for that product.
- Section placement below "Your store"; 25 products per page.
- Product row starting values and the "Mixed" summary.
- "Carats each" label and side-stone Count filled from the stone.
- Starting-size products: only the starting variant editable in expanded rows.
- Older stones re-import: blank type keeps the saved one for existing codes.
- Apply replaces (not appends to) each variant's stone rows, with a confirm
  when it would change existing ones.
- All-or-nothing import with a preview; existing codes updated, missing codes
  kept; export and template included.
- Import/export run in the request rather than as jobs.

## Left to the builder

- Exact component structure, fetcher/intents and query shapes.
- Whether the expanded variants are fetched through the overview's loader
  with a query param or through a small resource route.
