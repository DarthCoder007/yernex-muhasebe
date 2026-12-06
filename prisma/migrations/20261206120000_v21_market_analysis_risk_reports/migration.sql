-- CreateEnum
CREATE TYPE "RiskPeriodType" AS ENUM ('WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "MarketAnalysis" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sectorOrService" TEXT NOT NULL,
    "targetRegion" TEXT NOT NULL DEFAULT 'Türkiye',
    "competitorsJson" JSONB NOT NULL,
    "pricingSummary" JSONB NOT NULL,
    "strategicAdvice" JSONB NOT NULL,
    "sourcesJson" JSONB,
    "mode" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskReport" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "periodType" "RiskPeriodType" NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "riskScore" INTEGER NOT NULL,
    "riskLevel" "RiskLevel" NOT NULL,
    "metricsJson" JSONB NOT NULL,
    "findingsJson" JSONB NOT NULL,
    "recommendationsJson" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketAnalysis_companyId_createdAt_idx" ON "MarketAnalysis"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "RiskReport_companyId_createdAt_idx" ON "RiskReport"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RiskReport_companyId_periodType_periodLabel_key" ON "RiskReport"("companyId", "periodType", "periodLabel");

-- AddForeignKey
ALTER TABLE "MarketAnalysis" ADD CONSTRAINT "MarketAnalysis_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskReport" ADD CONSTRAINT "RiskReport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

