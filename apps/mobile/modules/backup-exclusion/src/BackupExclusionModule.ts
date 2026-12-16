import { NativeModule, requireNativeModule } from 'expo';

declare class BackupExclusionModule extends NativeModule<Record<string, never>> {
  /** A folder that device and cloud backups skip, created if needed, as a file:// URI. */
  privateFolder(name: string): string;
  /** Whether a file or folder is skipped by backups, itself or through a parent folder. */
  isExcludedFromBackup(uri: string): boolean;
}

export default requireNativeModule<BackupExclusionModule>('BackupExclusion');
