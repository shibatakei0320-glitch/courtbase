/**
 * Android：端末のバックアップ（Google のクラウドバックアップ・機種変更時の端末間転送）から、このアプリのデータを外す（ゲート3 D5）。
 *
 * - android.allowBackup: false（app.json）だけでは、Android 12 以降を対象にしたアプリの「端末間の転送」は止まらない。
 *   そのため dataExtractionRules で cloud-backup・device-transfer の両方からすべての領域を除外する。
 * - expo-secure-store の既定の backup ルール（configureAndroidBackup）は app.json で切ってあり、このプラグインが置き換える。
 *
 * iOS は modules/swinglab-backup（NSURLIsExcludedFromBackupKey）で保存フォルダごと外す。
 */
const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NAME = 'swinglab_data_extraction_rules';
const BACKUP_NAME = 'swinglab_backup_rules';
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];

const excludeAll = (indent) => DOMAINS.map((d) => `${indent}<exclude domain="${d}" path="." />`).join('\n');

const EXTRACTION_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- SwingLab: 端末内の解析・骨格・動画をバックアップと端末間の転送から外す（plugins/withNoBackup.js が生成） -->
<data-extraction-rules>
  <cloud-backup>
${excludeAll('    ')}
  </cloud-backup>
  <device-transfer>
${excludeAll('    ')}
  </device-transfer>
</data-extraction-rules>
`;

// Android 11 以前（fullBackupContent）
const BACKUP_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- SwingLab: plugins/withNoBackup.js が生成 -->
<full-backup-content>
${excludeAll('  ')}
</full-backup-content>
`;

const withNoBackup = (config) => {
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$['android:allowBackup'] = 'false';
    app.$['android:fullBackupContent'] = `@xml/${BACKUP_NAME}`;
    app.$['android:dataExtractionRules'] = `@xml/${NAME}`;
    return c;
  });
  config = withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${NAME}.xml`), EXTRACTION_XML);
      fs.writeFileSync(path.join(dir, `${BACKUP_NAME}.xml`), BACKUP_XML);
      return c;
    },
  ]);
  return config;
};

module.exports = withNoBackup;
