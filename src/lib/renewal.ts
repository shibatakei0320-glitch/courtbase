/** スポーツ安全保険の年度（4月〜翌3月） */
export function fiscalYear(d = new Date()) {
  const j = new Date(d.getTime() + 9 * 3600_000);
  return j.getUTCMonth() >= 3 ? j.getUTCFullYear() : j.getUTCFullYear() - 1;
}
/** 来年度の手続きを始める時期（3月）か */
export function nextFiscalSeason(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600_000).getUTCMonth() === 2;
}
export const calendarYear = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).getUTCFullYear();

/** いま手続きが必要な年度（保険は3月から来年度、協会は12月から来年） */
export function renewalTargets(d = new Date()) {
  const m = new Date(d.getTime() + 9 * 3600_000).getUTCMonth();
  return { insurance: fiscalYear(d) + (nextFiscalSeason(d) ? 1 : 0), association: calendarYear(d) + (m === 11 ? 1 : 0) };
}
