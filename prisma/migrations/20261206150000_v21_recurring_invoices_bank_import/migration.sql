-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "importHash" VARCHAR(64);

-- CreateTable
CREATE TABLE "RecurringInvoice" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "InvoiceDirection" NOT NULL,
    "invoiceType" "InvoiceType" NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'TRY',
    "frequency" "RecurringFrequency" NOT NULL,
    "anchorDay" INTEGER NOT NULL,
    "nextRunDate" DATE NOT NULL,
    "endDate" DATE,
    "dueDays" INTEGER,
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,
    "itemsJson" JSONB NOT NULL,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastGeneratedAt" TIMESTAMP(3),
    "lastInvoiceId" TEXT,
    "generatedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecurringInvoice_companyId_isActive_nextRunDate_idx" ON "RecurringInvoice"("companyId", "isActive", "nextRunDate");

-- CreateIndex
CREATE INDEX "RecurringInvoice_contactId_idx" ON "RecurringInvoice"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_accountId_importHash_key" ON "Transaction"("accountId", "importHash");

-- AddForeignKey
ALTER TABLE "RecurringInvoice" ADD CONSTRAINT "RecurringInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringInvoice" ADD CONSTRAINT "RecurringInvoice_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

