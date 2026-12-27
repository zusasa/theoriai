import { isBusinessEntitled, upgradeRequired } from "./entitlement";
describe("entitlements", () => {
  it("personal owner without subscription is gated", () =>
    expect(isBusinessEntitled({ ownerAccountType: "personal" })).toBe(false));
  it("business owner entitled", () =>
    expect(isBusinessEntitled({ ownerAccountType: "business" })).toBe(true));
  it("legacy owner (no account type) entitled", () =>
    expect(isBusinessEntitled({ ownerAccountType: null })).toBe(true));
  it("trial/active subscription entitled even if personal", () => {
    expect(isBusinessEntitled({ ownerAccountType: "personal", subscriptionStatus: "trial" })).toBe(true);
    expect(isBusinessEntitled({ ownerAccountType: "personal", subscriptionStatus: "active" })).toBe(true);
    expect(isBusinessEntitled({ ownerAccountType: "personal", subscriptionStatus: "canceled" })).toBe(false);
  });
  it("upgrade error carries code", () => {
    const e: any = upgradeRequired("publishing");
    expect(e.getStatus()).toBe(403);
    expect(e.getResponse().code).toBe("upgrade_required");
  });
});
