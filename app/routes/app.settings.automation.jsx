import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { SettingsPage } from "../components/settings-page";
import { SaveForm, Select, on } from "../components/ui";
import { MAX_AUTOMATIC_MOVE_PERCENT, MAX_RATE_AGE_HOURS } from "../lib/rates";
import { INTERVALS } from "../lib/settings";
import { appContext } from "../services/context.server";
import { formatDate } from "../services/shop.server";

export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  return {
    allowed: plan.automation,
    enabled: shop.autoEnabled,
    interval: shop.intervalMinutes,
    next: formatDate(shop.nextRunAt, shop.timezone),
    paused: shop.pausedReason,
    hasUpdated: Boolean(shop.ratesUpdatedAt),
  };
};

export const action = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const form = await request.formData();
  const enabled = form.has("enabled");
  const interval = Number(form.get("interval"));
  if (!INTERVALS.some((option) => option.minutes === interval))
    return { problem: "Choose how often prices should update." };
  if (enabled && !plan.automation)
    return { problem: "Automatic updates are not included in your plan." };
  if (enabled && !shop.ratesUpdatedAt)
    return {
      problem:
        "Update prices once from the dashboard first and check they look right.",
    };

  await db.shop.update({
    where: { shop: shop.shop },
    data: {
      autoEnabled: enabled,
      intervalMinutes: interval,
      nextRunAt: enabled ? new Date(Date.now() + interval * 60 * 1000) : null,
      ...(enabled ? {} : { pausedReason: null }),
    },
  });
  return {
    ok: true,
    toast: enabled ? "Automatic updates are on" : "Automatic updates are off",
  };
};

export default function Automation() {
  const { allowed, enabled, interval, next, paused, hasUpdated } =
    useLoaderData();
  return (
    <SettingsPage heading="Automatic updates">
      {!allowed ? (
        <s-banner tone="info" heading="Not included in your plan">
          You can still update prices yourself from the dashboard.
        </s-banner>
      ) : null}
      {allowed && !hasUpdated ? (
        <s-banner tone="info" heading="Update prices once first">
          Use the dashboard to update prices and check they look right. Then you
          can turn this on.
        </s-banner>
      ) : null}
      {enabled && paused ? (
        <s-banner tone="warning" heading="Automatic updates are on hold">
          {paused}
          <s-button slot="secondary-actions" href="/app/dashboard">
            Go to the dashboard
          </s-button>
        </s-banner>
      ) : null}
      <SaveForm>
        <s-section heading="Schedule">
          <s-stack gap="base">
            <s-switch
              label="Update prices automatically"
              name="enabled"
              checked={on(enabled)}
              disabled={on(!enabled && (!allowed || !hasUpdated))}
              details={enabled && !paused ? `Next update: ${next}` : undefined}
            />
            <Select label="How often" name="interval" value={String(interval)}>
              {INTERVALS.map((option) => (
                <s-option key={option.minutes} value={String(option.minutes)}>
                  {option.label}
                </s-option>
              ))}
            </Select>
          </s-stack>
        </s-section>
        <s-section heading="Built-in safety checks">
          <s-unordered-list>
            <s-list-item>
              A rate you chose to keep on the dashboard is never replaced.
            </s-list-item>
            <s-list-item>
              If a rate moves more than {MAX_AUTOMATIC_MOVE_PERCENT}% between
              updates, prices wait until you check it.
            </s-list-item>
            <s-list-item>
              If live rates are missing or over {MAX_RATE_AGE_HOURS} hours old,
              prices stay as they are and the next update tries again.
            </s-list-item>
          </s-unordered-list>
        </s-section>
      </SaveForm>
    </SettingsPage>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
