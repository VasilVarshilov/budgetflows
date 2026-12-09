import type {
  AppSettings,
  BackupData,
  BudgetConfig,
  HomeInventoryItem,
  IncomeItem,
  InventoryMovementRecord,
  MonthlyRecord,
  SavingsGoal,
  ShoppingChecklist,
} from "@/types";
import type { SupabaseAuthMethod } from "@/utils/supabaseAuthContext";

/**
 * Budget Force 365 Storage Architecture Contract
 *
 * Clear separation across 3 independent layers:
 * 1. Local Storage Layer (device cache & offline-safe isolation)
 * 2. Supabase Cloud Layer (Source Of Truth for all authenticated users)
 * 3. Google Drive Backup Layer (Optional user-owned backup & recovery layer)
 */
export const SOURCE_OF_TRUTH = "supabase" as const;
export const OPTIONAL_BACKUP_LAYER = "google_drive" as const;

export type StorageSourceOfTruth = typeof SOURCE_OF_TRUTH;
export type BackupStorageProvider = typeof OPTIONAL_BACKUP_LAYER;

export type CloudStorageStatus = "active" | "inactive";

export type GoogleDriveBackupStatus =
  | "active"
  | "not_connected"
  | "restoring"
  | "standby"
  | "needs_reauth";

export type DataDomainKey =
  | "expenses"
  | "income"
  | "savings"
  | "budgets"
  | "inventory"
  | "shopping_lists"
  | "settings";

export const MIGRATABLE_DATA_DOMAINS: readonly DataDomainKey[] = [
  "expenses",
  "income",
  "savings",
  "budgets",
  "inventory",
  "shopping_lists",
  "settings",
] as const;

export interface RepositoryReadResult<T> {
  data: T;
  source: "local" | StorageSourceOfTruth;
  updatedAt: string | null;
}

export interface RepositoryWriteResult<T> {
  success: boolean;
  data: T;
  updatedAt: string;
  queuedForCloudSync: boolean;
}

/**
 * Generic repository contract implemented identically across Local and Supabase Cloud layers.
 */
export interface IDataDomainRepository<TPayload> {
  readonly domain: DataDomainKey;
  read(userId: string): Promise<RepositoryReadResult<TPayload>>;
  write(userId: string, payload: TPayload): Promise<RepositoryWriteResult<TPayload>>;
}

export interface IExpenseRepository
  extends IDataDomainRepository<Record<string, MonthlyRecord>> {
  readonly domain: "expenses";
}

export interface IIncomeRepository
  extends IDataDomainRepository<Record<string, MonthlyRecord>> {
  readonly domain: "income";
}

export interface ISavingsRepository {
  readonly domain: "savings";
  read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>>;
  write(userId: string, payload: IncomeItem[]): Promise<RepositoryWriteResult<IncomeItem[]>>;
  readGoals(userId: string): Promise<RepositoryReadResult<SavingsGoal[]>>;
}

export interface IBudgetRepository extends IDataDomainRepository<BudgetConfig[]> {
  readonly domain: "budgets";
}

export interface IInventoryRepository {
  readonly domain: "inventory";
  read(userId: string): Promise<RepositoryReadResult<HomeInventoryItem[]>>;
  write(
    userId: string,
    payload: HomeInventoryItem[]
  ): Promise<RepositoryWriteResult<HomeInventoryItem[]>>;
  readMovements(userId: string): Promise<RepositoryReadResult<InventoryMovementRecord[]>>;
}

export interface IShoppingListRepository
  extends IDataDomainRepository<ShoppingChecklist[]> {
  readonly domain: "shopping_lists";
}

export interface ISettingsRepository extends IDataDomainRepository<AppSettings> {
  readonly domain: "settings";
}

export interface IBudgetForceRepositories {
  expenses: IExpenseRepository;
  income: IIncomeRepository;
  savings: ISavingsRepository;
  budgets: IBudgetRepository;
  inventory: IInventoryRepository;
  shoppingLists: IShoppingListRepository;
  settings: ISettingsRepository;
}

/**
 * Multi-device synchronization envelope contract (`Phone -> Supabase -> Laptop`).
 * Prepared for Phase-2 cloud persistence & cross-device hydration without performing full migration yet.
 */
export interface DeviceSyncDescriptor {
  deviceId: string;
  platform: "web" | "mobile_web" | "desktop_web" | "unknown";
  authMethod: SupabaseAuthMethod;
  userId: string | null;
  sourceOfTruth: StorageSourceOfTruth;
  multiDeviceReady: boolean;
}

export interface CloudSyncEnvelope<TPayload> {
  userId: string;
  sourceOfTruth: StorageSourceOfTruth;
  domain: DataDomainKey;
  schemaVersion: number;
  deviceId: string;
  updatedAt: string;
  payload: TPayload;
}

export interface SupabaseCloudCapabilities {
  sourceOfTruth: StorageSourceOfTruth;
  status: CloudStorageStatus;
  isConfigured: boolean;
  isAuthenticated: boolean;
  providerLabel: string;
  multiDeviceReady: boolean;
  domainsPrepared: readonly DataDomainKey[];
}

export interface GoogleDriveBackupCapabilities {
  provider: BackupStorageProvider;
  role: "optional_backup";
  available: boolean;
  canBackup: boolean;
  canRestore: boolean;
  status: GoogleDriveBackupStatus;
}

export interface StorageArchitectureCapabilities {
  sourceOfTruth: StorageSourceOfTruth;
  optionalBackupProvider: BackupStorageProvider;
  authMethod: SupabaseAuthMethod;
  cloudStorage: SupabaseCloudCapabilities;
  googleDriveBackup: GoogleDriveBackupCapabilities;
  deviceDescriptor: DeviceSyncDescriptor;
}

/**
 * Layer 1: Local Storage Layer
 */
export interface ILocalStorageLayer {
  readonly layerName: "local_storage";
  getActiveUid(): string;
  setActiveUid(uid: string | null | undefined): string;
  getUpdatedAt(uid?: string): string | null;
  isEmpty(uid?: string): boolean;
  exportLocalSnapshot(owner?: { uid?: string | null; email?: string | null }): BackupData;
  getRepositories(uid?: string): IBudgetForceRepositories;
}

/**
 * Layer 2: Supabase Cloud Layer (Source Of Truth)
 */
export interface ISupabaseCloudLayer {
  readonly layerName: "supabase_cloud";
  readonly sourceOfTruth: StorageSourceOfTruth;
  getCapabilities(params: {
    isSupabaseConfigured: boolean;
    userId: string | null;
    authMethod: SupabaseAuthMethod;
  }): SupabaseCloudCapabilities;
  getDeviceDescriptor(params: {
    userId: string | null;
    authMethod: SupabaseAuthMethod;
  }): DeviceSyncDescriptor;
  createSyncEnvelope<TPayload>(params: {
    userId: string;
    domain: DataDomainKey;
    payload: TPayload;
    schemaVersion?: number;
  }): CloudSyncEnvelope<TPayload>;
  getCloudRepositories(userId: string): IBudgetForceRepositories;
}

/**
 * Layer 3: Google Drive Backup Layer (Optional Backup & Recovery)
 */
export interface IGoogleDriveBackupLayer {
  readonly layerName: "google_drive_backup";
  readonly provider: BackupStorageProvider;
  getCapabilities(params: {
    authMethod: SupabaseAuthMethod;
    hasDriveAccessToken: boolean;
    driveSessionStatus: "disconnected" | "restoring" | "connected" | "standby" | "needs_reauth";
    legacyFirebaseUserPresent?: boolean;
  }): GoogleDriveBackupCapabilities;
}
