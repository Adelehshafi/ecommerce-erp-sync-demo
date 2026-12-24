import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  tseslint.configs.strict,
  hooks.configs.flat.recommended,
  {
    files: ["tests/browser.mjs"],
    languageOptions: { globals: Object.fromEntries(["URL", "process", "console", "document", "getComputedStyle", "innerWidth"].map((name) => [name, "readonly"])) },
  },
  // Shared by the portfolio demos and written for the browser only.
  { files: ["src/lib/demo-kit.js"], rules: { "no-undef": "off" } },
  { rules: { "@typescript-eslint/no-non-null-assertion": "off" } },
);
