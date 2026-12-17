-- Price every size from the starting size's details
ALTER TABLE "SizeRule" ADD COLUMN "fromStart" BOOLEAN NOT NULL DEFAULT false;
