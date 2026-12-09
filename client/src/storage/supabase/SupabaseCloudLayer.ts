import type {
  AppSettings,
  BudgetConfig,
  HomeInventoryItem,
  IncomeItem,
  InventoryMovementRecord,
  MonthlyRecord,
  SavingsGoal,
  ShoppingChecklist,
} from "@/types";
import type { SupabaseAuthMethod } from "@/utils/supabaseAuthContext";
import { localStorageLayer } from "../local/LocalStorageLayer";
import {
  MIGRATABLE_DATA_DOMAINS,
  SOURCE_OF_TRUTH,
  type CloudSyncEnvelope,
  type DataDomainKey,
  type DeviceSyncDescriptor,
  type IBudgetForceRepositories,
  type IBudgetRepository,
  type IExpenseRepository,
  type IIncomeRepository,
  type IInventoryRepository,
  type ISavingsRepository,
  type ISettingsRepository,
  type IShoppingListRepository,
  type ISupabaseCloudLayer,
  type RepositoryReadResult,
  type RepositoryWriteResult,
  type SupabaseCloudCapabilities,
} from "../interfaces";

const DEVICE_ID_STORAGE_KEY = "budgetflows_device_id";
const DEFAULT_CLOUD_SCHEMA_VERSION = 1;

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
 * Supabase Cloud Repository Adapters (Prepared Architecture for Phase-2 Migration).
 *
 * Notice: Full table migration & real-time conflict sync are intentionally NOT enabled yet.
 * Writes stage through LocalStorageLayer cleanly while structuring the CloudSyncEnvelope contract
 * so Phone -> Supabase (Source Of Truth) -> Laptop persistence can be activated seamlessly later.
 */
class SupabaseExpenseRepository implements IExpenseRepository {
  readonly domain = "expenses" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    return localStorageLayer.getRepositories(userId || this.cloudUserId).expenses.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .expenses.write(userId || this.cloudUserId, payload);
  }
}

class SupabaseIncomeRepository implements IIncomeRepository {
  readonly domain = "income" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    return localStorageLayer.getRepositories(userId || this.cloudUserId).income.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .income.write(userId || this.cloudUserId, payload);
  }
}

class SupabaseSavingsRepository implements ISavingsRepository {
  readonly domain = "savings" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>> {
    return localStorageLayer.getRepositories(userId || this.cloudUserId).savings.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: IncomeItem[]
  ): Promise<RepositoryWriteResult<IncomeItem[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .savings.write(userId || this.cloudUserId, payload);
  }

  async readGoals(userId: string): Promise<RepositoryReadResult<SavingsGoal[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .savings.readGoals(userId || this.cloudUserId);
  }
}

class SupabaseBudgetRepository implements IBudgetRepository {
  readonly domain = "budgets" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<BudgetConfig[]>> {
    return localStorageLayer.getRepositories(userId || this.cloudUserId).budgets.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: BudgetConfig[]
  ): Promise<RepositoryWriteResult<BudgetConfig[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .budgets.write(userId || this.cloudUserId, payload);
  }
}

class SupabaseInventoryRepository implements IInventoryRepository {
  readonly domain = "inventory" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<HomeInventoryItem[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .inventory.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: HomeInventoryItem[]
  ): Promise<RepositoryWriteResult<HomeInventoryItem[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .inventory.write(userId || this.cloudUserId, payload);
  }

  async readMovements(userId: string): Promise<RepositoryReadResult<InventoryMovementRecord[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .inventory.readMovements(userId || this.cloudUserId);
  }
}

class SupabaseShoppingListRepository implements IShoppingListRepository {
  readonly domain = "shopping_lists" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<ShoppingChecklist[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .shoppingLists.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: ShoppingChecklist[]
  ): Promise<RepositoryWriteResult<ShoppingChecklist[]>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .shoppingLists.write(userId || this.cloudUserId, payload);
  }
}

class SupabaseSettingsRepository implements ISettingsRepository {
  readonly domain = "settings" as const;
  constructor(private readonly cloudUserId: string) {}

  async read(userId: string): Promise<RepositoryReadResult<AppSettings>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .settings.read(userId || this.cloudUserId);
  }

  async write(
    userId: string,
    payload: AppSettings
  ): Promise<RepositoryWriteResult<AppSettings>> {
    return localStorageLayer
      .getRepositories(userId || this.cloudUserId)
      .settings.write(userId || this.cloudUserId, payload);
  }
}

/**
 * Layer 2: Supabase Cloud Layer — Source Of Truth for all authenticated users (Email & Google).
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

  getCloudRepositories(userId: string): IBudgetForceRepositories {
    return {
      expenses: new SupabaseExpenseRepository(userId),
      income: new SupabaseIncomeRepository(userId),
      savings: new SupabaseSavingsRepository(userId),
      budgets: new SupabaseBudgetRepository(userId),
      inventory: new SupabaseInventoryRepository(userId),
      shoppingLists: new SupabaseShoppingListRepository(userId),
      settings: new SupabaseSettingsRepository(userId),
    };
  }
}

export const supabaseCloudLayer = new SupabaseCloudLayerImpl();
