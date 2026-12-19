CREATE TABLE "shopping_items" (
 "workspaceId" UUID NOT NULL,
 "id" UUID NOT NULL,
 "planId" UUID NOT NULL,
 "listId" UUID NOT NULL,
 "data" JSONB NOT NULL,
 "version" INTEGER NOT NULL CHECK ("version" > 0),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 "deletedAt" TIMESTAMPTZ(3),
 CONSTRAINT "shopping_items_pkey" PRIMARY KEY ("workspaceId","id"),
 CONSTRAINT "shopping_items_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId","planId") REFERENCES "meal_plans"("workspaceId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "shopping_items_workspaceId_planId_listId_idx" ON "shopping_items"("workspaceId","planId","listId");
