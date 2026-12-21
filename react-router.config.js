import { readFileSync } from "node:fs";
import process from "node:process";

// React Router refuses a form submission when the browser's Origin header does
// not match the request URL. Our hosts (Railway, and the Cloudflare tunnel in
// `shopify app dev`) end HTTPS before the app, so the app sees http:// while
// the browser sends https://, and every button that saves something failed
// with "Bad Request". The check compares host names against this list, so
// naming the app's own host keeps the protection against other sites.
function appHosts() {
  const urls = [process.env.SHOPIFY_APP_URL, process.env.HOST];
  try {
    const toml = readFileSync(new URL("./shopify.app.toml", import.meta.url), "utf8");
    urls.push(/^application_url\s*=\s*"([^"]+)"/m.exec(toml)?.[1]);
  } catch {
    // No app config: rely on the environment.
  }
  const hosts = new Set();
  for (const url of urls) {
    try {
      if (url) hosts.add(new URL(url).host);
    } catch {
      // Not a URL (HOST can be a bare name): skip it.
    }
  }
  return [...hosts];
}

/** @type {import("@react-router/dev/config").Config} */
export default {
  allowedActionOrigins: appHosts(),
};
