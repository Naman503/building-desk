import ExpoModulesCore

/**
 Gives the app a folder for private files that must never leave the phone in a backup.
 It lives in Application Support (never shown through file sharing) and carries
 isExcludedFromBackup, which iOS applies to everything inside it.
 */
public class BackupExclusionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackupExclusion")

    /// Creates the folder if needed, (re)applies the exclusion and returns its file:// URI.
    Function("privateFolder") { (name: String) throws -> String in
      guard !name.isEmpty, !name.contains("/"), name != "..", name != "." else {
        throw Exception(name: "InvalidFolderName", description: "A folder name, without slashes")
      }
      let base = try FileManager.default.url(
        for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      var folder = base.appendingPathComponent(name, isDirectory: true)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      // Set every time: a restored or migrated install can come back without the flag.
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try folder.setResourceValues(values)
      return folder.absoluteString
    }

    /// Whether a file or folder is excluded from backups (itself or through a parent folder).
    Function("isExcludedFromBackup") { (uri: String) throws -> Bool in
      guard var url = URL(string: uri), url.isFileURL else {
        throw Exception(name: "InvalidUri", description: "Expected a file:// URI")
      }
      while url.path != "/" {
        let excluded = try? url.resourceValues(forKeys: [.isExcludedFromBackupKey])
          .isExcludedFromBackup
        if excluded == true { return true }
        url.deleteLastPathComponent()
      }
      return false
    }
  }
}
