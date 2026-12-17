import { z } from "zod";

/*
 * SwingLab API の入力検証（swinglab/docs/contracts.md §6）
 * - 動画・音声は受け付けない：本文は .strict() で、決めた項目以外（video / audio など）があれば 400
 * - 静止画は最大6枚・各200KB（JPEG のみ）。本文全体は 4MB まで（http.ts）
 */
export const MAX_STILLS = 6;
export const MAX_STILL_BYTES = 200 * 1024;
export const MAX_RESULT_BYTES = 512 * 1024;
export const MAX_TRACK_FRAMES = 900;
export const NOTE_MAX = 500;
export const COMMENT_MAX = 2000;

export const STROKES = ["serve", "forehand", "backhand_one", "backhand_two"] as const;
export const HANDS = ["right", "left"] as const;
export const VIEWS = ["side", "back", "front"] as const;

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const num = z.number().finite();

const landmark = z.object({ x: num, y: num, z: num, visibility: num }).strict();
const world = z.object({ x: num, y: num, z: num }).strict();
const frame = z
  .object({
    t: num.min(0).max(600),
    landmarks: z.array(landmark).max(33),
    world: z.array(world).max(33).optional(),
  })
  .strict();
export const poseTrackSchema = z
  .object({
    fps: num.positive().max(1000),
    width: z.number().int().positive().max(10000),
    height: z.number().int().positive().max(10000),
    frames: z.array(frame).min(1).max(MAX_TRACK_FRAMES),
  })
  .strict();

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const still = z
  .object({
    t: num.min(0).max(600),
    jpegBase64: z
      .string()
      .max(Math.ceil((MAX_STILL_BYTES * 4) / 3) + 64)
      .transform((s) => s.replace(/^data:image\/jpeg;base64,/, ""))
      .refine((s) => BASE64.test(s), "base64 ではありません")
      .transform((s) => Buffer.from(s, "base64"))
      .refine((b) => b.length <= MAX_STILL_BYTES, "静止画は1枚200KBまでです")
      .refine((b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8, "JPEG ではありません")
      // メタデータ（EXIF の位置情報など）を消せない形の JPEG は受け付けない（そのまま保存しない）
      .transform((b, ctx) => {
        const clean = stripJpegMetadata(b);
        if (!clean) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "JPEG の形式が想定外のため受け付けられません" });
          return z.NEVER;
        }
        return clean;
      }),
  })
  .strict();

/** 解析結果の中の文字列1つの上限・入れ子の深さの上限（base64 の動画・音声・画像を紛れ込ませない） */
export const MAX_RESULT_STRING = 2000;
export const MAX_RESULT_DEPTH = 12;
function resultShapeOk(v: unknown, depth = 0): boolean {
  if (depth > MAX_RESULT_DEPTH) return false;
  if (typeof v === "string") return v.length <= MAX_RESULT_STRING;
  if (v === null || typeof v === "number" || typeof v === "boolean") return true;
  if (Array.isArray(v)) return v.every((x) => resultShapeOk(x, depth + 1));
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).every(([k, x]) => k.length <= 200 && resultShapeOk(x, depth + 1));
  return false;
}
const jsonObject = z
  .record(z.unknown())
  .refine((v) => Buffer.byteLength(JSON.stringify(v)) <= MAX_RESULT_BYTES, "解析結果が大きすぎます")
  .refine((v) => resultShapeOk(v), `解析結果に長すぎる文字列（${MAX_RESULT_STRING}字超）か深すぎる入れ子があります`);

export const createSwingShareSchema = z
  .object({
    kind: z.literal("swing").optional(),
    memberId: id,
    coachId: id.optional().nullable(),
    stroke: z.enum(STROKES),
    hand: z.enum(HANDS),
    view: z.enum(VIEWS),
    recordedAt: z.string().datetime({ offset: true }),
    result: jsonObject,
    track: poseTrackSchema,
    stills: z.array(still).max(MAX_STILLS).default([]),
    note: z.string().trim().max(NOTE_MAX).optional().nullable(),
  })
  .strict();

// ───────── ラリー分析の共有（swinglab/docs/rally-spec.md §6.3） ─────────
/*
 * 送るのはまとめ・球ごとの記録・コートの形（source / type）・（任意の）静止画・ひとことだけ。
 * 動画・音声・骨格の時系列（track）・ボールの全軌道・画面の座標（court.corners）は受け付けない（.strict() で 400）。
 * stroke・view・track は送らない（あれば 400）。
 */
export const MAX_RALLY_SHOTS = 600;
export const MAX_RALLY_RALLIES = 300;
export const RALLY_STROKES = STROKES;
export const RALLY_MISSING_FIELDS = ["speedKmh", "course", "deep", "type", "bounce", "hitPos", "inCourt"] as const;
const reasonCode = z.string().regex(/^[a-z_]{1,40}$/);
const courtPt = z.object({ x: num.min(-30).max(30), y: num.min(-30).max(30) }).strict();
const nn = z.number().int().min(0).max(100000);
const kmh = z.number().int().min(0).max(400);
const rallyShot = z
  .object({
    seq: z.number().int().min(1).max(10000),
    rally: z.number().int().min(1).max(10000),
    orderInRally: z.number().int().min(1).max(10000),
    by: z.enum(["self", "opponent"]),
    playerShotNo: z.number().int().min(1).max(10000).nullable(),
    t: num.min(0).max(3600),
    flightSec: num.min(0).max(10).nullable(),
    type: z.enum(RALLY_STROKES).nullable(),
    isReturn: z.boolean(),
    hitPos: courtPt.nullable(),
    bounce: courtPt.nullable(),
    speedKmh: kmh.nullable(),
    speedConfidence: z.enum(["high", "medium", "low"]).nullable(),
    course: z.enum(["cross", "straight", "center"]).nullable(),
    deep: z.boolean().nullable(),
    inCourt: z.enum(["in", "near_line", "out", "net"]).nullable(),
    missing: z.array(z.object({ field: z.enum(RALLY_MISSING_FIELDS), reason: reasonCode }).strict()).max(20),
    /** 打った球をうまく見分けられなかったラリーの球（着地点だけ参考。アプリの品質チェック第1回の対応） */
    lowQuality: z.literal(true).optional(),
  })
  .strict();
const rallySummary = z
  .object({
    selfShots: nn,
    selfShotsByType: z.object({ serve: nn, forehand: nn, backhand_one: nn, backhand_two: nn, other: nn }).strict(),
    opponentShots: nn,
    rallyCount: nn,
    longestRally: nn,
    speed: z.object({ avgKmh: kmh.nullable(), maxKmh: kmh.nullable(), maxShotSeq: z.number().int().min(1).nullable(), measured: nn, total: nn }).strict(),
    deep: z.object({ count: nn, of: nn }).strict(),
    course: z.object({ cross: nn, straight: nn, center: nn, unknown: nn }).strict(),
    opponentServeAvgKmh: kmh.nullable(),
  })
  .strict();
export const rallyPayloadSchema = z
  .object({
    engineVersion: z.string().min(1).max(40),
    fps: num.positive().max(1000),
    court: z.object({ source: z.enum(["auto", "manual"]), type: z.enum(["singles"]) }).strict(),
    rallies: z
      .array(
        z
          .object({ index: z.number().int().min(1), start: num.min(0).max(3600), end: num.min(0).max(3600), shotCount: nn, quality: z.enum(["ok", "low"]).optional() })
          .strict(),
      )
      .max(MAX_RALLY_RALLIES),
    shots: z.array(rallyShot).max(MAX_RALLY_SHOTS),
    summary: rallySummary,
  })
  .strict()
  .refine((v) => Buffer.byteLength(JSON.stringify(v)) <= MAX_RESULT_BYTES, "ラリーの記録が大きすぎます");
export type RallyPayload = z.infer<typeof rallyPayloadSchema>;

export const createRallyShareSchema = z
  .object({
    kind: z.literal("rally"),
    memberId: id,
    coachId: id.optional().nullable(),
    hand: z.enum(HANDS),
    recordedAt: z.string().datetime({ offset: true }),
    rally: rallyPayloadSchema,
    stills: z.array(still).max(MAX_STILLS).default([]),
    note: z.string().trim().max(NOTE_MAX).optional().nullable(),
  })
  .strict();

/** kind が "rally" ならラリー、無い・"swing" ならスイング解析（古いアプリは kind を送らない） */
export const createShareSchema = z.union([createRallyShareSchema, createSwingShareSchema]);
export type CreateShareInput = z.infer<typeof createShareSchema>;

/**
 * ラリーの一覧用の値（S14・S28）。サーバーで球ごとの記録から数え直す（送られたまとめは信じない）。
 * 打った球をうまく見分けられなかったラリーの球（lowQuality）は数に入れず、そのラリーの数だけ lowRallies に入れる
 */
export function rallyStatsOf(p: RallyPayload) {
  const self = p.shots.filter((s) => s.by === "self" && !s.lowQuality);
  const deepOf = self.filter((s) => s.deep != null);
  const lowRallies = new Set(p.shots.filter((s) => s.lowQuality).map((s) => s.rally)).size;
  return {
    selfShots: self.length,
    deep: { count: deepOf.filter((s) => s.deep).length, of: deepOf.length },
    speed: { measured: self.filter((s) => s.speedKmh != null).length, total: self.length },
    lowRallies,
  };
}

const point = z.tuple([num.min(0).max(1), num.min(0).max(1)]);
/** ラリーの共有に書き込めるペン（軌跡の水色とシアンが紛れるため：swinglab/docs/design-system.md §8.3） */
export const RALLY_PEN_COLORS = ["magenta", "lime"] as const;
export const drawingSchema = z
  .object({
    color: z.enum(["magenta", "cyan", "lime"]),
    strokes: z.array(z.array(point).min(1).max(2000)).min(1).max(50),
  })
  .strict();

export const createCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(COMMENT_MAX),
    t: num.min(0).max(600).optional().nullable(),
    drawing: drawingSchema.optional().nullable(),
  })
  .strict();

export const listQuerySchema = z.object({
  box: z.enum(["inbox", "sent", "all"]).default("all"),
  status: z.enum(["unread", "waiting", "all"]).default("all"),
  memberId: id.optional(),
  stroke: z.enum(STROKES).optional(),
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** ラリーの共有を知っている版のアプリだけ "1" を付ける。無い（古い版）ときはスイング解析の共有だけ返す */
  withRally: z.enum(["1"]).optional(),
});

/** PKCE の codeVerifier（43〜128文字）は必須。形の誤りも 400 invalid_code にそろえる（route 側） */
export const exchangeSchema = z.object({ code: z.string().min(20).max(200), codeVerifier: z.string().min(1).max(128) }).strict();
export const staffLoginSchema = z.object({ email: z.string().trim().max(254), password: z.string().max(128) }).strict();
export const pushTokenSchema = z
  .object({
    token: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/, "Expo のプッシュトークンではありません"),
  })
  .strict();

/**
 * 実機での確かめ待ちのルール（ゲート3 D1：サーブの腰2ルール）。注意・要確認は「参考」として数える。
 * アプリの OK_WITHHELD_RULE_IDS（swinglab/app/src/lib/present.ts）と同じ。判定に pendingVerification があればそちらを優先する
 */
export const PENDING_VERIFICATION_RULE_IDS = ["serve_trunk_extension", "serve_trunk_lateral_tilt"] as const;

const judgementLike = z
  .object({
    ruleId: z.string(),
    level: z.string(),
    pendingVerification: z.unknown(),
  })
  .passthrough();

const countsSchema = z
  .object({
    counts: z
      .object({
        alert: z.number().int().min(0),
        caution: z.number().int().min(0),
        reference: z.number().int().min(0).optional(),
      })
      .passthrough(),
  })
  .passthrough();
const confidenceSchema = z.object({ level: z.enum(["high", "medium", "low"]) }).passthrough();
/** 判定の配列（形の違う要素は数えない） */
const judgements = (v: unknown) =>
  Array.isArray(v)
    ? v.flatMap((x) => {
        const r = judgementLike.safeParse(x);
        return r.success ? [r.data] : [];
      })
    : null;

/**
 * 解析結果から、一覧に出す件数（要確認・注意・参考）と信頼度だけを取り出す（形が違っても落ちない）。
 * injuryRisks / efficiency の判定があれば、そこから数え直す（D12：エンジン 0.1.0 の古い結果は overall.counts の
 * caution / alert に腰2ルールが入ったままのため）。判定が読めないときは overall.counts（reference があればそれも）を使う
 */
export function summarizeResult(result: Record<string, unknown>) {
  const overall = countsSchema.safeParse(result.overall);
  const conf = confidenceSchema.safeParse(result.confidence);
  const confidence = conf.success ? conf.data.level : null;
  const injury = judgements(result.injuryRisks),
    efficiency = judgements(result.efficiency);
  if (injury || efficiency) {
    const c = { alertCount: 0, cautionCount: 0, referenceCount: 0 };
    for (const j of [...(injury ?? []), ...(efficiency ?? [])]) {
      if (j.level !== "alert" && j.level !== "caution") continue;
      const pending = typeof j.pendingVerification === "boolean" ? j.pendingVerification : (PENDING_VERIFICATION_RULE_IDS as readonly string[]).includes(j.ruleId);
      if (pending) c.referenceCount++;
      else if (j.level === "alert") c.alertCount++;
      else c.cautionCount++;
    }
    return { ...c, confidence };
  }
  const counts = overall.success ? overall.data.counts : null;
  return {
    alertCount: counts?.alert ?? 0,
    cautionCount: counts?.caution ?? 0,
    referenceCount: counts?.reference ?? 0,
    confidence,
  };
}

/**
 * JPEG から APP1（EXIF・XMP の位置情報など）・APP13（IPTC）・COM（コメント）を取り除く。
 * 想定外の形（SOS までのセグメントが読めない）なら null を返す（呼び出し側で拒否する）
 */
export function stripJpegMetadata(buf: Buffer): Buffer | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xda) {
      parts.push(buf.subarray(i));
      return Buffer.concat(parts);
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) parts.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}
