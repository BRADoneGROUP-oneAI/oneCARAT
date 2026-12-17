import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }

  // Stop automatic updates. Pricing details stay until Shopify sends
  // shop/redact, so a quick reinstall does not lose them.
  await db.shop.updateMany({
    where: { shop },
    data: { uninstalledAt: new Date(), autoEnabled: false, nextRunAt: null },
  });

  return new Response();
};
