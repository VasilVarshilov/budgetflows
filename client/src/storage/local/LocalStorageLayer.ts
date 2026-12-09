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
import { gatherApplicationData, DEFAULT_SETTINGS, DEFAULT_BUDGETS } from "@/utils/backupRestore";
import {
  STORAGE_BASE_BUDGETS,
  STORAGE_BASE_HOME_INVENTORY,
  STORAGE_BASE_INVENTORY_MOVEMENTS,
  STORAGE_BASE_MONTHLY,
  STORAGE_BASE_SAVINGS,
  STORAGE_BASE_SAVINGS_GOALS,
  STORAGE_BASE_SETTINGS,
  STORAGE_BASE_SHOPPING_CHECKLISTS,
  userStorage,
} from "@/utils/userStorage";
import type {
  IBudgetForceRepositories,
  IBudgetRepository,
  IExpenseRepository,
  IIncomeRepository,
  IInventoryRepository,
  ILocalStorageLayer,
  ISavingsRepository,
  ISettingsRepository,
  IShoppingListRepository,
  RepositoryReadResult,
  RepositoryWriteResult,
} from "../interfaces";

function resolveUid(explicitUid?: string): string {
  return explicitUid || userStorage.getActiveUid();
}

function makeReadResult<T>(data: T, uid: string): RepositoryReadResult<T> {
  return {
    data,
    source: "local",
    updatedAt: userStorage.getLocalUpdatedAt(uid),
  };
}

function makeWriteResult<T>(data: T, uid: string): RepositoryWriteResult<T> {
  const updatedAt = userStorage.markLocalModified(uid);
  return {
    success: true,
    data,
    updatedAt,
    queuedForCloudSync: uid !== "guest",
  };
}

export class LocalExpenseRepository implements IExpenseRepository {
  readonly domain = "expenses" as const;

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<Record<string, MonthlyRecord>>(STORAGE_BASE_MONTHLY, {}, uid);
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_MONTHLY, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalIncomeRepository implements IIncomeRepository {
  readonly domain = "income" as const;

  async read(userId: string): Promise<RepositoryReadResult<Record<string, MonthlyRecord>>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<Record<string, MonthlyRecord>>(STORAGE_BASE_MONTHLY, {}, uid);
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: Record<string, MonthlyRecord>
  ): Promise<RepositoryWriteResult<Record<string, MonthlyRecord>>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_MONTHLY, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalSavingsRepository implements ISavingsRepository {
  readonly domain = "savings" as const;

  async read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<IncomeItem[]>(STORAGE_BASE_SAVINGS, [], uid);
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: IncomeItem[]
  ): Promise<RepositoryWriteResult<IncomeItem[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_SAVINGS, payload, uid);
    return makeWriteResult(payload, uid);
  }

  async readGoals(userId: string): Promise<RepositoryReadResult<SavingsGoal[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<SavingsGoal[]>(STORAGE_BASE_SAVINGS_GOALS, [], uid);
    return makeReadResult(data, uid);
  }
}

export class LocalBudgetRepository implements IBudgetRepository {
  readonly domain = "budgets" as const;

  async read(userId: string): Promise<RepositoryReadResult<BudgetConfig[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<BudgetConfig[]>(STORAGE_BASE_BUDGETS, DEFAULT_BUDGETS, uid);
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: BudgetConfig[]
  ): Promise<RepositoryWriteResult<BudgetConfig[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_BUDGETS, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalInventoryRepository implements IInventoryRepository {
  readonly domain = "inventory" as const;

  async read(userId: string): Promise<RepositoryReadResult<HomeInventoryItem[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<HomeInventoryItem[]>(
      STORAGE_BASE_HOME_INVENTORY,
      [],
      uid
    );
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: HomeInventoryItem[]
  ): Promise<RepositoryWriteResult<HomeInventoryItem[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_HOME_INVENTORY, payload, uid);
    return makeWriteResult(payload, uid);
  }

  async readMovements(
    userId: string
  ): Promise<RepositoryReadResult<InventoryMovementRecord[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<InventoryMovementRecord[]>(
      STORAGE_BASE_INVENTORY_MOVEMENTS,
      [],
      uid
    );
    return makeReadResult(data, uid);
  }
}

export class LocalShoppingListRepository implements IShoppingListRepository {
  readonly domain = "shopping_lists" as const;

  async read(userId: string): Promise<RepositoryReadResult<ShoppingChecklist[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<ShoppingChecklist[]>(
      STORAGE_BASE_SHOPPING_CHECKLISTS,
      [],
      uid
    );
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: ShoppingChecklist[]
  ): Promise<RepositoryWriteResult<ShoppingChecklist[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_SHOPPING_CHECKLISTS, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalSettingsRepository implements ISettingsRepository {
  readonly domain = "settings" as const;

  async read(userId: string): Promise<RepositoryReadResult<AppSettings>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<AppSettings>(
      STORAGE_BASE_SETTINGS,
      DEFAULT_SETTINGS,
      uid
    );
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: AppSettings
  ): Promise<RepositoryWriteResult<AppSettings>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_SETTINGS, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

/**
 * Concrete Local Storage Layer implementation backed by account-isolated `userStorage`.
 */
export class LocalStorageLayerImpl implements ILocalStorageLayer {
  readonly layerName = "local_storage" as const;

  getActiveUid(): string {
    return userStorage.getActiveUid();
  }

  setActiveUid(uid: string | null | undefined): string {
    return userStorage.setActiveUid(uid);
  }

  getUpdatedAt(uid?: string): string | null {
    return userStorage.getLocalUpdatedAt(uid);
  }

  isEmpty(uid?: string): boolean {
    return userStorage.isEmpty(uid);
  }

  exportLocalSnapshot(owner?: { uid?: string | null; email?: string | null }): BackupData {
    return gatherApplicationData(owner);
  }

  getRepositories(_uid?: string): IBudgetForceRepositories {
    return {
      expenses: new LocalExpenseRepository(),
      income: new LocalIncomeRepository(),
      savings: new LocalSavingsRepository(),
      budgets: new LocalBudgetRepository(),
      inventory: new LocalInventoryRepository(),
      shoppingLists: new LocalShoppingListRepository(),
      settings: new LocalSettingsRepository(),
    };
  }
}

export const localStorageLayer = new LocalStorageLayerImpl();
