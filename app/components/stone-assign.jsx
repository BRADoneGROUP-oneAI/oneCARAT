import { useEffect, useRef, useState } from "react";
import { Form, useFetcher, useNavigation, useSubmit } from "react-router";
import { plural } from "../lib/numbers";
import { sameStones } from "../lib/stoneAssign";
import { NumberInput, Select, on, useFormChange, useToast } from "./ui";

// Stone rows being edited keep what was typed, as text.
const toDraft = (stones) =>
  stones.map((stone, id) => ({
    id,
    code: stone.code,
    weight: String(stone.weight),
    count: String(stone.count),
  }));

// The rows as the server will read them, to compare with saved stones.
const toStones = (rows) =>
  rows
    .filter((row) => row.code || row.weight.trim() !== "")
    .map((row) => ({
      code: row.code,
      weight: Number(row.weight),
      count: row.count.trim() === "" ? 1 : Number(row.count),
    }));

const stonesText = (stones) =>
  stones.length
    ? stones.map((s) => `${s.code} · ${s.weight} ct ×${s.count}`).join(", ")
    : "No stones";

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
    <s-section padding="none" accessibilityLabel="Stones on your products">
      <s-box padding="base">
        <s-stack gap="base">
          <s-heading>Stones on your products</s-heading>
          <Form ref={formRef} method="get">
            <s-search-field
              label="Search products"
              labelAccessibilityVisibility="exclusive"
              placeholder="Search products"
              name="stoneSearch"
              value={startingSearch}
            />
          </Form>
        </s-stack>
      </s-box>
      {products.length ? (
        <s-table
          paginate
          loading={on(loading)}
          hasNextPage={on(next)}
          hasPreviousPage={on(previous)}
          onNextPage={() => go(next)}
          onPreviousPage={() => go(previous)}
        >
          <s-table-header-row>
            <s-table-header listSlot="primary">Product</s-table-header>
            <s-table-header>Stones</s-table-header>
            <s-table-header>
              <s-text accessibilityVisibility="exclusive">Actions</s-text>
            </s-table-header>
          </s-table-header-row>
          <s-table-body>
            {products.map((product) => (
              <ProductStoneRow
                key={product.id}
                product={product}
                stones={stones}
              />
            ))}
          </s-table-body>
        </s-table>
      ) : (
        <s-box padding="large">
          <s-stack alignItems="center" gap="base">
            <s-text color="subdued">No products match.</s-text>
          </s-stack>
        </s-box>
      )}
    </s-section>
  );
}

function ProductStoneRow({ product, stones }) {
  const { summary } = product;
  const url = `/app/stones/assign/${product.id}`;
  const [rows, setRows] = useState(() => toDraft(summary.stones));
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

  return (
    <>
      <s-table-row>
        <s-table-cell>
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-thumbnail
              src={product.image ?? undefined}
              alt=""
              size="small-200"
            />
            <s-stack gap="small-100">
              <s-link href={`/app/products/${product.id}`}>
                {product.title}
              </s-link>
              <s-text color="subdued">{summary.text}</s-text>
            </s-stack>
          </s-stack>
        </s-table-cell>
        <s-table-cell>
          <StoneRowsEditor
            namePrefix={`product-${product.id}`}
            rows={rows}
            onChange={(next) => {
              setRows(next);
              setConfirming(false);
            }}
            stones={stones}
            error={data?.errors?.stones ?? data?.problem}
          />
        </s-table-cell>
        <s-table-cell>
          <s-stack gap="small-200">
            {confirming ? (
              <>
                <s-text tone="caution">
                  This changes the stones on {plural(changing, "variant")}.
                </s-text>
                <s-stack direction="inline" gap="small-200">
                  <s-button
                    variant="primary"
                    loading={on(state !== "idle")}
                    onClick={send}
                  >
                    Apply
                  </s-button>
                  <s-button onClick={() => setConfirming(false)}>
                    Cancel
                  </s-button>
                </s-stack>
              </>
            ) : (
              <s-button
                loading={on(state !== "idle")}
                onClick={needsConfirm ? confirm : send}
              >
                Apply to all variants
              </s-button>
            )}
            <s-button
              variant="tertiary"
              icon={open ? "chevron-up" : "chevron-down"}
              onClick={toggle}
            >
              {open ? "Hide variants" : "Show variants"}
            </s-button>
          </s-stack>
        </s-table-cell>
      </s-table-row>
      {open ? (
        <VariantRows key={round} loader={variants} url={url} stones={stones} />
      ) : null}
    </>
  );
}

function VariantRows({ loader, url, stones }) {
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
      <s-table-row>
        <s-table-cell>
          <s-text color="subdued">
            {loaded?.problem ?? "Loading variants…"}
          </s-text>
        </s-table-cell>
        <s-table-cell />
        <s-table-cell />
      </s-table-row>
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
    <>
      {loaded.variants.map((variant) => (
        <s-table-row key={variant.id}>
          <s-table-cell>
            <s-box paddingInlineStart="large-200">
              <s-text>{variant.title}</s-text>
            </s-box>
          </s-table-cell>
          <s-table-cell>
            {variant.editable ? (
              <StoneRowsEditor
                namePrefix={`variant-${variant.id}`}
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
          </s-table-cell>
          <s-table-cell />
        </s-table-row>
      ))}
      <s-table-row>
        <s-table-cell />
        <s-table-cell>
          {data?.errors?.stones || data?.problem ? (
            <s-text tone="critical">
              {data.errors?.stones ?? data.problem}
            </s-text>
          ) : null}
        </s-table-cell>
        <s-table-cell>
          <s-button
            variant="primary"
            disabled={on(!changed.length)}
            loading={on(state !== "idle")}
            onClick={submit}
          >
            Save
          </s-button>
        </s-table-cell>
      </s-table-row>
    </>
  );
}

// Stone, carats each and count rows. `rows` are [{ id, code, weight, count }]
// as text; every edit hands the whole new list to `onChange`.
export function StoneRowsEditor({ namePrefix, rows, onChange, stones, error }) {
  const update = (id, change) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...change } : row)));
  const pick = (id, code) => {
    const stone = stones.find((item) => item.code === code);
    update(id, {
      code,
      ...(stone?.placement === "side" && stone.stoneCount
        ? { count: String(stone.stoneCount) }
        : {}),
    });
  };
  const add = () =>
    onChange([
      ...rows,
      {
        id: Math.max(-1, ...rows.map((row) => row.id)) + 1,
        code: "",
        weight: "",
        count: "1",
      },
    ]);
  const typed = (id, field) => (event) =>
    update(id, { [field]: event.currentTarget.value });

  return (
    <s-stack gap="small-200">
      {rows.map((row) => (
        <s-grid
          key={row.id}
          gridTemplateColumns="2fr 1fr 1fr auto"
          gap="small-200"
          alignItems="end"
        >
          <Select
            label="Stone"
            name={`${namePrefix}.${row.id}.code`}
            value={row.code}
            placeholder="Choose"
            onInput={(event) => pick(row.id, event.currentTarget.value)}
          >
            {stones.map((stone) => (
              <s-option key={stone.code} value={stone.code}>
                {stone.title ? `${stone.code} · ${stone.title}` : stone.code}
              </s-option>
            ))}
          </Select>
          <NumberInput
            label="Carats each"
            name={`${namePrefix}.${row.id}.weight`}
            value={row.weight}
            step={0.01}
            onInput={typed(row.id, "weight")}
            onChange={typed(row.id, "weight")}
          />
          <NumberInput
            // A picked side stone sets the count, so show its new value
            key={`count-${row.code}`}
            label="Count"
            name={`${namePrefix}.${row.id}.count`}
            value={row.count}
            inputMode="numeric"
            onInput={typed(row.id, "count")}
            onChange={typed(row.id, "count")}
          />
          <s-button
            icon="delete"
            accessibilityLabel="Remove this stone"
            onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
          />
        </s-grid>
      ))}
      {error ? <s-text tone="critical">{error}</s-text> : null}
      <s-stack direction="inline">
        <s-button icon="plus" variant="tertiary" onClick={add}>
          Add stone
        </s-button>
      </s-stack>
    </s-stack>
  );
}
