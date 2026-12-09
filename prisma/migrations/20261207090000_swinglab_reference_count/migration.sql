-- SwingLab（ゲート3 D1／D12）：一覧の件数に「参考」（確かめ待ちのサーブの腰2ルールの注意・要確認）を足す
ALTER TABLE "SwingShare" ADD COLUMN "referenceCount" INTEGER NOT NULL DEFAULT 0;

-- 既存の共有を result の判定（injuryRisks / efficiency）から数え直す。
-- エンジン 0.1.0 の古い結果は overall.counts の caution / alert に腰2ルールが入っているため、ここで「参考」に移す。
-- pendingVerification（真偽値）があればそれを、無ければ ruleId で判断する（src/lib/swinglab/schema.ts の summarizeResult と同じ）。
-- 判定の配列が無い・読めない共有は触らない（従来の件数のまま、reference は 0）
WITH j AS (
  SELECT s."id",
         e->>'level' AS level,
         CASE WHEN jsonb_typeof(e->'pendingVerification') = 'boolean' THEN (e->>'pendingVerification')::boolean
              ELSE COALESCE(e->>'ruleId', '') IN ('serve_trunk_extension', 'serve_trunk_lateral_tilt') END AS pending
  FROM "SwingShare" s
  CROSS JOIN LATERAL jsonb_array_elements(
    (CASE WHEN jsonb_typeof(s."result"->'injuryRisks') = 'array' THEN s."result"->'injuryRisks' ELSE '[]'::jsonb END) ||
    (CASE WHEN jsonb_typeof(s."result"->'efficiency') = 'array' THEN s."result"->'efficiency' ELSE '[]'::jsonb END)
  ) AS e
  WHERE jsonb_typeof(e) = 'object'
), c AS (
  SELECT "id",
         COUNT(*) FILTER (WHERE level = 'alert' AND NOT pending)::int AS a,
         COUNT(*) FILTER (WHERE level = 'caution' AND NOT pending)::int AS w,
         COUNT(*) FILTER (WHERE level IN ('alert', 'caution') AND pending)::int AS r
  FROM j
  GROUP BY "id"
)
UPDATE "SwingShare" s
SET "alertCount" = c.a, "cautionCount" = c.w, "referenceCount" = c.r
FROM c
WHERE s."id" = c."id";
