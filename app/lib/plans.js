// Plans differ only in how many variants they price and the support level.
// Every plan includes every feature. Prices are in USD; yearly billing is 10%
// off the monthly price. Keep these in step with the plans in the Partner
// Dashboard (Shopify App Pricing) and the App Store listing.
const ALL_FEATURES = {
  automation: true,
  breakup: true,
  spreadsheet: true,
  stones: true,
  floors: true,
};

export const PLANS = {
  starter: {
    id: "starter",
    label: "Starter",
    variants: 25000,
    support: "Email support",
    monthly: 21,
    yearlyPerMonth: 18.9,
    yearly: 226.8,
    ...ALL_FEATURES,
  },
  growth: {
    id: "growth",
    label: "Growth",
    variants: 50000,
    support: "Priority support",
    monthly: 35,
    yearlyPerMonth: 31.5,
    yearly: 378,
    ...ALL_FEATURES,
  },
  scale: {
    id: "scale",
    label: "Scale",
    variants: 100000,
    support: "Priority support",
    monthly: 70,
    yearlyPerMonth: 63,
    yearly: 756,
    ...ALL_FEATURES,
  },
};

// Largest first, so a handle such as "scale-yearly" is matched to Scale.
export const PLAN_ORDER = [PLANS.scale, PLANS.growth, PLANS.starter];

export const PLAN_FEATURES = [
  ["automation", "Automatic price updates"],
  ["stones", "Stone price list"],
  ["floors", "Lowest metal rates"],
  ["breakup", "Price breakup on product pages"],
  ["spreadsheet", "Excel and CSV import and export"],
];

// Settings as they apply on this plan. Lowest rates only count on plans that
// include them, even if they were saved before a downgrade.
export function settingsForPlan(settings, plan) {
  return plan.floors ? settings : { ...settings, floorsEnabled: false };
}
