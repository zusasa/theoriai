import { isPlatformAdmin, platformAdminEmails } from "./platform-admin";
const env = { PLATFORM_ADMIN_EMAILS: "sheszo@gmail.com, zedzure@gmail.com, incomplete@gmail" } as NodeJS.ProcessEnv;
describe("platform admin allowlist", () => {
  it("keeps only complete emails; incomplete entry grants nothing", () => {
    expect(platformAdminEmails(env)).toEqual(["sheszo@gmail.com", "zedzure@gmail.com"]);
    expect(isPlatformAdmin({ uid: "1", email: "incomplete@gmail", emailVerified: true }, env)).toBe(false);
  });
  it("requires verified email claim", () => {
    expect(isPlatformAdmin({ uid: "2", email: "Sheszo@gmail.com", emailVerified: true }, env)).toBe(true);
    expect(isPlatformAdmin({ uid: "3", email: "zedzure@gmail.com", emailVerified: true }, env)).toBe(true);
    expect(isPlatformAdmin({ uid: "2", email: "sheszo@gmail.com", emailVerified: false }, env)).toBe(false);
    expect(isPlatformAdmin({ uid: "2", email: "sheszo@gmail.com" }, env)).toBe(false);
  });
});
