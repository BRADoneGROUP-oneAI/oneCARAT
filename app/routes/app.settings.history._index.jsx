import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SettingsPage } from "../components/settings-page";
import { RunningJob, StatusBadge, usePolling } from "../components/ui";
import { formatMoney } from "../lib/numbers";
import { appContext } from "../services/context.server";
import { activeJob, recentJobs } from "../services/jobView.server";

export const loader = async ({ request }) => {
  const { shop } = await appContext(request);
  return {
    currency: shop.currency,
    job: await activeJob(shop, ["update", "undo"]),
    jobs: await recentJobs(shop, ["update", "undo"]),
  };
};

function kind(job) {
  if (job.type === "undo") return "Undo";
  return job.trigger === "auto" ? "Automatic" : "Manual";
}

export default function History() {
  const { jobs, job, currency } = useLoaderData();
  usePolling(Boolean(job));
  return (
    <SettingsPage heading="Update history">
      <RunningJob job={job} />
      {jobs.length ? (
        <s-section padding="none" accessibilityLabel="Update history">
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">When</s-table-header>
              <s-table-header>How</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header>Result</s-table-header>
              <s-table-header format="currency">Gold 24K</s-table-header>
              <s-table-header format="numeric">Time taken</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {jobs.map((item) => (
                <s-table-row key={item.id} clickDelegate={`job-${item.id}`}>
                  <s-table-cell>
                    <s-link
                      id={`job-${item.id}`}
                      href={`/app/settings/history/${item.id}`}
                    >
                      {item.when}
                    </s-link>
                  </s-table-cell>
                  <s-table-cell>{kind(item)}</s-table-cell>
                  <s-table-cell>
                    <StatusBadge status={item.status} />
                  </s-table-cell>
                  <s-table-cell>{item.message}</s-table-cell>
                  <s-table-cell>
                    {formatMoney(item.rates?.gold24, currency)}
                  </s-table-cell>
                  <s-table-cell>
                    {item.seconds ? `${item.seconds}s` : "–"}
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      ) : (
        <s-section>
          <s-text color="subdued">
            Your price updates will be listed here.
          </s-text>
        </s-section>
      )}
    </SettingsPage>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
