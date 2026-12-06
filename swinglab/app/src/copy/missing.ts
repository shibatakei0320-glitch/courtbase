/**
 * 開発部の仮置き文言（ja.ts に無いもの）。ライティング部が ja.ts に正式な文言を入れたら、ここから消して差し替える。
 * ここにある文言は「意味を示す仮置き」。診断・断定の言い方はしない。
 */
export const missing = {
  /** S04: 端末の動画の撮影 fps は取得できないため、利用者に選んでもらう */
  s04: {
    fpsHeading: '動画のコマ数',
    fpsHelp: '分からないときは「ふつう（30コマ/秒）」を選んでください。スロー撮影の動画は「60コマ/秒以上」を選びます。',
    fpsOptions: { 30: 'ふつう（30コマ/秒）', 60: '60コマ/秒以上・スロー' } as Record<30 | 60, string>,
    start: '開始',
    end: '終了',
    range: '{start}秒 〜 {end}秒',
    selectHandle: '動かす側',
    playRange: '範囲を再生',
  },
  s06: {
    failed: '解析できませんでした。もう一度お試しください。',
    preparing: '解析の準備をしています',
    webOnly: 'この環境（Web）では骨格の推定は動きません。スマホのアプリでお試しください。',
  },
  s07: {
    reference: '参考',
    bodyMapLegendDominant: '黄色＝利き腕（{hand}）',
    handSide: { right: '右', left: '左' } as Record<'right' | 'left', string>,
    notFound: 'この解析は見つかりませんでした。',
    subjectSelf: '自分',
  },
  s09: {
    inOrder: '順番どおり',
    outOfOrder: '順番が入れ替わり',
    impactLine: '打球の瞬間',
    tickSec: '{sec}秒',
    peakA11y: '{segment}のピーク（{rank}番目）のコマを開く',
  },
  s10: {
    frameOf: 'コマ {n} / {total}',
    leadArm: '利き腕',
    coach: 'コーチ',
    play: '再生',
    pause: '一時停止',
  },
  s12: {
    pickHint: '2件を選んでください（新しい順）',
    selected: '選択中',
  },
  s13: {
    toSelfHeading: '誰のスイングとして送るか',
    noCoaches: '送り先のコーチが見つかりません。受付にお問い合わせください。',
    noMember: '会員を選ばずに解析したため、送れません。',
    stillTitle: '{time}のコマ',
    preparingStills: '静止画を用意しています…',
    sending: '送っています…',
    tooLarge: '送る内容が大きすぎます。静止画を減らしてもう一度お試しください。',
    toFacility: 'スクール宛て（担当を決めずに送る）',
  },
  s14: {
    subtitle: '会員から共有されたスイング',
    filterReset: 'すべて',
    sent: '送った共有',
    lastFrom: '{who}：',
    handled: '対応済み',
  },
  s15: {
    frameAttached: '{sec}秒のコマを添えます',
    removeFrame: 'コマを外す',
    drawingSaved: '書き込み',
    openDraw: 'このコマに書き込む',
  },
  s16: {
    loginToShare: '共有・コメントを使うには、ログインしてください。',
  },
  consent: {
    /** サーバーが consent_required を返したとき（共有・送付・コメント） */
    required: '同意の設定が必要です。設定の「同意とデータの扱い」を確認してください。',
    minorNeedsGuardian: '{child}さんのスイングを共有するには、保護者の方の同意が必要です（設定の「お子さまの設定」）。',
    stillsNotAllowed: '静止画を共有に含める同意がないため、静止画は送れません。設定で変えるか、静止画を外して送ってください。',
    receiveOff: '会員さんがアプリで「コーチからの送付を受け取る」をオンにすると送れます。',
    toSettings: '設定を開く',
    loadFailed: '同意の設定を読み込めませんでした。通信できるときにもう一度開いてください。',
    revokedShares: '{count}件の共有を取り消しました。',
  },
  /** rules.json 1.1.0 の提案指標（研究部がルールの metric を差し替えたら表示に使う）。ja.ts の metricDisplay に入ったら消す */
  metricDisplay: {
    trunk_extension_world_max: { label: '体の後ろへの反り（体の向き基準）', unit: '°', scale: 1, decimals: 0 },
    trunk_lateral_tilt_world_max: { label: '体の横への傾き（体の向き基準）', unit: '°', scale: 1, decimals: 0 },
  } as Record<string, { label: string; unit: string; scale: number; decimals: number }>,
  /** 判定停止中（rules.json の suspended）。ja.ts の unknownReasonText.not_implemented は「まだ測れません」の言い方なので、停止中の説明を仮置き */
  suspended: 'この項目は、測り方を見直しているため、判定を一時的に止めています。',
  suspendedShort: '判定停止中',
  members: {
    title: '会員',
    unavailable: '会員の一覧を読み込めませんでした。',
  },
  staffLogin: {
    title: 'スタッフのログイン',
  },
  auth: {
    exchanging: 'ログインしています…',
    failed: 'ログインできませんでした。もう一度お試しください。',
    notConfigured: 'サーバーの接続先が設定されていません（EXPO_PUBLIC_COURTBASE_URL）。',
  },
  legal: {
    title: '注意事項',
  },
  licenses: [
    'MediaPipe（Google）— Apache License 2.0',
    'React Native・Expo — MIT License',
    'react-native-svg — MIT License',
  ],
} as const;
