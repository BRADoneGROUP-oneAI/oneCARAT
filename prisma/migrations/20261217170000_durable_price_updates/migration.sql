ALTER TABLE "PriceChange" ADD COLUMN "newBreakup" TEXT;
ALTER TABLE "PriceChange" ADD COLUMN "manageBreakup" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PriceChange" ADD COLUMN "priceChanged" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PriceChange" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'applied';
ALTER TABLE "PriceChange" ADD COLUMN "problem" TEXT;
ALTER TABLE "PriceChange" ADD COLUMN "restored" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PriceChange" ADD COLUMN "undoStarted" BOOLEAN NOT NULL DEFAULT false;

-- Older interrupted jobs could journal the same variant more than once.
-- Preserve the original before-values and the most recent target values.
UPDATE "PriceChange" AS first_change
SET "newPrice" = (
  SELECT last_change."newPrice" FROM "PriceChange" AS last_change
  WHERE last_change."jobId" = first_change."jobId"
    AND last_change."variantId" = first_change."variantId"
  ORDER BY last_change."id" DESC LIMIT 1
), "newCompareAt" = (
  SELECT last_change."newCompareAt" FROM "PriceChange" AS last_change
  WHERE last_change."jobId" = first_change."jobId"
    AND last_change."variantId" = first_change."variantId"
  ORDER BY last_change."id" DESC LIMIT 1
)
WHERE "id" IN (SELECT MIN("id") FROM "PriceChange" GROUP BY "jobId", "variantId");

DELETE FROM "PriceChange"
WHERE "id" NOT IN (SELECT MIN("id") FROM "PriceChange" GROUP BY "jobId", "variantId");

CREATE UNIQUE INDEX "PriceChange_jobId_variantId_key" ON "PriceChange"("jobId", "variantId");
