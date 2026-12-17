import { redirect } from "react-router";

// The app has no front page of its own: merchants open it from the Shopify
// admin, so anything that lands here goes to the dashboard. Shopify's own
// details in the address (shop, host) are passed along so sign-in still works.
export const loader = async ({ request }) => {
  const { search } = new URL(request.url);
  throw redirect(`/app${search}`);
};
