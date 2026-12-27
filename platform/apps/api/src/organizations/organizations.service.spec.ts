import { hasRole, CreateOrganization, InviteMember, AcceptInvitation } from "@sheszo/contracts";
describe("RBAC + contracts", () => {
  it("role ranking", () => { expect(hasRole("owner","admin")).toBe(true); expect(hasRole("staff","admin")).toBe(false); expect(hasRole("read_only","read_only")).toBe(true); });
  it("validates organization + pilot vertical", () => {
    expect(CreateOrganization.parse({name:"Acme HVAC",slug:"acme-hvac",vertical:"home_services"}).vertical).toBe("home_services");
    expect(() => CreateOrganization.parse({name:"x",slug:"Bad Slug"})).toThrow();
  });
  it("normalizes invite email, validates timezone + accept token, rejects unknown fields", () => {
    expect(InviteMember.parse({ email: "  Person@Example.COM " }).email).toBe("person@example.com");
    expect(() => CreateOrganization.parse({ name: "Acme", slug: "acme", timezone: "Mars/Olympus" })).toThrow();
    expect(() => CreateOrganization.parse({ name: "Acme", slug: "acme", extra: 1 })).toThrow();
    expect(AcceptInvitation.parse({ token: "a".repeat(64) }).token).toHaveLength(64);
    expect(() => AcceptInvitation.parse({ token: "short" })).toThrow();
  });
});
