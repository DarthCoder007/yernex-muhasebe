-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "series" VARCHAR(3);

-- CreateIndex
CREATE INDEX "Invoice_companyId_direction_invoiceNumber_idx" ON "Invoice"("companyId", "direction", "invoiceNumber");
