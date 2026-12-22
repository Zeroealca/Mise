import { z } from "zod";
import { sharedScopeSchema as scope } from "./sync.js";

// RFC 4648, unpadded. The last character has two zero padding bits.
export const inviteCodeSchema = z
  .string()
  .length(26)
  .regex(/^[A-Z2-7]{25}[AEIMQUY4]$/);
const name = z.string().min(1).max(100);
const expectedName = name;
const id = z.uuid();
const code = inviteCodeSchema;
const page = scope.extend({
  cursor: id.optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9][0-9]?|100)$/)
    .optional(),
});
export const sharingRequests = {
  members: page,
  invites: page,
  rename: scope.extend({ name: name.trim().min(1), expectedName }),
  issue: scope.extend({ id, confirmShare: z.literal(true) }),
  revoke: scope.extend({ inviteId: id }),
  preview: scope.extend({ code }),
  accept: scope.extend({
    code,
    inviteId: id,
    expectedName,
    confirmJoin: z.literal(true),
    revokeOwnInvites: z.literal(true),
  }),
  leave: scope.extend({ confirmLeave: z.literal(true) }),
  remove: scope.extend({ targetMembershipId: id }),
};
const date = z.iso.datetime();
const summary = z.strictObject({
  id,
  state: z.enum(["pending", "revoked", "expired", "used"]),
  createdAt: date,
  expiresAt: date,
  usedAt: date.nullable(),
  revokedAt: date.nullable(),
});
const done = z.strictObject({ ok: z.literal(true) });
const nextCursor = id.nullable();
export const sharingResponses = {
  members: z.strictObject({
    items: z.array(
      z.strictObject({
        name: z.string(),
        role: z.enum(["OWNER", "MEMBER"]),
        membershipId: id,
        isSelf: z.boolean(),
      }),
    ),
    nextCursor,
  }),
  invites: z.strictObject({ items: z.array(summary), nextCursor }),
  issue: z.strictObject({ id, code, expiresAt: date }),
  preview: z.strictObject({
    inviteId: id,
    name,
    expiresAt: date,
    revokesPending: z.boolean(),
  }),
  revoke: done,
  rename: done,
  accept: done,
  leave: done,
  remove: done,
};
export const sharingReason = z.enum([
  "invalid-invite",
  "stale-membership",
  "name-changed",
  "has-members",
  "already-issued",
  "quota",
  "invalid-cursor",
]);
export type SharingReason = z.infer<typeof sharingReason>;
export type SharingRequest<K extends keyof typeof sharingRequests> = z.infer<
  (typeof sharingRequests)[K]
>;
export type SharingResponse<K extends keyof typeof sharingResponses> = z.infer<
  (typeof sharingResponses)[K]
>;
export function sharingDocs(action: keyof typeof sharingRequests) {
  const options = { target: "openapi-3.0" as const };
  return {
    input: z.toJSONSchema(sharingRequests[action], options) as Record<
      string,
      unknown
    >,
    output: z.toJSONSchema(sharingResponses[action], options) as Record<
      string,
      unknown
    >,
  };
}
