-- Read-only comparison of pre-V1 columns. Run in UTC on a quiescent database.
-- Scans all rows. Only per-table counts and aggregate fingerprints leave PostgreSQL.
-- With -v v11=1 include the three V1.0 columns as well.
\if :{?v11}
  \set ingredient_skip '{}'
  \set recipe_skip '{}'
\else
  \set ingredient_skip '{aliasIds}'
  \set recipe_skip '{sideIds,isSide}'
\endif
WITH tables(name) AS (
  VALUES ('User'), ('Session'), ('Account'), ('Verification'), ('workspaces'), ('workspace_members'), ('sync_events'), ('sync_receipts'), ('ingredients'), ('recipes'), ('recipe_ingredients'), ('recipe_steps'), ('meal_plans'), ('plan_snapshots'), ('meal_plan_entries'), ('shopping_items'), ('workspace_invites'), ('workspace_limits'), ('recipe_sections')
), fingerprints AS (
  SELECT 'User' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."User" AS t
  UNION ALL
  SELECT 'Session' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."Session" AS t
  UNION ALL
  SELECT 'Account' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."Account" AS t
  UNION ALL
  SELECT 'Verification' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."Verification" AS t
  UNION ALL
  SELECT 'workspaces' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."workspaces" AS t
  UNION ALL
  SELECT 'workspace_members' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."workspace_members" AS t
  UNION ALL
  SELECT 'sync_events' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."sync_events" AS t
  UNION ALL
  SELECT 'sync_receipts' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."sync_receipts" AS t
  UNION ALL
  SELECT 'ingredients' AS name, sha256(convert_to((to_jsonb(t) - :'ingredient_skip'::text[])::text, 'UTF8')) AS digest
    FROM public."ingredients" AS t
  UNION ALL
  SELECT 'recipes' AS name, sha256(convert_to((to_jsonb(t) - :'recipe_skip'::text[])::text, 'UTF8')) AS digest
    FROM public."recipes" AS t
  UNION ALL
  SELECT 'recipe_ingredients' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."recipe_ingredients" AS t
  UNION ALL
  SELECT 'recipe_steps' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."recipe_steps" AS t
  UNION ALL
  SELECT 'meal_plans' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."meal_plans" AS t
  UNION ALL
  SELECT 'plan_snapshots' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."plan_snapshots" AS t
  UNION ALL
  SELECT 'meal_plan_entries' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."meal_plan_entries" AS t
  UNION ALL
  SELECT 'shopping_items' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."shopping_items" AS t
  UNION ALL
  SELECT 'workspace_invites' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."workspace_invites" AS t
  UNION ALL
  SELECT 'workspace_limits' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."workspace_limits" AS t
  UNION ALL
  SELECT 'recipe_sections' AS name, sha256(convert_to((to_jsonb(t))::text, 'UTF8')) AS digest
    FROM public."recipe_sections" AS t
)
SELECT name, count(digest),
       encode(sha256(coalesce(string_agg(digest, ''::bytea ORDER BY digest), ''::bytea)), 'hex')
FROM tables LEFT JOIN fingerprints USING (name)
GROUP BY name ORDER BY name COLLATE "C";
