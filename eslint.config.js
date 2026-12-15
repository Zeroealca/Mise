import tseslint from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", ".pnpm-store/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            "node:*",
            "@prisma/*",
            "@nestjs/*",
            "@mise/api",
            "@mise/api/*",
          ],
        },
      ],
    },
  },
];
