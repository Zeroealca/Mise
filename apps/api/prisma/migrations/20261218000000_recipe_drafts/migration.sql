BEGIN;
ALTER TABLE recipes ADD COLUMN "pendingReview" TEXT;
ALTER TABLE recipe_ingredients
  DROP CONSTRAINT recipe_ingredients_check,
  ADD CONSTRAINT recipe_ingredients_check CHECK (
    position >= 0 AND (quantity IS NULL) = (unit IN ('taste', 'pending'))
  );
COMMIT;
