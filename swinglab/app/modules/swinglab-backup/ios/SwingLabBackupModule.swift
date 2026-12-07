import ExpoModulesCore

/// 端末内の保存フォルダを iCloud / パソコンへのバックアップから外す（ゲート3 D5）。
/// フォルダに付けた NSURLIsExcludedFromBackupKey は、中のファイルにも効く。
public class SwingLabBackupModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SwingLabBackup")

    /// file:// の URI（フォルダ・ファイル）をバックアップから外す。成功で true。
    Function("excludeFromBackup") { (uri: String) -> Bool in
      guard var url = URL(string: uri), url.isFileURL else { return false }
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      do {
        try url.setResourceValues(values)
        return true
      } catch {
        return false
      }
    }

    /// 確認用：バックアップから外れているか
    Function("isExcludedFromBackup") { (uri: String) -> Bool in
      guard let url = URL(string: uri), url.isFileURL else { return false }
      return (try? url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup) ?? false
    }
  }
}
