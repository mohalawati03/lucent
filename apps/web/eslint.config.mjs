import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // the local build's own folder (next.config.ts splits build from dev
    // so OneDrive cannot corrupt a live dev server) — generated, never linted
    ".next-build/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    // Stock shadcn kit files — kept in sync with upstream, not held to
    // project-only lint rules.
    files: ["src/components/ui/**", "src/hooks/use-mobile.ts"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
