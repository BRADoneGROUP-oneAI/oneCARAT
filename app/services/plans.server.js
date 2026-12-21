import "../env.server.js";
import db from "../db.server.js";
import { PLANS, planForHandle } from "../lib/plans.js";

const CACHE_MINUTES = 5;
const GRACE_DAYS = 3;

// The billing switch. While it is false, every store gets every feature and is
// never sent to the plan page, even if the four settings below are present.
// Turn it on only after the Basic, Standard and Growth plans are published in
// the Partner Dashboard, then redeploy.
export const BILLING_ON = true;

// Plans are sold through Shopify App Pricing. Billing also needs these four
// values; without them every store gets all features so the app can be tested.
const config = () => ({
  token: process.env.SHOPIFY_PARTNER_API_ACCESS_TOKEN,
  orgId: process.env.SHOPIFY_PARTNER_ORG_ID,
  appGid: process.env.SHOPIFY_APP_GID,
  appHandle: process.env.SHOPIFY_APP_HANDLE,
});

export function billingIsLive() {
  return BILLING_ON && Object.values(config()).every(Boolean);
}

export function planPageUrl(shop) {
  const store = shop.replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${store}/charges/${config().appHandle}/pricing_plans`;
}

// The store's plan, or null when it has not chosen one.
export async function getPlan(shopRow) {
  if (!billingIsLive()) return PLANS.growth;

  const age = Date.now() - (shopRow.planCheckedAt?.getTime() ?? 0);
  const saved = planForHandle(shopRow.plan);
  if (saved && age < CACHE_MINUTES * 60 * 1000) return saved;

  let plan;
  try {
    plan = await fetchPlan(shopRow.shopGid);
  } catch (error) {
    // Do not lock a paying store out because of a short outage.
    if (saved && age < GRACE_DAYS * 86400 * 1000) return saved;
    throw error;
  }
  await db.shop.update({
    where: { shop: shopRow.shop },
    data: { plan: plan?.id ?? null, planCheckedAt: new Date() },
  });
  return plan;
}

async function fetchPlan(shopGid) {
  const { token, orgId, appGid } = config();
  const response = await fetch(
    `https://partners.shopify.com/${orgId}/api/2026-07/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": token,
      },
      body: JSON.stringify({
        query: `query StorePlan($appId: ID!, $shopId: ID!) {
          activeSubscription(appId: $appId, shopId: $shopId) {
            items { handle }
          }
        }`,
        variables: { appId: appGid, shopId: shopGid },
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.errors)
    throw new Error(`Could not check the store's plan (${response.status})`);

  const plans = (body.data.activeSubscription?.items ?? [])
    .map((item) => planForHandle(item.handle))
    .filter(Boolean);
  // If a subscription ever carries more than one plan, use the largest.
  return plans.sort((a, b) => b.variants - a.variants)[0] ?? null;
}
