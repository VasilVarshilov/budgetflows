import type { SupabaseAuthMethod } from "@/utils/supabaseAuthContext";
import {
  OPTIONAL_BACKUP_LAYER,
  type GoogleDriveBackupCapabilities,
  type GoogleDriveBackupStatus,
  type IGoogleDriveBackupLayer,
} from "../interfaces";

/**
 * Layer 3: Google Drive Backup Layer — Optional Secondary Backup & Recovery.
 *
 * Authentication via Email + Password keeps Supabase Cloud Storage active, while
 * Google Drive Backup remains optional ("not_connected") until connected via Google Login.
 */
export class GoogleDriveBackupLayerImpl implements IGoogleDriveBackupLayer {
  readonly layerName = "google_drive_backup" as const;
  readonly provider = OPTIONAL_BACKUP_LAYER;

  getCapabilities(params: {
    authMethod: SupabaseAuthMethod;
    hasDriveAccessToken: boolean;
    driveSessionStatus: "disconnected" | "restoring" | "connected" | "standby" | "needs_reauth";
    legacyFirebaseUserPresent?: boolean;
    isPlanEntitled?: boolean;
  }): GoogleDriveBackupCapabilities {
    const isGoogleAvailable =
      params.authMethod === "google" || Boolean(params.legacyFirebaseUserPresent);
    const isEntitled = params.isPlanEntitled !== false;

    if (!isGoogleAvailable || !isEntitled) {
      return {
        provider: OPTIONAL_BACKUP_LAYER,
        role: "optional_backup",
        available: isGoogleAvailable && isEntitled,
        canBackup: isGoogleAvailable && isEntitled,
        canRestore: isGoogleAvailable && isEntitled,
        status: "not_connected",
      };
    }

    let status: GoogleDriveBackupStatus = "active";
    if (params.driveSessionStatus === "restoring") {
      status = "restoring";
    } else if (params.driveSessionStatus === "needs_reauth" && !params.hasDriveAccessToken) {
      status = "needs_reauth";
    } else if (params.driveSessionStatus === "standby" && !params.hasDriveAccessToken) {
      status = "standby";
    }

    return {
      provider: OPTIONAL_BACKUP_LAYER,
      role: "optional_backup",
      available: true,
      canBackup: true,
      canRestore: true,
      status,
    };
  }
}

export const googleDriveBackupLayer = new GoogleDriveBackupLayerImpl();
