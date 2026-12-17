/*
 * SwingLab の通知文（swinglab/app/src/copy/ja.ts の `line` / `push` / `openPage` と同じ文。
 * courtbase のビルドは swinglab/ を含めないため、ここに写している。文言を変えるときは両方を直す）
 * LINE には名前・判定・数値・部位・画像を載せない。
 */
export const line = {
  coachReplied: "【48Kテニススクール】\nコーチから、スイングの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}",
  coachSent: "【48Kテニススクール】\nコーチから、スイングの解析が届きました。\nSwingLab アプリで確認してください。\n{url}",
  coachRepliedChild: "【48Kテニススクール】\nコーチから、お子さまのスイングの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}",
  coachSentChild: "【48Kテニススクール】\nコーチから、お子さまのスイングの解析が届きました。\nSwingLab アプリで確認してください。\n{url}",
  // ラリー分析の共有（swinglab/app/src/copy/ja.ts の rally.line と同じ文）
  rallyCoachReplied: "【48Kテニススクール】\nコーチから、ラリーの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}",
  rallyCoachSent: "【48Kテニススクール】\nコーチから、ラリーの記録が届きました。\nSwingLab アプリで確認してください。\n{url}",
  rallyCoachRepliedChild: "【48Kテニススクール】\nコーチから、お子さまのラリーの相談に返信がありました。\nSwingLab アプリで確認してください。\n{url}",
  rallyCoachSentChild: "【48Kテニススクール】\nコーチから、お子さまのラリーの記録が届きました。\nSwingLab アプリで確認してください。\n{url}",
  morningDigest: "【48Kテニススクール】\nコーチから、SwingLab のお知らせが{count}件あります。\nSwingLab アプリで確認してください。\n{url}",
} as const;

/** コーチへのプッシュ通知（判定・数値は載せない） */
export const push = {
  shared: "{member}さんからスイングの相談が届きました",
  sharedRally: "{member}さんからラリーの相談が届きました",
  commented: "{member}さんからコメントが届きました",
  revoked: "{member}さんの共有が取り消されました",
} as const;

/** アプリを入れていない人がリンクを開いたときの案内ページ（内容は表示しない） */
export const openPage = {
  title: "SwingLab で開いてください",
  body: "このお知らせは SwingLab アプリで確認できます。アプリをお持ちでない方は、下のボタンから入れてください。",
  appStore: "App Store で見る",
  googlePlay: "Google Play で見る",
  openApp: "アプリで開く",
} as const;

export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));
