# Sheszo Admin Studio (Next.js + React + TypeScript)
Screens: Business profile, Words & scripts (AgentEditor: typed draft state,
generic update<K>, autosave PUT /v1/businesses/:businessId/configuration/draft
with expectedRevision, saving/saved/error/conflict states), Services & offers,
Rules & approvals, Workflows (honest empty state until definitions exist),
Preview & publish (preview EN/ES, publish confirmation, revision history,
rollback). Theme: white/black/sky-blue glass, day/night. No mock data — real
API calls with loading/empty/error states; frontend calls API only, never DB.
Auth: Firebase ID token (NEXT_PUBLIC_FIREBASE_* + Google sign-in) or documented
dev mode NEXT_PUBLIC_DEV_AUTH=true matching API AUTH_DISABLED locally.
Env: NEXT_PUBLIC_API_URL (default http://localhost:3001/v1).
Run: npm install && npm run build (verified) / npm run dev.

User profile (topbar): real profile from `GET /v1/me` (Firebase Auth/API),
editable display name + avatar photo upload to Firebase Storage when
`NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` is set, account list including the
labeled Kenya McCullough demo session (no privileges), Community/Blog links
via `NEXT_PUBLIC_LANDING_URL` (default relative `/#community`, `/#blog`),
and Log out (Firebase signOut + local session clear, toast/loader to Home).
