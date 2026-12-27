import { updateProfileSchema } from "./profile.service";
describe("profile update validation", () => {
  it("accepts display name and https avatar", () => {
    expect(updateProfileSchema.parse({ displayName: " Kenya ", avatarUrl: "https://example.com/a.png" }))
      .toEqual({ displayName: "Kenya", avatarUrl: "https://example.com/a.png" });
  });
  it("rejects http avatar, unknown fields, and empty update", () => {
    expect(() => updateProfileSchema.parse({ avatarUrl: "http://example.com/a.png" })).toThrow();
    expect(() => updateProfileSchema.parse({ role: "owner" })).toThrow();
    expect(() => updateProfileSchema.parse({})).toThrow();
  });
  it("allows clearing avatar", () => {
    expect(updateProfileSchema.parse({ avatarUrl: null })).toEqual({ avatarUrl: null });
  });
});
