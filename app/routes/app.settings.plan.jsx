import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SettingsPage } from "../components/settings-page";
import { PLAN_FEATURES } from "../lib/plans";
import { appContext } from "../services/context.server";
import { billingIsLive, planPageUrl } from "../services/plans.server";
import { countReady } from "../services/setups.server";
import { formatCount } from "../lib/numbers";

export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const live = billingIsLive();
  return {
    plan,
    used: await countReady(shop.shop),
    link: live ? planPageUrl(shop.shop) : null,
  };
};

export default function Plan() {
  const { plan, used, link } = useLoaderData();
  return (
    <SettingsPage heading="Plan and usage">
      {link ? null : (
        <s-banner tone="info" heading="Test mode">
          Billing is not connected yet, so every feature is on.
        </s-banner>
      )}
      <s-section heading={`${plan.label} plan`}>
        <s-stack gap="base">
          <s-text>
            {formatCount(used)} of {formatCount(plan.variants)} variants set up
          </s-text>
          <s-text color="subdued">
            USD {plan.monthly} a month, or USD {plan.yearlyPerMonth.toFixed(2)}{" "}
            a month billed yearly (USD {plan.yearly.toFixed(2)} a year).{" "}
            {plan.support}.
          </s-text>
          <s-unordered-list>
            {PLAN_FEATURES.map(([feature, label]) => (
              <s-list-item key={feature}>
                {label}: {plan[feature] ? "included" : "not included"}
              </s-list-item>
            ))}
          </s-unordered-list>
          {link ? (
            <s-stack direction="inline">
              <s-button href={link} target="_top">
                Change plan
              </s-button>
            </s-stack>
          ) : null}
        </s-stack>
      </s-section>
    </SettingsPage>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
