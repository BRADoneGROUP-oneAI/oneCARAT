import db from "../db.server.js";
import { emptySetup, parseSetup } from "../lib/setup.js";
import { sameStones } from "../lib/stoneAssign.js";
import { getProduct } from "./catalog.server.js";
import { enqueueJob } from "./jobs.server.js";
import { saveSetups, stonesByCode } from "./setups.server.js";

// Puts `rows` on the listed variants of a product, keeping every other
// detail, then queues a price update. `pick` returns the rows for a variant
// or undefined to leave it alone.
async function assign({ shop, gql, productId, pick, rowSets, start = true }) {
  const stones = await stonesByCode(shop);
  const parsed = new Map();
  for (const [key, rows] of rowSets) {
    const { setup, errors } = parseSetup({ stones: rows }, { stones });
    if (errors.stones) return { errors: { stones: errors.stones } };
    parsed.set(key, setup.stones);
  }
  const product = await getProduct({ gql, shop, id: productId });
  if (!product) return { errors: { stones: "That product was not found" } };

  const items = [];
  let changed = 0;
  for (const variant of product.variants) {
    const key = pick(variant);
    if (key === undefined) continue;
    const stones = parsed.get(key);
    if (!sameStones(variant.setup?.stones, stones)) changed++;
    items.push({
      variantId: variant.id,
      variantTitle: variant.title,
      sku: variant.sku,
      setup: { ...(variant.setup ?? emptySetup()), stones },
    });
  }
  if (items.length) {
    await saveSetups({
      shop,
      product: {
        id: product.id,
        title: product.title,
        variants: product.variants.length,
      },
      items,
    });
    await enqueueJob({
      shop,
      type: "update",
      params: { productIds: [product.id] },
      start,
    });
  }
  return { ok: true, changed };
}

// Every variant of the product gets the same stones. `productId` is the
// numeric id.
export function applyStonesToProduct({ shop, gql, productId, rows, start }) {
  return assign({
    shop,
    gql,
    productId,
    start,
    rowSets: [["all", rows]],
    pick: () => "all",
  });
}

// Only the listed variants change. `changes` is [{ variantId (gid), rows }].
export function saveVariantStones({ shop, gql, productId, changes, start }) {
  const byVariant = new Map(changes.map((c) => [c.variantId, c.rows]));
  return assign({
    shop,
    gql,
    productId,
    start,
    rowSets: [...byVariant],
    pick: (variant) => (byVariant.has(variant.id) ? variant.id : undefined),
  });
}

// How many products have a stone on at least one variant.
export async function countProductsWithStones(shop) {
  const [row] = await db.$queryRaw`
    SELECT COUNT(DISTINCT "productId")::int AS count
    FROM "VariantSetup"
    WHERE shop = ${shop}
      AND jsonb_typeof(setup->'stones') = 'array'
      AND jsonb_array_length(setup->'stones') > 0`;
  return row?.count ?? 0;
}
