import { isIP } from "node:net";

// Only the server function knows the upstream key. No client forwarding headers pass through.
const failure = (status) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });
export default {
  async fetch(request) {
    const { VERCEL_ENV, MISE_API_ORIGIN, MISE_PROXY_SECRET, MISE_WEB_ORIGIN } =
      process.env;
    const url = new URL(request.url);
    if (
      VERCEL_ENV !== "production" ||
      url.origin !== MISE_WEB_ORIGIN ||
      !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(MISE_API_ORIGIN ?? "") ||
      !/^[a-f0-9]{64}$/i.test(MISE_PROXY_SECRET ?? "")
    )
      return failure(503);
    const ip = request.headers.get("x-vercel-forwarded-for");
    if (!ip || !isIP(ip)) return failure(403);
    if (!["POST", "GET"].includes(request.method)) return failure(405);
    const parts = url.searchParams.getAll("__misePath");
    if (parts.length > 1) return failure(400);
    const route =
      parts[0] ??
      (url.pathname === "/api/gateway" ? "" : url.pathname.slice(5));
    if (!/^[A-Za-z0-9_/-]*$/.test(route)) return failure(400);
    url.searchParams.delete("__misePath");
    const path = "/api" + (route ? "/" + route : "");
    const headers = new Headers({
      "x-mise-ip": ip,
      "x-mise-proxy": MISE_PROXY_SECRET,
    });
    for (const name of [
      "origin",
      "cookie",
      "content-type",
      "x-mise-sync",
      "x-mise-context",
      "x-mise-plan",
      "x-mise-sections",
      "x-mise-links",
      "x-mise-pantry",
      "x-mise-side-groups",
      "sec-fetch-site",
    ]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    try {
      const body =
        request.method === "POST" ? await request.arrayBuffer() : undefined;
      const limit =
        path === "/api/sync/push" && headers.get("x-mise-plan") === "1"
          ? 1048576
          : 65536;
      if (body && body.byteLength > limit) return failure(413);
      const upstream = await fetch(MISE_API_ORIGIN + path + url.search, {
        method: request.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(105000),
      });
      if (
        upstream.status === 200 &&
        upstream.headers.get("content-type")?.includes("text/html")
      ) {
        await upstream.body?.cancel();
        return failure(503);
      }
      const out = new Headers({
        "cache-control": "private, no-store",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
      });
      for (const name of ["content-type", "location", "retry-after"]) {
        const value = upstream.headers.get(name);
        if (value) out.set(name, value);
      }
      for (const cookie of upstream.headers.getSetCookie())
        out.append("set-cookie", cookie);
      return new Response(upstream.body, {
        status: upstream.status,
        headers: out,
      });
    } catch (error) {
      return failure(error.name === "TimeoutError" ? 504 : 502);
    }
  },
};
