import type {
  AppSettings,
  BackupData,
  BudgetConfig,
  CategoriesStore,
  ElectricityInputs,
  ElectricityRecord,
  ExpenseCategory,
  HomeInventoryItem,
  IncomeItem,
  InventoryMovementRecord,
  MonthlyRecord,
  NotificationsStoreState,
  RecurringIncomeTemplate,
  SavingsGoal,
  ShoppingChecklist,
} from "@/types";
import type { SupabaseAuthMethod } from "@/utils/supabaseAuthContext";
import type { StoredTabMonthState } from "@/utils/tabMonthStorage";
import type { DashboardCardId } from "@/components/dashboard/dashboardCardConfig";

/**
 * Budget Force 365 Storage Architecture Contract
 *
 * Clear separation across 3 independent layers:
 * 1. Local Storage Layer (device offline cache & dirty write queue)
 * 2. Supabase Cloud Layer (Primary Data Store / Source Of Truth for all authenticated users)
 * 3. Google Drive Backup Layer (Optional user-owned backup & recovery layer)
 */
export const SOURCE_OF_TRUTH = "supabase" as const;
export const OPTIONAL_BACKUP_LAYER = "google_drive" as const;

export type StorageSourceOfTruth = typeof SOURCE_OF_TRUTH;
export type BackupStorageProvider = typeof OPTIONAL_BACKUP_LAYER;

export type CloudStorageStatus = "active" | "inactive";

export type SupabaseSyncStatus =
  | "idle"
  | "syncing"
  | "synced"
  | "offline"
  | "error"
  | "migrating";

export type GoogleDriveBackupStatus =
  | "active"
  | "not_connected"
  | "restoring"
  | "standby"
  | "needs_reauth";

export type DataDomainKey =
  | "expenses"
  | "income"
  | "recurring_incomes"
  | "calendar_events"
  | "savings"
  | "savings_goals"
  | "budgets"
  | "categories"
  | "inventory"
  | "inventory_movements"
  | "shopping_lists"
  | "electricity"
  | "notifications"
  | "settings";

export const MIGRATABLE_DATA_DOMAINS: readonly DataDomainKey[] = [
  "expenses",
  "income",
  "recurring_incomes",
  "calendar_events",
  "savings",
  "savings_goals",
  "budgets",
  "categories",
  "inventory",
  "inventory_movements",
  "shopping_lists",
  "electricity",
  "notifications",
  "settings",
] as const;

export interface FullWorkspaceSnapshot {
  monthlyRecords: Record<string, MonthlyRecord>;
  recurringIncomes: RecurringIncomeTemplate[];
  dismissedRecurrences: string[];
  savings: IncomeItem[];
  savingsGoals: SavingsGoal[];
  budgets: BudgetConfig[];
  totalMonthlyBudget: number | null;
  categories: CategoriesStore;
  inventoryCategories: ExpenseCategory[];
  homeInventory: HomeInventoryItem[];
  inventoryMovements: InventoryMovementRecord[];
  shoppingChecklists: ShoppingChecklist[];
  electricityHistory: ElectricityRecord[];
  electricityLastReadings: ElectricityInputs | null;
  deletedElectricityExpenseIds: string[];
  notifications: NotificationsStoreState;
  settings: AppSettings;
  dashboardCardOrder: DashboardCardId[];
  expensesSelectedMonth: StoredTabMonthState | null;
  incomeSelectedMonth: StoredTabMonthState | null;
  localUpdatedAt: string | null;
}

export interface CloudSyncMetadataRecord {
  userId: string;
  lastSyncedAt: string | null;
  lastDeviceId: string | null;
  schemaVersion: number;
  recordsSynced: number;
  migratedFromLocalAt: string | null;
  domainVersions: Record<string, string>;
  updatedAt: string | null;
}

export interface CloudSyncStats {
  status: SupabaseSyncStatus;
  lastSyncedAt: string | null;
  recordsSynced: number;
  pendingLocalChanges: boolean;
  lastError: string | null;
  isMigrating: boolean;
}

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
 * Generic repository contract implemented identically across Local Cache and Supabase Cloud layers.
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

export interface IRecurringIncomeRepository
  extends IDataDomainRepository<RecurringIncomeTemplate[]> {
  readonly domain: "recurring_incomes";
}

export interface ICalendarEventsRepository extends IDataDomainRepository<string[]> {
  readonly domain: "calendar_events";
}

export interface ISavingsRepository {
  readonly domain: "savings";
  read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>>;
  write(userId: string, payload: IncomeItem[]): Promise<RepositoryWriteResult<IncomeItem[]>>;
  readGoals(userId: string): Promise<RepositoryReadResult<SavingsGoal[]>>;
  writeGoals(
    userId: string,
    payload: SavingsGoal[]
  ): Promise<RepositoryWriteResult<SavingsGoal[]>>;
}

export interface IBudgetRepository extends IDataDomainRepository<BudgetConfig[]> {
  readonly domain: "budgets";
}

export interface ICategoryRepository extends IDataDomainRepository<CategoriesStore> {
  readonly domain: "categories";
  readInventoryCategories(
    userId: string
  ): Promise<RepositoryReadResult<ExpenseCategory[]>>;
  writeInventoryCategories(
    userId: string,
    payload: ExpenseCategory[]
  ): Promise<RepositoryWriteResult<ExpenseCategory[]>>;
}

export interface IInventoryRepository {
  readonly domain: "inventory";
  read(userId: string): Promise<RepositoryReadResult<HomeInventoryItem[]>>;
  write(
    userId: string,
    payload: HomeInventoryItem[]
  ): Promise<RepositoryWriteResult<HomeInventoryItem[]>>;
  readMovements(userId: string): Promise<RepositoryReadResult<InventoryMovementRecord[]>>;
  writeMovements(
    userId: string,
    payload: InventoryMovementRecord[]
  ): Promise<RepositoryWriteResult<InventoryMovementRecord[]>>;
}

export interface IShoppingListRepository
  extends IDataDomainRepository<ShoppingChecklist[]> {
  readonly domain: "shopping_lists";
}

export interface IElectricityRepository
  extends IDataDomainRepository<ElectricityRecord[]> {
  readonly domain: "electricity";
}

export interface INotificationsRepository
  extends IDataDomainRepository<NotificationsStoreState> {
  readonly domain: "notifications";
}

export interface ISettingsRepository extends IDataDomainRepository<AppSettings> {
  readonly domain: "settings";
}

export interface IBudgetForceRepositories {
  expenses: IExpenseRepository;
  income: IIncomeRepository;
  recurringIncomes: IRecurringIncomeRepository;
  calendarEvents: ICalendarEventsRepository;
  savings: ISavingsRepository;
  budgets: IBudgetRepository;
  categories: ICategoryRepository;
  inventory: IInventoryRepository;
  shoppingLists: IShoppingListRepository;
  electricity: IElectricityRepository;
  notifications: INotificationsRepository;
  settings: ISettingsRepository;
}

/**
 * Prepared contract for future Supabase Realtime subscriptions (intentionally inactive in this phase).
 */
export interface IFutureRealtimeSyncAdapter {
  readonly enabled: false;
  subscribeUserData(userId: string, onRemoteChange: () => void): () => void;
}

/**
 * Multi-device synchronization envelope contract (`Phone -> Supabase -> Laptop`).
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
 * Layer 1: Local Storage Layer (Offline Cache)
 */
export interface ILocalStorageLayer {
  readonly layerName: "local_storage";
  getActiveUid(): string;
  setActiveUid(uid: string | null | undefined): string;
  getUpdatedAt(uid?: string): string | null;
  isEmpty(uid?: string): boolean;
  readWorkspaceSnapshot(uid?: string): FullWorkspaceSnapshot;
  writeWorkspaceSnapshot(
    snapshot: FullWorkspaceSnapshot,
    uid?: string,
    options?: { markDirty?: boolean; emitEvents?: boolean }
  ): void;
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
