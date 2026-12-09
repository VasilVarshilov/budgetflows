import {
  MonthlyRecord,
  IncomeItem,
  ExpenseItem,
  ElectricityRecord,
  ElectricityInputs,
  ExpenseCategory,
  AppSettings,
  BudgetConfig,
  CategoriesStore,
  BackupData,
  RecurringIncomeTemplate,
  ShoppingChecklist,
  HomeInventoryItem,
  InventoryMovementRecord,
} from "@/types";
import {
  userStorage,
  STORAGE_BASE_MONTHLY,
  STORAGE_BASE_SAVINGS,
  STORAGE_BASE_ELECTRICITY_LAST,
  STORAGE_BASE_ELECTRICITY_HISTORY,
  STORAGE_BASE_CATEGORIES,
  STORAGE_BASE_BUDGETS,
  STORAGE_BASE_TOTAL_BUDGET,
  STORAGE_BASE_SETTINGS,
  STORAGE_BASE_RECURRING_INCOMES,
  STORAGE_BASE_SHOPPING_CHECKLISTS,
  STORAGE_BASE_HOME_INVENTORY,
  STORAGE_BASE_INVENTORY_CATEGORIES,
  STORAGE_BASE_INVENTORY_MOVEMENTS,
} from "./userStorage";
import { migrateAndSyncBudgets } from "./budgetStorage";
import {
  DEFAULT_INVENTORY_CATEGORIES,
  HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
} from "./categoryStorage";
import {
  normalizeShoppingChecklist,
  SHOPPING_CHECKLISTS_UPDATED_EVENT,
} from "./shoppingChecklistStorage";
import {
  normalizeHomeInventoryItem,
  normalizeInventoryMovement,
  HOME_INVENTORY_UPDATED_EVENT,
  HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT,
} from "./homeInventoryStorage";
import { t } from "@/i18n/helpers";

// Legacy Storage Key Constants (kept exported for reference compatibility)
export const STORAGE_KEY_MONTHLY = "HomeBudget_Data";
export const STORAGE_KEY_SAVINGS = "HomeBudget_GlobalSavings";
export const STORAGE_KEY_ELECTRICITY_LAST = "HomeBudget_ElectricityLastReadings";
export const STORAGE_KEY_CATEGORIES = "HomeBudget_Categories";
export const STORAGE_KEY_BUDGETS = "HomeBudget_Budgets";
export const STORAGE_KEY_SETTINGS = "HomeBudget_Settings";

// Default Settings
export const DEFAULT_SETTINGS: AppSettings = {
  currency: "EUR",
  language: "en",
  theme: "system",
  autoSaveElectricity: true,
  defaultPriceT1: "0.15458",
  defaultPriceT2: "0.09226",
  notificationReminder: true,
  savingsTargetPercent: 20,
};

// Default Categories
export const DEFAULT_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  { id: "water", name: "Вода", iconName: "Droplets", colorClass: "bg-blue-100 text-blue-500" },
  { id: "electricity", name: "Ток", iconName: "Zap", colorClass: "bg-yellow-100 text-yellow-600" },
  { id: "fuel", name: "Гориво", iconName: "Fuel", colorClass: "bg-red-100 text-red-500" },
  { id: "car", name: "Кола", iconName: "Car", colorClass: "bg-zinc-100 text-zinc-600" },
  { id: "food", name: "Храна", iconName: "Utensils", colorClass: "bg-orange-100 text-orange-500" },
  { id: "hair", name: "Фризьор", iconName: "Scissors", colorClass: "bg-purple-100 text-purple-500" },
  { id: "restaurant", name: "Ресторант", iconName: "UtensilsCrossed", colorClass: "bg-yellow-100 text-yellow-600" },
  { id: "cinema", name: "Кино", iconName: "Film", colorClass: "bg-indigo-100 text-indigo-500" },
  { id: "pharmacy", name: "Аптека", iconName: "Pill", colorClass: "bg-emerald-100 text-emerald-600" },
  { id: "pets", name: "Домашни любимци", iconName: "PawPrint", colorClass: "bg-amber-100 text-amber-600" },
  { id: "cleaning", name: "Почистване", iconName: "Sparkles", colorClass: "bg-cyan-100 text-cyan-500" },
  { id: "clothes", name: "Дрехи", iconName: "Shirt", colorClass: "bg-pink-100 text-pink-500" },
  { id: "cosmetics", name: "Козметика", iconName: "Heart", colorClass: "bg-rose-100 text-rose-500" },
  { id: "gifts", name: "Подаръци", iconName: "Gift", colorClass: "bg-fuchsia-100 text-fuchsia-500" },
  { id: "education", name: "Образование", iconName: "GraduationCap", colorClass: "bg-blue-100 text-blue-500" },
  { id: "health", name: "Здраве", iconName: "Heart", colorClass: "bg-red-50 text-red-600" },
  { id: "transport", name: "Транспорт", iconName: "Bus", colorClass: "bg-slate-100 text-slate-600" },
  { id: "other", name: "Други", iconName: "ShoppingBag", colorClass: "bg-emerald-100 text-emerald-500" },
];

export const DEFAULT_INCOME_CATEGORIES: ExpenseCategory[] = [
  { id: "salary", name: "Заплата", iconName: "Briefcase", colorClass: "bg-emerald-100 text-emerald-600" },
  { id: "bonus", name: "Бонус", iconName: "Sparkles", colorClass: "bg-amber-100 text-amber-600" },
  { id: "freelance", name: "Фрийланс", iconName: "Laptop", colorClass: "bg-blue-100 text-blue-600" },
  { id: "dividends", name: "Дивиденти", iconName: "TrendingUp", colorClass: "bg-purple-100 text-purple-600" },
  { id: "rental", name: "Наем", iconName: "Home", colorClass: "bg-teal-100 text-teal-600" },
  { id: "interest", name: "Лихви", iconName: "Landmark", colorClass: "bg-indigo-100 text-indigo-600" },
  { id: "gift", name: "Подарък", iconName: "Gift", colorClass: "bg-pink-100 text-pink-500" },
  { id: "refund", name: "Възстановяване", iconName: "RotateCcw", colorClass: "bg-cyan-100 text-cyan-600" },
  { id: "other_income", name: "Други", iconName: "Wallet", colorClass: "bg-slate-100 text-slate-600" },
];

export const DEFAULT_BUDGETS: BudgetConfig[] = [];

/**
 * Reads safe JSON from account-isolated userStorage with fallback
 */
function readStorageSafe<T>(baseKey: string, fallback: T): T {
  return userStorage.getJSON<T>(baseKey, fallback);
}

/**
 * Verifies whether a backup belongs to the currently authenticated user.
 */
export function validateBackupOwnership(
  backup: BackupData,
  currentUser: { uid: string; email?: string | null } | null
): { allowed: boolean; reason?: string } {
  if (!currentUser) {
    return { allowed: true };
  }

  const backupEmail = backup.ownerEmail?.trim().toLowerCase() || "";
  const currentEmail = currentUser.email?.trim().toLowerCase() || "";

  if (backupEmail && currentEmail) {
    if (backupEmail !== currentEmail) {
      return {
        allowed: false,
        reason: t("syncErrors.ownershipMismatchEmail", {
          ownerEmail: backup.ownerEmail!,
          currentEmail: currentUser.email!,
        }),
      };
    }
    return { allowed: true };
  }

  if (backup.ownerUid && backup.ownerUid !== currentUser.uid) {
    return {
      allowed: false,
      reason: t("syncErrors.ownershipOtherAccount"),
    };
  }

  return { allowed: true };
}

/**
 * Gathers complete application data from account-isolated userStorage across all modules.
 */
export function gatherApplicationData(owner?: {
  uid?: string | null;
  email?: string | null;
}): BackupData {
  const activeUid = userStorage.getActiveUid();
  const effectiveOwnerUid =
    owner?.uid || (activeUid !== "guest" ? activeUid : undefined);

  // 1. Monthly Records (containing Expenses and per-month Incomes)
  const monthlyRecords = readStorageSafe<Record<string, MonthlyRecord>>(
    STORAGE_BASE_MONTHLY,
    {}
  );

  // 2. Savings & Global Income transactions
  const savings = readStorageSafe<IncomeItem[]>(STORAGE_BASE_SAVINGS, []);

  // 3. Electricity History & Last Inputs
  const electricityHistory = readStorageSafe<ElectricityRecord[]>(
    STORAGE_BASE_ELECTRICITY_HISTORY,
    []
  );
  const electricityLastReadings = readStorageSafe<ElectricityInputs | undefined>(
    STORAGE_BASE_ELECTRICITY_LAST,
    undefined
  );

  // 4. Categories (expense + income)
  const categories = readStorageSafe<CategoriesStore>(STORAGE_BASE_CATEGORIES, {
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
    incomeCategories: DEFAULT_INCOME_CATEGORIES,
  });

  // 5. Budgets (preserve total monthly budget item if stored separately)
  let budgets = readStorageSafe<BudgetConfig[]>(
    STORAGE_BASE_BUDGETS,
    DEFAULT_BUDGETS
  );
  const storedTotalBudget = userStorage.getItem(STORAGE_BASE_TOTAL_BUDGET);
  if (
    storedTotalBudget &&
    !budgets.some(
      (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
    )
  ) {
    const parsedTotal = parseFloat(storedTotalBudget);
    if (!isNaN(parsedTotal) && parsedTotal > 0) {
      budgets = [
        {
          id: "total_monthly",
          categoryName: "__TOTAL_MONTHLY__",
          monthlyLimit: parsedTotal,
          period: "monthly",
        },
        ...budgets,
      ];
    }
  }

  // 6. Settings
  const settings = readStorageSafe<AppSettings>(
    STORAGE_BASE_SETTINGS,
    DEFAULT_SETTINGS
  );

  // 7. Recurring Incomes
  const recurringIncomes = readStorageSafe<RecurringIncomeTemplate[]>(
    STORAGE_BASE_RECURRING_INCOMES,
    []
  );

  // 8. Shopping Checklists
  const shoppingChecklists = readStorageSafe<ShoppingChecklist[]>(
    STORAGE_BASE_SHOPPING_CHECKLISTS,
    []
  );

  // 9. Home Inventory, Inventory Categories & Movements
  const homeInventory = readStorageSafe<HomeInventoryItem[]>(
    STORAGE_BASE_HOME_INVENTORY,
    []
  );
  const inventoryCategories = readStorageSafe<ExpenseCategory[]>(
    STORAGE_BASE_INVENTORY_CATEGORIES,
    DEFAULT_INVENTORY_CATEGORIES
  );
  const inventoryMovements = readStorageSafe<InventoryMovementRecord[]>(
    STORAGE_BASE_INVENTORY_MOVEMENTS,
    []
  );

  // Compute Income list strictly from per-month explicit incomes (Savings are NOT income)
  const incomeList: IncomeItem[] = [];
  const seenIncomeIds = new Set<string>();

  // From monthly records
  Object.values(monthlyRecords).forEach((record) => {
    if (record.incomes && Array.isArray(record.incomes)) {
      record.incomes.forEach((inc) => {
        if (inc && inc.type !== "expense" && !seenIncomeIds.has(inc.id)) {
          seenIncomeIds.add(inc.id);
          incomeList.push(inc);
        }
      });
    }
  });

  // Count total expense items across all months
  let totalExpensesCount = 0;
  Object.values(monthlyRecords).forEach((record) => {
    if (record.expenses) {
      if (Array.isArray(record.expenses.fixed_expenses)) {
        totalExpensesCount += record.expenses.fixed_expenses.length;
      }
      if (Array.isArray(record.expenses.additional_expenses)) {
        totalExpensesCount += record.expenses.additional_expenses.length;
      }
    }
  });

  const monthsCovered = Object.keys(monthlyRecords);

  const nowIso = new Date().toISOString();
  const localDataUpdatedAt = userStorage.getLocalUpdatedAt(effectiveOwnerUid);

  // Update last backup date in settings
  const updatedSettings: AppSettings = {
    ...settings,
    lastBackupDate: nowIso,
  };

  return {
    version: "1.0",
    appName: "Budget Force 365",
    exportDate: nowIso,
    dataUpdatedAt: localDataUpdatedAt || nowIso,
    ...(effectiveOwnerUid ? { ownerUid: effectiveOwnerUid } : {}),
    ...(owner?.email ? { ownerEmail: owner.email } : {}),
    summary: {
      incomeCount: incomeList.length,
      expensesCount: totalExpensesCount,
      savingsCount: savings.length,
      electricityCount: electricityHistory.length,
      categoriesCount:
        categories.expenseCategories.length +
        categories.incomeCategories.length,
      budgetsCount: budgets.length,
      recurringIncomesCount: recurringIncomes.length,
      shoppingChecklistsCount: shoppingChecklists.length,
      homeInventoryCount: homeInventory.length,
      inventoryMovementsCount: inventoryMovements.length,
      monthsCovered,
    },
    data: {
      income: incomeList,
      expenses: {
        monthlyRecords,
        totalExpensesCount,
      },
      savings,
      electricityHistory,
      electricityLastReadings,
      categories,
      budgets,
      settings: updatedSettings,
      recurringIncomes,
      shoppingChecklists,
      homeInventory,
      inventoryCategories,
      inventoryMovements,
    },
  };
}

/**
 * Triggers a download of the full backup JSON file for the active user.
 */
export function exportBackupFile(owner?: {
  uid?: string | null;
  email?: string | null;
}): { filename: string; backup: BackupData } {
  const backup = gatherApplicationData(owner);

  // Save the updated lastBackupDate to account-isolated userStorage
  try {
    userStorage.setJSON(STORAGE_BASE_SETTINGS, backup.data.settings);
  } catch (e) {
    console.warn("Could not save settings timestamp:", e);
  }

  const jsonString = JSON.stringify(backup, null, 2);
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = `${String(now.getHours()).padStart(2, "0")}-${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  const filename = `BudgetForce365_Backup_${dateStr}_${timeStr}.json`;

  const blob = new Blob([jsonString], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { filename, backup };
}

export interface ValidationResult {
  isValid: boolean;
  errorMessage?: string;
  backup?: BackupData;
}

/**
 * Validates any uploaded JSON text to ensure it's a valid Budget Force 365 backup.
 * Normalizes both direct version 1.0 backups and legacy raw dumps.
 */
export function validateAndParseBackupFile(rawText: string): ValidationResult {
  if (!rawText || !rawText.trim()) {
    return {
      isValid: false,
      errorMessage: t("syncErrors.emptyFile"),
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText, (key, value) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        return undefined;
      }
      return value;
    });
  } catch (e) {
    return {
      isValid: false,
      errorMessage: t("syncErrors.invalidJson"),
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      isValid: false,
      errorMessage: t("syncErrors.invalidJsonObject"),
    };
  }

  // Check if it's our structured BackupData schema
  if (parsed.data && typeof parsed.data === "object") {
    const d = parsed.data;

    // Normalize monthly records
    const monthlyRecords =
      d.expenses?.monthlyRecords ||
      d.monthlyRecords ||
      (d.HomeBudget_Data ? d.HomeBudget_Data : {});

    // Normalize savings
    const savings = Array.isArray(d.savings)
      ? d.savings
      : Array.isArray(d.HomeBudget_GlobalSavings)
      ? d.HomeBudget_GlobalSavings
      : [];

    // Normalize electricity
    const electricityHistory = Array.isArray(d.electricityHistory)
      ? d.electricityHistory
      : Array.isArray(d.HomeBudget_ElectricityHistory)
      ? d.HomeBudget_ElectricityHistory
      : [];

    // Normalize income
    const income = Array.isArray(d.income) ? d.income : [];

    // Normalize categories
    const categories: CategoriesStore = {
      expenseCategories: Array.isArray(d.categories?.expenseCategories)
        ? d.categories.expenseCategories
        : DEFAULT_EXPENSE_CATEGORIES,
      incomeCategories: Array.isArray(d.categories?.incomeCategories)
        ? d.categories.incomeCategories
        : DEFAULT_INCOME_CATEGORIES,
    };

    // Normalize budgets
    const budgets: BudgetConfig[] = Array.isArray(d.budgets)
      ? d.budgets
      : DEFAULT_BUDGETS;

    // Normalize settings
    const settings: AppSettings =
      d.settings && typeof d.settings === "object"
        ? { ...DEFAULT_SETTINGS, ...d.settings }
        : DEFAULT_SETTINGS;

    // Normalize recurringIncomes
    const recurringIncomes: RecurringIncomeTemplate[] = Array.isArray(
      d.recurringIncomes
    )
      ? d.recurringIncomes
      : [];

    // Normalize shoppingChecklists
    const shoppingChecklists: ShoppingChecklist[] = Array.isArray(
      d.shoppingChecklists
    )
      ? d.shoppingChecklists
          .map((item: any) => normalizeShoppingChecklist(item))
          .filter((item: ShoppingChecklist | null): item is ShoppingChecklist => item !== null)
      : [];

    // Normalize homeInventory
    const homeInventory: HomeInventoryItem[] = Array.isArray(d.homeInventory)
      ? d.homeInventory
          .map((item: any) => normalizeHomeInventoryItem(item))
          .filter((item: HomeInventoryItem | null): item is HomeInventoryItem => item !== null)
      : [];

    // Normalize inventoryCategories & inventoryMovements
    const inventoryCategories: ExpenseCategory[] = Array.isArray(d.inventoryCategories)
      ? d.inventoryCategories
      : DEFAULT_INVENTORY_CATEGORIES;
    const inventoryMovements: InventoryMovementRecord[] = Array.isArray(d.inventoryMovements)
      ? d.inventoryMovements
          .map((mov: any) => normalizeInventoryMovement(mov))
          .filter((mov: InventoryMovementRecord | null): mov is InventoryMovementRecord => mov !== null)
      : [];

    let totalExpensesCount = 0;
    let totalMonthlyIncomesCount = 0;
    Object.values(monthlyRecords).forEach((record: any) => {
      if (record?.expenses) {
        if (Array.isArray(record.expenses.fixed_expenses)) {
          totalExpensesCount += record.expenses.fixed_expenses.length;
        }
        if (Array.isArray(record.expenses.additional_expenses)) {
          totalExpensesCount += record.expenses.additional_expenses.length;
        }
      }
      if (Array.isArray(record?.incomes)) {
        totalMonthlyIncomesCount += record.incomes.length;
      }
    });

    const monthsCovered = Object.keys(monthlyRecords);

    const normalizedBackup: BackupData = {
      version: parsed.version || "1.0",
      appName: parsed.appName || "Budget Force 365",
      exportDate: parsed.exportDate || new Date().toISOString(),
      ...(typeof parsed.dataUpdatedAt === "string"
        ? { dataUpdatedAt: parsed.dataUpdatedAt }
        : {}),
      ...(typeof parsed.ownerUid === "string" ? { ownerUid: parsed.ownerUid } : {}),
      ...(typeof parsed.ownerEmail === "string" ? { ownerEmail: parsed.ownerEmail } : {}),
      summary: {
        incomeCount:
          totalMonthlyIncomesCount > 0 ? totalMonthlyIncomesCount : income.length,
        expensesCount: totalExpensesCount,
        savingsCount: savings.length,
        electricityCount: electricityHistory.length,
        categoriesCount:
          categories.expenseCategories.length +
          categories.incomeCategories.length,
        budgetsCount: budgets.length,
        recurringIncomesCount: recurringIncomes.length,
        shoppingChecklistsCount: shoppingChecklists.length,
        homeInventoryCount: homeInventory.length,
        inventoryMovementsCount: inventoryMovements.length,
        monthsCovered,
      },
      data: {
        income,
        expenses: {
          monthlyRecords,
          totalExpensesCount,
        },
        savings,
        electricityHistory,
        electricityLastReadings: d.electricityLastReadings,
        categories,
        budgets,
        settings,
        recurringIncomes,
        shoppingChecklists,
        homeInventory,
        inventoryCategories,
        inventoryMovements,
      },
    };

    return { isValid: true, backup: normalizedBackup };
  }

  // Handle direct legacy key mapping (e.g. { HomeBudget_Data, HomeBudget_GlobalSavings, ... })
  if (
    parsed.HomeBudget_Data ||
    parsed.HomeBudget_GlobalSavings ||
    parsed.HomeBudget_ElectricityHistory
  ) {
    const monthlyRecords = parsed.HomeBudget_Data || {};
    const savings = Array.isArray(parsed.HomeBudget_GlobalSavings)
      ? parsed.HomeBudget_GlobalSavings
      : [];
    const electricityHistory = Array.isArray(parsed.HomeBudget_ElectricityHistory)
      ? parsed.HomeBudget_ElectricityHistory
      : [];

    let totalExpenses = 0;
    Object.values(monthlyRecords).forEach((record: any) => {
      if (record?.expenses) {
        if (Array.isArray(record.expenses.fixed_expenses)) {
          totalExpenses += record.expenses.fixed_expenses.length;
        }
        if (Array.isArray(record.expenses.additional_expenses)) {
          totalExpenses += record.expenses.additional_expenses.length;
        }
      }
    });

    const normalizedBackup: BackupData = {
      version: "legacy",
      appName: "Budget Force 365",
      exportDate: new Date().toISOString(),
      summary: {
        incomeCount: savings.filter((s: any) => s.type === "income").length,
        expensesCount: totalExpenses,
        savingsCount: savings.length,
        electricityCount: electricityHistory.length,
        categoriesCount:
          DEFAULT_EXPENSE_CATEGORIES.length + DEFAULT_INCOME_CATEGORIES.length,
        budgetsCount: DEFAULT_BUDGETS.length,
        monthsCovered: Object.keys(monthlyRecords),
      },
      data: {
        income: savings.filter((s: any) => s.type === "income"),
        expenses: {
          monthlyRecords,
          totalExpensesCount: totalExpenses,
        },
        savings,
        electricityHistory,
        electricityLastReadings: parsed.HomeBudget_ElectricityLastReadings,
        categories: {
          expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
          incomeCategories: DEFAULT_INCOME_CATEGORIES,
        },
        budgets: DEFAULT_BUDGETS,
        settings: DEFAULT_SETTINGS,
      },
    };

    return { isValid: true, backup: normalizedBackup };
  }

  return {
    isValid: false,
    errorMessage: t("syncErrors.unrecognizedStructure"),
  };
}

export interface ImportResult {
  success: boolean;
  mode: "merge" | "replace";
  monthlyRecordsCount: number;
  savingsCount: number;
  electricityCount: number;
  categoriesCount: number;
  budgetsCount: number;
  message: string;
}

/**
 * Applies the validated backup data into account-isolated userStorage.
 * Supports:
 * - 'replace': Overwrites all existing records for the active user with imported data.
 * - 'merge': Merges records without losing existing data, deduplicating IDs.
 */
export function applyBackup(
  backup: BackupData,
  mode: "merge" | "replace"
): ImportResult {
  const incoming = backup.data;

  if (mode === "replace") {
    // 1. Monthly Records
    userStorage.setJSON(
      STORAGE_BASE_MONTHLY,
      incoming.expenses.monthlyRecords || {}
    );

    // 2. Global Savings
    userStorage.setJSON(STORAGE_BASE_SAVINGS, incoming.savings || []);

    // 3. Electricity History
    userStorage.setJSON(
      STORAGE_BASE_ELECTRICITY_HISTORY,
      incoming.electricityHistory || []
    );

    // 4. Electricity Last Readings
    if (incoming.electricityLastReadings) {
      userStorage.setJSON(
        STORAGE_BASE_ELECTRICITY_LAST,
        incoming.electricityLastReadings
      );
    } else {
      userStorage.removeItem(STORAGE_BASE_ELECTRICITY_LAST);
    }

    // 5. Categories
    userStorage.setJSON(
      STORAGE_BASE_CATEGORIES,
      incoming.categories || {
        expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
        incomeCategories: DEFAULT_INCOME_CATEGORIES,
      }
    );

    // 6. Budgets + Total Monthly Budget
    const incomingBudgets = incoming.budgets || DEFAULT_BUDGETS;
    userStorage.setJSON(STORAGE_BASE_BUDGETS, incomingBudgets);
    const totalItem = incomingBudgets.find(
      (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
    );
    if (totalItem && totalItem.monthlyLimit > 0) {
      userStorage.setItem(
        STORAGE_BASE_TOTAL_BUDGET,
        String(totalItem.monthlyLimit)
      );
    } else {
      userStorage.removeItem(STORAGE_BASE_TOTAL_BUDGET);
    }

    // 7. Settings
    userStorage.setJSON(
      STORAGE_BASE_SETTINGS,
      incoming.settings || DEFAULT_SETTINGS
    );

    // 8. Recurring Incomes
    userStorage.setJSON(
      STORAGE_BASE_RECURRING_INCOMES,
      incoming.recurringIncomes || []
    );

    // 9. Shopping Checklists
    const restoredChecklists = Array.isArray(incoming.shoppingChecklists)
      ? incoming.shoppingChecklists
          .map((item) => normalizeShoppingChecklist(item))
          .filter((item): item is ShoppingChecklist => item !== null)
      : [];
    userStorage.setJSON(STORAGE_BASE_SHOPPING_CHECKLISTS, restoredChecklists);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(SHOPPING_CHECKLISTS_UPDATED_EVENT));
    }

    // 10. Home Inventory, Inventory Categories & Movements
    const restoredInventory = Array.isArray(incoming.homeInventory)
      ? incoming.homeInventory
          .map((item) => normalizeHomeInventoryItem(item))
          .filter((item): item is HomeInventoryItem => item !== null)
      : [];
    userStorage.setJSON(STORAGE_BASE_HOME_INVENTORY, restoredInventory);

    const restoredInvCategories = Array.isArray(incoming.inventoryCategories)
      ? incoming.inventoryCategories
      : DEFAULT_INVENTORY_CATEGORIES;
    userStorage.setJSON(STORAGE_BASE_INVENTORY_CATEGORIES, restoredInvCategories);

    const restoredMovements = Array.isArray(incoming.inventoryMovements)
      ? incoming.inventoryMovements
          .map((m) => normalizeInventoryMovement(m))
          .filter((m): m is InventoryMovementRecord => m !== null)
      : [];
    userStorage.setJSON(STORAGE_BASE_INVENTORY_MOVEMENTS, restoredMovements);

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT));
      window.dispatchEvent(new CustomEvent(HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT));
    }

    // Reconcile restored budgets with restored categories immediately
    migrateAndSyncBudgets();

    const monthCount = Object.keys(incoming.expenses.monthlyRecords || {}).length;

    return {
      success: true,
      mode: "replace",
      monthlyRecordsCount: monthCount,
      savingsCount: (incoming.savings || []).length,
      electricityCount: (incoming.electricityHistory || []).length,
      categoriesCount:
        (incoming.categories?.expenseCategories?.length || 0) +
        (incoming.categories?.incomeCategories?.length || 0),
      budgetsCount: (incoming.budgets || []).length,
      message: t("syncErrors.replaceSuccess", {
        months: monthCount,
        savings: (incoming.savings || []).length,
        electricity: (incoming.electricityHistory || []).length,
      }),
    };
  }

  // --- MERGE MODE ---
  // 1. Merge Monthly Records
  const currentMonthly = readStorageSafe<Record<string, MonthlyRecord>>(
    STORAGE_BASE_MONTHLY,
    {}
  );
  const mergedMonthly = { ...currentMonthly };

  Object.entries(incoming.expenses.monthlyRecords || {}).forEach(
    ([monthKey, incomingRecord]) => {
      const existingRecord = mergedMonthly[monthKey];

      if (!existingRecord) {
        // Month doesn't exist locally: copy it completely
        mergedMonthly[monthKey] = incomingRecord;
      } else {
        // Month exists: merge fixed and additional expenses + incomes
        const existingFixed = existingRecord.expenses?.fixed_expenses || [];
        const incomingFixed = incomingRecord.expenses?.fixed_expenses || [];
        const fixedIds = new Set(existingFixed.map((f) => f.id));
        const mergedFixed = [...existingFixed];
        incomingFixed.forEach((f) => {
          if (!fixedIds.has(f.id)) {
            fixedIds.add(f.id);
            mergedFixed.push(f);
          }
        });

        const existingAdditional =
          existingRecord.expenses?.additional_expenses || [];
        const incomingAdditional =
          incomingRecord.expenses?.additional_expenses || [];
        const additionalIds = new Set(existingAdditional.map((a) => a.id));
        const mergedAdditional = [...existingAdditional];
        incomingAdditional.forEach((a) => {
          if (!additionalIds.has(a.id)) {
            additionalIds.add(a.id);
            mergedAdditional.push(a);
          }
        });

        const existingIncomes = existingRecord.incomes || [];
        const incomingIncomes = incomingRecord.incomes || [];
        const incomeIds = new Set(existingIncomes.map((i) => i.id));
        const mergedIncomes = [...existingIncomes];
        incomingIncomes.forEach((i) => {
          if (!incomeIds.has(i.id)) {
            incomeIds.add(i.id);
            mergedIncomes.push(i);
          }
        });

        mergedMonthly[monthKey] = {
          ...existingRecord,
          inputs: incomingRecord.inputs || existingRecord.inputs,
          results: incomingRecord.results || existingRecord.results,
          expenses: {
            saved_em2_eur:
              existingRecord.expenses?.saved_em2_eur ||
              incomingRecord.expenses?.saved_em2_eur ||
              0,
            fixed_expenses: mergedFixed,
            additional_expenses: mergedAdditional,
          },
          incomes: mergedIncomes,
        };
      }
    }
  );

  userStorage.setJSON(STORAGE_BASE_MONTHLY, mergedMonthly);

  // 2. Merge Savings
  const currentSavings = readStorageSafe<IncomeItem[]>(STORAGE_BASE_SAVINGS, []);
  const savingsIds = new Set(currentSavings.map((s) => s.id));
  const mergedSavings = [...currentSavings];
  (incoming.savings || []).forEach((s) => {
    if (!savingsIds.has(s.id)) {
      savingsIds.add(s.id);
      mergedSavings.push(s);
    }
  });
  userStorage.setJSON(STORAGE_BASE_SAVINGS, mergedSavings);

  // 3. Merge Electricity History
  const currentElec = readStorageSafe<ElectricityRecord[]>(
    STORAGE_BASE_ELECTRICITY_HISTORY,
    []
  );
  const elecKeys = new Set(
    currentElec.map((e) => e.id || `${e.month}-${e.year}-${e.createdAt}`)
  );
  const mergedElec = [...currentElec];
  (incoming.electricityHistory || []).forEach((e) => {
    const key = e.id || `${e.month}-${e.year}-${e.createdAt}`;
    if (!elecKeys.has(key)) {
      elecKeys.add(key);
      mergedElec.push(e);
    }
  });
  userStorage.setJSON(STORAGE_BASE_ELECTRICITY_HISTORY, mergedElec);

  // 4. Electricity Last Readings (only replace if current is empty or if present)
  if (incoming.electricityLastReadings) {
    const currentLast = userStorage.getItem(STORAGE_BASE_ELECTRICITY_LAST);
    if (!currentLast) {
      userStorage.setJSON(
        STORAGE_BASE_ELECTRICITY_LAST,
        incoming.electricityLastReadings
      );
    }
  }

  // 5. Merge Categories
  const currentCats = readStorageSafe<CategoriesStore>(STORAGE_BASE_CATEGORIES, {
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
    incomeCategories: DEFAULT_INCOME_CATEGORIES,
  });
  const catExpenseMap = new Map(
    currentCats.expenseCategories.map((c) => [c.id, c])
  );
  (incoming.categories?.expenseCategories || []).forEach((c) => {
    if (!catExpenseMap.has(c.id)) {
      catExpenseMap.set(c.id, c);
    }
  });

  const catIncomeMap = new Map(
    currentCats.incomeCategories.map((c) => [c.id, c])
  );
  (incoming.categories?.incomeCategories || []).forEach((c) => {
    if (!catIncomeMap.has(c.id)) {
      catIncomeMap.set(c.id, c);
    }
  });

  const mergedCats: CategoriesStore = {
    expenseCategories: Array.from(catExpenseMap.values()),
    incomeCategories: Array.from(catIncomeMap.values()),
  };
  userStorage.setJSON(STORAGE_BASE_CATEGORIES, mergedCats);

  // 6. Merge Budgets
  const currentBudgets = readStorageSafe<BudgetConfig[]>(
    STORAGE_BASE_BUDGETS,
    DEFAULT_BUDGETS
  );
  const budgetMap = new Map(
    currentBudgets.map((b) => [b.categoryName.toLowerCase(), b])
  );
  (incoming.budgets || []).forEach((b) => {
    const key = b.categoryName.toLowerCase();
    if (!budgetMap.has(key)) {
      budgetMap.set(key, b);
    }
  });
  const mergedBudgets = Array.from(budgetMap.values());
  userStorage.setJSON(STORAGE_BASE_BUDGETS, mergedBudgets);
  const mergedTotal = mergedBudgets.find(
    (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
  );
  if (mergedTotal && mergedTotal.monthlyLimit > 0 && !userStorage.getItem(STORAGE_BASE_TOTAL_BUDGET)) {
    userStorage.setItem(STORAGE_BASE_TOTAL_BUDGET, String(mergedTotal.monthlyLimit));
  }

  // 7. Settings: keep current, apply imported if missing
  const currentSettings = readStorageSafe<AppSettings>(
    STORAGE_BASE_SETTINGS,
    DEFAULT_SETTINGS
  );
  const mergedSettings: AppSettings = {
    ...incoming.settings,
    ...currentSettings,
    lastBackupDate: new Date().toISOString(),
  };
  userStorage.setJSON(STORAGE_BASE_SETTINGS, mergedSettings);

  // 8. Merge Recurring Incomes
  const currentRecurring = readStorageSafe<RecurringIncomeTemplate[]>(
    STORAGE_BASE_RECURRING_INCOMES,
    []
  );
  const recurringMap = new Map(currentRecurring.map((r) => [r.id, r]));
  (incoming.recurringIncomes || []).forEach((r) => {
    const existing = recurringMap.get(r.id);
    if (!existing) {
      recurringMap.set(r.id, r);
    } else {
      recurringMap.set(r.id, {
        ...existing,
        handledOccurrences: {
          ...(r.handledOccurrences || {}),
          ...(existing.handledOccurrences || {}),
        },
      });
    }
  });
  userStorage.setJSON(
    STORAGE_BASE_RECURRING_INCOMES,
    Array.from(recurringMap.values())
  );

  // 9. Merge Shopping Checklists
  const currentChecklists = readStorageSafe<ShoppingChecklist[]>(
    STORAGE_BASE_SHOPPING_CHECKLISTS,
    []
  );
  const checklistMap = new Map(currentChecklists.map((c) => [c.id, c]));
  (incoming.shoppingChecklists || []).forEach((incomingList) => {
    const normalizedIncoming = normalizeShoppingChecklist(incomingList);
    if (!normalizedIncoming) return;
    const existingList = checklistMap.get(normalizedIncoming.id);
    if (!existingList) {
      checklistMap.set(normalizedIncoming.id, normalizedIncoming);
    } else {
      const itemMap = new Map(existingList.items.map((item) => [item.id, item]));
      normalizedIncoming.items.forEach((incItem) => {
        if (!itemMap.has(incItem.id)) {
          itemMap.set(incItem.id, incItem);
        }
      });
      checklistMap.set(normalizedIncoming.id, {
        ...existingList,
        items: Array.from(itemMap.values()),
      });
    }
  });
  userStorage.setJSON(
    STORAGE_BASE_SHOPPING_CHECKLISTS,
    Array.from(checklistMap.values())
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SHOPPING_CHECKLISTS_UPDATED_EVENT));
  }

  // 10. Merge Home Inventory, Categories & Movements
  const currentInventory = readStorageSafe<HomeInventoryItem[]>(
    STORAGE_BASE_HOME_INVENTORY,
    []
  );
  const inventoryMap = new Map(currentInventory.map((item) => [item.id, item]));
  (incoming.homeInventory || []).forEach((incomingItem) => {
    const normalized = normalizeHomeInventoryItem(incomingItem);
    if (!normalized) return;
    if (!inventoryMap.has(normalized.id)) {
      inventoryMap.set(normalized.id, normalized);
    }
  });
  userStorage.setJSON(
    STORAGE_BASE_HOME_INVENTORY,
    Array.from(inventoryMap.values())
  );

  const currentInvCats = readStorageSafe<ExpenseCategory[]>(
    STORAGE_BASE_INVENTORY_CATEGORIES,
    DEFAULT_INVENTORY_CATEGORIES
  );
  const invCatMap = new Map(currentInvCats.map((c) => [c.id, c]));
  (incoming.inventoryCategories || []).forEach((c) => {
    if (!invCatMap.has(c.id)) {
      invCatMap.set(c.id, c);
    }
  });
  userStorage.setJSON(
    STORAGE_BASE_INVENTORY_CATEGORIES,
    Array.from(invCatMap.values())
  );

  const currentMovements = readStorageSafe<InventoryMovementRecord[]>(
    STORAGE_BASE_INVENTORY_MOVEMENTS,
    []
  );
  const movementMap = new Map(currentMovements.map((m) => [m.id, m]));
  (incoming.inventoryMovements || []).forEach((incomingMov) => {
    const normalized = normalizeInventoryMovement(incomingMov);
    if (!normalized) return;
    if (!movementMap.has(normalized.id)) {
      movementMap.set(normalized.id, normalized);
    }
  });
  userStorage.setJSON(
    STORAGE_BASE_INVENTORY_MOVEMENTS,
    Array.from(movementMap.values()).sort((a, b) => b.date.localeCompare(a.date))
  );

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_UPDATED_EVENT));
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT));
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT));
  }

  // Reconcile merged budgets with merged categories immediately
  migrateAndSyncBudgets();

  const totalMonths = Object.keys(mergedMonthly).length;

  return {
    success: true,
    mode: "merge",
    monthlyRecordsCount: totalMonths,
    savingsCount: mergedSavings.length,
    electricityCount: mergedElec.length,
    categoriesCount:
      mergedCats.expenseCategories.length +
      mergedCats.incomeCategories.length,
    budgetsCount: mergedBudgets.length,
    message: t("syncErrors.mergeSuccess", {
      months: totalMonths,
      savings: mergedSavings.length,
      electricity: mergedElec.length,
    }),
  };
}
