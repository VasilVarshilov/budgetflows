import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AppNotification,
  AppSettings,
  BudgetConfig,
  CategoriesStore,
  ElectricityInputs,
  ElectricityRecord,
  ExpenseCategory,
  ExpenseItem,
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
} from "@/utils/backupRestore";
import { DEFAULT_INVENTORY_CATEGORIES } from "@/utils/categoryStorage";
import { createEmptyNotificationsState } from "@/utils/notificationsEngine";
import { normalizeDashboardCardOrder } from "@/components/dashboard/dashboardCardConfig";
import type { StoredTabMonthState } from "@/utils/tabMonthStorage";
import type { CloudSyncMetadataRecord, FullWorkspaceSnapshot } from "../interfaces";

const BATCH_SIZE = 200;

function assertValidCloudUserId(userId: string): string {
  const clean = typeof userId === "string" ? userId.trim() : "";
  if (!clean || clean === "guest") {
    throw new Error("Authenticated Supabase user ID is required for cloud operations.");
  }
  return clean;
}

function asObject(val: unknown): Record<string, any> {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, any>)
    : {};
}

function asArray<T = any>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function dedupeByKey<T>(rows: T[], keyFn: (row: T) => string): T[] {
  const map = new Map<string, T>();
  for (const row of rows) {
    const key = keyFn(row);
    if (!key) continue;
    map.set(key, row);
  }
  return Array.from(map.values());
}

async function batchUpsert(
  supabase: SupabaseClient,
  table: string,
  rows: Record<string, any>[],
  onConflict: string
): Promise<void> {
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from(table)
      .upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`[SupabaseCloud:${table}] Upsert failed: ${error.message}`);
    }
  }
}

async function pruneMissingRowsByKey(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  keyColumn: string,
  keepKeys: Set<string>
): Promise<void> {
  const { data, error } = await supabase
    .from(table)
    .select(keyColumn)
    .eq("user_id", userId);

  if (error) {
    throw new Error(`[SupabaseCloud:${table}] Read keys failed: ${error.message}`);
  }

  const missing = (data || [])
    .map((r: any) => asString(r?.[keyColumn]))
    .filter((k) => k && !keepKeys.has(k));

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    const { error: delError } = await supabase
      .from(table)
      .delete()
      .eq("user_id", userId)
      .in(keyColumn, chunk);
    if (delError) {
      throw new Error(`[SupabaseCloud:${table}] Delete stale rows failed: ${delError.message}`);
    }
  }
}

async function pruneMissingCategories(
  supabase: SupabaseClient,
  userId: string,
  keepPairs: Set<string>
): Promise<void> {
  const { data, error } = await supabase
    .from("user_categories")
    .select("scope, id")
    .eq("user_id", userId);

  if (error) {
    throw new Error(`[SupabaseCloud:user_categories] Read keys failed: ${error.message}`);
  }

  for (const row of data || []) {
    const scope = asString((row as any)?.scope);
    const id = asString((row as any)?.id);
    if (!scope || !id) continue;
    if (!keepPairs.has(`${scope}::${id}`)) {
      const { error: delError } = await supabase
        .from("user_categories")
        .delete()
        .eq("user_id", userId)
        .eq("scope", scope)
        .eq("id", id);
      if (delError) {
        throw new Error(`[SupabaseCloud:user_categories] Delete failed: ${delError.message}`);
      }
    }
  }
}

function makeDefaultMonthlyShell(monthKey: string): MonthlyRecord {
  return {
    month: monthKey,
    tab: "expenses",
    inputs: {
      old_t1: 0,
      new_t1: 0,
      old_t2: 0,
      new_t2: 0,
      day_price_with_vat: 0,
      night_price_with_vat: 0,
      invoice_total: 0,
    },
    results: {
      cons_t1_kwh: 0,
      cons_t2_kwh: 0,
      total_cons_em1_kwh: 0,
      cost_em1_eur: 0,
      em2_remainder_eur: 0,
    },
    expenses: {
      saved_em2_eur: 0,
      fixed_expenses: [],
      additional_expenses: [],
    },
    incomes: [],
    meta: {
      generated_at: new Date().toISOString(),
    },
  };
}

export function countWorkspaceRecords(snapshot: FullWorkspaceSnapshot): number {
  let count = 0;
  const monthEntries = Object.values(snapshot.monthlyRecords || {});
  count += monthEntries.length;
  for (const rec of monthEntries) {
    count += Array.isArray(rec?.expenses?.fixed_expenses)
      ? rec.expenses.fixed_expenses.length
      : 0;
    count += Array.isArray(rec?.expenses?.additional_expenses)
      ? rec.expenses.additional_expenses.length
      : 0;
    count += Array.isArray(rec?.incomes) ? rec.incomes.length : 0;
  }
  count += (snapshot.recurringIncomes || []).length;
  count += (snapshot.dismissedRecurrences || []).length;
  count += (snapshot.savings || []).length;
  count += (snapshot.savingsGoals || []).length;
  count += (snapshot.budgets || []).length;
  count += (snapshot.categories?.expenseCategories || []).length;
  count += (snapshot.categories?.incomeCategories || []).length;
  count += (snapshot.inventoryCategories || []).length;
  count += (snapshot.homeInventory || []).length;
  count += (snapshot.inventoryMovements || []).length;
  count += (snapshot.shoppingChecklists || []).length;
  count += (snapshot.electricityHistory || []).length;
  count += (snapshot.notifications?.notifications || []).length;
  count += 1; // user_settings
  return count;
}

export async function readCloudSyncMetadata(
  supabase: SupabaseClient,
  supabaseUserId: string
): Promise<CloudSyncMetadataRecord | null> {
  const userId = assertValidCloudUserId(supabaseUserId);
  const { data, error } = await supabase
    .from("cloud_sync_metadata")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(`[SupabaseCloud:cloud_sync_metadata] Read failed: ${error.message}`);
  }
  if (!data) return null;

  return {
    userId: asString(data.user_id, userId),
    lastSyncedAt: data.last_synced_at ? asString(data.last_synced_at) : null,
    lastDeviceId: data.last_device_id ? asString(data.last_device_id) : null,
    schemaVersion: asNumber(data.schema_version, 2),
    recordsSynced: asNumber(data.records_synced, 0),
    migratedFromLocalAt: data.migrated_from_local_at
      ? asString(data.migrated_from_local_at)
      : null,
    domainVersions: asObject(data.domain_versions),
    updatedAt: data.updated_at ? asString(data.updated_at) : null,
  };
}

export async function writeCloudSyncMetadata(
  supabase: SupabaseClient,
  supabaseUserId: string,
  patch: Partial<Omit<CloudSyncMetadataRecord, "userId">>
): Promise<CloudSyncMetadataRecord> {
  const userId = assertValidCloudUserId(supabaseUserId);
  const existing = await readCloudSyncMetadata(supabase, userId).catch(() => null);
  const nowIso = new Date().toISOString();

  const row = {
    user_id: userId,
    last_synced_at: patch.lastSyncedAt ?? existing?.lastSyncedAt ?? nowIso,
    last_device_id: patch.lastDeviceId ?? existing?.lastDeviceId ?? null,
    schema_version: patch.schemaVersion ?? existing?.schemaVersion ?? 2,
    records_synced: patch.recordsSynced ?? existing?.recordsSynced ?? 0,
    migrated_from_local_at:
      patch.migratedFromLocalAt !== undefined
        ? patch.migratedFromLocalAt
        : existing?.migratedFromLocalAt ?? null,
    domain_versions: {
      ...(existing?.domainVersions || {}),
      ...(patch.domainVersions || {}),
    },
  };

  const { data, error } = await supabase
    .from("cloud_sync_metadata")
    .upsert(row, { onConflict: "user_id" })
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(`[SupabaseCloud:cloud_sync_metadata] Write failed: ${error.message}`);
  }

  return {
    userId,
    lastSyncedAt: data?.last_synced_at ? asString(data.last_synced_at) : row.last_synced_at,
    lastDeviceId: data?.last_device_id ? asString(data.last_device_id) : row.last_device_id,
    schemaVersion: asNumber(data?.schema_version, row.schema_version),
    recordsSynced: asNumber(data?.records_synced, row.records_synced),
    migratedFromLocalAt: data?.migrated_from_local_at
      ? asString(data.migrated_from_local_at)
      : row.migrated_from_local_at,
    domainVersions: asObject(data?.domain_versions || row.domain_versions),
    updatedAt: data?.updated_at ? asString(data.updated_at) : nowIso,
  };
}

export async function readMonthlyRecordsFromSupabase(
  supabase: SupabaseClient,
  supabaseUserId: string
): Promise<{
  monthlyRecords: Record<string, MonthlyRecord>;
  rawRowCount: number;
}> {
  const userId = assertValidCloudUserId(supabaseUserId);

  const [monthsRes, expensesRes, incomesRes] = await Promise.all([
    supabase.from("user_monthly_records").select("*").eq("user_id", userId),
    supabase.from("user_expenses").select("*").eq("user_id", userId),
    supabase.from("user_incomes").select("*").eq("user_id", userId),
  ]);

  if (monthsRes.error) {
    throw new Error(`[SupabaseCloud:user_monthly_records] Read failed: ${monthsRes.error.message}`);
  }
  if (expensesRes.error) {
    throw new Error(`[SupabaseCloud:user_expenses] Read failed: ${expensesRes.error.message}`);
  }
  if (incomesRes.error) {
    throw new Error(`[SupabaseCloud:user_incomes] Read failed: ${incomesRes.error.message}`);
  }

  const monthlyMap: Record<string, MonthlyRecord> = {};

  for (const row of monthsRes.data || []) {
    const monthKey = asString(row.month_key);
    if (!monthKey) continue;
    const shell = makeDefaultMonthlyShell(monthKey);
    const inputs = asObject(row.inputs);
    const results = asObject(row.results);
    const meta = asObject(row.meta);
    monthlyMap[monthKey] = {
      ...shell,
      tab: asString(row.tab, "expenses"),
      inputs: { ...shell.inputs, ...inputs },
      results: { ...shell.results, ...results },
      expenses: {
        saved_em2_eur: asNumber(row.saved_em2_eur, 0),
        fixed_expenses: [],
        additional_expenses: [],
      },
      incomes: [],
      meta: {
        generated_at: asString(meta.generated_at, shell.meta.generated_at),
      },
    };
  }

  for (const row of expensesRes.data || []) {
    const monthKey = asString(row.month_key);
    const id = asString(row.id);
    if (!monthKey || !id) continue;
    if (!monthlyMap[monthKey]) {
      monthlyMap[monthKey] = makeDefaultMonthlyShell(monthKey);
    }
    const payload = asObject(row.payload);
    const item: ExpenseItem = {
      ...(payload as ExpenseItem),
      id,
      categoryId: asString(payload.categoryId ?? row.category_id, "other"),
      categoryName: asString(payload.categoryName ?? row.category_name, "Други"),
      categoryIcon: asString(payload.categoryIcon, "ShoppingBag"),
      categoryColor: asString(payload.categoryColor, "bg-slate-100 text-slate-600"),
      amount: asNumber(payload.amount ?? row.amount, 0),
      date: asString(payload.date ?? row.date, new Date().toISOString()),
    };
    const group = row.expense_group === "fixed" ? "fixed_expenses" : "additional_expenses";
    monthlyMap[monthKey].expenses = monthlyMap[monthKey].expenses || {
      saved_em2_eur: 0,
      fixed_expenses: [],
      additional_expenses: [],
    };
    monthlyMap[monthKey].expenses![group].push(item);
  }

  for (const row of incomesRes.data || []) {
    const monthKey = asString(row.month_key);
    const id = asString(row.id);
    if (!monthKey || !id) continue;
    if (!monthlyMap[monthKey]) {
      monthlyMap[monthKey] = makeDefaultMonthlyShell(monthKey);
    }
    const payload = asObject(row.payload);
    const inc: IncomeItem = {
      ...(payload as IncomeItem),
      id,
      categoryId: asString(payload.categoryId ?? row.category_id, "other_income"),
      categoryName: asString(payload.categoryName ?? row.category_name, "Приход"),
      categoryIcon: asString(payload.categoryIcon, "Wallet"),
      categoryColor: asString(payload.categoryColor, "bg-emerald-100 text-emerald-600"),
      amount: asNumber(payload.amount ?? row.amount, 0),
      date: asString(payload.date ?? row.date, new Date().toISOString()),
    };
    monthlyMap[monthKey].incomes = monthlyMap[monthKey].incomes || [];
    monthlyMap[monthKey].incomes!.push(inc);
  }

  const rawRowCount =
    (monthsRes.data?.length || 0) +
    (expensesRes.data?.length || 0) +
    (incomesRes.data?.length || 0);

  return { monthlyRecords: monthlyMap, rawRowCount };
}

export async function writeMonthlyRecordsToSupabase(
  supabase: SupabaseClient,
  supabaseUserId: string,
  monthlyRecords: Record<string, MonthlyRecord>,
  pruneMissing = false
): Promise<void> {
  const userId = assertValidCloudUserId(supabaseUserId);
  const monthRows: Record<string, any>[] = [];
  const expenseRows: Record<string, any>[] = [];
  const incomeRows: Record<string, any>[] = [];

  for (const [monthKey, record] of Object.entries(monthlyRecords || {})) {
    if (!monthKey || !record) continue;
    monthRows.push({
      user_id: userId,
      month_key: monthKey,
      tab: record.tab || "expenses",
      saved_em2_eur: asNumber(record.expenses?.saved_em2_eur, 0),
      inputs: asObject(record.inputs),
      results: asObject(record.results),
      meta: asObject(record.meta),
    });

    for (const fixed of asArray<ExpenseItem>(record.expenses?.fixed_expenses)) {
      if (!fixed?.id) continue;
      expenseRows.push({
        user_id: userId,
        id: fixed.id,
        month_key: monthKey,
        expense_group: "fixed",
        category_id: fixed.categoryId || "",
        category_name: fixed.categoryName || "",
        amount: asNumber(fixed.amount, 0),
        date: fixed.date || null,
        expected_date: fixed.expectedDate || null,
        completed: typeof fixed.completed === "boolean" ? fixed.completed : null,
        repeat: fixed.repeat || null,
        merchant_name: fixed.merchantName || null,
        note: fixed.note || null,
        payload: fixed,
      });
    }

    for (const additional of asArray<ExpenseItem>(record.expenses?.additional_expenses)) {
      if (!additional?.id) continue;
      expenseRows.push({
        user_id: userId,
        id: additional.id,
        month_key: monthKey,
        expense_group: "additional",
        category_id: additional.categoryId || "",
        category_name: additional.categoryName || "",
        amount: asNumber(additional.amount, 0),
        date: additional.date || null,
        expected_date: additional.expectedDate || null,
        completed: typeof additional.completed === "boolean" ? additional.completed : null,
        repeat: additional.repeat || null,
        merchant_name: additional.merchantName || null,
        note: additional.note || null,
        payload: additional,
      });
    }

    for (const inc of asArray<IncomeItem>(record.incomes)) {
      if (!inc?.id) continue;
      incomeRows.push({
        user_id: userId,
        id: inc.id,
        month_key: monthKey,
        category_id: inc.categoryId || "",
        category_name: inc.categoryName || "",
        amount: asNumber(inc.amount, 0),
        date: inc.date || null,
        expected_date: inc.expectedDate || null,
        completed: typeof inc.completed === "boolean" ? inc.completed : null,
        repeat: inc.repeat || null,
        type: inc.type || "income",
        note: inc.note || null,
        payload: inc,
      });
    }
  }

  const dedupedMonths = dedupeByKey(monthRows, (r) => r.month_key);
  const dedupedExpenses = dedupeByKey(expenseRows, (r) => r.id);
  const dedupedIncomes = dedupeByKey(incomeRows, (r) => r.id);

  await Promise.all([
    batchUpsert(supabase, "user_monthly_records", dedupedMonths, "user_id,month_key"),
    batchUpsert(supabase, "user_expenses", dedupedExpenses, "user_id,id"),
    batchUpsert(supabase, "user_incomes", dedupedIncomes, "user_id,id"),
  ]);

  if (pruneMissing) {
    await Promise.all([
      pruneMissingRowsByKey(
        supabase,
        "user_monthly_records",
        userId,
        "month_key",
        new Set(dedupedMonths.map((r) => r.month_key))
      ),
      pruneMissingRowsByKey(
        supabase,
        "user_expenses",
        userId,
        "id",
        new Set(dedupedExpenses.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "user_incomes",
        userId,
        "id",
        new Set(dedupedIncomes.map((r) => r.id))
      ),
    ]);
  }
}

export async function readFullSupabaseWorkspaceSnapshot(
  supabase: SupabaseClient,
  supabaseUserId: string
): Promise<{
  snapshot: FullWorkspaceSnapshot;
  metadata: CloudSyncMetadataRecord | null;
  hasAnyCloudData: boolean;
  recordCount: number;
}> {
  const userId = assertValidCloudUserId(supabaseUserId);

  const [
    monthlyResult,
    recurringRes,
    calendarRes,
    savingsRes,
    goalsRes,
    budgetsRes,
    categoriesRes,
    inventoryRes,
    movementsRes,
    checklistsRes,
    electricityRes,
    notificationsRes,
    settingsRes,
    metadata,
  ] = await Promise.all([
    readMonthlyRecordsFromSupabase(supabase, userId),
    supabase.from("recurring_incomes").select("*").eq("user_id", userId),
    supabase.from("calendar_events").select("*").eq("user_id", userId),
    supabase.from("user_savings").select("*").eq("user_id", userId),
    supabase.from("savings_goals").select("*").eq("user_id", userId),
    supabase.from("user_budgets").select("*").eq("user_id", userId),
    supabase.from("user_categories").select("*").eq("user_id", userId),
    supabase.from("home_inventory").select("*").eq("user_id", userId),
    supabase.from("inventory_movements").select("*").eq("user_id", userId),
    supabase.from("shopping_checklists").select("*").eq("user_id", userId),
    supabase.from("electricity_records").select("*").eq("user_id", userId),
    supabase.from("user_notifications").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("user_settings").select("*").eq("user_id", userId).maybeSingle(),
    readCloudSyncMetadata(supabase, userId),
  ]);

  const errors: string[] = [];
  if (recurringRes.error) errors.push(`recurring_incomes: ${recurringRes.error.message}`);
  if (calendarRes.error) errors.push(`calendar_events: ${calendarRes.error.message}`);
  if (savingsRes.error) errors.push(`user_savings: ${savingsRes.error.message}`);
  if (goalsRes.error) errors.push(`savings_goals: ${goalsRes.error.message}`);
  if (budgetsRes.error) errors.push(`user_budgets: ${budgetsRes.error.message}`);
  if (categoriesRes.error) errors.push(`user_categories: ${categoriesRes.error.message}`);
  if (inventoryRes.error) errors.push(`home_inventory: ${inventoryRes.error.message}`);
  if (movementsRes.error) errors.push(`inventory_movements: ${movementsRes.error.message}`);
  if (checklistsRes.error) errors.push(`shopping_checklists: ${checklistsRes.error.message}`);
  if (electricityRes.error) errors.push(`electricity_records: ${electricityRes.error.message}`);
  if (notificationsRes.error) errors.push(`user_notifications: ${notificationsRes.error.message}`);
  if (settingsRes.error) errors.push(`user_settings: ${settingsRes.error.message}`);
  if (errors.length > 0) {
    throw new Error(`[SupabaseCloud] Failed reading workspace: ${errors.join("; ")}`);
  }

  const recurringIncomes: RecurringIncomeTemplate[] = (recurringRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      categoryId: asString(r.payload?.categoryId ?? r.category_id, "other_income"),
      categoryName: asString(r.payload?.categoryName ?? r.category_name),
      categoryIcon: asString(r.payload?.categoryIcon, "Wallet"),
      categoryColor: asString(r.payload?.categoryColor, "bg-emerald-100 text-emerald-600"),
      amount: asNumber(r.payload?.amount ?? r.amount, 0),
      frequency: (r.payload?.frequency ?? r.frequency ?? "monthly") as RecurringIncomeTemplate["frequency"],
      startDate: asString(r.payload?.startDate ?? r.start_date, ""),
      active: typeof r.active === "boolean" ? r.active : true,
      createdAt: asString(r.payload?.createdAt ?? r.created_at, new Date().toISOString()),
    }))
    .filter((r) => Boolean(r.id));

  const dismissedRecurrences: string[] = (calendarRes.data || [])
    .filter((r: any) => r.event_type === "recurrence_dismissal" || r.status === "dismissed")
    .map((r: any) => asString(r.payload?.compositeKey ?? r.event_key))
    .filter(Boolean);

  const savings: IncomeItem[] = (savingsRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      amount: asNumber(r.payload?.amount ?? r.amount, 0),
    }))
    .filter((r) => Boolean(r.id)) as IncomeItem[];

  const savingsGoals: SavingsGoal[] = (goalsRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      name: asString(r.payload?.name ?? r.name),
      targetAmount: asNumber(r.payload?.targetAmount ?? r.target_amount, 0),
      allocatedAmount: asNumber(r.payload?.allocatedAmount ?? r.allocated_amount, 0),
      isEmergencyFund: Boolean(r.payload?.isEmergencyFund ?? r.is_emergency_fund),
      archived: Boolean(r.payload?.archived ?? r.archived),
    }))
    .filter((g) => Boolean(g.id && g.name)) as SavingsGoal[];

  const budgets: BudgetConfig[] = (budgetsRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      categoryName: asString(r.payload?.categoryName ?? r.category_name),
      monthlyLimit: asNumber(r.payload?.monthlyLimit ?? r.monthly_limit, 0),
    }))
    .filter((b) => Boolean(b.id && b.categoryName));

  const totalBudgetEntry = budgets.find(
    (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
  );
  const totalMonthlyBudget =
    totalBudgetEntry && totalBudgetEntry.monthlyLimit > 0
      ? totalBudgetEntry.monthlyLimit
      : null;

  const expenseCategoriesRaw: ExpenseCategory[] = [];
  const incomeCategoriesRaw: ExpenseCategory[] = [];
  const inventoryCategoriesRaw: ExpenseCategory[] = [];
  for (const row of categoriesRes.data || []) {
    const scope = asString(row.scope);
    const cat: ExpenseCategory = {
      ...asObject(row.payload),
      id: asString(row.id),
      name: asString(row.payload?.name ?? row.name),
      iconName: asString(row.payload?.iconName ?? row.icon_name, "Tag"),
      colorClass: asString(row.payload?.colorClass ?? row.color_class, "bg-slate-100 text-slate-600"),
      isCustom: Boolean(row.payload?.isCustom ?? row.is_custom),
    };
    if (!cat.id || !cat.name) continue;
    if (scope === "expense") expenseCategoriesRaw.push(cat);
    else if (scope === "income") incomeCategoriesRaw.push(cat);
    else if (scope === "inventory") inventoryCategoriesRaw.push(cat);
  }

  const categories: CategoriesStore = {
    expenseCategories:
      expenseCategoriesRaw.length > 0 ? expenseCategoriesRaw : DEFAULT_EXPENSE_CATEGORIES,
    incomeCategories:
      incomeCategoriesRaw.length > 0 ? incomeCategoriesRaw : DEFAULT_INCOME_CATEGORIES,
  };
  const inventoryCategories: ExpenseCategory[] =
    inventoryCategoriesRaw.length > 0
      ? inventoryCategoriesRaw
      : DEFAULT_INVENTORY_CATEGORIES;

  const homeInventory: HomeInventoryItem[] = (inventoryRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      name: asString(r.payload?.name ?? r.name),
      quantity: asNumber(r.payload?.quantity ?? r.quantity, 0),
      unit: asString(r.payload?.unit ?? r.unit, "pcs"),
    }))
    .filter((i) => Boolean(i.id && i.name)) as HomeInventoryItem[];

  const inventoryMovements: InventoryMovementRecord[] = (movementsRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      itemId: asString(r.payload?.itemId ?? r.item_id),
      action: (r.payload?.action ?? r.action ?? "adjustment") as any,
      date: asString(r.payload?.date ?? r.date),
      dateKey: asString(r.payload?.dateKey ?? r.date_key),
      quantityDelta: asNumber(r.payload?.quantityDelta ?? r.quantity_delta, 0),
      quantityAfter: asNumber(r.payload?.quantityAfter ?? r.quantity_after, 0),
    }))
    .filter((m) => Boolean(m.id && m.itemId))
    .sort((a, b) => b.date.localeCompare(a.date)) as InventoryMovementRecord[];

  const shoppingChecklists: ShoppingChecklist[] = (checklistsRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      name: asString(r.payload?.name ?? r.name),
      items: asArray(r.items ?? r.payload?.items),
    }))
    .filter((c) => Boolean(c.id)) as ShoppingChecklist[];

  const electricityHistory: ElectricityRecord[] = (electricityRes.data || [])
    .map((r: any) => ({
      ...asObject(r.payload),
      id: asString(r.id),
      month: asString(r.payload?.month ?? r.month),
      year: asString(r.payload?.year ?? r.year),
      periodLabel: asString(r.payload?.periodLabel ?? r.period_label),
      totalCost: asNumber(r.payload?.totalCost ?? r.total_cost, 0),
      consumption: asNumber(r.payload?.consumption ?? r.consumption, 0),
    }))
    .filter((e) => Boolean(e.id)) as ElectricityRecord[];

  const notifRow = notificationsRes.data;
  const notifications: NotificationsStoreState = notifRow
    ? {
        notifications: asArray<AppNotification>(notifRow.notifications),
        suppressedKeys: asObject(notifRow.suppressed_keys),
      }
    : createEmptyNotificationsState();

  const settingsRow = settingsRes.data;
  const settingsPayload = asObject(settingsRow?.settings_payload);
  const settings: AppSettings = settingsRow
    ? {
        ...DEFAULT_SETTINGS,
        ...settingsPayload,
        currency: asString(settingsRow.currency, settingsPayload.currency || DEFAULT_SETTINGS.currency),
        language: asString(settingsRow.language, settingsPayload.language || DEFAULT_SETTINGS.language),
        theme: (settingsRow.theme || settingsPayload.theme || DEFAULT_SETTINGS.theme) as AppSettings["theme"],
        autoSaveElectricity:
          typeof settingsRow.auto_save_electricity === "boolean"
            ? settingsRow.auto_save_electricity
            : DEFAULT_SETTINGS.autoSaveElectricity,
        defaultPriceT1: asString(
          settingsRow.default_price_t1,
          settingsPayload.defaultPriceT1 || DEFAULT_SETTINGS.defaultPriceT1
        ),
        defaultPriceT2: asString(
          settingsRow.default_price_t2,
          settingsPayload.defaultPriceT2 || DEFAULT_SETTINGS.defaultPriceT2
        ),
        notificationReminder:
          typeof settingsRow.notification_reminder === "boolean"
            ? settingsRow.notification_reminder
            : DEFAULT_SETTINGS.notificationReminder,
        savingsTargetPercent: asNumber(
          settingsRow.savings_target_percent,
          settingsPayload.savingsTargetPercent ?? DEFAULT_SETTINGS.savingsTargetPercent ?? 20
        ),
      }
    : { ...DEFAULT_SETTINGS };

  const dashboardPrefs = asObject(settingsRow?.dashboard_preferences);
  const dashboardCardOrder = normalizeDashboardCardOrder(dashboardPrefs.cardOrder);
  const electricityLastReadings = settingsRow?.electricity_last_readings
    ? (asObject(settingsRow.electricity_last_readings) as ElectricityInputs)
    : null;
  const deletedElectricityExpenseIds = asArray<string>(
    settingsRow?.deleted_electricity_expense_ids
  ).filter((x) => typeof x === "string");
  const selectedMonths = asObject(settingsRow?.selected_months);
  const expensesSelectedMonth = (selectedMonths.expenses || null) as StoredTabMonthState | null;
  const incomeSelectedMonth = (selectedMonths.income || null) as StoredTabMonthState | null;

  const hasAnyCloudData =
    Boolean(metadata) ||
    Boolean(settingsRow) ||
    Boolean(notifRow) ||
    monthlyResult.rawRowCount > 0 ||
    recurringIncomes.length > 0 ||
    dismissedRecurrences.length > 0 ||
    savings.length > 0 ||
    savingsGoals.length > 0 ||
    budgets.length > 0 ||
    expenseCategoriesRaw.length > 0 ||
    incomeCategoriesRaw.length > 0 ||
    inventoryCategoriesRaw.length > 0 ||
    homeInventory.length > 0 ||
    inventoryMovements.length > 0 ||
    shoppingChecklists.length > 0 ||
    electricityHistory.length > 0;

  const snapshot: FullWorkspaceSnapshot = {
    monthlyRecords: monthlyResult.monthlyRecords,
    recurringIncomes,
    dismissedRecurrences,
    savings,
    savingsGoals,
    budgets,
    totalMonthlyBudget,
    categories,
    inventoryCategories,
    homeInventory,
    inventoryMovements,
    shoppingChecklists,
    electricityHistory,
    electricityLastReadings,
    deletedElectricityExpenseIds,
    notifications,
    settings,
    dashboardCardOrder,
    expensesSelectedMonth,
    incomeSelectedMonth,
    localUpdatedAt: metadata?.lastSyncedAt || settingsRow?.updated_at || null,
  };

  return {
    snapshot,
    metadata,
    hasAnyCloudData,
    recordCount: countWorkspaceRecords(snapshot),
  };
}

export async function writeFullSupabaseWorkspaceSnapshot(
  supabase: SupabaseClient,
  supabaseUserId: string,
  snapshot: FullWorkspaceSnapshot,
  options?: {
    pruneMissing?: boolean;
    deviceId?: string | null;
    migratedFromLocalAt?: string | null;
  }
): Promise<{ recordCount: number; metadata: CloudSyncMetadataRecord }> {
  const userId = assertValidCloudUserId(supabaseUserId);
  const pruneMissing = options?.pruneMissing === true;

  await writeMonthlyRecordsToSupabase(
    supabase,
    userId,
    snapshot.monthlyRecords || {},
    pruneMissing
  );

  // 2. Recurring Incomes
  const recurringRows = dedupeByKey(
    (snapshot.recurringIncomes || [])
      .filter((r) => Boolean(r?.id))
      .map((r) => ({
        user_id: userId,
        id: r.id,
        category_name: r.categoryName || "",
        amount: asNumber(r.amount, 0),
        frequency: r.frequency || "monthly",
        active: typeof r.active === "boolean" ? r.active : true,
        start_date: r.startDate || null,
        payload: r,
      })),
    (r) => r.id
  );

  // 3. Calendar / Recurrence Tombstones
  const calendarRows = dedupeByKey(
    (snapshot.dismissedRecurrences || [])
      .filter((k) => typeof k === "string" && k.trim().length > 0)
      .map((compositeKey) => {
        const [sourceId = "", occurrenceKey = ""] = compositeKey.split("::");
        return {
          user_id: userId,
          event_key: compositeKey,
          event_type: "recurrence_dismissal",
          source_id: sourceId || null,
          occurrence_key: occurrenceKey || null,
          status: "dismissed",
          payload: { compositeKey },
        };
      }),
    (r) => r.event_key
  );

  // 4. Savings
  const savingsRows = dedupeByKey(
    (snapshot.savings || [])
      .filter((s) => Boolean(s?.id))
      .map((s) => ({
        user_id: userId,
        id: s.id,
        amount: asNumber(s.amount, 0),
        tx_type: s.type || "income",
        category_id: s.categoryId || "",
        category_name: s.categoryName || "",
        date: s.date || null,
        note: s.note || null,
        payload: s,
      })),
    (r) => r.id
  );

  // 5. Savings Goals
  const goalRows = dedupeByKey(
    (snapshot.savingsGoals || [])
      .filter((g) => Boolean(g?.id && g?.name))
      .map((g) => ({
        user_id: userId,
        id: g.id,
        name: g.name,
        target_amount: asNumber(g.targetAmount, 0),
        allocated_amount: asNumber(g.allocatedAmount, 0),
        is_emergency_fund: Boolean(g.isEmergencyFund),
        archived: Boolean(g.archived),
        payload: g,
      })),
    (r) => r.id
  );

  // 6. Budgets (preserve total_monthly entry if set)
  const budgetList = [...(snapshot.budgets || [])];
  if (
    snapshot.totalMonthlyBudget &&
    snapshot.totalMonthlyBudget > 0 &&
    !budgetList.some(
      (b) => b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__"
    )
  ) {
    budgetList.unshift({
      id: "total_monthly",
      categoryName: "__TOTAL_MONTHLY__",
      monthlyLimit: snapshot.totalMonthlyBudget,
      period: "monthly",
    });
  }
  const budgetRows = dedupeByKey(
    budgetList
      .filter((b) => Boolean(b?.id))
      .map((b) => ({
        user_id: userId,
        id: b.id,
        category_name: b.categoryName || "",
        monthly_limit: asNumber(b.monthlyLimit, 0),
        is_total_monthly: b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__",
        period: b.period || null,
        payload: b,
      })),
    (r) => r.id
  );

  // 7. Categories (expense, income, inventory)
  const categoryRows = dedupeByKey(
    [
      ...(snapshot.categories?.expenseCategories || []).map((c) => ({
        user_id: userId,
        scope: "expense",
        id: c.id,
        name: c.name,
        icon_name: c.iconName || "Tag",
        color_class: c.colorClass || "bg-slate-100 text-slate-600",
        is_custom: Boolean(c.isCustom),
        payload: c,
      })),
      ...(snapshot.categories?.incomeCategories || []).map((c) => ({
        user_id: userId,
        scope: "income",
        id: c.id,
        name: c.name,
        icon_name: c.iconName || "Wallet",
        color_class: c.colorClass || "bg-slate-100 text-slate-600",
        is_custom: Boolean(c.isCustom),
        payload: c,
      })),
      ...(snapshot.inventoryCategories || []).map((c) => ({
        user_id: userId,
        scope: "inventory",
        id: c.id,
        name: c.name,
        icon_name: c.iconName || "Package",
        color_class: c.colorClass || "bg-slate-100 text-slate-600",
        is_custom: Boolean(c.isCustom),
        payload: c,
      })),
    ].filter((c) => Boolean(c.id && c.name)),
    (r) => `${r.scope}::${r.id}`
  );

  // 8. Home Inventory & Movements
  const inventoryRows = dedupeByKey(
    (snapshot.homeInventory || [])
      .filter((i) => Boolean(i?.id && i?.name))
      .map((i) => ({
        user_id: userId,
        id: i.id,
        name: i.name,
        category_id: i.categoryId || null,
        quantity: asNumber(i.quantity, 0),
        min_quantity: typeof i.minQuantity === "number" ? i.minQuantity : null,
        unit: i.unit || "pcs",
        expiration_date: i.expirationDate || null,
        payload: i,
      })),
    (r) => r.id
  );

  const movementRows = dedupeByKey(
    (snapshot.inventoryMovements || [])
      .filter((m) => Boolean(m?.id && m?.itemId))
      .map((m) => ({
        user_id: userId,
        id: m.id,
        item_id: m.itemId,
        action: m.action || "adjustment",
        date: m.date || new Date().toISOString(),
        date_key: m.dateKey || (m.date || "").slice(0, 10),
        quantity_before: typeof m.quantityBefore === "number" ? m.quantityBefore : null,
        quantity_delta: asNumber(m.quantityDelta, 0),
        quantity_after: asNumber(m.quantityAfter, 0),
        payload: m,
      })),
    (r) => r.id
  );

  // 9. Shopping Checklists
  const checklistRows = dedupeByKey(
    (snapshot.shoppingChecklists || [])
      .filter((c) => Boolean(c?.id))
      .map((c) => ({
        user_id: userId,
        id: c.id,
        name: c.name || "Checklist",
        items: asArray(c.items),
        payload: c,
      })),
    (r) => r.id
  );

  // 10. Electricity Records
  const electricityRows = dedupeByKey(
    (snapshot.electricityHistory || [])
      .filter((e) => Boolean(e?.id))
      .map((e) => ({
        user_id: userId,
        id: e.id,
        month: e.month || "",
        year: e.year || "",
        period_label: e.periodLabel || "",
        total_cost: asNumber(e.totalCost, 0),
        consumption: asNumber(e.consumption, 0),
        payload: e,
      })),
    (r) => r.id
  );

  // 11. Notifications
  const notifRow = {
    user_id: userId,
    notifications: asArray(snapshot.notifications?.notifications),
    suppressed_keys: asObject(snapshot.notifications?.suppressedKeys),
  };

  // 12. Settings & UI Preferences
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(snapshot.settings || {}),
  };
  const settingsRow = {
    user_id: userId,
    currency: settings.currency || "EUR",
    language: settings.language || "en",
    theme: settings.theme || "system",
    auto_save_electricity: Boolean(settings.autoSaveElectricity),
    default_price_t1: settings.defaultPriceT1 || "0.15458",
    default_price_t2: settings.defaultPriceT2 || "0.09226",
    notification_reminder: Boolean(settings.notificationReminder ?? true),
    savings_target_percent: asNumber(settings.savingsTargetPercent, 20),
    dashboard_preferences: {
      cardOrder: normalizeDashboardCardOrder(snapshot.dashboardCardOrder),
    },
    electricity_last_readings: snapshot.electricityLastReadings || null,
    deleted_electricity_expense_ids: asArray<string>(
      snapshot.deletedElectricityExpenseIds
    ),
    selected_months: {
      expenses: snapshot.expensesSelectedMonth || null,
      income: snapshot.incomeSelectedMonth || null,
    },
    settings_payload: settings,
  };

  await Promise.all([
    batchUpsert(supabase, "recurring_incomes", recurringRows, "user_id,id"),
    batchUpsert(supabase, "calendar_events", calendarRows, "user_id,event_key"),
    batchUpsert(supabase, "user_savings", savingsRows, "user_id,id"),
    batchUpsert(supabase, "savings_goals", goalRows, "user_id,id"),
    batchUpsert(supabase, "user_budgets", budgetRows, "user_id,id"),
    batchUpsert(supabase, "user_categories", categoryRows, "user_id,scope,id"),
    batchUpsert(supabase, "home_inventory", inventoryRows, "user_id,id"),
    batchUpsert(supabase, "inventory_movements", movementRows, "user_id,id"),
    batchUpsert(supabase, "shopping_checklists", checklistRows, "user_id,id"),
    batchUpsert(supabase, "electricity_records", electricityRows, "user_id,id"),
    batchUpsert(supabase, "user_notifications", [notifRow], "user_id"),
    batchUpsert(supabase, "user_settings", [settingsRow], "user_id"),
  ]);

  if (pruneMissing) {
    await Promise.all([
      pruneMissingRowsByKey(
        supabase,
        "recurring_incomes",
        userId,
        "id",
        new Set(recurringRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "calendar_events",
        userId,
        "event_key",
        new Set(calendarRows.map((r) => r.event_key))
      ),
      pruneMissingRowsByKey(
        supabase,
        "user_savings",
        userId,
        "id",
        new Set(savingsRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "savings_goals",
        userId,
        "id",
        new Set(goalRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "user_budgets",
        userId,
        "id",
        new Set(budgetRows.map((r) => r.id))
      ),
      pruneMissingCategories(
        supabase,
        userId,
        new Set(categoryRows.map((r) => `${r.scope}::${r.id}`))
      ),
      pruneMissingRowsByKey(
        supabase,
        "home_inventory",
        userId,
        "id",
        new Set(inventoryRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "inventory_movements",
        userId,
        "id",
        new Set(movementRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "shopping_checklists",
        userId,
        "id",
        new Set(checklistRows.map((r) => r.id))
      ),
      pruneMissingRowsByKey(
        supabase,
        "electricity_records",
        userId,
        "id",
        new Set(electricityRows.map((r) => r.id))
      ),
    ]);
  }

  const recordCount = countWorkspaceRecords(snapshot);
  const nowIso = new Date().toISOString();
  const metadata = await writeCloudSyncMetadata(supabase, userId, {
    lastSyncedAt: nowIso,
    lastDeviceId: options?.deviceId || null,
    schemaVersion: 2,
    recordsSynced: recordCount,
    ...(options?.migratedFromLocalAt !== undefined
      ? { migratedFromLocalAt: options.migratedFromLocalAt }
      : {}),
    domainVersions: {
      snapshot: nowIso,
    },
  });

  return { recordCount, metadata };
}
