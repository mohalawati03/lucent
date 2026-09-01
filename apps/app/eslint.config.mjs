import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", ".next-build/**", "out/**", "build/**", "next-env.d.ts"]),
  {
    // Stock shadcn kit files — kept in sync with upstream.
    files: ["src/components/ui/**"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    // Payment-gateway adapters are typed throwing stubs (step 14) whose method
    // parameters are the PaymentProvider interface contract the Thawani/Tap
    // builders fill in; underscore-prefixed args are intentionally unused until
    // then.
    files: ["src/lib/payments/gateway/providers/**"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
])

export default eslintConfig
