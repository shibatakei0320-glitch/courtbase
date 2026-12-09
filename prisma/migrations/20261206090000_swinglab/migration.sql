-- CreateTable
CREATE TABLE "SwingAppToken" (
    "id" TEXT NOT NULL,
    "memberId" TEXT,
    "staffId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwingAppToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SwingAuthCode" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwingAuthCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SwingShare" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sharedByMemberId" TEXT,
    "createdByStaffId" TEXT,
    "coachId" TEXT,
    "toFacility" BOOLEAN NOT NULL DEFAULT false,
    "stroke" TEXT NOT NULL,
    "hand" TEXT NOT NULL,
    "view" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "result" JSONB NOT NULL,
    "track" JSONB NOT NULL,
    "note" TEXT,
    "alertCount" INTEGER NOT NULL DEFAULT 0,
    "cautionCount" INTEGER NOT NULL DEFAULT 0,
    "confidence" TEXT,
    "lastMemberAt" TIMESTAMP(3),
    "lastCoachAt" TIMESTAMP(3),
    "memberReadAt" TIMESTAMP(3),
    "coachReadAt" TIMESTAMP(3),
    "lineNotifiedAt" TIMESTAMP(3),
    "lineDeferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwingShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SwingStill" (
    "id" TEXT NOT NULL,
    "shareId" TEXT NOT NULL,
    "t" DOUBLE PRECISION NOT NULL,
    "jpeg" BYTEA NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SwingStill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SwingComment" (
    "id" TEXT NOT NULL,
    "shareId" TEXT NOT NULL,
    "memberId" TEXT,
    "staffId" TEXT,
    "body" TEXT NOT NULL,
    "t" DOUBLE PRECISION,
    "drawing" JSONB,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwingComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SwingPushToken" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwingPushToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SwingAppToken_memberId_idx" ON "SwingAppToken"("memberId");

-- CreateIndex
CREATE INDEX "SwingAppToken_staffId_idx" ON "SwingAppToken"("staffId");

-- CreateIndex
CREATE INDEX "SwingShare_memberId_idx" ON "SwingShare"("memberId");

-- CreateIndex
CREATE INDEX "SwingShare_coachId_idx" ON "SwingShare"("coachId");

-- CreateIndex
CREATE INDEX "SwingShare_updatedAt_idx" ON "SwingShare"("updatedAt");

-- CreateIndex
CREATE INDEX "SwingStill_shareId_idx" ON "SwingStill"("shareId");

-- CreateIndex
CREATE INDEX "SwingComment_shareId_idx" ON "SwingComment"("shareId");

-- CreateIndex
CREATE UNIQUE INDEX "SwingPushToken_token_key" ON "SwingPushToken"("token");

-- CreateIndex
CREATE INDEX "SwingPushToken_staffId_idx" ON "SwingPushToken"("staffId");

-- AddForeignKey
ALTER TABLE "SwingAppToken" ADD CONSTRAINT "SwingAppToken_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingAppToken" ADD CONSTRAINT "SwingAppToken_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingAuthCode" ADD CONSTRAINT "SwingAuthCode_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingShare" ADD CONSTRAINT "SwingShare_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingShare" ADD CONSTRAINT "SwingShare_sharedByMemberId_fkey" FOREIGN KEY ("sharedByMemberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingShare" ADD CONSTRAINT "SwingShare_createdByStaffId_fkey" FOREIGN KEY ("createdByStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingShare" ADD CONSTRAINT "SwingShare_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingStill" ADD CONSTRAINT "SwingStill_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "SwingShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingComment" ADD CONSTRAINT "SwingComment_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "SwingShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingComment" ADD CONSTRAINT "SwingComment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingComment" ADD CONSTRAINT "SwingComment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwingPushToken" ADD CONSTRAINT "SwingPushToken_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

