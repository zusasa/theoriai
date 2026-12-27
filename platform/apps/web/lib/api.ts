/**
 * API client — frontend calls the Sheszo API only, never the database.
 * Auth: Firebase ID token when NEXT_PUBLIC_FIREBASE_* is configured
 * (Google sign-in); otherwise documented dev mode sends x-dev-* headers
 * matching the API's AUTH_DISABLED local bypass (never in production).
 */
const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/v1";
export const DEV_AUTH = process.env.NEXT_PUBLIC_DEV_AUTH === "true";

async function authHeaders(): Promise<Record<string, string>> {
  if (DEV_AUTH) return { "x-dev-user-id": "dev-owner", "x-dev-email": "dev@sheszo.local" };
  const { initializeApp, getApps } = await import("firebase/app");
  const { getAuth } = await import("firebase/auth");
  if (!getApps().length) initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const user = getAuth().currentUser;
  if (!user) throw new Error("Sign in required");
  return { authorization: `Bearer ${await user.getIdToken()}` };
}
export async function signInWithGoogle() {
  const { initializeApp, getApps } = await import("firebase/app");
  const { getAuth, GoogleAuthProvider, signInWithPopup } = await import("firebase/auth");
  if (!getApps().length) initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  await signInWithPopup(getAuth(), new GoogleAuthProvider());
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(await authHeaders()), ...init.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ? JSON.stringify(body.message) : `API ${res.status}`);
  return body as T;
}
