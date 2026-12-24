import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useAppBridge } from "@shopify/app-bridge-react";
import db from "../db.server";
import { SettingsPage } from "../components/settings-page";
import {
  Fields,
  RunningJob,
  Select,
  on,
  usePolling,
  useToast,
} from "../components/ui";
import { plural, formatCount } from "../lib/numbers";
import { appContext } from "../services/context.server";
import { enqueueJob, wakeWorker } from "../services/jobs.server";
import { activeJob, recentJobs } from "../services/jobView.server";
import { MAX_FILE_BYTES, checkImport } from "../services/spreadsheet.server";

export const loader = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  const [job, [lastExport], [lastImport]] = await Promise.all([
    activeJob(shop, ["export", "import"]),
    recentJobs(shop, ["export"], 1),
    recentJobs(shop, ["import"], 1),
  ]);
  return { allowed: plan.spreadsheet, job, lastExport, lastImport };
};

export const action = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  if (!plan.spreadsheet)
    return {
      problem: "Excel and CSV import and export are not included in your plan.",
    };
  const form = await request.formData();
  const read = (name) =>
    String(form.get(name) ?? "")
      .trim()
      .slice(0, 100);

  switch (form.get("intent")) {
    case "export": {
      const busy = await activeJob(shop, ["export"]);
      if (busy) return { problem: "A sheet is already being prepared." };
      await enqueueJob({
        shop: shop.shop,
        type: "export",
        params: {
          mode: ["all", "ready", "missing"].includes(read("mode"))
            ? read("mode")
            : "all",
          guess: form.has("guess"),
          format: read("format") === "csv" ? "csv" : "xlsx",
          filters: {
            tag: read("tag"),
            notTag: read("notTag"),
            type: read("type"),
            vendor: read("vendor"),
            status: read("status"),
          },
        },
      });
      return { toast: "Preparing your sheet" };
    }

    case "check": {
      const file = form.get("file");
      if (!file || typeof file === "string" || !file.size)
        return { problem: "Choose an Excel or CSV file first." };
      if (file.size > MAX_FILE_BYTES)
        return { problem: "The file is larger than 15 MB. Split it up." };
      const result = await checkImport({
        shop,
        plan,
        buffer: Buffer.from(await file.arrayBuffer()),
        fileName: file.name.slice(0, 120),
      });
      return result.error
        ? { problem: result.error }
        : { checked: { ...result.job, fileName: file.name } };
    }

    case "import": {
      const { count } = await db.job.updateMany({
        where: {
          id: read("jobId"),
          shop: shop.shop,
          type: "import",
          status: "checked",
        },
        data: { status: "queued" },
      });
      if (!count) return { problem: "Check the file again before importing." };
      wakeWorker();
      return { imported: true, toast: "Import started" };
    }

    default:
      return { problem: "Unknown action" };
  }
};

export default function ImportExport() {
  const { allowed, job, lastExport, lastImport } = useLoaderData();
  usePolling(Boolean(job));
  if (!allowed)
    return (
      <SettingsPage heading="Excel and CSV import and export">
        <s-banner tone="info" heading="Not included in your plan">
          Change plan to set up variants with Excel or CSV.
        </s-banner>
      </SettingsPage>
    );
  return (
    <SettingsPage heading="Excel and CSV import and export">
      <RunningJob job={job} />
      <Export job={job} last={lastExport} />
      <Import job={job} last={lastImport} />
    </SettingsPage>
  );
}

function Export({ job, last }) {
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const [downloading, setDownloading] = useState(false);
  useToast(fetcher);

  const download = async () => {
    setDownloading(true);
    try {
      const response = await fetch(`/app/jobs/${last.id}/download`);
      if (!response.ok) throw new Error(`Download failed: ${response.status}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = last.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      console.error(error);
      shopify.toast.show("The download didn't work. Try again.", {
        isError: true,
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <s-section heading="1. Get a sheet to fill in">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const body = new FormData(event.currentTarget);
          body.set("intent", "export");
          fetcher.submit(body, { method: "post" });
        }}
      >
        <s-stack gap="base">
          <s-text color="subdued">
            One row per variant, with any details you already saved.
          </s-text>
          {fetcher.data?.problem ? (
            <s-banner tone="critical">{fetcher.data.problem}</s-banner>
          ) : null}
          <Fields>
            <Select label="Variants" name="mode" value="missing">
              <s-option value="missing">Not set up</s-option>
              <s-option value="ready">Set up</s-option>
              <s-option value="all">All variants</s-option>
            </Select>
            <Select label="Product status" name="status" value="">
              <s-option value="">Any</s-option>
              <s-option value="active">Active</s-option>
              <s-option value="draft">Draft</s-option>
              <s-option value="archived">Archived</s-option>
            </Select>
            <Select label="File type" name="format" value="xlsx">
              <s-option value="xlsx">Excel (.xlsx)</s-option>
              <s-option value="csv">CSV (.csv)</s-option>
            </Select>
            <s-text-field label="Tagged with" name="tag" />
            <s-text-field label="Not tagged with" name="notTag" />
            <s-text-field label="Product type" name="type" />
            <s-text-field label="Vendor" name="vendor" />
          </Fields>
          <s-checkbox
            label="Guess metal and purity from product names"
            name="guess"
            details="Check the guesses before you import"
          />
          <s-stack direction="inline" gap="small-200" justifyContent="end">
            {last?.status === "done" ? (
              <s-button
                icon="download"
                loading={on(downloading)}
                onClick={download}
              >
                Download sheet
              </s-button>
            ) : null}
            <s-button
              type="submit"
              variant="primary"
              disabled={on(job)}
              loading={on(fetcher.state !== "idle")}
            >
              Prepare sheet
            </s-button>
          </s-stack>
          {last ? (
            <s-text
              color="subdued"
              tone={last.status === "failed" ? "critical" : undefined}
            >
              {last.message}. {last.when}
            </s-text>
          ) : null}
        </s-stack>
      </form>
    </s-section>
  );
}

function Import({ job, last }) {
  const fetcher = useFetcher();
  const zone = useRef(null);
  const [file, setFile] = useState(null);
  const [checkedFile, setCheckedFile] = useState(null);
  const [version, setVersion] = useState(0);
  useToast(fetcher);
  const { data, state } = fetcher;
  // A result only counts for the file it came from
  const current = file === checkedFile ? data : null;
  const checked = current?.checked;

  useEffect(() => {
    const element = zone.current;
    if (!element) return undefined;
    const choose = () => setFile(element.files?.[0] ?? null);
    element.addEventListener("input", choose);
    element.addEventListener("change", choose);
    return () => {
      element.removeEventListener("input", choose);
      element.removeEventListener("change", choose);
    };
  }, [version]);

  useEffect(() => {
    if (state === "idle" && data?.imported) {
      setFile(null);
      setCheckedFile(null);
      setVersion((value) => value + 1);
    }
  }, [state, data]);

  const check = () => {
    const body = new FormData();
    body.set("intent", "check");
    body.set("file", file);
    setCheckedFile(file);
    fetcher.submit(body, { method: "post", encType: "multipart/form-data" });
  };

  return (
    <s-section heading="2. Upload it when it is filled in">
      <s-stack gap="base">
        <s-text color="subdued">
          Metal and weight are needed on every row you fill in, and purity for
          gold. Rows without a weight or charges are skipped. Write stones as
          ID/carats/count, for example RD-VVS/0.25/2, with commas between them.
          Just the ID, such as RD-VVS, uses the carat weight and count saved
          with the stone.
        </s-text>
        {current?.problem ? (
          <s-banner tone="critical" heading="This file can't be used yet">
            {current.problem}
          </s-banner>
        ) : null}
        <s-drop-zone
          key={version}
          ref={zone}
          label="Excel or CSV file"
          accept=".xlsx,.csv"
          accessibilityLabel="Upload an Excel or CSV file"
        />
        {file ? <s-text>{file.name}</s-text> : null}
        {checked ? <CheckResult result={checked.result} /> : null}
        <s-stack direction="inline" gap="small-200" justifyContent="end">
          <s-button
            variant={checked ? "secondary" : "primary"}
            disabled={on(!file || job)}
            loading={on(state !== "idle")}
            onClick={check}
          >
            Check file
          </s-button>
          {checked?.result.good ? (
            <s-button
              variant="primary"
              disabled={on(job)}
              loading={on(state !== "idle")}
              onClick={() =>
                fetcher.submit(
                  { intent: "import", jobId: checked.id },
                  { method: "post" },
                )
              }
            >
              Import {formatCount(checked.result.good)} and update prices
            </s-button>
          ) : null}
        </s-stack>
        {last ? (
          <s-text
            color="subdued"
            tone={last.status === "failed" ? "critical" : undefined}
          >
            Last import: {last.message}. {last.when}
          </s-text>
        ) : null}
      </s-stack>
    </s-section>
  );
}

function CheckResult({ result }) {
  const { good, bad, blank, problems } = result;
  return (
    <>
      <s-banner
        tone={bad ? "warning" : "success"}
        heading={`${plural(good, "row")} ready to import`}
      >
        {bad ? `${plural(bad, "row")} with problems will be skipped. ` : ""}
        {blank
          ? `${plural(blank, "row")} not filled in yet will be skipped.`
          : ""}
      </s-banner>
      {problems.length ? (
        <s-table>
          <s-table-header-row>
            <s-table-header format="numeric">Row</s-table-header>
            <s-table-header listSlot="primary">Variant</s-table-header>
            <s-table-header>Problem</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {problems.map((problem) => (
              <s-table-row key={problem.row}>
                <s-table-cell>{problem.row}</s-table-cell>
                <s-table-cell>{problem.title || "–"}</s-table-cell>
                <s-table-cell>{problem.problem}</s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      ) : null}
      {bad > problems.length ? (
        <s-text color="subdued">
          Showing the first {problems.length} problems.
        </s-text>
      ) : null}
    </>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
