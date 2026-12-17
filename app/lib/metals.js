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
