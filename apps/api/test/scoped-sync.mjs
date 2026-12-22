// Domain fixtures without a browser use the actual owner's grant. Explicit
// stale/member scopes always pass through unchanged.
import { SyncService } from "../dist/sync/sync.service.js";
export class FixtureSync extends SyncService {
  constructor(db) {
    super(db);
    this.client = db;
  }
  owner(workspaceId, client = this.client) {
    return client.workspaceMember.findFirstOrThrow({
      where: { workspaceId, role: "OWNER" },
      select: { membershipId: true },
    });
  }
  async read(actor, id, page, scope) {
    return super.read(actor, id, page, scope ?? (await this.owner(id)));
  }
  async push(actor, id, ops, scope) {
    return super.push(actor, id, ops, scope ?? (await this.owner(id)));
  }
  async pushInTransaction(tx, actor, id, ops, scope) {
    return super.pushInTransaction(
      tx,
      actor,
      id,
      ops,
      scope ?? (await this.owner(id, tx)),
    );
  }
}
