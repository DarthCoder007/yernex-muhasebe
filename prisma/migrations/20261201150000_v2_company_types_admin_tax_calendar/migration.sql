-- CreateEnum
CREATE TYPE "PartnerKind" AS ENUM ('ORTAK', 'YONETIM_KURULU');

-- AlterEnum (veri korunarak): LTD → LIMITED, AS → ANONIM, + ORTAKLIK
-- Prisma'nın ürettiği "yeni tip + cast" yöntemi mevcut LTD/AS satırlarında hata verirdi.
ALTER TYPE "CompanyType" RENAME VALUE 'LTD' TO 'LIMITED';
ALTER TYPE "CompanyType" RENAME VALUE 'AS' TO 'ANONIM';
ALTER TYPE "CompanyType" ADD VALUE IF NOT EXISTS 'ORTAKLIK';

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "capital" DECIMAL(15,2);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CompanyPartner" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "PartnerKind" NOT NULL DEFAULT 'ORTAK',
    "name" TEXT NOT NULL,
    "taxIdType" "TaxIdType",
    "taxNumber" VARCHAR(11),
    "sharePercent" DECIMAL(5,2),
    "title" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyPartner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxObligationStatus" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedById" TEXT,

    CONSTRAINT "TaxObligationStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetUserId" TEXT,
    "targetCompanyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompanyPartner_companyId_kind_idx" ON "CompanyPartner"("companyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "TaxObligationStatus_companyId_key_key" ON "TaxObligationStatus"("companyId", "key");

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "User_lastSeenAt_idx" ON "User"("lastSeenAt");

-- AddForeignKey
ALTER TABLE "CompanyPartner" ADD CONSTRAINT "CompanyPartner_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxObligationStatus" ADD CONSTRAINT "TaxObligationStatus_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: şirket türüne özel varsayılan gider kategorileri (mevcut şirketler)
INSERT INTO "ExpenseCategory" ("id", "companyId", "name", "isKkegDefault", "createdAt")
SELECT gen_random_uuid()::text, c."id", 'Huzur Hakkı', false, CURRENT_TIMESTAMP
FROM "Company" c WHERE c."type"::text IN ('LIMITED', 'ANONIM')
ON CONFLICT ("companyId", "name") DO NOTHING;

INSERT INTO "ExpenseCategory" ("id", "companyId", "name", "isKkegDefault", "createdAt")
SELECT gen_random_uuid()::text, c."id", 'SGK / Bağ-Kur Primleri', false, CURRENT_TIMESTAMP
FROM "Company" c WHERE c."type"::text = 'SAHIS'
ON CONFLICT ("companyId", "name") DO NOTHING;
