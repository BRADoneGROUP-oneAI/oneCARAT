import { authenticate } from "../shopify.server";
import db from "../db.server";
import { productGid } from "../services/catalog.server";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  const productId = productGid(payload.id);

  await db.$transaction([
    db.variantSetup.deleteMany({ where: { shop, productId } }),
    db.productStatus.deleteMany({ where: { shop, productId } }),
    db.sizeRule.deleteMany({ where: { shop, productId } }),
  ]);

  return new Response();
};
