-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "rpaNumber" TEXT;

-- CreateTable
CREATE TABLE "Consortium" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cuit" TEXT,
    "addressLine" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT 'Ciudad Autonoma de Buenos Aires',
    "reserveRate" DOUBLE PRECISION NOT NULL DEFAULT 0.05,
    "lateInterestRate" DOUBLE PRECISION NOT NULL DEFAULT 0.03,
    "dueDay" INTEGER NOT NULL DEFAULT 10,
    "openingCashCents" BIGINT NOT NULL DEFAULT 0,
    "openingReserveCents" BIGINT NOT NULL DEFAULT 0,
    "bankCbu" TEXT,
    "bankAlias" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consortium_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumUnit" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "coefficientPct" DOUBLE PRECISION NOT NULL,
    "ownerId" TEXT,
    "openingBalanceCents" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsortiumUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumExpense" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ORDINARY',
    "description" TEXT NOT NULL,
    "vendorName" TEXT,
    "vendorCuit" TEXT,
    "invoiceNumber" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "paidFromReserve" BOOLEAN NOT NULL DEFAULT false,
    "liquidationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsortiumExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumLiquidation" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issueDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "ordinaryCents" BIGINT NOT NULL,
    "extraordinaryCents" BIGINT NOT NULL,
    "reserveCents" BIGINT NOT NULL,
    "interestCents" BIGINT NOT NULL,
    "cashOpeningCents" BIGINT NOT NULL,
    "cashInCents" BIGINT NOT NULL,
    "cashOutCents" BIGINT NOT NULL,
    "cashClosingCents" BIGINT NOT NULL,
    "reserveOpeningCents" BIGINT NOT NULL,
    "reserveUsedCents" BIGINT NOT NULL,
    "reserveClosingCents" BIGINT NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsortiumLiquidation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumCharge" (
    "id" TEXT NOT NULL,
    "liquidationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "previousBalanceCents" BIGINT NOT NULL,
    "interestCents" BIGINT NOT NULL,
    "ordinaryCents" BIGINT NOT NULL,
    "extraordinaryCents" BIGINT NOT NULL,
    "reserveCents" BIGINT NOT NULL,
    "chargeCents" BIGINT NOT NULL,

    CONSTRAINT "ConsortiumCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumPayment" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'TRANSFER',
    "reference" TEXT,
    "liquidationId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsortiumPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Consortium_orgId_name_idx" ON "Consortium"("orgId", "name");

-- CreateIndex
CREATE INDEX "ConsortiumUnit_orgId_idx" ON "ConsortiumUnit"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsortiumUnit_consortiumId_label_key" ON "ConsortiumUnit"("consortiumId", "label");

-- CreateIndex
CREATE INDEX "ConsortiumExpense_consortiumId_liquidationId_idx" ON "ConsortiumExpense"("consortiumId", "liquidationId");

-- CreateIndex
CREATE INDEX "ConsortiumLiquidation_consortiumId_periodYear_periodMonth_idx" ON "ConsortiumLiquidation"("consortiumId", "periodYear", "periodMonth");

-- CreateIndex
CREATE UNIQUE INDEX "ConsortiumLiquidation_orgId_number_key" ON "ConsortiumLiquidation"("orgId", "number");

-- CreateIndex
CREATE INDEX "ConsortiumCharge_unitId_idx" ON "ConsortiumCharge"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsortiumCharge_liquidationId_unitId_key" ON "ConsortiumCharge"("liquidationId", "unitId");

-- CreateIndex
CREATE INDEX "ConsortiumPayment_unitId_idx" ON "ConsortiumPayment"("unitId");

-- CreateIndex
CREATE INDEX "ConsortiumPayment_consortiumId_liquidationId_idx" ON "ConsortiumPayment"("consortiumId", "liquidationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsortiumPayment_orgId_number_key" ON "ConsortiumPayment"("orgId", "number");

-- AddForeignKey
ALTER TABLE "Consortium" ADD CONSTRAINT "Consortium_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumUnit" ADD CONSTRAINT "ConsortiumUnit_consortiumId_fkey" FOREIGN KEY ("consortiumId") REFERENCES "Consortium"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumUnit" ADD CONSTRAINT "ConsortiumUnit_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumExpense" ADD CONSTRAINT "ConsortiumExpense_consortiumId_fkey" FOREIGN KEY ("consortiumId") REFERENCES "Consortium"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumExpense" ADD CONSTRAINT "ConsortiumExpense_liquidationId_fkey" FOREIGN KEY ("liquidationId") REFERENCES "ConsortiumLiquidation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumLiquidation" ADD CONSTRAINT "ConsortiumLiquidation_consortiumId_fkey" FOREIGN KEY ("consortiumId") REFERENCES "Consortium"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumCharge" ADD CONSTRAINT "ConsortiumCharge_liquidationId_fkey" FOREIGN KEY ("liquidationId") REFERENCES "ConsortiumLiquidation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumCharge" ADD CONSTRAINT "ConsortiumCharge_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "ConsortiumUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumPayment" ADD CONSTRAINT "ConsortiumPayment_consortiumId_fkey" FOREIGN KEY ("consortiumId") REFERENCES "Consortium"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumPayment" ADD CONSTRAINT "ConsortiumPayment_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "ConsortiumUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumPayment" ADD CONSTRAINT "ConsortiumPayment_liquidationId_fkey" FOREIGN KEY ("liquidationId") REFERENCES "ConsortiumLiquidation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

