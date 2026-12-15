---
name: offline-sync
description: Implement or review IndexedDB, outbox, sync endpoints, conflicts or PWA offline behavior.
---
# offline-sync
Read docs/ARCHITECTURE.md. Define aggregate boundaries and atomic transactions first. Test retries, lost responses, cursor ordering, concurrent writes, tombstones, offline reload, account switching and expired sessions. Never discard pending changes silently.
