export type HealthResponse = { status: "ok" };

export type Identity = { id: string; name: string; email: string };
export type Workspace = { id: string; name: string; role: "OWNER" | "MEMBER" };
