import { useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { RatesForm } from "../components/rates-form";
import {
  DownloadButton,
  RunningJob,
  on,
  usePolling,
  useToast,
} from "../components/ui";
import { activeRateKeys, stoneSummary } from "../lib/metals";
import { plural, toNumber, formatCount } from "../lib/numbers";
import { nextPlan, settingsForPlan } from "../lib/plans";
import { parseTypedRates, resolveRates, withPurities } from "../lib/rates";
import { countVariants } from "../services/catalog.server";
import { appContext } from "../services/context.server";
import { enqueueJob, undoableJob } from "../services/jobs.server";
import { activeJob, recentJobs } from "../services/jobView.server";
import {
  RateError,
  getSnapshot,
  latestSnapshot,
} from "../services/rates.server";
import { countReady } from "../services/setups.server";
import { formatDate, saveSettings } from "../services/shop.server";

export const loader = async ({ request }) => {
  const { shop, plan, gql } = await appContext(request);

  let snapshot = await latestSnapshot();
  let rateProblem = null;
  if (!snapshot) {
    try {
      snapshot = await getSnapshot();
    } catch (error) {
      if (!(error instanceof RateError)) throw error;
      rateProblem = error.message;
    }
  }
  const live = snapshot
    ? resolveRates({
        snapshot,
        settings: settingsForPlan(shop.settings, plan),
        currency: shop.currency,
      })
    : { rates: {}, missing: [] };

  const [job, [last], undo, ready, total, stones] = await Promise.all([
    activeJob(shop, ["update", "undo"]),
    recentJobs(shop, ["update", "undo"], 1),
    undoableJob(shop.shop),
    countReady(shop.shop),
    countVariants(gql),
    plan.stones
      ? db.stone.findMany({
          where: { shop: shop.shop },
          orderBy: { code: "asc" },
        })
      : [],
  ]);

  return {
    currency: shop.currency,
    settings: shop.settings,
    keys: activeRateKeys(shop.settings),
    // While an update runs, keep showing the rates it was started with
    current: job?.rates ?? shop.currentRates,
    live: live.rates,
    missing: live.missing,
    liveAt: snapshot ? formatDate(snapshot.ratesAt, shop.timezone) : null,
    rateProblem,
    ratesUpdatedAt: formatDate(shop.ratesUpdatedAt, shop.timezone),
    auto: {
      enabled: shop.autoEnabled && plan.automation,
      paused: shop.pausedReason,
      next: formatDate(shop.nextRunAt, shop.timezone),
    },
    job,
    last,
    undo: undo && { id: undo.id, changed: undo.result.changed },
    ready,
    total,
    plan: {
      label: plan.label,
      variants: plan.variants,
      next: nextPlan(plan)?.label ?? null,
    },
    hasStones: plan.stones,
    hasSheets: plan.spreadsheet,
    stones: stones.map((stone) => ({
      id: stone.id,
      code: stone.code,
      title: stone.title,
      details: stoneSummary(stone),
      ranges: stone.slabs.length,
    })),
  };
};

export const action = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const form = await request.formData();

  switch (form.get("intent")) {
    case "live": {
      try {
        const snapshot = await getSnapshot({ maxAgeMinutes: 30 });
        // Show the market rate for every metal, even ones that are kept
        const { rates, missing } = resolveRates({
          snapshot,
          settings: {
            ...settingsForPlan(shop.settings, plan),
            lockedRates: {},
          },
          currency: shop.currency,
        });
        return {
          fill: rates,
          missing,
          stamp: Date.now(),
          toast: "Live rates loaded",
        };
      } catch (error) {
        if (!(error instanceof RateError)) throw error;
        return { problem: error.message };
      }
    }

    case "update": {
      const typed = Object.fromEntries(
        activeRateKeys(shop.settings).map((key) => [
          key,
          toNumber(form.get(`rate.${key}`)),
        ]),
      );
      const { rates, errors } = parseTypedRates(typed, shop.settings);
      if (Object.keys(errors).length) return { errors };

      const lockedRates = Object.fromEntries(
        Object.entries(rates).filter(([key]) => form.get(`lock.${key}`)),
      );
      const settings = await saveSettings(shop, { lockedRates });
      await enqueueJob({
        shop: shop.shop,
        type: "update",
        // Fills in any purity left blank, without changing what was typed
        rates: { ...withPurities(rates, settings), ...rates },
      });
      return { ok: true, toast: "Update started" };
    }

    case "undo": {
      const job = await undoableJob(shop.shop);
      if (!job || job.id !== form.get("jobId"))
        return { problem: "That update can no longer be undone." };
      await enqueueJob({
        shop: shop.shop,
        type: "undo",
        params: { jobId: job.id },
      });
      return { ok: true, toast: "Putting prices back" };
    }

    case "resume": {
      await db.shop.update({
        where: { shop: shop.shop },
        data: {
          pausedReason: null,
          nextRunAt: new Date(Date.now() + shop.intervalMinutes * 60 * 1000),
        },
      });
      await enqueueJob({
        shop: shop.shop,
        type: "update",
        trigger: "auto",
        params: { acceptMove: true },
      });
      return { ok: true, toast: "Automatic updates are running again" };
    }

    default:
      return { problem: "Unknown action" };
  }
};

export default function Dashboard() {
  const data = useLoaderData();
  const { job, last, auto } = data;
  const updater = useFetcher();
  const actions = useFetcher();
  usePolling(Boolean(job));
  useToast(updater);
  useToast(actions);
  const problem = actions.data?.problem ?? updater.data?.problem;

  return (
    <s-page heading="Dashboard">
      {problem ? (
        <s-banner tone="critical" heading="That didn't work">
          {problem}
        </s-banner>
      ) : null}
      {data.rateProblem ? (
        <s-banner tone="warning" heading="Live rates are not available">
          {data.rateProblem} You can still type your own rates.
        </s-banner>
      ) : null}
      <RunningJob job={job} />
      {auto.enabled && auto.paused ? (
        <s-banner tone="warning" heading="Automatic updates are on hold">
          {auto.paused}
          <s-button
            slot="secondary-actions"
            loading={on(actions.state !== "idle")}
            onClick={() =>
              actions.submit({ intent: "resume" }, { method: "post" })
            }
          >
            Use live rates and resume
          </s-button>
        </s-banner>
      ) : null}
      {!job && last ? (
        <LastUpdate
          key={last.id}
          last={last}
          undo={data.undo}
          actions={actions}
        />
      ) : null}
      <SetupProgress ready={data.ready} total={data.total} />

      <RatesForm
        key={`${data.ratesUpdatedAt}-${actions.data?.stamp ?? 0}`}
        data={data}
        updater={updater}
        actions={actions}
      />
      {data.hasStones ? (
        <StonePrices stones={data.stones} sheets={data.hasSheets} />
      ) : null}

      <PlanSummary plan={data.plan} ready={data.ready} />
      <s-section slot="aside" heading="Automatic updates">
        <s-stack gap="base">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            {!auto.enabled ? <s-badge>Off</s-badge> : null}
            {auto.enabled && auto.paused ? (
              <s-badge tone="warning">On hold</s-badge>
            ) : null}
            {auto.enabled && !auto.paused ? (
              <>
                <s-badge tone="success">On</s-badge>
                <s-text color="subdued">Next: {auto.next}</s-text>
              </>
            ) : null}
          </s-stack>
          <s-link href="/app/settings/automation">
            Change automatic updates
          </s-link>
        </s-stack>
      </s-section>
      <s-section slot="aside" heading="Variants">
        <s-stack gap="small-200">
          <s-text>
            {formatCount(data.ready)} of {formatCount(data.total)} set up
          </s-text>
          <s-link href="/app/settings/import">
            Set up in bulk with Excel or CSV
          </s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}

// The store's plan and how much of it is used, with a way to a bigger plan.
function PlanSummary({ plan, ready }) {
  const nearLimit = ready >= plan.variants * 0.9;
  return (
    <s-section slot="aside" heading="Your plan">
      <s-stack gap="base">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text type="strong">{plan.label}</s-text>
          <s-badge tone="success">Current</s-badge>
        </s-stack>
        <s-text color="subdued">
          {formatCount(ready)} of {formatCount(plan.variants)} variants used
        </s-text>
        {nearLimit && plan.next ? (
          <s-text tone="warning">
            You are close to your limit. Upgrade to set up more variants.
          </s-text>
        ) : null}
        <s-stack direction="inline">
          <s-button
            variant={plan.next ? "primary" : "secondary"}
            href="/app/settings/plan"
          >
            {plan.next ? `Upgrade to ${plan.next}` : "View plans"}
          </s-button>
        </s-stack>
      </s-stack>
    </s-section>
  );
}

function SetupProgress({ ready, total }) {
  if (ready === 0) {
    return (
      <s-banner tone="info" heading="Set up your first product">
        Add the metal, purity and weight for a product, then update prices here.
        <s-button slot="secondary-actions" href="/app/products">
          Choose a product
        </s-button>
      </s-banner>
    );
  }
  const missing = total - ready;
  if (missing <= 0) return null;
  return (
    <s-banner
      tone="warning"
      data-brand="setup-gap"
      heading={`${plural(missing, "variant")} not set up`}
    >
      Their prices will not follow the metal rate.
      <s-button slot="secondary-actions" href="/app/products?state=partial">
        Partly set up products
      </s-button>
      <s-button slot="secondary-actions" href="/app/products?state=missing">
        Products not set up
      </s-button>
    </s-banner>
  );
}

function LastUpdate({ last, undo, actions }) {
  const [asking, setAsking] = useState(false);
  const hasIssues = last.result?.issues?.length > 0;
  const heading = {
    done: last.type === "undo" ? "Prices were put back" : "Prices updated",
    failed: "The last update failed",
    review: "The last update needs you",
    skipped: "The last update was skipped",
  }[last.status];
  const tone = {
    done: hasIssues ? "warning" : "success",
    failed: "critical",
    review: "warning",
    skipped: "info",
  }[last.status];
  const canUndo = Boolean(undo);

  return (
    <s-banner tone={tone} heading={heading}>
      {asking
        ? `This puts back ${plural(undo.changed, "price")} from before this update.`
        : `${last.message.replace(/\.$/, "")}. ${last.when}${last.trigger === "auto" ? ", automatic" : ""}`}
      {hasIssues ? (
        <s-button
          slot="secondary-actions"
          href={`/app/settings/history/${last.id}`}
        >
          See what needs fixing
        </s-button>
      ) : null}
      {canUndo ? (
        <s-button
          slot="secondary-actions"
          loading={on(actions.state !== "idle")}
          onClick={() => {
            if (!asking) setAsking(true);
            else
              actions.submit(
                { intent: "undo", jobId: undo.id },
                { method: "post" },
              );
          }}
        >
          {asking ? "Yes, put prices back" : "Undo"}
        </s-button>
      ) : null}
    </s-banner>
  );
}

function StonePrices({ stones, sheets }) {
  return (
    <s-section heading="Stone prices">
      <s-stack gap="base">
        {stones.length ? (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Stone</s-table-header>
              <s-table-header>Details</s-table-header>
              <s-table-header format="numeric">Weight ranges</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {stones.map((stone) => (
                <s-table-row key={stone.id}>
                  <s-table-cell>
                    <s-link href={`/app/stones/${stone.id}`}>
                      {stone.code}
                    </s-link>
                  </s-table-cell>
                  <s-table-cell>{stone.details}</s-table-cell>
                  <s-table-cell>{stone.ranges}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        ) : (
          <s-text color="subdued">
            Price stones per carat by weight range, then use them on any
            product.
          </s-text>
        )}
        <s-stack direction="inline" gap="small-200">
          <s-button href="/app/stones/new">Add a stone</s-button>
          {sheets ? (
            <s-button href="/app/stones/import">Import stones</s-button>
          ) : null}
          {sheets && stones.length ? (
            <DownloadButton
              href="/app/stones/sheet?format=xlsx"
              fileName="stones.xlsx"
            >
              Export stones
            </DownloadButton>
          ) : null}
        </s-stack>
      </s-stack>
    </s-section>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
