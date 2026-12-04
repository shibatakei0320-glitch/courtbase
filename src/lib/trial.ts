import type { ClassTarget, TrialStatus } from "@prisma/client";
import { optStr, str } from "./action";
import { fmtTime, fromJst, jstDateKey } from "./format";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const TRIAL_STATUS: Record<TrialStatus, { label: string; tone: "blue" | "yellow" | "green" | "gray" | "red" }> = {
  REQUESTED: { label: "日程調整中", tone: "yellow" },
  SCHEDULED: { label: "日程決定", tone: "blue" },
  DONE: { label: "体験済み・返事待ち", tone: "yellow" },
  JOINED: { label: "入会", tone: "green" },
  DECLINED: { label: "入会しない", tone: "gray" },
  CANCELED: { label: "取り消し・来なかった", tone: "gray" },
};
export const TRIAL_OPEN: TrialStatus[] = ["REQUESTED", "SCHEDULED", "DONE"];

const WD = ["日", "月", "火", "水", "木", "金", "土"];
export function trialWhen(d: Date) {
  const [y, m, day] = jstDateKey(d).split("-").map(Number);
  const t = fmtTime(d);
  return `${y}年${m}月${day}日（${WD[new Date(d.getTime() + 9 * 3600_000).getUTCDay()]}）${t === "00:00" ? "" : ` ${t}〜`}`;
}

/** 体験の申込みフォームの共通項目 */
export function trialFields(fd: FormData) {
  const birth = str(fd, "birthDate");
  return {
    lastName: str(fd, "lastName").slice(0, 40),
    firstName: str(fd, "firstName").slice(0, 40),
    lastKana: optStr(fd, "lastKana")?.slice(0, 40) ?? null,
    firstKana: optStr(fd, "firstKana")?.slice(0, 40) ?? null,
    birthDate: DATE.test(birth) ? fromJst(birth) : null,
    target: (str(fd, "target") === "JUNIOR" ? "JUNIOR" : "ADULT") as ClassTarget,
    guardianName: optStr(fd, "guardianName")?.slice(0, 40) ?? null,
    phone: optStr(fd, "phone")?.slice(0, 20) ?? null,
    email: optStr(fd, "email")?.slice(0, 120) ?? null,
    experience: optStr(fd, "experience")?.slice(0, 200) ?? null,
    wish: optStr(fd, "wish")?.slice(0, 300) ?? null,
    source: optStr(fd, "source")?.slice(0, 100) ?? null,
  };
}

