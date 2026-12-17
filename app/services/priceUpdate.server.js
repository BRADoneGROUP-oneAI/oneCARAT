import db from "../db.server.js";
import { activeRateKeys, rateKeyLabel } from "../lib/metals.js";
import { settingsForPlan } from "../lib/plans.js";
import { plural } from "../lib/numbers.js";
import { calculatePrice } from "../lib/pricing.js";
import { automaticUpdateProblem, resolveRates } from "../lib/rates.js";
import { sizeChargeFor, startingVariant } from "../lib/sizing.js";
import { checkCurrency } from "./shop.server.js";
import { forgetVariants, stonesByCode } from "./setups.server.js";
import { sizeRulesFor } from "./sizeRules.server.js";

const READ_BATCH = 250; // Shopify's limit for looking up items by ID
const WRITE_BATCH = 100;
const PARALLEL_WRITES = 4;
const MAX_ISSUES = 100;

const LIVE_PRICES = `#graphql
  query LivePrices($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        price
        compareAtPrice
        selectedOptions {
          name
          value
        }
      }
    }
  }`;

const UPDATE_PRICES = `#graphql
  mutation UpdateVariantPrices($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants, allowPartialUpdates: true) {
      productVariants {
        id
        price
        compareAtPrice
      }
      userErrors {
        field
        message
        code
      }
    }
  }`;

const APP_INSTALLATION = `#graphql
  query AppInstallation {
    currentAppInstallation {
      id
    }
  }`;

const SAVE_RATES = `#graphql
  mutation SaveShopRates($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
      }
      userErrors {
        field
        message
      }
    }
  }`;

const chunk = (items, size) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

const groupBy = (items, key) => {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item[key])) groups.set(item[key], []);
    groups.get(item[key]).push(item);
  }
  return groups;
};

const money = (value) => Number(value).toFixed(2);
const sameMoney = (a, b) =>
  a === null || a === undefined || b === null || b === undefined
    ? (a ?? null) === (b ?? null)
    : Math.abs(Number(a) - Number(b)) < 0.005;

async function inParallel(items, limit, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length) await work(queue.shift());
    }),
  );
}

async function readLivePrices(gql, variantIds, onBatch) {
  const live = new Map();
  for (const ids of chunk(variantIds, READ_BATCH)) {
    const { nodes } = await gql(LIVE_PRICES, { ids });
    for (const node of nodes) if (node?.id) live.set(node.id, node);
    await onBatch?.(ids.length);
  }
  return live;
}

// Sends one batch for one product. Returns a map of variant ID to error text
// for anything Shopify refused.
async function writePrices(gql, productId, variants) {
  const { productVariantsBulkUpdate: result } = await gql(UPDATE_PRICES, {
    productId,
    variants,
  });
  const failed = new Map();
  for (const error of result.userErrors) {
    const index = Number(error.field?.[1]);
    if (error.field?.[0] === "variants" && variants[index])
      failed.set(variants[index].id, error.message);
    else for (const variant of variants) failed.set(variant.id, error.message);
  }
  return failed;
}

const metalsUsed = (rows) =>
  new Set(
    rows.flatMap(({ setup }) => [
      setup.metal,
      ...(setup.extraMetals ?? []).map((part) => part.metal),
    ]),
  );

// Updates prices for the whole store, or only `job.params.productIds`.
//
// Returns { status, message, result }. Status is "done", "skipped" (nothing
// changed, try again next time) or "review" (a person has to look first).
export async function runPriceUpdate({
  job,
  shop,
  gql,
  plan,
  progress,
  getSnapshot,
}) {
  const { settings } = shop;
  const params = job.params ?? {};
  const wholeStore = !params.productIds;

  const newCurrency = await checkCurrency({ shop, gql });
  if (newCurrency) {
    return {
      status: "review",
      message: `Your store currency is now ${newCurrency}. Check your rates and prices on the dashboard before updating.`,
    };
  }

  const rows = await db.variantSetup.findMany({
    where: {
      shop: shop.shop,
      ready: true,
      ...(wholeStore ? {} : { productId: { in: params.productIds } }),
    },
    orderBy: [{ productId: "asc" }, { variantId: "asc" }],
  });
  const readyCount = wholeStore
    ? rows.length
    : await db.variantSetup.count({ where: { shop: shop.shop, ready: true } });
  if (readyCount > plan.variants) {
    return {
      status: "review",
      message: `The ${plan.label} plan covers ${plan.variants.toLocaleString("en-IN")} variants and you have ${readyCount.toLocaleString("en-IN")} set up. Change plan or remove some to keep updating.`,
    };
  }

  // Choose the rates
  // One product uses the store's saved rates. Before the first store-wide
  // update there are none yet, so it uses live rates, with the same checks.
  let rates = job.rates;
  if (!rates && !wholeStore && shop.currentRates.gold24 > 0)
    rates = shop.currentRates;
  if (!rates) {
    let snapshot;
    try {
      snapshot = await getSnapshot({
        maxAgeMinutes: Math.max(25, shop.intervalMinutes - 5),
      });
    } catch (error) {
      return {
        status: "skipped",
        message: `${error.message} Prices were left as they are.`,
      };
    }
    const resolved = resolveRates({
      snapshot,
      settings: settingsForPlan(settings, plan),
      currency: shop.currency,
    });
    const problem = automaticUpdateProblem({
      snapshot,
      resolved,
      previous: shop.currentRates,
      metalsInUse: metalsUsed(rows),
      settings,
      acceptMove: Boolean(params.acceptMove),
    });
    if (problem) {
      return {
        status: problem.review ? "review" : "skipped",
        message: problem.message,
        rates: resolved.rates,
      };
    }
    rates = resolved.rates;
  }

  const stones = await stonesByCode(shop.shop);
  const sizeRules = await sizeRulesFor(
    shop.shop,
    wholeStore ? undefined : params.productIds,
  );
  const counts = {
    changed: 0,
    unchanged: 0,
    failed: 0,
    notPriced: 0,
    removed: 0,
  };
  const issues = [];
  const report = (row, problem) => {
    if (issues.length < MAX_ISSUES)
      issues.push({
        productId: row.productId,
        variantId: row.variantId,
        title: row.variantTitle,
        problem,
      });
  };

  await progress({ total: rows.length * 2, progress: 0 });
  let done = 0;
  const advance = (amount) => {
    done += amount;
    return progress({ progress: done });
  };

  // Read what Shopify has now, so only real changes are sent and undo is exact
  const live = await readLivePrices(
    gql,
    rows.map((row) => row.variantId),
    advance,
  );
  const gone = rows.filter((row) => !live.has(row.variantId));
  // Clean up deleted variants, unless so many vanished that something is wrong
  if (gone.length && gone.length <= Math.max(5, rows.length / 2)) {
    await forgetVariants({
      shop: shop.shop,
      variantIds: gone.map((row) => row.variantId),
    });
    counts.removed = gone.length;
  } else if (gone.length) {
    counts.failed += gone.length;
    report(gone[0], `Shopify could not find ${gone.length} variants`);
  }

  const updates = [];
  // Set-up variants of each product, for rules that price every size from
  // the starting size's details
  const byId = new Map(rows.map((row) => [row.variantId, row]));
  const siblings = groupBy(
    rows
      .filter((row) => live.has(row.variantId))
      .map((row) => ({
        id: row.variantId,
        productId: row.productId,
        selectedOptions: live.get(row.variantId).selectedOptions,
      })),
    "productId",
  );

  for (const row of rows) {
    const current = live.get(row.variantId);
    if (!current) continue;
    const rule = sizeRules.get(row.productId);
    const size = sizeChargeFor(rule, current.selectedOptions);
    const from = startingVariant(
      rule,
      { id: row.variantId, selectedOptions: current.selectedOptions },
      siblings.get(row.productId) ?? [],
    );
    const problem = size.problem ?? from.problem;
    const result = problem
      ? { ok: false, problem }
      : calculatePrice(byId.get(from.id).setup, {
          rates,
          settings,
          stones,
          sizeCharge: size.amount,
        });
    if (!result.ok) {
      counts.notPriced += 1;
      report(row, result.problem);
      continue;
    }
    const breakup = plan.breakup ? JSON.stringify(result.breakup) : null;
    const priceChanged =
      !sameMoney(current.price, result.price) ||
      (settings.manageCompareAt &&
        !sameMoney(current.compareAtPrice, result.compareAtPrice));
    if (!priceChanged && (!breakup || breakup === row.lastBreakup)) {
      counts.unchanged += 1;
      continue;
    }
    updates.push({
      row,
      current,
      result,
      breakup,
      priceChanged,
      productId: row.productId,
    });
  }
  done = rows.length * 2 - updates.length;
  await advance(0);

  const batches = [...groupBy(updates, "productId").values()].flatMap((items) =>
    chunk(items, WRITE_BATCH),
  );
  await inParallel(batches, PARALLEL_WRITES, async (batch) => {
    const { productId } = batch[0];
    // Saved before sending, so a crash part-way can still be undone
    const changes = batch
      .filter((item) => item.priceChanged)
      .map(({ row, current, result }) => ({
        jobId: job.id,
        shop: shop.shop,
        productId,
        variantId: row.variantId,
        oldPrice: current.price,
        newPrice: money(result.price),
        oldCompareAt: current.compareAtPrice,
        newCompareAt: settings.manageCompareAt
          ? result.compareAtPrice && money(result.compareAtPrice)
          : current.compareAtPrice,
        oldBreakup: row.lastBreakup,
      }));
    if (changes.length) await db.priceChange.createMany({ data: changes });

    let failed;
    try {
      failed = await writePrices(
        gql,
        productId,
        batch.map(({ row, result, breakup }) => ({
          id: row.variantId,
          price: money(result.price),
          ...(settings.manageCompareAt
            ? {
                compareAtPrice:
                  result.compareAtPrice && money(result.compareAtPrice),
              }
            : {}),
          ...(breakup
            ? {
                metafields: [
                  {
                    namespace: "$app",
                    key: "price_breakup",
                    type: "json",
                    value: breakup,
                  },
                ],
              }
            : {}),
        })),
      );
    } catch (error) {
      if (error instanceof Response) throw error;
      console.error(`Price update failed for ${productId}`, error);
      failed = new Map(
        batch.map(({ row }) => [
          row.variantId,
          "Shopify did not accept the update",
        ]),
      );
    }

    if (failed.size) {
      await db.priceChange.deleteMany({
        where: { jobId: job.id, variantId: { in: [...failed.keys()] } },
      });
    }
    const saved = batch.filter(({ row }) => !failed.has(row.variantId));
    await db.$transaction(
      saved.map(({ row, breakup }) =>
        db.variantSetup.updateMany({
          where: { shop: shop.shop, variantId: row.variantId },
          data: { lastBreakup: breakup },
        }),
      ),
    );
    for (const { row } of batch)
      if (failed.has(row.variantId)) report(row, failed.get(row.variantId));
    counts.failed += failed.size;
    for (const item of saved)
      if (item.priceChanged) counts.changed += 1;
      else counts.unchanged += 1;
    await advance(batch.length);
  });

  const result = { ...counts, issues, wholeStore };
  if (wholeStore) {
    result.previousRates = shop.currentRates;
    await db.shop.update({
      where: { shop: shop.shop },
      data: {
        currentRates: rates,
        ratesUpdatedAt: new Date(),
        pausedReason: null,
      },
    });
    await publishRates({ gql, shop, rates });
  }
  return {
    status:
      counts.failed && !counts.changed && !counts.unchanged ? "failed" : "done",
    message: summary(counts),
    result,
    rates,
  };
}

function summary({ changed, unchanged, failed, notPriced, removed }) {
  return [
    `${plural(changed, "price")} changed`,
    unchanged && `${unchanged.toLocaleString("en-IN")} already right`,
    notPriced && `${notPriced.toLocaleString("en-IN")} could not be worked out`,
    failed && `${failed.toLocaleString("en-IN")} refused by Shopify`,
    removed && `${plural(removed, "deleted variant")} cleaned up`,
  ]
    .filter(Boolean)
    .join(", ");
}

// Saves the rates where the metal price bar on the storefront can read them.
export async function publishRates({ gql, shop, rates }) {
  const keys = activeRateKeys(shop.settings).filter(
    (key) => shop.settings.priceBarKeys.includes(key) && rates[key] > 0,
  );
  const { currentAppInstallation } = await gql(APP_INSTALLATION);
  const { metafieldsSet } = await gql(SAVE_RATES, {
    metafields: [
      {
        ownerId: currentAppInstallation.id,
        namespace: "rates",
        key: "current",
        type: "json",
        value: JSON.stringify({
          currency: shop.currency,
          updatedAt: new Date().toISOString(),
          rates: keys.map((key) => ({
            key,
            label: rateKeyLabel(key),
            rate: rates[key],
          })),
        }),
      },
    ],
  });
  // The bar is a nice-to-have: prices are already right, so only log it.
  if (metafieldsSet.userErrors.length)
    console.error(
      "Could not save rates for the price bar",
      metafieldsSet.userErrors,
    );
}

// Puts back the prices from before an update. Variants whose price has been
// changed since then are left alone.
export async function runUndo({ job, shop, gql, progress }) {
  const source = await db.job.findFirst({
    where: { id: job.params.jobId, shop: shop.shop, type: "update" },
  });
  const changes = source
    ? await db.priceChange.findMany({
        where: { jobId: source.id, shop: shop.shop },
      })
    : [];
  if (!changes.length)
    return {
      status: "failed",
      message: "There are no saved prices to go back to.",
    };

  await progress({ total: changes.length * 2, progress: 0 });
  let done = 0;
  const advance = (amount) => {
    done += amount;
    return progress({ progress: done });
  };
  const live = await readLivePrices(
    gql,
    changes.map((change) => change.variantId),
    advance,
  );
  const restorable = changes.filter((change) =>
    sameMoney(live.get(change.variantId)?.price, change.newPrice),
  );
  let restored = 0;
  let failedCount = 0;
  const batches = [...groupBy(restorable, "productId").values()].flatMap(
    (items) => chunk(items, WRITE_BATCH),
  );
  await inParallel(batches, PARALLEL_WRITES, async (batch) => {
    const failed = await writePrices(
      gql,
      batch[0].productId,
      batch.map((change) => ({
        id: change.variantId,
        price: change.oldPrice,
        ...(sameMoney(change.oldCompareAt, change.newCompareAt)
          ? {}
          : { compareAtPrice: change.oldCompareAt }),
        ...(change.oldBreakup
          ? {
              metafields: [
                {
                  namespace: "$app",
                  key: "price_breakup",
                  type: "json",
                  value: change.oldBreakup,
                },
              ],
            }
          : {}),
      })),
    );
    failedCount += failed.size;
    restored += batch.length - failed.size;
    await db.$transaction(
      batch
        .filter((change) => !failed.has(change.variantId))
        .map((change) =>
          db.variantSetup.updateMany({
            where: { shop: shop.shop, variantId: change.variantId },
            data: { lastBreakup: change.oldBreakup },
          }),
        ),
    );
    await advance(batch.length);
  });

  const previousRates = source.result?.previousRates;
  const hasRates = previousRates && Object.keys(previousRates).length > 0;
  await db.shop.update({
    where: { shop: shop.shop },
    data: {
      ...(hasRates ? { currentRates: previousRates } : {}),
      // Otherwise the next automatic update would undo the undo
      ...(shop.autoEnabled
        ? {
            pausedReason:
              "You undid the last update, so automatic updates are on hold until you resume them.",
          }
        : {}),
    },
  });
  await db.job.update({
    where: { id: source.id },
    data: { result: { ...source.result, undone: true } },
  });
  if (hasRates) await publishRates({ gql, shop, rates: previousRates });

  const left = changes.length - restorable.length;
  return {
    status: failedCount && !restored ? "failed" : "done",
    message: [
      `${plural(restored, "price")} put back`,
      left &&
        `${left.toLocaleString("en-IN")} left alone because they changed since`,
      failedCount &&
        `${failedCount.toLocaleString("en-IN")} refused by Shopify`,
    ]
      .filter(Boolean)
      .join(", "),
    result: { changed: restored, failed: failedCount, left, wholeStore: true },
    rates: hasRates ? previousRates : null,
  };
}
