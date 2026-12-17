import { boundary } from "@shopify/shopify-app-react-router/server";
import { appContext } from "../services/context.server";

export const loader = async ({ request }) => {
  await appContext(request);
  return null;
};

const PAGES = [
  ["general", "General", "Gold purities, rounding, tax and compare-at prices"],
  [
    "rates",
    "Metal rates",
    "Where live rates come from, your markup and lowest rates",
  ],
  ["formula", "Price formula", "How charges add up, and your default charges"],
  [
    "automation",
    "Automatic updates",
    "Turn on and choose how often prices update",
  ],
  ["import", "Excel and CSV import and export", "Set up many variants at once"],
  [
    "storefront",
    "Online store",
    "Price breakup and metal price bar for your theme",
  ],
  [
    "history",
    "Update history",
    "Past updates, the rates used and anything to fix",
  ],
  ["plan", "Plan and usage", "Your plan and how many variants you have set up"],
];

export default function Settings() {
  return (
    <s-page heading="Settings">
      <s-section padding="none" accessibilityLabel="Settings">
        {PAGES.map(([path, title, description], index) => (
          <s-box key={path}>
            {index ? <s-divider /> : null}
            <s-clickable href={`/app/settings/${path}`} padding="base">
              <s-grid
                gridTemplateColumns="1fr auto"
                gap="base"
                alignItems="center"
              >
                <s-stack gap="none">
                  <s-text type="strong">{title}</s-text>
                  <s-text color="subdued">{description}</s-text>
                </s-stack>
                <s-icon type="chevron-right" />
              </s-grid>
            </s-clickable>
          </s-box>
        ))}
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
