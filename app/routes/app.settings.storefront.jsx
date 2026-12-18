import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SettingsPage } from "../components/settings-page";
import { Fields, SaveForm, on } from "../components/ui";
import { activeRateKeys, rateKeyLabel } from "../lib/metals";
import { appContext } from "../services/context.server";
import { publishRates } from "../services/priceUpdate.server";
import { saveSettings } from "../services/shop.server";

const MAX_BAR_RATES = 6;

export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  // eslint-disable-next-line no-undef
  const key = process.env.SHOPIFY_API_KEY;
  const editor = `https://${shop.shop}/admin/themes/current/editor`;
  return {
    settings: shop.settings,
    hasBreakup: plan.breakup,
    keys: activeRateKeys(shop.settings),
    links: {
      breakup: `${editor}?template=product&addAppBlockId=${key}/price-breakup&target=mainSection`,
      bar: `${editor}?addAppBlockId=${key}/metal-price-bar&target=newAppsSection`,
    },
  };
};

export const action = async ({ request }) => {
  const { shop, gql } = await appContext(request);
  const form = await request.formData();
  const priceBarKeys = activeRateKeys(shop.settings).filter((key) =>
    form.has(`bar.${key}`),
  );
  if (priceBarKeys.length > MAX_BAR_RATES)
    return { problem: `Choose up to ${MAX_BAR_RATES} rates for the bar.` };

  const settings = await saveSettings(shop, {
    priceBarKeys,
    breakup: {
      showRate: form.has("showRate"),
      showMarkup: form.has("showMarkup"),
      makingLabel: form.get("makingLabel"),
      taxLabel: form.get("taxLabel"),
    },
  });
  if (shop.currentRates.gold24 > 0)
    await publishRates({
      gql,
      shop: { ...shop, settings },
      rates: shop.currentRates,
    });
  return {
    ok: true,
    toast: "Saved. Breakup changes show after the next price update.",
  };
};

export default function Storefront() {
  const { settings, hasBreakup, keys, links } = useLoaderData();
  const { breakup } = settings;
  return (
    <SettingsPage heading="Online store">
      <s-section heading="Add to your theme">
        <s-stack gap="base">
          <s-text color="subdued">
            These open your theme editor. Place the block where you like, then
            save the theme.
          </s-text>
          <s-stack direction="inline" gap="small-200">
            <s-button
              href={links.breakup}
              target="_blank"
              disabled={on(!hasBreakup)}
            >
              Add price breakup
            </s-button>
            <s-button href={links.bar} target="_blank">
              Add metal price bar
            </s-button>
          </s-stack>
          {hasBreakup ? null : (
            <s-text color="subdued">
              The price breakup is not included in your plan.
            </s-text>
          )}
        </s-stack>
      </s-section>
      <SaveForm>
        <s-section heading="Price breakup">
          <s-stack gap="base">
            <s-checkbox
              label="Show the metal rate per gram"
              name="showRate"
              checked={on(breakup.showRate)}
            />
            <s-checkbox
              label="Show shipping, other charges and markup on their own line"
              name="showMarkup"
              checked={on(breakup.showMarkup)}
              details="When this is off, they are included in making charges"
            />
            <Fields>
              <s-text-field
                label="Name for making charges"
                name="makingLabel"
                value={breakup.makingLabel}
                maxLength={40}
              />
              <s-text-field
                label="Name for tax"
                name="taxLabel"
                value={breakup.taxLabel}
                maxLength={40}
              />
            </Fields>
          </s-stack>
        </s-section>
        <s-section heading="Metal price bar">
          <s-stack gap="base">
            <s-text color="subdued">
              Choose up to {MAX_BAR_RATES} rates to show.
            </s-text>
            <Fields>
              {keys.map((key) => (
                <s-checkbox
                  key={key}
                  label={rateKeyLabel(key)}
                  name={`bar.${key}`}
                  checked={on(settings.priceBarKeys.includes(key))}
                />
              ))}
            </Fields>
          </s-stack>
        </s-section>
      </SaveForm>
    </SettingsPage>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
