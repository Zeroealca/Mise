import "reflect-metadata";
import { createServer } from "./server.js";

const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535)
  throw new Error("Invalid PORT");
const app = await createServer();
app.enableShutdownHooks();
await app.listen(
  port,
  process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1",
);
