package expo.modules.backupexclusion

import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Gives the app a folder for private files that must never leave the phone in a backup.
 * Android never backs up noBackupFilesDir, whatever the app's backup rules say.
 */
class BackupExclusionModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("BackupExclusion")

    Function("privateFolder") { name: String ->
      if (name.isEmpty() || name.contains('/') || name == "." || name == "..") {
        throw CodedException("InvalidFolderName", "A folder name, without slashes", null)
      }
      val folder = File(context.noBackupFilesDir, name)
      folder.mkdirs()
      Uri.fromFile(folder).toString() + "/"
    }

    Function("isExcludedFromBackup") { uri: String ->
      val path = Uri.parse(uri).path ?: return@Function false
      File(path).canonicalPath.startsWith(context.noBackupFilesDir.canonicalPath)
    }
  }
}
