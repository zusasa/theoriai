# Embed system & CDN — root cause and owner steps

## Root cause (verified in repo)
The landing-page snippet generator emitted
`https://cdn.sheszo.app/widget.js` with `data-business="<slug>" data-color="…"`,
but **cdn.sheszo.app was never configured or deployed by us** — no domain/DNS
access was supplied, and the API loader only understood a hashed key /
install id, not a business slug. So the snippet could not load anywhere.

## What works now (local/API-served)
- Loader served by the API at `/v1/widget.js` (snippet src), reads
  `data-business` (slug, resolved server-side — routing only),
  `data-color`, optional `data-position`, `data-sheszo-install`, `data-api`.
- Duplicate-init guard, Shadow DOM isolation, graceful failure, launcher +
  full chat UI (logo/name/welcome/history/input/send/online-offline/typing/
  timestamps/connection+error/mobile/minimize/close), visitor session in
  localStorage (hashed server-side), conversation/message persistence,
  polling fallback with reconnect backoff, delivery states, rate limits,
  textContent sanitization, permissive CORS for the public chat routes only.
- Developer panel **Verify installation** runs per-check probes (script URL,
  installation enabled, business/config, agent published, API, isolated test
  conversation).
- External test page: `platform/apps/widget/embed-test.html` (serve it from
  any origin with the snippet pointed at a running API).

## Owner steps to make cdn.sheszo.app real (not done, not claimed live)
1. Own/control `sheszo.app` DNS; add the domain in Firebase Hosting
   (Console → Hosting → Add custom domain → `cdn.sheszo.app`).
2. Create the DNS records Firebase shows (typically a CNAME/TXT + A records
   for verification/SSL). Wait for SSL provisioning.
3. Build the widget bundle into `platform/apps/widget/public/widget.js`
   (versioned copies `widget-<version>.js` for immutable caching) and deploy
   Hosting only: `firebase deploy --only hosting` (owner-approved deploy).
4. Set `PUBLIC_WIDGET_URL=https://cdn.sheszo.app/widget.js` on the API so
   generated snippets use the CDN; keep `data-api` pointing at the API.
5. Re-run Developer panel → Verify installation on a real external page.
Until then snippets use the API-served loader URL and work without the CDN.
