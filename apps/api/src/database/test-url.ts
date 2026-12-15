// Shared by Prisma CLI and the Node test runner before any database access.
export function testDatabaseUrl(value: string | undefined): string {
  if (value && URL.canParse(value)) {
    const url = new URL(value);
    if (
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      url.pathname === "/mise_test" &&
      !url.search &&
      !url.hash
    )
      return url.href;
  }
  throw new Error(
    "TEST_DATABASE_URL must point to local mise_test without parameters",
  );
}
