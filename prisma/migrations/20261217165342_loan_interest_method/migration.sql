-- CreateEnum
CREATE TYPE "InterestMethod" AS ENUM ('FLAT', 'REDUCING');

-- AlterTable
ALTER TABLE "Debt" ADD COLUMN     "interestMethod" "InterestMethod" NOT NULL DEFAULT 'FLAT';
