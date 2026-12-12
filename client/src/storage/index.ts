import type { SupabaseAuthMethod } from "@/utils/supabaseAuthContext";
import { googleDriveBackupLayer } from "./backup/GoogleDriveBackupLayer";
import {
  OPTIONAL_BACKUP_LAYER,
  SOURCE_OF_TRUTH,
  type StorageArchitectureCapabilities,
} from "./interfaces";
import { localStorageLayer } from "./local/LocalStorageLayer";
import { supabaseCloudLayer } from "./supabase/SupabaseCloudLayer";

export * from "./interfaces";
export { localStorageLayer, hasAnyLocalDataForCloudMigration } from "./local/LocalStorageLayer";
export {
  supabaseCloudLayer,
  futureRealtimeSyncAdapter,
  getOrCreateDeviceId,
} from "./supabase/SupabaseCloudLayer";
export {
  readFullSupabaseWorkspaceSnapshot,
  writeFullSupabaseWorkspaceSnapshot,
  readCloudSyncMetadata,
  writeCloudSyncMetadata,
} from "./supabase/supabaseRepositories";
export {
  reconcileSupabaseCloudWorkspace,
  mergeWorkspaceSnapshots,
  type SupabaseSyncResult,
  type SyncExecutionAction,
} from "./sync/SupabaseSyncService";
export { googleDriveBackupLayer } from "./backup/GoogleDriveBackupLayer";

export const STORAGE_ARCHITECTURE_CONTRACT = {
  sourceOfTruth: SOURCE_OF_TRUTH,
  optionalBackupLayer: OPTIONAL_BACKUP_LAYER,
  multiDeviceTopology: "Phone -> Supabase -> Laptop" as const,
  backupTopology: "Supabase -> Google Drive Backup" as const,
  local: localStorageLayer,
  cloud: supabaseCloudLayer,
  backup: googleDriveBackupLayer,
} as const;

export function resolveStorageCapabilities(params: {
  isSupabaseConfigured: boolean;
  supabaseUserId: string | null;
  authMethod: SupabaseAuthMethod;
  hasDriveAccessToken: boolean;
  driveSessionStatus: "disconnected" | "restoring" | "connected" | "standby" | "needs_reauth";
  legacyFirebaseUserPresent?: boolean;
  isGoogleDriveBackupEntitled?: boolean;
}): StorageArchitectureCapabilities {
  return {
    sourceOfTruth: SOURCE_OF_TRUTH,
    optionalBackupProvider: OPTIONAL_BACKUP_LAYER,
    authMethod: params.authMethod,
    cloudStorage: supabaseCloudLayer.getCapabilities({
      isSupabaseConfigured: params.isSupabaseConfigured,
      userId: params.supabaseUserId,
      authMethod: params.authMethod,
    }),
    googleDriveBackup: googleDriveBackupLayer.getCapabilities({
      authMethod: params.authMethod,
      hasDriveAccessToken: params.hasDriveAccessToken,
      driveSessionStatus: params.driveSessionStatus,
      legacyFirebaseUserPresent: params.legacyFirebaseUserPresent,
      isPlanEntitled: params.isGoogleDriveBackupEntitled,
    }),
    deviceDescriptor: supabaseCloudLayer.getDeviceDescriptor({
      userId: params.supabaseUserId,
      authMethod: params.authMethod,
    }),
  };
}
