-- Stone details from the jewellery value guide: what the stone is, whether it
-- is a main or side stone, and its cut grade.
ALTER TABLE "Stone" ADD COLUMN "kind" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Stone" ADD COLUMN "placement" TEXT NOT NULL DEFAULT 'main';
ALTER TABLE "Stone" ADD COLUMN "cut" TEXT NOT NULL DEFAULT '';
