-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "closerId" TEXT,
ADD COLUMN     "handedOffAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_closerId_fkey" FOREIGN KEY ("closerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

