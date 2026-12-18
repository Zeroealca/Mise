-- CreateEnum
CREATE TYPE "RepeatRule" AS ENUM ('NO_REPEAT_WEEK', 'NO_REPEAT_PLAN', 'ALLOW_REPEAT');

-- CreateTable
CREATE TABLE "meal_plans" (
    "workspaceId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start" DATE NOT NULL,
    "weeks" INTEGER NOT NULL,
    "people" INTEGER NOT NULL,
    "meals" "Category"[],
    "rule" "RepeatRule" NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "meal_plans_pkey" PRIMARY KEY ("workspaceId","id")
);

-- CreateTable
CREATE TABLE "plan_snapshots" (
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "recipeId" UUID NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "plan_snapshots_pkey" PRIMARY KEY ("workspaceId","planId","position")
);

-- CreateTable
CREATE TABLE "meal_plan_entries" (
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "meal" "Category" NOT NULL,
    "locked" BOOLEAN NOT NULL,
    "snapshot" INTEGER NOT NULL,

    CONSTRAINT "meal_plan_entries_pkey" PRIMARY KEY ("workspaceId","planId","id")
);

-- CreateIndex
CREATE INDEX "meal_plans_workspaceId_updatedAt_idx" ON "meal_plans"("workspaceId", "updatedAt");

-- CreateIndex
CREATE INDEX "plan_snapshots_workspaceId_recipeId_idx" ON "plan_snapshots"("workspaceId", "recipeId");

-- CreateIndex
CREATE INDEX "meal_plan_entries_workspaceId_planId_snapshot_idx" ON "meal_plan_entries"("workspaceId", "planId", "snapshot");

-- CreateIndex
CREATE UNIQUE INDEX "meal_plan_entries_workspaceId_planId_date_meal_key" ON "meal_plan_entries"("workspaceId", "planId", "date", "meal");

-- AddForeignKey
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_snapshots" ADD CONSTRAINT "plan_snapshots_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "meal_plans"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_snapshots" ADD CONSTRAINT "plan_snapshots_workspaceId_recipeId_fkey" FOREIGN KEY ("workspaceId", "recipeId") REFERENCES "recipes"("workspaceId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_plan_entries" ADD CONSTRAINT "meal_plan_entries_workspaceId_planId_snapshot_fkey" FOREIGN KEY ("workspaceId", "planId", "snapshot") REFERENCES "plan_snapshots"("workspaceId", "planId", "position") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE meal_plans ADD CONSTRAINT valid_plan CHECK (
  weeks BETWEEN 1 AND 52 AND people > 0 AND version > 0
  AND meals IS NOT NULL AND cardinality(meals) BETWEEN 1 AND 3
);
ALTER TABLE plan_snapshots ADD CONSTRAINT valid_position CHECK (position >= 0);
