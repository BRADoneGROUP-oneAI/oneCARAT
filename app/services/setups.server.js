import db from "../db.server.js";
import { isReady } from "../lib/setup.js";

export async function stonesByCode(shop) {
  const stones = await db.stone.findMany({
    where: { shop },
    orderBy: { code: "asc" },
  });
  return Object.fromEntries(stones.map((stone) => [stone.code, stone]));
}

export function countReady(shop) {
  return db.variantSetup.count({ where: { shop, ready: true } });
}

// Saves pricing details for variants of one product and refreshes the
// product's status. `items` is [{ variantId, variantTitle, sku, setup }].
export async function saveSetups({ shop, product, items }) {
  await db.$transaction([
    ...items.map(({ variantId, variantTitle = "", sku = "", setup }) => {
      const data = {
        productId: product.id,
        variantTitle,
        sku: sku ?? "",
        setup,
        ready: isReady(setup),
      };
      return db.variantSetup.upsert({
        where: { shop_variantId: { shop, variantId } },
        create: { shop, variantId, ...data },
        update: data,
      });
    }),
  ]);
  await refreshProductStatus({ shop, product });
}

export async function removeSetups({ shop, product, variantIds }) {
  await db.variantSetup.deleteMany({
    where: { shop, productId: product.id, variantId: { in: variantIds } },
  });
  await refreshProductStatus({ shop, product });
}

// `product` is { id, title, variants } where `variants` is the total count.
export async function refreshProductStatus({ shop, product }) {
  const configured = await db.variantSetup.count({
    where: { shop, productId: product.id, ready: true },
  });
  if (configured === 0) {
    await db.productStatus.deleteMany({
      where: { shop, productId: product.id },
    });
    return;
  }
  const data = {
    title: product.title,
    variants: Math.max(product.variants, configured),
    configured,
  };
  await db.productStatus.upsert({
    where: { shop_productId: { shop, productId: product.id } },
    create: { shop, productId: product.id, ...data },
    update: data,
  });
}

// Forgets variants that were deleted in Shopify.
export async function forgetVariants({ shop, variantIds }) {
  const rows = await db.variantSetup.findMany({
    where: { shop, variantId: { in: variantIds } },
    select: { productId: true },
    distinct: ["productId"],
  });
  await db.variantSetup.deleteMany({
    where: { shop, variantId: { in: variantIds } },
  });
  for (const { productId } of rows) {
    const status = await db.productStatus.findUnique({
      where: { shop_productId: { shop, productId } },
    });
    if (!status) continue;
    const configured = await db.variantSetup.count({
      where: { shop, productId, ready: true },
    });
    await refreshProductStatus({
      shop,
      product: {
        id: productId,
        title: status.title,
        variants: Math.max(
          configured,
          status.variants - (status.configured - configured),
        ),
      },
    });
  }
}
