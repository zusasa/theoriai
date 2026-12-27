/**
 * Post-auth routing decision — pure and unit-tested (scripts/test-routing.mjs).
 * A real signed-in user always goes through onboarding until it is
 * completed; a demo session never skips onboarding for a real user.
 */
export interface OnboardingProgressLike {
  status?: string | null;
  current_step?: number | null;
  organization_id?: string | null;
  business_id?: string | null;
  account_type?: "personal" | "business" | null;
}
export interface RouteInput {
  signedIn: boolean;
  emailVerified: boolean;
  devAuth?: boolean;
  demoSession?: boolean;
  progress?: OnboardingProgressLike | null;
  organizationCount?: number;
}
export type RouteDecision =
  | { view: "onboarding"; step: number; reason: string }
  | { view: "dashboard"; reason: string }
  | { view: "personal-home"; reason: string };

export function decideRoute(input: RouteInput): RouteDecision {
  // Demo-only session (no real account): dashboard demo is fine.
  if (!input.signedIn && input.demoSession)
    return { view: "dashboard", reason: "demo-session" };
  // Signed out: onboarding step 1 is the create-account entry.
  if (!input.signedIn && !input.devAuth)
    return { view: "onboarding", step: 1, reason: "signed-out" };
  const p = input.progress ?? null;
  if (p?.status === "completed")
    return p.account_type === "personal"
      ? { view: "personal-home", reason: "personal-completed" }
      : { view: "dashboard", reason: "onboarding-completed" };
  // Existing business owner from before onboarding tracking: don't trap them.
  if (!p && (input.organizationCount ?? 0) > 0)
    return { view: "dashboard", reason: "existing-organization" };
  // Unverified email: verification lives inside onboarding step 1.
  if (!input.emailVerified && !input.devAuth)
    return { view: "onboarding", step: 1, reason: "verify-email" };
  // First step after account creation: choose personal or business.
  if (!p?.account_type)
    return { view: "onboarding", step: 2, reason: "choose-account-type" };
  if (p.account_type === "personal") {
    const step = Math.min(4, Math.max(3, p.current_step ?? 3));
    return { view: "onboarding", step, reason: "personal-resume" };
  }
  const step = Math.min(8, Math.max(3, p.current_step ?? 3));
  return { view: "onboarding", step, reason: "business-resume" };
}
