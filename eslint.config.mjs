import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["src/**/*.tsx"], rules: { "no-restricted-syntax": ["error", { selector: "JSXOpeningElement[name.name='select']", message: "Use the shared Dropdown component from src/components/ui/dropdown.tsx for value selection." }] } },
  globalIgnores([".next/**", "convex/_generated/**", "public/reprorelay-recorder-v1.js", ".opencode/**", ".agents/**", ".entire/**", "coverage/**", "artifacts/**", "next-env.d.ts"]),
]);
