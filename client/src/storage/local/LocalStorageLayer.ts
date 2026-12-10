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
import {
  DEFAULT_BUDGETS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_SETTINGS,
  gatherApplicationData,
} from "@/utils/backupRestore";
import {
  DEFAULT_INVENTORY_CATEGORIES,
  HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
} from "@/utils/categoryStorage";
import {
  ELECTRICITY_UPDATED_EVENT,
  STORAGE_BASE_ELECTRICITY_DELETED_EXPENSES,
} from "@/utils/electricityStorage";
import {
  HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT,
  HOME_INVENTORY_UPDATED_EVENT,
} from "@/utils/homeInventoryStorage";
import {
  createEmptyNotificationsState,
  loadNotificationsStore,
  NOTIFICATIONS_UPDATED_EVENT,
  saveNotificationsStore,
} from "@/utils/notificationsEngine";
import { SAVINGS_GOALS_UPDATED_EVENT } from "@/utils/savingsGoalsStorage";
import { SHOPPING_CHECKLISTS_UPDATED_EVENT } from "@/utils/shoppingChecklistStorage";
import {
  DASHBOARD_PREFS_UPDATED_EVENT,
  loadDashboardCardOrder,
  normalizeDashboardCardOrder,
  saveDashboardCardOrder,
} from "@/components/dashboard/dashboardCardConfig";
import { PREFERENCES_HYDRATED_EVENT, STORAGE_KEY_THEME } from "@/utils/themeContext";
import { LANGUAGE_STORAGE_KEY } from "@/i18n/types";
import { isSupportedLanguage, setStoredLanguage } from "@/i18n/helpers";
import type { StoredTabMonthState } from "@/utils/tabMonthStorage";
import {
  STORAGE_BASE_BUDGETS,
  STORAGE_BASE_CATEGORIES,
  STORAGE_BASE_DASHBOARD_CARD_ORDER,
  STORAGE_BASE_DEFAULTS_INITIALIZED,
  STORAGE_BASE_ELECTRICITY_HISTORY,
  STORAGE_BASE_ELECTRICITY_LAST,
  STORAGE_BASE_EXPENSES_MONTH,
  STORAGE_BASE_HOME_INVENTORY,
  STORAGE_BASE_INCOME_MONTH,
  STORAGE_BASE_INVENTORY_CATEGORIES,
  STORAGE_BASE_INVENTORY_MOVEMENTS,
  STORAGE_BASE_MONTHLY,
  STORAGE_BASE_NOTIFICATIONS,
  STORAGE_BASE_RECURRENCE_DISMISSED,
  STORAGE_BASE_RECURRING_INCOMES,
  STORAGE_BASE_SAVINGS,
  STORAGE_BASE_SAVINGS_GOALS,
  STORAGE_BASE_SETTINGS,
  STORAGE_BASE_SHOPPING_CHECKLISTS,
  STORAGE_BASE_TOTAL_BUDGET,
  userStorage,
} from "@/utils/userStorage";
import type {
  FullWorkspaceSnapshot,
  IBudgetForceRepositories,
  IBudgetRepository,
  ICalendarEventsRepository,
  ICategoryRepository,
  IElectricityRepository,
  IExpenseRepository,
  IIncomeRepository,
  IInventoryRepository,
  ILocalStorageLayer,
  INotificationsRepository,
  IRecurringIncomeRepository,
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

export class LocalRecurringIncomeRepository implements IRecurringIncomeRepository {
  readonly domain = "recurring_incomes" as const;

  async read(userId: string): Promise<RepositoryReadResult<RecurringIncomeTemplate[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<RecurringIncomeTemplate[]>(
      STORAGE_BASE_RECURRING_INCOMES,
      [],
      uid
    );
    return makeReadResult(Array.isArray(data) ? data : [], uid);
  }

  async write(
    userId: string,
    payload: RecurringIncomeTemplate[]
  ): Promise<RepositoryWriteResult<RecurringIncomeTemplate[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_RECURRING_INCOMES, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalCalendarEventsRepository implements ICalendarEventsRepository {
  readonly domain = "calendar_events" as const;

  async read(userId: string): Promise<RepositoryReadResult<string[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<string[]>(STORAGE_BASE_RECURRENCE_DISMISSED, [], uid);
    return makeReadResult(Array.isArray(data) ? data : [], uid);
  }

  async write(
    userId: string,
    payload: string[]
  ): Promise<RepositoryWriteResult<string[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_RECURRENCE_DISMISSED, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalSavingsRepository implements ISavingsRepository {
  readonly domain = "savings" as const;

  async read(userId: string): Promise<RepositoryReadResult<IncomeItem[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<IncomeItem[]>(STORAGE_BASE_SAVINGS, [], uid);
    return makeReadResult(Array.isArray(data) ? data : [], uid);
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
    return makeReadResult(Array.isArray(data) ? data : [], uid);
  }

  async writeGoals(
    userId: string,
    payload: SavingsGoal[]
  ): Promise<RepositoryWriteResult<SavingsGoal[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_SAVINGS_GOALS, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalBudgetRepository implements IBudgetRepository {
  readonly domain = "budgets" as const;

  async read(userId: string): Promise<RepositoryReadResult<BudgetConfig[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<BudgetConfig[]>(STORAGE_BASE_BUDGETS, DEFAULT_BUDGETS, uid);
    return makeReadResult(Array.isArray(data) ? data : DEFAULT_BUDGETS, uid);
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

export class LocalCategoryRepository implements ICategoryRepository {
  readonly domain = "categories" as const;

  async read(userId: string): Promise<RepositoryReadResult<CategoriesStore>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<CategoriesStore>(
      STORAGE_BASE_CATEGORIES,
      {
        expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
        incomeCategories: DEFAULT_INCOME_CATEGORIES,
      },
      uid
    );
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: CategoriesStore
  ): Promise<RepositoryWriteResult<CategoriesStore>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_CATEGORIES, payload, uid);
    return makeWriteResult(payload, uid);
  }

  async readInventoryCategories(
    userId: string
  ): Promise<RepositoryReadResult<ExpenseCategory[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<ExpenseCategory[]>(
      STORAGE_BASE_INVENTORY_CATEGORIES,
      DEFAULT_INVENTORY_CATEGORIES,
      uid
    );
    return makeReadResult(Array.isArray(data) ? data : DEFAULT_INVENTORY_CATEGORIES, uid);
  }

  async writeInventoryCategories(
    userId: string,
    payload: ExpenseCategory[]
  ): Promise<RepositoryWriteResult<ExpenseCategory[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_INVENTORY_CATEGORIES, payload, uid);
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
    return makeReadResult(Array.isArray(data) ? data : [], uid);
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
    return makeReadResult(Array.isArray(data) ? data : [], uid);
  }

  async writeMovements(
    userId: string,
    payload: InventoryMovementRecord[]
  ): Promise<RepositoryWriteResult<InventoryMovementRecord[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_INVENTORY_MOVEMENTS, payload, uid);
    return makeWriteResult(payload, uid);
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
    return makeReadResult(Array.isArray(data) ? data : [], uid);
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

export class LocalElectricityRepository implements IElectricityRepository {
  readonly domain = "electricity" as const;

  async read(userId: string): Promise<RepositoryReadResult<ElectricityRecord[]>> {
    const uid = resolveUid(userId);
    const data = userStorage.getJSON<ElectricityRecord[]>(
      STORAGE_BASE_ELECTRICITY_HISTORY,
      [],
      uid
    );
    return makeReadResult(Array.isArray(data) ? data : [], uid);
  }

  async write(
    userId: string,
    payload: ElectricityRecord[]
  ): Promise<RepositoryWriteResult<ElectricityRecord[]>> {
    const uid = resolveUid(userId);
    userStorage.setJSON(STORAGE_BASE_ELECTRICITY_HISTORY, payload, uid);
    return makeWriteResult(payload, uid);
  }
}

export class LocalNotificationsRepository implements INotificationsRepository {
  readonly domain = "notifications" as const;

  async read(userId: string): Promise<RepositoryReadResult<NotificationsStoreState>> {
    const uid = resolveUid(userId);
    const data = loadNotificationsStore(uid);
    return makeReadResult(data, uid);
  }

  async write(
    userId: string,
    payload: NotificationsStoreState
  ): Promise<RepositoryWriteResult<NotificationsStoreState>> {
    const uid = resolveUid(userId);
    const saved = saveNotificationsStore(payload, uid, { markDirty: false });
    return makeWriteResult(saved, uid);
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

function readGlobalThemeOrNull(): AppSettings["theme"] | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const val = window.localStorage.getItem(STORAGE_KEY_THEME);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {
    // ignore
  }
  return null;
}

function readGlobalLanguageOrNull(): string | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const val = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (val && isSupportedLanguage(val)) return val;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Checks whether local cache holds any meaningful domain data worth migrating to Supabase
 * on first cloud activation (covers transactions, goals, budgets, custom categories, inventory,
 * checklists, electricity history, notifications, and dismissed recurrences).
 */
export function hasAnyLocalDataForCloudMigration(uid?: string): boolean {
  const targetUid = resolveUid(uid);
  if (!userStorage.isEmpty(targetUid)) return true;

  const goals = userStorage.getJSON<SavingsGoal[]>(STORAGE_BASE_SAVINGS_GOALS, [], targetUid);
  if (Array.isArray(goals) && goals.length > 0) return true;

  const budgets = userStorage.getJSON<BudgetConfig[]>(STORAGE_BASE_BUDGETS, [], targetUid);
  if (Array.isArray(budgets) && budgets.length > 0) return true;

  const totalBudgetRaw = userStorage.getItem(STORAGE_BASE_TOTAL_BUDGET, targetUid);
  if (totalBudgetRaw && Number(totalBudgetRaw) > 0) return true;

  const dismissed = userStorage.getJSON<string[]>(
    STORAGE_BASE_RECURRENCE_DISMISSED,
    [],
    targetUid
  );
  if (Array.isArray(dismissed) && dismissed.length > 0) return true;

  const notifications = loadNotificationsStore(targetUid);
  if (
    notifications.notifications.length > 0 ||
    Object.keys(notifications.suppressedKeys || {}).length > 0
  ) {
    return true;
  }

  const deletedElec = userStorage.getJSON<string[]>(
    STORAGE_BASE_ELECTRICITY_DELETED_EXPENSES,
    [],
    targetUid
  );
  if (Array.isArray(deletedElec) && deletedElec.length > 0) return true;

  const cats = userStorage.getJSON<CategoriesStore | null>(STORAGE_BASE_CATEGORIES, null, targetUid);
  if (cats) {
    const hasCustomCat =
      (Array.isArray(cats.expenseCategories) &&
        cats.expenseCategories.some((c) => c?.isCustom)) ||
      (Array.isArray(cats.incomeCategories) &&
        cats.incomeCategories.some((c) => c?.isCustom));
    if (hasCustomCat) return true;
  }

  const invCats = userStorage.getJSON<ExpenseCategory[] | null>(
    STORAGE_BASE_INVENTORY_CATEGORIES,
    null,
    targetUid
  );
  if (Array.isArray(invCats) && invCats.some((c) => c?.isCustom)) {
    return true;
  }

  return false;
}

/**
 * Concrete Local Storage Layer implementation — serves as the fast synchronous Offline Cache Layer.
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

  readWorkspaceSnapshot(uid?: string): FullWorkspaceSnapshot {
    const targetUid = resolveUid(uid);
    const monthlyRecords = userStorage.getJSON<Record<string, MonthlyRecord>>(
      STORAGE_BASE_MONTHLY,
      {},
      targetUid
    );
    const recurringIncomes = userStorage.getJSON<RecurringIncomeTemplate[]>(
      STORAGE_BASE_RECURRING_INCOMES,
      [],
      targetUid
    );
    const dismissedRecurrences = userStorage.getJSON<string[]>(
      STORAGE_BASE_RECURRENCE_DISMISSED,
      [],
      targetUid
    );
    const savings = userStorage.getJSON<IncomeItem[]>(
      STORAGE_BASE_SAVINGS,
      [],
      targetUid
    );
    const savingsGoals = userStorage.getJSON<SavingsGoal[]>(
      STORAGE_BASE_SAVINGS_GOALS,
      [],
      targetUid
    );

    let budgets = userStorage.getJSON<BudgetConfig[]>(
      STORAGE_BASE_BUDGETS,
      DEFAULT_BUDGETS,
      targetUid
    );
    if (!Array.isArray(budgets)) budgets = [];
    const totalBudgetRaw = userStorage.getItem(STORAGE_BASE_TOTAL_BUDGET, targetUid);
    const parsedTotalBudget = totalBudgetRaw ? Number(totalBudgetRaw) : NaN;
    const totalFromList = budgets.find(
      (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
    )?.monthlyLimit;
    const totalMonthlyBudget =
      Number.isFinite(parsedTotalBudget) && parsedTotalBudget > 0
        ? parsedTotalBudget
        : typeof totalFromList === "number" && totalFromList > 0
        ? totalFromList
        : null;

    const rawCategories = userStorage.getJSON<CategoriesStore | null>(
      STORAGE_BASE_CATEGORIES,
      null,
      targetUid
    );
    const categories: CategoriesStore = {
      expenseCategories:
        Array.isArray(rawCategories?.expenseCategories) &&
        rawCategories.expenseCategories.length > 0
          ? rawCategories.expenseCategories
          : DEFAULT_EXPENSE_CATEGORIES,
      incomeCategories:
        Array.isArray(rawCategories?.incomeCategories) &&
        rawCategories.incomeCategories.length > 0
          ? rawCategories.incomeCategories
          : DEFAULT_INCOME_CATEGORIES,
    };

    const rawInvCats = userStorage.getJSON<ExpenseCategory[] | null>(
      STORAGE_BASE_INVENTORY_CATEGORIES,
      null,
      targetUid
    );
    const inventoryCategories =
      Array.isArray(rawInvCats) && rawInvCats.length > 0
        ? rawInvCats
        : DEFAULT_INVENTORY_CATEGORIES;

    const homeInventory = userStorage.getJSON<HomeInventoryItem[]>(
      STORAGE_BASE_HOME_INVENTORY,
      [],
      targetUid
    );
    const inventoryMovements = userStorage.getJSON<InventoryMovementRecord[]>(
      STORAGE_BASE_INVENTORY_MOVEMENTS,
      [],
      targetUid
    );
    const shoppingChecklists = userStorage.getJSON<ShoppingChecklist[]>(
      STORAGE_BASE_SHOPPING_CHECKLISTS,
      [],
      targetUid
    );
    const electricityHistory = userStorage.getJSON<ElectricityRecord[]>(
      STORAGE_BASE_ELECTRICITY_HISTORY,
      [],
      targetUid
    );
    const electricityLastReadings = userStorage.getJSON<ElectricityInputs | null>(
      STORAGE_BASE_ELECTRICITY_LAST,
      null,
      targetUid
    );
    const deletedElectricityExpenseIds = userStorage.getJSON<string[]>(
      STORAGE_BASE_ELECTRICITY_DELETED_EXPENSES,
      [],
      targetUid
    );
    const notifications = loadNotificationsStore(targetUid) || createEmptyNotificationsState();

    const storedSettings = userStorage.getJSON<Partial<AppSettings> | null>(
      STORAGE_BASE_SETTINGS,
      null,
      targetUid
    );
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(storedSettings && typeof storedSettings === "object" ? storedSettings : {}),
    };
    // Ensure theme & language match active browser preferences if user hasn't stored them yet
    if (!storedSettings?.theme) {
      const globalTheme = readGlobalThemeOrNull();
      if (globalTheme) settings.theme = globalTheme;
    }
    if (!storedSettings?.language) {
      const globalLang = readGlobalLanguageOrNull();
      if (globalLang) settings.language = globalLang;
    }

    const dashboardCardOrder = loadDashboardCardOrder(targetUid);
    const expensesSelectedMonth = userStorage.getJSON<StoredTabMonthState | null>(
      STORAGE_BASE_EXPENSES_MONTH,
      null,
      targetUid
    );
    const incomeSelectedMonth = userStorage.getJSON<StoredTabMonthState | null>(
      STORAGE_BASE_INCOME_MONTH,
      null,
      targetUid
    );

    return {
      monthlyRecords:
        monthlyRecords && typeof monthlyRecords === "object" ? monthlyRecords : {},
      recurringIncomes: Array.isArray(recurringIncomes) ? recurringIncomes : [],
      dismissedRecurrences: Array.isArray(dismissedRecurrences) ? dismissedRecurrences : [],
      savings: Array.isArray(savings) ? savings : [],
      savingsGoals: Array.isArray(savingsGoals) ? savingsGoals : [],
      budgets,
      totalMonthlyBudget,
      categories,
      inventoryCategories,
      homeInventory: Array.isArray(homeInventory) ? homeInventory : [],
      inventoryMovements: Array.isArray(inventoryMovements) ? inventoryMovements : [],
      shoppingChecklists: Array.isArray(shoppingChecklists) ? shoppingChecklists : [],
      electricityHistory: Array.isArray(electricityHistory) ? electricityHistory : [],
      electricityLastReadings:
        electricityLastReadings && typeof electricityLastReadings === "object"
          ? electricityLastReadings
          : null,
      deletedElectricityExpenseIds: Array.isArray(deletedElectricityExpenseIds)
        ? deletedElectricityExpenseIds
        : [],
      notifications,
      settings,
      dashboardCardOrder,
      expensesSelectedMonth,
      incomeSelectedMonth,
      localUpdatedAt: userStorage.getLocalUpdatedAt(targetUid),
    };
  }

  writeWorkspaceSnapshot(
    snapshot: FullWorkspaceSnapshot,
    uid?: string,
    options?: { markDirty?: boolean; emitEvents?: boolean }
  ): void {
    const targetUid = resolveUid(uid);
    const markDirty = options?.markDirty === true;
    const emitEvents = options?.emitEvents !== false;

    userStorage.setJSON(STORAGE_BASE_MONTHLY, snapshot.monthlyRecords || {}, targetUid);
    userStorage.setJSON(
      STORAGE_BASE_RECURRING_INCOMES,
      snapshot.recurringIncomes || [],
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_RECURRENCE_DISMISSED,
      snapshot.dismissedRecurrences || [],
      targetUid
    );
    userStorage.setJSON(STORAGE_BASE_SAVINGS, snapshot.savings || [], targetUid);
    userStorage.setJSON(
      STORAGE_BASE_SAVINGS_GOALS,
      snapshot.savingsGoals || [],
      targetUid
    );

    const normalizedBudgets = Array.isArray(snapshot.budgets) ? [...snapshot.budgets] : [];
    if (
      snapshot.totalMonthlyBudget &&
      snapshot.totalMonthlyBudget > 0 &&
      !normalizedBudgets.some(
        (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
      )
    ) {
      normalizedBudgets.unshift({
        id: "total_monthly",
        categoryName: "__TOTAL_MONTHLY__",
        monthlyLimit: snapshot.totalMonthlyBudget,
        period: "monthly",
      });
    }
    userStorage.setJSON(STORAGE_BASE_BUDGETS, normalizedBudgets, targetUid);

    const resolvedTotal =
      snapshot.totalMonthlyBudget ??
      normalizedBudgets.find(
        (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
      )?.monthlyLimit ??
      null;
    if (resolvedTotal && resolvedTotal > 0) {
      userStorage.setItem(STORAGE_BASE_TOTAL_BUDGET, String(resolvedTotal), targetUid);
    } else {
      userStorage.removeItem(STORAGE_BASE_TOTAL_BUDGET, targetUid);
    }

    userStorage.setJSON(
      STORAGE_BASE_CATEGORIES,
      snapshot.categories || {
        expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
        incomeCategories: DEFAULT_INCOME_CATEGORIES,
      },
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_INVENTORY_CATEGORIES,
      snapshot.inventoryCategories?.length
        ? snapshot.inventoryCategories
        : DEFAULT_INVENTORY_CATEGORIES,
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_HOME_INVENTORY,
      snapshot.homeInventory || [],
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_INVENTORY_MOVEMENTS,
      snapshot.inventoryMovements || [],
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_SHOPPING_CHECKLISTS,
      snapshot.shoppingChecklists || [],
      targetUid
    );
    userStorage.setJSON(
      STORAGE_BASE_ELECTRICITY_HISTORY,
      snapshot.electricityHistory || [],
      targetUid
    );

    if (snapshot.electricityLastReadings) {
      userStorage.setJSON(
        STORAGE_BASE_ELECTRICITY_LAST,
        snapshot.electricityLastReadings,
        targetUid
      );
    } else {
      userStorage.removeItem(STORAGE_BASE_ELECTRICITY_LAST, targetUid);
    }

    userStorage.setJSON(
      STORAGE_BASE_ELECTRICITY_DELETED_EXPENSES,
      snapshot.deletedElectricityExpenseIds || [],
      targetUid
    );

    saveNotificationsStore(
      snapshot.notifications || createEmptyNotificationsState(),
      targetUid,
      { markDirty: false }
    );

    const mergedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(snapshot.settings || {}),
    };
    userStorage.setJSON(STORAGE_BASE_SETTINGS, mergedSettings, targetUid);

    const cardOrder = normalizeDashboardCardOrder(snapshot.dashboardCardOrder);
    saveDashboardCardOrder(cardOrder, {
      markDirty: false,
      emitEvent: false,
      specificUid: targetUid,
    });

    if (snapshot.expensesSelectedMonth) {
      userStorage.setJSON(
        STORAGE_BASE_EXPENSES_MONTH,
        snapshot.expensesSelectedMonth,
        targetUid
      );
    }
    if (snapshot.incomeSelectedMonth) {
      userStorage.setJSON(
        STORAGE_BASE_INCOME_MONTH,
        snapshot.incomeSelectedMonth,
        targetUid
      );
    }

    userStorage.setItem(STORAGE_BASE_DEFAULTS_INITIALIZED, "true", targetUid);

    if (typeof window !== "undefined") {
      if (
        mergedSettings.theme === "light" ||
        mergedSettings.theme === "dark" ||
        mergedSettings.theme === "system"
      ) {
        try {
          window.localStorage?.setItem(STORAGE_KEY_THEME, mergedSettings.theme);
        } catch {
          // ignore
        }
      }
      if (isSupportedLanguage(mergedSettings.language)) {
        setStoredLanguage(mergedSettings.language);
      }
    }

    if (markDirty) {
      userStorage.markLocalModified(targetUid, snapshot.localUpdatedAt || undefined);
    } else if (snapshot.localUpdatedAt) {
      userStorage.setLocalUpdatedAt(snapshot.localUpdatedAt, targetUid);
    }

    if (emitEvents && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(PREFERENCES_HYDRATED_EVENT, {
          detail: {
            theme: mergedSettings.theme,
            language: mergedSettings.language,
          },
        })
      );
      window.dispatchEvent(new CustomEvent(DASHBOARD_PREFS_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent("homebudget:budgets-updated"));
      window.dispatchEvent(new CustomEvent(SAVINGS_GOALS_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(SHOPPING_CHECKLISTS_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(ELECTRICITY_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent("homebudget:data-restored"));
    }
  }

  exportLocalSnapshot(owner?: { uid?: string | null; email?: string | null }): BackupData {
    return gatherApplicationData(owner);
  }

  getRepositories(_uid?: string): IBudgetForceRepositories {
    return {
      expenses: new LocalExpenseRepository(),
      income: new LocalIncomeRepository(),
      recurringIncomes: new LocalRecurringIncomeRepository(),
      calendarEvents: new LocalCalendarEventsRepository(),
      savings: new LocalSavingsRepository(),
      budgets: new LocalBudgetRepository(),
      categories: new LocalCategoryRepository(),
      inventory: new LocalInventoryRepository(),
      shoppingLists: new LocalShoppingListRepository(),
      electricity: new LocalElectricityRepository(),
      notifications: new LocalNotificationsRepository(),
      settings: new LocalSettingsRepository(),
    };
  }
}

export const localStorageLayer = new LocalStorageLayerImpl();
