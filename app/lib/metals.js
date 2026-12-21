// Metal names, gold purities and the rate keys used across the app.
// Safe to import from both the server and the browser.

export const METALS = [
  { id: "gold", label: "Gold" },
  { id: "silver", label: "Silver" },
  { id: "platinum", label: "Platinum" },
  { id: "palladium", label: "Palladium" },
];

export const METAL_IDS = METALS.map((metal) => metal.id);

export const KARATS = [24, 22, 21, 18, 14, 10, 9, 8];

export const DEFAULT_PURITY_PERCENT = {
  24: 100,
  22: 91.667,
  21: 87.5,
  18: 75,
  14: 58.334,
  10: 41.667,
  9: 37.5,
  8: 33.334,
};

export const STONE_TYPES = [
  { id: "diamond", label: "Diamond" },
  { id: "moissanite", label: "Moissanite" },
  { id: "gemstone", label: "Gemstone" },
];

// Stone list values, from the "Jewellery Metafields – Value Guide".

// What a stone is. `type` is how it is priced (a STONE_TYPES id), which is
// also its row in the price breakup.
export const STONE_KINDS = [
  { id: "natural-diamond", label: "Natural diamond", type: "diamond" },
  { id: "lab-grown-diamond", label: "Lab-grown diamond", type: "diamond" },
  { id: "moissanite", label: "Moissanite", type: "moissanite" },
  { id: "cubic-zirconia", label: "Cubic zirconia", type: "gemstone" },
  { id: "gemstone", label: "Other gemstone", type: "gemstone" },
];

export const STONE_PLACEMENTS = [
  { id: "main", label: "Main stone" },
  { id: "side", label: "Side stones" },
];

export const STONE_SHAPES = {
  main: [
    "Round",
    "Oval",
    "Princess",
    "Emerald",
    "Cushion",
    "Pear",
    "Marquise",
    "Radiant",
    "Asscher",
    "Heart",
  ],
  side: [
    "Round",
    "Baguette",
    "Tapered Baguette",
    "Princess",
    "Marquise",
    "Pear",
    "Mixed",
  ],
};

export const STONE_COLORS = ["D", "E", "F", "G", "H", "I", "J"];
// Only lab-grown diamonds come in these.
export const FANCY_COLORS = ["Fancy Yellow", "Fancy Pink", "Fancy Blue"];
export const STONE_CLARITIES = [
  "FL",
  "IF",
  "VVS1",
  "VVS2",
  "VS1",
  "VS2",
  "SI1",
  "SI2",
  "I1",
];
export const CUT_GRADES = ["Ideal", "Excellent", "Very Good", "Good"];
// Side stones are graded as a colour range and a clarity range together.
export const SIDE_GRADES = [
  "EF/VVS",
  "EF/VS",
  "FG/VS",
  "GH/VS-SI",
  "GH/SI",
  "HI/SI",
  "IJ/SI-I",
];

export function stoneKind(id) {
  return STONE_KINDS.find((kind) => kind.id === id) ?? null;
}

// The choices for one stone's details. Shown as dropdowns on the stone page
// and used to check what is saved.
export function stoneOptions({ kind, placement }) {
  if (placement === "side")
    return { shape: STONE_SHAPES.side, grade: SIDE_GRADES };
  return {
    shape: STONE_SHAPES.main,
    color:
      kind === "lab-grown-diamond"
        ? [...STONE_COLORS, ...FANCY_COLORS]
        : STONE_COLORS,
    clarity: STONE_CLARITIES,
    cut: CUT_GRADES,
  };
}

// "Natural diamond · Round · G VS1 · Excellent" or "Lab-grown diamond ·
// Side stones · Round · EF/VVS". Stones saved before kinds existed show
// their price type, such as "Diamond".
export function stoneSummary(stone) {
  const kind =
    stoneKind(stone.kind)?.label ??
    STONE_TYPES.find((type) => type.id === stone.type)?.label ??
    stone.type;
  const side = stone.placement === "side";
  const grade = side
    ? [stone.color, stone.clarity].filter(Boolean).join("/")
    : [stone.color, stone.clarity].filter(Boolean).join(" ");
  return [kind, side && "Side stones", stone.shape, grade, !side && stone.cut]
    .filter(Boolean)
    .join(" · ");
}

export function metalLabel(id) {
  return METALS.find((metal) => metal.id === id)?.label ?? id;
}

// "gold24", "gold18", "silver", "platinum", "palladium"
export function rateKey(metal, purity) {
  return metal === "gold" ? `gold${purity}` : metal;
}

export function rateKeyLabel(key) {
  const gold = /^gold(\d+)$/.exec(key);
  return gold ? `Gold ${gold[1]}K` : metalLabel(key);
}

// Every rate the store uses, in display order. 24K is always first because the
// other gold rates are worked out from it.
export function activeRateKeys(settings) {
  const karats = KARATS.filter(
    (karat) => karat === 24 || settings.purities[karat]?.enabled,
  );
  return [
    ...karats.map((karat) => `gold${karat}`),
    "silver",
    "platinum",
    "palladium",
  ];
}

export function enabledKarats(settings) {
  return KARATS.filter(
    (karat) => karat === 24 || settings.purities[karat]?.enabled,
  );
}
