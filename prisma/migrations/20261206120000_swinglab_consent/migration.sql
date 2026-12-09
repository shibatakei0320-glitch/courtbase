-- CreateTable
CREATE TABLE "SwingConsent" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "termsVersion" TEXT,
    "termsAgreedAt" TIMESTAMP(3),
    "receiveFromCoach" BOOLEAN NOT NULL DEFAULT false,
    "shareStills" BOOLEAN NOT NULL,
    "guardianId" TEXT,
    "guardianConsentAt" TIMESTAMP(3),
    "updatedByMemberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwingConsent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SwingConsent_memberId_key" ON "SwingConsent"("memberId");

-- AddForeignKey
ALTER TABLE "SwingConsent" ADD CONSTRAINT "SwingConsent_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingConsent" ADD CONSTRAINT "SwingConsent_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

