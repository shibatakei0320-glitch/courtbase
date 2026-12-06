// Metro の設定: 姿勢推定の同梱アセット（scripts/build-pose-assets.mjs が作る）をアセットとして扱う
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
for (const ext of ['wasm', 'task', 'jstxt']) {
  if (!config.resolver.assetExts.includes(ext)) config.resolver.assetExts.push(ext);
}
// html は既定でアセット。sourceExts に入っていないことを確認しておく
config.resolver.sourceExts = config.resolver.sourceExts.filter((e) => !['wasm', 'task', 'jstxt'].includes(e));

module.exports = config;
