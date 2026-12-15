import tseslint from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", "apps/api/src/generated/**", ".pnpm-store/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            "node:*",
            "**/apps/api/**",
            "**/api/src/**",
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
