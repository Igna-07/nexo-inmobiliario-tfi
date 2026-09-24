-- CreateTable
CREATE TABLE "ConsortiumEmployee" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "cuil" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "basicCents" BIGINT NOT NULL,
    "seniorityPerYearCents" BIGINT NOT NULL DEFAULT 0,
    "extras" TEXT,
    "pensionRate" DOUBLE PRECISION NOT NULL DEFAULT 0.11,
    "pamiRate" DOUBLE PRECISION NOT NULL DEFAULT 0.03,
    "healthRate" DOUBLE PRECISION NOT NULL DEFAULT 0.03,
    "unionRate" DOUBLE PRECISION NOT NULL DEFAULT 0.02,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsortiumEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsortiumPayslip" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "consortiumId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issueDate" TIMESTAMP(3) NOT NULL,
    "lines" TEXT NOT NULL,
    "grossCents" BIGINT NOT NULL,
    "deductionsCents" BIGINT NOT NULL,
    "netCents" BIGINT NOT NULL,
    "employerChargesCents" BIGINT NOT NULL DEFAULT 0,
    "netExpenseId" TEXT,
    "chargesExpenseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsortiumPayslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsortiumEmployee_consortiumId_idx" ON "ConsortiumEmployee"("consortiumId");

-- CreateIndex
CREATE INDEX "ConsortiumPayslip_employeeId_periodYear_periodMonth_idx" ON "ConsortiumPayslip"("employeeId", "periodYear", "periodMonth");

-- CreateIndex
CREATE UNIQUE INDEX "ConsortiumPayslip_orgId_number_key" ON "ConsortiumPayslip"("orgId", "number");

-- AddForeignKey
ALTER TABLE "ConsortiumEmployee" ADD CONSTRAINT "ConsortiumEmployee_consortiumId_fkey" FOREIGN KEY ("consortiumId") REFERENCES "Consortium"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsortiumPayslip" ADD CONSTRAINT "ConsortiumPayslip_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "ConsortiumEmployee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

