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
  const user = await waitForAuthUser();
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
  if (!res.ok) {
    const msg = body?.message;
    if (msg?.code === "upgrade_required" || body?.code === "upgrade_required") {
      window.dispatchEvent(new CustomEvent("sheszo:upgrade-required",
        { detail: msg?.message ?? "Upgrade to a business account to use this feature." }));
      throw new Error(msg?.message ?? "Upgrade to a business account to use this feature.");
    }
    throw new Error(msg ? (typeof msg === "string" ? msg : JSON.stringify(msg)) : `API ${res.status}`);
  }
  return body as T;
}

async function firebaseAuth() {
  const { initializeApp, getApps } = await import("firebase/app");
  const { getAuth } = await import("firebase/auth");
  if (!getApps().length) initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  return getAuth();
}
export async function signUpWithEmail(email: string, password: string) {
  const { createUserWithEmailAndPassword, sendEmailVerification } = await import("firebase/auth");
  const cred = await createUserWithEmailAndPassword(await firebaseAuth(), email, password);
  await sendEmailVerification(cred.user);
  return cred.user;
}
export async function signInWithEmail(email: string, password: string) {
  const { signInWithEmailAndPassword } = await import("firebase/auth");
  return (await signInWithEmailAndPassword(await firebaseAuth(), email, password)).user;
}
export async function resendVerification() {
  const { sendEmailVerification } = await import("firebase/auth");
  const user = (await firebaseAuth()).currentUser;
  if (!user) throw new Error("Sign in first");
  await sendEmailVerification(user);
}
export async function sendPasswordReset(email: string) {
  const { sendPasswordResetEmail } = await import("firebase/auth");
  await sendPasswordResetEmail(await firebaseAuth(), email);
}
/**
 * Wait for Firebase to restore the persisted session. Reading
 * auth.currentUser immediately on page load races session restore and
 * returns null for a signed-in user — that race skipped onboarding.
 */
export async function waitForAuthUser(): Promise<any | null> {
  if (DEV_AUTH) return { email: "dev@sheszo.local", emailVerified: true, uid: "dev-owner" };
  const auth = await firebaseAuth();
  if (auth.currentUser) return auth.currentUser;
  const { onAuthStateChanged } = await import("firebase/auth");
  return new Promise((resolve) => {
    const timer = setTimeout(() => { unsub(); resolve(auth.currentUser); }, 4000);
    const unsub = onAuthStateChanged(auth, (user: any) => {
      clearTimeout(timer); unsub(); resolve(user);
    });
  });
}
/** Subscribe to sign-in/sign-out so routing reacts to account creation. */
export async function subscribeAuth(cb: (user: any | null) => void): Promise<() => void> {
  if (DEV_AUTH) { cb({ email: "dev@sheszo.local", emailVerified: true, uid: "dev-owner" }); return () => {}; }
  const auth = await firebaseAuth();
  const { onAuthStateChanged } = await import("firebase/auth");
  return onAuthStateChanged(auth, cb);
}
export async function currentUserState() {
  if (DEV_AUTH) return { email: "dev@sheszo.local", emailVerified: true };
  const user = await waitForAuthUser();
  if (!user) return null;
  await user.reload().catch(() => undefined);
  return { email: user.email, emailVerified: user.emailVerified };
}

/** Landing (marketing) base for Community/Blog/Home links. */
export const LANDING_BASE = (process.env.NEXT_PUBLIC_LANDING_URL ?? "").replace(/\/$/, "");
export const landingLink = (hash: string) => `${LANDING_BASE}/#${hash}`;

export async function firebaseProfile() {
  if (DEV_AUTH) return null;
  const user = (await firebaseAuth()).currentUser;
  if (!user) return null;
  return { displayName: user.displayName, email: user.email, photoURL: user.photoURL, emailVerified: user.emailVerified };
}
export async function signOutUser() {
  localStorage.removeItem("sheszo.demoSession");
  localStorage.removeItem("sheszo.orgId");
  localStorage.removeItem("sheszo.businessId");
  if (DEV_AUTH) return;
  const { signOut } = await import("firebase/auth");
  await signOut(await firebaseAuth()).catch(() => undefined);
}
/** Upload avatar to Firebase Storage when a bucket is configured; returns download URL. */
export async function uploadAvatar(file: File): Promise<string> {
  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!bucket || DEV_AUTH) throw new Error("Photo upload needs Firebase Storage configured (NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET).");
  const user = (await firebaseAuth()).currentUser;
  if (!user) throw new Error("Sign in first");
  const { getStorage, ref, uploadBytes, getDownloadURL } = await import("firebase/storage");
  const { getApp } = await import("firebase/app");
  const path = `avatars/${user.uid}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
  const snap = await uploadBytes(ref(getStorage(getApp(), `gs://${bucket}`), path), file, { contentType: file.type });
  return getDownloadURL(snap.ref);
}
