// BRAD NEXTGEN Live Gold Rates brand colours for Polaris, taken from bradonegroup.com: page
// #2a2930, cards and panels #222127, highlight green #87bc25. The whole app
// is dark, and buttons are green pills with dark text, as on the site.
//
// Polaris draws its components inside their own sealed-off areas. They read
// colours from settings named like --p-color-text-6e076, where the ending is
// a code for the Polaris build that Shopify serves. That code changes with
// each release, so it is read from the page here instead of being written
// down. If it can't be found, the app keeps Shopify's standard look.

const GREEN = "#87bc25";
const GREEN_HOVER = "#7aab21";
const GREEN_ACTIVE = "#6c971d";
const PAGE = "#2a2930";
const DARK = "#222127";
const INK = DARK;
// For the "variants not set up" banners.
const LIME = "#d3fb05";
const TEXT = "#f4f4f5";
const TEXT_SUBDUED = "rgba(255, 255, 255, 0.68)";
const TEXT_FAINT = "rgba(255, 255, 255, 0.4)";
const white = (alpha) => `rgba(255, 255, 255, ${alpha})`;

function rules(code) {
  const v = (name, value) => `--p-${name}-${code}: ${value};`;
  // Polaris also reads a few button-only settings named --s-button-...
  const b = (name, value) => `--s-button-${name}-${code}: ${value};`;

  // Dark surfaces, light text and icons, faint white borders.
  const dark = {
    "color-bg": PAGE,
    "color-bg-surface": DARK,
    "color-bg-surface-hover": "#2c2b32",
    "color-bg-surface-active": "#34333b",
    "color-bg-surface-secondary": "#2a2930",
    "color-bg-surface-secondary-hover": "#302f37",
    "color-bg-surface-secondary-active": "#36353d",
    "color-bg-surface-tertiary": "#302f37",
    "color-bg-surface-tertiary-hover": "#36353d",
    "color-bg-surface-tertiary-active": "#3c3b43",
    "color-bg-surface-disabled": white(0.04),
    "color-bg-fill": DARK,
    "color-bg-fill-hover": "#2c2b32",
    "color-bg-fill-active": "#34333b",
    "color-bg-fill-selected": "#34333b",
    "color-bg-fill-disabled": white(0.08),
    "color-bg-fill-tertiary": white(0.08),
    "color-bg-fill-tertiary-hover": white(0.12),
    "color-bg-fill-tertiary-active": white(0.16),
    "color-text": TEXT,
    "color-text-secondary": TEXT_SUBDUED,
    "color-text-tertiary": TEXT_SUBDUED,
    "color-text-disabled": TEXT_FAINT,
    "color-text-link": GREEN,
    "color-text-link-hover": GREEN_HOVER,
    "color-text-link-active": GREEN_ACTIVE,
    "color-icon": TEXT,
    "color-icon-hover": "#ffffff",
    "color-icon-active": "#ffffff",
    "color-icon-secondary": TEXT_SUBDUED,
    "color-icon-secondary-hover": TEXT,
    "color-icon-secondary-active": TEXT,
    "color-icon-tertiary": TEXT_FAINT,
    "color-icon-disabled": white(0.3),
    "color-border": white(0.14),
    "color-border-secondary": white(0.1),
    "color-border-disabled": white(0.08),
    "color-border-focus": GREEN,
    "color-input-bg-surface": white(0.05),
    "color-input-bg-surface-hover": white(0.08),
    "color-input-bg-surface-active": white(0.1),
    "color-input-border": white(0.24),
    "color-input-border-hover": white(0.4),
    "color-input-border-active": GREEN,
    "color-text-critical": "#ff9b9b",
    "color-text-critical-secondary": "#ff9b9b",
    "color-text-critical-hover": "#ffbdbd",
    "color-text-critical-active": "#ffd6d6",
    // Polaris's warning, success, info and caution text is dark, for white
    // cards. Lighter versions read on the dark cards.
    "color-text-warning": "#ffc95c",
    "color-text-caution": "#ffd96b",
    "color-text-success": "#a8d86b",
    "color-text-info": "#8fcbff",
  };
  const darkVars = Object.entries(dark)
    .map(([name, value]) => v(name, value))
    .join(" ");
  // Banners keep Polaris's light tinted backgrounds, so they need its dark
  // text back.
  const reset = Object.keys(dark)
    .map((name) => `--p-${name}-${code}: initial;`)
    .join(" ");

  // Set on body: Polaris puts its own values on the root element with a more
  // specific rule, and the nearer body setting wins for everything inside.
  return `
body {
  color-scheme: dark;
  ${darkVars}
  ${v("color-button-primary-bg", GREEN)}
  ${v("color-button-primary-bg-hover", GREEN_HOVER)}
  ${v("color-button-primary-bg-active", GREEN_ACTIVE)}
  ${v("color-button-primary-bg-disabled", white(0.1))}
  ${v("color-button-primary-text", INK)}
  ${v("color-button-primary-text-hover", INK)}
  ${v("color-button-primary-text-active", INK)}
  ${v("color-button-primary-text-disabled", TEXT_FAINT)}
  ${v("color-button-primary-disclosure", INK)}
  ${v("color-button-primary-disclosure-hover", INK)}
  ${v("color-button-primary-disclosure-active", INK)}
  ${v("color-button-gradient-bg-fill", "none")}
  ${v("color-bg-fill-brand", GREEN)}
  ${v("color-choice-bg-checked", GREEN)}
  ${v("color-choice-bg-checked-hover", GREEN_HOVER)}
  ${v("color-choice-icon", INK)}
  ${v("border-radius-container", "1.25rem")}
}
s-banner { ${reset} color-scheme: light; }

/* "Variants not set up" banners: brand lime, dark text, dark buttons. */
s-banner[data-brand="setup-gap"] {
  ${v("color-bg-fill-warning", LIME)}
  ${v("color-bg-surface", LIME)}
  ${v("color-bg-surface-caution", LIME)}
  ${v("color-bg-surface-warning", LIME)}
  ${v("color-text-caution", INK)}
  ${v("color-text-caution-secondary", INK)}
  ${v("color-text-warning", INK)}
  ${v("color-icon-caution", INK)}
  ${v("color-icon-warning", INK)}
  ${v("color-icon-caution-accent", INK)}
  ${v("color-text", INK)}
  ${v("color-text-secondary", INK)}
  ${v("color-icon", INK)}
  ${v("color-bg-fill-caution", INK)}
  ${v("color-bg-fill-caution-hover", "#34333b")}
  ${v("color-bg-fill-caution-active", "#34333b")}
}
s-banner[data-brand="setup-gap"] s-button {
  ${b("variant-secondary-background", INK)}
  ${b("variant-secondary-background-hover", "#34333b")}
  ${b("variant-secondary-background-active", "#34333b")}
  ${b("color", "#ffffff")}
  ${b("color-hover", "#ffffff")}
  ${b("color-active", "#ffffff")}
}

/* The upload box draws its own "Add files" button inside its sealed-off
   area, where the button rules above don't reach. Settings do pass in, so
   set the same green pill on the box itself. */
s-drop-zone {
  ${b("variant-secondary-background", GREEN)}
  ${b("variant-secondary-background-hover", GREEN_HOVER)}
  ${b("variant-secondary-background-active", GREEN_ACTIVE)}
  ${b("variant-secondary-box-shadow", "none")}
  ${b("variant-secondary-box-shadow-active", "none")}
  ${b("color", INK)}
  ${b("color-hover", INK)}
  ${b("color-active", INK)}
  ${v("color-button-bg-fill", GREEN)}
  ${v("color-button-bg-fill-hover", GREEN_HOVER)}
  ${v("color-button-bg-fill-active", GREEN_ACTIVE)}
  ${v("font-weight-button-label", "500")}
  ${v("color-border", white(0.3))}
  ${v("border-radius-action", "999px")}
}

/* Checkboxes and radio buttons: Polaris draws the empty box with a hairline
   border in the input border colour, which vanished on the dark cards. A
   brighter, thicker border and a faint fill make the empty box clear. */
:is(s-checkbox, s-choice-list, s-switch) {
  ${v("color-input-border", white(0.6))}
  ${v("color-input-border-hover", white(0.85))}
  ${v("color-bg-surface", white(0.06))}
  ${v("color-input-bg-surface-hover", white(0.12))}
  ${v("border-width-0165", "0.09375rem")}
  ${v("color-choice-bg-surface-disabled", white(0.12))}
  ${v("color-checkbox-bg-surface-disabled", white(0.12))}
}

/* A field with an error: Polaris fills it with light pink, made for white
   cards, so the white text typed into it vanished. A dark red tint and a red
   border keep the error clear and the text readable. Banners keep their own
   colours. */
:is(s-text-field, s-number-field, s-select, s-search-field, s-text-area, s-email-field, s-password-field, s-url-field, s-drop-zone) {
  ${v("color-bg-surface-critical", "rgba(255, 107, 107, 0.1)")}
  ${v("color-bg-surface-critical-hover", "rgba(255, 107, 107, 0.14)")}
  ${v("color-border-critical", "#ff6b6b")}
  ${v("color-border-critical-secondary", "#ff6b6b")}
}

/* Tables (products, variants, stones, history): bigger text than Polaris's
   12px, and names in white rather than link green. They turn green on
   hover, so they still read as links. */
s-table-cell {
  ${v("font-size-body-small", "0.875rem")}
  ${v("font-line-height-body-small", "1.25rem")}
  ${v("color-text-link", TEXT)}
  ${v("color-text-link-hover", GREEN)}
  ${v("color-text-link-active", GREEN_ACTIVE)}
}
s-table-header {
  ${v("font-size-body-small", "0.8125rem")}
  ${v("font-line-height-body-small", "1.25rem")}
}

/* Side-column sections have no card in the admin: they sit on the page. */
s-section[slot="aside"] { ${v("color-bg-surface", "transparent")} }

s-button { ${v("border-radius-action", "999px")} }

/* Shape and type from the website's buttons: taller pills, more room either
   side of the label, medium weight. Kept a little smaller than the site's
   48px so they still fit table rows and the side column. Tertiary (text)
   and icon-only buttons keep Polaris's size, so icon buttons stay round.
   (The site also lifts buttons on hover; Polaris buttons have no box of
   their own to move, so the glow below stands in for it.) */
s-button:not([variant="tertiary"], :empty) {
  ${v("height-700", "2.25rem")}
  ${v("space-150", "0.5rem")}
  ${v("font-size-button-label", "0.8125rem")}
  ${v("font-weight-button-label", "500")}
}
s-button:not([variant="tertiary"], [icon], :empty) {
  ${b("padding-inline-start", "1.125rem")}
  ${b("padding-inline-end", "1.125rem")}
}

/* Every regular button is a green pill with dark text, like the site's
   "Book a free growth audit". Text, icon-only and critical buttons keep
   their own look so they still read as different actions. */
s-button[variant="primary"] { ${b("shadow", "none")} }
s-button:not([variant="primary"], [variant="tertiary"], [tone="critical"], :empty) {
  ${b("variant-secondary-background", GREEN)}
  ${b("variant-secondary-background-hover", GREEN_HOVER)}
  ${b("variant-secondary-background-active", GREEN_ACTIVE)}
  ${b("variant-secondary-background-disabled", white(0.1))}
  ${b("variant-secondary-box-shadow", "none")}
  ${b("variant-secondary-box-shadow-active", "none")}
  ${b("color", INK)}
  ${b("color-hover", INK)}
  ${b("color-active", INK)}
}
/* A soft green glow on hover, as on the site. */
s-button[variant="primary"]:not([disabled]):hover {
  ${b("shadow", "0 10px 28px rgba(135, 188, 37, 0.4)")}
}
s-button:not([variant="primary"], [variant="tertiary"], [tone="critical"], :empty, [disabled]):hover {
  ${b("variant-secondary-box-shadow", "0 10px 28px rgba(135, 188, 37, 0.4)")}
}
/* Critical buttons, such as "Delete this stone": dark with a red outline. */
s-button[tone="critical"]:not([variant="primary"], [variant="tertiary"]) {
  ${v("color-button-bg-fill-critical", white(0.04))}
  ${v("color-button-bg-fill-critical-hover", "rgba(255, 107, 107, 0.12)")}
  ${v("color-button-bg-fill-critical-active", "rgba(255, 107, 107, 0.18)")}
  ${b("variant-secondary-box-shadow", "0 0 0 1px rgba(255, 155, 155, 0.55) inset")}
  ${b("variant-secondary-box-shadow-active", "0 0 0 1px rgba(255, 155, 155, 0.8) inset")}
}
/* Icon-only buttons, such as delete: a quiet light outline. */
s-button:empty:not([variant="tertiary"]) {
  ${b("variant-secondary-background", white(0.06))}
  ${b("variant-secondary-background-hover", white(0.12))}
  ${b("variant-secondary-box-shadow", `0 0 0 1px ${white(0.2)} inset`)}
}
`;
}

// The build code, read from the styles of a component already on the page.
function findBuildCode() {
  const found = [document, ...document.querySelectorAll("*")]
    .map((el) => el.shadowRoot)
    .filter(Boolean);
  for (const root of found) {
    for (const sheet of root.adoptedStyleSheets ?? []) {
      for (const rule of sheet.cssRules) {
        const match = /--p-space-400-([a-z0-9]+)[,)]/.exec(rule.cssText);
        if (match) return match[1];
      }
    }
  }
  return null;
}

export async function applyBrandTheme() {
  if (typeof document === "undefined") return;
  if (document.getElementById("onecarat-brand-theme")) return;
  await customElements.whenDefined("s-page");

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = findBuildCode();
    if (code) {
      const style = document.createElement("style");
      style.id = "onecarat-brand-theme";
      style.textContent = rules(code);
      document.head.append(style);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
