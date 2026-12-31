BEGIN;
SET LOCAL lock_timeout = '5s';
-- Immutable movements already have a workspace-scoped primary key and receipt.
CREATE INDEX sync_events_pantry_workspace ON sync_events ("workspaceId", cursor)
WHERE payload->>'entity' = 'pantry';

-- Atomically relax only the category count for sides. Keep historical rows intact.
ALTER TABLE "recipes"
  DROP CONSTRAINT "recipes_check",
  ADD CONSTRAINT "recipes_check" CHECK (
    "version" > 0 AND "portions" > 0 AND "calories" >= 0
    AND "categories" IS NOT NULL
    AND ("isSide" OR cardinality("categories") > 0)
  );
COMMIT;
