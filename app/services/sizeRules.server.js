import db from "../db.server.js";

const toRule = ({ option, start, step, smaller, fromStart }) => ({
  option,
  start,
  step,
  smaller,
  fromStart: Boolean(fromStart),
});

// Size rules for a store, keyed by product ID. Limit to `productIds` if given.
export async function sizeRulesFor(shop, productIds) {
  const rows = await db.sizeRule.findMany({
    where: { shop, ...(productIds ? { productId: { in: productIds } } : {}) },
  });
  return new Map(rows.map((row) => [row.productId, toRule(row)]));
}

export async function getSizeRule(shop, productId) {
  const row = await db.sizeRule.findUnique({
    where: { shop_productId: { shop, productId } },
  });
  return row ? toRule(row) : null;
}

// Saves a product's rule, or removes it when `rule` is null.
export async function saveSizeRule({ shop, productId, rule }) {
  if (!rule) {
    await db.sizeRule.deleteMany({ where: { shop, productId } });
    return;
  }
  await db.sizeRule.upsert({
    where: { shop_productId: { shop, productId } },
    create: { shop, productId, ...toRule(rule) },
    update: toRule(rule),
  });
}
