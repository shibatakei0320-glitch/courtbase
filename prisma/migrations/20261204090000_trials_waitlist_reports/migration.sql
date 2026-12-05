-- CreateEnum
CREATE TYPE "TrialStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'DONE', 'JOINED', 'DECLINED', 'CANCELED');

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "associationYear" INTEGER;

-- AlterTable
ALTER TABLE "Setting" ADD COLUMN     "eventPayOnSite" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Trial" (
    "id" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastKana" TEXT,
    "firstKana" TEXT,
    "birthDate" TIMESTAMP(3),
    "target" "ClassTarget" NOT NULL DEFAULT 'ADULT',
    "guardianName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "lineUserId" TEXT,
    "experience" TEXT,
    "wish" TEXT,
    "source" TEXT,
    "status" "TrialStatus" NOT NULL DEFAULT 'REQUESTED',
    "classId" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "memberId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassWaitlist" (
    "id" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "note" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassWaitlist_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Trial_status_createdAt_idx" ON "Trial"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClassWaitlist_classId_memberId_key" ON "ClassWaitlist"("classId", "memberId");

-- AddForeignKey
ALTER TABLE "Trial" ADD CONSTRAINT "Trial_classId_fkey" FOREIGN KEY ("classId") REFERENCES "SchoolClass"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trial" ADD CONSTRAINT "Trial_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassWaitlist" ADD CONSTRAINT "ClassWaitlist_classId_fkey" FOREIGN KEY ("classId") REFERENCES "SchoolClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassWaitlist" ADD CONSTRAINT "ClassWaitlist_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

