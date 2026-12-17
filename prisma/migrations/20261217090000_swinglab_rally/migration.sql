-- SwingLab ラリー分析の共有（swinglab/docs/rally-spec.md §6.3）
-- 既存の共有はすべてスイング解析（kind = 'swing'）。ラリーの共有は stroke・view・track を持たない
ALTER TABLE "SwingShare" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'swing';
ALTER TABLE "SwingShare" ADD COLUMN "rallyStats" JSONB;
ALTER TABLE "SwingShare" ALTER COLUMN "stroke" DROP NOT NULL;
ALTER TABLE "SwingShare" ALTER COLUMN "view" DROP NOT NULL;
ALTER TABLE "SwingShare" ALTER COLUMN "track" DROP NOT NULL;
