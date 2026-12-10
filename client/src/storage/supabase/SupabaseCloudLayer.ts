import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AppSettings,
  BudgetConfig,
  CategoriesStore,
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
import { getSupabaseClientAsync } from "@/utils/supabaseClient";
import { localStorageLayer } from "../local/LocalStorageLayer";
import {
  MIGRATABLE_DATA_DOMAINS,
  SOURCE_OF_TRUTH,
  type CloudSyncEnvelope,
  type DataDomainKey,
  type DeviceSyncDescriptor,
  type FullWorkspaceSnapshot,
  type IBudgetForceRepositories,
  type IBudgetRepository,
  type ICalendarEventsRepository,
  type ICategoryRepository,
  type IElectricityRepository,
  type IExpenseRepository,
  type IFutureRealtimeSyncAdapter,
  type IIncomeRepository,
  type IInventoryRepository,
  type INotificationsRepository,
  type IRecurringIncomeRepository,
  type ISavingsRepository,
  type ISettingsRepository,
  type IShoppingListRepository,
  type ISupabaseCloudLayer,
  type RepositoryReadResult,
  type RepositoryWriteResult,
  type SupabaseCloudCapabilities,
} from "../interfaces";
import {
  readFullSupabaseWorkspaceSnapshot,
  writeFullSupabaseWorkspaceSnapshot,
} from "./supabaseRepositories";

const DEVICE_ID_STORAGE_KEY = "budgetflows_device_id";
const DEFAULT_CLOUD_SCHEMA_VERSION = 2;

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined" || !window.localStorage) {
    return "server-device";
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim()) {
      return existing.trim();
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `dev_${crypto.randomUUID()}`
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return "ephemeral-device";
  }
}

export function detectDevicePlatform(): DeviceSyncDescriptor["platform"] {
  if (typeof window === "undefined") return "unknown";
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(max-width: 767px)").matches ? "mobile_web" : "desktop_web";
  }
  return "web";
}

/**
 * Future Realtime Sync Hook Interface (intentionally inactive in this migration phase).
 */
export const futureRealtimeSyncAdapter: IFutureRealtimeSyncAdapter = {
  enabled: false,
  subscribeUserData: () => {
    return () => {};
  },
};

function isCloudWriteOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

async function resolveClientOrNull(): Promise<SupabaseClient | null> {
  if (!isCloudWriteOnline()) return null;
  return getSupabaseClientAsync();
}

async function readSupabaseOrFallback<T>(
  cloudUserId: string,
  pick: (snap: FullWorkspaceSnapshot) => T,
  localRead: () => Promise<RepositoryReadResult<T>>
): Promise<RepositoryReadResult<T>> {
  const client = await resolveClientOrNull();
  if (client && cloudUserId && cloudUserId !== "guest") {
    try {
      const { snapshot } = await readFullSupabaseWorkspaceSnapshot(client, cloudUserId);
      return {
        data: pick(snapshot),
        source: SOURCE_OF_TRUTH,
        updatedAt: snapshot.localUpdatedAt,
      };
    } catch {
      // Fall back safely to offline local cache
    }
  }
  return localRead();
}

async function writeSupabaseAndCache<T>(
  cloudUserId: string,
  localCacheUid: string,
  mutateSnapshot: (snap: FullWorkspaceSnapshot) => FullWorkspaceSnapshot,
  payload: T
): Promise<RepositoryWriteResult<T>> {
  const nextSnap = mutateSnapshot(localStorageLayer.readWorkspaceSnapshot(localCacheUid));
  localStorageLayer.writeWorkspaceSnapshot(nextSnap, localCacheUid, {
    markDirty: true,
    emitEvents: false,
  });

  const client = await resolveClientOrNull();
  if (client && cloudUserId && cloudUserId !== "guest") {
    try {
      const res = await writeFullSupabaseWorkspaceSnapshot(client, cloudUserId, nextSnap, {
        pruneMissing: true,
        deviceId: getOrCreateDeviceId(),
      });
      return {
        success: true,
        data: payload,
        updatedAt: res.metadata.lastSyncedAt || new Date().toISOString(),
        queuedForCloudSync: false,
      };
    } catch {
      // Remain queued in local offline cache for reconnect push
    }
  }

  return {
    success: true,
    data: payload,
    updatedAt: localStorageLayer.getUpdatedAt(localCacheUid) || new Date().toISOString(),
    queuedForCloudSync: true,
  };
}

class SupabaseExpenseRepository implements IExpenseRepository {
  readonly domain = "expenses" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.monthlyRecords,
      () => localStorageLayer.getRepositories(cacheUid).expenses.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, monthlyRecords: payload }),
      payload
    );
  }
}

class SupabaseIncomeRepository implements IIncomeRepository {
  readonly domain = "income" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.monthlyRecords,
      () => localStorageLayer.getRepositories(cacheUid).income.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, monthlyRecords: payload }),
      payload
    );
  }
}

class SupabaseRecurringIncomeRepository implements IRecurringIncomeRepository {
  readonly domain = "recurring_incomes" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<RecurringIncomeTemplate[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.recurringIncomes,
      () => localStorageLayer.getRepositories(cacheUid).recurringIncomes.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: RecurringIncomeTemplate[]
  ): Promise<RepositoryWriteResult<RecurringIncomeTemplate[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, recurringIncomes: payload }),
      payload
    );
  }
}

class SupabaseCalendarEventsRepository implements ICalendarEventsRepository {
  readonly domain = "calendar_events" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<string[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.dismissedRecurrences,
      () => localStorageLayer.getRepositories(cacheUid).calendarEvents.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: string[]
  ): Promise<RepositoryWriteResult<string[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, dismissedRecurrences: payload }),
      payload
    );
  }
}

class SupabaseSavingsRepository implements ISavingsRepository {
  readonly domain = "savings" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.savings,
      () => localStorageLayer.getRepositories(cacheUid).savings.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: IncomeItem[]
  ): Promise<RepositoryWriteResult<IncomeItem[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, savings: payload }),
      payload
    );
  }

  async readGoals(userId: string): Promise<RepositoryReadResult<SavingsGoal[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.savingsGoals,
      () => localStorageLayer.getRepositories(cacheUid).savings.readGoals(cacheUid)
    );
  }

  async writeGoals(
    userId: string,
    payload: SavingsGoal[]
  ): Promise<RepositoryWriteResult<SavingsGoal[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, savingsGoals: payload }),
      payload
    );
  }
}

class SupabaseBudgetRepository implements IBudgetRepository {
  readonly domain = "budgets" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<BudgetConfig[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.budgets,
      () => localStorageLayer.getRepositories(cacheUid).budgets.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: BudgetConfig[]
  ): Promise<RepositoryWriteResult<BudgetConfig[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, budgets: payload }),
      payload
    );
  }
}

class SupabaseCategoryRepository implements ICategoryRepository {
  readonly domain = "categories" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<CategoriesStore>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.categories,
      () => localStorageLayer.getRepositories(cacheUid).categories.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: CategoriesStore
  ): Promise<RepositoryWriteResult<CategoriesStore>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, categories: payload }),
      payload
    );
  }

  async readInventoryCategories(
    userId: string
  ): Promise<RepositoryReadResult<ExpenseCategory[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.inventoryCategories,
      () => localStorageLayer.getRepositories(cacheUid).categories.readInventoryCategories(cacheUid)
    );
  }

  async writeInventoryCategories(
    userId: string,
    payload: ExpenseCategory[]
  ): Promise<RepositoryWriteResult<ExpenseCategory[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, inventoryCategories: payload }),
      payload
    );
  }
}

class SupabaseInventoryRepository implements IInventoryRepository {
  readonly domain = "inventory" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<HomeInventoryItem[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.homeInventory,
      () => localStorageLayer.getRepositories(cacheUid).inventory.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: HomeInventoryItem[]
  ): Promise<RepositoryWriteResult<HomeInventoryItem[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, homeInventory: payload }),
      payload
    );
  }

  async readMovements(userId: string): Promise<RepositoryReadResult<InventoryMovementRecord[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.inventoryMovements,
      () => localStorageLayer.getRepositories(cacheUid).inventory.readMovements(cacheUid)
    );
  }

  async writeMovements(
    userId: string,
    payload: InventoryMovementRecord[]
  ): Promise<RepositoryWriteResult<InventoryMovementRecord[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, inventoryMovements: payload }),
      payload
    );
  }
}

class SupabaseShoppingListRepository implements IShoppingListRepository {
  readonly domain = "shopping_lists" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<ShoppingChecklist[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.shoppingChecklists,
      () => localStorageLayer.getRepositories(cacheUid).shoppingLists.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: ShoppingChecklist[]
  ): Promise<RepositoryWriteResult<ShoppingChecklist[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, shoppingChecklists: payload }),
      payload
    );
  }
}

class SupabaseElectricityRepository implements IElectricityRepository {
  readonly domain = "electricity" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<ElectricityRecord[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.electricityHistory,
      () => localStorageLayer.getRepositories(cacheUid).electricity.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: ElectricityRecord[]
  ): Promise<RepositoryWriteResult<ElectricityRecord[]>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, electricityHistory: payload }),
      payload
    );
  }
}

class SupabaseNotificationsRepository implements INotificationsRepository {
  readonly domain = "notifications" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<NotificationsStoreState>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.notifications,
      () => localStorageLayer.getRepositories(cacheUid).notifications.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: NotificationsStoreState
  ): Promise<RepositoryWriteResult<NotificationsStoreState>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, notifications: payload }),
      payload
    );
  }
}

class SupabaseSettingsRepository implements ISettingsRepository {
  readonly domain = "settings" as const;
  constructor(
    private readonly cloudUserId: string,
    private readonly localCacheUid?: string
  ) {}

  async read(userId: string): Promise<RepositoryReadResult<AppSettings>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return readSupabaseOrFallback(
      userId || this.cloudUserId,
      (s) => s.settings,
      () => localStorageLayer.getRepositories(cacheUid).settings.read(cacheUid)
    );
  }

  async write(
    userId: string,
    payload: AppSettings
  ): Promise<RepositoryWriteResult<AppSettings>> {
    const cacheUid = this.localCacheUid || localStorageLayer.getActiveUid();
    return writeSupabaseAndCache(
      userId || this.cloudUserId,
      cacheUid,
      (s) => ({ ...s, settings: payload }),
      payload
    );
  }
}

/**
 * Layer 2: Supabase Cloud Layer — Primary Data Store (Source Of Truth) for all authenticated users (Email & Google).
 */
export class SupabaseCloudLayerImpl implements ISupabaseCloudLayer {
  readonly layerName = "supabase_cloud" as const;
  readonly sourceOfTruth = SOURCE_OF_TRUTH;

  getCapabilities(params: {
    isSupabaseConfigured: boolean;
    userId: string | null;
    authMethod: SupabaseAuthMethod;
  }): SupabaseCloudCapabilities {
    const isAuthenticated = Boolean(params.userId) && params.authMethod !== "guest";
    const isActive = params.isSupabaseConfigured && isAuthenticated;

    return {
      sourceOfTruth: SOURCE_OF_TRUTH,
      status: isActive ? "active" : "inactive",
      isConfigured: params.isSupabaseConfigured,
      isAuthenticated,
      providerLabel: "Budget Force Cloud",
      multiDeviceReady: isActive,
      domainsPrepared: MIGRATABLE_DATA_DOMAINS,
    };
  }

  getDeviceDescriptor(params: {
    userId: string | null;
    authMethod: SupabaseAuthMethod;
  }): DeviceSyncDescriptor {
    return {
      deviceId: getOrCreateDeviceId(),
      platform: detectDevicePlatform(),
      authMethod: params.authMethod,
      userId: params.userId,
      sourceOfTruth: SOURCE_OF_TRUTH,
      multiDeviceReady: Boolean(params.userId) && params.authMethod !== "guest",
    };
  }

  createSyncEnvelope<TPayload>(params: {
    userId: string;
    domain: DataDomainKey;
    payload: TPayload;
    schemaVersion?: number;
  }): CloudSyncEnvelope<TPayload> {
    return {
      userId: params.userId,
      sourceOfTruth: SOURCE_OF_TRUTH,
      domain: params.domain,
      schemaVersion: params.schemaVersion ?? DEFAULT_CLOUD_SCHEMA_VERSION,
      deviceId: getOrCreateDeviceId(),
      updatedAt: new Date().toISOString(),
      payload: params.payload,
    };
  }

  getCloudRepositories(userId: string, localCacheUid?: string): IBudgetForceRepositories {
    return {
      expenses: new SupabaseExpenseRepository(userId, localCacheUid),
      income: new SupabaseIncomeRepository(userId, localCacheUid),
      recurringIncomes: new SupabaseRecurringIncomeRepository(userId, localCacheUid),
      calendarEvents: new SupabaseCalendarEventsRepository(userId, localCacheUid),
      savings: new SupabaseSavingsRepository(userId, localCacheUid),
      budgets: new SupabaseBudgetRepository(userId, localCacheUid),
      categories: new SupabaseCategoryRepository(userId, localCacheUid),
      inventory: new SupabaseInventoryRepository(userId, localCacheUid),
      shoppingLists: new SupabaseShoppingListRepository(userId, localCacheUid),
      electricity: new SupabaseElectricityRepository(userId, localCacheUid),
      notifications: new SupabaseNotificationsRepository(userId, localCacheUid),
      settings: new SupabaseSettingsRepository(userId, localCacheUid),
    };
  }
}

export const supabaseCloudLayer = new SupabaseCloudLayerImpl();
