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
    childNone: 'お子さまの登録はありません。',
    loginToShare: '共有・コメントを使うには、ログインしてください。',
  },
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
