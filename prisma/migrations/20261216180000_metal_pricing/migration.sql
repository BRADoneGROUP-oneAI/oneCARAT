-- CreateTable
CREATE TABLE "Shop" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "shopGid" TEXT,
    "name" TEXT,
    "currency" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "settings" JSONB NOT NULL,
    "currentRates" JSONB NOT NULL,
    "ratesUpdatedAt" DATETIME,
    "autoEnabled" BOOLEAN NOT NULL DEFAULT false,
    "intervalMinutes" INTEGER NOT NULL DEFAULT 120,
    "nextRunAt" DATETIME,
    "pausedReason" TEXT,
    "plan" TEXT,
    "planCheckedAt" DATETIME,
    "lockToken" TEXT,
    "lockedUntil" DATETIME,
    "uninstalledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "RateSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "base" TEXT NOT NULL,
    "metals" JSONB NOT NULL,
    "currencies" JSONB NOT NULL,
    "ratesAt" DATETIME NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Stone" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "shop" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "clarity" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '',
    "shape" TEXT NOT NULL DEFAULT '',
    "slabs" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ProductStatus" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variants" INTEGER NOT NULL DEFAULT 0,
    "configured" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("shop", "productId")
);

-- CreateTable
CREATE TABLE "VariantSetup" (
    "shop" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantTitle" TEXT NOT NULL DEFAULT '',
    "sku" TEXT NOT NULL DEFAULT '',
    "setup" JSONB NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "lastBreakup" TEXT,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("shop", "variantId")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "params" JSONB NOT NULL,
    "result" JSONB,
    "rates" JSONB,
    "file" BLOB,
    "fileName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE "PriceChange" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "jobId" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "oldPrice" TEXT NOT NULL,
    "newPrice" TEXT NOT NULL,
    "oldCompareAt" TEXT,
    "newCompareAt" TEXT,
    "oldBreakup" TEXT,
    CONSTRAINT "PriceChange_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Shop_autoEnabled_nextRunAt_idx" ON "Shop"("autoEnabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "RateSnapshot_fetchedAt_idx" ON "RateSnapshot"("fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Stone_shop_code_key" ON "Stone"("shop", "code");

-- CreateIndex
CREATE INDEX "ProductStatus_shop_title_idx" ON "ProductStatus"("shop", "title");

-- CreateIndex
CREATE INDEX "VariantSetup_shop_productId_idx" ON "VariantSetup"("shop", "productId");

-- CreateIndex
CREATE INDEX "VariantSetup_shop_ready_productId_idx" ON "VariantSetup"("shop", "ready", "productId");

-- CreateIndex
CREATE INDEX "Job_shop_type_createdAt_idx" ON "Job"("shop", "type", "createdAt");

-- CreateIndex
CREATE INDEX "Job_status_createdAt_idx" ON "Job"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PriceChange_jobId_productId_idx" ON "PriceChange"("jobId", "productId");

