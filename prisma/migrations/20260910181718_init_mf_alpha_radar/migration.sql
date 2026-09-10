-- CreateEnum
CREATE TYPE "Provenance" AS ENUM ('LIVE', 'DEMO');

-- CreateEnum
CREATE TYPE "FundCategory" AS ENUM ('FLEXICAP', 'LARGE_CAP', 'LARGE_AND_MID_CAP', 'MID_CAP', 'SMALL_CAP', 'FOCUSED', 'VALUE', 'CONTRA', 'MULTICAP', 'ELSS', 'AGGRESSIVE_HYBRID', 'OTHER');

-- CreateEnum
CREATE TYPE "PositionStatus" AS ENUM ('INITIATED', 'ADDED', 'UNCHANGED', 'REDUCED', 'EXITED');

-- CreateEnum
CREATE TYPE "LifecycleStage" AS ENUM ('DISCOVERY', 'EARLY_ACCUMULATION', 'ACCELERATING_CONVICTION', 'CONSENSUS', 'CROWDED', 'DISTRIBUTION');

-- CreateEnum
CREATE TYPE "SignalType" AS ENUM ('STRONG_ACCUMULATION', 'DISTRIBUTION', 'EARLY_SIGNAL', 'DISAGREEMENT', 'SECTOR_ROTATION', 'CROWDING', 'NEW_CONVICTION');

-- CreateEnum
CREATE TYPE "SignalStrength" AS ENUM ('LOW', 'MODERATE', 'HIGH', 'EXTREME');

-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('EQUITY', 'DEBT', 'CASH', 'DERIVATIVE', 'MF_UNIT', 'REIT_INVIT', 'OTHER');

-- CreateEnum
CREATE TYPE "ScrapeStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED', 'NEEDS_REVIEW', 'SKIPPED_UNCHANGED');

-- CreateEnum
CREATE TYPE "SourceHealth" AS ENUM ('HEALTHY', 'DELAYED', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('AMFI', 'AMC_PORTFOLIO', 'AMC_FACTSHEET', 'EXCHANGE', 'PRICE_API', 'MANUAL_UPLOAD', 'SYNTHETIC');

-- CreateEnum
CREATE TYPE "FileType" AS ENUM ('CSV', 'XLS', 'XLSX', 'PDF', 'HTML', 'JSON', 'TXT', 'ZIP', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "IssueSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ResolutionMethod" AS ENUM ('ISIN', 'NSE_SYMBOL', 'BSE_CODE', 'ALIAS_TABLE', 'NORMALIZED_NAME', 'FUZZY', 'MANUAL', 'UNRESOLVED');

-- CreateEnum
CREATE TYPE "BetStatus" AS ENUM ('WATCHING', 'OPEN', 'CLOSED', 'INVALIDATED');

-- CreateTable
CREATE TABLE "DataSource" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "SourceKind" NOT NULL,
    "baseUrl" TEXT,
    "robotsUrl" TEXT,
    "rateLimitMs" INTEGER NOT NULL DEFAULT 2000,
    "parserVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "health" "SourceHealth" NOT NULL DEFAULT 'UNKNOWN',
    "expectedLagDays" INTEGER NOT NULL DEFAULT 15,
    "lastSuccessAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "fundHouseId" TEXT,

    CONSTRAINT "DataSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapeJob" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "status" "ScrapeStatus" NOT NULL DEFAULT 'PENDING',
    "parserVersion" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "filesDiscovered" INTEGER NOT NULL DEFAULT 0,
    "filesFetched" INTEGER NOT NULL DEFAULT 0,
    "rowsParsed" INTEGER NOT NULL DEFAULT 0,
    "rowsPersisted" INTEGER NOT NULL DEFAULT 0,
    "rowsRejected" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewReason" TEXT,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "ScrapeJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapeArtifact" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "httpStatus" INTEGER,
    "fileType" "FileType" NOT NULL DEFAULT 'UNKNOWN',
    "contentType" TEXT,
    "byteSize" INTEGER,
    "sha256" TEXT NOT NULL,
    "storagePath" TEXT,
    "etag" TEXT,
    "lastModified" TEXT,
    "parserVersion" TEXT NOT NULL,
    "extractionStatus" "ScrapeStatus" NOT NULL DEFAULT 'PENDING',
    "extractionNotes" TEXT,

    CONSTRAINT "ScrapeArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapeError" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "detail" TEXT,
    "url" TEXT,
    "fatal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScrapeError_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataQualityIssue" (
    "id" TEXT NOT NULL,
    "jobId" TEXT,
    "snapshotId" TEXT,
    "rule" TEXT NOT NULL,
    "severity" "IssueSeverity" NOT NULL DEFAULT 'WARNING',
    "message" TEXT NOT NULL,
    "context" JSONB,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataQualityIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundHouse" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "amfiCode" TEXT,
    "website" TEXT,
    "portfolioDisclosureUrl" TEXT,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FundHouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fund" (
    "id" TEXT NOT NULL,
    "houseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "amfiSchemeCode" TEXT,
    "isin" TEXT,
    "category" "FundCategory" NOT NULL,
    "benchmark" TEXT,
    "inceptionDate" TIMESTAMP(3),
    "aumCr" DOUBLE PRECISION,
    "expenseRatio" DOUBLE PRECISION,
    "inUniverse" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundManager" (
    "id" TEXT NOT NULL,
    "houseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "bio" TEXT,
    "since" TIMESTAMP(3),
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FundManager_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagerTenure" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "isPrimary" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ManagerTenure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sector" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "macroGroup" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Stock" (
    "id" TEXT NOT NULL,
    "isin" TEXT,
    "nseSymbol" TEXT,
    "bseCode" TEXT,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sectorId" TEXT,
    "industry" TEXT,
    "marketCapCr" DOUBLE PRECISION,
    "marketCapBand" TEXT,
    "listed" BOOLEAN NOT NULL DEFAULT true,
    "delistedOn" TIMESTAMP(3),
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockAlias" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "rawName" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "isin" TEXT,
    "method" "ResolutionMethod" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "hits" INTEGER NOT NULL DEFAULT 1,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnresolvedSecurity" (
    "id" TEXT NOT NULL,
    "rawName" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "isin" TEXT,
    "assetType" "AssetType" NOT NULL DEFAULT 'EQUITY',
    "hits" INTEGER NOT NULL DEFAULT 1,
    "bestGuessStockId" TEXT,
    "bestGuessScore" DOUBLE PRECISION,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "UnresolvedSecurity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockPrice" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "open" DOUBLE PRECISION,
    "high" DOUBLE PRECISION,
    "low" DOUBLE PRECISION,
    "close" DOUBLE PRECISION NOT NULL,
    "volume" DOUBLE PRECISION,
    "adjClose" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "StockPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockFundamental" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "revenueCr" DOUBLE PRECISION,
    "ebitdaCr" DOUBLE PRECISION,
    "patCr" DOUBLE PRECISION,
    "eps" DOUBLE PRECISION,
    "yoyRevenueGrowth" DOUBLE PRECISION,
    "yoyPatGrowth" DOUBLE PRECISION,
    "pe" DOUBLE PRECISION,
    "pb" DOUBLE PRECISION,
    "roe" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "StockFundamental_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyPortfolioSnapshot" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "jobId" TEXT,
    "artifactId" TEXT,
    "sourceUrl" TEXT,
    "parserVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "netAssetsCr" DOUBLE PRECISION,
    "equityWeightSum" DOUBLE PRECISION,
    "totalWeightSum" DOUBLE PRECISION,
    "holdingsCount" INTEGER NOT NULL DEFAULT 0,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonthlyPortfolioSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundHolding" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "stockId" TEXT,
    "snapshotDate" DATE NOT NULL,
    "rawName" TEXT NOT NULL,
    "rawIsin" TEXT,
    "assetType" "AssetType" NOT NULL DEFAULT 'EQUITY',
    "shares" DOUBLE PRECISION,
    "marketValueCr" DOUBLE PRECISION,
    "portfolioWeight" DOUBLE PRECISION NOT NULL,
    "previousWeight" DOUBLE PRECISION,
    "weightChange" DOUBLE PRECISION,
    "sharesChange" DOUBLE PRECISION,
    "marketValueChange" DOUBLE PRECISION,
    "positionStatus" "PositionStatus",
    "resolutionMethod" "ResolutionMethod" NOT NULL DEFAULT 'UNRESOLVED',
    "resolutionConfidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "FundHolding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundTransaction" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "previousPeriodEnd" DATE,
    "status" "PositionStatus" NOT NULL,
    "previousWeight" DOUBLE PRECISION NOT NULL,
    "currentWeight" DOUBLE PRECISION NOT NULL,
    "weightChangeBps" DOUBLE PRECISION NOT NULL,
    "sharesChange" DOUBLE PRECISION,
    "marketValueChangeCr" DOUBLE PRECISION,
    "estimatedFlowCr" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "FundTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagerTransaction" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "PositionStatus" NOT NULL,
    "weightChangeBps" DOUBLE PRECISION NOT NULL,
    "estimatedFlowCr" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "ManagerTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectorExposure" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "sectorId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "previousWeight" DOUBLE PRECISION,
    "weightChangeBps" DOUBLE PRECISION,
    "holdingsCount" INTEGER NOT NULL DEFAULT 0,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "SectorExposure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectorAggregate" (
    "id" TEXT NOT NULL,
    "sectorId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "aggregateWeight" DOUBLE PRECISION NOT NULL,
    "weightChangeBps" DOUBLE PRECISION NOT NULL,
    "fundsBuying" INTEGER NOT NULL DEFAULT 0,
    "fundsSelling" INTEGER NOT NULL DEFAULT 0,
    "netFundCount" INTEGER NOT NULL DEFAULT 0,
    "estimatedNetFlowCr" DOUBLE PRECISION,
    "trend3mBps" DOUBLE PRECISION,
    "trend6mBps" DOUBLE PRECISION,
    "trend12mBps" DOUBLE PRECISION,
    "momentumScore" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "SectorAggregate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundNav" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "nav" DOUBLE PRECISION NOT NULL,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "FundNav_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundPerformance" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "return1y" DOUBLE PRECISION,
    "return3y" DOUBLE PRECISION,
    "return5y" DOUBLE PRECISION,
    "alpha1y" DOUBLE PRECISION,
    "alpha3y" DOUBLE PRECISION,
    "alpha5y" DOUBLE PRECISION,
    "beta" DOUBLE PRECISION,
    "stdDev" DOUBLE PRECISION,
    "sharpe" DOUBLE PRECISION,
    "sortino" DOUBLE PRECISION,
    "maxDrawdown" DOUBLE PRECISION,
    "downsideCapture" DOUBLE PRECISION,
    "rollingWinRate" DOUBLE PRECISION,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "FundPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundQualityScore" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "alpha3yScore" DOUBLE PRECISION,
    "alpha5yScore" DOUBLE PRECISION,
    "downsideScore" DOUBLE PRECISION,
    "consistencyScore" DOUBLE PRECISION,
    "rollingScore" DOUBLE PRECISION,
    "portfolioQualityScore" DOUBLE PRECISION,
    "momentumScore" DOUBLE PRECISION,
    "weights" JSONB NOT NULL,
    "missingInputs" JSONB,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "FundQualityScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagerDna" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "quality" DOUBLE PRECISION,
    "growth" DOUBLE PRECISION,
    "value" DOUBLE PRECISION,
    "cyclicals" DOUBLE PRECISION,
    "financials" DOUBLE PRECISION,
    "midcapBias" DOUBLE PRECISION,
    "smallcapBias" DOUBLE PRECISION,
    "concentration" DOUBLE PRECISION,
    "turnover" DOUBLE PRECISION,
    "avgHoldingMonths" DOUBLE PRECISION,
    "tenureMonths" INTEGER,
    "fundsManaged" INTEGER,
    "aumCr" DOUBLE PRECISION,
    "sampleMonths" INTEGER NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "ManagerDna_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMonthlyStat" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "owners" INTEGER NOT NULL DEFAULT 0,
    "buyers" INTEGER NOT NULL DEFAULT 0,
    "sellers" INTEGER NOT NULL DEFAULT 0,
    "initiations" INTEGER NOT NULL DEFAULT 0,
    "exits" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "netBuyers" INTEGER NOT NULL DEFAULT 0,
    "aggregateWeight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "previousAggregateWeight" DOUBLE PRECISION,
    "aggregateWeightChangeBps" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimatedNetFlowCr" DOUBLE PRECISION,
    "avgWeightAmongOwners" DOUBLE PRECISION,
    "maxWeight" DOUBLE PRECISION,
    "ownershipBreadth" DOUBLE PRECISION,
    "categoriesPresent" INTEGER NOT NULL DEFAULT 0,
    "consecutiveAccumulationMonths" INTEGER NOT NULL DEFAULT 0,
    "consecutiveDistributionMonths" INTEGER NOT NULL DEFAULT 0,
    "accumulationScore" DOUBLE PRECISION,
    "consensusScore" DOUBLE PRECISION,
    "smartMoneyScore" DOUBLE PRECISION,
    "crowdingScore" DOUBLE PRECISION,
    "disagreementScore" DOUBLE PRECISION,
    "earlySignalScore" DOUBLE PRECISION,
    "stage" "LifecycleStage",
    "scoreBreakdown" JSONB,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "StockMonthlyStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Signal" (
    "id" TEXT NOT NULL,
    "stockId" TEXT,
    "sectorId" TEXT,
    "periodEnd" DATE NOT NULL,
    "type" "SignalType" NOT NULL,
    "strength" "SignalStrength" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "headline" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Signal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SignalHistory" (
    "id" TEXT NOT NULL,
    "signalId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "strength" "SignalStrength" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignalHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bet" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "thesis" TEXT NOT NULL,
    "entryLow" DOUBLE PRECISION,
    "entryHigh" DOUBLE PRECISION,
    "target" DOUBLE PRECISION,
    "stopLoss" DOUBLE PRECISION,
    "timeHorizon" TEXT,
    "positionSizePct" DOUBLE PRECISION,
    "conviction" INTEGER NOT NULL DEFAULT 3,
    "status" "BetStatus" NOT NULL DEFAULT 'WATCHING',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperPortfolio" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "strategyKey" TEXT,
    "initialCapital" DOUBLE PRECISION NOT NULL DEFAULT 1000000,
    "startDate" DATE NOT NULL,
    "benchmark" TEXT NOT NULL DEFAULT 'NIFTY50',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaperPortfolio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperPosition" (
    "id" TEXT NOT NULL,
    "portfolioId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "entryPrice" DOUBLE PRECISION NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "exitDate" DATE,
    "exitPrice" DOUBLE PRECISION,
    "note" TEXT,

    CONSTRAINT "PaperPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperPortfolioValuation" (
    "id" TEXT NOT NULL,
    "portfolioId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "benchmarkValue" DOUBLE PRECISION,
    "drawdown" DOUBLE PRECISION,

    CONSTRAINT "PaperPortfolioValuation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BacktestRun" (
    "id" TEXT NOT NULL,
    "strategyKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "initialCapital" DOUBLE PRECISION NOT NULL,
    "rebalanceMonths" INTEGER NOT NULL DEFAULT 1,
    "costBps" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "disclosureLagDays" INTEGER NOT NULL DEFAULT 15,
    "cagr" DOUBLE PRECISION,
    "xirr" DOUBLE PRECISION,
    "maxDrawdown" DOUBLE PRECISION,
    "sharpe" DOUBLE PRECISION,
    "sortino" DOUBLE PRECISION,
    "volatility" DOUBLE PRECISION,
    "winRate" DOUBLE PRECISION,
    "turnover" DOUBLE PRECISION,
    "alphaVsBenchmark" DOUBLE PRECISION,
    "benchmarkCagr" DOUBLE PRECISION,
    "rolling1y" JSONB,
    "rolling3y" JSONB,
    "caveats" JSONB,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacktestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BacktestTrade" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "entryPrice" DOUBLE PRECISION NOT NULL,
    "exitDate" DATE,
    "exitPrice" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION NOT NULL,
    "returnPct" DOUBLE PRECISION,
    "reason" JSONB,

    CONSTRAINT "BacktestTrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BacktestEquityPoint" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "benchmarkValue" DOUBLE PRECISION,
    "drawdown" DOUBLE PRECISION,
    "holdings" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BacktestEquityPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "stockId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "destination" TEXT,
    "lastFiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertEvent" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "stockId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchBrief" (
    "id" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "groundingFacts" JSONB NOT NULL,
    "model" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "provenance" "Provenance" NOT NULL DEFAULT 'LIVE',

    CONSTRAINT "ResearchBrief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngineConfig" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "value" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DataSource_key_key" ON "DataSource"("key");

-- CreateIndex
CREATE INDEX "DataSource_kind_enabled_idx" ON "DataSource"("kind", "enabled");

-- CreateIndex
CREATE INDEX "ScrapeJob_sourceId_startedAt_idx" ON "ScrapeJob"("sourceId", "startedAt");

-- CreateIndex
CREATE INDEX "ScrapeJob_status_startedAt_idx" ON "ScrapeJob"("status", "startedAt");

-- CreateIndex
CREATE INDEX "ScrapeArtifact_fetchedAt_idx" ON "ScrapeArtifact"("fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScrapeArtifact_sourceId_sha256_key" ON "ScrapeArtifact"("sourceId", "sha256");

-- CreateIndex
CREATE INDEX "ScrapeError_jobId_createdAt_idx" ON "ScrapeError"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "DataQualityIssue_rule_severity_resolved_idx" ON "DataQualityIssue"("rule", "severity", "resolved");

-- CreateIndex
CREATE INDEX "DataQualityIssue_snapshotId_idx" ON "DataQualityIssue"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "FundHouse_shortName_key" ON "FundHouse"("shortName");

-- CreateIndex
CREATE UNIQUE INDEX "FundHouse_amfiCode_key" ON "FundHouse"("amfiCode");

-- CreateIndex
CREATE UNIQUE INDEX "Fund_amfiSchemeCode_key" ON "Fund"("amfiSchemeCode");

-- CreateIndex
CREATE INDEX "Fund_category_inUniverse_idx" ON "Fund"("category", "inUniverse");

-- CreateIndex
CREATE INDEX "Fund_provenance_idx" ON "Fund"("provenance");

-- CreateIndex
CREATE UNIQUE INDEX "FundManager_slug_key" ON "FundManager"("slug");

-- CreateIndex
CREATE INDEX "ManagerTenure_fundId_startDate_idx" ON "ManagerTenure"("fundId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "ManagerTenure_managerId_fundId_startDate_key" ON "ManagerTenure"("managerId", "fundId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "Sector_name_key" ON "Sector"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Stock_isin_key" ON "Stock"("isin");

-- CreateIndex
CREATE UNIQUE INDEX "Stock_nseSymbol_key" ON "Stock"("nseSymbol");

-- CreateIndex
CREATE UNIQUE INDEX "Stock_bseCode_key" ON "Stock"("bseCode");

-- CreateIndex
CREATE UNIQUE INDEX "Stock_normalizedName_key" ON "Stock"("normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "Stock_slug_key" ON "Stock"("slug");

-- CreateIndex
CREATE INDEX "Stock_sectorId_idx" ON "Stock"("sectorId");

-- CreateIndex
CREATE INDEX "Stock_provenance_idx" ON "Stock"("provenance");

-- CreateIndex
CREATE INDEX "StockAlias_stockId_idx" ON "StockAlias"("stockId");

-- CreateIndex
CREATE UNIQUE INDEX "StockAlias_normalized_isin_key" ON "StockAlias"("normalized", "isin");

-- CreateIndex
CREATE UNIQUE INDEX "UnresolvedSecurity_normalized_key" ON "UnresolvedSecurity"("normalized");

-- CreateIndex
CREATE INDEX "StockPrice_date_idx" ON "StockPrice"("date");

-- CreateIndex
CREATE UNIQUE INDEX "StockPrice_stockId_date_key" ON "StockPrice"("stockId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockFundamental_stockId_periodEnd_key" ON "StockFundamental"("stockId", "periodEnd");

-- CreateIndex
CREATE INDEX "MonthlyPortfolioSnapshot_periodEnd_isCurrent_idx" ON "MonthlyPortfolioSnapshot"("periodEnd", "isCurrent");

-- CreateIndex
CREATE INDEX "MonthlyPortfolioSnapshot_provenance_periodEnd_idx" ON "MonthlyPortfolioSnapshot"("provenance", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyPortfolioSnapshot_fundId_periodEnd_version_key" ON "MonthlyPortfolioSnapshot"("fundId", "periodEnd", "version");

-- CreateIndex
CREATE INDEX "FundHolding_fundId_snapshotDate_idx" ON "FundHolding"("fundId", "snapshotDate");

-- CreateIndex
CREATE INDEX "FundHolding_stockId_snapshotDate_idx" ON "FundHolding"("stockId", "snapshotDate");

-- CreateIndex
CREATE INDEX "FundHolding_snapshotDate_stockId_positionStatus_idx" ON "FundHolding"("snapshotDate", "stockId", "positionStatus");

-- CreateIndex
CREATE UNIQUE INDEX "FundHolding_snapshotId_rawName_rawIsin_key" ON "FundHolding"("snapshotId", "rawName", "rawIsin");

-- CreateIndex
CREATE INDEX "FundTransaction_periodEnd_status_idx" ON "FundTransaction"("periodEnd", "status");

-- CreateIndex
CREATE INDEX "FundTransaction_stockId_periodEnd_idx" ON "FundTransaction"("stockId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "FundTransaction_fundId_stockId_periodEnd_key" ON "FundTransaction"("fundId", "stockId", "periodEnd");

-- CreateIndex
CREATE INDEX "ManagerTransaction_managerId_periodEnd_idx" ON "ManagerTransaction"("managerId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ManagerTransaction_managerId_fundId_stockId_periodEnd_key" ON "ManagerTransaction"("managerId", "fundId", "stockId", "periodEnd");

-- CreateIndex
CREATE INDEX "SectorExposure_periodEnd_sectorId_idx" ON "SectorExposure"("periodEnd", "sectorId");

-- CreateIndex
CREATE UNIQUE INDEX "SectorExposure_fundId_sectorId_periodEnd_key" ON "SectorExposure"("fundId", "sectorId", "periodEnd");

-- CreateIndex
CREATE INDEX "SectorAggregate_periodEnd_idx" ON "SectorAggregate"("periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "SectorAggregate_sectorId_periodEnd_key" ON "SectorAggregate"("sectorId", "periodEnd");

-- CreateIndex
CREATE INDEX "FundNav_date_idx" ON "FundNav"("date");

-- CreateIndex
CREATE UNIQUE INDEX "FundNav_fundId_date_key" ON "FundNav"("fundId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FundPerformance_fundId_asOf_key" ON "FundPerformance"("fundId", "asOf");

-- CreateIndex
CREATE INDEX "FundQualityScore_asOf_score_idx" ON "FundQualityScore"("asOf", "score");

-- CreateIndex
CREATE UNIQUE INDEX "FundQualityScore_fundId_asOf_key" ON "FundQualityScore"("fundId", "asOf");

-- CreateIndex
CREATE UNIQUE INDEX "ManagerDna_managerId_asOf_key" ON "ManagerDna"("managerId", "asOf");

-- CreateIndex
CREATE INDEX "StockMonthlyStat_periodEnd_accumulationScore_idx" ON "StockMonthlyStat"("periodEnd", "accumulationScore");

-- CreateIndex
CREATE INDEX "StockMonthlyStat_periodEnd_stage_idx" ON "StockMonthlyStat"("periodEnd", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "StockMonthlyStat_stockId_periodEnd_key" ON "StockMonthlyStat"("stockId", "periodEnd");

-- CreateIndex
CREATE INDEX "Signal_periodEnd_type_score_idx" ON "Signal"("periodEnd", "type", "score");

-- CreateIndex
CREATE UNIQUE INDEX "Signal_stockId_periodEnd_type_key" ON "Signal"("stockId", "periodEnd", "type");

-- CreateIndex
CREATE INDEX "SignalHistory_signalId_periodEnd_idx" ON "SignalHistory"("signalId", "periodEnd");

-- CreateIndex
CREATE INDEX "Bet_status_idx" ON "Bet"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaperPortfolio_name_key" ON "PaperPortfolio"("name");

-- CreateIndex
CREATE INDEX "PaperPosition_portfolioId_entryDate_idx" ON "PaperPosition"("portfolioId", "entryDate");

-- CreateIndex
CREATE UNIQUE INDEX "PaperPortfolioValuation_portfolioId_date_key" ON "PaperPortfolioValuation"("portfolioId", "date");

-- CreateIndex
CREATE INDEX "BacktestRun_strategyKey_createdAt_idx" ON "BacktestRun"("strategyKey", "createdAt");

-- CreateIndex
CREATE INDEX "BacktestTrade_runId_entryDate_idx" ON "BacktestTrade"("runId", "entryDate");

-- CreateIndex
CREATE UNIQUE INDEX "BacktestEquityPoint_runId_date_key" ON "BacktestEquityPoint"("runId", "date");

-- CreateIndex
CREATE INDEX "AlertEvent_createdAt_idx" ON "AlertEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AlertEvent_ruleId_stockId_periodEnd_key" ON "AlertEvent"("ruleId", "stockId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchBrief_periodEnd_provenance_key" ON "ResearchBrief"("periodEnd", "provenance");

-- CreateIndex
CREATE UNIQUE INDEX "EngineConfig_key_version_key" ON "EngineConfig"("key", "version");

-- AddForeignKey
ALTER TABLE "DataSource" ADD CONSTRAINT "DataSource_fundHouseId_fkey" FOREIGN KEY ("fundHouseId") REFERENCES "FundHouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapeJob" ADD CONSTRAINT "ScrapeJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapeArtifact" ADD CONSTRAINT "ScrapeArtifact_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScrapeJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapeArtifact" ADD CONSTRAINT "ScrapeArtifact_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapeError" ADD CONSTRAINT "ScrapeError_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScrapeJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataQualityIssue" ADD CONSTRAINT "DataQualityIssue_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScrapeJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataQualityIssue" ADD CONSTRAINT "DataQualityIssue_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MonthlyPortfolioSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fund" ADD CONSTRAINT "Fund_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "FundHouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundManager" ADD CONSTRAINT "FundManager_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "FundHouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTenure" ADD CONSTRAINT "ManagerTenure_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "FundManager"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTenure" ADD CONSTRAINT "ManagerTenure_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stock" ADD CONSTRAINT "Stock_sectorId_fkey" FOREIGN KEY ("sectorId") REFERENCES "Sector"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockAlias" ADD CONSTRAINT "StockAlias_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockPrice" ADD CONSTRAINT "StockPrice_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockFundamental" ADD CONSTRAINT "StockFundamental_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPortfolioSnapshot" ADD CONSTRAINT "MonthlyPortfolioSnapshot_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPortfolioSnapshot" ADD CONSTRAINT "MonthlyPortfolioSnapshot_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScrapeJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPortfolioSnapshot" ADD CONSTRAINT "MonthlyPortfolioSnapshot_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "ScrapeArtifact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundHolding" ADD CONSTRAINT "FundHolding_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MonthlyPortfolioSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundHolding" ADD CONSTRAINT "FundHolding_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundHolding" ADD CONSTRAINT "FundHolding_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundTransaction" ADD CONSTRAINT "FundTransaction_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundTransaction" ADD CONSTRAINT "FundTransaction_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundTransaction" ADD CONSTRAINT "FundTransaction_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MonthlyPortfolioSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTransaction" ADD CONSTRAINT "ManagerTransaction_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "FundManager"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTransaction" ADD CONSTRAINT "ManagerTransaction_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectorExposure" ADD CONSTRAINT "SectorExposure_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectorExposure" ADD CONSTRAINT "SectorExposure_sectorId_fkey" FOREIGN KEY ("sectorId") REFERENCES "Sector"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectorExposure" ADD CONSTRAINT "SectorExposure_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MonthlyPortfolioSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectorAggregate" ADD CONSTRAINT "SectorAggregate_sectorId_fkey" FOREIGN KEY ("sectorId") REFERENCES "Sector"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundNav" ADD CONSTRAINT "FundNav_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundPerformance" ADD CONSTRAINT "FundPerformance_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundQualityScore" ADD CONSTRAINT "FundQualityScore_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerDna" ADD CONSTRAINT "ManagerDna_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "FundManager"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMonthlyStat" ADD CONSTRAINT "StockMonthlyStat_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Signal" ADD CONSTRAINT "Signal_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalHistory" ADD CONSTRAINT "SignalHistory_signalId_fkey" FOREIGN KEY ("signalId") REFERENCES "Signal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bet" ADD CONSTRAINT "Bet_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperPosition" ADD CONSTRAINT "PaperPosition_portfolioId_fkey" FOREIGN KEY ("portfolioId") REFERENCES "PaperPortfolio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperPosition" ADD CONSTRAINT "PaperPosition_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperPortfolioValuation" ADD CONSTRAINT "PaperPortfolioValuation_portfolioId_fkey" FOREIGN KEY ("portfolioId") REFERENCES "PaperPortfolio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BacktestTrade" ADD CONSTRAINT "BacktestTrade_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BacktestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BacktestEquityPoint" ADD CONSTRAINT "BacktestEquityPoint_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BacktestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertEvent" ADD CONSTRAINT "AlertEvent_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AlertRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
