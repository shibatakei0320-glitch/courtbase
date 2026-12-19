/**
 * SwingLab 日本語の文言（ライティング部）。
 * 方針と言い換え表: swinglab/docs/copy.md（全文言の一覧も copy.md にある。食い違ったらこのファイルが正）。
 * 依存なしの純粋な TypeScript。enum・namespace など型以外の TS 構文は使わない（node の型の取り除きで読めるように）。
 * 解析エンジンの型だけを `import type` で読む（実行時には消える）。理由コード・注記コードの文言を Record にして、漏れを型で分かるようにするため。
 *
 * 約束
 * - 診断しない：「〜の傾向があります」「〜につながりやすい動き」まで。病名で言い切らない。
 * - 論文の数値とアプリの目安値を混ぜない：whyItMatters に出す数値は論文の値だけ。アプリの目安は guide.* の文で別に出す。
 * - 「危険」「異常」「診断（否定以外）」「治療」「予防」「治す」「防ぐ」は使わない。
 */

import type { ConfidenceNote, RuleJudgement, UnknownReason } from '../analysis/types';

// ───────────────────────────── 小さなヘルパー ─────────────────────────────

export type Vars = Record<string, string | number | null | undefined>;

/**
 * `{name}` を vars の値で置き換える。vars にない・null/undefined の差し込みはそのまま残す（抜けに気づけるように）。
 * 例: fmt('膝の曲げが{value}{unit}でした', { value: 12, unit: '°' }) → '膝の曲げが12°でした'
 */
export function fmt(template: string, vars: Vars = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const v = vars[key];
    return v === undefined || v === null ? whole : String(v);
  });
}

// ───────────────────────────── 呼び名 ─────────────────────────────

export type Verdict = 'ok' | 'caution' | 'alert' | 'unknown';
export type Category = 'injury' | 'efficiency';
export type BodyRegion = 'shoulder' | 'elbow' | 'wrist' | 'lower_back' | 'knee' | 'hip' | 'whole_chain';
export type Stroke = 'serve' | 'forehand' | 'backhand_one' | 'backhand_two';
export type Hand = 'right' | 'left';
export type View = 'side' | 'back' | 'front';
export type Phase = 'ready' | 'loading' | 'acceleration' | 'impact' | 'follow_through';
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

/** 判定の呼び名（確定）。「危険」「異常」は使わない。 */
export const verdictLabel: Record<Verdict, string> = {
  ok: '問題なし',
  caution: '注意',
  alert: '要確認',
  unknown: '測れない',
};

/** 判定の意味（凡例・ヘルプ・読み上げの補足に使う）。 */
export const verdictDescription: Record<Verdict, string> = {
  ok: '今回の撮影で測れた範囲では、アプリの目安の内側でした。',
  caution: 'アプリの目安を少し外れています。練習で意識してみましょう。',
  alert: 'アプリの目安を大きく外れています。コーチと一緒に動画で確かめましょう。',
  unknown: '撮影方向や映り方のため、この項目は測れませんでした。',
};

/** 信頼度「低」のとき・確認中のルール（サーブの腰の2ルール）で目安を超えたとき、要確認・注意の代わりに出す呼び名。 */
export const referenceLabel = '参考';
/** 信頼度「低」で「参考」にしたときの説明 */
export const referenceDescription = '映り方が十分でないため、参考として表示しています。撮り直すと確かな結果が出ます。';
/**
 * 「参考」という印そのものの説明（凡例・ヘルプ・S07 の「参考 n件」をタップしたとき）。
 * 信頼度「低」と、確認中のルールの両方に使える一般的な説明。
 */
export const referenceHelp =
  '「参考」は、結果をそのまま受け取らず、コーチと動画で一緒に確かめてほしい項目につける印です。映り方が十分でなかったときや、アプリで確かめている途中の項目（サーブの体の反り・横への傾き）で、アプリの目安を超えたときにつけます。';

/**
 * 確認中（ゲート3 D1・product-spec §6.4）。サーブの腰の2ルール（rules.json の okSuppressed: true）は、
 * 実機でスマホの傾きの影響を確かめるまで「問題なし」を出さない。
 * - text：目安の内側だったとき（判定は「測れない」。S08 の「測れなかった理由」の位置）
 * - short：一覧・比較表の札
 * - reference：目安を超えたとき（「参考」の注意／要確認）。whatWeSaw の後ろに添える
 * - summaryNote：S07 のサマリーで、この2項目を「問題なし」に数えていないことを伝える一文
 * 理由コードとしては unknownReasonText.pending_verification / unknownReasonShort.pending_verification でも引ける。
 */
export const pendingVerification = {
  text: 'この項目は、撮ったスマホの傾きで角度がずれて出ることがあるため、いまアプリで確かめている途中です（確認中）。そのため、今回の値がアプリの目安の内側でも「問題なし」とは表示していません。気になるときは、コーチと動画で一緒に見てください。',
  short: '確認中',
  reference:
    'スマホの傾きで、角度が実際より大きく出ている場合があります。この項目は確認中のため「参考」として表示しています。コーチと動画で確かめてください。',
  summaryNote: 'サーブの体の反り・横への傾きは、いまアプリで確かめている途中のため「問題なし」には数えていません。',
} as const;

/** 読み上げ用（画面読み上げ）。例: 要確認：腰の横への傾き、34度 */
export const a11y = {
  verdictItem: '{verdict}：{title}、{value}',
  degree: '{value}度',
};

export const categoryLabel: Record<Category, string> = {
  injury: '怪我につながりやすい動き',
  efficiency: '運動連鎖の効率',
};
/** 狭い場所（タグ・タブ）用の短い呼び名。 */
export const categoryShortLabel: Record<Category, string> = {
  injury: '体への負担',
  efficiency: '効率',
};
export const categoryDescription: Record<Category, string> = {
  injury: '研究で、肩・肘・手首・腰への負担が大きくなりやすいと報告されている動きの傾向を見ます。',
  efficiency: '脚から腕へ、体の各部位が順番に動いて力を受け渡せているかを見ます。',
};

export const bodyRegionLabel: Record<BodyRegion, string> = {
  shoulder: '肩',
  elbow: '肘',
  wrist: '手首',
  lower_back: '腰',
  knee: '膝',
  hip: '股関節',
  whole_chain: '全身の連鎖',
};

export const strokeLabel: Record<Stroke, string> = {
  serve: 'サーブ',
  forehand: 'フォアハンド',
  backhand_one: '片手バックハンド',
  backhand_two: '両手バックハンド',
};
export const strokeShortLabel: Record<Stroke, string> = {
  serve: 'サーブ',
  forehand: 'フォア',
  backhand_one: '片手バック',
  backhand_two: '両手バック',
};

export const handLabel: Record<Hand, string> = {
  right: '右利き',
  left: '左利き',
};

export const viewLabel: Record<View, string> = {
  side: '真横から',
  back: '真後ろから',
  front: '正面から',
};
/** 文中で使う短い呼び名（例：真横・真後ろから撮った動画で測れます） */
export const viewShortLabel: Record<View, string> = {
  side: '真横',
  back: '真後ろ',
  front: '正面',
};
export const viewDescription: Record<View, string> = {
  side: '打つ人の真横（体の正面が画面の横を向く位置）から撮ります。膝の曲げや体の反りが分かります。',
  back: '打つ人の真後ろから撮ります。体が動く順番や、サーブの肘・腕の高さが分かります。',
  front:
    '打つ人の正面から撮ります。分かるのは、サーブの肘・腕の高さなど一部の項目だけです。体が動く順番・速さの受け渡し・腕打ちの度合い・膝の曲げは、正面からは測れません。ボールに当たらない安全な位置から撮ってください。',
};

export const phaseLabel: Record<Phase, string> = {
  ready: '構え',
  loading: '溜め',
  acceleration: '振り出し',
  impact: '打球',
  follow_through: 'フォロースルー',
};
/** ストロークごとに呼び名を変える場面（サーブの溜めは「トロフィー」）。 */
export const phaseLabelByStroke: Partial<Record<Stroke, Partial<Record<Phase, string>>>> = {
  serve: { ready: '構え', loading: 'トロフィー（溜め）' },
  forehand: { loading: 'テイクバック（溜め）' },
  backhand_one: { loading: 'テイクバック（溜め）' },
  backhand_two: { loading: 'テイクバック（溜め）' },
};
export function phaseName(phase: Phase, stroke?: Stroke): string {
  return (stroke && phaseLabelByStroke[stroke]?.[phase]) || phaseLabel[phase];
}

export const confidenceLabel: Record<ConfidenceLevel, string> = {
  high: '信頼度：高',
  medium: '信頼度：中',
  low: '信頼度：低',
  none: '結果なし',
};
export const confidenceDescription: Record<ConfidenceLevel, string> = {
  high: '骨格をしっかり推定できました。',
  medium: '一部のコマで骨格の推定が不安定でした。項目ごとに測れるかを判断しています。',
  low: '骨格の推定が不安定でした。結果は参考としてご覧ください。',
  none: '骨格を十分に推定できなかったため、結果を出していません。',
};

/** 運動連鎖の図の段の名前（S09）。専門語は初回だけ説明を付ける。 */
export const segmentLabel = {
  pelvis: '腰（骨盤）',
  trunk: '胸（体幹）',
  upperArm: '上腕',
  forearm: '前腕',
  hand: '手',
} as const;
export const segmentHelp = '上腕＝肩から肘まで、前腕＝肘から手首まで。体幹＝胴体（お腹・背中・胸）のことです。';

// ───────────────────────────── 指標の表示 ─────────────────────────────

export type MetricDisplay = {
  /** 画面での名前 */
  label: string;
  /** 値の後ろに付ける単位（{unit} に入る） */
  unit: string;
  /** 内部の値に掛けてから表示する（比 → % など） */
  scale: number;
  /** 小数点以下の桁数 */
  decimals: number;
  /** 補足（値の読み方） */
  hint?: string;
};

export const metricDisplay: Record<string, MetricDisplay> = {
  front_knee_flexion_max: { label: '前の膝の曲げ', unit: '°', scale: 1, decimals: 0 },
  knee_extension_range: { label: '膝を伸ばした量', unit: '°', scale: 1, decimals: 0 },
  trunk_lateral_tilt_max: { label: '体の横への傾き', unit: '°', scale: 1, decimals: 0 },
  trunk_extension_max: { label: '体の後ろへの反り', unit: '°', scale: 1, decimals: 0 },
  shoulder_abduction_at_impact: { label: '打つ瞬間の腕の高さ（腕と体の角度）', unit: '°', scale: 1, decimals: 0 },
  elbow_below_shoulder_at_trophy: {
    label: '肘が肩の線より下がった量',
    unit: '%',
    scale: 100,
    decimals: 0,
    hint: '体（肩から腰まで）の長さに対する割合',
  },
  elbow_flexion_at_impact: { label: '打つ瞬間の肘の曲がり', unit: '°', scale: 1, decimals: 0 },
  wrist_lead_at_impact: {
    label: '肘が手首より先に出た量',
    unit: '%',
    scale: 100,
    decimals: 0,
    hint: '前腕（肘から手首まで）の長さに対する割合',
  },
  wrist_flexion_at_impact: {
    label: '打つ瞬間の手首の曲がり（手のひら側）',
    unit: '°',
    scale: 1,
    decimals: 0,
    hint: 'プラスは手のひら側、マイナスは手の甲側',
  },
  hip_shoulder_separation_max: { label: '腰と肩の捻りの差', unit: '°', scale: 1, decimals: 0, hint: '動画から推定した値' },
  sequence_order_score: {
    label: '動く順番のそろい具合',
    unit: '',
    scale: 1,
    decimals: 2,
    hint: '1.00 がすべて順番どおり',
  },
  sequence_gap_ms: { label: '隣り合う部位の動き出しの時間差', unit: 'ミリ秒', scale: 1, decimals: 0 },
  speed_gain_ratio: {
    label: '速さの受け渡し',
    unit: '倍',
    scale: 1,
    decimals: 2,
    hint: '1.0倍より大きいと、次の部位が速くなっている',
  },
  arm_dominance_index: {
    label: '腕打ちの度合い',
    unit: '',
    scale: 1,
    decimals: 2,
    hint: '0〜1。大きいほど腕の振りの割合が大きい',
  },
  pose_confidence: { label: '骨格推定の信頼度', unit: '', scale: 1, decimals: 2 },
  trunk_peak_to_impact_ms: { label: '胸の回転のピークから打球までの時間', unit: 'ミリ秒', scale: 1, decimals: 0 },
  /** rules.json 1.1.0 の提案指標（サーブの腰の2ルールが判定を再開するときに使う）。画面の名前は2D版と同じにし、測り方の違いは hint で添える */
  trunk_extension_world_max: {
    label: '体の後ろへの反り',
    unit: '°',
    scale: 1,
    decimals: 0,
    hint: '体の向きに合わせて、推定した奥行き（3D）から求めた値',
  },
  trunk_lateral_tilt_world_max: {
    label: '体の横への傾き',
    unit: '°',
    scale: 1,
    decimals: 0,
    hint: '体の向きに合わせて、推定した奥行き（3D）から求めた値',
  },
};

/** 指標の値を表示用に整える。{value}{unit} の差し込みにそのまま渡せる。 */
export function metricVars(metricId: string, value: number): { value: string; unit: string } {
  const d = metricDisplay[metricId];
  if (!d) return { value: String(value), unit: '' };
  return { value: (value * d.scale).toFixed(d.decimals), unit: d.unit };
}

/** アプリの目安の文（S08・S09 の「アプリの目安」の枠）。値は metricVars と同じ整え方で入れる。 */
export const guide = {
  heading: 'アプリの目安',
  /** 境界ちょうどは重い側（エンジンの levelFor が <=・>=）に合わせて「以下」「以上」（qa D9） */
  below: '{caution}{unit}以下で「注意」、{alert}{unit}以下で「要確認」',
  above: '{caution}{unit}以上で「注意」、{alert}{unit}以上で「要確認」',
  yourValue: 'あなたの値',
  estimated: '2D動画からの推定値',
  provisional: '目安はアプリが2D動画用に置いた暫定の値で、論文の数値ではありません。コーチと実際の動画で確かめながら見直していきます。',
  nearThreshold: '目安の近くです。撮り方や1回ごとの違いで判定が変わることがあります。',
  /** 会員にも出す枠。中身は rules[id].whyItMatters（literatureFinding の原文は出さない） */
  literatureHeading: '論文で分かっていること',
  /**
   * 会員の画面では使わない（CEO決定：appThresholdRationale の原文はコーチの「根拠を見る」欄だけ）。
   * 会員の「アプリの目安」の枠は heading ＋ below/above ＋ provisional で組む。コーチの欄は evidence.* を使う。
   */
  appRationaleHeading: 'アプリの目安の置き方',
  referencesHeading: '出典',
  practiceHeading: '練習のヒント',
  coachHeading: 'コーチ向けメモ',
} as const;

// ───────────────────────────── 判定ルールごとの文言 ─────────────────────────────

export type RuleCopy = {
  /** 短い見出し（一覧・優先3点・注目場面の札） */
  title: string;
  /** 何が見えたか（注意・要確認のとき）。{value}{unit} は metricVars の結果を入れる */
  whatWeSaw: string;
  /** なぜ大事か（論文の知見。数値は論文の値だけ） */
  whyItMatters: string;
  /** 練習のヒント（2〜3個） */
  tryThis: string[];
  /** コーチ向けの専門的な一言（コーチの画面・詳細の折りたたみ） */
  coachNote: string;
  /** 問題なしのとき */
  okText: string;
  /** ジュニア（18歳未満）の解析で必ず添える一言（腰のルール） */
  juniorNote?: string;
};

const JUNIOR_LOWER_BACK =
  '成長期のお子さまは、腰に負担がかかりやすい時期です。腰に痛みや違和感があるときは、無理に練習を続けず、医療機関（整形外科など）に相談してください。';

export const rules: Record<string, RuleCopy> = {
  serve_low_knee_flexion: {
    title: 'サーブで前の膝の曲げが少ない',
    whatWeSaw:
      'トロフィーの姿勢までに、前の膝の曲げは{value}{unit}でした。脚をあまり使わずに打っている傾向があります。',
    whyItMatters:
      '研究では、サーブで前の膝の曲げが大きい選手のほうが、曲げが小さい選手より、肩にかかる負担（腕を内側にひねる力）が小さかったと報告されています。研究者は、すべての選手に、サーブの溜め（バックスイング）で膝を曲げることをすすめています（Elliott ら, 2003）。膝を曲げて脚から力を使えると、肩だけで振る負担を減らしやすくなります。アプリの目安は、論文の数値ではなく、前の膝をほとんど曲げていない場合だけをお知らせするためにアプリが置いた暫定の値です。',
    tryThis: [
      'トロフィーの姿勢で、前の膝を軽く曲げて「ため」をつくる',
      '素振りで「膝を曲げる → 伸ばしながら打つ」をゆっくり繰り返す',
      'トスを上げる腕と一緒に膝を沈めるタイミングを合わせる',
    ],
    coachNote:
      'Elliott 2003：前膝の屈曲が大きい群で肩内旋トルクのピークが小（4.3%・55.6 Nm 対 5.6%・63.9 Nm）。著者は全選手にバックスイングでの膝の屈曲を推奨。論文の膝の値はアプリの指標（構え〜トロフィーの前膝の最大屈曲）と別の量のため比べない。目安（15°・10°）は前膝をほとんど曲げていないサーブだけを拾う暫定値で、差の5°は真横2Dの膝角度の誤差を見込んだ幅。トロフィー時の前膝の屈曲を動画で確認。',
    okText: '今回の撮影では、前の膝をほとんど曲げずに打つ動きは見られませんでした（アプリの目安の内側でした）。',
  },

  serve_low_knee_flexion_elbow: {
    title: 'サーブで膝の曲げが少ない（肘への負担）',
    whatWeSaw:
      'トロフィーの姿勢までに、前の膝の曲げは{value}{unit}でした。膝の「ため」が少なく、腕で振る分が大きくなっている傾向があります。',
    whyItMatters:
      '研究では、膝の曲げが小さい選手のほうが、腕が一番後ろに倒れた瞬間に肘の内側にかかる負担が大きかったと報告されています（Elliott ら, 2003）。アプリは肘の負担そのものは測れないため、研究で肘の負担と関係していた「膝の曲げ」でお知らせしています。',
    tryThis: [
      '膝を曲げてためた力で、体を上へ運ぶつもりで打つ',
      '肘から先だけで速く振ろうとしない',
      '「サーブで前の膝の曲げが少ない」の練習と一緒に取り組む',
    ],
    coachNote:
      'Elliott 2003：膝屈曲が小さい群で肩最大外旋位の肘内反トルクが大（5.3%・60.2 Nm 対 3.9%・47.4 Nm）。肘の負荷は2Dで測れないため膝屈曲で代わりに表示（serve_low_knee_flexion と同じ指標・同じ暫定の目安。論文の膝の値とは別の量）。',
    okText: '今回の撮影では、膝の「ため」がほとんどないまま腕で振る動きは見られませんでした（アプリの目安の内側でした）。',
  },

  serve_small_knee_extension: {
    title: 'サーブで膝の伸びが小さい',
    whatWeSaw:
      '曲げた膝を、打つまでに{value}{unit}伸ばしていました。下からの力が上に伝わりきっていない可能性があります。',
    whyItMatters:
      '研究では、サーブは脚から体幹、腕へと体の各部位が順に回る連続した動きだとされています（Kovacs と Ellenbecker, 2011）。また、脚や体幹など腕から離れた部位の力の出し方の変化は、肘など腕の不調と関係すると報告されています（Kibler と Sciascia, 2004）。一方、脚の使い方が違うサーブを比べた研究では、違いは膝の伸ばし方に出ましたが、肩にかかる負担は同じくらいでした（Reid ら, 2008）。そのためアプリは、この項目を怪我との関係ではなく、下から上への力のつながり（効率）として見ています。膝をどれだけ伸ばせばよいかの基準の数値は、論文では示されていません。',
    tryThis: [
      '打つ前に地面を押して膝を伸ばし、体を上に運ぶ',
      'ボールなしで「しゃがむ → 伸び上がる」をトスのリズムに合わせて練習する',
      '膝が伸びてから腕が振られる、という順番を意識する',
    ],
    coachNote:
      'Reid 2008：脚の使い方の違う3種類のサーブで、違いは膝の伸展（範囲・角速度）に出たが、肩関節の力学は同程度。膝を伸ばさない＝肩の負担が増える、とは言えないため効率区分。論文に数値基準はなく、ほぼ伸ばさずに打つ例だけを拾う暫定値。',
    okText: '今回の撮影では、曲げた膝をほとんど伸ばさずに打つ動きは見られませんでした（アプリの目安の内側でした）。',
  },

  serve_trunk_extension: {
    title: 'サーブで体の反りが大きい',
    whatWeSaw:
      'トロフィーから打つまでの、体（肩と腰を結んだ線）の後ろへの反りは、アプリの推定で最大{value}{unit}でした。大きく反っている場合は、腰に負担がかかりやすい動きの傾向があります。',
    whyItMatters:
      '研究では、上級の選手のほうがサーブでの腰の反りが小さかったと報告されています（Chow ら, 2009）。腰を反らせる動きの繰り返しは、腰の骨への負担につながると考えられています。一方で、反りの大きさだけでは腰の不調が起きるかどうかは分からない、という研究もあります（Connolly ら, 2021）。なお、アプリの角度は体全体の傾きを含むため、論文の腰の角度とは測り方が違います。',
    tryThis: [
      '腰だけを反らせず、膝の曲げ伸ばしで体全体を上に伸ばす',
      'トスを頭の真上より少し前に上げ、反らなくても届く位置で打つ',
      'お腹に軽く力を入れたまま、トロフィーの姿勢をとる',
    ],
    coachNote:
      'Chow 2009：成人男子の腰部伸展は上級群で小（フラット約19.3° 対 27.5°）、反りの反復は分離症の素因と考えられていると記述。Connolly 2021：腰椎異常の有無で動きの大きさに差なし。アプリ値は体幹全体の傾きで論文の腰部角とは別物。確認中（qa D1）：スマホの傾きで約±10°ずれうるため、目安内は「測れない（確認中）」、目安超えは「参考」。動画で反りを目で確認。ジュニアで腰痛の訴えがあれば、無理に続けず医療機関への相談をすすめる。',
    okText: '今回の撮影では、体の反りはアプリの目安の内側でした。',
    juniorNote: JUNIOR_LOWER_BACK,
  },

  serve_trunk_lateral_tilt: {
    title: 'サーブで体の横への傾きが大きい',
    whatWeSaw:
      'トスから打つまでの、体（肩と腰を結んだ線）の横への傾きは、アプリの推定で最大{value}{unit}でした。大きく傾いている場合は、腰の横側に負担がかかりやすい動きの傾向があります。',
    whyItMatters:
      '研究では、思春期の選手のサーブで、腰を横に曲げる方向の力がランニングの約8倍かかっていたと報告されています。同じ研究で、腰に痛みのあった選手は、利き手と反対側へ横に曲げる力が大きかったとも報告されています（Campbell ら, 2013）。一方で、上級の選手ほど横への傾きが大きいという報告もあり（Chow ら, 2009）、打点に向けて体を傾けること自体は自然な動きです。アプリは、極端に傾いている場合だけをお知らせしています。',
    tryThis: [
      '横に倒れ込まず、体の軸を保ったまま打点に向かう',
      '膝を伸ばす力で体を上に運び、腰の横曲げだけで高さをつくらない',
      'トスが横に流れていないか、動画で確かめる',
    ],
    coachNote:
      'Campbell 2013：エリート思春期男子で腰部の側屈方向の負荷がランニングの約8倍。腰痛既往群で非利き手側への側屈の力が大。Chow 2009 では上級群の左側屈が大。数値基準はなく極端な例だけを拾う暫定値。確認中（qa D1）：スマホの傾きで約±10°ずれうるため、目安内は「測れない（確認中）」、目安超えは「参考」。ジュニアで腰痛の訴えがあれば、無理に続けず医療機関への相談をすすめる。',
    okText: '今回の撮影では、体の横への傾きはアプリの目安の内側でした。',
    juniorNote: JUNIOR_LOWER_BACK,
  },

  serve_elbow_drop_at_trophy: {
    title: 'トロフィーで肘が肩より下がっている',
    whatWeSaw:
      'トロフィーの姿勢で、利き腕の肘が肩の線より下がっていました（体の長さの約{value}{unit}）。',
    whyItMatters:
      '研究では、肘が下がり手のひらが上を向く形（「ウェイターズサーブ」と呼ばれる形）のジュニア選手は、肩の上がり方が小さく、腕の関節にかかる負担が大きかったと報告されています（Touzard ら, 2019）。なお、この研究の1年間の追跡では、怪我の起こりやすさに差は見られませんでした。',
    tryThis: [
      'トロフィーで肘を肩の高さまで上げる',
      '手のひらを空に向けず、ラケットを頭の横で立てる',
      '鏡や窓ガラスに映して、肘の高さを確かめる',
    ],
    coachNote:
      'Touzard 2019（ジュニア上位18名）：ウェイターズサーブ群でコッキング期の肩外転が小、手首伸展が大、上肢関節負荷が高。12か月で受傷に群間差なし。群分けはコーチの目視で数値基準なし。真後ろ／正面のみ判定。',
    okText: 'トロフィーで肘が肩の高さまで上がっていました。',
  },

  serve_low_shoulder_abduction: {
    title: '打つ瞬間に腕が低い位置にある',
    whatWeSaw:
      '打つ瞬間の、利き腕と体のなす角度は{value}{unit}でした。腕が体から十分に離れず、低い位置で振っている傾向があります。',
    whyItMatters:
      '研究では、肩の上がり方が小さいサーブの形で、腕の関節にかかる負担が大きかったと報告されています（Touzard ら, 2019）。また、スマホ動画から推定した肩の角度はそのままでは正確でなく、補正が必要だったという研究もあります（Kusunose ら, 2023）。この角度は、体の動かせる範囲（可動域）を測った値ではありません。',
    tryThis: [
      '体を少し横に傾けて、腕は肩から離し、高い打点で打つ',
      '頭の上の高い位置で打てるトスを練習する',
      '打つ瞬間に脇が締まっていないか、動画で確かめる',
    ],
    coachNote:
      'Touzard 2019：肩外転が小さい形で上肢関節負荷が大。打球時外転角の論文値は未確認。MediaPipe 単体の外転角は不正確（Kusunose 2023）。信頼度0.7以上のときだけ判定。可動域の値として扱わない。',
    okText: '打つ瞬間、腕を肩から離して高い位置で振れていました。',
  },

  serve_sequence_order: {
    title: 'サーブで体が動く順番が入れ替わっている',
    whatWeSaw:
      '腰 → 胸 → 上腕 → 前腕 → 手 の動く順番のそろい具合は{value}{unit}でした（1.00 がすべて順番どおり）。途中で順番が入れ替わっています。',
    whyItMatters:
      '研究では、プロのサーブで、体幹から腕へ、体の中心に近い部位から遠い部位へと順に勢いが受け渡されており、それが球速と関係していたと報告されています（Martin ら, 2013）。ただし、腕を内側にひねる動きは最後のほうで起こるため、単純な順番だけでサーブのすべては説明できないともされています（Marshall と Elliott, 2000）。アプリが見ているのは、動画で見える回転・移動の順番です。',
    tryThis: [
      '脚 → 腰 → 胸 → 腕の順に動き出し、腕は最後に振る',
      'ゆっくりの素振りで、腰が回ってから腕が出てくる感覚をつかむ',
      '打ち急がず、トロフィーで一瞬止まってから振り出す',
    ],
    coachNote:
      'Martin 2013：プロで体幹→上腕の角運動量の受け渡しが近位→遠位、球速と相関。Marshall & Elliott 2000：上腕内旋・前腕回内のピークは遅く、単純な近位→遠位だけでは説明できない。2Dでは内旋・回内は見えない。1か所の入れ替わりまでは注意、2か所以上で要確認。',
    okText: '脚から腕へ、体が順番どおりに動いていました。',
  },

  serve_arm_dominant: {
    title: 'サーブで腕の力に頼っている（腕打ち）',
    whatWeSaw:
      '腕打ちの度合いは{value}{unit}でした（0〜1、大きいほど腕の振りの割合が大きい）。体の回転より、腕の振りでラケットを速くしている傾向があります。',
    whyItMatters:
      '研究では、怪我をした選手は体から腕への勢いの受け渡しがうまくいっておらず、肩と肘で受け止める割合が大きかったと報告されています（Martin ら, 2014）。また、プロは上級者より小さい関節の負担で速いサーブを打っていました（Martin ら, 2014）。どちらも「関係がある」という研究で、この動きで必ず怪我をするという意味ではありません。',
    tryThis: [
      '腕の力だけで振らず、体の回転と脚の伸びでラケットを加速させる',
      'トロフィーまでは腕の力を抜き、力を入れるのは打つ直前だけにする',
      '7割くらいの力で、体の回転を感じながら打つ',
    ],
    coachNote:
      'Martin 2014 AJSM：受傷群でエネルギーの流れの質が低く、肩・肘での吸収割合が高い。Martin 2014 SJMSS：プロは上級者より低い関節負荷で高球速。腕打ち指数は3D逆動力学の代わりの目安で、論文の値との対応はない。相関研究。',
    okText: '腕だけに頼らず、体の回転を使って振れていました。',
  },

  serve_low_speed_gain: {
    title: 'サーブで速さの受け渡しが弱い',
    whatWeSaw:
      '体の部位から次の部位への速さの受け渡しで、一番伸びが小さい所は{value}{unit}でした（1.0倍より大きいと、次の部位が速くなっています）。',
    whyItMatters:
      '研究では、体から腕への勢いの流れがよくない選手は、球速が出にくく、腕の関節にかかる負担が大きかったと報告されています（Martin ら, 2014）。また、ラケットの速さには腕を内側にひねる動きが大きく関わるとされています（Elliott ら, 1995）。この動きは動画では見えないため、アプリでは見える部位どうしの「相対的な比べ方」として示しています。',
    tryThis: [
      '体の回転で生まれた速さを、腕・ラケットへと順に大きくしていく',
      '腰が回り終わる前に腕を振り始めない',
      '打った後、ラケットが体に巻き付くまで振り切る',
    ],
    coachNote:
      'Martin 2014 AJSM：エネルギーの流れが悪いと球速が低く上肢関節負荷が高い。Elliott 1995：上腕内旋がラケット前方速度の約54%（後続論文による引用）。2Dでは内旋の寄与が測れず、各段の速度比の最小値を相対比較として使う。絶対速度は出さない。',
    okText: '体の回転で生まれた速さが、腕とラケットへ順に大きくなっていました。',
  },

  groundstroke_low_knee_flexion: {
    title: 'ストロークで膝の曲げが少ない',
    whatWeSaw: '踏み込みから打つまでに、前の膝の曲げは{value}{unit}でした。脚をあまり使わずに打っている傾向があります。',
    whyItMatters:
      '研究では、体幹（お腹・背中まわり）の安定は手足の働きの土台であり（Kibler ら, 2006）、脚など腕から離れた部位の力の出し方の変化は、腕の不調と関係すると報告されています（Kibler と Sciascia, 2004）。ストロークで膝をどれだけ曲げればよいかの基準の数値は、論文では示されていません。',
    tryThis: [
      '打つ前に膝を曲げて低い姿勢をつくり、脚から打つ',
      'ボールの高さに合わせて、腰ではなく膝で高さを合わせる',
      '球出しで「沈んでから打つ」をゆっくり繰り返す',
    ],
    coachNote:
      'Kibler 2006（コアは四肢の働きの土台）、Kibler & Sciascia 2004（近位の力発揮の変化と上肢の機能不全）。ストロークの膝屈曲の数値基準は論文で未確認。ほとんど曲がっていない例だけを拾う暫定値。',
    okText: '膝を曲げて低い姿勢をつくり、脚から打てていました。',
  },

  groundstroke_sequence_order: {
    title: 'ストロークで体が動く順番が入れ替わっている',
    whatWeSaw:
      '腰 → 胸 → 上腕 → 前腕 → 手 の動く順番のそろい具合は{value}{unit}でした（1.00 がすべて順番どおり）。途中で順番が入れ替わっています。',
    whyItMatters:
      '研究では、腕から離れた部位（脚や体幹）の働きの変化は、腕の不調と関係すると報告されています（Kibler と Sciascia, 2004）。順番の基準となる数値は論文では示されていないため、アプリは動画で見える回転・移動の順番だけを見ています。',
    tryThis: [
      '腰 → 胸 → 腕の順に回し、腕は最後についてくるように振る',
      'テイクバックで肩を回したら、腰から戻し始める',
      '素振りをゆっくり行い、腕が先に出ていないか確かめる',
    ],
    coachNote:
      'Kibler & Sciascia 2004。フォアでエリートと上級者を分けたのは骨盤・体幹の角速度ピークのタイミング（Landlinger 2010、evidence.md 本文のみ）。群差（数十ms）は30fpsのコマ間隔と同程度で区別できないため、ms単位でなく順序だけを判定。',
    okText: '腰から腕へ、体が順番どおりに動いていました。',
  },

  groundstroke_low_speed_gain: {
    title: 'ストロークで速さの受け渡しが弱い',
    whatWeSaw:
      '体の部位から次の部位への速さの受け渡しで、一番伸びが小さい所は{value}{unit}でした（1.0倍より大きいと、次の部位が速くなっています）。',
    whyItMatters:
      '研究では、怪我は体の連鎖のうち腕から離れた部位の力の出し方・調整の変化と関係することが多いとされています（Kibler と Sciascia, 2004）。ストロークでの速さの受け渡しの基準となる数値は、論文では示されていません。アプリでは、同じ撮り方どうしで比べる「相対的な目安」として示しています。',
    tryThis: [
      '体の回転の速さを、腕とラケットへ順に大きくつなぐ',
      '腕に力を入れすぎず、体の回転で振られる感覚をつかむ',
      'フォロースルーまで止めずに振り切る',
    ],
    coachNote:
      'Kibler & Sciascia 2004。ストロークの速度比の数値基準は論文で未確認。serve_low_speed_gain と同じく比1.0を境に2D誤差の余裕を持たせた暫定値。相対比較として扱う。',
    okText: '体の回転の速さを、腕とラケットへ順に大きくつなげていました。',
  },

  forehand_arm_dominant: {
    title: 'フォアハンドで腕の力に頼っている（腕打ち）',
    whatWeSaw:
      '腕打ちの度合いは{value}{unit}でした（0〜1、大きいほど腕の振りの割合が大きい）。体の回転より、腕や手首の振りでラケットを速くしている傾向があります。',
    whyItMatters:
      '研究では、フォアハンドで腕の関節にかかる力は野球の投球で報告された値と同じくらいの大きさで、使いすぎによる体の不調に関係しうるとされています（Bahamonde と Knudson, 2003）。同じ研究で、オープンスタンスかスクエアスタンスかによって腕の負担が大きく増えるとは言えなかったとも報告されています。',
    tryThis: [
      '腕や手首だけで振らず、体の回転でラケットを運ぶ',
      'テイクバックで肩をしっかり回し、戻る回転でボールをとらえる',
      '手首は固めすぎず、こねすぎず、振りに任せる',
    ],
    coachNote:
      'Bahamonde & Knudson 2003：フォアの上肢関節トルクは投球と同程度、スタンスで負担が大きく増えるとは言えない。フォアの手首の使いすぎを直接示す論文は未確認のため、手首は単独ルールにせずこの指数に含めている。',
    okText: '腕や手首だけに頼らず、体の回転でラケットを運べていました。',
  },

  groundstroke_low_separation: {
    title: 'ストロークで腰と肩の捻りが小さい',
    whatWeSaw:
      'テイクバックでの腰と肩の回転の差（捻り）は、最大{value}{unit}でした。体の捻りをあまり使わずに打っている傾向があります。',
    whyItMatters:
      '研究では、体幹は手足の働きの土台とされ（Kibler ら, 2006）、フォアハンドでは体幹の筋肉、特に背中の筋肉がよく働いていたと報告されています（Knudson と Blackwell, 2000）。腰と肩の捻りの大きさの基準となる数値は、論文では示されていません。また、この値は動画から奥行きを推定して求めているため、誤差が大きめです。',
    tryThis: [
      'テイクバックで、肩を腰より深く回す',
      '背中を相手に少し見せるくらいまで肩を回してから打つ',
      '捻りを戻すときは、腰から先に回し始める',
    ],
    coachNote:
      'Kibler 2006、Knudson & Blackwell 2000（フォアで体幹筋、特に脊柱起立筋の活動が高い）。分離角の数値基準は論文で未確認。水平面の回転は推定3Dに頼るため誤差が大きく、信頼度0.7以上でのみ判定。',
    okText: '腰と肩の捻りを使って打てていました。',
  },

  bh1_elbow_leading: {
    title: '片手バックハンドで肘から先に出ている',
    whatWeSaw:
      '打つ瞬間、肘が手首より先に前へ出ていました（前腕の長さの約{value}{unit}）。手首が遅れて当たりやすい形の傾向があります。',
    whyItMatters:
      '研究では、片手バックハンドで、初心者は手首が手のひら側に曲がった状態で打っており、手首を起こす筋肉が引き伸ばされながら力を出していました。これは肘の外側の痛み（いわゆるテニス肘）に関係しうると考えられています（Blackwell と Cole, 1994）。肘の外側の痛みは、一般のプレーヤーの腕に多いと報告されています（Abrams ら, 2012）。アプリでは、肘から先に出る形は手首が遅れて当たりやすいと考え、お知らせしています。',
    tryThis: [
      '肘から先に出さず、肩を支点に腕とラケットを一緒に前へ振る',
      '打点を体の少し前にとり、ラケットと腕が一直線に近い形で当てる',
      '球出しのゆっくりしたボールで、肘を伸ばしたまま当てる練習をする',
    ],
    coachNote:
      'Blackwell & Cole 1994：初心者は手首屈曲位で打球し手首伸筋がエキセントリック収縮。Riek 1999（シミュレーション）：初心者の打ち方で短橈側手根伸筋に大きなエキセントリック収縮。論文は肘の先行量を測っていない。肘先行は手首遅れの代わりの目安。',
    okText: '肘から先に出ず、腕とラケットを一緒に振れていました。',
  },

  bh1_wrist_flexed_at_impact: {
    title: '片手バックハンドで打つ瞬間に手首が折れている',
    whatWeSaw:
      '打つ瞬間、手首が手のひら側に{value}{unit}曲がっていました。手首を起こす筋肉に負担がかかりやすい形の傾向があります。',
    whyItMatters:
      '研究では、片手バックハンドで、上級者は手首を手の甲側に起こした形（まっすぐの位置から約23°）で打ち、初心者は手のひら側に曲がった形（約13°）で、さらに曲がりながら打っていたと報告されています（Blackwell と Cole, 1994）。これらは論文の値で、アプリの目安とは別のものです。手首は動画で最も測りにくい部位のため、目安として見てください。',
    tryThis: [
      '当たる瞬間に手首を手のひら側に折らず、少し甲側に起こした形で固める',
      'ラケットを短く持ち、手首の形を保ったまま当てる練習をする',
      'グリップを強く握り続けず、当たる瞬間だけしっかり握る',
    ],
    coachNote:
      'Blackwell & Cole 1994：熟練者は伸展位（約23°、0.41 rad）、初心者は屈曲位（約13°、0.22 rad）でさらに屈曲しながら打球。2Dの手首角は誤差10°前後、最も低信頼の指標（信頼度0.8以上で判定）。グリップ・打点と合わせて目視確認を。',
    okText: '打つ瞬間、手首が折れずに形を保てていました。',
  },

  bh1_arm_dominant: {
    title: '片手バックハンドで腕の力に頼っている（腕打ち）',
    whatWeSaw:
      '腕打ちの度合いは{value}{unit}でした（0〜1、大きいほど腕の振りの割合が大きい）。体の向きの変化より、前腕でラケットを振っている傾向があります。',
    whyItMatters:
      '研究では、肘の不調は、体の連鎖のうち腕から離れた部位の力の出し方の変化と関係することが多いとされています（Kibler と Sciascia, 2004）。また、初心者の打ち方では、前腕の手首を起こす筋肉が引き伸ばされながら大きな力を出していたと報告されています（Riek ら, 1999）。',
    tryThis: [
      '肩を回して体の向きの変化でラケットを運び、前腕で振り回さない',
      'テイクバックで肩を入れ、背中を相手に見せるくらい回す',
      '打った後も肩を開きすぎず、体の回転で振り抜く',
    ],
    coachNote:
      'Kibler & Sciascia 2004、Riek 1999（初心者の打ち方で前腕伸筋のエキセントリック収縮が大、シミュレーション）。腕打ち指数の論文基準はなく、サーブ・フォアと同じ暫定値。',
    okText: '前腕だけに頼らず、体の向きの変化でラケットを運べていました。',
  },

  bh2_arm_dominant: {
    title: '両手バックハンドで腕の力に頼っている（腕打ち）',
    whatWeSaw:
      '腕打ちの度合いは{value}{unit}でした（0〜1、大きいほど腕の振りの割合が大きい）。腰と肩の回転より、両腕の振りでラケットを速くしている傾向があります。',
    whyItMatters:
      '研究では、体幹や脚など腕から離れた部位の働きが、腕の働きに影響するとされています（Kibler と Sciascia, 2004；Kibler ら, 2006）。両手バックハンドについて、腕打ちと怪我の関係を数値で示した論文は見つかっていないため、この項目は「効率」としてお知らせしています。',
    tryThis: [
      '両腕で振るより、腰と肩の回転でラケットを運ぶ',
      'テイクバックで両肩をしっかり回し、体の正面で打つ',
      '後ろ足から前足へ体重を移しながら振る',
    ],
    coachNote:
      'Kibler & Sciascia 2004、Kibler 2006。両手バックの怪我との関連を数値で示した論文は未確認のため効率区分のみ。目安は他ストロークと同じ暫定値。',
    okText: '腰と肩の回転を使って、ラケットを運べていました。',
  },
};

// ───────────────────────────── 測れない理由 ─────────────────────────────

export const unknownReason = {
  /** {views} は viewShortLabel を viewsJoiner でつないだもの、{current} は viewShortLabel */
  view: 'この項目は{views}から撮った動画で測れます。今回の撮影方向（{current}）では測れません。',
  confidence: 'この部分の骨格がはっきり映っていなかったため、測れませんでした。',
  hidden: '{part}が体やラケットに隠れていたため、測れませんでした。',
  fps: 'コマ数が少ない（{fps}コマ/秒）ため、測れませんでした。スロー撮影がおすすめです。',
  impact: '打つ瞬間のコマが分からなかったため、測れませんでした。コマ送りで打つ瞬間を選んでください。',
  /** views の並べ方（例：真横・真後ろ） */
  viewsJoiner: '・',
} as const;

/**
 * 解析エンジンが返す「測れなかった理由」のコード。
 * MetricValue.reason・ChainResult.reason（UnknownReason）と、RuleJudgement.reason（＋low_confidence / global_low_confidence）の全部。
 */
export type UnknownReasonCode = UnknownReason | NonNullable<RuleJudgement['reason']>;

/**
 * 確認中（ゲート3 D1）の理由のキー。エンジンの型（analysis/types.ts）では理由コードではなく
 * RuleJudgement.pendingVerification（boolean）で表すため、ここでは文字列キーとして足している。
 * 画面側は「reason が無く pendingVerification のとき」にこのキーで引く。
 */
export type PendingVerificationCode = 'pending_verification';
export type UnknownReasonTextKey = UnknownReasonCode | PendingVerificationCode;

/**
 * 測れなかった理由（コードごと）。S08・S09 の「測れなかった理由」、S12 の比較表などに出す。
 * - view_not_supported だけ差し込みあり：{views}（rules.json の views を viewShortLabel にして unknownReason.viewsJoiner でつなぐ）、{current}（viewShortLabel）。
 * - ほかは差し込みなし（どの指標・運動連鎖の図にもそのまま使える）。
 * - 関節が分かるときは unknownReason.hidden、fps が分かるときは unknownReason.fps に差し替えてもよい。
 */
export const unknownReasonText: Record<UnknownReasonTextKey, string> = {
  view_not_supported: unknownReason.view,
  no_world_landmarks:
    'この項目は体の奥行き（3D）の推定が必要ですが、今回の動画では奥行きを推定できなかったため、測れませんでした。全身が大きく映るように撮ると、測れることがあります。',
  missing_landmarks:
    'この項目に必要な関節が、体やラケットに隠れたり画面から外れたりしていたため、測れませんでした。',
  phase_not_found:
    '値を読む場面（打つ瞬間や溜めの終わり）のコマを決められなかったため、測れませんでした。コマ送りで打つ瞬間を選ぶと、測れることがあります。',
  low_fps: 'コマ数が少ない動画のため、測れませんでした。スロー撮影（60コマ/秒以上）がおすすめです。',
  not_implemented: 'この項目は、今のバージョンのアプリではまだ測れません。',
  low_confidence:
    'この項目に必要な関節の映り方が十分でなかったため、間違った結果を出さないように、判定していません。',
  global_low_confidence:
    '動画全体で骨格を十分に推定できなかったため、判定を出していません。撮り直すと確かな結果が出ます。',
  pending_verification: pendingVerification.text,
};

/**
 * 判定停止中（rules.json の rules[].suspended があるルール）。
 * 「まだ測れません」（not_implemented）とは分けて出す。停止中は「問題なし」でもないことをはっきり書く。
 * S08・S09 の「測れなかった理由」の位置に suspendedText、一覧・比較表の札に suspendedShort。
 */
export const suspendedText =
  'この項目は、結果の確かさを確かめるため、いまは判定を止めています。「問題なし」という意味ではありません。';
export const suspendedShort = '判定を一時停止中';

/** 測れなかった理由の短い札（一覧・比較表・タグ用）。 */
export const unknownReasonShort: Record<UnknownReasonTextKey, string> = {
  view_not_supported: 'この撮影方向では測れません',
  no_world_landmarks: '奥行きを推定できませんでした',
  missing_landmarks: '関節が映っていません',
  phase_not_found: '場面が決まりませんでした',
  low_fps: 'コマ数が足りません',
  not_implemented: 'まだ測れない項目です',
  low_confidence: '映り方が十分でありません',
  global_low_confidence: '映り方が十分でありません',
  pending_verification: pendingVerification.short,
};

/**
 * 信頼度の注記（AnalysisConfidence.notes）。S07 の信頼度の札をタップしたとき・S13 の共有前などに出す。
 * 差し込みなし。impact_manual は品質の問題ではなく「手で直した」ことの記録。
 */
export const confidenceNoteText: Record<ConfidenceNote, string> = {
  low_fps:
    'コマ数が少なめの動画です（60コマ/秒未満）。体が動く順番など、速い動きは測れないか、ずれることがあります。スロー撮影がおすすめです。',
  many_missing_frames:
    '人を見つけられないコマが多くありました。そのあたりの値は確かさが下がります。打つ人が画面の中央に大きく映るように撮りましょう。',
  low_visibility:
    '肩・肘・手首・膝などの関節が、はっきり映っていないコマが多くありました。明るさや服装、体やラケットの重なりが影響します。',
  no_world_landmarks:
    '体の奥行き（3D）を推定できなかったため、画面上の角度（2D）だけで見ています。奥行きが必要な項目は測れません。',
  short_track:
    '切り出した範囲が短いため、構えから振り終わりまでがそろっていないことがあります。打つ前後を少し長めに切り出してください。',
  impact_manual: '打つ瞬間は、手で選んだコマを使っています。',
};

/** 信頼度の注記の短い札（S07 の信頼度の札の横・S14 の一覧用）。 */
export const confidenceNoteShort: Record<ConfidenceNote, string> = {
  low_fps: 'コマ数が少なめ',
  many_missing_frames: '人が映らないコマが多い',
  low_visibility: '関節が見えにくい',
  no_world_landmarks: '奥行きの推定なし',
  short_track: '切り出しが短い',
  impact_manual: '打つ瞬間を手で修正',
};

// ───────────────────────────── 根拠を見る（コーチだけ） ─────────────────────────────

/**
 * コーチの画面だけに出す「根拠を見る」欄（S08・S09 の各項目の下、折りたたみ）。
 * CEO決定：rules.json の literatureFinding・appThresholdRationale の原文はここにだけ出す。会員・保護者の画面には出さない。
 * 並び：open → coachOnly → literature（原文）→ threshold（guide.below/above ＋ minConfidence ＋ 原文）→ references → memberTalk
 */
export const evidence = {
  open: '根拠を見る',
  close: '根拠を閉じる',
  coachOnly: 'コーチ向けの欄です。研究部がまとめた原文をそのまま表示しています。会員・保護者の画面には表示されません。',
  literatureHeading: '論文の知見',
  literatureLead:
    '研究で報告されていることです。対象者や測り方（3Dモーションキャプチャなど）がアプリと違うため、ここの数値をアプリの目安や会員の値とそのまま比べないでください。',
  thresholdHeading: 'アプリの目安とその理由',
  thresholdLead:
    'アプリが2D動画用に置いた暫定の目安と、その置き方の理由です。論文の数値そのものではありません。48K会員のβで、コーチがラベルを付けた実際の動画と照らして見直します。',
  /** 目安の値は guide.below / guide.above を metricVars で整えて使う */
  thresholdValues: '目安：{guide}',
  /** {value} は 0〜1 の minConfidence をそのまま（例：0.6） */
  minConfidence: 'この項目の信頼度が{value}未満のときは判定しません（「測れない」と表示）。',
  thresholdReasonLabel: '目安の置き方',
  referencesHeading: '参考文献',
  referencesLead: '実在を確認した文献（DOI または PMID で確認）だけを載せています。',
  /** 1件の書き方。ない項目は空にして前後の記号ごと省く（開発部で整形） */
  referenceLine: '{authors}（{year}）. {title}. {journal} {volume}({issue}):{pages}.',
  doi: 'DOI：{doi}',
  pmid: 'PMID：{pmid}',
  pmcid: 'PMCID：{pmcid}',
  noReferences: 'この項目に結びつけた、確認済みの文献はまだありません。',
  memberTalk: '会員・保護者への説明には、画面の「論文で分かっていること」と「練習のヒント」の文をお使いください。',
} as const;

// ───────────────────────────── 注意書き ─────────────────────────────

export const disclaimers = {
  /** S07 に常に出す（スクロールせずに見える位置） */
  summary: 'この結果は診断ではありません。痛みがあるときは医療機関に相談してください。',
  notDiagnosis:
    'SwingLab は、フォームの動きの傾向を確かめるためのアプリです。怪我や病気の診断をするものではなく、医療機器ではありません。',
  seeDoctor:
    '痛み・しびれ・腫れ・違和感があるときは、練習を控えて医療機関（整形外科など）に相談してください。アプリの結果がよくても、痛みがあるときは医療機関を優先してください。',
  acuteNotCovered:
    '足首のねんざなど、急な動きや転倒で起こる怪我は、フォームの動画からは分かりません。アプリが見ているのは、肩・肘・手首・腰に負担がかかりやすい動きの傾向です。',
  thresholdsNotLiterature:
    'アプリの目安値は、2D動画の誤差を見込んでアプリが置いた暫定の値です。論文の数値そのものではありません。論文で分かっていることと、アプリの目安は分けて表示しています。',
  estimate2d:
    '結果は、スマホ1台の動画から骨格を推定した値です。撮影方向・距離・明るさ・服装で値が変わります。絶対的な値ではなく、同じ撮り方での前回との比較や、コーチとの相談の材料としてお使いください。',
  correlationNotCausation:
    '研究で分かっているのは「この動きのときに体への負担が大きい傾向がある」という関係です。この動きをしたら必ず怪我をする、という意味ではありません。',
  junior:
    '成長期のお子さまの体は、大人より負担を受けやすいことがあります。痛みや違和感を口にしたときは、無理をさせず医療機関に相談してください。',
  juniorLowerBack: JUNIOR_LOWER_BACK,
  efficiencyRelative:
    '運動連鎖の効率は、2D動画からの相対的な比べ方です。速さの絶対値（km/h など）は表示しません。',
  provisional:
    '目安値は暫定です。48Kテニススクールのコーチと実際の動画で確かめながら見直していきます。',
  /** 結果画面の下にまとめて出す一式 */
  resultFooter: [
    'この結果は診断ではありません。痛みがあるときは医療機関に相談してください。',
    'アプリの目安値は論文の数値そのものではなく、2D動画用にアプリが置いた暫定の値です。',
    'スマホ動画からの推定のため、撮影方向や映り方で値が変わります。',
    '足首のねんざなど、急な怪我はこのアプリの対象外です。',
  ],
} as const;

// ───────────────────────────── 画面の文言 ─────────────────────────────

export const common = {
  appName: 'SwingLab',
  schoolName: '48Kテニススクール',
  next: '次へ',
  back: '戻る',
  cancel: 'やめる',
  close: '閉じる',
  done: '完了',
  save: '保存',
  delete: '削除',
  retry: 'もう一度試す',
  ok: 'OK',
  loading: '読み込み中…',
  offline: 'オフライン',
  offlineNote: 'ネットにつながっていません。最後に取得した内容を表示しています。',
  networkError: '通信できませんでした。電波のよい場所で、もう一度お試しください。',
  seeScene: 'この場面を見る',
  seeSceneAt: 'この場面を見る　{time}',
  manualFixed: '手で修正済み',
  versionDiffers: '解析の版が違います（{a} と {b}）。判定の目安が変わっている場合があります。',
  childSuffix: '{name}さん',
  guardianOf: '{child}さん（保護者：{guardian}さん）',
  juniorTag: 'ジュニア',
  daysLeft: 'あと{days}日で自動削除',
  date: '{m}/{d}',
} as const;

export const tabs = {
  member: { home: 'ホーム', analyze: '解析する', threads: 'やりとり', settings: '設定' },
  coach: { inbox: '受信', analyze: '解析する', members: '会員', settings: '設定' },
} as const;

/** S01 ログイン（初回起動・同意） */
export const s01 = {
  intro: [
    {
      title: 'スマホの動画で、フォームを確かめる',
      body: '撮ったスイング1回分から骨格を推定し、体に負担がかかりやすい動きの傾向と、脚から腕への力のつながりを見ます。',
    },
    {
      title: '動画はスマホの外に出ません',
      body: '解析はこのスマホの中で行います。コーチに共有するときも、送るのは骨格・数値・静止画だけです。',
    },
    {
      title: '診断ではありません',
      body: '結果は動きの傾向の目安です。痛みがあるときは、医療機関に相談してください。',
    },
  ],
  lineLogin: 'LINEでログイン（会員・保護者の方）',
  staffLink: 'スタッフの方はこちら（メールでログイン）',
  guest: 'ログインせずに使う（スマホの中で解析だけ）',
  guestNote: 'ログインしなくても、スマホの中での解析と結果の確認ができます。コーチへの共有とコメントは、48Kテニススクールの会員ログインが必要です。',
  email: 'メールアドレス',
  password: 'パスワード',
  staffLogin: 'ログイン',
  agreeCheck: '利用規約とプライバシーポリシーを読み、同意します',
  agreeRequired: '先へ進むには、利用規約とプライバシーポリシーへの同意が必要です。',
  termsLink: '利用規約（全文）',
  privacyLink: 'プライバシーポリシー（全文）',
  toChildConsent: 'お子さまの分の設定へ進む',
  errors: {
    notMember: '48Kテニススクールの会員として登録されていません。受付にお問い合わせください。',
    notMemberLink: '会員ページで登録する',
    withdrawn: '退会済みのため、ログインできません。ご不明な点は受付にお問い合わせください。',
    locked: 'ログインに続けて失敗したため、一時的にロックしています。{time} 以降にもう一度お試しください。',
    badCredentials: 'メールアドレスまたはパスワードが違います。',
    mustChangePassword: 'パスワードの変更が必要です。管理画面でパスワードを変更してから、もう一度ログインしてください。',
    offline: 'ネットにつながると、ログインできます。',
    sessionExpired: 'ログインの有効期限が切れました。もう一度ログインしてください。',
  },
} as const;

/** S02 ホーム */
export const s02 = {
  title: 'ホーム',
  newAnalysis: '＋新しく解析',
  profileSwitch: '誰のスイング',
  profileSelf: '自分',
  filterAll: 'すべて',
  badgeShared: '共有中',
  badgeReplied: 'コーチから返信あり',
  counts: '要確認 {alert}・注意 {caution}',
  deleteConfirmTitle: 'この解析を削除しますか？',
  deleteConfirmBody: 'スマホの中の結果と切り出した動画が消えます。共有している場合、共有は別に取り消してください。元の動画（写真アプリ）はそのまま残ります。',
  empty: {
    title: 'まだ解析がありません',
    body: 'まずは撮り方を見てみましょう。',
    guide: '撮り方を見る',
    pick: '動画を選ぶ',
  },
  noChild: 'お子さまの登録は、会員ページの「家族の登録」からできます。',
  coach: {
    unread: '未読 {count}件',
    waiting: '返信待ち {count}件',
    localHeading: 'このスマホで解析した会員',
    localNote: '会員の解析は、このスマホから30日で自動的に削除されます。',
    photoReminder: 'レッスンで撮った会員の動画は、共有が終わったら写真アプリからも削除してください。',
  },
} as const;

/** S03 撮影ガイド */
export const s03 = {
  title: '撮り方ガイド',
  lead: '解析できる動画を撮るためのポイントです。1回目だけでも目を通してください。',
  recommended: {
    serve: 'サーブは「真横」と「真後ろ」の2本がおすすめです。',
    forehand: 'フォアハンドは「真横」または「真後ろ」から撮りましょう。',
    backhand_one: '片手バックハンドは「真横」から撮ると、打つ瞬間の手首と肘の形が分かります。',
    backhand_two: '両手バックハンドは「真横」または「真後ろ」から撮りましょう。',
  } as Record<Stroke, string>,
  canMeasure: 'この方向で分かること',
  cannotMeasure: 'この方向では分からないこと',
  /** rules.json の views から自動で作るときの文（例：真横では、体の横への傾きは測れません） */
  viewCannot: '{view}では、{item}は測れません。',
  checklistHeading: '撮る前のチェック',
  checklist: [
    { key: 'fullBody', text: '頭から足先までと、ラケットが画面に入っている' },
    { key: 'fixed', text: 'カメラは腰くらいの高さで固定している（三脚やフェンスに固定）' },
    {
      key: 'level',
      text: 'スマホを傾けず、水平に構えている（三脚や壁に立てかけるのがおすすめ。手で持って斜めにしない）。スマホが傾くと、体の反りや傾きの角度がずれて見えます',
    },
    { key: 'fps', text: 'スロー撮影、または60コマ/秒以上で撮っている' },
    { key: 'light', text: '明るい場所で、太陽を背にして撮っている（逆光を避ける）' },
    { key: 'clothes', text: '体に合った服を着ている（だぼっとした服は関節が隠れます）' },
    { key: 'alone', text: '打つ人のほかに、人が画面に入っていない' },
    { key: 'safe', text: 'ボールが当たらない安全な位置から撮っている' },
  ],
  goodExample: 'よい例',
  badExample: 'よくない例',
  slowMoHeading: 'スロー撮影のしかた',
  slowMo: {
    iphone: 'iPhone：カメラを開き、下の撮影モードを「スロー」に切り替えて撮ります。',
    android: 'Android：カメラを開き、「その他」や撮影モードの一覧から「スローモーション」を選んで撮ります（機種によって名前が違います）。',
  },
  openCamera: 'カメラを開く',
  pickVideo: '撮った動画を選ぶ',
  dontShowAgain: '次から表示しない',
  noCamera: 'このスマホではアプリからカメラを開けません。カメラアプリで撮ってから、動画を選んでください。',
} as const;

/** S04 動画の取り込み・トリミング */
export const s04 = {
  title: '1スイングを切り出す',
  pick: '動画を選ぶ',
  hint: '打つ瞬間がだいたい真ん中に来るように、範囲を合わせてください。',
  length: '長さ {sec}秒',
  fps: '{fps}コマ/秒',
  maxLength: '切り出せるのは{max}秒までです。',
  minLength: '{min}秒以上の範囲を選んでください。',
  frameStep: '1コマ送る',
  frameBack: '1コマ戻す',
  next: '次へ',
  downloading: 'クラウドから動画を読み込んでいます… {percent}%',
  /** 端末の動画の fps は取れないため、利用者に選んでもらう */
  fpsHeading: '動画のコマ数（1秒あたり）',
  fpsHelp:
    '分からないときは「ふつう（30コマ/秒）」を選んでください。スロー撮影や、60コマ/秒以上で撮った動画は「60コマ/秒以上・スロー」を選びます。',
  fpsOptions: { 30: 'ふつう（30コマ/秒）', 60: '60コマ/秒以上・スロー' } as Record<30 | 60, string>,
  start: '開始',
  end: '終了',
  range: '{start}秒 〜 {end}秒',
  selectHandle: '動かす側',
  playRange: '選んだ範囲を再生',
  errors: {
    unsupported: 'この動画は読み込めません。別の動画を選んでください。',
    tooLong: '長い動画です。1スイング分の範囲を選んでください。',
    lowFps: 'コマ数が少ない（{fps}コマ/秒）ため、運動連鎖の順番は測れません。スロー撮影がおすすめです。このまま続けることもできます。',
    tooLowFps: 'コマ数が少なすぎる（{fps}コマ/秒）ため、解析できません。スロー撮影か、60コマ/秒以上で撮り直してください。',
    photoDenied: '写真へのアクセスが許可されていません。設定アプリから SwingLab の写真へのアクセスを許可してください。',
    openSettings: '設定を開く',
  },
} as const;

/** S05 ストローク・利き手・撮影方向の選択 */
export const s05 = {
  title: '解析の条件',
  whoHeading: '誰のスイングですか',
  whoSelf: '自分',
  coachPickMember: '会員を選ぶ',
  coachNoMember: '会員を選ばない（その場で見るだけ）',
  memberSearch: '名前で探す',
  myClassesFirst: '担当クラスの会員',
  strokeHeading: 'ストローク',
  handHeading: '利き手',
  viewHeading: '撮影方向',
  viewHelp: 'どこから撮ったかを選んでください。違う方向を選ぶと、結果が正しく出ません。',
  unmeasurableCount: 'この撮影方向では、{count}項目は測れません。',
  analyze: '解析する',
  incomplete: 'すべての項目を選ぶと、解析できます。',
} as const;

/** S06 解析中 */
export const s06 = {
  title: '解析中',
  steps: {
    pose: '骨格を推定しています　{done} / {total}コマ',
    metrics: '体の動きを計算しています',
    rules: '目安と比べています',
  },
  remaining: 'あと{sec}秒ほど',
  offlineNote: '解析はこのスマホの中だけで行っています。通信は使いません。',
  backgroundNote: 'ほかの画面に移っても、解析は続きます。終わったらお知らせします。',
  cancel: '中止',
  cancelConfirmTitle: '解析を中止しますか？',
  cancelConfirmBody: '途中までの結果は残りません。',
  cancelConfirmOk: '中止する',
  cancelConfirmKeep: '続ける',
  doneNotification: 'スイングの解析が終わりました。',
  pickPerson: '解析する人をタップしてください。',
  pickPersonNote: '画面に2人以上映っています。選んだ人を最後まで追いかけます。',
  preparing: '解析の準備をしています',
  failed: '解析できませんでした。もう一度お試しください。',
  webOnly: 'この環境（Webブラウザ）では骨格の推定ができません。スマホのアプリでお試しください。',
  errors: {
    deviceLimit: 'このスマホでは解析できませんでした。もう少し短い範囲（2秒くらい）に切り出して、もう一度お試しください。',
    shorten: '短く切り出す',
  },
} as const;

/** S07 結果サマリー */
export const s07 = {
  title: '解析結果',
  conditions: '{stroke}・{hand}・{view}撮影・{date}',
  categoryCounts: '要確認 {alert}・注意 {caution}・問題なし {ok}・測れない {unknown}',
  referenceCount: '参考 {count}件',
  priorityHeading: '優先して見てほしいポイント',
  bodyMapHeading: '体のどこに出ているか',
  allClear: '今回の撮影で測れた範囲では、目立つ傾向は見つかりませんでした。（測れなかった項目：{unknown}件）',
  /** サーブの解析で、確認中の腰の2ルールがあるときに添える（pendingVerification.summaryNote と同じ） */
  pendingNote: pendingVerification.summaryNote,
  /** 「参考 n件」をタップしたときの説明 */
  referenceHelp,
  manyUnknown: '測れなかった項目が多めです。撮影方向を変えると、もっと分かります。',
  manyUnknownAction: '撮り方を見る',
  alertNext: '練習で見直しやすい動きです。まずは場面を見てみましょう。',
  /** 信頼度「低」の要確認・注意の呼び名（referenceLabel と同じ） */
  reference: referenceLabel,
  /** 体の図の凡例。{hand} は handSide */
  bodyMapLegendDominant: '黄色＝利き腕（{hand}）',
  handSide: { right: '右', left: '左' } as Record<Hand, string>,
  notFound: 'この解析は見つかりませんでした。削除されたか、別のスマホで解析した可能性があります。',
  subjectSelf: '自分',
  buttons: {
    injury: '怪我につながりやすい動き',
    efficiency: '運動連鎖の効率',
    practice: '練習のポイント',
    viewer: 'コマ送り',
    compare: '過去と比べる',
    share: 'コーチに共有',
    shareCoach: '会員に送る',
    fixImpact: '打つ瞬間を直す',
  },
} as const;

/** S08 怪我につながりやすい動き（詳細） */
export const s08 = {
  title: '怪我につながりやすい動き',
  lead: '研究で、体への負担が大きくなりやすいと報告されている動きの傾向を、部位ごとに見ます。',
  regionHeading: '{region}',
  empty: 'この撮り方で見られる項目はありません。真後ろからも撮ってみましょう。',
  unknownReasonHeading: '測れなかった理由',
  toPractice: '練習のポイントを見る',
  referenceTap: '出典をすべて見る',
} as const;

/** S09 運動連鎖の効率（詳細） */
export const s09 = {
  title: '運動連鎖の効率',
  lead: '脚 → 腰 → 胸 → 腕 → 手 の順に動きが伝わっているかを見ます。',
  sequenceHeading: '体が動く順番',
  sequenceHelp: '山の頂点の番号は、実際に速さが最大になった順番です。上から 1 → 2 → 3 → 4 → 5 と並ぶのが理想です。',
  swapped: '{a}と{b}の順番が入れ替わっています',
  gap: '{a} → {b}：{ms}ミリ秒',
  speedHeading: '速さの受け渡し',
  speedHelp: '矢印が太いほど、次の部位で速さが大きくなっています。',
  speedFaster: '速くなっている',
  speedSame: 'ほぼ同じ',
  speedSlower: '遅くなっている',
  /** 矢印に添える比（例：×1.4）。{ratio} は小数1桁 */
  speedRatio: '×{ratio}',
  /** 比を出すときは必ず添える（CEO決定） */
  ratioNote: '×比は同じ動画の中での相対的な比です。',
  ratioHelp:
    '「×1.4」は、前の部位より1.4倍速くなっているという意味です。同じ動画の中での相対的な比なので、ほかの人や撮り方の違う動画の値とは比べられません。速さの絶対値（km/h など）は表示しません。',
  legsHeading: '脚の使い方',
  twistHeading: '腰と肩の捻り',
  armHeading: '腕打ちの度合い',
  relativeNote: '2D動画からの推定のため、絶対的な値ではなく、同じ撮り方での比較に使ってください。',
  lowFps: '動く順番は、スロー撮影（60コマ/秒以上）で撮ると分かります。',
  tapPeak: '山の頂点をタップすると、その瞬間のコマを開きます。',
  /** 図の凡例・目盛り・読み上げ */
  inOrder: '順番どおり',
  outOfOrder: '順番が入れ替わっている',
  impactLine: '打つ瞬間',
  tickSec: '{sec}秒',
  peakA11y: '{segment}の速さが最大になったコマ（{rank}番目）を開く',
} as const;

/** S10 コマ送りビューア */
export const s10 = {
  title: 'コマ送り',
  displayMode: { video: '動画のみ', overlay: '骨格つき', skeleton: '骨格のみ' },
  speed: '{rate}倍速',
  time: '{sec}秒',
  prevMarker: '前の注目場面',
  nextMarker: '次の注目場面',
  impactLabel: '打球',
  fixImpact: '打つ瞬間を直す',
  fixImpactHelp: '打つ瞬間のコマを選んで「決定」を押してください。結果を計算し直します。',
  fixImpactConfirm: '決定',
  fixImpactReset: '元の推定に戻す',
  fixImpactDone: '打つ瞬間を直しました。結果を更新しています。',
  commentHere: 'このコマについてコメント',
  frameMissing: 'このコマは骨格を推定できていません。',
  videoMissing: '動画がスマホから見つからないため、骨格だけを表示しています。',
  sharedOnly: '共有された骨格と静止画を表示しています（動画は共有されません）。',
  landscapeHint: '横向きにすると大きく表示できます。',
  frameOf: 'コマ {n} / {total}',
  leadArm: '利き腕',
  coach: 'コーチ',
  play: '再生',
  pause: '一時停止',
} as const;

/** S11 練習のポイント（product-spec の「改善ポイント」） */
export const s11 = {
  title: '練習のポイント',
  lead: '今回の動画から、意識してほしいことを最大3つにしぼりました。',
  whatHappens: '見えたこと',
  why: '体への負担・効率との関係',
  focus: '意識すること',
  scene: '確認する場面',
  withCoach: 'コーチと一緒に確認しましょう',
  coachComment: 'コーチのコメント',
  empty: '今回の範囲では、大きく見直すポイントはありません。別の方向からも撮ってみましょう。',
  lowConfidence: '映り方が十分でなかったため、練習のポイントは出していません。撮り直すと確かな結果が出ます。',
  /** 画面の下に出す（qa W6） */
  notDiagnosis: disclaimers.summary,
} as const;

/** S12 過去との比較 */
export const s12 = {
  title: '過去と比べる',
  pickTwo: '比べる2件を選んでください',
  notComparable: '撮影方向が違うため比べられません',
  columns: { previous: '前回', current: '今回', change: '変化', verdict: '判定の変化' },
  syncedPlay: '打つ瞬間をそろえて再生',
  lowConfidenceMark: '信頼度が低い解析を含みます',
  empty: '同じストローク・同じ撮影方向で2回以上解析すると、比べられます。',
  better: '目安に近づきました',
  worse: '目安から離れました',
  same: '大きな変化はありません',
  pickHint: '比べる解析を2件選んでください（新しい順に並んでいます）',
  selected: '選択中',
} as const;

/** S13 共有（会員→コーチ／コーチ→会員） */
export const s13 = {
  titleMember: 'コーチに共有',
  titleCoach: '会員に送る',
  toHeading: '送り先',
  myCoachesFirst: '担当クラスのコーチ',
  searchStaff: 'ほかのコーチを探す',
  maxRecipients: '送り先は{max}人まで選べます。',
  coachRecipient: '送り先：{name}さん',
  whatHeading: '送るもの',
  items: {
    pose: '骨格データ（必須）',
    results: '数値と判定（必須）',
    stills: '静止画（注目場面のコマ）',
  },
  stillsCount: '静止画 {count}枚（最大6枚）',
  noVideo: '動画と音声は送られません。',
  asGuardian: '保護者として送ります（{child}さんのスイング）',
  stillsNeedConsent: '静止画を送るには、設定で「静止画を共有に含める」への同意が必要です。',
  messageLabel: 'ひとこと（任意）',
  messagePlaceholder: '例：最近サーブのときに肩が気になります',
  messageMax: '{max}文字まで',
  lowConfidence: 'この解析は信頼度が低めです。送り先にも「信頼度：低」と表示されます。',
  send: '送る',
  sent: '送りました',
  revoke: '共有を取り消す',
  revokeConfirmTitle: '共有を取り消しますか？',
  revokeConfirmBody: 'コーチのスマホからも見えなくなり、サーバーから削除されます。コメントや書き込みも見られなくなります。',
  toSelfHeading: '誰のスイングとして送りますか',
  toFacility: 'スクール宛て（コーチを決めずに送る）',
  stillTitle: '{time}のコマ',
  preparingStills: '静止画を用意しています…',
  sending: '送っています…',
  noCoaches: '送り先のコーチが見つかりません。受付にお問い合わせください。',
  noMember: '会員を選ばずに解析したため、送れません。会員を選んでから、もう一度解析してください。',
  tooLarge: '送る内容が大きすぎます。静止画の枚数を減らして、もう一度お試しください。',
  errors: {
    needLogin: '共有には、48Kテニススクールの会員ログインが必要です。',
    queued: '通信できなかったため、送信待ちにしました。つながったら自動で送ります。',
    cancelQueued: '送信をやめる',
    receiveOff: '会員さんがアプリで「コーチからの送付を受け取る」をオンにすると送れます。',
    coachInactive: 'このコーチには届かなくなりました。',
  },
} as const;

/** S14 コーチの受信一覧 */
export const s14 = {
  title: '受信',
  tabs: { unread: '未読', waiting: '返信待ち', all: 'すべて' },
  row: '{stroke}・{date}',
  counts: '要確認 {alert}・注意 {caution}',
  filterMember: '会員で絞り込む',
  filterStroke: 'ストロークで絞り込む',
  markDone: '対応済みにする',
  undoDone: '未対応に戻す',
  empty: 'まだ届いた解析はありません。',
  emptyWaiting: '返信待ちの相談はありません。',
  offline: 'オフラインのため、最後に取得した一覧を表示しています。',
  /** スイング解析とラリー分析の両方の相談が届く */
  subtitle: '会員から届いたスイングやラリーの相談',
  filterReset: 'すべて',
  sent: '送った解析',
  /** 最後のコメントの書き手（{who} は s15.coachBadge / guardianBadge など） */
  lastFrom: '{who}：',
  handled: '対応済み',
} as const;

/** S15 コメント・書き込みスレッド */
export const s15 = {
  title: 'やりとり',
  summaryHeading: '解析の要約',
  openViewer: '骨格を見る',
  inputPlaceholder: 'コメントを書く',
  send: '送信',
  frameChip: '{sec}秒のコマ',
  attachFrame: 'コマを添える',
  maxLength: '{max}文字まで',
  deleted: 'このコメントは削除されました',
  deleteConfirm: 'このコメントを削除しますか？「削除されました」と表示されます。',
  guardianBadge: '保護者',
  coachBadge: 'コーチ',
  emptyMember: 'コーチのコメントを待っています。',
  emptyCoach: '最初のコメントを書きましょう。',
  revoked: 'この共有は取り消されました。',
  frameAttached: '{sec}秒のコマを添えます',
  removeFrame: 'コマを外す',
  /** 書き込みだけのコメントの本文・札 */
  drawingSaved: '書き込み',
  openDraw: 'このコマに書き込む',
  draw: {
    open: '書き込む',
    line: '線',
    arrow: '矢印',
    circle: '円',
    angle: '角度',
    free: '手書き',
    color: '色',
    undo: '元に戻す',
    save: '書き込みを保存',
    discard: '書き込みをやめる',
    angleHelp: '3つの点を置くと、角度を表示します（画面上の目安です）。',
    memos: '定型メモ',
  },
  coachHint: '医療的な判断（病名・治療・安静の期間など）は書かず、痛みの相談には医療機関の受診をすすめてください。',
  /** 解析の要約（判定のバッジ）の下に出す（qa W6。LINE から直接開かれる画面のため） */
  notDiagnosis: disclaimers.summary,
} as const;

/**
 * ジュニア本人のログイン（閲覧のみ。CEO決定 ゲート3 S2／P2、product-spec §4.5）。
 * 共有・コメント・取り消し・同意の変更・サーバー上のデータ削除はできない（保護者が行う）。端末内のデータの削除とログアウトはできる。
 * 子ども本人が読む文なので、短く、やさしい言葉で。ボタンを出さない位置に、代わりにこの文を出す。
 */
export const juniorSelf = {
  /** S02 ホームの上部など、閲覧のみであることの一言 */
  viewOnly: 'このアプリでは、自分のスイングの結果と、コーチのコメントを見ることができます。共有やコメントは、おうちの方のアプリから行えます。',
  /** S07・S13：「コーチに共有」ボタンの代わり */
  share: 'コーチへの共有は、おうちの方のアプリから行えます。',
  /** S15：コメント欄の代わり */
  comment: 'コメントは、おうちの方のアプリから送れます。',
  /** S13・S15：「共有を取り消す」ボタンの代わり */
  revoke: '共有の取り消しは、おうちの方のアプリから行えます。',
  /** S16 同意とデータの扱い：同意・受け取りの切り替えの代わり（表示のみ） */
  consent: '同意や受け取りの設定は、おうちの方が決めます。変えたいときは、おうちの方に相談してください。',
  /** S16 データ：サーバーの削除ボタンの代わり */
  deleteShared:
    'コーチに共有したデータ（サーバーにあるもの）の削除は、おうちの方のアプリから行えます。消したいときは、おうちの方に相談してください。',
  /** S16 データ：このスマホの中のデータは本人でも消せることの説明（deleteLocal ボタンの近く） */
  deleteLocal: 'このスマホの中の解析は、ここで消すことができます。コーチに共有したデータは、これでは消えません。',
} as const;

/** S16 設定・同意 */
export const s16 = {
  title: '設定',
  loginToShare: 'コーチへの共有とコメントは、48Kテニススクールの会員ログインのあとで使えます。',
  account: {
    heading: 'アカウント',
    loggedInAs: '{name}さん（{kind}）',
    kinds: { member: '会員', guardian: '保護者', staff: 'コーチ', guest: 'ログインなし' },
    logout: 'ログアウト',
    login: 'ログイン',
  },
  consent: {
    heading: '同意とデータの扱い',
    termsAgreed: '利用規約・プライバシーポリシー：{version}版に{date}同意',
    shareFeature: 'コーチに共有する機能を使う',
    receiveFromCoach: 'コーチからの送付を受け取る',
    includeStills: '静止画を共有に含める',
    includeStillsNote: '静止画には顔や背景が写ることがあります。オフにすると骨格と数値だけを送ります。',
  },
  child: {
    heading: 'お子さまの設定',
    use: '{child}さんの利用に同意する',
    receive: 'コーチからの送付を受け取る',
    stills: '静止画を共有に含める',
    revokeConfirmTitle: '{child}さんの同意を外しますか？',
    revokeConfirmBody: '{child}さんの共有はすべて取り消され、コーチからも見えなくなります。',
  },
  notifications: {
    heading: '通知',
    lineNote: 'コーチからの返信は、48Kテニススクールの LINE 公式アカウントでお知らせします。LINE で友だち追加していない、またはブロックしている場合は届きません。',
    coachPush: 'プッシュ通知',
  },
  data: {
    heading: 'データ',
    localSummary: 'このスマホの解析：{count}件（{size}）',
    deleteLocal: 'このスマホのデータをすべて削除',
    deleteLocalConfirm: 'このスマホの中の解析・切り出した動画・結果をすべて削除します。元に戻せません。写真アプリの元の動画は消えません。',
    deleteShared: '共有したデータをすべて削除（サーバー）',
    deleteSharedConfirm: 'サーバーにある骨格・数値・静止画・書き込み・あなたのコメントをすべて削除します。コーチからも見えなくなります。元に戻せません。',
    deleteAll: 'SwingLab のデータをすべて削除',
    deleteAllConfirm: 'このスマホのデータと、共有したデータ（サーバー）をすべて削除します。元に戻せません。48Kテニススクールの会員登録はそのまま残ります。',
    deleteFailed: 'サーバーのデータを削除できませんでした。つながったら自動でもう一度削除します。',
    deleted: '削除しました。',
    withdrawNote: 'スクールの退会は、受付またはスクールの手続きで行ってください。',
    retention: '共有したデータは、最後の更新から2年たつと自動で削除されます。コーチのスマホに保存された会員の解析は、30日で自動で削除されます。',
  },
  other: {
    guide: '撮り方ガイドをもう一度見る',
    disclaimers: '注意事項（診断ではないこと・動画からの推定の限界）',
    contact: 'お問い合わせ（スクールの LINE）',
    licenses: 'ライセンス',
    version: 'バージョン {app}（判定ルール {rules}）',
  },
} as const;

// ───────────────────────────── 信頼度が低いとき・撮り直し案内（product-spec §6） ─────────────────────────────

export const lowConfidence = {
  medium: '一部のコマで骨格の推定が不安定でした。測れない項目が出ることがあります。',
  lowBanner: '映り方が十分でなかったため、結果は「参考」として表示しています。',
  lowAction: '撮り直すと確かな結果が出ます',
  lowShare: '参考の結果も共有できます。送り先にも「信頼度：低」と表示されます。',
  noResultTitle: '結果を出せませんでした',
  noResultBody: '骨格を十分に推定できなかったため、間違った結果を出さないように、今回は結果を表示していません。下の点を見直して、もう一度撮ってみてください。',
  retakeGuide: '撮り方を見る',
  reselect: '範囲を選び直す',
} as const;

/** 撮り直し案内（S06・S07）。key は開発部が検出する状態。 */
export const retake = {
  notFullBody: {
    title: '全身が映っていません',
    body: '頭から足先まで入るように、少し離れて撮りましょう。',
  },
  dark: {
    title: '暗い・逆光です',
    body: '明るい場所で、太陽を背にして撮りましょう。',
  },
  viewMismatch: {
    title: '撮影方向が違うようです',
    body: '{view}撮った動画ですか？撮影方向を選び直してください。',
    action: '撮影方向を選び直す',
  },
  cameraMoving: {
    title: 'カメラが動いています',
    body: 'カメラを三脚やフェンスに固定して撮りましょう。',
  },
  multiplePeople: {
    title: '2人以上映っています',
    body: '解析する人をタップで選んでください。',
  },
  impactUnclear: {
    title: '打つ瞬間が分かりませんでした',
    body: '打つ瞬間のコマを選んでください。',
    action: 'コマを選ぶ',
  },
  lowFps: {
    title: 'コマ数が少なめです',
    body: 'スロー撮影にすると、運動連鎖の順番まで分かります。',
  },
  noPerson: {
    title: '人が見つかりませんでした',
    body: '打つ人が画面の中央に大きく映るように撮りましょう。',
  },
  clothing: {
    title: '関節が見えにくい服装です',
    body: '体に合った服で撮ると、膝や肘の位置が分かりやすくなります。',
  },
} as const;

// ───────────────────────────── 通知 ─────────────────────────────

/**
 * LINE 通知（会員・保護者へ。courtbase の pushLine を流用）。
 * 判定・数値・部位・画像は載せない。会員の名前や子どもの名前も載せない（LINE 画面は家族に見られることがあるため）。
 */
export const line = {
  coachReplied: '【48Kテニススクール】\nコーチから、スイングの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}',
  coachSent: '【48Kテニススクール】\nコーチから、スイングの解析が届きました。\nSwingLab アプリで確認してください。\n{url}',
  coachRepliedChild: '【48Kテニススクール】\nコーチから、お子さまのスイングの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}',
  coachSentChild: '【48Kテニススクール】\nコーチから、お子さまのスイングの解析が届きました。\nSwingLab アプリで確認してください。\n{url}',
  /** 夜間に止めた分をまとめて送る。スイングとラリーが混ざるため、どちらとも書かない */
  morningDigest: '【48Kテニススクール】\nコーチから、SwingLab のお知らせが{count}件あります。\nSwingLab アプリで確認してください。\n{url}',
} as const;

/** アプリを入れていない人がリンクを開いたときの案内ページ（内容は表示しない） */
export const openPage = {
  title: 'SwingLab で開いてください',
  body: 'このお知らせは SwingLab アプリで確認できます。アプリをお持ちでない方は、下のボタンから入れてください。',
  appStore: 'App Store で見る',
  googlePlay: 'Google Play で見る',
  openApp: 'アプリで開く',
} as const;

/** コーチへのプッシュ通知（判定・数値は載せない） */
export const push = {
  shared: '{member}さんからスイングの相談が届きました',
  commented: '{member}さんからコメントが届きました',
  revoked: '{member}さんの共有が取り消されました',
  analysisDone: 'スイングの解析が終わりました',
} as const;

// ───────────────────────────── コーチの定型メモ ─────────────────────────────

/** S15 の書き込みに添える定型メモ（診断・医療的な言い方はしない） */
export const coachMemos: string[] = [
  'ここで前の膝をもう少し曲げてみましょう',
  'このコマで、肘を肩の高さまで上げましょう',
  '腰が回ってから、腕が出てくる順番にしましょう',
  '打点をもう少し前・高い位置にしましょう',
  '当たる瞬間、手首の形をこのまま保ちましょう',
  '体の軸をまっすぐ保ったまま打ちましょう',
  '腕の力を抜いて、体の回転で振ってみましょう',
  'このコマの形はとてもいいです。この感じを続けましょう',
  'この場面を、次のレッスンで一緒に確認しましょう',
  '痛みや違和感があれば、無理をせず教えてください',
];

// ───────────────────────────── 同意文 ─────────────────────────────

export const consent = {
  termsSummaryHeading: '利用規約・プライバシーポリシーの要点',
  termsSummary: [
    'スイングの解析は、このスマホの中で行います。動画がアプリの外に送られることはありません。',
    'コーチに共有を選んだときだけ、骨格データ・数値と判定・静止画（選んだ場合）・コメントを、48Kテニススクールのサーバーに保存し、選んだコーチが見られるようにします。',
    '共有したデータは、あなたがいつでも取り消し・削除できます。最後の更新から2年たつと自動で削除されます。',
    '結果は動きの傾向の目安で、診断ではありません。痛みがあるときは医療機関に相談してください。',
    '痛みやけがの経歴など、健康に関する情報は入力しません。',
    '広告や行動の追跡のためのツールは使っていません。アプリの改善のため、解析の回数などの件数だけを記録します（動画・骨格・数値の中身は送りません）。',
  ],
  minorNotice: '18歳未満の方は、保護者の方の同意を得てからご利用ください。ジュニア会員の分は、保護者の方のアカウントで、お子さまごとに同意していただきます。',
  share: {
    title: 'コーチへの共有について',
    body: '共有すると、骨格データ・数値と判定・選んだ静止画・ひとことが、選んだコーチに届きます。動画と音声は送られません。共有はいつでも取り消せ、取り消すとサーバーから削除されます。',
    agree: '同意して共有を使う',
  },
  receive: {
    title: 'コーチからの送付を受け取る',
    body: 'オンにすると、レッスンでコーチが撮って解析したあなたのスイングを、コーチがアプリで送れるようになります。届いた解析はあなたのものとして扱われ、いつでも削除できます。',
  },
  stills: {
    title: '静止画を共有に含める',
    body: '注目場面のコマの静止画（最大6枚）を共有に含めます。静止画には顔や背景が写ることがあります。オフにすると、骨格と数値だけを送ります。',
  },
  guardian: {
    title: 'お子さまの利用への同意（保護者の方へ）',
    body: [
      'お子さま（18歳未満）のスイングを SwingLab で解析・共有するには、保護者の方の同意が必要です。',
      'お子さまご本人用のアカウントは作りません。解析・共有・コメント・同意の変更・共有したデータの削除は、保護者の方のアカウントから行います。お子さまの LINE が会員情報に登録されている場合はご本人もログインできますが、結果とコメントを見ることだけができます。',
      '共有したときにコーチに届くのは、骨格データ・数値と判定・ひとこと、そして保護者の方が許可した場合だけ静止画です。お子さまの静止画の共有は、初めはオフになっています。',
      '成長期の体は負担を受けやすいことがあります。結果は診断ではありません。お子さまが痛みや違和感を口にしたときは、医療機関に相談してください。',
      '同意はいつでも外せます。外すと、そのお子さまの共有はすべて取り消され、サーバーから削除されます。',
    ],
    agree: '保護者として、{child}さんの利用に同意します',
  },
  versionNote: '同意した規約の版と日時を記録します。内容が変わったときは、あらためて同意をお願いします。',
  /** サーバーが consent_required などを返したとき（共有・送付・コメント）と、同意の設定の読み込み・取り消しの結果 */
  errors: {
    required: '共有の前に、同意の設定が必要です。設定の「同意とデータの扱い」を確認してください。',
    /** {child} はアプリの画面にだけ出す（LINE には出さない） */
    minorNeedsGuardian:
      '{child}さんのスイングを共有するには、保護者の方の同意が必要です。設定の「お子さまの設定」から同意できます。',
    stillsNotAllowed:
      '「静止画を共有に含める」に同意していないため、静止画は送れません。設定でオンにするか、静止画を外して送ってください。',
    receiveOff: s13.errors.receiveOff,
    toSettings: '設定を開く',
    loadFailed: '同意の設定を読み込めませんでした。ネットにつながっているときに、もう一度開いてください。',
    revokedShares: '{count}件の共有を取り消しました。コーチからも見えなくなりました。',
  },
} as const;

// ───────────────────────────── ログイン・会員一覧・注意事項 ─────────────────────────────

/** コーチの「会員」タブ */
export const members = {
  title: '会員',
  unavailable: '会員の一覧を読み込めませんでした。通信できるときに、もう一度お試しください。',
} as const;

/** スタッフ（コーチ）のメールログイン画面 */
export const staffLogin = {
  title: 'スタッフのログイン',
} as const;

/**
 * 担当クラスのないスタッフ（/me の user.canCoach: false、サーバーの 403 not_coach）。
 * 送付・コメント・書き込みのボタンの代わりに出す。missing.ts の notCoach はこれを参照する（キー share/comment は以前のまま）。
 */
export const notCoach = {
  share:
    '会員への送付は、担当クラスを持つコーチとオーナーだけができます。担当クラスが付くと送れるようになります。',
  comment:
    'コメントや画面への書き込みは、担当クラスを持つコーチとオーナーだけができます。担当クラスが付くと書けるようになります。',
} as const;

/**
 * 保護者のアカウントで、お子さまの分（subject.kind: 'child'）の解析を共有しようとしたが、
 * その子が /me の children にいないとき（CEO決定 S8：18歳以上は保護者がひも付いていても本人の扱い）。
 * 共有の画面（S13）で、送るボタンの代わりに出す。missing.ts の childNotLinked はこれを参照する（キー share は以前のまま）。
 * 差し込みなし。年齢をアプリが言い切らないよう「18歳以上の方は」の一般的な言い方にし、心当たりがない場合の問い合わせ先を添える。
 */
export const childNotLinked = {
  share:
    'この方の解析は、保護者の方のアカウントからは共有できません。18歳以上の方は、保護者の方とひも付いていてもご本人として扱うため、共有はご本人のアカウントから行います。動画をご本人のスマホに移して解析し、ご本人のアカウントから共有してください。お心当たりがないときは、受付にお問い合わせください。',
} as const;

/** LINE ログインから戻ってきたときの画面 */
export const auth = {
  exchanging: 'ログインしています…',
  failed: 'ログインできませんでした。もう一度お試しください。',
  /** 接続先（EXPO_PUBLIC_COURTBASE_URL）が無いビルド。利用者向けの文にし、環境変数名は出さない */
  notConfigured:
    'このアプリはスクールのサーバーにつながる設定になっていないため、ログインできません。ログインしなくても、スマホの中での解析は使えます。',
} as const;

/** 設定 → 注意事項・ライセンスの画面 */
export const legal = {
  title: '注意事項',
} as const;

/** ライセンス表記（1行1件）。同梱するライブラリを足したら開発部が追記する */
export const licenses: readonly string[] = [
  'MediaPipe（Google）— Apache License 2.0',
  'React Native・Expo — MIT License',
  'react-native-svg — MIT License',
];

/**
 * OS の権限の説明文。
 * - ios.*：app.json の expo.ios.infoPlist（または expo-image-picker 等のプラグイン設定）に開発部が転記する。キー名は Info.plist のまま。
 *   使わない権限のキーは転記しない（例：写真への保存をしないなら NSPhotoLibraryAddUsageDescription は不要）。
 * - iOS の通知と Android の権限（写真・動画、カメラ、通知）は OS の画面に説明文を出せないため、
 *   OS の画面の直前にアプリ内で prePrompt.* を出す（Android は拒否後の再表示＝shouldShowRequestPermissionRationale にも使う）。
 * - photoLibrary / camera / notifications は prePrompt の本文と同じ（旧キー。互換のため残す）。
 */
export const permissions = {
  photoLibrary: 'スイングの動画を選んで、このスマホの中で骨格を推定するために使います。動画がアプリの外に送られることはありません。',
  camera: 'スイングを撮影するために使います。撮った動画はこのスマホの中で解析します。',
  notifications: '解析が終わったときや、コーチ・会員からの返信をお知らせするために使います。',
  ios: {
    NSPhotoLibraryUsageDescription:
      'スイングの動画を選んで、このスマホの中で骨格を推定するために使います。動画がアプリの外に送られることはありません。',
    NSCameraUsageDescription:
      'アプリからスイングを撮影するために使います。撮った動画はこのスマホの中で解析し、アプリの外には送りません。',
    NSMicrophoneUsageDescription:
      'アプリからスイングを動画で撮影するときに使います。音声は解析に使わず、コーチに共有するときも送りません。',
    NSPhotoLibraryAddUsageDescription:
      'アプリで撮影したスイングの動画を、写真アプリに保存するために使います。',
  },
  prePrompt: {
    photoLibrary: {
      title: '動画を選ぶために、写真へのアクセスを許可してください',
      body: 'スイングの動画を選んで、このスマホの中で骨格を推定するために使います。動画がアプリの外に送られることはありません。',
    },
    camera: {
      title: '撮影のために、カメラを許可してください',
      body: 'アプリからスイングを撮影するために使います。撮った動画はこのスマホの中で解析し、アプリの外には送りません。',
    },
    notifications: {
      title: 'お知らせを受け取りますか？',
      body: '解析が終わったときや、コーチ・会員からの返信をお知らせするために使います。お知らせには、判定や数値は載せません。',
    },
    allow: '許可する',
    later: 'あとで',
  },
  /** 拒否されたあとに機能を使おうとしたとき */
  denied: {
    photoLibrary: '写真へのアクセスが許可されていません。設定アプリから SwingLab の写真へのアクセスを許可してください。',
    camera: 'カメラが許可されていません。設定アプリから SwingLab のカメラを許可するか、カメラアプリで撮ってから動画を選んでください。',
    notifications: '通知がオフになっています。お知らせを受け取るには、設定アプリから SwingLab の通知をオンにしてください。',
    openSettings: '設定を開く',
  },
} as const;

// ───────────────────────────── ストア掲載文 ─────────────────────────────

/**
 * ストア掲載文。カテゴリは「スポーツ」（メディカルにしない）。
 * 使わない言葉：診断（否定文以外）・治療・予防・改善（体の）・怪我を防ぐ・安全・医師監修・リスク判定。
 */
export const store = {
  nameCandidates: [
    'SwingLab テニスのフォーム確認',
    'SwingLab - スイング動画でフォームチェック',
    'SwingLab for 48K',
  ],
  appStore: {
    name: 'SwingLab テニスのフォーム確認', // 30文字以内
    subtitle: 'スマホ動画で体の使い方をチェック', // 30文字以内
    promotionalText: 'スマホで撮ったスイングから骨格を推定し、体に負担がかかりやすい動きの傾向と、脚から腕への力のつながりを確かめられます。',
    keywords: 'テニス,フォーム,スイング,サーブ,フォアハンド,バックハンド,動画,骨格,コーチ,スクール,運動連鎖',
    category: 'スポーツ',
  },
  googlePlay: {
    title: 'SwingLab テニスのフォーム確認', // 30文字以内
    shortDescription: 'スマホで撮ったテニスのスイングを骨格で確認。体の使い方の傾向をコーチと一緒にチェック。', // 80文字以内
    category: 'スポーツ',
  },
  /** App Store・Google Play 共通の説明文 */
  description: [
    'SwingLab は、スマホで撮ったテニスのスイング動画から骨格を推定し、フォームの動きを確かめるアプリです。',
    '',
    '■ できること',
    '・サーブ、フォアハンド、片手／両手バックハンドに対応',
    '・研究で、肩・肘・手首・腰に負担がかかりやすいと報告されている動きの傾向を確認',
    '・脚 → 腰 → 胸 → 腕の順に動きが伝わっているか（運動連鎖）を確認',
    '・骨格つきのコマ送りで、気になる場面にすぐ移動',
    '・それぞれの項目に、参考にした研究の出典と、練習のヒントを表示',
    '・同じ撮り方の過去の動画と並べて比較',
    '',
    '■ 動画はスマホの外に出ません',
    '解析はすべてスマホの中で行います。動画や音声がアプリの外に送られることはありません。',
    '',
    '■ 48Kテニススクールの会員の方へ',
    '会員ログインすると、解析結果（骨格・数値・選んだ静止画）をコーチに共有し、コーチの書き込みやコメントでやりとりできます。ジュニア会員は保護者の方のアカウントからご利用いただけます。',
    'ログインしなくても、スマホの中での解析と結果の確認はご利用いただけます。',
    '',
    '■ ご注意',
    '・本アプリはフォームの確認のためのもので、医療機器ではありません。怪我や病気の診断・治療を目的としたものではありません。',
    '・痛みや違和感があるときは、医療機関に相談してください。',
    '・結果はスマホ1台の動画からの推定値です。撮影方向や明るさ、服装によって値が変わります。',
    '・アプリの目安値は、研究を参考にアプリが置いた暫定の値で、研究の数値そのものではありません。',
    '・足首のねんざなど、急な怪我はアプリの対象外です。',
    '・18歳未満の方は、保護者の方の同意を得てからご利用ください。',
  ].join('\n'),
  /** スクリーンショットに重ねる短い見出し */
  screenshotCaptions: [
    'スイング1回分を、スマホの中で解析',
    '体に負担がかかりやすい動きの傾向をチェック',
    '脚から腕への力のつながりを確認',
    '骨格つきのコマ送りで、場面にすぐ移動',
    'コーチと同じ画面で相談（48K会員）',
  ],
  whatsNew: '最初のバージョンです。サーブ・フォアハンド・バックハンドの動画を解析できます。',
} as const;

// ───────────────────────────── ラリー分析（S20〜S28） ─────────────────────────────

/**
 * ラリー分析の文言（docs/rally-spec.md S20〜S28、brief.md「CEOの決定（新機能「ラリー分析」）」、docs/rally-evidence.md）。
 * 約束（スイング解析の約束に加えて）
 * - ラリー分析は「練習の見える化」。良い・悪いの判定、点数、他人との比較・ランキング・自己ベストの演出をしない。
 * - 球速は必ず「推定」と「約」を付ける（speed.value を使う）。km/h は1単位、小数なし。レーダー（スピードガン）の値に直さない。
 * - 打球数に「打ちすぎ」「多すぎ」「危険」など、判定・上限・目安を付けない。
 * - イン・アウトを言わない（「アウト」と書かない。「コートの外に落ちたようです」）。
 * - 深い球の 4m は「アプリの定義」と書く（研究上の標準はない）。
 * 理由コードの型は開発部の rally/types.ts（作業中）に依存させず、ここで文字列の union として持つ。
 * 開発部のコード（ShotNullReason・CourtFailReason）と企画部の仕様の reason の両方を入れてある。足りないコードがあればライティング部に連絡を。
 */

/** 球ごとの値が出せなかった理由（S25 の札・説明）。rally-spec §6.2 の missing[].reason ＋ 開発部の ShotNullReason */
export type RallyMissingReason =
  // 企画部 rally-spec §6.2
  | 'bounce_not_seen'
  | 'out_of_frame'
  | 'hit_unclear'
  | 'volley'
  | 'camera_moved'
  | 'low_confidence'
  | 'flight_too_short'
  | 'type_unclear'
  | 'center_hit'
  // 開発部 rally/types.ts の ShotNullReason（2026-12-17 時点）
  | 'no_court'
  | 'no_bounce'
  | 'few_track_points'
  | 'uncertain_hit'
  | 'uncertain_bounce'
  | 'out_of_range'
  | 'no_pose'
  | 'far_player'
  | 'serve'
  // コースが出せない（相手コートに届かなかった）。球速では「受ける側のコートに落ちなかった」
  | 'net'
  // 開発部 品質チェック第1回の対応：打った球をうまく見分けられなかったラリー
  | 'rally_unreliable';

/** コートの自動検出に失敗した理由（開発部 rally/types.ts の CourtFailReason、2026-12-17 時点） */
export type RallyCourtFailReason =
  | 'too_few_line_pixels'
  | 'too_few_lines'
  | 'no_model_fit'
  | 'low_confidence'
  | 'unstable'
  | 'invalid_corners';

export type RallyCourse = 'cross' | 'straight' | 'center';
export type RallyHitter = 'self' | 'opponent';

export const rally = {
  /** 機能の名前 */
  name: 'ラリー分析',
  /** 値が出せないときの記号（参考映像と同じ）。説明は dashHelp */
  dash: '—',
  dashHelp:
    '「—」は、その球の値を確かに出せなかったしるしです。間違った数字を出さないように、ボールやバウンドがはっきり見えなかった球は「—」にしています。理由は「球ごと」の画面で見られます。',
  /** 空欄（コース・ショットの種類）の説明 */
  blankHelp: '空欄は、その球のコースやショットの種類を判定できなかったしるしです。理由は「球ごと」の画面で見られます。',

  // ───── 入口の2択（S02 の「＋新しく解析」・下部タブ「解析する」） ─────
  entry: {
    heading: '何を見ますか',
    swing: {
      title: 'スイング解析',
      body: '1回のスイングのフォーム（体の使い方）を見ます。',
      fits: '向いている動画：真横・真後ろから、打つ人の全身を大きく撮ったもの',
    },
    rally: {
      title: 'ラリー分析',
      body: 'ラリーの球の速さ・コース・深さを見ます。',
      fits: '向いている動画：コートの後ろの高い所から、コート全体を固定して撮ったもの',
    },
  },

  /** スタッフの「解析する」タブに並べる、ラリー分析の記録の見出し（スタッフはホームの一覧が無いため。開発部が仮に置いた文言） */
  records: 'ラリー分析の記録',

  // ───── ホーム（S02）の一覧 ─────
  home: {
    tag: 'ラリー',
    filter: 'ラリー',
    /** 一覧の1行。{deep}/{of} は深い球の数と分母。分母が0なら rowNoDeep */
    row: '自分の打球 {shots}球・深い球 {deep}/{of}球',
    rowNoDeep: '自分の打球 {shots}球・深い球 —',
  },

  // ───── 呼び名 ─────
  /** ショットの種類（自分の打球）。値は stroke とそろえる */
  shotType: {
    serve: 'サーブ',
    forehand: 'フォア',
    backhand_one: '片手バック',
    backhand_two: '両手バック',
  } as Record<Stroke, string>,
  /** リターン。種類も分かるとき returnWith（{stroke} は shotType） */
  returnOnly: 'リターン',
  returnWith: 'リターン（{stroke}）',
  /** 種類が空欄の球をまとめに数えるときの呼び名 */
  shotTypeOther: 'その他',
  hitter: { self: '自分', opponent: '相手' } as Record<RallyHitter, string>,
  course: { cross: 'クロス', straight: 'ストレート', center: 'センター' } as Record<RallyCourse, string>,
  courseHelp:
    'コースは、相手コートの幅を3つに分けて決めています。真ん中に落ちたら「センター」。左右に落ちたときは、打った位置と同じ側なら「ストレート」、反対側なら「クロス」です。サーブのコースは出していません。',
  deepTag: '深い',

  // ───── 推定の球速 ─────
  speed: {
    /** 「推定」の札。タップで help を出す */
    badge: '推定',
    label: '推定球速',
    /** 必ずこの形で出す。{kmh} は整数 */
    value: '約{kmh}km/h',
    /** 読み上げ用 */
    a11y: '推定、約{kmh}キロメートル毎時',
    /** HUD・まとめの下に添える一行 */
    short: '球速は動画から計算した推定値です。打った直後の速さより小さく出ます。',
    help: {
      title: '球速の出し方',
      body: [
        'ここに出る球速は、動画から計算した「推定」の値です。',
        '打った位置（打った人の足元）から、最初にバウンドした位置までの地面の上の距離を、打ってからバウンドするまでの時間で割った「平均の速さ」です。',
        'ボールは空気でだんだん遅くなるため、打った直後の速さより小さく出ます。スピードガン（レーダー）は打った直後の速さを測るので、スピードガンの値より1〜2割ほど小さくなると見込まれます（アプリの計算による見込みで、測って確かめた値ではありません）。アプリはスピードガンの値に直して表示はしていません。',
        'スマホ1台の動画から計算しているため、カメラの位置や明るさ、コマ数（fps）で1割ほど変わることがあります。数字は「だいたいの速さ」の目安として、同じ撮り方の動画どうしで見比べてください。',
        'ボールやバウンドがはっきり見えなかった球、打ってからバウンドまでの時間を確かめきれなかった球は「—」にしています。',
      ],
    },
    /** 打ってからバウンドまでの時間（{sec} は小数2桁） */
    flight: '打ってから最初のバウンドまで {sec}秒',
    flightShort: 'バウンドまで {sec}秒',
  },

  // ───── 深い球 ─────
  deep: {
    label: '深い球',
    /** 「2/3球」の形。まとめでは withPercent */
    value: '{count}/{of}球',
    withPercent: '{count}/{of}球（{percent}%）',
    zone: 'ベースラインから4m以内',
    help: {
      title: '「深い球」とは',
      body: [
        '相手コートのベースラインから4m以内に落ちた球を「深い球」としています。4mは片側のコートの約3分の1の長さです。',
        'これはアプリが決めた区切りで、研究で決まった基準ではありません。',
        'ベースラインのすぐ外に落ちた球も、深い球に数えています。アプリはイン・アウトの判定はしません。',
        '割合は、相手コートに落ちて着地点が分かった自分の打球で数えています。サーブ、着地点が分からなかった球、ネットにかかった球、コートの外に落ちたようにみえた球は数えていません。',
        '4mの線の近く（前後50cmくらい）に落ちた球は、動画の誤差で深い・深くないが入れ替わることがあります。',
      ],
    },
    noDenominator: '着地点が分かった球がありません',
  },

  // ───── S20 ラリーの撮影ガイド ─────
  s20: {
    title: 'ラリーの撮り方',
    lead: '撮った動画を選ぶだけで、コートやボールを自動で見つけて分析します。うまく分析できるかは、ほとんど撮り方で決まります。',
    placeHeading: 'スマホを置く場所',
    place: '片方のベースラインの後ろ、コートの真ん中あたりの、できるだけ高い位置（フェンスの上のほうなど）にスマホを固定します。高いほど、奥のコートの着地点が正確になります。',
    goodExample: '奥のベースラインまで入っている',
    badExamples: {
      cut: 'コートが切れている',
      onlyNear: 'ネットより手前しか映っていない',
      side: '横から撮っている',
      handheld: '手で持って撮っている',
      tilted: 'スマホが傾いている',
    },
    checklistHeading: '撮る前のチェック',
    checklist: [
      { key: 'wholeCourt', text: '手前の線すべて・ネット・奥のベースラインが画面に入っている' },
      { key: 'fixed', text: '三脚やフェンス用のクリップでスマホを固定している（撮っている間は触らない）' },
      { key: 'high', text: 'ベースラインの後ろの、できるだけ高い位置から撮っている' },
      { key: 'level', text: 'スマホを傾けず、水平に構えている' },
      { key: 'landscape', text: '横向き（横長）で撮っている' },
      { key: 'fps', text: '60コマ/秒（60fps）で撮っている（30コマ/秒でも分析できます）' },
      { key: 'noZoom', text: 'ズームしていない' },
      { key: 'light', text: '明るい場所で撮っている（夜は照明の下で、暗い所がないか確かめる）' },
      { key: 'onePlayer', text: '手前のコートでプレーするのは1人だけ' },
    ] as readonly { key: string; text: string }[],
    dontTouch: '撮影中は画面に触れないでください。スマホが動くと、コートの位置がずれてしまいます。',
    fpsWhy: '60コマ/秒をおすすめする理由：速い球は、30コマ/秒だと打った瞬間やバウンドの瞬間がコマとコマの間に入ってしまい、球速が「—」になりやすくなります。',
    otherPeople: '相手の方やほかの人が映ります。撮影することを、相手の方に伝えてから撮りましょう（お子さまの場合は保護者の方に）。',
    safe: 'ボールが当たらない位置に置いてください。',
    canHeading: '分かること',
    can: [
      '打った球の順番と数',
      '手前の人のショットの種類（サーブ・フォア・バック・リターン）',
      'だいたいの球速（推定）',
      '着地点・深さ・コース',
    ],
    cannotHeading: '分からないこと',
    cannot: [
      'ボールの回転',
      'イン・アウトの判定（アプリは判定しません）',
      '奥の人のショットの種類（サーブかどうかだけ分かります）',
      'ダブルス（手前に2人いる場合）',
    ],
    fpsSettingHeading: '60コマ/秒の設定のしかた',
    fpsSetting: {
      iphone: 'iPhone：設定アプリ →「カメラ」→「ビデオ撮影」で「60 fps」のついたものを選びます。カメラの画面の右上に「60」と出ていれば、60コマ/秒で撮れます。',
      android: 'Android：カメラアプリの動画モードで、設定（歯車のマーク）から「60fps」を選びます。機種によって場所や名前が違います。',
    },
    openCamera: 'カメラを開く',
    pickVideo: '撮った動画を選ぶ',
    dontShowAgain: '次から表示しない',
    noCamera: 'このスマホではアプリからカメラを開けません。カメラアプリで撮ってから、動画を選んでください。',
  },

  // ───── S21 ラリー動画を選ぶ ─────
  s21: {
    title: 'ラリー動画を選ぶ',
    pick: '動画を選ぶ',
    whoHeading: '誰のラリーですか',
    whoSelf: '自分',
    coachPickMember: '会員を選ぶ',
    coachNoMember: '会員を選ばない（その場で見るだけ）',
    handHeading: '利き手',
    nearPlayer: '手前（カメラ側）でプレーしている人を分析します。',
    rangeHeading: '分析する範囲',
    rangeAll: '動画全体',
    rangeHint: '長い動画は、つまみを動かして範囲をしぼれます。',
    info: '長さ {duration}・{fps}コマ/秒',
    analyze: '分析する',
    errors: {
      tooLowFps: 'コマ数が少ない（{fps}コマ/秒）ため、分析できません。60コマ/秒で撮ってください。',
      tooLong: '分析できるのは{max}分までです。範囲をしぼってください。',
      portrait: '縦向きの動画です。このまま分析できますが、横向きで撮るとコート全体が入りやすくなります。',
    },
  },

  // ───── S22 ラリー解析中 ─────
  s22: {
    title: 'ラリーを分析しています',
    steps: {
      court: 'コートを探しています',
      track: '人とボールを追っています　{done} / {total}コマ',
      events: '打った瞬間とバウンドを探しています',
      numbers: '球速やコースを計算しています',
    },
    courtFound: 'コートが見つかりました',
    courtWrong: '線がずれている',
    remaining: 'あと{min}分ほど',
    offlineNote: '分析はこのスマホの中だけで行っています。動画はスマホの外に送りません。',
    backgroundNote: 'ほかの画面に移っても、分析は続きます。終わったらお知らせします。',
    cancel: '中止',
    cancelConfirmTitle: '分析を中止しますか？',
    cancelConfirmBody: '途中までの結果は残りません。',
    cancelConfirmOk: '中止する',
    cancelConfirmKeep: '続ける',
    doneNotification: 'ラリーの分析が終わりました。',
    pickPerson: '分析する人（手前のコートの人）をタップしてください。',
    pickPersonNote: '手前のコートに2人以上映っています。選んだ人の打球を数えます。',
    /** 結果にも出す（S24・S26 の解析の条件） */
    cameraMovedExcluded: 'カメラが動いた区間（{start}〜{end}）は、コートの位置がずれるため除いて分析しました。',
    /** 失敗・撮り直し。title と body と、次の行動（action） */
    errors: {
      courtNotFound: {
        title: 'コートを自動で見つけられませんでした',
        body: 'コートの四隅をタップして教えていただくと、続きを分析できます。',
        action: '四隅をタップする',
      },
      farBaselineMissing: {
        title: '奥のベースラインが映っていません',
        body: '奥のベースラインまで画面に入るように、もう少し高い位置か、後ろから撮りましょう。',
        action: '撮り方を見る',
      },
      noNearPlayer: {
        title: '手前のコートに人が見つかりませんでした',
        body: '手前のコートに1人だけが映る動画で分析できます。',
        action: '撮り方を見る',
      },
      doubles: {
        title: 'ダブルスには対応していません',
        body: '手前のコートに2人いる動画は分析できません。手前のコートでプレーするのが1人の動画で試してください。',
        action: '撮り方を見る',
      },
      cameraMovedTooMuch: {
        title: 'カメラが動いていました',
        body: 'カメラが動いた時間が長く、コートの位置を合わせられませんでした。三脚やフェンス用のクリップで固定し、撮っている間は触らずに撮りましょう。',
        action: '撮り方を見る',
      },
      ballNotTracked: {
        title: 'ボールをほとんど追えませんでした',
        body: '暗い、またはボールが小さく映っているようです。明るい場所で、もう少し高い位置（または近い位置）から撮りましょう。60コマ/秒で撮ると追いやすくなります。',
        action: '撮り方を見る',
      },
      noRally: {
        title: 'ラリーが見つかりませんでした',
        body: '打った球を見つけられませんでした。ラリーをしている場面が入っているか、コート全体が映っているかを確かめてください。',
        action: '撮り方を見る',
      },
      looksLikeSwing: {
        title: 'スイング解析向けの動画かもしれません',
        body: 'コートが見つからず、人が大きく映っています。1回のスイングのフォームを見るなら、スイング解析をお使いください。',
        action: 'スイング解析に切り替える',
        stay: '撮り方を見る',
      },
      deviceLimit: {
        title: 'このスマホでは分析できませんでした',
        body: '範囲を短く（1分くらいに）しぼって、もう一度お試しください。',
        action: '範囲をしぼる',
      },
      failed: {
        title: '分析できませんでした',
        body: 'もう一度お試しください。続けて失敗するときは、撮り方を見直してみてください。',
        action: 'もう一度試す',
      },
    },
    /** 開発部のコートの失敗理由ごとの補足（errors.courtNotFound の body の下に1行）。 */
    courtFailHint: {
      too_few_line_pixels: 'コートの白線がはっきり映っていないようです（暗い・コートが小さく映っているなど）。',
      too_few_lines: 'コートの線が少ししか映っていないようです。',
      no_model_fit: 'コートの線の形を見分けられませんでした。',
      low_confidence: 'コートの線との合い方が十分ではありませんでした。',
      unstable: 'カメラが動いているようです。',
      invalid_corners: '四隅の位置がコートの形になっていません。順番を確かめてください。',
    } as Record<RallyCourtFailReason, string>,
  },

  // ───── S23 コートの四隅をタップ（予備の手段） ─────
  s23: {
    title: 'コートの四隅を合わせる',
    lead: 'コートを自動で見つけられませんでした。シングルスのコートの四隅を、番号の順にタップしてください。',
    corners: ['手前の左の角', '手前の右の角', '奥の右の角', '奥の左の角'] as readonly string[],
    /** 各角の状態の札 */
    stepNext: '次にタップ',
    stepDone: '合わせ済み',
    remaining: 'あと{count}か所',
    dragHint: '点は指でずらして合わせられます。指の下は拡大して表示します。',
    doubles: 'ダブルスの線しか見えないときは',
    doublesSwitch: 'ダブルスの四隅でタップする',
    singlesSwitch: 'シングルスの四隅でタップする',
    confirmLead: '線がコートに重なっているか確かめてください。',
    confirm: 'この線で分析する',
    undo: '1つ戻す',
    redo: 'やり直す',
    pickFrame: '別のコマを選ぶ',
    toGuide: 'うまく合わないときは撮り方を見る',
    resumeNote: '続きから分析します（最初からやり直しはしません）。',
    errors: {
      badShape: '四隅の順番を確かめてください（手前の左 → 手前の右 → 奥の右 → 奥の左）。',
      farOutOfFrame: '奥のベースラインが映っていないため、分析できません。奥のベースラインまで入るように撮り直しましょう。',
    },
    /** 結果（S24・S26 の解析の条件）に出す */
    manualTag: 'コートは手で指定',
  },

  // ───── S24 再生＋HUD ─────
  s24: {
    tabs: { play: '再生', list: '球ごと', summary: 'まとめ' },
    /** 上の帯 */
    shotNo: '{n}球目',
    shotNoHelp: '「何球目」は、手前（カメラ側）の人が打った球だけを数えた番号です。相手の打った球は数えていません。',
    typeLabel: 'ショット',
    courseLabel: 'コース',
    /** 再生位置より前に自分の打球がないとき */
    beforeFirst: '—',
    /** 画面中の相手の札。{type} は「サーブ」のときだけ入る（それ以外は opponent だけ） */
    opponent: '相手',
    opponentWithType: '相手（{type}）',
    /** 下の帯 */
    deepLabel: '深い球',
    recentLabel: '直近5球の推定球速',
    recentHelp: '自分の打った球の、新しい5球です。左が古い球、右が新しい球です。「—」は球速を出せなかった球です。',
    landingLabel: '着地点',
    landingLegend: { current: '今の球', previous: 'これまでの球', deepZone: '深い球のゾーン（ベースラインから4m以内）' },
    /** 表示の切り替え */
    display: { all: 'すべて表示', topOnly: '上の帯だけ', videoOnly: '動画だけ' },
    /** 操作 */
    prev: '前の球',
    next: '次の球',
    jumpScope: { self: '自分の球だけ', all: '相手の球も' },
    speedRate: '{rate}倍速',
    frameStep: '1コマ送る',
    frameBack: '1コマ戻す',
    play: '再生',
    pause: '一時停止',
    seeForm: 'この1球のフォームを見る',
    saveStill: '静止画を残す',
    stillSaved: '静止画を残しました（共有のときに選べます）',
    stillMax: '静止画は{max}枚まで残せます。',
    landscapeHint: '横向きにすると大きく表示できます。',
    /** 横向きの全画面で開くボタン */
    landscape: '横向きで見る',
    /** 途中で撮る位置が変わった（カット・編集した動画）。{at} は時刻（0:12、複数は「、」でつなぐ） */
    cutNote: '途中で撮る位置が変わったところ（{at}）があるため、その前と後でラリーを分けて数えています。',
    videoMissing: '動画がスマホから見つからないため、再生できません。「球ごと」と「まとめ」、着地点の図は見られます。',
    /** 読み上げ（上の帯） */
    a11yTop: '{n}球目、{type}、{speed}、{course}',
    a11yNoValue: '値なし',
  },

  // ───── S25 球ごとのリスト ─────
  s25: {
    title: '球ごと',
    filter: { self: '自分だけ', all: 'すべて' },
    filterType: 'ショットの種類で絞り込む',
    rallyLabel: 'ラリー{rally}',
    orderInRally: 'ラリーの{order}本目',
    columns: {
      shotNo: '何球目',
      hitter: '打った人',
      time: '時刻',
      type: 'ショット',
      speed: '推定球速',
      flight: 'バウンドまで',
      course: 'コース',
      landing: '着地点',
      deep: '深い球',
    },
    outsideCourt: 'コートの外に落ちたようです',
    /** 球の一覧の区切り（ここから撮る位置が変わった）。{at} は時刻 */
    cutDivider: 'ここから撮る位置が変わりました（{at}）',
    tapHint: 'タップでその場面へ',
    longPressHint: '長押しで「この1球のフォームを見る」',
    showAll: '{count}球すべて表示',
    empty: 'この条件の球はありません。',
    /** 「—」・空欄の理由の見出し */
    reasonHeading: '出せなかった理由',
  },

  /** 「—」・空欄の理由（S25 の理由の札をタップしたとき）。どの値（球速・コース・種類・深い球）にも使える文 */
  missingReasonText: {
    bounce_not_seen: 'ボールが最初にバウンドした所が見えませんでした。',
    out_of_frame: 'ボールが画面の外に出ました。',
    hit_unclear: '打った瞬間がはっきりしませんでした。',
    volley: 'バウンドする前に打ち返された（ボレー）ため、着地点がありません。',
    camera_moved: 'カメラが動いた区間のため、コートの位置が合いませんでした。',
    low_confidence: 'ボールの見え方が十分でなかったため、間違った値を出さないようにしました。',
    flight_too_short:
      '打ってからバウンドまでの時間が短く、動画のコマの間隔では時間を確かめきれませんでした。60コマ/秒で撮ると出やすくなります。',
    type_unclear: '体の形がはっきり映っていなかったため、ショットの種類を判定できませんでした。',
    center_hit: 'コートの真ん中あたりから打った球のため、クロスかストレートかを決められませんでした。',
    no_court: 'コートの位置が分からなかったため、出せませんでした。',
    no_bounce: 'ボールが最初にバウンドした所が見つかりませんでした。',
    few_track_points: 'ボールを追えたコマが少なかったため、出せませんでした。',
    uncertain_hit: '打った位置がはっきりしませんでした。',
    uncertain_bounce: 'バウンドした位置がはっきりしませんでした。',
    out_of_range: '計算した値がふつうの範囲を外れたため、見え方の誤りと考えて出していません。',
    no_pose: '打った人の体の形が映っていなかったため、判定できませんでした。',
    far_player: '奥の人は小さく映るため、サーブ以外のショットの種類は出していません。',
    serve: 'サーブは、深い球やコースの数に入れていません。',
    net: '最初のバウンドが相手コートに落ちていないため、出していません（打った瞬間とバウンドを取り違えたおそれがあります）。',
    rally_unreliable: 'このラリーは、打った球をうまく見分けられなかったため、着地点だけを参考に表示しています。',
  } as Record<RallyMissingReason, string>,

  /** 理由の短い札（S25 の行） */
  missingReasonShort: {
    bounce_not_seen: 'バウンドが見えず',
    out_of_frame: '画面の外',
    hit_unclear: '打った瞬間が不明',
    volley: 'ボレー',
    camera_moved: 'カメラが動いた',
    low_confidence: '見え方が不十分',
    flight_too_short: '時間を確かめきれず',
    type_unclear: '種類を判定できず',
    center_hit: '真ん中から',
    no_court: 'コートが不明',
    no_bounce: 'バウンドが見えず',
    few_track_points: '追えたコマが少ない',
    uncertain_hit: '打った位置が不明',
    uncertain_bounce: 'バウンド位置が不明',
    out_of_range: '値が範囲外',
    no_pose: '体が映らず',
    far_player: '奥の人',
    serve: 'サーブ',
    net: '相手コートに届かず',
    rally_unreliable: '見分けられないラリー',
  } as Record<RallyMissingReason, string>,

  // ───── S26 まとめ ─────
  s26: {
    title: 'まとめ',
    shots: {
      label: '自分の打った球',
      value: '{count}球',
      byType: 'ショットごと',
      sub: 'ラリー {rallies}本・いちばん長いラリー {longest}球',
      opponent: '相手の打った球 {count}球',
    },
    /** 打球数に添える一言（判定・上限・目安は付けない） */
    shotsNote:
      '打った球の数は、練習の量をふり返る材料の一つです。同じような練習の日どうしで見比べてみましょう。体に痛みがあるときは練習を休み、医療機関に相談してください。',
    speed: {
      avgLabel: '推定の平均球速',
      maxLabel: '推定の最大球速',
      measured: '{total}球中{measured}球から計算',
      tooFew: '球速を出せた球が少ないため、平均は出していません。',
      maxShot: '{n}球目',
      opponentServe: '相手のサーブ（推定の平均）',
    },
    deep: { label: '深い球', zone: 'ベースラインから4m以内（アプリの定義）' },
    course: { label: 'コース', blank: '判定できず', blankNote: 'コースを判定できなかった球は「判定できず」に数えています。' },
    landing: {
      title: '着地点（相手コート）',
      legend: '着地点（1球ずつ）',
      deepZone: '深い球のゾーン',
      missing: 'バウンドが見つからなかった球（{count}球）は点を出していません。',
      tapHint: '点をタップすると、その球の場面へ移ります。',
    },
    conditions: {
      heading: '分析の条件',
      date: '撮影日 {date}',
      fps: '{fps}コマ/秒',
      courtAuto: 'コートは自動で検出',
      courtManual: 'コートは手で指定',
      /** カメラが動いた動画で、コートの位置を追いかけて分析したとき（S24 の札にも使う。courtAuto と並ぶ短い形） */
      cameraFollowed: 'コートはカメラの動きに合わせて追跡',
      /** 撮る位置が変わった（カット）。{count} は回数、{at} は時刻 */
      cuts: '撮る位置が変わったところ {count}か所（{at}）。その前と後は、別のラリーとして数えています。',
      engine: '分析の版 {version}',
    },
    /** 固定の注意（画面の下） */
    notes: [
      '球速・コース・着地点は、スマホ1台の動画からの推定です。カメラの位置や明るさで変わります。値を確かに出せなかった球は「—」にしています。',
      'この記録は練習のふり返り用です。良い・悪いを決めるものではありません。',
      disclaimers.summary,
    ] as readonly string[],
    share: 'コーチに共有',
    shareCoach: '会員に送る',
  },

  // ───── 打った球をうまく見分けられなかったラリー（開発部 品質チェック第1回の対応・CEO 決定） ─────
  /** ライティング部へ：開発部が仮に置いた文言。文体の確認をお願いします */
  quality: {
    /** 着地点に添える札 */
    tag: '参考',
    /** S24 の動画の上・S25 のラリーの見出しの下に出す */
    rallyNote: 'このラリーは、打った球をうまく見分けられませんでした。何球目・打った球の数・推定球速は出さず、着地点だけを参考として表示しています。',
    /** HUD の上の帯（何球目の欄の下）に出す短い形 */
    hudShort: '参考：着地点のみ',
    /** S25 の行の見出し（種類・コースの代わり） */
    rowTitle: '参考（着地点のみ）',
    /** S26 まとめ：見分けられなかったラリーがあるとき。{count} はラリーの数 */
    summaryNote:
      '打った球をうまく見分けられなかったラリーが{count}本ありました。そのラリーの球は、打った球の数・推定球速・深い球・コースに入れていません（着地点だけを参考として表示しています）。',
    /** すべてのラリーが見分けられなかったとき（S24・S26・一覧） */
    allLow: {
      title: '打った球をうまく見分けられませんでした',
      body: '何球目・打った球の数・推定球速は出していません。着地点だけを参考として表示しています。',
    },
    /** 撮り方の案内（どの場面でも添える） */
    guideHint:
      '撮り方を変えると見分けやすくなります。コート全体が入る高い位置にスマホを固定し、明るい時間か照明の明るいコートで、60コマ/秒で撮ってみてください。',
    guideAction: '撮り方を見る',
    /** 着地点の図の見出し（参考の点だけのとき） */
    landingRef: '着地点（参考）',
    /** S02・S14 の一覧の1行 */
    homeRow: '打った球を見分けられず・着地点は参考',
    /** 着地点の数。{count} は球の数 */
    landingCount: '参考の着地点 {count}球',
  },

  /** 試験中の機能（CEO 決定：会員に出す前に、コーチ・スタッフだけで確かめる） */
  trial: {
    tag: '試験中',
    note: 'ラリー分析は、いまはコーチ・スタッフだけが使える試験中の機能です。数値は確かめている途中です。試験中は会員に送れません。指導に使うときは、どれも動画からの推定であることを添えてください。',
    /** 試験中に送付を止めているとき（S27） */
    sendOff: '試験中のため、いまはラリーの記録を送れません。',
    locked: {
      title: 'ラリー分析は準備中です',
      body: 'ラリー分析は、いまはコーチ・スタッフの方だけが試している機能です。使えるようになったら、アプリでお知らせします。',
    },
  },

  // ───── スイング解析への連携（S24・S25 → S05） ─────
  toSwing: {
    action: 'この1球のフォームを見る',
    s05Note: 'コート全体を撮った動画では、体が小さく映るため、測れない項目が増えます。フォームをしっかり見たいときは、真横・真後ろから全身を大きく撮った動画がおすすめです。',
    /** S07 に出す元のラリーへのつながり */
    fromRally: 'ラリー分析から（{date}のラリー {n}球目）',
    backToRally: 'ラリーのこの球に戻る',
    opponentNotAvailable: '相手の打った球は、フォームの解析には回せません。',
  },

  // ───── S27 共有 ─────
  s27: {
    titleMember: 'ラリーをコーチに共有',
    titleCoach: 'ラリーを会員に送る',
    whatHeading: '送るもの',
    items: {
      summary: 'まとめの数値（必須）',
      shots: '球ごとの記録（打った人・時刻・ショット・推定球速・コース・着地点。必須）',
      court: 'コートの形（着地点の図を描くため。必須）',
      stills: '静止画（任意）',
    },
    stillsDefaultOff: '静止画は、初めは送らない設定になっています。送りたいときだけ選んでください（最大{max}枚）。',
    stillsOthers: '静止画には、相手の方やほかの人が写っています。送る前に、写っている方の了承を得てください。',
    stillsChild: 'お子さまの静止画は、保護者の方が設定で「静止画を共有に含める」に同意しているときだけ選べます。',
    stillsNone: '静止画はまだありません。再生画面の「静止画を残す」で選べます。',
    /** 静止画に HUD を焼き込むことの説明 */
    stillsHud: '静止画には、その場面の表示（何球目・推定球速・ショット・コース）と、ボールの通った線・着地点の図も入ります。',
    noVideo: '動画と音声は送られません。体の骨格のデータも送りません。',
    message: 'ひとこと（任意）',
    messagePlaceholder: '例：深い球を意識して打ちました',
    send: '送る',
    sent: '送りました',
    juniorSelf: 'ラリーの共有は、おうちの方のアプリから行えます。',
  },

  // ───── S28 コーチ側（受け取った側） ─────
  s28: {
    /** S14 受信一覧の1行 */
    inboxTag: 'ラリー',
    inboxRow: '自分の打球 {shots}球・深い球 {deep}/{of}球・球速を出せた球 {measured}/{total}',
    summaryHeading: 'ラリーのまとめ',
    noVideo: '動画は共有されません。まとめ・球ごとの記録・着地点の図（と、送られていれば静止画）を表示しています。',
    landingReplay: '着地点を順に再生',
    landingReplayHelp: '打った順に、着地点を1つずつ表示します（時間の間隔は記録どおりです）。',
    commentOnShot: 'この球についてコメント',
    /** コメントに付く球のチップ（自分の打球） */
    shotChip: '{n}球目',
    /** 相手の打球のチップ */
    opponentChip: 'ラリー{rally}の{order}本目（相手）',
    noStills: '静止画は送られていません。',
    coachHint:
      '球速は動画からの推定値で、スピードガンの値より小さく出ます。ほかの会員と比べる材料にはせず、同じ人の練習のふり返りに使ってください。打った球の数について「多すぎ」などの判断や、医療的な判断（病名・治療・休む期間など）は書かず、痛みの相談には医療機関の受診をすすめてください。',
  },

  // ───── 通知 ─────
  /** LINE（会員・保護者へ）。数値・球速・画像・名前は載せない */
  line: {
    coachReplied: '【48Kテニススクール】\nコーチから、ラリーの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}',
    coachSent: '【48Kテニススクール】\nコーチから、ラリーの記録が届きました。\nSwingLab アプリで確認してください。\n{url}',
    coachRepliedChild: '【48Kテニススクール】\nコーチから、お子さまのラリーの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}',
    coachSentChild: '【48Kテニススクール】\nコーチから、お子さまのラリーの記録が届きました。\nSwingLab アプリで確認してください。\n{url}',
  },
  /** コーチへのプッシュ通知（数値は載せない） */
  push: {
    shared: '{member}さんからラリーの相談が届きました',
    analysisDone: 'ラリーの分析が終わりました',
  },
} as const;
