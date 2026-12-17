import { authenticate } from "../shopify.server.js";
import { createGql } from "./gql.server.js";
import { getPlan, planPageUrl } from "./plans.server.js";
import { loadShop } from "./shop.server.js";

// Every admin page starts here. The store always comes from Shopify's signed
// session, never from the request's own data.
export async function appContext(request) {
  const { admin, session, redirect } = await authenticate.admin(request);
  const gql = createGql(admin);
  const shop = await loadShop({ shop: session.shop, gql });
  const plan = await getPlan(shop);
  if (!plan) throw redirect(planPageUrl(session.shop), { target: "_top" });
  return { shop, plan, gql, redirect };
}
