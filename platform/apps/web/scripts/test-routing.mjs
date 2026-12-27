/** Routing decision tests: node scripts/test-routing.mjs (needs typescript devDep). */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import ts from "typescript";

const src = readFileSync(new URL("../lib/routing.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { decideRoute } = await import(
  "data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

const cases = [
  ["new verified account -> onboarding step 2",
    { signedIn: true, emailVerified: true, progress: null, organizationCount: 0 },
    { view: "onboarding", step: 2 }],
  ["new unverified account -> verification step 1",
    { signedIn: true, emailVerified: false, progress: null },
    { view: "onboarding", step: 1 }],
  ["business incomplete resumes at saved step",
    { signedIn: true, emailVerified: true, progress: { status: "in_progress", current_step: 5, account_type: "business" } },
    { view: "onboarding", step: 5 }],
  ["no account type yet -> choice step 2",
    { signedIn: true, emailVerified: true, progress: { status: "in_progress", current_step: 2 } },
    { view: "onboarding", step: 2 }],
  ["personal incomplete -> profile step 3",
    { signedIn: true, emailVerified: true, progress: { status: "in_progress", current_step: 3, account_type: "personal" } },
    { view: "onboarding", step: 3 }],
  ["personal completed -> personal home",
    { signedIn: true, emailVerified: true, progress: { status: "completed", current_step: 4, account_type: "personal" } },
    { view: "personal-home" }],
  ["business completed -> dashboard",
    { signedIn: true, emailVerified: true, progress: { status: "completed", current_step: 8, account_type: "business" } },
    { view: "dashboard" }],
  ["completed -> dashboard",
    { signedIn: true, emailVerified: true, progress: { status: "completed", current_step: 7 } },
    { view: "dashboard" }],
  ["existing org without progress -> dashboard",
    { signedIn: true, emailVerified: true, progress: null, organizationCount: 1 },
    { view: "dashboard" }],
  ["demo-only session -> dashboard",
    { signedIn: false, emailVerified: false, demoSession: true },
    { view: "dashboard" }],
  ["demo flag does not skip onboarding for real user",
    { signedIn: true, emailVerified: true, demoSession: true, progress: null, organizationCount: 0 },
    { view: "onboarding", step: 2 }],
  ["signed out -> create account step 1",
    { signedIn: false, emailVerified: false },
    { view: "onboarding", step: 1 }],
];
let passed = 0;
for (const [name, input, expected] of cases) {
  const got = decideRoute(input);
  assert.equal(got.view, expected.view, name);
  if (expected.step) assert.equal(got.step, expected.step, name);
  passed++;
  console.log("ok -", name);
}
console.log(`${passed}/${cases.length} routing tests passed`);
