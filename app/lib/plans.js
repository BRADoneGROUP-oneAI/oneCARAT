// Plans differ only in how many variants they price and the support level.
// Every plan includes every feature. Prices are in USD; yearly billing is
// about 10% off the monthly price.
//
// Each key is the plan's handle in Shopify App Pricing, and each label is its
// name there. Shopify does not let either change once a plan is created, so
// these must match the Partner Dashboard exactly: basic, standard, growth.
const ALL_FEATURES = {
  automation: true,
  breakup: true,
  spreadsheet: true,
  stones: true,
  floors: true,
};

export const PLANS = {
  basic: {
    id: "basic",
    label: "Basic",
    variants: 25000,
    support: "Email support",
    monthly: 21,
    yearlyPerMonth: 18.92,
    yearly: 227,
    ...ALL_FEATURES,
  },
  standard: {
    id: "standard",
    label: "Standard",
    variants: 50000,
    support: "Priority support",
    monthly: 35,
    yearlyPerMonth: 31.5,
    yearly: 378,
    ...ALL_FEATURES,
  },
  growth: {
    id: "growth",
    label: "Growth",
    variants: 100000,
    support: "Priority support",
    monthly: 70,
    yearlyPerMonth: 63,
    yearly: 756,
    ...ALL_FEATURES,
  },
};

// The plan for a subscription handle. Handles match exactly: "growth" is
// Growth, and an unknown handle such as a private test plan is no plan.
export function planForHandle(handle) {
  const key = String(handle ?? "").toLowerCase();
  return Object.hasOwn(PLANS, key) ? PLANS[key] : null;
}

// The next bigger plan, or null on the biggest.
export function nextPlan(plan) {
  return (
    Object.values(PLANS)
      .filter((each) => each.variants > plan.variants)
      .sort((a, b) => a.variants - b.variants)[0] ?? null
  );
}

// What every plan includes. Shown on the plan page, and the same points go in
// the Pricing section of the App Store listing, so keep the two in step.
export const SHARED_POINTS = [
  "Automatic updates from live metal rates",
  "Gold, silver, platinum and palladium",
  "Excel and CSV import and export",
  "Stone list priced by carat weight",
  "Price breakup and metal rate bar",
  "Undo, rate locks and update history",
];

// The points for one plan: its limit first, its support last.
export function planPoints(plan) {
  return [
    `Up to ${plan.variants.toLocaleString("en-US")} variants`,
    ...SHARED_POINTS,
    plan.support,
  ];
}

// Settings as they apply on this plan. Lowest rates only count on plans that
// include them, even if they were saved before a downgrade.
export function settingsForPlan(settings, plan) {
  return plan.floors ? settings : { ...settings, floorsEnabled: false };
}
