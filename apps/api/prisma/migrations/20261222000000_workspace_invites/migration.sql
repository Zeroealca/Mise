BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE workspace_invites (
  id uuid PRIMARY KEY,
  "workspaceId" uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdBy" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  "createdAt" timestamptz(3) NOT NULL,
  "expiresAt" timestamptz(3) NOT NULL,
  "revokedAt" timestamptz(3),
  "usedAt" timestamptz(3),
  "usedBy" uuid REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  -- Historical evidence survives removal of the live membership.
  "acceptedMembershipId" uuid UNIQUE,
  CHECK ("expiresAt" = "createdAt" + interval '24 hours'),
  CHECK (num_nonnulls("usedBy","usedAt","acceptedMembershipId") IN (0,3)),
  CHECK ("usedAt" IS NULL OR ("revokedAt" IS NULL AND "usedBy" <> "createdBy"
    AND "usedAt" >= "createdAt" AND "usedAt" < "expiresAt")),
  CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
);
CREATE INDEX "workspace_invites_workspaceId_createdAt_id_idx"
  ON workspace_invites ("workspaceId","createdAt",id);
CREATE TABLE workspace_limits (
  key text PRIMARY KEY,
  attempts timestamptz(3)[] NOT NULL DEFAULT '{}',
  "expiresAt" timestamptz(3) NOT NULL
);
CREATE INDEX "workspace_limits_expiresAt_idx" ON workspace_limits ("expiresAt");
COMMIT;
