import { isDeepStrictEqual } from "node:util";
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
        breakup: metafield(namespace: "$app", key: "price_breakup") {
          value
        }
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

const DELETE_BREAKUPS = `#graphql
  mutation DeletePriceBreakups($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      userErrors { field message }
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
  let failure;
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length && !failure) {
        try {
          await work(queue.shift());
        } catch (error) {
          failure ??= error;
        }
      }
    }),
  );
  // Let in-flight writes settle before releasing the store's job lock.
  if (failure) throw failure;
}

const breakupValue = (current) => current?.breakup?.value ?? null;
const compareChanged = (change) =>
  !sameMoney(change.oldCompareAt, change.newCompareAt);
function sameBreakup(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  try {
    return isDeepStrictEqual(JSON.parse(a), JSON.parse(b));
  } catch {
    return false;
  }
}
function matchesChange(current, change, side) {
  return (
    Boolean(current) &&
    sameMoney(current.price, change[`${side}Price`]) &&
    (!compareChanged(change) ||
      sameMoney(current.compareAtPrice, change[`${side}CompareAt`])) &&
    (!change.manageBreakup ||
      sameBreakup(breakupValue(current), change[`${side}Breakup`]))
  );
}

async function deleteBreakups(gql, changes) {
  if (!changes.length) return;
  const { metafieldsDelete } = await gql(DELETE_BREAKUPS, {
    metafields: changes.map((change) => ({
      ownerId: change.variantId,
      namespace: "$app",
      key: "price_breakup",
    })),
  });
  if (metafieldsDelete.userErrors.length)
    throw new Error(
      "Shopify could not remove the price breakup. Retry undo to finish restoring it.",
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
async function preparePriceUpdate({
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
    if (
      !priceChanged &&
      (!breakup || sameBreakup(breakup, breakupValue(current)))
    ) {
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

  const changes = updates.map(
    ({ row, current, result, breakup, priceChanged }) => ({
      jobId: job.id,
      shop: shop.shop,
      productId: row.productId,
      variantId: row.variantId,
      oldPrice: current.price,
      newPrice: money(result.price),
      oldCompareAt: current.compareAtPrice,
      newCompareAt: settings.manageCompareAt
        ? result.compareAtPrice && money(result.compareAtPrice)
        : current.compareAtPrice,
      oldBreakup: breakupValue(current),
      newBreakup: breakup ?? breakupValue(current),
      manageBreakup: Boolean(breakup),
      priceChanged,
      status: "pending",
    }),
  );
  const execution = {
    version: 1,
    currency: shop.currency,
    wholeStore,
    previousRates: shop.currentRates,
    previousRatesUpdatedAt: shop.ratesUpdatedAt?.toISOString() ?? null,
    appliedAt: new Date().toISOString(),
    counts,
    issues,
  };
  // Freeze targets, rates and the original baseline atomically before any write.
  await db.$transaction([
    ...chunk(changes, 500).map((data) => db.priceChange.createMany({ data })),
    db.job.update({
      where: { id: job.id },
      data: { rates, params: { ...params, execution } },
    }),
  ]);
  return { execution };
}

function journalResult(execution, changes) {
  const counts = { ...execution.counts };
  const issues = [...execution.issues];
  for (const change of changes) {
    if (change.status === "applied") {
      if (change.priceChanged) counts.changed += 1;
      else counts.unchanged += 1;
    } else {
      counts.failed += 1;
      if (issues.length < MAX_ISSUES)
        issues.push({
          productId: change.productId,
          variantId: change.variantId,
          problem:
            change.problem ??
            "The update was interrupted. Check this variant before trying again.",
        });
    }
  }
  return {
    ...counts,
    issues,
    wholeStore: execution.wholeStore,
    previousRates: execution.previousRates,
    previousRatesUpdatedAt: execution.previousRatesUpdatedAt,
    ratesCommitted: false,
    partial: counts.failed > 0 || counts.notPriced > 0,
  };
}

export async function runPriceUpdate(args) {
  let { job, shop, gql, progress } = args;
  if (!job.params?.execution) {
    const prepared = await preparePriceUpdate(args);
    if (!prepared.execution) return prepared;
    job = await db.job.findUniqueOrThrow({ where: { id: job.id } });
  } else if (await checkCurrency({ shop, gql })) {
    return {
      status: "review",
      message:
        "The store currency changed. Review your rates before updating prices.",
    };
  }
  const execution = job.params.execution;
  if (execution.currency !== shop.currency)
    return {
      status: "review",
      message:
        "This update was prepared in another currency. Start a new update after checking your rates.",
    };

  const changes = await db.priceChange.findMany({
    where: { jobId: job.id, shop: shop.shop },
  });
  const pending = changes.filter((change) => change.status === "pending");
  const live = await readLivePrices(
    gql,
    pending.map((change) => change.variantId),
  );
  const writable = [];
  for (const change of pending) {
    const current = live.get(change.variantId);
    if (matchesChange(current, change, "new")) {
      await db.priceChange.update({
        where: { id: change.id },
        data: { status: "applied" },
      });
      change.status = "applied";
    } else if (matchesChange(current, change, "old")) writable.push(change);
    else {
      change.status = "conflict";
      change.problem =
        "Left alone because this variant changed after the update was prepared.";
      await db.priceChange.update({
        where: { id: change.id },
        data: { status: change.status, problem: change.problem },
      });
    }
  }
  let done = changes.length - writable.length;
  await progress({ total: changes.length, progress: done });
  const batches = [...groupBy(writable, "productId").values()].flatMap(
    (items) => chunk(items, WRITE_BATCH),
  );
  await inParallel(batches, PARALLEL_WRITES, async (batch) => {
    // Unknown transport outcomes stay pending, so a restart can reconcile them.
    const failed = await writePrices(
      gql,
      batch[0].productId,
      batch.map((change) => ({
        id: change.variantId,
        price: change.newPrice,
        ...(compareChanged(change)
          ? { compareAtPrice: change.newCompareAt }
          : {}),
        ...(change.manageBreakup
          ? {
              metafields: [
                {
                  namespace: "$app",
                  key: "price_breakup",
                  type: "json",
                  value: change.newBreakup,
                },
              ],
            }
          : {}),
      })),
    );
    await db.$transaction(
      batch.map((change) => {
        change.status = failed.has(change.variantId) ? "failed" : "applied";
        change.problem = failed.get(change.variantId) ?? null;
        return db.priceChange.update({
          where: { id: change.id },
          data: { status: change.status, problem: change.problem },
        });
      }),
    );
    done += batch.length;
    await progress({ progress: done });
  });
  const applied = changes.filter((change) => change.status === "applied");
  await db.$transaction(
    applied.map((change) =>
      db.variantSetup.updateMany({
        where: { shop: shop.shop, variantId: change.variantId },
        data: { lastBreakup: change.newBreakup },
      }),
    ),
  );

  const result = journalResult(execution, changes);
  await progress({ result });
  let message = summary(result);
  if (execution.wholeStore && !result.partial) {
    await publishRates({
      gql,
      shop,
      rates: job.rates,
      updatedAt: execution.appliedAt,
    });
    result.ratesCommitted = true;
    await db.$transaction([
      db.shop.update({
        where: { shop: shop.shop },
        data: {
          currentRates: job.rates,
          ratesUpdatedAt: new Date(execution.appliedAt),
          pausedReason: null,
        },
      }),
      db.job.update({ where: { id: job.id }, data: { result } }),
    ]);
  } else if (result.partial) {
    if (execution.wholeStore && result.changed > 0)
      await publishRates({ gql, shop, rates: {} });
    message +=
      ". Some prices could not be updated. Saved metal rates were not changed.";
    await db.shop.update({
      where: { shop: shop.shop },
      data: {
        pausedReason:
          "Some prices could not be updated. Check the update history, then run a complete update before resuming automation.",
      },
    });
  }
  return {
    status:
      result.partial && !result.changed && !result.unchanged
        ? "failed"
        : "done",
    message,
    result,
    rates: job.rates,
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
export async function publishRates({
  gql,
  shop,
  rates,
  updatedAt = new Date().toISOString(),
}) {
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
          updatedAt,
          rates: keys.map((key) => ({
            key,
            label: rateKeyLabel(key),
            rate: rates[key],
          })),
        }),
      },
    ],
  });
  if (metafieldsSet.userErrors.length)
    throw new Error(
      "Shopify could not publish the metal price bar. Product prices may already have changed; check history before retrying.",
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
        where: {
          jobId: source.id,
          shop: shop.shop,
          status: { in: ["applied", "pending"] },
        },
      })
    : [];
  if (!changes.length || source.result?.undone)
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
  let undoIds = job.params.undoIds;
  if (!undoIds) {
    undoIds = changes
      .filter(
        (change) =>
          !change.restored &&
          (change.undoStarted ||
            matchesChange(live.get(change.variantId), change, "new")),
      )
      .map((change) => change.id);
    // Remember eligibility before sending, including across deletion retries.
    await db.job.update({
      where: { id: job.id },
      data: { params: { ...job.params, undoIds } },
    });
  }
  const eligible = new Set(undoIds);
  const restorable = changes.filter((change) => {
    if (change.restored || !eligible.has(change.id)) return false;
    const current = live.get(change.variantId);
    // A prior attempt may have restored prices before breakup deletion failed.
    return (
      current &&
      [change.oldPrice, change.newPrice].some((value) =>
        sameMoney(current.price, value),
      ) &&
      (!compareChanged(change) ||
        [change.oldCompareAt, change.newCompareAt].some((value) =>
          sameMoney(current.compareAtPrice, value),
        )) &&
      (!change.manageBreakup ||
        [change.oldBreakup, change.newBreakup].some((value) =>
          sameBreakup(breakupValue(current), value),
        ))
    );
  });
  let restored = changes.filter((change) => change.restored).length;
  let failedCount = 0;
  const batches = [...groupBy(restorable, "productId").values()].flatMap(
    (items) => chunk(items, WRITE_BATCH),
  );
  await inParallel(batches, PARALLEL_WRITES, async (batch) => {
    await db.priceChange.updateMany({
      where: { id: { in: batch.map((change) => change.id) } },
      data: { undoStarted: true },
    });
    const failed = await writePrices(
      gql,
      batch[0].productId,
      batch.map((change) => ({
        id: change.variantId,
        price: change.oldPrice,
        ...(sameMoney(change.oldCompareAt, change.newCompareAt)
          ? {}
          : { compareAtPrice: change.oldCompareAt }),
        ...((change.manageBreakup || change.oldBreakup) && change.oldBreakup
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
    const saved = batch.filter((change) => !failed.has(change.variantId));
    // Null means the metafield did not exist before the update.
    await deleteBreakups(
      gql,
      saved.filter((change) => change.manageBreakup && !change.oldBreakup),
    );
    await db.$transaction(
      saved.flatMap((change) => [
        db.variantSetup.updateMany({
          where: { shop: shop.shop, variantId: change.variantId },
          data: { lastBreakup: change.oldBreakup },
        }),
        db.priceChange.update({
          where: { id: change.id },
          data: { restored: true },
        }),
      ]),
    );
    for (const change of saved) change.restored = true;
    failedCount += failed.size;
    restored += saved.length;
    await advance(batch.length);
  });

  const left = changes.length - restored - failedCount;
  const committedRates =
    source.result?.ratesCommitted ??
    Object.hasOwn(source.result ?? {}, "previousRates");
  const previousRates = source.result?.previousRates ?? {};
  // A partly restored store has no single applied rate; hide the global bar.
  const restoredRates = failedCount || left ? {} : previousRates;
  const resetRates = committedRates && restored > 0;
  if (resetRates) await publishRates({ gql, shop, rates: restoredRates });
  await db.$transaction([
    db.shop.update({
      where: { shop: shop.shop },
      data: {
        ...(resetRates
          ? {
              currentRates: restoredRates,
              ratesUpdatedAt:
                Object.keys(restoredRates).length &&
                source.result?.previousRatesUpdatedAt
                  ? new Date(source.result.previousRatesUpdatedAt)
                  : null,
            }
          : {}),
        // Otherwise the next automatic update would undo the undo
        ...(shop.autoEnabled
          ? {
              pausedReason:
                "You undid the last update, so automatic updates are on hold until you resume them.",
            }
          : {}),
      },
    }),
    db.job.update({
      where: { id: source.id },
      data: { result: { ...source.result, undone: failedCount === 0 } },
    }),
  ]);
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
    rates: resetRates ? restoredRates : null,
  };
}
