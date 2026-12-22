BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "User", workspaces, workspace_members IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  -- Any previous external edge (including chains and cycles) requires review.
  IF EXISTS (SELECT FROM "User" u LEFT JOIN workspaces w ON w."personalOwnerId" = u.id WHERE w.id IS NULL)
    OR EXISTS (SELECT FROM workspaces w LEFT JOIN workspace_members m
      ON m."workspaceId" = w.id AND m."userId" = w."personalOwnerId" AND m.role = 'OWNER'
      WHERE m."userId" IS NULL OR w."syncCursor" < 0)
    OR EXISTS (SELECT FROM workspace_members m JOIN workspaces w ON w.id = m."workspaceId"
      WHERE m.role <> 'OWNER' OR m."userId" IS DISTINCT FROM w."personalOwnerId")
  THEN RAISE EXCEPTION 'F8 ownership precondition failed';
  END IF;
END $$;

ALTER TABLE workspace_members
  ADD COLUMN "membershipId" uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN "minCursor" bigint NOT NULL DEFAULT 0 CHECK ("minCursor" >= 0);
CREATE UNIQUE INDEX "workspace_members_membershipId_key" ON workspace_members ("membershipId");
CREATE UNIQUE INDEX one_external ON workspace_members ("userId") WHERE role = 'MEMBER';
CREATE UNIQUE INDEX one_owner ON workspace_members ("workspaceId") WHERE role = 'OWNER';

CREATE FUNCTION bind_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original uuid;
DECLARE host uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD."workspaceId", OLD."userId", OLD.role, OLD."minCursor")
       IS DISTINCT FROM (NEW."workspaceId", NEW."userId", NEW.role, NEW."minCursor")
       OR (OLD.role = 'MEMBER' AND NEW."membershipId" <> OLD."membershipId")
    THEN RAISE EXCEPTION 'Immutable membership scope';
    END IF;
    RETURN NEW;
  END IF;
  SELECT id INTO STRICT original FROM workspaces WHERE "personalOwnerId" = NEW."userId";
  IF NEW.role = 'OWNER' THEN
    IF NEW."workspaceId" <> original THEN RAISE EXCEPTION 'Invalid owner'; END IF;
    NEW."minCursor" := 0;
    RETURN NEW;
  END IF;
  PERFORM id FROM workspaces WHERE id IN (original, NEW."workspaceId") ORDER BY id FOR UPDATE;
  SELECT "personalOwnerId", "syncCursor" INTO STRICT host, NEW."minCursor"
    FROM workspaces WHERE id = NEW."workspaceId";
  IF host = NEW."userId" OR NOT EXISTS (SELECT FROM workspace_members WHERE
      "workspaceId" = NEW."workspaceId" AND "userId" = host AND role = 'OWNER')
    OR EXISTS (SELECT FROM workspace_members WHERE role = 'MEMBER'
      AND ("workspaceId" = original OR "userId" = host))
  THEN RAISE EXCEPTION 'Invalid external membership'; END IF;
  UPDATE workspace_members SET "membershipId" = gen_random_uuid()
    WHERE "workspaceId" = original AND role = 'OWNER' AND "userId" = NEW."userId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing original owner'; END IF;
  NEW."membershipId" := gen_random_uuid();
  RETURN NEW;
END $$;
CREATE TRIGGER bind_membership BEFORE INSERT OR UPDATE ON workspace_members
  FOR EACH ROW EXECUTE FUNCTION bind_membership();
COMMIT;
