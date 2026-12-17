-- CreateEnum
CREATE TYPE "Category" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER');

-- CreateTable
CREATE TABLE "ingredients" (
    "workspaceId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("workspaceId","id")
);

-- CreateTable
CREATE TABLE "recipes" (
    "workspaceId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "portions" INTEGER NOT NULL,
    "calories" INTEGER,
    "categories" "Category"[],
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("workspaceId","id")
);

-- CreateTable
CREATE TABLE "recipe_ingredients" (
    "workspaceId" UUID NOT NULL,
    "recipeId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "ingredientId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" TEXT,
    "unit" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("workspaceId","recipeId","id")
);

-- CreateTable
CREATE TABLE "recipe_steps" (
    "workspaceId" UUID NOT NULL,
    "recipeId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "instruction" TEXT NOT NULL,

    CONSTRAINT "recipe_steps_pkey" PRIMARY KEY ("workspaceId","recipeId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_workspaceId_normalizedName_key" ON "ingredients"("workspaceId", "normalizedName");

-- CreateIndex
CREATE INDEX "recipes_workspaceId_updatedAt_idx" ON "recipes"("workspaceId", "updatedAt");

-- CreateIndex
CREATE INDEX "recipe_ingredients_workspaceId_ingredientId_idx" ON "recipe_ingredients"("workspaceId", "ingredientId");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredients_workspaceId_recipeId_position_key" ON "recipe_ingredients"("workspaceId", "recipeId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_steps_workspaceId_recipeId_position_key" ON "recipe_steps"("workspaceId", "recipeId", "position");

-- AddForeignKey
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_workspaceId_recipeId_fkey" FOREIGN KEY ("workspaceId", "recipeId") REFERENCES "recipes"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_workspaceId_ingredientId_fkey" FOREIGN KEY ("workspaceId", "ingredientId") REFERENCES "ingredients"("workspaceId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_steps" ADD CONSTRAINT "recipe_steps_workspaceId_recipeId_fkey" FOREIGN KEY ("workspaceId", "recipeId") REFERENCES "recipes"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "ingredients" ADD CHECK ("version" > 0 AND ("normalizedName" IS NULL) = ("deletedAt" IS NOT NULL));
ALTER TABLE "recipes" ADD CHECK ("version" > 0 AND "portions" > 0 AND "calories" >= 0 AND "categories" IS NOT NULL AND cardinality("categories") > 0);
ALTER TABLE "recipe_steps" ADD CHECK ("position" >= 0);
ALTER TABLE "recipe_ingredients" ADD CHECK ("position" >= 0 AND ("quantity" IS NULL) = ("unit" = 'taste'));
