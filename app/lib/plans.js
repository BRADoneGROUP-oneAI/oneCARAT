export const PLANS = {
  starter: {
    id: "starter",
    label: "Starter",
    variants: 2000,
    automation: false,
    breakup: false,
    spreadsheet: false,
    stones: false,
    floors: false,
  },
  basic: {
    id: "basic",
    label: "Basic",
    variants: 25000,
    automation: false,
    breakup: true,
    spreadsheet: true,
    stones: false,
    floors: false,
  },
  advanced: {
    id: "advanced",
    label: "Advanced",
    variants: 50000,
    automation: true,
    breakup: true,
    spreadsheet: true,
    stones: true,
    floors: true,
  },
};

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
