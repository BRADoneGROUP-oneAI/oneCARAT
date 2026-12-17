-- CreateTable
CREATE TABLE "SizeRule" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "option" TEXT NOT NULL,
    "start" REAL NOT NULL,
    "step" REAL NOT NULL,
    "smaller" TEXT NOT NULL DEFAULT 'same',
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("shop", "productId")
);
