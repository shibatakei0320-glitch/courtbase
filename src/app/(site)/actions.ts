"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { randomInt } from "crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { consumeMemberToken, createMemberSession, destroyMemberSession, getCurrentMember, issueMemberToken, requireMember } from "@/lib/member-auth";
import { hashPassword, validatePassword, verifyPassword } from "@/lib/password";
import { sendMail } from "@/lib/mail";
import { appUrl } from "@/lib/url";
import { BookingError, book, cancelReservation } from "@/lib/booking";
import { notifyReservation } from "@/lib/notify";
import { stripe, stripeEnabled } from "@/lib/stripe";
import { bool, optStr, str, type ActionState } from "@/lib/action";
import { fmtDateTime } from "@/lib/format";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/my");
let dummy: Promise<string> | null = null;

async function facility() {
  return (await db.setting.findUnique({ where: { id: 1 } }))?.facilityName ?? "PICKLELAND";
}

async function sendVerify(memberId: string, email: string, name: string) {
  const token = await issueMemberToken(memberId, "VERIFY", 24 * 60);
  await sendMail(email, `【${await facility()}】メールアドレスの確認`, `${name} 様\n\nご登録ありがとうございます。以下のURLを開いてメールアドレスの確認を完了してください（24時間有効）。\n${appUrl()}/verify/${token}`);
}

export async function signup(_: ActionState, fd: FormData): Promise<ActionState> {
  const data = {
    lastName: str(fd, "lastName"),
    firstName: str(fd, "firstName"),
    lastKana: optStr(fd, "lastKana"),
    firstKana: optStr(fd, "firstKana"),
    email: str(fd, "email").toLowerCase(),
    phone: optStr(fd, "phone"),
  };
  const pw = str(fd, "password");
  if (!data.lastName || !data.firstName) return { error: "お名前を入力してください" };
  if (!EMAIL_RE.test(data.email)) return { error: "メールアドレスの形式が正しくありません" };
  const err = validatePassword(pw);
  if (err) return { error: err };
  if (!bool(fd, "agree")) return { error: "利用規約への同意が必要です" };
  const passwordHash = await hashPassword(pw);
  const existing = await db.member.findUnique({ where: { email: data.email } });
  let memberId: string;
  if (existing) {
    // 窓口で登録済み（パスワード未設定）の会員はオンライン登録で紐づけ。設定済みならエラー
    if (existing.passwordHash) return { error: "このメールアドレスは登録済みです。ログインするか、パスワード再設定をご利用ください" };
    await db.member.update({ where: { id: existing.id }, data: { passwordHash, phone: existing.phone ?? data.phone } });
    memberId = existing.id;
  } else {
    try {
      memberId = (await db.member.create({ data: { ...data, passwordHash } })).id;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { error: "このメールアドレスは登録済みです" };
      throw e;
    }
  }
  after(() => sendVerify(memberId, data.email, `${data.lastName} ${data.firstName}`));
  await createMemberSession(memberId);
  redirect("/my?welcome=1");
}

export async function memberLogin(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email").toLowerCase();
  const pw = str(fd, "password");
  const m = await db.member.findUnique({ where: { email } });
  if (!m?.passwordHash || m.status === "WITHDRAWN") {
    await verifyPassword(pw, await (dummy ??= hashPassword("dummy-password-0")));
    return { error: "メールアドレスまたはパスワードが正しくありません" };
  }
  if (m.lockedUntil && m.lockedUntil > new Date()) return { error: "ログイン試行回数が上限に達しました。15分ほど時間をおいてお試しください" };
  if (!(await verifyPassword(pw, m.passwordHash))) {
    const fails = m.failedLoginCount + 1;
    await db.member.update({ where: { id: m.id }, data: fails >= 5 ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + 15 * 60_000) } : { failedLoginCount: fails } });
    return { error: "メールアドレスまたはパスワードが正しくありません" };
  }
  await db.member.update({ where: { id: m.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await createMemberSession(m.id);
  redirect(safeNext(str(fd, "next")));
}

export async function memberLogout() {
  await destroyMemberSession();
  redirect("/");
}

export async function memberForgot(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email").toLowerCase();
  const m = email ? await db.member.findUnique({ where: { email } }) : null;
  if (m && m.status !== "WITHDRAWN") {
    const token = await issueMemberToken(m.id, "RESET", 60);
    await sendMail(email, `【${await facility()}】パスワード再設定のご案内`, `${m.lastName} ${m.firstName} 様\n\n以下のURLから1時間以内にパスワードを設定してください。\n${appUrl()}/reset-password/${token}\n\nお心当たりがない場合は破棄してください。`);
  }
  return { ok: "ご登録のメールアドレス宛に、パスワード再設定のご案内を送信しました（登録がない場合は届きません）。" };
}

export async function memberReset(_: ActionState, fd: FormData): Promise<ActionState> {
  const pw = str(fd, "password");
  if (pw !== str(fd, "confirm")) return { error: "確認用パスワードが一致しません" };
  const err = validatePassword(pw);
  if (err) return { error: err };
  const memberId = await consumeMemberToken(str(fd, "token"), "RESET");
  if (!memberId) return { error: "URLが無効か期限切れです。もう一度お手続きください" };
  await db.$transaction([
    db.member.update({ where: { id: memberId }, data: { passwordHash: await hashPassword(pw), emailVerifiedAt: new Date(), failedLoginCount: 0, lockedUntil: null } }),
    db.memberSession.deleteMany({ where: { memberId } }),
  ]);
  await createMemberSession(memberId);
  redirect("/my?reset=1");
}

export async function resendVerify(_?: ActionState, __?: FormData): Promise<ActionState> {
  const m = await requireMember();
  if (m.emailVerifiedAt || !m.email) return { ok: "確認済みです" };
  await sendVerify(m.id, m.email, `${m.lastName} ${m.firstName}`);
  return { ok: "確認メールを再送しました" };
}

export async function updateProfile(_: ActionState, fd: FormData): Promise<ActionState> {
  const m = await requireMember();
  const lastName = str(fd, "lastName");
  const firstName = str(fd, "firstName");
  if (!lastName || !firstName) return { error: "お名前を入力してください" };
  await db.member.update({
    where: { id: m.id },
    data: { lastName, firstName, lastKana: optStr(fd, "lastKana"), firstKana: optStr(fd, "firstKana"), phone: optStr(fd, "phone"), notifyEmail: bool(fd, "notifyEmail"), notifyLine: bool(fd, "notifyLine") },
  });
  revalidatePath("/my");
  return { ok: "登録情報を更新しました" };
}

export async function changeMemberPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const m = await requireMember();
  const pw = str(fd, "password");
  if (pw !== str(fd, "confirm")) return { error: "確認用パスワードが一致しません" };
  const err = validatePassword(pw);
  if (err) return { error: err };
  if (!m.passwordHash || !(await verifyPassword(str(fd, "current"), m.passwordHash))) return { error: "現在のパスワードが正しくありません" };
  await db.$transaction([
    db.member.update({ where: { id: m.id }, data: { passwordHash: await hashPassword(pw) } }),
    db.memberSession.deleteMany({ where: { memberId: m.id, NOT: { id: m.sessionId } } }),
  ]);
  return { ok: "パスワードを変更しました" };
}

export async function issueLineCode(_?: ActionState, __?: FormData): Promise<ActionState> {
  const m = await requireMember();
  const code = String(randomInt(100000, 1000000));
  await issueMemberToken(m.id, "LINE_LINK", 30, code);
  return { ok: `連携コード: ${code}  （公式LINEのトークにこの6桁を送信してください・30分有効）` };
}

export async function unlinkLine(_?: ActionState, __?: FormData): Promise<ActionState> {
  const m = await requireMember();
  await db.member.update({ where: { id: m.id }, data: { lineUserId: null } });
  revalidatePath("/my");
  return { ok: "LINE連携を解除しました" };
}

export async function memberBook(_: ActionState, fd: FormData): Promise<ActionState> {
  const m = await getCurrentMember();
  const slotId = str(fd, "slotId");
  if (!m) redirect(`/login?next=${encodeURIComponent(`/schedule/${slotId}`)}`);
  let id: string;
  try {
    const r = await book(slotId, m.id, "MEMBER");
    id = r.id;
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    throw e;
  }
  after(() => notifyReservation(id, "booked"));
  redirect(`/my?booked=${id}`);
}

export async function memberCancel(_: ActionState, fd: FormData): Promise<ActionState> {
  const m = await requireMember();
  const id = str(fd, "id");
  const r = await db.reservation.findUnique({ where: { id } });
  if (!r || r.memberId !== m.id) return { error: "予約が見つかりません" };
  let q: string;
  try {
    const { refunded, refundPending } = await cancelReservation(id, false, true);
    q = refundPending ? "refund" : refunded ? `t${refunded}` : "1";
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    throw e;
  }
  after(() => notifyReservation(id, "canceled"));
  redirect(`/my?canceled=${q}`);
}

async function customerId(m: Awaited<ReturnType<typeof requireMember>>) {
  if (m.stripeCustomerId) return m.stripeCustomerId;
  const c = await stripe().customers.create({ email: m.email ?? undefined, name: `${m.lastName} ${m.firstName}`, metadata: { memberId: m.id } });
  await db.member.update({ where: { id: m.id }, data: { stripeCustomerId: c.id } });
  return c.id;
}

/** 未払い予約をオンライン決済 */
export async function payReservation(fd: FormData) {
  const m = await requireMember();
  if (!stripeEnabled()) redirect("/my?pay=disabled");
  const r = await db.reservation.findUnique({ where: { id: str(fd, "id") }, include: { slot: true } });
  if (!r || r.memberId !== m.id || r.payStatus !== "UNPAID" || r.status === "CANCELED") redirect("/my");
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer: await customerId(m),
    locale: "ja",
    line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: r.amountDue, product_data: { name: `${r.slot.title}（${fmtDateTime(r.slot.startsAt)}）` } } }],
    metadata: { kind: "reservation", reservationId: r.id, memberId: m.id },
    success_url: `${appUrl()}/my?paid=1`,
    cancel_url: `${appUrl()}/my`,
  });
  redirect(session.url!);
}

/** プラン購入（回数券=都度払い / 月額=サブスクリプション） */
export async function buyPlan(fd: FormData) {
  const m = await getCurrentMember();
  const planId = str(fd, "planId");
  if (!m) redirect(`/login?next=/plans`);
  if (!stripeEnabled()) redirect("/plans?pay=disabled");
  const plan = await db.plan.findUnique({ where: { id: planId } });
  if (!plan || !plan.active || !plan.public || plan.kind === "DROP_IN") redirect("/plans");
  if (plan.kind === "MONTHLY" && m.stripeSubscriptionId && ["active", "trialing", "past_due"].includes(m.subscriptionStatus ?? "")) redirect("/my?sub=exists");
  const customer = await customerId(m);
  const meta = { kind: plan.kind === "MONTHLY" ? "subscription" : "ticket", planId: plan.id, memberId: m.id };
  const session = await stripe().checkout.sessions.create(
    plan.kind === "MONTHLY"
      ? {
          mode: "subscription",
          customer,
          locale: "ja",
          line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: plan.price, recurring: { interval: "month" }, product_data: { name: plan.name } } }],
          metadata: meta,
          subscription_data: { metadata: meta },
          success_url: `${appUrl()}/my?paid=1`,
          cancel_url: `${appUrl()}/plans`,
        }
      : {
          mode: "payment",
          customer,
          locale: "ja",
          line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: plan.price, product_data: { name: plan.name } } }],
          metadata: meta,
          success_url: `${appUrl()}/my?paid=1`,
          cancel_url: `${appUrl()}/plans`,
        },
  );
  redirect(session.url!);
}

/** Stripe カスタマーポータル（カード変更・月額解約） */
export async function openBillingPortal() {
  const m = await requireMember();
  if (!stripeEnabled() || !m.stripeCustomerId) redirect("/my");
  const s = await stripe().billingPortal.sessions.create({ customer: m.stripeCustomerId, return_url: `${appUrl()}/my`, locale: "ja" });
  redirect(s.url);
}

export async function verifyEmail(token: string) {
  const memberId = await consumeMemberToken(token, "VERIFY");
  if (memberId) await db.member.update({ where: { id: memberId }, data: { emailVerifiedAt: new Date() } });
  return !!memberId;
}
