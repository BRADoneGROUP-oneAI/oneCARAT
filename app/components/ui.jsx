import { useEffect, useRef, useState } from "react";
import { useFetcher, useNavigate, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";

// Shopify's components treat any value, even "false", as on. Leaving the
// attribute out is the only way to turn it off.
export const on = (value) => (value ? true : undefined);

export const text = (value) =>
  value === null || value === undefined ? "" : String(value);

// Calls `handler` whenever anything in the form changes.
export function useFormChange(ref, handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const form = ref.current;
    if (!form) return undefined;
    const listen = (event) => {
      // Wait for the field to hand its new value to the form
      setTimeout(() => latest.current(form, event), 0);
    };
    form.addEventListener("input", listen, true);
    form.addEventListener("change", listen, true);
    return () => {
      form.removeEventListener("input", listen, true);
      form.removeEventListener("change", listen, true);
    };
  }, [ref]);
}

// Reloads page data every few seconds while a job is running.
export function usePolling(active) {
  const revalidator = useRevalidator();
  const latest = useRef(revalidator);
  latest.current = revalidator;
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => {
      if (latest.current.state === "idle") latest.current.revalidate();
    }, 2000);
    return () => clearInterval(timer);
  }, [active]);
}

// Shows the action's { toast } once, each time an action finishes.
// Downloads a file with fetch so App Bridge adds the session token.
export function DownloadButton({ href, fileName, children, ...rest }) {
  const shopify = useAppBridge();
  const [loading, setLoading] = useState(false);
  const download = async () => {
    setLoading(true);
    try {
      const response = await fetch(href);
      if (!response.ok) throw new Error(`Download failed: ${response.status}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      console.error(error);
      shopify.toast.show("The download didn't work. Try again.", {
        isError: true,
      });
    } finally {
      setLoading(false);
    }
  };
  return (
    <s-button
      icon="download"
      loading={on(loading)}
      onClick={download}
      {...rest}
    >
      {children}
    </s-button>
  );
}

export function useToast(fetcher) {
  const shopify = useAppBridge();
  const { state, data } = fetcher;
  useEffect(() => {
    if (state === "idle" && data?.toast) shopify.toast.show(data.toast);
  }, [state, data, shopify]);
}

// A form that saves with Shopify's save bar and with its own Save button.
// `children` can be a function that receives the field errors. Any state kept
// inside the form starts again from the saved values after a save or a discard.
export function SaveForm({ children, onReset, onChange, saveLabel = "Save" }) {
  const fetcher = useFetcher();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const startAgain = () => setVersion((value) => value + 1);
  useToast(fetcher);

  const { state, data } = fetcher;
  useEffect(() => {
    if (state !== "idle" || !data?.ok) return;
    if (data.goTo) navigate(data.goTo, { replace: true });
    else startAgain();
  }, [state, data, navigate]);

  return (
    <FormBody
      key={version}
      onChange={onChange}
      onReset={() => {
        onReset?.();
        startAgain();
      }}
      onSubmit={(body) => fetcher.submit(body, { method: "post" })}
    >
      {data?.problem ? (
        <s-banner tone="critical" heading="Not saved">
          {data.problem}
        </s-banner>
      ) : null}
      {typeof children === "function" ? children(data?.errors ?? {}) : children}
      <s-stack direction="inline" justifyContent="end">
        <s-button
          type="submit"
          variant="primary"
          loading={on(state !== "idle")}
        >
          {saveLabel}
        </s-button>
      </s-stack>
    </FormBody>
  );
}

function FormBody({ children, onChange, onReset, onSubmit }) {
  const ref = useRef(null);
  useFormChange(ref, (form, event) => onChange?.(form, event));
  return (
    <form
      ref={ref}
      data-save-bar
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
      onReset={onReset}
    >
      <s-stack gap="base">{children}</s-stack>
    </form>
  );
}

// `step` is only how far the arrows move. Any decimals can be typed.
export function NumberInput({ label, name, value, error, ...rest }) {
  return (
    <s-number-field
      label={label}
      name={name}
      value={text(value)}
      error={error}
      min={0}
      step={1}
      inputMode="decimal"
      {...rest}
    />
  );
}

// A dropdown that keeps its chosen value after a full page load. Shopify's
// script sets up each element as the page arrives, before a dropdown's options
// exist, so the chosen value is lost. Creating it again in the browser fixes it.
export function Select({ children, ...props }) {
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => setInBrowser(true), []);
  return (
    <s-select key={inBrowser ? "browser" : "server"} {...props}>
      {children}
    </s-select>
  );
}

// A responsive row of form fields.
export function Fields({ children, min = 190 }) {
  return (
    <s-grid
      gridTemplateColumns={`repeat(auto-fit, minmax(${min}px, 1fr))`}
      gap="base"
    >
      {children}
    </s-grid>
  );
}

const STATUS = {
  done: ["success", "Done"],
  failed: ["critical", "Failed"],
  review: ["warning", "Needs you"],
  skipped: ["info", "Skipped"],
  running: ["info", "Running"],
  queued: ["info", "Waiting"],
};

export function StatusBadge({ status }) {
  const [tone, label] = STATUS[status] ?? ["neutral", status];
  return <s-badge tone={tone}>{label}</s-badge>;
}

export function SetupBadge({ state }) {
  const [tone, label] = {
    ready: ["success", "Set up"],
    partial: ["warning", "Partly set up"],
    missing: ["neutral", "Not set up"],
  }[state];
  return <s-badge tone={tone}>{label}</s-badge>;
}

const JOB_NAMES = {
  update: "Updating prices",
  undo: "Putting prices back",
  export: "Preparing your sheet",
  import: "Importing your sheet",
};

export function RunningJob({ job }) {
  if (!job) return null;
  let progress = "Working";
  if (job.status === "queued") progress = "Starting";
  else if (job.total > 0)
    progress = `${Math.min(99, Math.floor((job.progress / job.total) * 100))}% done`;
  return (
    <s-banner tone="info" heading={JOB_NAMES[job.type]}>
      {progress}. You can leave this page.
    </s-banner>
  );
}
