import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SettingsPage } from "../components/settings-page";
import { PLANS, planPoints } from "../lib/plans";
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
            <PlanCost plan={plan} />
          </s-text>
          <PlanPoints plan={plan} />
          {link ? (
            <s-stack direction="inline">
              <s-button href={link} target="_top">
                Change plan
              </s-button>
            </s-stack>
          ) : null}
        </s-stack>
      </s-section>
      <s-section heading="All plans">
        <s-stack gap="large">
          <s-text color="subdued">
            Every plan includes every feature. Plans differ only in how many
            variants they cover and the support you get.
          </s-text>
          {Object.values(PLANS).map((each) => (
            <s-stack key={each.id} gap="small">
              <s-heading>
                {each.label}
                {each.id === plan.id ? " (your plan)" : ""}
              </s-heading>
              <s-text color="subdued">
                <PlanCost plan={each} />
              </s-text>
              <PlanPoints plan={each} />
            </s-stack>
          ))}
        </s-stack>
      </s-section>
    </SettingsPage>
  );
}

function PlanCost({ plan }) {
  return (
    <>
      USD {plan.monthly} a month, or USD {plan.yearly} a year (USD{" "}
      {plan.yearlyPerMonth.toFixed(2)} a month)
    </>
  );
}

function PlanPoints({ plan }) {
  return (
    <s-unordered-list>
      {planPoints(plan).map((point) => (
        <s-list-item key={point}>{point}</s-list-item>
      ))}
    </s-unordered-list>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
