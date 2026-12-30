import { createHmac } from "node:crypto";
import { HttpException } from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/auth.module.js";
import type { PrismaService } from "../database/prisma.module.js";
import { retryTransaction } from "./active.js";

export function quota(): never {
  throw new HttpException({ reason: "quota" }, 429);
}

// Count attempts independently of the command transaction, including rejected codes.
// Serialize each rolling window in PostgreSQL. Keys never contain codes, IPs or user IDs.
export async function charge(
  db: PrismaService,
  req: AuthenticatedRequest,
  kind: "code" | "list",
) {
  const key = (dimension: string, value: string) =>
    createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
      .update("mise/sharing/" + kind + "/" + dimension + "/" + value)
      .digest("hex");
  const ip = req.headers["x-mise-ip"];
  if (typeof ip !== "string") throw new HttpException("IP unavailable", 503);
  const limits: [string, number][] = [
    [key("account", req.identity.id), kind === "code" ? 5 : 60],
    [key("ip", ip), kind === "code" ? 30 : 180],
  ];
  await retryTransaction(db, async (tx) => {
    await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
    // A stable cutoff lets PostgreSQL seek the expiry index. Admission
    // still samples the live clock after acquiring each bucket lock.
    await tx.$executeRaw`DELETE FROM workspace_limits WHERE key IN
   (SELECT key FROM workspace_limits WHERE "expiresAt" <= statement_timestamp() ORDER BY "expiresAt" LIMIT 32 FOR UPDATE SKIP LOCKED)`;
    for (const [bucket, max] of limits) {
      await tx.$executeRaw`INSERT INTO workspace_limits(key,"expiresAt") VALUES (${bucket},clock_timestamp()+interval '1 minute') ON CONFLICT DO NOTHING`;
      await tx.$queryRaw`SELECT key FROM workspace_limits WHERE key=${bucket} FOR UPDATE`;
      const count =
        await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp()::timestamptz(3) AS t),
    recent AS (SELECT t, ARRAY(SELECT a FROM unnest(attempts) a WHERE a>t-interval '1 minute') AS hits FROM workspace_limits,instant WHERE key=${bucket})
    UPDATE workspace_limits SET attempts=array_append(hits,t),"expiresAt"=t+interval '1 minute' FROM recent WHERE key=${bucket} AND cardinality(hits)<${max}`;
      if (count !== 1) quota();
    }
  });
}
