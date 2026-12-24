import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { createFakeStore } from "./fake-store.js";
import { parseSetup } from "../app/lib/setup.js";

const SHOP = "test.myshopify.com";
// Prisma checks that these are set even when an adapter is used. Nothing
// connects to them: the database is the in-memory Postgres below.
process.env.DATABASE_URL = "postgresql://test@localhost:5432/test";
process.env.DIRECT_URL = process.env.DATABASE_URL;
// Never reach the real Partner API from tests, even when .env has billing
// settings. Blank values win over .env, so billing stays off here.
for (const name of [
  "SHOPIFY_PARTNER_API_ACCESS_TOKEN",
  "SHOPIFY_PARTNER_ORG_ID",
  "SHOPIFY_APP_GID",
  "SHOPIFY_APP_HANDLE",
])
  process.env[name] = "";

// An in-memory Postgres, built from the real migrations so they are tested
// too.
const pg = new PGlite();
for (const name of fs.readdirSync("prisma/migrations").sort()) {
  const sql = path.join("prisma/migrations", name, "migration.sql");
  if (fs.existsSync(sql)) await pg.exec(fs.readFileSync(sql, "utf8"));
}
global.prismaTestAdapter = new PrismaPGlite(pg);

let db,
  jobs,
  shops,
  setups,
  sheets,
  catalog,
  sizeRules,
  stoneAssign,
  stoneSheet,
  createGql,
  runPriceUpdate;
before(async () => {
  db = (await import("../app/db.server.js")).default;
  jobs = await import("../app/services/jobs.server.js");
  shops = await import("../app/services/shop.server.js");
  setups = await import("../app/services/setups.server.js");
  sheets = await import("../app/services/spreadsheet.server.js");
  catalog = await import("../app/services/catalog.server.js");
  sizeRules = await import("../app/services/sizeRules.server.js");
  stoneAssign = await import("../app/services/stoneAssign.server.js");
  stoneSheet = await import("../app/services/stoneSheet.server.js");
  ({ createGql } = await import("../app/services/gql.server.js"));
  ({ runPriceUpdate } = await import("../app/services/priceUpdate.server.js"));
});
after(async () => {
  await db.$disconnect();
  await pg.close();
});
beforeEach(() => shops.deleteShopData(SHOP));

const snapshot = (changes = {}) => ({
  base: "INR",
  ratesAt: new Date(),
  metals: {
    gold: 10745.5,
    silver: 123.6,
    platinum: 3783.3,
    palladium: 2591.4,
    ibja_gold: 12490,
    ibja_silver: 145.9,
    ...changes,
  },
  currencies: { INR: 1, USD: 92.17 },
});
const build = (raw) => {
  const { setup, errors } = parseSetup(raw);
  assert.deepEqual(errors, {});
  return setup;
};

const RING = {
  id: 1,
  title: "Aria Ring",
  variants: [
    { id: 11, title: "18K", price: 1 },
    { id: 12, title: "14K", price: 1, compareAtPrice: "999.00" },
    { id: 13, title: "Silver", price: 777 },
  ],
};
const CHAIN = {
  id: 2,
  title: "Box Chain",
  variants: [{ id: 21, title: "22K", price: 1 }],
};

async function start(products = [RING, CHAIN]) {
  const store = createFakeStore({ products });
  const gql = createGql(store.admin, { wait: async () => {} });
  const shop = await shops.loadShop({ shop: SHOP, gql });
  return { store, gql, shop };
}
async function configure(productId, title, variants, rows) {
  await setups.saveSetups({
    shop: SHOP,
    product: { id: `gid://shopify/Product/${productId}`, title, variants },
    items: Object.entries(rows).map(([id, raw]) => ({
      variantId: `gid://shopify/ProductVariant/${id}`,
      variantTitle: id,
      setup: build(raw),
    })),
  });
}
const setUpBoth = async () => {
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 5.23, makingFixed: 55536 },
    12: { metal: "gold", purity: 14, weight: 2.75, makingFixed: 25485 },
  });
  await configure(2, "Box Chain", 1, {
    21: { metal: "gold", purity: 22, weight: 10 },
  });
};
const run = async (store, rates = async () => snapshot()) => {
  await jobs.runWaitingJobs({ getAdmin: async () => store.admin, rates });
  return db.job.findFirst({
    where: { shop: SHOP },
    orderBy: { createdAt: "desc" },
  });
};
const update = (extra = {}) =>
  jobs.enqueueJob({ shop: SHOP, type: "update", start: false, ...extra });
const DISHI = {
  gold24: 12800,
  gold22: 11733,
  gold18: 9600,
  gold14: 7500,
  gold9: 4800,
  silver: 190,
  platinum: 5305,
  palladium: 6150,
};

test("a manual update sets the right prices and leaves everything else alone", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  const job = await run(store);
  assert.equal(job.status, "done", job.message);
  assert.equal(store.price(11), 108916);
  assert.equal(store.price(12), 47493);
  assert.equal(store.price(13), 777); // not set up
  assert.equal(
    store.variants.get("gid://shopify/ProductVariant/12").compareAtPrice,
    "999.00",
  );
  assert.equal(
    store.variants.get("gid://shopify/ProductVariant/11").breakup.price,
    108916,
  );
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, DISHI);
  assert.equal(store.installation["rates.current"].rates[0].rate, 12800);

  store.calls.length = 0;
  await update({ rates: DISHI });
  const again = await run(store);
  assert.equal(again.result.unchanged, 3);
  assert.equal(store.count("UpdateVariantPrices"), 0); // nothing sent twice
});

test("a purity switched on later follows the saved 24K rate", async () => {
  const { store, gql } = await start();
  await setUpBoth();
  await update({ rates: { ...DISHI } });
  await run(store);

  let shop = await shops.findShop(SHOP);
  const purities = {
    ...shop.settings.purities,
    21: { enabled: true, percent: 87.5 },
  };
  await shops.saveSettings(shop, { purities });
  shop = await shops.loadShop({ shop: SHOP, gql });
  assert.equal(shop.currentRates.gold21, 11200);
  assert.equal(shop.currentRates.gold18, DISHI.gold18);

  await configure(2, "Box Chain", 1, {
    21: { metal: "gold", purity: 21, weight: 10 },
  });
  await update({ params: { productIds: ["gid://shopify/Product/2"] } });
  const job = await run(store);
  assert.equal(job.status, "done", job.message);
  assert.equal(job.result.issues?.length ?? 0, 0);
});

test("undo puts prices and rates back, but not prices changed since", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  await run(store);
  await db.shop.update({ where: { shop: SHOP }, data: { autoEnabled: true } });
  await update({ rates: { ...DISHI, gold18: 1, gold14: 2, gold22: 3 } });
  const bad = await run(store);
  assert.notEqual(store.price(11), 108916);
  store.variants.get("gid://shopify/ProductVariant/21").price = "5555.00"; // edited by hand

  assert.equal((await jobs.undoableJob(SHOP)).id, bad.id);
  await jobs.enqueueJob({
    shop: SHOP,
    type: "undo",
    params: { jobId: bad.id },
    start: false,
  });
  const job = await run(store);
  assert.match(job.message, /2 prices put back, 1 left alone/);
  assert.equal(store.price(11), 108916);
  assert.equal(store.price(12), 47493);
  assert.equal(store.price(21), 5555);
  assert.equal(
    store.variants.get("gid://shopify/ProductVariant/11").breakup.price,
    108916,
  );
  const shop = await shops.findShop(SHOP);
  assert.deepEqual(shop.currentRates, {}); // partial undo has no single store-wide rate
  assert.deepEqual(store.installation["rates.current"].rates, []);
  assert.match(shop.pausedReason, /on hold/); // so automation can't redo it
  assert.equal(await jobs.undoableJob(SHOP), null);
});

test("automatic updates run on time and keep locked rates", async () => {
  const { store, shop } = await start();
  await setUpBoth();
  await shops.saveSettings(shop, { lockedRates: { gold24: 12800 } });
  const due = new Date(Date.now() - 1000);
  await db.shop.update({
    where: { shop: SHOP },
    data: { autoEnabled: true, nextRunAt: due },
  });
  await jobs.queueDueStores();
  await jobs.queueDueStores(); // a second server asking at the same moment
  assert.equal(await db.job.count({ where: { shop: SHOP } }), 1);
  const job = await run(store);
  assert.equal(job.trigger, "auto");
  assert.equal(job.status, "done", job.message);
  assert.equal((await shops.findShop(SHOP)).currentRates.gold24, 12800);
  assert.equal(store.price(11), Math.round((9600 * 5.23 + 55536) * 1.03));
  assert.ok((await shops.findShop(SHOP)).nextRunAt > new Date());
});

test("a strange rate stops automatic updates until a person confirms", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  await run(store);
  const crash = async () => snapshot({ ibja_gold: 6000 });
  await update({ trigger: "auto" });
  const job = await run(store, crash);
  assert.equal(job.status, "review");
  assert.equal(store.price(11), 108916);
  assert.match((await shops.findShop(SHOP)).pausedReason, /moved down/);
  await update({ trigger: "auto", params: { acceptMove: true } });
  assert.equal((await run(store, crash)).status, "done");
  assert.notEqual(store.price(11), 108916);
  assert.equal((await shops.findShop(SHOP)).pausedReason, null);
});

test("no rate, or metals.dev being down, changes nothing and tries again later", async () => {
  const { store } = await start();
  await setUpBoth();
  for (const rates of [
    async () => snapshot({ ibja_gold: null }),
    async () => {
      throw new Error("Could not reach metals.dev for live rates.");
    },
  ]) {
    await update({ trigger: "auto" });
    const job = await run(store, rates);
    assert.equal(job.status, "skipped");
    assert.equal(store.price(11), 1);
    assert.equal((await shops.findShop(SHOP)).pausedReason, null);
  }
});

test("one refused variant does not stop the others", async () => {
  const { store } = await start();
  await setUpBoth();
  store.refuse.set("gid://shopify/ProductVariant/11", "Price is too high");
  store.throttleNext = 3;
  await update({ rates: DISHI });
  const job = await jobs
    .runWaitingJobs({
      getAdmin: async () => ({ graphql: store.admin.graphql }),
      rates: null,
    })
    .then(() => db.job.findFirst({ where: { shop: SHOP } }));
  assert.equal(job.status, "done", job.message);
  assert.equal(job.result.failed, 1);
  assert.equal(job.result.issues[0].problem, "Price is too high");
  assert.equal(store.price(11), 1);
  assert.equal(store.price(12), 47493);
  assert.equal(
    await db.priceChange.count({ where: { jobId: job.id, status: "applied" } }),
    2,
  );
  assert.equal(
    await db.priceChange.count({ where: { jobId: job.id, status: "failed" } }),
    1,
  );
});

const undo = (jobId) =>
  jobs.enqueueJob({
    shop: SHOP,
    type: "undo",
    params: { jobId },
    start: false,
  });
const variant = (store, id = 11) =>
  store.variants.get(`gid://shopify/ProductVariant/${id}`);

test("undo preserves a merchant's later compare-at edit", async () => {
  const { store, shop } = await start();
  await shops.saveSettings(shop, { manageCompareAt: true });
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1, compareAtPct: 20 },
  });
  await update({ rates: DISHI });
  const source = await run(store);
  const price = store.price(11);
  variant(store).compareAtPrice = "99999.00";
  await undo(source.id);
  const result = await run(store);
  assert.equal(result.result.left, 1);
  assert.equal(store.price(11), price);
  assert.equal(variant(store).compareAtPrice, "99999.00");
});

test("undo restores the selling price without touching an unmanaged compare-at field", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  const source = await run(store);
  variant(store).compareAtPrice = "99999.00";
  await undo(source.id);
  assert.equal((await run(store)).status, "done");
  assert.equal(store.price(11), 1);
  assert.equal(variant(store).compareAtPrice, "99999.00");
});

test("undoing the first update removes introduced breakups and clears rates and timestamp", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  const source = await run(store);
  await undo(source.id);
  assert.equal((await run(store)).status, "done");
  assert.equal(store.price(11), 1);
  assert.equal(variant(store).breakup, null);
  assert.equal(variant(store, 12).breakup, null);
  const shop = await shops.findShop(SHOP);
  assert.deepEqual(shop.currentRates, {});
  assert.equal(shop.ratesUpdatedAt, null);
  assert.deepEqual(store.installation["rates.current"].rates, []);
});

test("a completely refused update leaves the applied rates, timestamp and price bar unchanged", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  await run(store);
  const before = await shops.findShop(SHOP);
  const bar = structuredClone(store.installation["rates.current"]);
  for (const id of [11, 12, 21])
    store.refuse.set(variant(store, id).id, "Refused");
  await update({
    rates: { ...DISHI, gold18: 9000, gold14: 7000, gold22: 11000 },
  });
  const result = await run(store);
  assert.equal(result.status, "failed");
  assert.equal(result.result.ratesCommitted, false);
  assert.equal(result.result.changed, 0);
  const after = await shops.findShop(SHOP);
  assert.deepEqual(after.currentRates, before.currentRates);
  assert.deepEqual(after.ratesUpdatedAt, before.ratesUpdatedAt);
  assert.deepEqual(store.installation["rates.current"], bar);
  assert.equal(await jobs.undoableJob(SHOP), null);
});

test("a partly applied update keeps the baseline, hides the global bar and pauses automation", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  await run(store);
  const before = await shops.findShop(SHOP);
  await db.shop.update({ where: { shop: SHOP }, data: { autoEnabled: true } });
  store.refuse.set(variant(store).id, "Refused");
  await update({
    rates: { ...DISHI, gold18: 9000, gold14: 7000, gold22: 11000 },
  });
  const result = await run(store);
  assert.equal(result.result.changed, 2);
  assert.equal(result.result.failed, 1);
  assert.equal(result.result.partial, true);
  assert.equal(result.result.ratesCommitted, false);
  const after = await shops.findShop(SHOP);
  assert.deepEqual(after.currentRates, before.currentRates);
  assert.deepEqual(after.ratesUpdatedAt, before.ratesUpdatedAt);
  assert.match(after.pausedReason, /could not be updated/);
  assert.deepEqual(store.installation["rates.current"].rates, []);
  assert.equal((await jobs.undoableJob(SHOP)).id, result.id);
});

test("a refused undo stays available and succeeds when retried", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ rates: DISHI });
  const source = await run(store);
  for (const id of [11, 12, 21])
    store.refuse.set(variant(store, id).id, "Refused");
  await undo(source.id);
  assert.equal((await run(store)).status, "failed");
  assert.equal(
    (await db.job.findUnique({ where: { id: source.id } })).result.undone,
    false,
  );
  assert.equal((await jobs.undoableJob(SHOP)).id, source.id);
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, DISHI);
  store.refuse.clear();
  await undo(source.id);
  assert.equal((await run(store)).status, "done");
  assert.equal(store.price(11), 1);
  assert.equal(await jobs.undoableJob(SHOP), null);
});

async function interruptedUpdate(store, failAfterWrite = false) {
  const queued = await update({ trigger: "auto" });
  const job = await db.job.update({
    where: { id: queued.id },
    data: { status: "running", attempts: 1 },
  });
  const gql = createGql(
    {
      graphql: async (query, options) => {
        if (query.includes("mutation UpdateVariantPrices")) {
          if (failAfterWrite) await store.admin.graphql(query, options);
          throw new Error("Simulated interruption");
        }
        return store.admin.graphql(query, options);
      },
    },
    { wait: async () => {} },
  );
  await assert.rejects(
    runPriceUpdate({
      job,
      shop: await shops.findShop(SHOP),
      plan: (await import("../app/lib/plans.js")).PLANS.growth,
      gql,
      getSnapshot: async () => snapshot(),
      progress: (data) => db.job.update({ where: { id: job.id }, data }),
    }),
    /Simulated interruption/,
  );
  return job;
}

test("restart reconciles a successful but unacknowledged write without losing undo", async () => {
  const { store } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  const interrupted = await interruptedUpdate(store, true);
  const target = store.price(11);
  const writes = store.count("UpdateVariantPrices");
  const result = await run(store, async () => {
    throw new Error("must use frozen rates");
  });
  assert.equal(result.id, interrupted.id);
  assert.equal(result.status, "done");
  assert.equal(result.result.changed, 1);
  assert.equal(store.price(11), target);
  assert.equal(store.count("UpdateVariantPrices"), writes);
  assert.equal(await db.priceChange.count({ where: { jobId: result.id } }), 1);
  assert.equal((await jobs.undoableJob(SHOP)).id, result.id);
  await undo(result.id);
  assert.equal((await run(store)).status, "done");
  assert.equal(store.price(11), 1);
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, {});
});

test("restart uses the frozen target even when setup and market rates change", async () => {
  const { store } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  const interrupted = await interruptedUpdate(store);
  const intended = await db.priceChange.findFirst({
    where: { jobId: interrupted.id },
  });
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 50 },
  });
  const result = await run(store, async () => {
    throw new Error("must use frozen rates");
  });
  assert.equal(result.status, "done");
  assert.equal(store.price(11), Number(intended.newPrice));
  assert.equal(result.result.changed, 1);
});

test("restart preserves edits made after a job was prepared", async () => {
  const { store } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  await interruptedUpdate(store);
  variant(store).price = "5555.00";
  const result = await run(store);
  assert.equal(result.status, "failed");
  assert.equal(store.price(11), 5555);
  assert.match(result.result.issues[0].problem, /changed after/);
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, {});
});

test("replay after committing rates retains the original undo baseline and change count", async () => {
  const { store, gql } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  const queued = await update({ rates: DISHI });
  const job = await db.job.update({
    where: { id: queued.id },
    data: { status: "running", attempts: 1 },
  });
  await runPriceUpdate({
    job,
    shop: await shops.findShop(SHOP),
    gql,
    plan: (await import("../app/lib/plans.js")).PLANS.growth,
    progress: (data) => db.job.update({ where: { id: job.id }, data }),
  });
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, DISHI);
  const recovered = await run(store);
  assert.equal(recovered.result.changed, 1);
  assert.deepEqual(recovered.result.previousRates, {});
  assert.equal((await jobs.undoableJob(SHOP)).id, recovered.id);
  await undo(recovered.id);
  await run(store);
  assert.equal(store.price(11), 1);
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, {});
});

test("breakup deletion can be retried after undo has already restored the selling price", async () => {
  const { store } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  await update({ rates: DISHI });
  const source = await run(store);
  const normal = store.admin.graphql;
  store.admin.graphql = async (query, options) => {
    if (query.includes("mutation DeletePriceBreakups"))
      return new Response(
        JSON.stringify({
          data: {
            metafieldsDelete: { userErrors: [{ message: "Try again" }] },
          },
        }),
      );
    return normal(query, options);
  };
  await undo(source.id);
  assert.equal((await run(store)).status, "failed");
  assert.equal(store.price(11), 1);
  assert.ok(variant(store).breakup);
  assert.equal((await jobs.undoableJob(SHOP)).id, source.id);
  store.admin.graphql = normal;
  await undo(source.id);
  assert.equal((await run(store)).status, "done");
  assert.equal(variant(store).breakup, null);
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, {});
});

test("with the setting on, sizes differ only by the amount per size", async () => {
  const option = (colour, ringSize) => ({
    Colour: colour,
    "Ring size": ringSize,
  });
  const SIZED = {
    id: 3,
    title: "Solitaire Ring",
    variants: [
      { id: 31, title: "Yellow / 5", price: 1, options: option("Yellow", "5") },
      { id: 32, title: "Yellow / 6", price: 1, options: option("Yellow", "6") },
      { id: 33, title: "Yellow / 7", price: 1, options: option("Yellow", "7") },
      { id: 37, title: "Rose / 7", price: 1, options: option("Rose", "7") },
    ],
  };
  const { store } = await start([SIZED]);
  const at = (weight, making) => ({
    metal: "gold",
    purity: 14,
    weight,
    making,
  });
  await configure(3, "Solitaire Ring", 4, {
    31: at(2.92, 6000),
    32: at(3.07, 8000),
    33: at(3.22, 8000),
    37: at(3.22, 8000), // no Rose size 5 to take details from
  });
  await sizeRules.saveSizeRule({
    shop: SHOP,
    productId: "gid://shopify/Product/3",
    rule: {
      option: "Ring size",
      start: 5,
      step: 400,
      smaller: "same",
      fromStart: true,
    },
  });
  await update({ rates: DISHI });
  const job = await run(store);
  assert.equal(job.status, "done", job.message);
  assert.equal(store.price(32) - store.price(31), 400);
  assert.equal(store.price(33) - store.price(32), 400);
  assert.equal(store.price(37), 1); // left alone
  assert.match(job.result.issues[0].problem, /size 5/);
});

test("ring sizes are priced from the product's size rule", async () => {
  const SIZED = {
    id: 3,
    title: "Solitaire Ring",
    variants: [
      { id: 31, title: "5", price: 1, options: { "Ring size": "5" } },
      { id: 32, title: "6", price: 1, options: { "Ring size": "6" } },
      { id: 33, title: "18", price: 1, options: { "Ring size": "18" } },
      {
        id: 34,
        title: "Custom",
        price: 555,
        options: { "Ring size": "Custom" },
      },
    ],
  };
  const { store } = await start([SIZED]);
  const details = {
    metal: "gold",
    purity: 14,
    weight: 2.75,
    makingFixed: 25485,
  };
  await configure(3, "Solitaire Ring", 4, {
    31: details,
    32: details,
    33: details,
    34: details,
  });
  await sizeRules.saveSizeRule({
    shop: SHOP,
    productId: "gid://shopify/Product/3",
    rule: { option: "Ring size", start: 5, step: 400, smaller: "same" },
  });
  await update({ rates: DISHI });
  const job = await run(store);
  assert.equal(job.status, "done", job.message);
  assert.equal(store.price(31), 47493);
  assert.equal(store.price(32), 47893);
  assert.equal(store.price(33), 52693);
  assert.equal(store.price(34), 555); // left alone
  assert.match(job.result.issues[0].problem, /Custom/);
  assert.ok(
    store.variants
      .get("gid://shopify/ProductVariant/32")
      .breakup.rows.some((row) => row.key === "size"),
  );

  // Removing the rule puts every size back to the base price
  await sizeRules.saveSizeRule({
    shop: SHOP,
    productId: "gid://shopify/Product/3",
    rule: null,
  });
  await update({ rates: DISHI });
  await run(store);
  assert.equal(store.price(33), 47493);
});

test("a product can be updated before the first store-wide update, from live rates", async () => {
  const { store } = await start();
  await setUpBoth();
  await update({ params: { productIds: ["gid://shopify/Product/2"] } });
  const job = await run(store);
  assert.equal(job.status, "done", job.message);
  // 22K from live IBJA 12,490 + 2.3% markup, 10 g, plus 3% GST
  const rate22 = Math.round((Math.round(12490 * 1.023) * 91.667) / 100);
  assert.equal(store.price(21), Math.round(rate22 * 10 * 1.03));
  assert.equal(store.price(11), 1); // other products untouched
  // The store's saved rates still wait for a store-wide update
  assert.deepEqual((await shops.findShop(SHOP)).currentRates, {});
});

test("deleted variants are cleaned up", async () => {
  const { store } = await start();
  await setUpBoth();
  store.variants.delete("gid://shopify/ProductVariant/12");
  await update({ rates: DISHI });
  const job = await run(store);
  assert.equal(job.result.removed, 1);
  assert.equal(await setups.countReady(SHOP), 2);
  assert.equal(
    (await db.productStatus.findFirst({ where: { title: "Aria Ring" } }))
      .configured,
    1,
  );
});

test("a currency change stops updates", async () => {
  const { store } = await start();
  await setUpBoth();
  store.currency = "USD";
  await update({ rates: DISHI });
  const job = await run(store);
  assert.equal(job.status, "review");
  assert.equal(store.price(11), 1);
  const shop = await shops.findShop(SHOP);
  assert.equal(shop.currency, "USD");
  assert.deepEqual(shop.currentRates, {});
});

test("an interrupted job is picked up again", async () => {
  const { store } = await start();
  await setUpBoth();
  const job = await update({ rates: DISHI });
  await db.job.update({
    where: { id: job.id },
    data: { status: "running", attempts: 1 },
  });
  assert.equal((await run(store)).status, "done");
  assert.equal(store.price(12), 47493);
});

test("export then import round-trips, with bad rows reported", async () => {
  const { store, shop } = await start();
  await setUpBoth();
  await db.shop.update({
    where: { shop: SHOP },
    data: { currentRates: DISHI },
  });
  await jobs.enqueueJob({
    shop: SHOP,
    type: "export",
    params: { mode: "all", guess: true },
    start: false,
  });
  const exported = await run(store);
  assert.equal(exported.result.rows, 4);

  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(exported.file));
  const sheet = book.worksheets[0];
  const header = sheet.getRow(1).values;
  const column = (name) => header.indexOf(name);
  assert.equal(sheet.getRow(2).getCell(column("Gold purity")).value, "18K");
  assert.equal(sheet.getRow(4).getCell(column("Metal")).value, "Silver"); // guessed from the title
  sheet.getRow(4).getCell(column("Metal weight (g)")).value = 10;
  sheet.getRow(4).getCell(column("Extra metals")).value = "Gold/18K/1";
  sheet.getRow(5).getCell(column("Metal weight (g)")).value = "ten";
  const { PLANS } = await import("../app/lib/plans.js");
  const checked = await sheets.checkImport({
    shop,
    plan: PLANS.growth,
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
    fileName: "x.xlsx",
  });
  assert.equal(checked.job.result.good, 3);
  assert.equal(checked.job.result.bad, 1);
  assert.match(
    checked.job.result.problems[0].problem,
    /Metal weight must be a number/,
  );

  await db.job.update({
    where: { id: checked.job.id },
    data: { status: "queued" },
  });
  const last = await run(store);
  assert.equal(last.type, "update");
  assert.equal(last.status, "done", last.message);
  assert.equal(store.price(13), Math.round((190 * 10 + 9600) * 1.03));
  assert.equal(store.price(21), 1); // its row was bad, so it was left alone
  assert.match(
    (
      await sheets.checkImport({
        shop,
        plan: PLANS.basic,
        buffer: Buffer.from("nope"),
        fileName: "x",
      })
    ).error,
    /could not be opened/,
  );
});

test("size pricing goes out and comes back through Excel", async () => {
  const SIZED = {
    id: 3,
    title: "Solitaire Ring",
    variants: [
      { id: 31, title: "5", price: 1, options: { "Ring size": "5" } },
      { id: 32, title: "6", price: 1, options: { "Ring size": "6" } },
    ],
  };
  const { store, shop } = await start([SIZED, CHAIN]);
  const details = {
    metal: "gold",
    purity: 14,
    weight: 2.75,
    makingFixed: 25485,
  };
  await configure(3, "Solitaire Ring", 2, { 31: details, 32: details });
  await configure(2, "Box Chain", 1, {
    21: { metal: "gold", purity: 22, weight: 10 },
  });
  await db.shop.update({
    where: { shop: SHOP },
    data: { currentRates: DISHI },
  });
  const productId = "gid://shopify/Product/3";
  await sizeRules.saveSizeRule({
    shop: SHOP,
    productId,
    rule: {
      option: "Ring size",
      start: 5,
      step: 400,
      smaller: "same",
      fromStart: true,
    },
  });

  await jobs.enqueueJob({
    shop: SHOP,
    type: "export",
    params: {},
    start: false,
  });
  const exported = await run(store);
  const { default: ExcelJS } = await import("exceljs");
  const { PLANS } = await import("../app/lib/plans.js");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(exported.file));
  const sheet = book.worksheets[0];
  const header = sheet.getRow(1).values;
  const cell = (row, name) => sheet.getRow(row).getCell(header.indexOf(name));
  const rowOf = (variantId) =>
    [2, 3, 4].find(
      (row) => String(cell(row, "Variant ID").value) === variantId,
    );
  const [ring5, ring6, chain] = ["31", "32", "21"].map(rowOf);
  assert.equal(cell(ring5, "Size option").value, "Ring size");
  assert.equal(cell(ring6, "Add per size").value, 400);
  assert.equal(cell(ring6, "Smaller sizes").value, "Same price");
  assert.equal(cell(ring6, "Price from starting size").value, "Yes");
  assert.equal(cell(chain, "Size option").value ?? null, null);

  const importSheet = async () => {
    const checked = await sheets.checkImport({
      shop,
      plan: PLANS.growth,
      buffer: Buffer.from(await book.xlsx.writeBuffer()),
      fileName: "x.xlsx",
    });
    assert.equal(checked.job.result.bad, 0, JSON.stringify(checked.job.result));
    await db.job.update({
      where: { id: checked.job.id },
      data: { status: "queued" },
    });
    return run(store);
  };

  // Both rows say 500: the rule changes and prices follow
  cell(ring5, "Add per size").value = 500;
  cell(ring6, "Add per size").value = 500;
  cell(ring6, "Smaller sizes").value = "Lower price";
  cell(ring5, "Smaller sizes").value = "Lower price";
  await importSheet();
  assert.deepEqual(await sizeRules.getSizeRule(SHOP, productId), {
    option: "Ring size",
    start: 5,
    step: 500,
    smaller: "lower",
    fromStart: true,
  });
  assert.equal(store.price(32) - store.price(31), 500);
  assert.equal(
    await sizeRules.getSizeRule(SHOP, "gid://shopify/Product/2"),
    null,
  );

  // The rows disagree: the rule is left as it was and the import says so
  cell(ring6, "Add per size").value = 600;
  await importSheet();
  const imported = await db.job.findFirst({
    where: { shop: SHOP, type: "import" },
    orderBy: { createdAt: "desc" },
  });
  assert.match(imported.message, /size pricing/i);
  assert.equal((await sizeRules.getSizeRule(SHOP, productId)).step, 500);
});

test("export and import work with CSV files too", async () => {
  const { store, shop } = await start();
  await setUpBoth();
  await db.shop.update({
    where: { shop: SHOP },
    data: { currentRates: DISHI },
  });
  await jobs.enqueueJob({
    shop: SHOP,
    type: "export",
    params: { mode: "all", guess: true, format: "csv" },
    start: false,
  });
  const exported = await run(store);
  assert.equal(exported.status, "done", exported.message);
  assert.equal(exported.fileName, "metal-prices.csv");

  const { parseCsv } = await import("../app/lib/csv.js");
  const table = parseCsv(Buffer.from(exported.file).toString("utf8"));
  const header = table[0];
  assert.equal(table.length, 5); // heading and 4 variants
  const at = (variantId) => table.find((row) => row[1] === variantId);
  assert.equal(at("11")[header.indexOf("Gold purity")], "18K");

  // Fill in the silver variant and send the file back
  at("13")[header.indexOf("Metal weight (g)")] = "10";
  const csv = table
    .map((row) =>
      row.map((value) => `"${value.replaceAll('"', '""')}"`).join(","),
    )
    .join("\n");
  const { PLANS } = await import("../app/lib/plans.js");
  const checked = await sheets.checkImport({
    shop,
    plan: PLANS.growth,
    buffer: Buffer.from(csv),
    fileName: "metal-prices.csv",
  });
  assert.equal(checked.job.result.bad, 0, JSON.stringify(checked.job.result));
  assert.equal(checked.job.result.good, 4);
  await db.job.update({
    where: { id: checked.job.id },
    data: { status: "queued" },
  });
  const last = await run(store);
  assert.equal(last.status, "done", last.message);
  assert.equal(store.price(13), Math.round(190 * 10 * 1.03));
});

test("the product list filters by status", async () => {
  const { gql } = await start();
  await configure(1, "Aria Ring", 3, {
    11: { metal: "gold", purity: 18, weight: 1 },
  });
  await configure(2, "Box Chain", 1, {
    21: { metal: "gold", purity: 22, weight: 10 },
  });
  const titles = async (options) =>
    (await catalog.listProducts({ gql, shop: SHOP, ...options })).products.map(
      (product) => product.title,
    );
  assert.deepEqual(await titles({}), ["Aria Ring", "Box Chain"]);
  assert.deepEqual(await titles({ state: "ready" }), ["Box Chain"]);
  assert.deepEqual(await titles({ state: "partial" }), ["Aria Ring"]);
  assert.deepEqual(await titles({ state: "missing" }), []);
  assert.deepEqual(await titles({ search: "box" }), ["Box Chain"]);
});

test(
  "a store the size of Diahart updates in one go",
  { timeout: 180000 },
  async () => {
    const products = Array.from({ length: 341 }, (_, p) => ({
      id: 1000 + p,
      title: `Product ${p}`,
      variants: Array.from({ length: p < 204 ? 31 : 30 }, (_, v) => ({
        id: 100000 + p * 100 + v,
        price: 1,
      })),
    }));
    const { store } = await start(products);
    for (const product of products)
      await configure(
        product.id,
        product.title,
        product.variants.length,
        Object.fromEntries(
          product.variants.map((variant) => [
            variant.id,
            {
              metal: "gold",
              purity: 9,
              weight: 4.38,
              making: 10000,
              diamondPrice: 33728,
            },
          ]),
        ),
      );
    assert.equal(await setups.countReady(SHOP), 10434);
    await update({ rates: { ...DISHI, gold9: 4791 } });
    const began = Date.now();
    const job = await run(store);
    console.log(
      `  10,434 variants: ${((Date.now() - began) / 1000).toFixed(1)}s of our own work, ${store.count("LivePrices")} reads, ${store.count("UpdateVariantPrices")} writes`,
    );
    assert.equal(job.result.changed, 10434);
    assert.ok(
      [...store.variants.values()].every(
        (variant) => variant.price === "101468.00",
      ),
    );
  },
);

const DIA = {
  shop: SHOP,
  code: "DIA-1",
  title: "DIA-1",
  type: "diamond",
  kind: "natural-diamond",
  slabs: [{ from: 0.01, to: 2, price: 1000 }],
};
const GOLD_RING = { metal: "gold", purity: 18, weight: 5.23 };
const ringSetups = async () =>
  Object.fromEntries(
    (await db.variantSetup.findMany({ where: { shop: SHOP } })).map((r) => [
      r.variantId.split("/").pop(),
      r,
    ]),
  );

test("applying stones to a product sets every variant and keeps other details", async () => {
  const { gql } = await start();
  await configure(1, "Aria Ring", 3, { 11: GOLD_RING });
  await db.stone.create({ data: DIA });
  const result = await stoneAssign.applyStonesToProduct({
    shop: SHOP,
    gql,
    productId: "1",
    rows: [{ code: "DIA-1", weight: "0.5", count: "1" }],
    start: false,
  });
  assert.deepEqual(result, { ok: true, changed: 3 });
  const rows = await ringSetups();
  for (const id of ["11", "12", "13"])
    assert.deepEqual(rows[id].setup.stones, [
      { code: "DIA-1", weight: 0.5, count: 1 },
    ]);
  assert.equal(rows[11].setup.metal, "gold");
  assert.equal(rows[11].setup.weight, 5.23);
  assert.equal(rows[12].ready, false);
  assert.equal(rows[13].ready, false);
  const status = await db.productStatus.findFirst({ where: { shop: SHOP } });
  assert.equal(status.configured, 1);
  const queued = await db.job.findMany({
    where: { shop: SHOP, type: "update", status: "queued" },
  });
  assert.equal(queued.length, 1);
  assert.deepEqual(queued[0].params.productIds, ["gid://shopify/Product/1"]);
});

test("applying no stone rows clears stones only", async () => {
  const { gql } = await start();
  await configure(1, "Aria Ring", 3, { 11: GOLD_RING });
  await db.stone.create({ data: DIA });
  const apply = (rows) =>
    stoneAssign.applyStonesToProduct({
      shop: SHOP,
      gql,
      productId: "1",
      rows,
      start: false,
    });
  await apply([{ code: "DIA-1", weight: 0.5, count: 1 }]);
  await apply([]);
  const rows = await ringSetups();
  for (const id of ["11", "12", "13"])
    assert.deepEqual(rows[id].setup.stones, []);
  assert.equal(rows[11].ready, true);
});

test("a stone that no longer exists is refused", async () => {
  const { gql } = await start();
  const result = await stoneAssign.applyStonesToProduct({
    shop: SHOP,
    gql,
    productId: "1",
    rows: [{ code: "GONE", weight: 1, count: 1 }],
    start: false,
  });
  assert.equal(result.errors.stones, 'There is no stone called "GONE"');
  assert.equal(await db.variantSetup.count({ where: { shop: SHOP } }), 0);
});

test("saving one variant's stones leaves the others alone", async () => {
  const { gql } = await start();
  await configure(1, "Aria Ring", 3, { 11: GOLD_RING });
  await db.stone.create({ data: DIA });
  const result = await stoneAssign.saveVariantStones({
    shop: SHOP,
    gql,
    productId: "1",
    changes: [
      {
        variantId: "gid://shopify/ProductVariant/12",
        rows: [{ code: "DIA-1", weight: 1, count: 2 }],
      },
      { variantId: "gid://shopify/ProductVariant/99", rows: [] },
    ],
    start: false,
  });
  assert.deepEqual(result, { ok: true, changed: 1 });
  const rows = await ringSetups();
  assert.deepEqual(rows[12].setup.stones, [
    { code: "DIA-1", weight: 1, count: 2 },
  ]);
  assert.deepEqual(rows[11].setup.stones, []);
  assert.equal(rows[13], undefined);
});

const stoneState = async () =>
  (
    await db.stone.findMany({ where: { shop: SHOP }, orderBy: { code: "asc" } })
  ).map((row) => {
    const rest = { ...row };
    delete rest.id;
    delete rest.updatedAt;
    return rest;
  });

test("stones round-trip through the sheet", async () => {
  await db.stone.create({
    data: {
      ...DIA,
      shape: "Round",
      color: "G",
      clarity: "VS1",
      cut: "Excellent",
      slabs: [
        { from: 0.01, to: 0.2, price: 1000 },
        { from: 0.2, to: 0.5, price: 2000 },
      ],
    },
  });
  await db.stone.create({
    data: {
      shop: SHOP,
      code: "OLD-1",
      title: "Old ruby",
      type: "gemstone",
      kind: "",
      clarity: "Eye clean",
      slabs: [{ from: 0, to: 1, price: 500 }],
    },
  });
  const before = await stoneState();
  const saved = Object.fromEntries(
    (await db.stone.findMany({ where: { shop: SHOP } })).map((s) => [
      s.code,
      s,
    ]),
  );
  const buffer = await stoneSheet.stoneWorkbook(Object.values(saved));
  const { stones, problems } = await stoneSheet.readStoneSheet(buffer, {
    fileName: "stones.xlsx",
    saved,
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(await stoneSheet.importStones({ shop: SHOP, stones }), {
    added: 0,
    updated: 2,
  });
  assert.deepEqual(await stoneState(), before);
});

const STONE_HEAD =
  "Stone ID,Name,Stone type,Main or side,Number of stones,Shape,Colour,Clarity,Cut,From ct,To ct,Price per ct,Carat weight (each)\n";

test("importing replaces an existing stone's ranges and adds new stones", async () => {
  await db.stone.create({ data: DIA });
  const csv = Buffer.from(
    STONE_HEAD +
      "DIA-1,,Natural diamond,Main,,,,,,0,0.5,10\n" +
      "DIA-1,,,,,,,,,0.5,1,20\n" +
      "NEW-1,New one,Moissanite,Main,,Round,,,,0,1,5,0.5\n",
  );
  const result = await stoneSheet.importStoneSheet({
    shop: SHOP,
    buffer: csv,
    fileName: "x.csv",
    commit: true,
  });
  assert.deepEqual(result.preview, {
    add: ["NEW-1"],
    update: ["DIA-1"],
    problems: [],
  });
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  const rows = Object.fromEntries((await stoneState()).map((s) => [s.code, s]));
  assert.deepEqual(rows["DIA-1"].slabs, [
    { from: 0, to: 0.5, price: 10 },
    { from: 0.5, to: 1, price: 20 },
  ]);
  assert.equal(rows["NEW-1"].title, "New one");
  assert.equal(rows["NEW-1"].type, "moissanite");
});

test("a sheet with any problem saves nothing", async () => {
  await db.stone.create({ data: DIA });
  const before = await stoneState();
  const csv = Buffer.from(
    STONE_HEAD +
      "DIA-1,,Natural diamond,Main,,,,,,0,0.5,10\n" +
      "NEW-1,,,Main,,,,,,0,1,5,0.5\n",
  );
  const result = await stoneSheet.importStoneSheet({
    shop: SHOP,
    buffer: csv,
    fileName: "x.csv",
    commit: true,
  });
  assert.equal(result.preview.problems.length, 1);
  assert.equal(result.added, undefined);
  assert.equal(await db.stone.count({ where: { shop: SHOP } }), 1);
  assert.deepEqual(await stoneState(), before);
});

test("the stone template has an example and the allowed values", async () => {
  const buffer = await stoneSheet.stoneWorkbook([], { template: true });
  const { stones, problems } = await stoneSheet.readStoneSheet(buffer, {
    fileName: "t.xlsx",
    saved: {},
  });
  assert.deepEqual(problems, []);
  assert.equal(stones[0].code, "RD-G-VS1");
  assert.equal(stones[0].slabs.length, 2);
});

test("sheet grades match without regard to case and names are capped", async () => {
  const long = "N".repeat(100);
  const csv = Buffer.from(
    STONE_HEAD +
      `CASE-1,${long},natural diamond,main,,round,g,vs1,excellent,0,1,5,0.5\n`,
  );
  const { stones, problems } = await stoneSheet.readStoneSheet(csv, {
    fileName: "x.csv",
    saved: {},
  });
  assert.deepEqual(problems, []);
  assert.equal(stones[0].shape, "Round");
  assert.equal(stones[0].color, "G");
  assert.equal(stones[0].clarity, "VS1");
  assert.equal(stones[0].cut, "Excellent");
  assert.equal(stones[0].title.length, 80);
});

test("a sheet without detail columns keeps an existing stone's details", async () => {
  await db.stone.create({
    data: {
      ...DIA,
      placement: "side",
      stoneCount: 12,
      shape: "Round",
      color: "G",
      clarity: "VS1",
      cut: "Excellent",
    },
  });
  const csv = Buffer.from(
    "Stone ID,From ct,To ct,Price per ct\nDIA-1,0,0.5,10\n",
  );
  const result = await stoneSheet.importStoneSheet({
    shop: SHOP,
    buffer: csv,
    fileName: "x.csv",
    commit: true,
  });
  assert.deepEqual(result.preview.problems, []);
  const [row] = await stoneState();
  assert.deepEqual(row.slabs, [{ from: 0, to: 0.5, price: 10 }]);
  assert.equal(row.placement, "side");
  assert.equal(row.stoneCount, 12);
  assert.equal(row.shape, "Round");
  assert.equal(row.color, "G");
  assert.equal(row.clarity, "VS1");
  assert.equal(row.cut, "Excellent");
});

test("a stone's weight is saved from the sheet and must fit a range", async () => {
  const csv = (weight) =>
    Buffer.from(
      STONE_HEAD + `W-1,,Natural diamond,Main,,,,,,0.1,0.5,10,${weight}\n`,
    );
  const good = await stoneSheet.readStoneSheet(csv("0.3"), {
    fileName: "x.csv",
    saved: {},
  });
  assert.deepEqual(good.problems, []);
  assert.equal(good.stones[0].weight, 0.3);
  const outside = await stoneSheet.readStoneSheet(csv("2"), {
    fileName: "x.csv",
    saved: {},
  });
  assert.match(
    outside.problems[0].message,
    /None of the weight ranges covers 2 ct/,
  );
  const missing = await stoneSheet.readStoneSheet(csv(""), {
    fileName: "x.csv",
    saved: {},
  });
  // The weight is optional
  assert.deepEqual(missing.problems, []);
  assert.equal(missing.stones[0].weight, null);
});

test("a stone row without a weight uses the stone's own weight and count", async () => {
  await db.stone.create({
    data: {
      ...DIA,
      code: "SIDE-1",
      placement: "side",
      stoneCount: 24,
      weight: 0.01,
    },
  });
  await db.stone.create({ data: { ...DIA, weight: 0.4 } });
  const stones = await setups.stonesByCode(SHOP);
  const { setup, errors } = parseSetup(
    { stones: [{ code: "DIA-1" }, { code: "SIDE-1", weight: "", count: "" }] },
    { stones },
  );
  assert.deepEqual(errors, {});
  assert.deepEqual(setup.stones, [
    { code: "DIA-1", weight: 0.4, count: 1 },
    { code: "SIDE-1", weight: 0.01, count: 24 },
  ]);
});

test("the overview counts products with a stone on any variant", async () => {
  const add = (variantId, productId, stones) =>
    db.variantSetup.create({
      data: { shop: SHOP, variantId, productId, setup: { stones } },
    });
  const stone = [{ code: "RD-1", weight: 0.1, count: 1 }];
  await add("v1", "p1", stone);
  await add("v2", "p1", []);
  await add("v3", "p2", []);
  await add("v4", "p3", stone);
  await add("v5", "p3", stone);
  await db.variantSetup.create({
    data: {
      shop: "other.myshopify.com",
      variantId: "v9",
      productId: "p9",
      setup: { stones: stone },
    },
  });
  assert.equal(await stoneAssign.countProductsWithStones(SHOP), 2);
  await db.variantSetup.deleteMany({ where: { shop: "other.myshopify.com" } });
});
