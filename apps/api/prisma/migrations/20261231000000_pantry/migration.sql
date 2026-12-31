-- Immutable movements already have a workspace-scoped primary key and receipt.
CREATE INDEX sync_events_pantry_workspace ON sync_events ("workspaceId", cursor)
WHERE payload->>'entity' = 'pantry';
