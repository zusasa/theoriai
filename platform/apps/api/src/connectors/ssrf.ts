/**
 * SSRF guard for outbound connector traffic. Adapters use fixed provider
 * base URLs; every outbound URL is still checked against an exact host
 * allowlist over https, with no embedded credentials and no IP literals,
 * so user-controlled input (calendar ids, queries) can never redirect a
 * request to an internal/metadata address. Redirects are refused by the
 * transport (redirect: "error").
 */
export const GOOGLE_ALLOWED_HOSTS = new Set([
  "oauth2.googleapis.com",
  "accounts.google.com",
  "www.googleapis.com",
  "gmail.googleapis.com",
]);
export function assertAllowedProviderUrl(rawUrl: string, allowedHosts: ReadonlySet<string>): URL {
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new Error("Outbound URL is not a valid URL"); }
  if (url.protocol !== "https:") throw new Error("Outbound connector requests must use https");
  if (url.username || url.password) throw new Error("Outbound URL must not embed credentials");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname) || url.hostname.includes(":"))
    throw new Error("Outbound URL must not use an IP literal host");
  if (!allowedHosts.has(url.hostname))
    throw new Error(`Outbound host ${url.hostname} is not on the provider allowlist`);
  return url;
}
