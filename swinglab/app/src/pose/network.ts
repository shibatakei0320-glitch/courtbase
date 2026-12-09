/**
 * 姿勢推定の WebView が開いてよい URL（ゲート3 D6）。解析は端末内で完結するので、同じフォルダの file: と
 * そこから作る blob: / data: / about:blank だけを許す。外への移動は止める（ブラウザにも渡さない）。
 */
const LOCAL_SCHEMES = /^(file|blob|data|about):/i;

export function isLocalPoseUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return LOCAL_SCHEMES.test(url.trim());
}
