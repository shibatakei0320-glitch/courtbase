/**
 * 互換用：開発部の仮置き文言は、ライティング部が ja.ts に正式な文言として取り込んだ（2026-12）。
 * このファイルは ja.ts の値を、以前の missing の形（キー名・型）のまま並べ直すだけ。文言はここに書かない。
 * 新しいコードは ja.ts から直接 import すること。
 */
import {
  auth,
  childNotLinked as childNotLinkedCopy,
  consent,
  legal,
  licenses,
  members,
  metricDisplay,
  notCoach as notCoachCopy,
  pendingVerification as pendingVerificationCopy,
  s04,
  s06,
  s07,
  s09,
  s10,
  s12,
  s13,
  s14,
  s15,
  s16,
  staffLogin,
  suspendedShort,
  suspendedText,
} from './ja';

/**
 * ゲート3 D1（サーブの腰の2ルールは実機で確かめるまで「問題なし」を出さない）。
 * ライティング部が ja.ts の pendingVerification に正式化（unknownReasonText.pending_verification でも引ける）。
 */
const pendingVerification = {
  /** 目安内のとき（S08 の「測れなかった理由」の位置） */
  text: pendingVerificationCopy.text,
  /** 一覧・比較表の札 */
  short: pendingVerificationCopy.short,
  /** 目安を超えたとき、whatWeSaw の後ろに添える */
  reference: pendingVerificationCopy.reference,
} as const;

/**
 * 担当クラスのないスタッフ（/me の user.canCoach: false、403 not_coach）。
 * ライティング部が ja.ts の notCoach に正式化（qa W9）。キー（share/comment）は以前のまま。
 */
const notCoach = {
  share: notCoachCopy.share,
  comment: notCoachCopy.comment,
} as const;

export const missing = {
  notCoach,
  pendingVerification,
  s04: {
    fpsHeading: s04.fpsHeading,
    fpsHelp: s04.fpsHelp,
    fpsOptions: s04.fpsOptions,
    start: s04.start,
    end: s04.end,
    range: s04.range,
    selectHandle: s04.selectHandle,
    playRange: s04.playRange,
  },
  s06: {
    failed: s06.failed,
    preparing: s06.preparing,
    webOnly: s06.webOnly,
  },
  s07: {
    reference: s07.reference,
    bodyMapLegendDominant: s07.bodyMapLegendDominant,
    handSide: s07.handSide,
    notFound: s07.notFound,
    subjectSelf: s07.subjectSelf,
  },
  s09: {
    inOrder: s09.inOrder,
    outOfOrder: s09.outOfOrder,
    impactLine: s09.impactLine,
    tickSec: s09.tickSec,
    peakA11y: s09.peakA11y,
  },
  s10: {
    frameOf: s10.frameOf,
    leadArm: s10.leadArm,
    coach: s10.coach,
    play: s10.play,
    pause: s10.pause,
  },
  s12: {
    pickHint: s12.pickHint,
    selected: s12.selected,
  },
  s13: {
    toSelfHeading: s13.toSelfHeading,
    noCoaches: s13.noCoaches,
    noMember: s13.noMember,
    stillTitle: s13.stillTitle,
    preparingStills: s13.preparingStills,
    sending: s13.sending,
    tooLarge: s13.tooLarge,
    toFacility: s13.toFacility,
  },
  s14: {
    subtitle: s14.subtitle,
    filterReset: s14.filterReset,
    sent: s14.sent,
    lastFrom: s14.lastFrom,
    handled: s14.handled,
  },
  s15: {
    frameAttached: s15.frameAttached,
    removeFrame: s15.removeFrame,
    drawingSaved: s15.drawingSaved,
    openDraw: s15.openDraw,
  },
  s16: {
    loginToShare: s16.loginToShare,
  },
  consent: consent.errors,
  metricDisplay: {
    trunk_extension_world_max: metricDisplay.trunk_extension_world_max,
    trunk_lateral_tilt_world_max: metricDisplay.trunk_lateral_tilt_world_max,
  } as Record<string, { label: string; unit: string; scale: number; decimals: number }>,
  suspended: suspendedText,
  suspendedShort,
  members,
  staffLogin,
  auth,
  legal,
  licenses,
  /** CEO 決定 S8（18歳以上の子は /me の children に出ない）。ライティング部が ja.ts の childNotLinked に正式化。キー（share）は以前のまま */
  childNotLinked: {
    share: childNotLinkedCopy.share,
  },
} as const;
