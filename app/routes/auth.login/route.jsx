import { useEffect } from "react";
import { useLoaderData } from "react-router";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { login } from "../../shopify.server";

// Shopify's sign-in sends people here when it can't tell which store they
// are from. There is no form to type a shop domain: the app is opened from
// the Shopify admin. With a shop in the address, sign-in carries on as usual.
export const loader = async ({ request }) => {
  const shop = new URL(request.url).searchParams.get("shop");
  if (shop) await login(request); // redirects to Shopify when the shop is valid

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function Auth() {
  const { apiKey } = useLoaderData();

  // Inside the Shopify admin, App Bridge knows the store: go to the dashboard.
  useEffect(() => {
    if (window.top === window.self) return;
    const config = window.shopify?.config;
    if (!config?.shop) return;
    const params = new URLSearchParams({ shop: config.shop });
    if (config.host) params.set("host", config.host);
    window.location.replace(`/app?${params}`);
  }, []);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-page>
        <s-section heading="Open this app from your Shopify admin">
          <s-paragraph>
            Go to your Shopify admin, then Apps, and choose this app.
          </s-paragraph>
        </s-section>
      </s-page>
    </AppProvider>
  );
}
