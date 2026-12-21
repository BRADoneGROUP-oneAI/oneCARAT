// oneCARAT brand colours for Polaris, taken from bradonegroup.com: page
// #2a2930, dark #222127, highlight green #87bc25. Buttons follow the site:
// green pills with dark text, and dark pills with a thin light outline.
//
// Polaris draws its components inside their own sealed-off areas. They read
// colours from settings named like --p-color-text-6e076, where the ending is
// a code for the Polaris build that Shopify serves. That code changes with
// each release, so it is read from the page here instead of being written
// down. If it can't be found, the app keeps Shopify's standard look.

const GREEN = "#87bc25";
const GREEN_HOVER = "#7aab21";
const GREEN_ACTIVE = "#6c971d";
const LIGHT = "#2a2930";
const DARK = "#222127";
const INK = DARK;
const LIGHT_TEXT = "#f4f4f5";
const LIGHT_TEXT_SUBDUED = "rgba(255, 255, 255, 0.72)";

function rules(code) {
  const v = (name, value) => `--p-${name}-${code}: ${value};`;
  // Polaris also reads a few button-only settings named --s-button-...
  const b = (name, value) => `--s-button-${name}-${code}: ${value};`;
  const outline = "0 0 0 1px rgba(255, 255, 255, 0.22) inset";
  // Text on the dark page: light. Links on the dark page: green.
  const onDark = [
    v("color-text", LIGHT_TEXT),
    v("color-text-secondary", LIGHT_TEXT_SUBDUED),
    v("color-text-tertiary", LIGHT_TEXT_SUBDUED),
    v("color-text-link", GREEN),
    v("color-text-link-hover", GREEN_HOVER),
    v("color-text-link-active", GREEN_ACTIVE),
    v("color-border-secondary", "rgba(255, 255, 255, 0.16)"),
  ].join(" ");
  // Back to Polaris's own colours, for content inside white cards.
  const reset = [
    "color-text",
    "color-text-secondary",
    "color-text-tertiary",
    "color-text-link",
    "color-text-link-hover",
    "color-text-link-active",
    "color-border-secondary",
  ]
    .map((name) => `--p-${name}-${code}: initial;`)
    .join(" ");

  // Set on body: Polaris puts its own values on the root element with a more
  // specific rule, and the nearer body setting wins for everything inside.
  return `
body {
  ${v("color-button-primary-bg", GREEN)}
  ${v("color-button-primary-bg-hover", GREEN_HOVER)}
  ${v("color-button-primary-bg-active", GREEN_ACTIVE)}
  ${v("color-button-primary-text", INK)}
  ${v("color-button-primary-text-hover", INK)}
  ${v("color-button-primary-text-active", INK)}
  ${v("color-button-primary-disclosure", INK)}
  ${v("color-button-primary-disclosure-hover", INK)}
  ${v("color-button-primary-disclosure-active", INK)}
  ${v("color-button-gradient-bg-fill", "none")}
  ${v("shadow-button-primary", "0 -1px 0 0 rgba(0, 0, 0, 0.25) inset")}
  ${v("color-bg-fill-brand", GREEN)}
  ${v("color-choice-bg-checked", GREEN)}
  ${v("color-choice-bg-checked-hover", GREEN_HOVER)}
  ${v("color-choice-icon", INK)}
  ${v("border-radius-container", "1.25rem")}
}
s-button { ${v("border-radius-action", "999px")} }

/* Shape and type from the website's buttons: taller pills, more room either
   side of the label, medium weight. Kept a little smaller than the site's
   48px so they still fit table rows and the side column. Tertiary (text)
   and icon-only buttons keep Polaris's size, so icon buttons stay round.
   (The site also lifts buttons on hover; Polaris buttons have no box of
   their own to move, so the glow and outline below stand in for it.) */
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

/* Primary: flat green, and a soft green glow on hover, as on the site. */
s-button[variant="primary"] { ${b("shadow", "none")} }
s-button[variant="primary"]:not([disabled]):hover {
  ${b("shadow", "0 10px 28px rgba(135, 188, 37, 0.4)")}
}

/* Secondary buttons look like the ones on the website: a dark pill, white
   text and a thin light outline. Tertiary and critical buttons keep theirs. */
s-button:not([variant="primary"], [variant="tertiary"], [tone="critical"]) {
  ${b("variant-secondary-background", DARK)}
  ${b("variant-secondary-background-hover", DARK)}
  ${b("variant-secondary-background-active", LIGHT)}
  ${b("variant-secondary-box-shadow", outline)}
  ${b("variant-secondary-box-shadow-active", outline)}
  ${b("color", "#ffffff")}
  ${b("color-hover", "#ffffff")}
  ${b("color-active", "#ffffff")}
}
/* On hover the outline brightens instead of the fill changing. */
s-button:not([variant="primary"], [variant="tertiary"], [tone="critical"], [disabled]):hover {
  ${b("variant-secondary-box-shadow", "0 0 0 1px rgba(255, 255, 255, 0.5) inset")}
}

/* Page and section headings sit on the dark page. */
s-page, s-section { ${onDark} }

/* Inside a main-column card the background is white again. */
s-section:not([slot="aside"]) > *, s-banner, s-modal, s-popover { ${reset} }

/* Side-column sections have no card in the admin, so they sit on the dark
   page too: no white strip behind them. */
s-section[slot="aside"] {
  ${v("color-bg-surface", "transparent")}
  ${v("color-input-bg-surface", "rgba(255, 255, 255, 0.06)")}
  ${v("color-input-bg-surface-hover", "rgba(255, 255, 255, 0.1)")}
  ${v("color-input-bg-surface-active", "rgba(255, 255, 255, 0.12)")}
  ${v("color-input-border", "rgba(255, 255, 255, 0.3)")}
  ${v("color-input-border-hover", "rgba(255, 255, 255, 0.5)")}
}
s-section[slot="aside"] :is(s-badge, s-button) { ${reset} }

/* Polaris draws disabled buttons with a faint dark fill and critical buttons
   in dark red, both made for white cards. On the dark side column they
   vanished, so a disabled button read as plain text and "Clear details" could
   not be seen. Lighter versions for the side column only. */
s-section[slot="aside"] s-button {
  ${v("color-button-primary-bg-disabled", "rgba(255, 255, 255, 0.14)")}
  ${v("color-button-primary-text-disabled", "rgba(255, 255, 255, 0.5)")}
  ${v("color-bg-fill-disabled", "rgba(255, 255, 255, 0.08)")}
  ${v("color-text-disabled", "rgba(255, 255, 255, 0.45)")}
  ${v("color-text-critical", "#ff9b9b")}
  ${v("color-text-critical-secondary", "#ff9b9b")}
  ${v("color-text-critical-hover", "#ffbdbd")}
  ${v("color-text-critical-active", "#ffd6d6")}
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
