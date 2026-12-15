import { testDatabaseUrl } from "../src/database/test-url.ts";

process.env.NODE_ENV = "test";
const url = process.env.TEST_DATABASE_URL
  ? testDatabaseUrl(process.env.TEST_DATABASE_URL)
  : "";
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;
