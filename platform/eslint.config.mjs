// Flat ESLint config. ESLint is not yet in the verified dependency set;
// add eslint + @typescript-eslint when the pnpm migration lands (see README).
export default [
  { ignores: ["**/dist/**", "**/node_modules/**"] },
  { files: ["**/*.ts"], rules: { "no-console": "warn" } },
];
