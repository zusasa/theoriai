# Sheszo Firebase Backend

Deploy after Romello completes Console + domain:

```bash
firebase functions:secrets:set GOOGLE_CLIENT_ID
firebase functions:secrets:set GOOGLE_CLIENT_SECRET
firebase functions:secrets:set GOOGLE_REDIRECT_URI
firebase functions:secrets:set SHESZO_VAULT_KEY # base64 32-byte key; migrate to KMS envelope encryption for production scale
firebase deploy --only functions,firestore:rules,storage
```

Endpoints: `googleOAuthStart`, `googleOAuthCallback`, `gatewayExecute`, `mcp`. First live tools: Calendar list_events + Gmail search (read-only, minimum scopes). Refresh tokens AES-256-GCM encrypted server-side; never returned to browser.
