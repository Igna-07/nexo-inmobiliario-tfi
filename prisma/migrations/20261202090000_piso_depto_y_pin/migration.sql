-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "number" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pinHash" TEXT,
ADD COLUMN     "pinMustChange" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pinSetAt" TIMESTAMP(3);

