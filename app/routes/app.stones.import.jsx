import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { DownloadButton, on, useToast } from "../components/ui";
import { plural } from "../lib/numbers";
import { appContext } from "../services/context.server";
import { MAX_FILE_BYTES } from "../services/spreadsheet.server";
import { importStoneSheet } from "../services/stoneSheet.server";

export const loader = async ({ request }) => {
  const { plan, redirect } = await appContext(request);
  if (!plan.stones || !plan.spreadsheet) throw redirect("/app/settings/plan");
  return {};
};

export const action = async ({ request }) => {
  const { shop, plan } = await appContext(request);
  if (!plan.stones || !plan.spreadsheet)
    return { problem: "Stone import is not included in your plan." };
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent !== "check" && intent !== "import")
    return { problem: "Unknown action" };

  const file = form.get("file");
  if (!file || typeof file === "string" || !file.size)
    return { problem: "Choose an Excel or CSV file first." };
  if (file.size > MAX_FILE_BYTES)
    return { problem: "The file is larger than 15 MB. Split it up." };

  const result = await importStoneSheet({
    shop: shop.shop,
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name.slice(0, 120),
    commit: intent === "import",
  });
  if (result.error) return { problem: result.error };
  if (intent === "check" || result.preview.problems.length)
    return { preview: result.preview };
  return {
    imported: true,
    preview: result.preview,
    toast: `Imported. ${result.added} added, ${result.updated} updated. They apply at the next price update.`,
  };
};

export default function ImportStones() {
  const fetcher = useFetcher();
  const zone = useRef(null);
  const [file, setFile] = useState(null);
  const [checkedFile, setCheckedFile] = useState(null);
  const [version, setVersion] = useState(0);
  useToast(fetcher);
  const { data, state } = fetcher;
  // A result only counts for the file it came from
  const current = file && file === checkedFile ? data : null;
  const preview = current?.preview;
  const busy = state !== "idle";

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

  const send = (intent) => {
    const body = new FormData();
    body.set("intent", intent);
    body.set("file", file);
    setCheckedFile(file);
    fetcher.submit(body, { method: "post", encType: "multipart/form-data" });
  };

  return (
    <s-page heading="Import stones">
      <s-link slot="breadcrumb-actions" href="/app/dashboard">
        Dashboard
      </s-link>
      <s-section heading="1. Get a sheet to fill in">
        <s-stack gap="base">
          <s-text color="subdued">
            One row per weight range. Rows with the same Stone ID make one
            stone. Stones you already saved are updated, new ones are added.
          </s-text>
          <s-stack direction="inline">
            <DownloadButton
              href="/app/stones/sheet?template=1"
              fileName="stone-template.xlsx"
            >
              Download template
            </DownloadButton>
          </s-stack>
        </s-stack>
      </s-section>
      <s-section heading="2. Upload it when it is filled in">
        <s-stack gap="base">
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
          {preview ? <Preview preview={preview} /> : null}
          <s-stack direction="inline" gap="small-200" justifyContent="end">
            <s-button
              variant={preview ? "secondary" : "primary"}
              disabled={on(!file)}
              loading={on(busy)}
              onClick={() => send("check")}
            >
              Check file
            </s-button>
            <s-button
              variant="primary"
              disabled={on(
                !preview ||
                  preview.problems.length ||
                  !(preview.add.length + preview.update.length),
              )}
              loading={on(busy)}
              onClick={() => send("import")}
            >
              Import
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}

function Preview({ preview }) {
  const { add, update, problems } = preview;
  return (
    <s-stack gap="base">
      {problems.length ? (
        <s-banner
          tone="critical"
          heading={`${plural(problems.length, "problem")} to fix`}
        >
          Nothing is saved until the file has no problems.
          <s-unordered-list>
            {problems.map((problem, index) => (
              <s-list-item key={index}>{problem.message}</s-list-item>
            ))}
          </s-unordered-list>
        </s-banner>
      ) : (
        <s-banner tone="success" heading="Ready to import" />
      )}
      {add.length ? (
        <s-text>
          Will add {plural(add.length, "stone")}: {add.join(", ")}
        </s-text>
      ) : null}
      {update.length ? (
        <s-text>
          Will update {plural(update.length, "stone")}: {update.join(", ")}
        </s-text>
      ) : null}
    </s-stack>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
