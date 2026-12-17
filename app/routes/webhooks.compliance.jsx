import { authenticate } from "../shopify.server";
import { deleteShopData } from "../services/shop.server";

// Privacy requests Shopify requires every public app to answer.
// authenticate.webhook replies 401 when the request is not really from Shopify.
export const action = async ({ request }) => {
  const { topic, shop } = await authenticate.webhook(request);

  // The app never stores customer or order data, so customers/data_request and
  // customers/redact have nothing to return or delete.
  if (topic === "SHOP_REDACT") await deleteShopData(shop);

  return new Response();
};
