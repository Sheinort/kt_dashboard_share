export interface StorageInfo {
  initializedAt: string;
  sqliteVersion: string;
}

/** Platform-independent startup contract; UI never issues SQL directly. */
export interface StartupRepository {
  connect(): Promise<StorageInfo>;
}
