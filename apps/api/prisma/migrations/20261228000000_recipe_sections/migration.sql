-- AlterTable
ALTER TABLE "recipe_ingredients" ADD COLUMN     "sectionId" UUID;

-- AlterTable
ALTER TABLE "recipe_steps" ADD COLUMN     "sectionId" UUID;

-- CreateTable
CREATE TABLE "recipe_sections" (
    "workspaceId" UUID NOT NULL,
    "recipeId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "recipe_sections_pkey" PRIMARY KEY ("workspaceId","recipeId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipe_sections_workspaceId_recipeId_position_key" ON "recipe_sections"("workspaceId", "recipeId", "position");

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_workspaceId_recipeId_sectionId_fkey" FOREIGN KEY ("workspaceId", "recipeId", "sectionId") REFERENCES "recipe_sections"("workspaceId", "recipeId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "recipe_steps" ADD CONSTRAINT "recipe_steps_workspaceId_recipeId_sectionId_fkey" FOREIGN KEY ("workspaceId", "recipeId", "sectionId") REFERENCES "recipe_sections"("workspaceId", "recipeId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "recipe_sections" ADD CONSTRAINT "recipe_sections_workspaceId_recipeId_fkey" FOREIGN KEY ("workspaceId", "recipeId") REFERENCES "recipes"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
