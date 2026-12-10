/**
 * User Storage & Account Isolation Module
 * Guarantees complete data isolation per authenticated user (Firebase UID / Google Account ID).
 * Namespace format: budgetflows_user_<uid>_<baseKey>
 * Unauthenticated / Guest namespace: budgetflows_user_guest_<baseKey>
 */

// Storage Base Keys (all user-owned data is strictly scoped under activeUid)
export const STORAGE_BASE_MONTHLY = "Data";
export const STORAGE_BASE_SAVINGS = "GlobalSavings";
export const STORAGE_BASE_ELECTRICITY_LAST = "ElectricityLastReadings";
export const STORAGE_BASE_ELECTRICITY_HISTORY = "ElectricityHistory";
export const STORAGE_BASE_CATEGORIES = "Categories";
export const STORAGE_BASE_BUDGETS = "Budgets";
export const STORAGE_BASE_TOTAL_BUDGET = "TotalMonthlyBudget";
export const STORAGE_BASE_SETTINGS = "Settings";
export const STORAGE_BASE_RECURRING_INCOMES = "RecurringIncomes";
export const STORAGE_BASE_AUTO_BACKUP = "AutoBackup";
export const STORAGE_BASE_LAST_SYNC = "LastCloudSync";
export const STORAGE_BASE_LOCAL_UPDATED_AT = "LocalDataUpdatedAt";
export const STORAGE_BASE_LAST_CLOUD_MODIFIED_AT = "LastCloudModifiedAt";
export const STORAGE_BASE_CLOUD_FILE_INFO = "CloudFileInfo";
export const STORAGE_BASE_DRIVE_CONNECTED = "DriveAutoReconnect";
export const STORAGE_BASE_PENDING_SYNC = "PendingCloudSync";
export const STORAGE_BASE_DISMISSED_RESTORE_PROMPT = "DismissedRestorePrompt";
export const STORAGE_BASE_RECURRENCE_DISMISSED = "DismissedRecurrenceOccurrences";
export const STORAGE_BASE_SAVINGS_GOALS = "SavingsGoals";
export const STORAGE_BASE_SHOPPING_CHECKLISTS = "ShoppingChecklists";
export const STORAGE_BASE_HOME_INVENTORY = "HomeInventory";
export const STORAGE_BASE_INVENTORY_CATEGORIES = "InventoryCategories";
export const STORAGE_BASE_INVENTORY_MOVEMENTS = "InventoryMovements";
export const STORAGE_BASE_NOTIFICATIONS = "Notifications";
export const STORAGE_BASE_EXPENSES_MONTH = "ExpensesSelectedMonth";
export const STORAGE_BASE_INCOME_MONTH = "IncomeSelectedMonth";
export const STORAGE_BASE_DEFAULTS_INITIALIZED = "DefaultsInitialized";
export const STORAGE_BASE_SUBSCRIPTION = "Subscription";
export const STORAGE_BASE_SUBSCRIPTION_ANALYTICS = "SubscriptionAnalytics";
export const STORAGE_BASE_DASHBOARD_CARD_ORDER = "DashboardCardOrder";
export const STORAGE_BASE_SUPABASE_LAST_SYNC = "SupabaseLastSync";
export const STORAGE_BASE_SUPABASE_PENDING_SYNC = "SupabasePendingSync";
export const STORAGE_BASE_SUPABASE_PENDING_DOMAINS = "SupabasePendingDomains";
export const STORAGE_BASE_SUPABASE_RECORDS_COUNT = "SupabaseRecordsSynced";
export const STORAGE_BASE_SUPABASE_CLOUD_UPDATED_AT = "SupabaseCloudUpdatedAt";
export const STORAGE_BASE_SUPABASE_MIGRATED_PREFIX = "SupabaseCloudMigrated_";
export const STORAGE_BASE_PRE_RESTORE_PREFIX = "PreRestore_Backup_";

// Legacy un-namespaced keys for one-time migration ONLY to the guest namespace
const LEGACY_KEY_MAP: Record<string, string> = {
  [STORAGE_BASE_MONTHLY]: "HomeBudget_Data",
  [STORAGE_BASE_SAVINGS]: "HomeBudget_GlobalSavings",
  [STORAGE_BASE_ELECTRICITY_LAST]: "HomeBudget_ElectricityLastReadings",
  [STORAGE_BASE_ELECTRICITY_HISTORY]: "HomeBudget_ElectricityHistory",
  [STORAGE_BASE_CATEGORIES]: "HomeBudget_Categories",
  [STORAGE_BASE_BUDGETS]: "HomeBudget_Budgets",
  [STORAGE_BASE_TOTAL_BUDGET]: "HomeBudget_TotalMonthlyBudget",
  [STORAGE_BASE_SETTINGS]: "HomeBudget_Settings",
  [STORAGE_BASE_RECURRING_INCOMES]: "HomeBudget_RecurringIncomes",
  [STORAGE_BASE_AUTO_BACKUP]: "HomeBudget_AutoBackup",
  [STORAGE_BASE_LAST_SYNC]: "HomeBudget_LastCloudSync",
};

// Legacy shared auth/session keys that must never remain in plain storage
const LEGACY_SHARED_SESSION_KEYS = [
  "HomeBudget_GoogleUser",
  "HomeBudget_GoogleOAuthToken",
  "HomeBudget_AutoBackup",
  "HomeBudget_LastCloudSync",
];

// Global active user state (defaults to guest until auth resolves)
let activeUid: string = "guest";

export function sanitizeUid(uid: string): string {
  if (!uid || typeof uid !== "string") return "guest";
  return uid.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Removes legacy shared session/auth/token keys from browser storage
 * so no user profile or token ever leaks across accounts.
 */
export function purgeLegacySharedKeys(): void {
  if (typeof window === "undefined") return;
  try {
    LEGACY_SHARED_SESSION_KEYS.forEach((key) => {
      try {
        window.localStorage?.removeItem(key);
        window.sessionStorage?.removeItem(key);
      } catch {
        // ignore
      }
    });

    // Also remove any legacy un-namespaced PreRestore_Backup keys
    if (window.localStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("HomeBudget_PreRestore_Backup_")) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    }
  } catch {
    // ignore storage access issues
  }
}

/**
 * Changes the active storage account and notifies all subscribed listeners.
 */
export function setActiveStorageUser(uid: string | null | undefined): string {
  const sanitized = uid ? sanitizeUid(uid) : "guest";
  if (activeUid !== sanitized) {
    const previous = activeUid;
    activeUid = sanitized;

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("budgetflows:account-changed", {
          detail: { previousUid: previous, newUid: activeUid },
        })
      );
    }
  }
  return activeUid;
}

/**
 * Returns the currently active storage user identifier ("guest" or Firebase UID).
 */
export function getActiveStorageUser(): string {
  return activeUid;
}

/**
 * Resolves account-isolated localStorage key.
 * Format: budgetflows_user_<uid>_<baseKey>
 */
export function getUserStorageKey(baseKey: string, specificUid?: string): string {
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  return `budgetflows_user_${targetUid}_${baseKey}`;
}

/**
 * Safe local storage reader for the active user account.
 */
export function getUserItem(baseKey: string, specificUid?: string): string | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  const key = getUserStorageKey(baseKey, targetUid);

  try {
    const val = localStorage.getItem(key);
    if (val !== null) return val;

    // Backward compatibility: ONLY for unauthenticated guest namespace,
    // migrate legacy un-namespaced data once and delete the shared legacy key.
    if (targetUid === "guest" && LEGACY_KEY_MAP[baseKey]) {
      const legacyKey = LEGACY_KEY_MAP[baseKey];
      const legacyVal = localStorage.getItem(legacyKey);
      if (legacyVal !== null) {
        localStorage.setItem(key, legacyVal);
        localStorage.removeItem(legacyKey);
        return legacyVal;
      }
    }
    return null;
  } catch (e) {
    console.warn(`[UserStorage] Failed reading key ${key}:`, e);
    return null;
  }
}

/**
 * Safe local storage writer for the active user account.
 */
export function setUserItem(baseKey: string, value: string, specificUid?: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  const key = getUserStorageKey(baseKey, targetUid);

  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.error(`[UserStorage] Failed saving key ${key}:`, e);
  }
}

/**
 * Safe local storage remover for the active user account.
 */
export function removeUserItem(baseKey: string, specificUid?: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  const key = getUserStorageKey(baseKey, targetUid);

  try {
    localStorage.removeItem(key);
  } catch (e) {
    console.warn(`[UserStorage] Failed removing key ${key}:`, e);
  }
}

/**
 * Reads JSON safely with fallback for the active user account.
 */
export function getUserJSON<T>(baseKey: string, fallback: T, specificUid?: string): T {
  const raw = getUserItem(baseKey, specificUid);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    console.warn(`[UserStorage] Failed parsing JSON for ${baseKey}:`, e);
    return fallback;
  }
}

/**
 * Writes JSON safely for the active user account.
 */
export function setUserJSON<T>(baseKey: string, value: T, specificUid?: string): void {
  setUserItem(baseKey, JSON.stringify(value), specificUid);
}

export function getLocalDataUpdatedAt(specificUid?: string): string | null {
  return getUserItem(STORAGE_BASE_LOCAL_UPDATED_AT, specificUid);
}

export function setLocalDataUpdatedAt(isoTimestamp: string | null, specificUid?: string): void {
  if (!isoTimestamp) {
    removeUserItem(STORAGE_BASE_LOCAL_UPDATED_AT, specificUid);
    return;
  }
  setUserItem(STORAGE_BASE_LOCAL_UPDATED_AT, isoTimestamp, specificUid);
}

export function markLocalDataModified(specificUid?: string, isoTimestamp?: string): string {
  const ts = isoTimestamp || new Date().toISOString();
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  setUserItem(STORAGE_BASE_LOCAL_UPDATED_AT, ts, targetUid);
  if (targetUid && targetUid !== "guest") {
    setUserItem(STORAGE_BASE_SUPABASE_PENDING_SYNC, "true", targetUid);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("budgetflows:local-data-updated", { detail: { timestamp: ts } }));
  }
  return ts;
}

export function clearSupabaseCacheMetadata(specificUid?: string): void {
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  if (!targetUid || targetUid === "guest") return;
  removeUserItem(STORAGE_BASE_SUPABASE_PENDING_SYNC, targetUid);
  removeUserItem(STORAGE_BASE_SUPABASE_PENDING_DOMAINS, targetUid);
  removeUserItem(STORAGE_BASE_SUPABASE_LAST_SYNC, targetUid);
  removeUserItem(STORAGE_BASE_SUPABASE_RECORDS_COUNT, targetUid);
  removeUserItem(STORAGE_BASE_SUPABASE_CLOUD_UPDATED_AT, targetUid);
}

/**
 * Checks whether the given user has any meaningful financial data stored on this device.
 * Used to detect fresh logins on new devices (Phone, Tablet, Laptop) to offer cloud restore,
 * and to protect against auto-overwriting an existing cloud backup with empty local state.
 */
export function isUserStorageEmpty(specificUid?: string): boolean {
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;

  const monthly = getUserJSON<Record<string, any>>(STORAGE_BASE_MONTHLY, {}, targetUid);
  const hasMonthly = Boolean(
    monthly &&
      typeof monthly === "object" &&
      Object.values(monthly).some((rec: any) => {
        const fixedLen = Array.isArray(rec?.expenses?.fixed_expenses) ? rec.expenses.fixed_expenses.length : 0;
        const addLen = Array.isArray(rec?.expenses?.additional_expenses) ? rec.expenses.additional_expenses.length : 0;
        const incLen = Array.isArray(rec?.incomes) ? rec.incomes.length : 0;
        return fixedLen > 0 || addLen > 0 || incLen > 0;
      })
  );

  const savings = getUserJSON<unknown[]>(STORAGE_BASE_SAVINGS, [], targetUid);
  const hasSavings = Array.isArray(savings) && savings.length > 0;

  const electricity = getUserJSON<Array<{ id?: string }>>(
    STORAGE_BASE_ELECTRICITY_HISTORY,
    [],
    targetUid
  );
  const hasElectricity =
    Array.isArray(electricity) &&
    electricity.some((r) => !String(r?.id || "").startsWith("elec_seed_"));

  const recurring = getUserJSON<Array<{ id?: string }>>(
    STORAGE_BASE_RECURRING_INCOMES,
    [],
    targetUid
  );
  const hasRecurring =
    Array.isArray(recurring) &&
    recurring.some((r) => !String(r?.id || "").startsWith("rec_inc_default_"));

  const checklists = getUserJSON<unknown[]>(STORAGE_BASE_SHOPPING_CHECKLISTS, [], targetUid);
  const hasChecklists = Array.isArray(checklists) && checklists.length > 0;

  const inventory = getUserJSON<unknown[]>(STORAGE_BASE_HOME_INVENTORY, [], targetUid);
  const hasInventory = Array.isArray(inventory) && inventory.length > 0;

  const inventoryMovements = getUserJSON<unknown[]>(
    STORAGE_BASE_INVENTORY_MOVEMENTS,
    [],
    targetUid
  );
  const hasInventoryMovements =
    Array.isArray(inventoryMovements) && inventoryMovements.length > 0;

  return (
    !hasMonthly &&
    !hasSavings &&
    !hasElectricity &&
    !hasRecurring &&
    !hasChecklists &&
    !hasInventory &&
    !hasInventoryMovements
  );
}

/**
 * Saves an account-isolated emergency pre-restore snapshot (retaining max 3 most recent snapshots).
 */
export function savePreRestoreSnapshot(snapshot: unknown, specificUid?: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  const snapshotKey = `${STORAGE_BASE_PRE_RESTORE_PREFIX}${Date.now()}`;
  setUserJSON(snapshotKey, snapshot, targetUid);

  // Prune old snapshots beyond the 3 most recent for this user
  try {
    const prefix = `budgetflows_user_${targetUid}_${STORAGE_BASE_PRE_RESTORE_PREFIX}`;
    const matchingKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        matchingKeys.push(k);
      }
    }
    matchingKeys.sort();
    while (matchingKeys.length > 3) {
      const oldest = matchingKeys.shift();
      if (oldest) localStorage.removeItem(oldest);
    }
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Clears all stored data belonging to a specific user account on this device.
 */
export function clearUserStorage(specificUid?: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const targetUid = specificUid ? sanitizeUid(specificUid) : activeUid;
  const prefix = `budgetflows_user_${targetUid}_`;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    console.warn(`[UserStorage] Failed clearing user storage for ${targetUid}:`, e);
  }
}

/**
 * Safely copies legacy local guest-namespace records once to an authenticated user's
 * isolated storage UID when that user's local storage is currently empty.
 * Preserves all existing expenses, income, savings, inventory, budgets, checklists, and settings.
 */
const GUEST_MIGRATED_MARKER_KEY = "budgetflows_guest_to_uid_migrated";

export function migrateGuestStorageToUserIfTargetEmpty(targetUid: string): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  const sanitizedTarget = sanitizeUid(targetUid);
  if (!sanitizedTarget || sanitizedTarget === "guest") return false;

  try {
    const alreadyMigrated = localStorage.getItem(GUEST_MIGRATED_MARKER_KEY);
    if (alreadyMigrated) return false;

    if (isUserStorageEmpty("guest") || !isUserStorageEmpty(sanitizedTarget)) {
      return false;
    }

    const guestPrefix = "budgetflows_user_guest_";
    const targetPrefix = `budgetflows_user_${sanitizedTarget}_`;
    const copiedKeys: string[] = [];

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(guestPrefix)) {
        const suffix = key.slice(guestPrefix.length);
        const val = localStorage.getItem(key);
        if (val !== null) {
          localStorage.setItem(`${targetPrefix}${suffix}`, val);
          copiedKeys.push(key);
        }
      }
    }

    if (copiedKeys.length > 0) {
      localStorage.setItem(GUEST_MIGRATED_MARKER_KEY, sanitizedTarget);
      return true;
    }
  } catch (e) {
    console.warn("[UserStorage] Non-destructive guest migration skipped:", e);
  }

  return false;
}

/**
 * User storage helper interface
 */
export const userStorage = {
  getItem: getUserItem,
  setItem: setUserItem,
  removeItem: removeUserItem,
  getJSON: getUserJSON,
  setJSON: setUserJSON,
  isEmpty: isUserStorageEmpty,
  clear: clearUserStorage,
  clearSupabaseCacheMetadata,
  migrateGuestToUserIfEmpty: migrateGuestStorageToUserIfTargetEmpty,
  savePreRestoreSnapshot,
  purgeLegacySharedKeys,
  getLocalUpdatedAt: getLocalDataUpdatedAt,
  setLocalUpdatedAt: setLocalDataUpdatedAt,
  markLocalModified: markLocalDataModified,
  getActiveUid: getActiveStorageUser,
  setActiveUid: setActiveStorageUser,
  getKey: getUserStorageKey,
};
