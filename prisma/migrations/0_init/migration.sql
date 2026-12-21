-- Postgres (Supabase) starting point. Replaces the earlier SQLite migrations,
-- which remain in git history.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "shop" TEXT NOT NULL,
    "shopGid" TEXT,
    "name" TEXT,
    "currency" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "settings" JSONB NOT NULL,
    "currentRates" JSONB NOT NULL,
    "ratesUpdatedAt" TIMESTAMP(3),
    "autoEnabled" BOOLEAN NOT NULL DEFAULT false,
    "intervalMinutes" INTEGER NOT NULL DEFAULT 120,
    "nextRunAt" TIMESTAMP(3),
    "pausedReason" TEXT,
    "plan" TEXT,
    "planCheckedAt" TIMESTAMP(3),
    "lockToken" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "uninstalledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "RateSnapshot" (
    "id" SERIAL NOT NULL,
    "base" TEXT NOT NULL,
    "metals" JSONB NOT NULL,
    "currencies" JSONB NOT NULL,
    "ratesAt" TIMESTAMP(3) NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Stone" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '',
    "placement" TEXT NOT NULL DEFAULT 'main',
    "stoneCount" INTEGER,
    "clarity" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '',
    "shape" TEXT NOT NULL DEFAULT '',
    "cut" TEXT NOT NULL DEFAULT '',
    "slabs" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Stone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductStatus" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variants" INTEGER NOT NULL DEFAULT 0,
    "configured" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductStatus_pkey" PRIMARY KEY ("shop","productId")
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
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariantSetup_pkey" PRIMARY KEY ("shop","variantId")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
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
    "file" BYTEA,
    "fileName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceChange" (
    "id" SERIAL NOT NULL,
    "jobId" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "oldPrice" TEXT NOT NULL,
    "newPrice" TEXT NOT NULL,
    "oldCompareAt" TEXT,
    "newCompareAt" TEXT,
    "oldBreakup" TEXT,
    "newBreakup" TEXT,
    "manageBreakup" BOOLEAN NOT NULL DEFAULT false,
    "priceChanged" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'applied',
    "problem" TEXT,
    "restored" BOOLEAN NOT NULL DEFAULT false,
    "undoStarted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PriceChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SizeRule" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "option" TEXT NOT NULL,
    "start" DOUBLE PRECISION NOT NULL,
    "step" DOUBLE PRECISION NOT NULL,
    "smaller" TEXT NOT NULL DEFAULT 'same',
    "fromStart" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SizeRule_pkey" PRIMARY KEY ("shop","productId")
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

-- CreateIndex
CREATE UNIQUE INDEX "PriceChange_jobId_variantId_key" ON "PriceChange"("jobId", "variantId");

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

