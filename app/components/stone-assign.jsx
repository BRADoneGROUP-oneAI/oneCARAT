import { useEffect, useRef, useState } from "react";
import { Form, useFetcher, useNavigation, useSubmit } from "react-router";
import { plural } from "../lib/numbers";
import { sameStones, stoneLabel, stoneRowText } from "../lib/stoneAssign";
import { NumberInput, Select, on, useFormChange, useToast } from "./ui";

// Stone rows being edited keep what was typed, as text.
const toDraft = (stones) =>
  stones.map((stone, id) => ({
    id,
    code: stone.code,
    weight: stone.weight ? String(stone.weight) : "",
    count: String(stone.count),
  }));

// The rows as the server will read them, to compare with saved stones.
const toStones = (rows) =>
  rows
    .filter((row) => row.code || row.weight.trim() !== "")
    .map((row) => ({
      code: row.code,
      weight: row.weight.trim() === "" ? null : Number(row.weight),
      count: row.count.trim() === "" ? 1 : Number(row.count),
    }));

const stonesText = (stones) =>
  stones.length ? stones.map(stoneRowText).join(", ") : "No stones";

const appendRows = (body, prefix, rows) =>
  rows.forEach((row, index) => {
    for (const field of ["code", "weight", "count"])
      body.append(`${prefix}.${index}.${field}`, row[field]);
  });

export function StoneTable({ table }) {
  if (table.problem)
    return (
      <s-section heading="Stones on your products">
        <s-banner tone="critical">{table.problem}</s-banner>
      </s-section>
    );
  if (!table.stones.length)
    return (
      <s-section heading="Stones on your products">
        <s-stack gap="base">
          <s-paragraph>
            Add a stone to start using it on your products.
          </s-paragraph>
          <s-stack direction="inline">
            <s-button href="/app/stones/new">Add a stone</s-button>
          </s-stack>
        </s-stack>
      </s-section>
    );
  return <StoneList table={table} />;
}

function StoneList({ table }) {
  const { products, next, previous, search, stones } = table;
  const formRef = useRef(null);
  const submit = useSubmit();
  const loading = useNavigation().state !== "idle";

  // The search box keeps its own text, so results arriving while someone is
  // still typing never overwrite it
  const [startingSearch] = useState(search);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useFormChange(formRef, (form, event) => {
    clearTimeout(timer.current);
    const find = () => {
      const body = new FormData(form);
      if (body.get("stoneSearch") === search) return;
      submit(body, { method: "get", replace: true, preventScrollReset: true });
    };
    if (event.type === "change") find();
    else timer.current = setTimeout(find, 400);
  });
  const go = (cursor) =>
    submit(
      {
        stoneSearch: search,
        ...(cursor.after ? { stoneAfter: cursor.after } : {}),
        ...(cursor.before ? { stoneBefore: cursor.before } : {}),
      },
      { method: "get", preventScrollReset: true },
    );

  return (
    <s-section heading="Stones on your products">
      <s-stack gap="base">
        <s-paragraph>
          Choose stones for a product to put them on all its variants, or open
          its variants to set them one by one. Prices update after you save.
        </s-paragraph>
        <Form ref={formRef} method="get">
          <s-search-field
            label="Search products"
            labelAccessibilityVisibility="exclusive"
            placeholder="Search products"
            name="stoneSearch"
            value={startingSearch}
          />
        </Form>
        {products.length ? (
          // Plain CSS grid: two equal columns when there is room, one when
          // narrow, and an open card can take the whole row
          <div style={CARD_GRID}>
            {products.map((product) => (
              <ProductCard key={product.id} product={product} stones={stones} />
            ))}
          </div>
        ) : (
          <s-box padding="large">
            <s-stack alignItems="center">
              <s-text color="subdued">No products match.</s-text>
            </s-stack>
          </s-box>
        )}
        {next || previous ? (
          <s-stack direction="inline" gap="small-200" justifyContent="end">
            <s-button
              icon="chevron-left"
              accessibilityLabel="Previous products"
              disabled={on(!previous || loading)}
              onClick={() => go(previous)}
            />
            <s-button
              icon="chevron-right"
              accessibilityLabel="Next products"
              disabled={on(!next || loading)}
              onClick={() => go(next)}
            />
          </s-stack>
        ) : null}
      </s-stack>
    </s-section>
  );
}

function SummaryBadge({ summary }) {
  if (summary.text === "No stones") return <s-badge>No stones</s-badge>;
  if (summary.text === "Mixed")
    return <s-badge tone="warning">Different on each variant</s-badge>;
  return <s-badge tone="success">{summary.text}</s-badge>;
}

const blankRow = (id = 0) => ({ id, code: "", weight: "", count: "1" });

// Card layout. Every card in a row is the same height, with the same space
// for the picture and a two-line title, whatever the product.
const CARD_GRID = {
  display: "grid",
  gridTemplateColumns:
    "repeat(auto-fill, minmax(max(320px, calc(50% - 8px)), 1fr))",
  gap: "16px",
  alignItems: "stretch",
};
const CARD = {
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  height: "100%",
  boxSizing: "border-box",
  padding: "16px",
  border: "1px solid rgba(255, 255, 255, 0.14)",
  borderRadius: "20px",
};
const CARD_HEADER = {
  display: "grid",
  gridTemplateColumns: "72px minmax(0, 1fr)",
  gap: "12px",
  alignItems: "center",
};
const PRODUCT_IMAGE = {
  width: "72px",
  height: "72px",
  objectFit: "cover",
  borderRadius: "12px",
  background: "rgba(255, 255, 255, 0.06)",
  display: "block",
};
const PRODUCT_TITLE = {
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: 2,
  overflow: "hidden",
  minHeight: "2.5rem",
  lineHeight: "1.25rem",
  fontWeight: 600,
};
const CARD_FOOTER = {
  marginTop: "auto",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
};

function ProductCard({ product, stones }) {
  const { summary } = product;
  const url = `/app/stones/assign/${product.id}`;
  // A product with no stones starts with an empty row, ready to fill in
  const [rows, setRows] = useState(() =>
    summary.stones.length ? toDraft(summary.stones) : [blankRow()],
  );
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  // Variant rows start again from the saved stones after each apply
  const [round, setRound] = useState(0);
  const apply = useFetcher();
  const variants = useFetcher();
  useToast(apply);

  const { state, data } = apply;
  useEffect(() => {
    if (state !== "idle" || !data?.ok) return;
    setConfirming(false);
    setRound((value) => value + 1);
  }, [state, data]);

  const wanted = toStones(rows);
  const needsConfirm =
    summary.text !== "No stones" &&
    (summary.text === "Mixed" || !sameStones(summary.stones, wanted));
  const changing =
    variants.data?.variants?.filter((v) => !sameStones(v.stones, wanted))
      .length ?? product.variants;

  const send = () => {
    const body = new FormData();
    body.append("intent", "apply");
    appendRows(body, "stone", rows);
    apply.submit(body, { method: "post", action: url });
  };
  // The variants give the exact count for the confirm line
  const loadVariants = () => {
    if (!variants.data && variants.state === "idle") variants.load(url);
  };
  const toggle = () => {
    if (!open) loadVariants();
    setOpen(!open);
  };
  const confirm = () => {
    loadVariants();
    setConfirming(true);
  };
  const several = product.variants > 1;

  return (
    <div style={{ ...CARD, ...(open ? { gridColumn: "1 / -1" } : {}) }}>
      <div style={CARD_HEADER}>
        {product.image ? (
          <img src={product.image} alt="" style={PRODUCT_IMAGE} />
        ) : (
          <div style={PRODUCT_IMAGE} aria-hidden="true" />
        )}
        <s-stack gap="small-100">
          <div style={PRODUCT_TITLE} title={product.title}>
            <s-link href={`/app/products/${product.id}`}>
              {product.title}
            </s-link>
          </div>
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <SummaryBadge summary={summary} />
            <s-text color="subdued">
              {plural(product.variants, "variant")}
            </s-text>
          </s-stack>
        </s-stack>
      </div>

      <StoneRowsEditor
        label={product.title}
        rows={rows}
        onChange={(next) => {
          setRows(next);
          setConfirming(false);
        }}
        stones={stones}
        error={data?.errors?.stones ?? data?.problem}
      />

      {/* Pinned to the bottom, so the buttons line up across a row */}
      <div style={CARD_FOOTER}>
        {confirming ? (
          <s-text tone="caution">
            This changes the stones on {plural(changing, "variant")}.
          </s-text>
        ) : null}
        <s-stack
          direction="inline"
          gap="small-200"
          alignItems="center"
          justifyContent="space-between"
        >
          {several ? (
            <s-button
              variant="tertiary"
              icon={open ? "chevron-up" : "chevron-down"}
              onClick={toggle}
            >
              {open ? "Hide variants" : "Set per variant"}
            </s-button>
          ) : (
            <span />
          )}
          {confirming ? (
            <s-stack direction="inline" gap="small-200">
              <s-button onClick={() => setConfirming(false)}>Cancel</s-button>
              <s-button
                variant="primary"
                loading={on(state !== "idle")}
                onClick={send}
              >
                Apply
              </s-button>
            </s-stack>
          ) : (
            <s-button
              variant="primary"
              loading={on(state !== "idle")}
              onClick={needsConfirm ? confirm : send}
            >
              {several
                ? `Apply to all ${product.variants} variants`
                : "Save stones"}
            </s-button>
          )}
        </s-stack>
      </div>

      {open ? (
        <>
          <s-divider />
          <VariantList
            key={round}
            loader={variants}
            url={url}
            stones={stones}
          />
        </>
      ) : null}
    </div>
  );
}

function VariantList({ loader, url, stones }) {
  const save = useFetcher();
  useToast(save);
  // Only variants someone has edited: variant id to its rows
  const [drafts, setDrafts] = useState({});
  const { state, data } = save;
  useEffect(() => {
    if (state === "idle" && data?.ok) setDrafts({});
  }, [state, data]);

  const loaded = loader.data;
  if (!loaded?.variants)
    return (
      <s-text color="subdued">{loaded?.problem ?? "Loading variants…"}</s-text>
    );

  const changed = loaded.variants.filter(
    (v) => drafts[v.id] && !sameStones(v.stones, toStones(drafts[v.id])),
  );
  const submit = () => {
    const body = new FormData();
    body.append("intent", "variants");
    for (const variant of changed) {
      body.append("variant", variant.id);
      appendRows(body, `variant.${variant.id}`, drafts[variant.id]);
    }
    save.submit(body, { method: "post", action: url });
  };

  return (
    <s-stack gap="base">
      <s-heading>Stones per variant</s-heading>
      {loaded.variants.map((variant) => (
        <s-box
          key={variant.id}
          padding="small"
          borderWidth="base"
          borderRadius="base"
          background={drafts[variant.id] ? "subdued" : undefined}
        >
          <s-stack gap="small-200">
            <s-text type="strong">{variant.title}</s-text>
            {variant.editable ? (
              <StoneRowsEditor
                label={variant.title}
                rows={drafts[variant.id] ?? toDraft(variant.stones)}
                onChange={(next) =>
                  setDrafts((all) => ({ ...all, [variant.id]: next }))
                }
                stones={stones}
              />
            ) : (
              <s-stack gap="small-100">
                <s-text>{stonesText(variant.stones)}</s-text>
                <s-text color="subdued">Priced from the starting size</s-text>
              </s-stack>
            )}
          </s-stack>
        </s-box>
      ))}
      {data?.errors?.stones || data?.problem ? (
        <s-banner tone="critical">
          {data.errors?.stones ?? data.problem}
        </s-banner>
      ) : null}
      <s-stack
        direction="inline"
        gap="small-200"
        alignItems="center"
        justifyContent="end"
      >
        {changed.length ? (
          <s-text color="subdued">
            {plural(changed.length, "variant")} changed
          </s-text>
        ) : null}
        <s-button
          variant="primary"
          disabled={on(!changed.length)}
          loading={on(state !== "idle")}
          onClick={submit}
        >
          Save variants
        </s-button>
      </s-stack>
    </s-stack>
  );
}

// The picked stone's details, and a note when the row has no carat weight:
// the stone is then listed on the product but adds nothing to the price.
export function StoneNote({ stone, weight }) {
  if (!stone) return null;
  return (
    <s-stack gap="small-100">
      {stone.details ? <s-text color="subdued">{stone.details}</s-text> : null}
      {String(weight ?? "").trim() ? null : (
        <s-text color="subdued">
          No carat weight, so this stone adds nothing to the price.
          {stone.weight ? null : (
            <>
              {" "}
              <s-link href={`/app/stones/${stone.id}`}>
                Save a weight with the stone
              </s-link>{" "}
              to fill it in for you.
            </>
          )}
        </s-text>
      )}
    </s-stack>
  );
}

// Stone, carats each and count rows. `rows` are [{ id, code, weight, count }]
// as text; every edit hands the whole new list to `onChange`. `label` names
// whose stones these are, for screen readers.
export function StoneRowsEditor({ label, rows, onChange, stones, error }) {
  const update = (id, change) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...change } : row)));
  // Picking a stone fills in its carat weight and how many from the stone
  // list. Both can still be changed.
  const pick = (id, code) => {
    const row = rows.find((item) => item.id === id);
    if (row?.code === code) return;
    const stone = stones.find((item) => item.code === code);
    update(id, {
      code,
      ...(stone?.weight ? { weight: String(stone.weight) } : {}),
      ...(stone
        ? {
            count: String(
              stone.placement === "side" && stone.stoneCount
                ? stone.stoneCount
                : 1,
            ),
          }
        : {}),
    });
  };
  const add = () =>
    onChange([
      ...rows,
      blankRow(Math.max(-1, ...rows.map((row) => row.id)) + 1),
    ]);
  const typed = (id, field) => (event) =>
    update(id, { [field]: event.currentTarget.value });

  return (
    <s-stack gap="small-200">
      {rows.map((row) => {
        const stone = stones.find((item) => item.code === row.code);
        return (
          <s-stack key={row.id} gap="small-100">
            {/* The stone on its own line, so it reads in a narrow card */}
            <Select
              label="Stone"
              value={row.code}
              placeholder="Choose a stone"
              onInput={(event) => pick(row.id, event.currentTarget.value)}
              onChange={(event) => pick(row.id, event.currentTarget.value)}
            >
              {stones.map((item) => (
                <s-option key={item.code} value={item.code}>
                  {stoneLabel(item)}
                </s-option>
              ))}
            </Select>
            <s-grid
              gridTemplateColumns="1fr 1fr auto"
              gap="small-200"
              alignItems="end"
            >
              <NumberInput
                // A picked stone sets the weight, so show its new value
                key={`weight-${row.code}`}
                label="Carats each"
                value={row.weight}
                step={0.01}
                onInput={typed(row.id, "weight")}
                onChange={typed(row.id, "weight")}
              />
              <NumberInput
                // A picked side stone sets the count, so show its new value
                key={`count-${row.code}`}
                label="How many"
                value={row.count}
                inputMode="numeric"
                onInput={typed(row.id, "count")}
                onChange={typed(row.id, "count")}
              />
              <s-button
                icon="delete"
                variant="tertiary"
                accessibilityLabel={`Remove this stone from ${label}`}
                onClick={() =>
                  onChange(rows.filter((item) => item.id !== row.id))
                }
              />
            </s-grid>
            <StoneNote stone={stone} weight={row.weight} />
          </s-stack>
        );
      })}
      {error ? <s-text tone="critical">{error}</s-text> : null}
      <s-stack direction="inline">
        <s-button icon="plus" variant="tertiary" onClick={add}>
          Add stone
        </s-button>
      </s-stack>
    </s-stack>
  );
}
