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
  const share = Math.min(100, (used / plan.variants) * 100);
  return (
    <SettingsPage heading="Plan and usage">
      {link ? null : (
        <s-banner tone="info" heading="Test mode">
          Billing is not connected yet, so every feature is on.
        </s-banner>
      )}
      <s-section heading="Your plan">
        <s-stack gap="base">
          <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
            <s-stack gap="small-300">
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-heading>{plan.label}</s-heading>
                <s-badge tone="success">Active</s-badge>
              </s-stack>
              <s-text color="subdued">
                USD {plan.monthly} a month, or USD {plan.yearly} a year.{" "}
                {plan.support}.
              </s-text>
            </s-stack>
            {link ? (
              <s-button href={link} target="_top">
                Change plan
              </s-button>
            ) : null}
          </s-grid>
          <s-stack gap="small-300">
            <s-grid gridTemplateColumns="1fr auto" gap="base">
              <s-text type="strong">Variants set up</s-text>
              <s-text>
                {formatCount(used)} of {formatCount(plan.variants)}
              </s-text>
            </s-grid>
            <UsageBar share={share} />
            <s-text color="subdued">
              {share >= 90
                ? "You are close to your plan's limit. Move to a bigger plan to set up more variants."
                : `${formatCount(plan.variants - used)} variants left on this plan.`}
            </s-text>
          </s-stack>
        </s-stack>
      </s-section>
      <s-section heading="Compare plans">
        <s-stack gap="base">
          <s-text color="subdued">
            Every plan includes every feature. Plans differ only in how many
            variants they cover and the support you get.
          </s-text>
          {/* Three cards side by side when there is room, else stacked. */}
          <s-query-container>
            <s-grid
              gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr 1fr, 1fr"
              gap="base"
            >
              {Object.values(PLANS).map((each) => (
                <PlanCard
                  key={each.id}
                  plan={each}
                  current={each.id === plan.id}
                  link={link}
                />
              ))}
            </s-grid>
          </s-query-container>
        </s-stack>
      </s-section>
    </SettingsPage>
  );
}

function UsageBar({ share }) {
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(share)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Share of plan used"
      style={{
        height: 8,
        borderRadius: 999,
        background: "rgba(255, 255, 255, 0.12)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: `${share}%`,
          minWidth: share > 0 ? 8 : 0,
          height: "100%",
          borderRadius: 999,
          background: share >= 90 ? "#ff6b6b" : "#87bc25",
        }}
      />
    </div>
  );
}

function PlanCard({ plan, current, link }) {
  return (
    <s-box
      border={current ? "large-100 strong" : "base"}
      borderRadius="large"
      padding="base"
    >
      <s-stack gap="base">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-heading>{plan.label}</s-heading>
          {current ? <s-badge tone="success">Your plan</s-badge> : null}
        </s-stack>
        <s-stack gap="none">
          <s-text type="strong">USD {plan.monthly} / month</s-text>
          <s-text color="subdued">
            or USD {plan.yearly} / year (USD {plan.yearlyPerMonth.toFixed(2)} a
            month)
          </s-text>
        </s-stack>
        <s-divider />
        <s-stack gap="small-200">
          {planPoints(plan).map((point) => (
            <s-grid
              key={point}
              gridTemplateColumns="auto 1fr"
              gap="small-200"
              alignItems="start"
            >
              <s-icon type="check" tone="success" />
              <s-text>{point}</s-text>
            </s-grid>
          ))}
        </s-stack>
        {link && !current ? (
          <s-button href={link} target="_top">
            Choose {plan.label}
          </s-button>
        ) : null}
      </s-stack>
    </s-box>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
