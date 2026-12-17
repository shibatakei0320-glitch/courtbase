import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ApiError, forbidden, handle, json, MAX_BODY_BYTES, readJson, requireAppUser } from "@/lib/swinglab/http";
import { createShareSchema, listQuerySchema, rallyStatsOf, summarizeResult } from "@/lib/swinglab/schema";
import { assertSwingCoach, auditApp, flags, fullName, guardianNameOf, swingCoachWhere, swingFamilyMember, visibleWhere } from "@/lib/swinglab/shares";
import { assertCanWrite, consentOf, consentRequired } from "@/lib/swinglab/consent";
import { coachRecipients, notifyMemberLine, pushToStaff } from "@/lib/swinglab/notify";

export const dynamic = "force-dynamic";

/**
 * POST /api/swinglab/shares
 * 会員（保護者）→ コーチ：memberId は自分か18歳未満の子どもだけ。coachId を省くと施設（在籍中のスタッフ）宛て
 * コーチ → 会員：memberId の会員に送る（持ち主は会員、作成者としてコーチを記録）
 * 動画・音声は受け付けない（決めた項目以外は 400）。静止画は最大6枚・各200KB（メタデータはスキーマで除去）
 * 18歳未満の子ども本人のトークンは 403 junior_read_only（保護者のアカウントから共有する）
 */
export const POST = handle(async (req: Request) => {
  const u = await requireAppUser(req);
  assertCanWrite(u);
  const input = await readJson(req, createShareSchema, MAX_BODY_BYTES);
  const isRally = input.kind === "rally";
  // ラリー分析は試験中（CEO 決定 2026-12-17）：会員からのラリーの共有は、会員に開けるまで受け付けない
  if (isRally && u.kind === "member" && process.env.SWINGLAB_RALLY_MEMBERS !== "on") {
    throw new ApiError(403, "rally_trial", "ラリー分析は試験中のため、いまは共有できません");
  }
  // ラリー：判定がないので件数は 0。一覧用の値は球ごとの記録から数え直す（rally-spec §6.3）
  const summary = input.kind === "rally" ? { alertCount: 0, cautionCount: 0, referenceCount: 0, confidence: null } : summarizeResult(input.result);
  const now = new Date();

  let owner: { id: string; lastName: string; firstName: string };
  let data: Omit<Prisma.SwingShareUncheckedCreateInput, "memberId" | "kind" | "stroke" | "hand" | "view" | "recordedAt" | "result" | "track" | "rallyStats">;
  if (u.kind === "member") {
    const m = await swingFamilyMember(u.member, input.memberId); // 自分か18歳未満の子だけ（CEO決定 S8）
    if (!m || m.id !== input.memberId) throw forbidden("ご本人か18歳未満のお子さまの分だけ共有できます");
    if (m.status === "WITHDRAWN") throw forbidden("退会済みの会員は共有できません");
    const consent = await consentOf(m);
    if (!consent.canShare) throw consentRequired(403, "18歳未満の方の共有には、保護者の方の同意が必要です");
    if (input.stills.length && !consent.shareStills) throw consentRequired(400, "静止画の共有に同意していないため、静止画は送れません");
    if (input.coachId) {
      // 送れるのは /me の coaches と同じ範囲（オーナーと有効なクラスの担当コーチ：CEO決定 S6）
      const coach = await db.staff.findFirst({ where: { AND: [{ id: input.coachId }, swingCoachWhere] }, select: { id: true } });
      if (!coach) throw new ApiError(400, "invalid_coach", "このコーチには送れません");
    }
    owner = m;
    data = { sharedByMemberId: u.member.id, coachId: input.coachId ?? null, toFacility: !input.coachId, lastMemberAt: now };
  } else {
    await assertSwingCoach(u.staff.id); // 担当クラスを持つコーチとオーナーだけ（範囲外は 403 not_coach）
    const m = await db.member.findUnique({
      where: { id: input.memberId },
      select: { id: true, lastName: true, firstName: true, status: true, birthDate: true, guardianId: true },
    });
    if (!m || m.status === "WITHDRAWN") throw new ApiError(400, "invalid_member", "この会員には送れません");
    const consent = await consentOf(m);
    if (!consent.receiveFromCoach || !consent.canShare) throw consentRequired(403, "会員さんがアプリで受け取りを許可すると送れます");
    if (input.stills.length && !consent.shareStills) throw consentRequired(400, "この会員さんは静止画の共有に同意していないため、静止画は送れません");
    owner = m;
    data = { createdByStaffId: u.staff.id, coachId: u.staff.id, toFacility: false, lastCoachAt: now, coachReadAt: now };
  }

  const share = await db.swingShare.create({
    data: {
      ...data,
      memberId: owner.id,
      ...(input.kind === "rally"
        ? {
            kind: "rally",
            stroke: null,
            view: null,
            result: input.rally as unknown as Prisma.InputJsonValue,
            rallyStats: rallyStatsOf(input.rally) as Prisma.InputJsonValue,
          }
        : {
            kind: "swing",
            stroke: input.stroke,
            view: input.view,
            result: input.result as Prisma.InputJsonValue,
            track: input.track as unknown as Prisma.InputJsonValue,
          }),
      hand: input.hand,
      recordedAt: new Date(input.recordedAt),
      note: input.note || null,
      ...summary,
      ...(u.kind === "member" ? { memberReadAt: now } : {}),
      stills: { create: input.stills.map((s, order) => ({ t: s.t, jpeg: new Uint8Array(s.jpegBase64), order })) },
    },
    select: { id: true, coachId: true, toFacility: true, memberId: true },
  });
  await auditApp(u, "swinglab.share.create", share.id, `${isRally ? "rally " : ""}stills:${input.stills.length}`);

  if (u.kind === "member") await pushToStaff(await coachRecipients(share), isRally ? "sharedRally" : "shared", fullName(owner), { shareId: share.id, type: "shared" });
  else await notifyMemberLine(share.id, "sent");

  return json({ id: share.id }, 201);
});

/**
 * GET /api/swinglab/shares?box=inbox|sent|all&status=unread|waiting|all&memberId=&stroke=&before=&limit=
 * 一覧（判定の件数・ストローク・日時・未読）。本体（骨格・静止画）は含めない
 */
export const GET = handle(async (req: NextRequest) => {
  const u = await requireAppUser(req);
  const q = listQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) throw new ApiError(400, "invalid_input", "条件が正しくありません");
  const { box, status, memberId, stroke, before, limit, withRally } = q.data;

  const boxWhere: Prisma.SwingShareWhereInput =
    box === "all"
      ? {}
      : u.kind === "member"
        ? { createdByStaffId: box === "inbox" ? { not: null } : null }
        : box === "inbox"
          ? { createdByStaffId: null, OR: [{ coachId: u.staff.id }, { toFacility: true }] }
          : { createdByStaffId: u.staff.id };

  const rows = await db.swingShare.findMany({
    where: {
      AND: [
        await visibleWhere(u),
        boxWhere,
        memberId ? { memberId } : {},
        stroke ? { stroke } : {},
        // 古い版のアプリ（ラリーを知らない）には、スイング解析の共有だけ返す（品質チェック RA-軽微5）
        withRally ? {} : { kind: "swing" },
        before ? { updatedAt: { lt: new Date(before) } } : {},
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: status === "all" ? limit : 500,
    select: {
      id: true,
      memberId: true,
      kind: true,
      rallyStats: true,
      stroke: true,
      hand: true,
      view: true,
      recordedAt: true,
      alertCount: true,
      cautionCount: true,
      referenceCount: true,
      confidence: true,
      toFacility: true,
      lastMemberAt: true,
      lastCoachAt: true,
      memberReadAt: true,
      coachReadAt: true,
      createdAt: true,
      updatedAt: true,
      createdByStaffId: true,
      member: { select: { lastName: true, firstName: true, birthDate: true, guardianId: true, guardian: { select: { lastName: true, firstName: true } } } },
      coach: { select: { id: true, name: true } },
      comments: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { body: true, createdAt: true, staffId: true },
      },
      _count: { select: { comments: { where: { deletedAt: null } } } },
    },
  });

  const items = rows
    .map((s) => {
      const f = flags(u, s);
      const last = s.comments[0];
      return {
        id: s.id,
        memberId: s.memberId,
        memberName: fullName(s.member),
        guardianName: guardianNameOf(s.member),
        coach: s.coach,
        toFacility: s.toFacility,
        from: s.createdByStaffId ? "staff" : "member",
        kind: s.kind,
        rally: s.kind === "rally" ? s.rallyStats : null,
        stroke: s.stroke,
        hand: s.hand,
        view: s.view,
        recordedAt: s.recordedAt,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        counts: { alert: s.alertCount, caution: s.cautionCount, reference: s.referenceCount },
        confidence: s.confidence,
        commentCount: s._count.comments,
        lastComment: last ? { excerpt: last.body.slice(0, 60), at: last.createdAt, by: last.staffId ? "staff" : "member" } : null,
        ...f,
      };
    })
    .filter((x) => status === "all" || (status === "unread" ? x.unread : x.waiting))
    .slice(0, limit);

  // バッジ用：この箱の未読の数（一覧の絞り込み・ページに関係なく）
  const all = await db.swingShare.findMany({
    where: { AND: [await visibleWhere(u), boxWhere] },
    select: { lastMemberAt: true, lastCoachAt: true, memberReadAt: true, coachReadAt: true },
    take: 2000,
  });
  return json({
    items,
    unreadCount: all.filter((s) => flags(u, s).unread).length,
    nextBefore: items.length === limit ? items[items.length - 1].updatedAt : null,
  });
});
