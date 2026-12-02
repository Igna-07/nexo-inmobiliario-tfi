-- DropForeignKey
ALTER TABLE "MaintenanceRequest" DROP CONSTRAINT "MaintenanceRequest_unitId_fkey";

-- DropForeignKey
ALTER TABLE "SettlementLine" DROP CONSTRAINT "SettlementLine_workOrderId_fkey";

-- DropIndex
DROP INDEX "Lease_unitId_idx";

-- CreateIndex
CREATE INDEX "Lease_unitId_status_idx" ON "Lease"("unitId", "status");

-- AddForeignKey
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceRequest" ADD CONSTRAINT "MaintenanceRequest_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Dos contratos vigentes sobre la misma unidad con fechas que se cruzan son
-- imposibles a nivel base, no solo en el formulario: generarian dos cuotas por
-- mes del mismo departamento y dos liquidaciones al propietario. La validacion
-- de la pantalla sigue estando (da un mensaje claro); esto cubre el caso de dos
-- operadores guardando al mismo tiempo.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Lease" ADD CONSTRAINT "lease_sin_superposicion" EXCLUDE USING gist (
  "unitId" WITH =,
  daterange("startDate"::date, "endDate"::date, '[]') WITH &&
) WHERE (status IN ('DRAFT', 'ACTIVE', 'ENDING'));
