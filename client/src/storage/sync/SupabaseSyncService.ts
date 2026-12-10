import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ExpenseCategory,
  ExpenseItem,
  HomeInventoryItem,
  IncomeItem,
  MonthlyRecord,
  NotificationsStoreState,
  RecurringIncomeTemplate,
  SavingsGoal,
  ShoppingChecklist,
} from "@/types";
import {
  STORAGE_BASE_LOCAL_UPDATED_AT,
  STORAGE_BASE_SUPABASE_CLOUD_UPDATED_AT,
  STORAGE_BASE_SUPABASE_LAST_SYNC,
  STORAGE_BASE_SUPABASE_MIGRATED_PREFIX,
  STORAGE_BASE_SUPABASE_PENDING_SYNC,
  STORAGE_BASE_SUPABASE_RECORDS_COUNT,
  userStorage,
} from "@/utils/userStorage";
import type { FullWorkspaceSnapshot, SupabaseSyncStatus } from "../interfaces";
import {
  hasAnyLocalDataForCloudMigration,
  localStorageLayer,
} from "../local/LocalStorageLayer";
import { getOrCreateDeviceId } from "../supabase/SupabaseCloudLayer";
import {
  readFullSupabaseWorkspaceSnapshot,
  writeFullSupabaseWorkspaceSnapshot,
} from "../supabase/supabaseRepositories";

export type SyncExecutionAction =
  | "migrated_local_to_cloud"
  | "hydrated_from_cloud"
  | "pushed_local_to_cloud"
  | "merged_conflict"
  | "already_in_sync"
  | "offline_queued";

export interface SupabaseSyncResult {
  success: boolean;
  status: SupabaseSyncStatus;
  action: SyncExecutionAction;
  lastSyncedAt: string | null;
  recordsSynced: number;
  error?: string;
}

function parseMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function pickNewerItem<T extends { updatedAt?: string; createdAt?: string }>(a: T, b: T): T {
  const aMs = parseMs(a.updatedAt || a.createdAt);
  const bMs = parseMs(b.updatedAt || b.createdAt);
  return bMs > aMs ? b : a;
}

function mergeById<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  primary: T[],
  secondary: T[],
  preferSecondaryWhenEqual = false
): T[] {
  const map = new Map<string, T>();
  for (const item of primary || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of secondary || []) {
    if (!item?.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const exMs = parseMs(existing.updatedAt || existing.createdAt);
      const secMs = parseMs(item.updatedAt || item.createdAt);
      if (secMs > exMs || (preferSecondaryWhenEqual && secMs === exMs)) {
        map.set(item.id, item);
      } else {
        map.set(item.id, pickNewerItem(existing, item));
      }
    }
  }
  return Array.from(map.values());
}

function mergeExpenseLists(a: ExpenseItem[], b: ExpenseItem[]): ExpenseItem[] {
  const map = new Map<string, ExpenseItem>();
  for (const item of a || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of b || []) {
    if (!item?.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const exMs = Math.max(parseMs(existing.completedAt), existing.timestamp || 0, parseMs(existing.createdAt));
      const secMs = Math.max(parseMs(item.completedAt), item.timestamp || 0, parseMs(item.createdAt));
      map.set(item.id, secMs >= exMs ? item : existing);
    }
  }
  return Array.from(map.values());
}

function mergeIncomeLists(a: IncomeItem[], b: IncomeItem[]): IncomeItem[] {
  return mergeExpenseLists(a as ExpenseItem[], b as ExpenseItem[]) as IncomeItem[];
}

function mergeCategoriesList(a: ExpenseCategory[], b: ExpenseCategory[]): ExpenseCategory[] {
  const map = new Map<string, ExpenseCategory>();
  for (const cat of a || []) {
    if (cat?.id) map.set(cat.id, cat);
  }
  for (const cat of b || []) {
    if (cat?.id) map.set(cat.id, cat);
  }
  return Array.from(map.values());
}

/**
 * Non-destructive conflict merger used only when BOTH local offline edits and
 * remote multi-device cloud edits happened independently while disconnected.
 */
export function mergeWorkspaceSnapshots(
  remote: FullWorkspaceSnapshot,
  local: FullWorkspaceSnapshot
): FullWorkspaceSnapshot {
  const remoteMs = parseMs(remote.localUpdatedAt);
  const localMs = parseMs(local.localUpdatedAt);
  const localIsNewer = localMs >= remoteMs;

  const mergedMonthly: Record<string, MonthlyRecord> = { ...(remote.monthlyRecords || {}) };
  for (const [monthKey, localRec] of Object.entries(local.monthlyRecords || {})) {
    const remoteRec = mergedMonthly[monthKey];
    if (!remoteRec) {
      mergedMonthly[monthKey] = localRec;
      continue;
    }
    mergedMonthly[monthKey] = {
      ...(localIsNewer ? remoteRec : localRec),
      ...(localIsNewer ? localRec : remoteRec),
      expenses: {
        saved_em2_eur:
          (localIsNewer
            ? localRec.expenses?.saved_em2_eur ?? remoteRec.expenses?.saved_em2_eur
            : remoteRec.expenses?.saved_em2_eur ?? localRec.expenses?.saved_em2_eur) || 0,
        fixed_expenses: mergeExpenseLists(
          remoteRec.expenses?.fixed_expenses || [],
          localRec.expenses?.fixed_expenses || []
        ),
        additional_expenses: mergeExpenseLists(
          remoteRec.expenses?.additional_expenses || [],
          localRec.expenses?.additional_expenses || []
        ),
      },
      incomes: mergeIncomeLists(remoteRec.incomes || [], localRec.incomes || []),
    };
  }

  const recurringMap = new Map<string, RecurringIncomeTemplate>();
  for (const tpl of remote.recurringIncomes || []) {
    if (tpl?.id) recurringMap.set(tpl.id, tpl);
  }
  for (const tpl of local.recurringIncomes || []) {
    if (!tpl?.id) continue;
    const existing = recurringMap.get(tpl.id);
    if (!existing) {
      recurringMap.set(tpl.id, tpl);
    } else {
      recurringMap.set(tpl.id, {
        ...(localIsNewer ? existing : tpl),
        ...(localIsNewer ? tpl : existing),
        handledOccurrences: {
          ...(existing.handledOccurrences || {}),
          ...(tpl.handledOccurrences || {}),
        },
      });
    }
  }

  const checklistMap = new Map<string, ShoppingChecklist>();
  for (const list of remote.shoppingChecklists || []) {
    if (list?.id) checklistMap.set(list.id, list);
  }
  for (const list of local.shoppingChecklists || []) {
    if (!list?.id) continue;
    const existing = checklistMap.get(list.id);
    if (!existing) {
      checklistMap.set(list.id, list);
    } else {
      const winner = pickNewerItem(existing, list);
      checklistMap.set(list.id, {
        ...winner,
        items: mergeById(existing.items || [], list.items || [], localIsNewer),
      });
    }
  }

  const dismissedSet = new Set<string>([
    ...(remote.dismissedRecurrences || []),
    ...(local.dismissedRecurrences || []),
  ]);

  const notifMerged: NotificationsStoreState = {
    notifications: mergeById(
      remote.notifications?.notifications || [],
      local.notifications?.notifications || [],
      localIsNewer
    ),
    suppressedKeys: {
      ...(remote.notifications?.suppressedKeys || {}),
      ...(local.notifications?.suppressedKeys || {}),
    },
  };

  const budgetMap = new Map(
    (remote.budgets || []).map((b) => [b.id || b.categoryName.toLowerCase(), b])
  );
  for (const b of local.budgets || []) {
    const k = b.id || b.categoryName.toLowerCase();
    if (!budgetMap.has(k) || localIsNewer) {
      budgetMap.set(k, b);
    }
  }

  return {
    monthlyRecords: mergedMonthly,
    recurringIncomes: Array.from(recurringMap.values()),
    dismissedRecurrences: Array.from(dismissedSet).slice(-500),
    savings: mergeIncomeLists(remote.savings || [], local.savings || []),
    savingsGoals: mergeById<SavingsGoal>(
      remote.savingsGoals || [],
      local.savingsGoals || [],
      localIsNewer
    ),
    budgets: Array.from(budgetMap.values()),
    totalMonthlyBudget: localIsNewer
      ? local.totalMonthlyBudget ?? remote.totalMonthlyBudget
      : remote.totalMonthlyBudget ?? local.totalMonthlyBudget,
    categories: {
      expenseCategories: mergeCategoriesList(
        remote.categories?.expenseCategories || [],
        local.categories?.expenseCategories || []
      ),
      incomeCategories: mergeCategoriesList(
        remote.categories?.incomeCategories || [],
        local.categories?.incomeCategories || []
      ),
    },
    inventoryCategories: mergeCategoriesList(
      remote.inventoryCategories || [],
      local.inventoryCategories || []
    ),
    homeInventory: mergeById<HomeInventoryItem>(
      remote.homeInventory || [],
      local.homeInventory || [],
      localIsNewer
    ),
    inventoryMovements: mergeById(
      remote.inventoryMovements || [],
      local.inventoryMovements || [],
      localIsNewer
    ).sort((a, b) => b.date.localeCompare(a.date)),
    shoppingChecklists: Array.from(checklistMap.values()),
    electricityHistory: mergeById(
      remote.electricityHistory || [],
      local.electricityHistory || [],
      localIsNewer
    ),
    electricityLastReadings: localIsNewer
      ? local.electricityLastReadings || remote.electricityLastReadings
      : remote.electricityLastReadings || local.electricityLastReadings,
    deletedElectricityExpenseIds: Array.from(
      new Set([
        ...(remote.deletedElectricityExpenseIds || []),
        ...(local.deletedElectricityExpenseIds || []),
      ])
    ),
    notifications: notifMerged,
    settings: localIsNewer
      ? { ...remote.settings, ...local.settings }
      : { ...local.settings, ...remote.settings },
    dashboardCardOrder: localIsNewer ? local.dashboardCardOrder : remote.dashboardCardOrder,
    expensesSelectedMonth: localIsNewer
      ? local.expensesSelectedMonth || remote.expensesSelectedMonth
      : remote.expensesSelectedMonth || local.expensesSelectedMonth,
    incomeSelectedMonth: localIsNewer
      ? local.incomeSelectedMonth || remote.incomeSelectedMonth
      : remote.incomeSelectedMonth || local.incomeSelectedMonth,
    localUpdatedAt: new Date().toISOString(),
  };
}

function recordSyncCacheState(params: {
  localCacheUid: string;
  supabaseUserId: string;
  lastSyncedAt: string;
  cloudUpdatedAt: string;
  recordsSynced: number;
  clearPending: boolean;
  markMigrated?: boolean;
}): void {
  const {
    localCacheUid,
    supabaseUserId,
    lastSyncedAt,
    cloudUpdatedAt,
    recordsSynced,
    clearPending,
    markMigrated,
  } = params;

  userStorage.setItem(STORAGE_BASE_SUPABASE_LAST_SYNC, lastSyncedAt, localCacheUid);
  userStorage.setItem(STORAGE_BASE_SUPABASE_CLOUD_UPDATED_AT, cloudUpdatedAt, localCacheUid);
  userStorage.setItem(
    STORAGE_BASE_SUPABASE_RECORDS_COUNT,
    String(recordsSynced),
    localCacheUid
  );
  if (markMigrated) {
    userStorage.setItem(
      `${STORAGE_BASE_SUPABASE_MIGRATED_PREFIX}${supabaseUserId}`,
      "true",
      localCacheUid
    );
  }
  if (clearPending) {
    userStorage.removeItem(STORAGE_BASE_SUPABASE_PENDING_SYNC, localCacheUid);
  }
}

/**
 * Primary Cloud Synchronization & Migration Orchestrator.
 * Guarantees Phone -> Supabase -> Laptop continuity while protecting against empty-device overwrites
 * and keeping offline edits safe in localStorage cache until connectivity returns.
 */
export async function reconcileSupabaseCloudWorkspace(params: {
  supabase: SupabaseClient;
  supabaseUserId: string;
  localCacheUid: string;
  forcePush?: boolean;
  onHydratedFromCloud?: () => void;
}): Promise<SupabaseSyncResult> {
  const { supabase, supabaseUserId, localCacheUid, forcePush, onHydratedFromCloud } = params;

  if (!supabaseUserId || supabaseUserId === "guest") {
    return {
      success: false,
      status: "idle",
      action: "already_in_sync",
      lastSyncedAt: null,
      recordsSynced: 0,
      error: "Authentication required for Supabase cloud sync.",
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const cachedSync = userStorage.getItem(STORAGE_BASE_SUPABASE_LAST_SYNC, localCacheUid);
    const cachedCount = Number(
      userStorage.getItem(STORAGE_BASE_SUPABASE_RECORDS_COUNT, localCacheUid) || 0
    );
    return {
      success: false,
      status: "offline",
      action: "offline_queued",
      lastSyncedAt: cachedSync,
      recordsSynced: Number.isFinite(cachedCount) ? cachedCount : 0,
    };
  }

  const deviceId = getOrCreateDeviceId();
  const stampBeforeStart = userStorage.getItem(STORAGE_BASE_LOCAL_UPDATED_AT, localCacheUid);
  const migratedMarkerKey = `${STORAGE_BASE_SUPABASE_MIGRATED_PREFIX}${supabaseUserId}`;
  const isLocallyMigrated = userStorage.getItem(migratedMarkerKey, localCacheUid) === "true";

  const remote = await readFullSupabaseWorkspaceSnapshot(supabase, supabaseUserId);
  const localSnap = localStorageLayer.readWorkspaceSnapshot(localCacheUid);
  const localHasData = hasAnyLocalDataForCloudMigration(localCacheUid);
  const lastSyncAt = userStorage.getItem(STORAGE_BASE_SUPABASE_LAST_SYNC, localCacheUid);
  const lastKnownCloudAt = userStorage.getItem(
    STORAGE_BASE_SUPABASE_CLOUD_UPDATED_AT,
    localCacheUid
  );
  const hasExplicitPending =
    userStorage.getItem(STORAGE_BASE_SUPABASE_PENDING_SYNC, localCacheUid) === "true";
  const hasPendingLocalChanges =
    Boolean(forcePush) ||
    hasExplicitPending ||
    (localHasData && !lastSyncAt);

  // Case 1: One-time idempotent Local -> Cloud Migration (Device A with existing data, empty Supabase)
  if (!remote.hasAnyCloudData && !remote.metadata?.migratedFromLocalAt && localHasData) {
    const nowIso = new Date().toISOString();
    const written = await writeFullSupabaseWorkspaceSnapshot(
      supabase,
      supabaseUserId,
      localSnap,
      {
        pruneMissing: false,
        deviceId,
        migratedFromLocalAt: nowIso,
      }
    );
    const stampAfter = userStorage.getItem(STORAGE_BASE_LOCAL_UPDATED_AT, localCacheUid);
    const modifiedDuringSync = Boolean(
      stampBeforeStart && stampAfter && stampBeforeStart !== stampAfter
    );
    const syncedAt = written.metadata.lastSyncedAt || nowIso;
    recordSyncCacheState({
      localCacheUid,
      supabaseUserId,
      lastSyncedAt: syncedAt,
      cloudUpdatedAt: syncedAt,
      recordsSynced: written.recordCount,
      clearPending: !modifiedDuringSync,
      markMigrated: true,
    });
    return {
      success: true,
      status: "synced",
      action: "migrated_local_to_cloud",
      lastSyncedAt: syncedAt,
      recordsSynced: written.recordCount,
    };
  }

  // Case 2: Brand-new user workspace (empty both locally and remotely) -> persist baseline settings/metadata
  if (!remote.hasAnyCloudData && !localHasData) {
    const nowIso = new Date().toISOString();
    const written = await writeFullSupabaseWorkspaceSnapshot(
      supabase,
      supabaseUserId,
      localSnap,
      {
        pruneMissing: false,
        deviceId,
        migratedFromLocalAt: isLocallyMigrated ? remote.metadata?.migratedFromLocalAt ?? nowIso : nowIso,
      }
    );
    const syncedAt = written.metadata.lastSyncedAt || nowIso;
    recordSyncCacheState({
      localCacheUid,
      supabaseUserId,
      lastSyncedAt: syncedAt,
      cloudUpdatedAt: syncedAt,
      recordsSynced: written.recordCount,
      clearPending: true,
      markMigrated: true,
    });
    return {
      success: true,
      status: "synced",
      action: "already_in_sync",
      lastSyncedAt: syncedAt,
      recordsSynced: written.recordCount,
    };
  }

  const remoteCloudAt =
    remote.metadata?.lastSyncedAt || remote.snapshot.localUpdatedAt || null;
  const remoteCloudMs = parseMs(remoteCloudAt);
  const lastKnownCloudMs = parseMs(lastKnownCloudAt);
  const cloudTimestampDiffers = Boolean(
    remoteCloudAt && (!lastKnownCloudAt || remoteCloudMs !== lastKnownCloudMs)
  );
  const remoteChangedSinceKnown = Boolean(
    cloudTimestampDiffers && remote.metadata?.lastDeviceId !== deviceId
  );

  // Case 3: Fresh Device B OR Cloud updated from another device while Local has NO pending edits -> Hydrate Local Cache!
  if (
    remote.hasAnyCloudData &&
    (userStorage.isEmpty(localCacheUid) || !hasPendingLocalChanges)
  ) {
    const needsHydration =
      !lastSyncAt ||
      userStorage.isEmpty(localCacheUid) ||
      remoteChangedSinceKnown ||
      cloudTimestampDiffers;

    if (needsHydration) {
      localStorageLayer.writeWorkspaceSnapshot(remote.snapshot, localCacheUid, {
        markDirty: false,
        emitEvents: true,
      });
      onHydratedFromCloud?.();
      const syncedAt = remoteCloudAt || new Date().toISOString();
      recordSyncCacheState({
        localCacheUid,
        supabaseUserId,
        lastSyncedAt: syncedAt,
        cloudUpdatedAt: syncedAt,
        recordsSynced: remote.recordCount,
        clearPending: true,
        markMigrated: true,
      });
      return {
        success: true,
        status: "synced",
        action: "hydrated_from_cloud",
        lastSyncedAt: syncedAt,
        recordsSynced: remote.recordCount,
      };
    }

    const existingCount = Number(
      userStorage.getItem(STORAGE_BASE_SUPABASE_RECORDS_COUNT, localCacheUid) ||
        remote.recordCount
    );
    return {
      success: true,
      status: "synced",
      action: "already_in_sync",
      lastSyncedAt: lastSyncAt || remoteCloudAt,
      recordsSynced: existingCount,
    };
  }

  // Case 4: Both Local offline edits AND another device updated Cloud remotely -> Merge safely
  if (hasPendingLocalChanges && remoteChangedSinceKnown && !forcePush) {
    const mergedSnap = mergeWorkspaceSnapshots(remote.snapshot, localSnap);
    localStorageLayer.writeWorkspaceSnapshot(mergedSnap, localCacheUid, {
      markDirty: false,
      emitEvents: true,
    });
    onHydratedFromCloud?.();

    const written = await writeFullSupabaseWorkspaceSnapshot(
      supabase,
      supabaseUserId,
      mergedSnap,
      {
        pruneMissing: false,
        deviceId,
      }
    );
    const syncedAt = written.metadata.lastSyncedAt || new Date().toISOString();
    recordSyncCacheState({
      localCacheUid,
      supabaseUserId,
      lastSyncedAt: syncedAt,
      cloudUpdatedAt: syncedAt,
      recordsSynced: written.recordCount,
      clearPending: true,
      markMigrated: true,
    });
    return {
      success: true,
      status: "synced",
      action: "merged_conflict",
      lastSyncedAt: syncedAt,
      recordsSynced: written.recordCount,
    };
  }

  // Case 5: Normal push of local edits -> Supabase (safe deletion pruning allowed when already synced/hydrated)
  const canPruneDeletedRows = Boolean(lastSyncAt) || isLocallyMigrated || Boolean(forcePush);
  const written = await writeFullSupabaseWorkspaceSnapshot(
    supabase,
    supabaseUserId,
    localSnap,
    {
      pruneMissing: canPruneDeletedRows,
      deviceId,
    }
  );
  const stampAfter = userStorage.getItem(STORAGE_BASE_LOCAL_UPDATED_AT, localCacheUid);
  const modifiedDuringSync = Boolean(
    stampBeforeStart && stampAfter && stampBeforeStart !== stampAfter
  );
  const syncedAt = written.metadata.lastSyncedAt || new Date().toISOString();

  recordSyncCacheState({
    localCacheUid,
    supabaseUserId,
    lastSyncedAt: syncedAt,
    cloudUpdatedAt: syncedAt,
    recordsSynced: written.recordCount,
    clearPending: !modifiedDuringSync,
    markMigrated: true,
  });

  return {
    success: true,
    status: "synced",
    action: "pushed_local_to_cloud",
    lastSyncedAt: syncedAt,
    recordsSynced: written.recordCount,
  };
}
