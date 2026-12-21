import { useState } from "react";
import { data, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { Fields, NumberInput, SaveForm, Select, on } from "../components/ui";
import {
  STONE_KINDS,
  STONE_PLACEMENTS,
  stoneKind,
  stoneOptions,
} from "../lib/metals";
import { plural, toNumber } from "../lib/numbers";
import { appContext } from "../services/context.server";

async function findStone(shop, id) {
  if (id === "new") return null;
  const stone = /^\d{1,9}$/.test(id)
    ? await db.stone.findFirst({ where: { id: Number(id), shop } })
    : null;
  if (!stone) throw data("This stone no longer exists", { status: 404 });
  return stone;
}

export const loader = async ({ request, params }) => {
  const { shop, plan, redirect } = await appContext(request);
  if (!plan.stones) throw redirect("/app/settings/plan");
  const stone = await findStone(shop.shop, params.id);
  return { currency: shop.currency, stone };
};

// Returns { slabs } or { error }. Weight ranges may touch but not overlap.
function readSlabs(form) {
  const rows = new Map();
  for (const [name, value] of form.entries()) {
    const match = /^slab\.(\d+)\.(from|to|price)$/.exec(name);
    if (!match) continue;
    if (!rows.has(match[1]))
      rows.set(match[1], { from: null, to: null, price: null });
    rows.get(match[1])[match[2]] = toNumber(value);
  }
  const slabs = [...rows.values()]
    .filter((row) => Object.values(row).some((value) => value !== null))
    .sort((a, b) => a.from - b.from);

  if (!slabs.length)
    return { error: "Add at least one weight range with a price." };
  for (const [index, slab] of slabs.entries()) {
    const complete = Object.values(slab).every((value) => value !== null);
    if (!complete || !(slab.from >= 0 && slab.to > 0 && slab.price >= 0))
      return { error: "Fill in from, to and price for every range." };
    if (slab.to <= slab.from)
      return {
        error: `The range from ${slab.from} must end at a larger weight.`,
      };
    if (index && slab.from < slabs[index - 1].to)
      return {
        error: `The ranges starting at ${slabs[index - 1].from} and ${slab.from} overlap.`,
      };
  }
  return { slabs };
}

// Stone type, main or side, shape and grades. Each must be one of the
// choices offered, or the value already saved, so stones entered as free text
// before the dropdowns existed keep their details.
function readDetails(read, saved) {
  const errors = {};
  const kind = stoneKind(read("kind"));
  if (!kind) errors.kind = "Choose the stone type";
  const placement = STONE_PLACEMENTS.some(
    (item) => item.id === read("placement"),
  )
    ? read("placement")
    : "main";
  const options = stoneOptions({ kind: kind?.id, placement });
  const allowed = (field, value, list, label) => {
    if (!value || list.includes(value) || value === saved?.[field])
      return value;
    errors[field] = `Choose a ${label} from the list`;
    return "";
  };

  const details = {
    type: kind?.type ?? saved?.type ?? "diamond",
    kind: kind?.id ?? "",
    placement,
    shape: allowed("shape", read("shape"), options.shape, "shape"),
    color: "",
    clarity: "",
    cut: "",
  };
  if (placement === "side") {
    const grade = read("grade");
    const savedGrade = [saved?.color, saved?.clarity].filter(Boolean).join("/");
    if (grade && !options.grade.includes(grade) && grade !== savedGrade)
      errors.grade = "Choose a colour and clarity from the list";
    else if (grade) {
      const [color, clarity = ""] = grade.split("/");
      Object.assign(details, { color, clarity });
    }
  } else {
    details.color = allowed("color", read("color"), options.color, "colour");
    details.clarity = allowed(
      "clarity",
      read("clarity"),
      options.clarity,
      "clarity",
    );
    details.cut = allowed("cut", read("cut"), options.cut, "cut grade");
  }
  return { details, errors };
}

async function variantsUsing(shop, code) {
  const rows = await db.variantSetup.findMany({
    where: { shop },
    select: { setup: true },
  });
  return rows.filter((row) =>
    row.setup.stones?.some((stone) => stone.code === code),
  ).length;
}

export const action = async ({ request, params }) => {
  const { shop, plan, redirect } = await appContext(request);
  if (!plan.stones)
    return { problem: "Stone prices are not part of your plan." };
  const stone = await findStone(shop.shop, params.id);
  const form = await request.formData();

  if (form.get("intent") === "delete" && stone) {
    const used = await variantsUsing(shop.shop, stone.code);
    if (used)
      return {
        problem: `This stone is used by ${plural(used, "variant")}. Remove it there first.`,
      };
    await db.stone.deleteMany({ where: { id: stone.id, shop: shop.shop } });
    return redirect("/app");
  }

  const read = (name) =>
    String(form.get(name) ?? "")
      .trim()
      .slice(0, 80);
  const errors = {};
  const code = stone?.code ?? read("code").replace(/\s+/g, "-");
  if (!/^[\w.+-]{1,40}$/.test(code))
    errors.code = "Use letters, numbers and dashes, up to 40";
  else if (
    !stone &&
    (await db.stone.findUnique({
      where: { shop_code: { shop: shop.shop, code } },
    }))
  )
    errors.code = "You already have a stone with this ID";

  const { details, errors: detailErrors } = readDetails(read, stone);
  Object.assign(errors, detailErrors);
  const { slabs, error } = readSlabs(form);
  if (error || Object.keys(errors).length)
    return { errors, problem: error ?? Object.values(errors)[0] };

  const fields = { title: read("title") || code, ...details, slabs };
  if (stone) {
    await db.stone.updateMany({
      where: { id: stone.id, shop: shop.shop },
      data: fields,
    });
    return { ok: true, toast: "Saved. It applies at the next price update." };
  }
  const created = await db.stone.create({
    data: { shop: shop.shop, code, ...fields },
  });
  return {
    ok: true,
    toast: "Stone added. You can now use it on your products.",
    goTo: `/app/stones/${created.id}`,
  };
};

export default function Stone() {
  const { stone, currency } = useLoaderData();
  return (
    <StoneForm key={stone?.id ?? "new"} stone={stone} currency={currency} />
  );
}

function StoneForm({ stone, currency }) {
  return (
    <s-page heading={stone ? stone.code : "Add a stone"}>
      <s-link slot="breadcrumb-actions" href="/app">
        Dashboard
      </s-link>
      <SaveForm>
        {(errors) => (
          <>
            <s-section heading="Stone">
              <Fields>
                <s-text-field
                  label="Stone ID"
                  name="code"
                  value={stone?.code ?? ""}
                  disabled={on(stone)}
                  required
                  error={errors.code}
                  details={
                    stone
                      ? "The ID can't change once saved"
                      : "For example RD-VVS-EF. You will use it in Excel."
                  }
                />
                <s-text-field
                  label="Name"
                  name="title"
                  value={stone?.title ?? ""}
                />
              </Fields>
            </s-section>
            <StoneDetails stone={stone} errors={errors} />
            <s-section heading="Price by weight">
              <s-stack gap="base">
                <s-text color="subdued">
                  Weights are in carats for one stone. A stone exactly on a
                  boundary uses the lower range.
                </s-text>
                <WeightRanges saved={stone?.slabs} currency={currency} />
              </s-stack>
            </s-section>
          </>
        )}
      </SaveForm>
      {stone ? <DeleteStone /> : null}
    </s-page>
  );
}

// Starting stone type for a stone saved before stone types existed.
function savedKind(stone) {
  if (stone?.kind) return stone.kind;
  if (stone?.type === "moissanite") return "moissanite";
  return "";
}

function StoneDetails({ stone, errors }) {
  const [kind, setKind] = useState(savedKind(stone));
  const [placement, setPlacement] = useState(stone?.placement ?? "main");
  const options = stoneOptions({ kind, placement });
  // Saved grades only fit the placement they were saved for: a side stone's
  // "EF" is not a main stone colour.
  const same = (stone?.placement ?? "main") === placement;
  const saved = same ? (stone ?? {}) : {};
  const savedGrade = [saved.color, saved.clarity].filter(Boolean).join("/");

  // A dropdown of the guide's values. A value saved earlier as free text
  // stays selectable, so opening and saving an old stone never loses it.
  const choice = (name, label, list, saved) => (
    <Select label={label} name={name} value={saved ?? ""} error={errors[name]}>
      <s-option value="">Not set</s-option>
      {saved && !list.includes(saved) ? (
        <s-option value={saved}>{saved} (saved earlier)</s-option>
      ) : null}
      {list.map((value) => (
        <s-option key={value} value={value}>
          {value}
        </s-option>
      ))}
    </Select>
  );

  return (
    <s-section heading="Stone details">
      <s-stack gap="base">
        <s-text color="subdued">
          Values follow the jewellery value guide. Natural and lab-grown
          diamonds are priced as diamonds, and cubic zirconia as a gemstone.
        </s-text>
        <Fields>
          <Select
            label="Stone type"
            name="kind"
            value={kind}
            placeholder="Choose"
            required
            error={errors.kind}
            onInput={(event) => setKind(event.currentTarget.value)}
          >
            {STONE_KINDS.map((item) => (
              <s-option key={item.id} value={item.id}>
                {item.label}
              </s-option>
            ))}
          </Select>
          <Select
            label="Used as"
            name="placement"
            value={placement}
            onInput={(event) => setPlacement(event.currentTarget.value)}
          >
            {STONE_PLACEMENTS.map((item) => (
              <s-option key={item.id} value={item.id}>
                {item.label}
              </s-option>
            ))}
          </Select>
        </Fields>
        {/* Keyed so the dropdowns are rebuilt when their choices change. */}
        <Fields key={`${placement}-${kind}`}>
          {choice("shape", "Shape", options.shape, stone?.shape)}
          {placement === "side" ? (
            choice("grade", "Colour / clarity", options.grade, savedGrade)
          ) : (
            <>
              {choice("color", "Colour", options.color, saved.color)}
              {choice("clarity", "Clarity", options.clarity, saved.clarity)}
              {choice("cut", "Cut grade", options.cut, saved.cut)}
            </>
          )}
        </Fields>
      </s-stack>
    </s-section>
  );
}

function WeightRanges({ saved, currency }) {
  const [rows, setRows] = useState(() =>
    (saved?.length ? saved : [{}]).map((slab, id) => ({ id, ...slab })),
  );
  const addRow = () =>
    setRows((list) => [
      ...list,
      { id: Math.max(...list.map((row) => row.id)) + 1 },
    ]);

  return (
    <>
      {rows.map((row) => (
        <s-grid
          key={row.id}
          gridTemplateColumns="1fr 1fr 1fr auto"
          gap="small-200"
          alignItems="end"
        >
          <NumberInput
            label="From (ct)"
            name={`slab.${row.id}.from`}
            value={row.from}
            step={0.01}
          />
          <NumberInput
            label="To (ct)"
            name={`slab.${row.id}.to`}
            value={row.to}
            step={0.01}
          />
          <NumberInput
            label="Price per carat"
            name={`slab.${row.id}.price`}
            value={row.price}
            suffix={currency}
          />
          <s-button
            icon="delete"
            accessibilityLabel="Remove this range"
            disabled={on(rows.length === 1)}
            onClick={() =>
              setRows((list) => list.filter((item) => item.id !== row.id))
            }
          />
        </s-grid>
      ))}
      <s-stack direction="inline">
        <s-button icon="plus" onClick={addRow}>
          Add a range
        </s-button>
      </s-stack>
    </>
  );
}

function DeleteStone() {
  const fetcher = useFetcher();
  const [asking, setAsking] = useState(false);
  return (
    <s-section heading="Delete">
      <s-stack gap="base">
        {fetcher.data?.problem ? (
          <s-banner tone="critical" heading="Not deleted">
            {fetcher.data.problem}
          </s-banner>
        ) : null}
        <s-stack direction="inline" gap="base" alignItems="center">
          <s-button
            tone="critical"
            loading={on(fetcher.state !== "idle")}
            onClick={() => {
              if (!asking) setAsking(true);
              else fetcher.submit({ intent: "delete" }, { method: "post" });
            }}
          >
            {asking ? "Yes, delete it" : "Delete this stone"}
          </s-button>
          {asking ? <s-text>This can&apos;t be undone.</s-text> : null}
        </s-stack>
      </s-stack>
    </s-section>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
