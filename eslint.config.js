import js from "@eslint/js";
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "_private/**", "docs/**", ".claude/worktrees/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    plugins: { "import-x": importX },
    settings: {
      "import-x/parsers-next": [{ parser: tseslint.parser, extensions: [".ts", ".tsx"] }],
      "import-x/resolver-next": [createNodeResolver({ extensions: [".ts", ".tsx", ".js"] })],
    },
    // Packages from node_modules (the workspace packages too) are not followed: none imports the apps,
    // and each package's own files are checked when they are linted.
    rules: { "import-x/no-cycle": ["error", { ignoreExternal: true }] },
  },
  {
    // The web app's shared layers serve every feature folder, so they never import one. Assumes the
    // layers are flat folders (a single "../" leaves the layer); dynamic import() is not checked.
    files: ["apps/web/src/{ui,i18n,api}/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\./(?!(ui|i18n|api|test)/)",
              message: "ui/, i18n/ and api/ are shared by the feature folders and must not import them.",
            },
          ],
        },
      ],
    },
  },
);
