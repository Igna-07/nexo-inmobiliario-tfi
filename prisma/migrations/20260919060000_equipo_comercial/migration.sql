-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "captorId" TEXT,
ADD COLUMN     "captorPaidAt" TIMESTAMP(3),
ADD COLUMN     "captorSharePct" DOUBLE PRECISION,
ADD COLUMN     "closerPaidAt" TIMESTAMP(3),
ADD COLUMN     "closerSharePct" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "defaultCaptorSharePct" DOUBLE PRECISION NOT NULL DEFAULT 0.1,
ADD COLUMN     "defaultCloserSharePct" DOUBLE PRECISION NOT NULL DEFAULT 0.2;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_captorId_fkey" FOREIGN KEY ("captorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Operaciones existentes: el captador es el agente de la publicacion.
UPDATE "Deal" d SET "captorId" = l."agentId" FROM "Listing" l WHERE d."listingId" = l."id" AND d."captorId" IS NULL;
