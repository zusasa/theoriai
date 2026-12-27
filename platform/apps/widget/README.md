# Sheszo website widget (embeddable)
Embed on a customer site (public key from Admin Studio / channel-endpoints API; only its hash is stored server-side):
```html
<script src="https://YOUR_API_HOST/v1/widget.js" data-sheszo-key="shz_pub_..." data-api="https://YOUR_API_HOST/v1" async></script>
```
Branding/greeting/languages come from the published agent config via `GET /v1/widget/:publicKey/config`.
Chat posts to `POST /v1/widget/:publicKey/messages` (rate-limited, hashed-key auth, CORS).
Conversation history persists server-side per visitor session id (localStorage) and in the unified inbox.
