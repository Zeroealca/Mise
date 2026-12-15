import { defineConfig } from "prisma/config";
import { existsSync } from "node:fs";
import { testDatabaseUrl } from "./src/database/test-url.ts";

function migrationUrl() {
  if (
    process.env.NODE_ENV === "test" ||
    process.env.TEST_DATABASE_URL !== undefined
  ) {
    return testDatabaseUrl(process.env.TEST_DATABASE_URL);
  }
  if (
    !process.env.DATABASE_URL &&
    !process.env.DIRECT_URL &&
    existsSync("../../.env")
  )
    process.loadEnvFile("../../.env");
  const runtime = process.env.DATABASE_URL;
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  // Allow local Compose and generation in clean checkouts without secrets.
  if (
    runtime &&
    URL.canParse(runtime) &&
    ["localhost", "127.0.0.1"].includes(new URL(runtime).hostname)
  )
    return runtime;
  return "";
}
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: migrationUrl() },
});
