-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "syncCursor" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "sync_events" (
    "workspaceId" UUID NOT NULL,
    "cursor" BIGINT NOT NULL,
    "aggregateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "sync_events_pkey" PRIMARY KEY ("workspaceId","cursor")
);

-- CreateTable
CREATE TABLE "sync_receipts" (
    "workspaceId" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_receipts_pkey" PRIMARY KEY ("workspaceId","operationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "sync_events_workspaceId_aggregateId_version_key" ON "sync_events"("workspaceId", "aggregateId", "version");

-- AddForeignKey
ALTER TABLE "sync_events" ADD CONSTRAINT "sync_events_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_receipts" ADD CONSTRAINT "sync_receipts_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
