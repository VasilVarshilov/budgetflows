import {
  IncomeItem,
  MonthlyRecord,
  SavingsAllocationEntry,
  SavingsGoal,
} from "@/types";
import { isCompletedExpense } from "./expenseStatus";
import { STORAGE_BASE_SAVINGS_GOALS, userStorage } from "./userStorage";
import { t } from "@/i18n/helpers";

export const SAVINGS_GOALS_UPDATED_EVENT = "homebudget:savings-goals-updated";
export const EMERGENCY_FUND_TARGET_MONTHS = 6;
export const EMERGENCY_FUND_DEFAULT_DESCRIPTION =
  "За непредвидени разходи (Препоръчителен период от 6 месеца)";

function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function normalizeSavingsGoal(raw: any): SavingsGoal | null {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!id || !name) return null;

  const targetAmount = Math.max(0, Number(raw.targetAmount) || 0);
  const allocatedAmount = Math.max(0, Number(raw.allocatedAmount) || 0);
  const nowIso = new Date().toISOString();

  return {
    id,
    name,
    targetAmount: roundCurrency(targetAmount),
    allocatedAmount: roundCurrency(allocatedAmount),
    description: typeof raw.description === "string" ? raw.description.trim() || undefined : undefined,
    isEmergencyFund: Boolean(raw.isEmergencyFund),
    archived: Boolean(raw.archived),
    createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : nowIso,
  };
}

export function loadSavingsGoals(uid?: string): SavingsGoal[] {
  const rawList = userStorage.getJSON<unknown[]>(STORAGE_BASE_SAVINGS_GOALS, [], uid);
  if (!Array.isArray(rawList)) return [];

  const seenIds = new Set<string>();
  const goals: SavingsGoal[] = [];
  let hasEmergency = false;

  for (const entry of rawList) {
    const normalized = normalizeSavingsGoal(entry);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);

    // Ensure at most one active dedicated Emergency Fund goal
    if (normalized.isEmergencyFund && !normalized.archived) {
      if (hasEmergency) {
        normalized.isEmergencyFund = false;
      } else {
        hasEmergency = true;
      }
    }
    goals.push(normalized);
  }

  return goals;
}

export function saveSavingsGoals(goals: SavingsGoal[], uid?: string): SavingsGoal[] {
  const sanitized = goals
    .map((g) => normalizeSavingsGoal(g))
    .filter((g): g is SavingsGoal => g !== null);

  userStorage.setJSON(STORAGE_BASE_SAVINGS_GOALS, sanitized, uid);
  userStorage.markLocalModified(uid);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SAVINGS_GOALS_UPDATED_EVENT));
  }

  return sanitized;
}

/**
 * Computes net Total Savings balance from the global savings ledger.
 */
export function calculateTotalSavingsBalance(savingsData: IncomeItem[]): number {
  let balance = 0;
  for (const item of savingsData || []) {
    const amount = Number(item.amount) || 0;
    if (item.type === "expense") {
      balance -= amount;
    } else {
      balance += amount;
    }
  }
  return roundCurrency(balance);
}

/**
 * Computes Average Monthly Expenses across all recorded months that have > 0 completed expenses.
 * Only Completed expenses count (planned/upcoming items are excluded).
 */
export function calculateAverageMonthlyExpenses(
  monthlyData: Record<string, MonthlyRecord>
): number {
  const monthlyTotals: number[] = [];

  for (const record of Object.values(monthlyData || {})) {
    const fixed = (record?.expenses?.fixed_expenses || []).filter(isCompletedExpense);
    const additional = (record?.expenses?.additional_expenses || []).filter(isCompletedExpense);
    const total =
      fixed.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) +
      additional.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

    if (total > 0) {
      monthlyTotals.push(total);
    }
  }

  if (monthlyTotals.length === 0) return 0;
  const sum = monthlyTotals.reduce((a, b) => a + b, 0);
  return roundCurrency(sum / monthlyTotals.length);
}

export interface SavingsAllocationSummary {
  totalSavings: number;
  activeGoals: SavingsGoal[];
  archivedGoals: SavingsGoal[];
  emergencyFundGoal: SavingsGoal | null;
  emergencyFundAllocated: number;
  otherGoalsAllocated: number;
  totalAllocated: number;
  unallocatedSavings: number;
  overAllocatedAmount: number;
  averageMonthlyExpenses: number;
  emergencyCoverageMonths: number | null;
}

export function computeSavingsAllocationSummary(
  savingsData: IncomeItem[],
  goals: SavingsGoal[],
  monthlyData: Record<string, MonthlyRecord> = {}
): SavingsAllocationSummary {
  const totalSavings = calculateTotalSavingsBalance(savingsData);
  const rawActiveGoals = goals.filter((g) => !g.archived);
  const archivedGoals = goals.filter((g) => Boolean(g.archived));

  const averageMonthlyExpenses = calculateAverageMonthlyExpenses(monthlyData);
  const rawEmergencyGoal = rawActiveGoals.find((g) => Boolean(g.isEmergencyFund)) || null;
  const emergencyFundGoal = rawEmergencyGoal
    ? {
        ...rawEmergencyGoal,
        targetAmount:
          averageMonthlyExpenses > 0
            ? roundCurrency(averageMonthlyExpenses * EMERGENCY_FUND_TARGET_MONTHS)
            : rawEmergencyGoal.targetAmount,
      }
    : null;
  const activeGoals = emergencyFundGoal
    ? rawActiveGoals.map((g) => (g.id === emergencyFundGoal.id ? emergencyFundGoal : g))
    : rawActiveGoals;

  const emergencyFundAllocated = emergencyFundGoal
    ? roundCurrency(emergencyFundGoal.allocatedAmount)
    : 0;

  const otherGoalsAllocated = roundCurrency(
    activeGoals
      .filter((g) => g.id !== emergencyFundGoal?.id)
      .reduce((sum, g) => sum + (Number(g.allocatedAmount) || 0), 0)
  );

  const totalAllocated = roundCurrency(emergencyFundAllocated + otherGoalsAllocated);
  const rawUnallocated = roundCurrency(totalSavings - totalAllocated);
  const unallocatedSavings = Math.max(0, rawUnallocated);
  const overAllocatedAmount = rawUnallocated < 0 ? roundCurrency(Math.abs(rawUnallocated)) : 0;

  const emergencyCoverageMonths =
    averageMonthlyExpenses > 0
      ? Math.round((emergencyFundAllocated / averageMonthlyExpenses) * 10) / 10
      : null;

  return {
    totalSavings,
    activeGoals,
    archivedGoals,
    emergencyFundGoal,
    emergencyFundAllocated,
    otherGoalsAllocated,
    totalAllocated,
    unallocatedSavings,
    overAllocatedAmount,
    averageMonthlyExpenses,
    emergencyCoverageMonths,
  };
}

export function getGoalProgressPercent(goal: Pick<SavingsGoal, "allocatedAmount" | "targetAmount">): number {
  if (!goal.targetAmount || goal.targetAmount <= 0) {
    return goal.allocatedAmount > 0 ? 100 : 0;
  }
  const pct = (goal.allocatedAmount / goal.targetAmount) * 100;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

export interface GoalOperationResult {
  ok: boolean;
  error?: string;
  goals: SavingsGoal[];
}

export function createSavingsGoal(
  goals: SavingsGoal[],
  totalSavings: number,
  input: {
    name: string;
    targetAmount: number;
    initialAllocation?: number;
    description?: string;
    isEmergencyFund?: boolean;
  }
): GoalOperationResult {
  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: t("savings.errors.emptyGoalName"), goals };
  }
  const targetAmount = roundCurrency(Number(input.targetAmount) || 0);
  if (targetAmount <= 0) {
    return { ok: false, error: t("savings.errors.invalidTargetAmount"), goals };
  }

  const initialAllocation = roundCurrency(Math.max(0, Number(input.initialAllocation) || 0));
  const summary = computeSavingsAllocationSummary(
    [{ id: "_tmp", amount: totalSavings, categoryId: "", categoryName: "", categoryIcon: "", categoryColor: "", date: "", type: "income" }],
    goals
  );

  if (initialAllocation > summary.unallocatedSavings + 0.0001) {
    return {
      ok: false,
      error: t("savings.errors.exceedsUnallocated", {
        available: summary.unallocatedSavings.toFixed(2),
      }),
      goals,
    };
  }

  const nowIso = new Date().toISOString();
  const wantEmergency = Boolean(input.isEmergencyFund);
  const alreadyHasEmergency = goals.some((g) => !g.archived && g.isEmergencyFund);

  const newGoal: SavingsGoal = {
    id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    targetAmount,
    allocatedAmount: initialAllocation,
    description: input.description?.trim() || undefined,
    isEmergencyFund: wantEmergency && !alreadyHasEmergency,
    archived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { ok: true, goals: [...goals, newGoal] };
}

export function allocateToSavingsGoal(
  goals: SavingsGoal[],
  goalId: string,
  amount: number,
  totalSavings: number
): GoalOperationResult {
  const value = roundCurrency(Number(amount) || 0);
  if (value <= 0) {
    return { ok: false, error: t("savings.errors.invalidAmount"), goals };
  }

  const target = goals.find((g) => g.id === goalId && !g.archived);
  if (!target) {
    return { ok: false, error: t("savings.errors.goalNotFound"), goals };
  }

  const totalAllocated = roundCurrency(
    goals
      .filter((g) => !g.archived)
      .reduce((sum, g) => sum + (Number(g.allocatedAmount) || 0), 0)
  );
  const unallocated = roundCurrency(Math.max(0, totalSavings - totalAllocated));

  if (value > unallocated + 0.0001) {
    return {
      ok: false,
      error: t("savings.errors.exceedsUnallocatedMax", {
        available: unallocated.toFixed(2),
      }),
      goals,
    };
  }

  const nowIso = new Date().toISOString();
  const nextGoals = goals.map((g) =>
    g.id === goalId
      ? {
          ...g,
          allocatedAmount: roundCurrency(g.allocatedAmount + value),
          updatedAt: nowIso,
        }
      : g
  );

  return { ok: true, goals: nextGoals };
}

export function withdrawFromSavingsGoal(
  goals: SavingsGoal[],
  goalId: string,
  amount: number
): GoalOperationResult {
  const value = roundCurrency(Number(amount) || 0);
  if (value <= 0) {
    return { ok: false, error: t("savings.errors.invalidAmount"), goals };
  }

  const target = goals.find((g) => g.id === goalId && !g.archived);
  if (!target) {
    return { ok: false, error: t("savings.errors.goalNotFound"), goals };
  }

  if (value > target.allocatedAmount + 0.0001) {
    return {
      ok: false,
      error: t("savings.errors.exceedsAllocatedGoal", {
        name: target.isEmergencyFund ? t("savings.emergencyFundTitle") : target.name,
        available: target.allocatedAmount.toFixed(2),
      }),
      goals,
    };
  }

  const nowIso = new Date().toISOString();
  const nextGoals = goals.map((g) =>
    g.id === goalId
      ? {
          ...g,
          allocatedAmount: roundCurrency(Math.max(0, g.allocatedAmount - value)),
          updatedAt: nowIso,
        }
      : g
  );

  return { ok: true, goals: nextGoals };
}

export function updateSavingsGoalDetails(
  goals: SavingsGoal[],
  goalId: string,
  updates: {
    name: string;
    targetAmount: number;
    description?: string;
    isEmergencyFund?: boolean;
  }
): GoalOperationResult {
  const name = updates.name.trim();
  if (!name) {
    return { ok: false, error: t("savings.errors.emptyGoalName"), goals };
  }
  const targetAmount = roundCurrency(Number(updates.targetAmount) || 0);
  if (targetAmount <= 0) {
    return { ok: false, error: t("savings.errors.invalidTargetAmount"), goals };
  }

  const nowIso = new Date().toISOString();
  const anotherEmergency = goals.some(
    (g) => g.id !== goalId && !g.archived && g.isEmergencyFund
  );

  const nextGoals = goals.map((g) => {
    if (g.id !== goalId) return g;
    const allowEmergency =
      updates.isEmergencyFund !== undefined
        ? Boolean(updates.isEmergencyFund) && !anotherEmergency
        : g.isEmergencyFund;
    return {
      ...g,
      name,
      targetAmount,
      description: updates.description?.trim() || undefined,
      isEmergencyFund: allowEmergency,
      updatedAt: nowIso,
    };
  });

  return { ok: true, goals: nextGoals };
}

/**
 * Archives a goal and releases its allocated amount back to Unallocated Savings (allocatedAmount -> 0).
 */
export function archiveSavingsGoal(goals: SavingsGoal[], goalId: string): SavingsGoal[] {
  const nowIso = new Date().toISOString();
  return goals.map((g) =>
    g.id === goalId
      ? {
          ...g,
          archived: true,
          allocatedAmount: 0,
          updatedAt: nowIso,
        }
      : g
  );
}

export function unarchiveSavingsGoal(goals: SavingsGoal[], goalId: string): SavingsGoal[] {
  const nowIso = new Date().toISOString();
  const hasActiveEmergency = goals.some((g) => !g.archived && g.isEmergencyFund);
  return goals.map((g) =>
    g.id === goalId
      ? {
          ...g,
          archived: false,
          isEmergencyFund: g.isEmergencyFund && !hasActiveEmergency,
          updatedAt: nowIso,
        }
      : g
  );
}

export function deleteSavingsGoalPermanently(goals: SavingsGoal[], goalId: string): SavingsGoal[] {
  return goals.filter((g) => g.id !== goalId);
}

export interface IncomeToSavingsTransferInput {
  incomeItem: IncomeItem;
  transferAmount: number;
  target: "unallocated" | "emergency" | string;
  description: string;
}

export function applyIncomeToSavingsTransfer(
  currentSavings: IncomeItem[],
  currentGoals: SavingsGoal[],
  monthlyData: Record<string, MonthlyRecord>,
  input: IncomeToSavingsTransferInput
): {
  nextSavings: IncomeItem[];
  nextGoals: SavingsGoal[];
  goalsUpdated: boolean;
  savingTx: IncomeItem | null;
} {
  const amount = roundCurrency(Number(input.transferAmount) || 0);
  if (amount <= 0) {
    return {
      nextSavings: currentSavings,
      nextGoals: currentGoals,
      goalsUpdated: false,
      savingTx: null,
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const baseSavingTx: IncomeItem = {
    id: `sav_inc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    categoryId: input.incomeItem.categoryId,
    categoryName: input.incomeItem.categoryName,
    categoryIcon: input.incomeItem.categoryIcon,
    categoryColor: input.incomeItem.categoryColor,
    amount,
    note: input.description,
    date: input.incomeItem.date || nowIso,
    createdAt: nowIso,
    timestamp: nowMs,
    type: "income",
  };

  const withAlloc = (goal?: SavingsGoal | null): IncomeItem => ({
    ...baseSavingTx,
    allocations: buildSingleTransactionAllocations(amount, goal),
  });

  const tentativeNextSavings = [...currentSavings, baseSavingTx];
  const newTotalSavings = calculateTotalSavingsBalance(tentativeNextSavings);

  if (!input.target || input.target === "unallocated") {
    const savingTx = withAlloc(null);
    return {
      nextSavings: [...currentSavings, savingTx],
      nextGoals: currentGoals,
      goalsUpdated: false,
      savingTx,
    };
  }

  if (input.target === "emergency") {
    const existingEmergency = currentGoals.find(
      (g) => !g.archived && g.isEmergencyFund
    );
    if (existingEmergency) {
      const allocRes = allocateToSavingsGoal(
        currentGoals,
        existingEmergency.id,
        amount,
        newTotalSavings
      );
      if (allocRes.ok) {
        const savingTx = withAlloc(existingEmergency);
        return {
          nextSavings: [...currentSavings, savingTx],
          nextGoals: allocRes.goals,
          goalsUpdated: true,
          savingTx,
        };
      }
      const savingTx = withAlloc(null);
      return {
        nextSavings: [...currentSavings, savingTx],
        nextGoals: currentGoals,
        goalsUpdated: false,
        savingTx,
      };
    }

    const avgMonthlyExpenses = calculateAverageMonthlyExpenses(monthlyData);
    const targetAmount =
      avgMonthlyExpenses > 0
        ? roundCurrency(avgMonthlyExpenses * EMERGENCY_FUND_TARGET_MONTHS)
        : Math.max(amount, 1000);
    const createRes = createSavingsGoal(currentGoals, newTotalSavings, {
      name: "Авариен фонд",
      targetAmount,
      initialAllocation: amount,
      description: EMERGENCY_FUND_DEFAULT_DESCRIPTION,
      isEmergencyFund: true,
    });
    if (createRes.ok) {
      const createdEmergency = createRes.goals[createRes.goals.length - 1];
      const savingTx = withAlloc(createdEmergency);
      return {
        nextSavings: [...currentSavings, savingTx],
        nextGoals: createRes.goals,
        goalsUpdated: true,
        savingTx,
      };
    }
    const savingTx = withAlloc(null);
    return {
      nextSavings: [...currentSavings, savingTx],
      nextGoals: currentGoals,
      goalsUpdated: false,
      savingTx,
    };
  }

  const targetGoal = currentGoals.find(
    (g) => g.id === input.target && !g.archived
  );
  const allocRes = allocateToSavingsGoal(
    currentGoals,
    input.target,
    amount,
    newTotalSavings
  );
  if (allocRes.ok) {
    const savingTx = withAlloc(targetGoal || null);
    return {
      nextSavings: [...currentSavings, savingTx],
      nextGoals: allocRes.goals,
      goalsUpdated: true,
      savingTx,
    };
  }

  const savingTx = withAlloc(null);
  return {
    nextSavings: [...currentSavings, savingTx],
    nextGoals: currentGoals,
    goalsUpdated: false,
    savingTx,
  };
}

// =========================================================================
// Transaction Allocation Tracking, Migration, Editing & Selective Deletion
// =========================================================================

const UNALLOCATED_DEFAULT_LABEL = "Неразпределени спестявания";

export function makeAllocationId(prefix = "alloc"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildSingleTransactionAllocations(
  amount: number,
  goal?: Pick<SavingsGoal, "id" | "name" | "isEmergencyFund"> | null
): SavingsAllocationEntry[] {
  const safeAmount = roundCurrency(Math.max(0, Number(amount) || 0));
  if (safeAmount <= 0) return [];
  if (goal) {
    return [
      {
        id: makeAllocationId(),
        targetType: goal.isEmergencyFund ? "emergency" : "goal",
        goalId: goal.id,
        label: goal.name,
        amount: safeAmount,
      },
    ];
  }
  return [
    {
      id: makeAllocationId(),
      targetType: "unallocated",
      label: UNALLOCATED_DEFAULT_LABEL,
      amount: safeAmount,
    },
  ];
}

export function mergeAndNormalizeAllocations(
  entries: SavingsAllocationEntry[],
  expectedTotal?: number
): SavingsAllocationEntry[] {
  const mergedMap = new Map<string, SavingsAllocationEntry>();

  for (const raw of entries || []) {
    const amt = roundCurrency(Number(raw.amount) || 0);
    if (amt <= 0) continue;
    const targetType =
      raw.targetType === "emergency" || raw.targetType === "goal"
        ? raw.targetType
        : "unallocated";
    const goalId = targetType === "unallocated" ? undefined : raw.goalId;
    const key = `${targetType}:${goalId || ""}`;
    const existing = mergedMap.get(key);
    if (existing) {
      existing.amount = roundCurrency(existing.amount + amt);
    } else {
      mergedMap.set(key, {
        id: raw.id || makeAllocationId(),
        targetType,
        ...(goalId ? { goalId } : {}),
        label:
          raw.label?.trim() ||
          (targetType === "emergency"
            ? "Авариен фонд"
            : targetType === "unallocated"
            ? UNALLOCATED_DEFAULT_LABEL
            : "Цел"),
        amount: amt,
      });
    }
  }

  const list = Array.from(mergedMap.values());
  if (expectedTotal === undefined) return list;

  const target = roundCurrency(Math.max(0, expectedTotal));
  const currentSum = roundCurrency(list.reduce((s, e) => s + e.amount, 0));
  const diff = roundCurrency(target - currentSum);

  if (Math.abs(diff) <= 0.005) return list;

  if (diff > 0) {
    const unalloc = list.find((e) => e.targetType === "unallocated");
    if (unalloc) {
      unalloc.amount = roundCurrency(unalloc.amount + diff);
    } else {
      list.push({
        id: makeAllocationId(),
        targetType: "unallocated",
        label: UNALLOCATED_DEFAULT_LABEL,
        amount: diff,
      });
    }
  }

  return list;
}

export function needsSavingsAllocationMigration(
  savingsData: IncomeItem[]
): boolean {
  return (savingsData || []).some(
    (tx) =>
      Number(tx.amount) > 0 &&
      (!Array.isArray(tx.allocations) || tx.allocations.length === 0)
  );
}

/**
 * Deterministically assigns allocation breakdowns to legacy transactions that lack `allocations`,
 * reconciling them with existing Goal / Emergency Fund balances without changing any totals.
 */
export function migrateLegacySavingsAllocations(
  savingsData: IncomeItem[],
  goals: SavingsGoal[]
): IncomeItem[] {
  if (!needsSavingsAllocationMigration(savingsData)) {
    return savingsData;
  }

  const trackedByGoal = new Map<string, number>();
  for (const tx of savingsData) {
    if (tx.type === "expense" || !Array.isArray(tx.allocations)) continue;
    for (const alloc of tx.allocations) {
      if (
        (alloc.targetType === "goal" || alloc.targetType === "emergency") &&
        alloc.goalId
      ) {
        trackedByGoal.set(
          alloc.goalId,
          roundCurrency((trackedByGoal.get(alloc.goalId) || 0) + (Number(alloc.amount) || 0))
        );
      }
    }
  }

  const activeGoals = (goals || []).filter((g) => !g.archived && g.allocatedAmount > 0);
  const remainingGoalPools = new Map<string, { goal: SavingsGoal; remaining: number }>();
  for (const g of activeGoals) {
    const alreadyTracked = trackedByGoal.get(g.id) || 0;
    const rem = roundCurrency(Math.max(0, g.allocatedAmount - alreadyTracked));
    if (rem > 0) {
      remainingGoalPools.set(g.id, { goal: g, remaining: rem });
    }
  }

  // Process legacy deposit indices chronologically (oldest first)
  const legacyDepositIndices = savingsData
    .map((tx, idx) => ({ tx, idx }))
    .filter(
      ({ tx }) =>
        tx.type !== "expense" &&
        Number(tx.amount) > 0 &&
        (!Array.isArray(tx.allocations) || tx.allocations.length === 0)
    )
    .sort((a, b) => {
      const ta = a.tx.timestamp || new Date(a.tx.date).getTime() || 0;
      const tb = b.tx.timestamp || new Date(b.tx.date).getTime() || 0;
      if (ta !== tb) return ta - tb;
      return a.idx - b.idx;
    });

  const computedByIndex = new Map<number, SavingsAllocationEntry[]>();

  for (const { tx, idx } of legacyDepositIndices) {
    let txRemaining = roundCurrency(Math.max(0, Number(tx.amount) || 0));
    const entries: SavingsAllocationEntry[] = [];

    for (const pool of Array.from(remainingGoalPools.values())) {
      if (txRemaining <= 0.005) break;
      if (pool.remaining <= 0.005) continue;
      const take = roundCurrency(Math.min(txRemaining, pool.remaining));
      if (take > 0) {
        entries.push({
          id: makeAllocationId(),
          targetType: pool.goal.isEmergencyFund ? "emergency" : "goal",
          goalId: pool.goal.id,
          label: pool.goal.name,
          amount: take,
        });
        pool.remaining = roundCurrency(pool.remaining - take);
        txRemaining = roundCurrency(txRemaining - take);
      }
    }

    if (txRemaining > 0.005) {
      entries.push({
        id: makeAllocationId(),
        targetType: "unallocated",
        label: UNALLOCATED_DEFAULT_LABEL,
        amount: txRemaining,
      });
    }

    computedByIndex.set(idx, entries);
  }

  return savingsData.map((tx, idx) => {
    if (Array.isArray(tx.allocations) && tx.allocations.length > 0) {
      return tx;
    }
    if (tx.type === "expense") {
      return {
        ...tx,
        allocations: buildSingleTransactionAllocations(tx.amount, null),
      };
    }
    const migrated = computedByIndex.get(idx);
    return {
      ...tx,
      allocations:
        migrated && migrated.length > 0
          ? migrated
          : buildSingleTransactionAllocations(tx.amount, null),
    };
  });
}

export function getTransactionAllocations(
  tx: IncomeItem,
  goals: SavingsGoal[]
): SavingsAllocationEntry[] {
  if (Array.isArray(tx.allocations) && tx.allocations.length > 0) {
    return mergeAndNormalizeAllocations(tx.allocations, tx.amount);
  }
  const migrated = migrateLegacySavingsAllocations([tx], goals);
  return migrated[0]?.allocations || buildSingleTransactionAllocations(tx.amount, null);
}

function sumAllocationsByGoalId(
  entries: SavingsAllocationEntry[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of entries) {
    if ((e.targetType === "goal" || e.targetType === "emergency") && e.goalId) {
      map.set(e.goalId, roundCurrency((map.get(e.goalId) || 0) + e.amount));
    }
  }
  return map;
}

export function updateTransactionAllocations(
  savingsData: IncomeItem[],
  goals: SavingsGoal[],
  txId: string,
  draftAllocations: SavingsAllocationEntry[]
): {
  ok: boolean;
  error?: string;
  nextSavings: IncomeItem[];
  nextGoals: SavingsGoal[];
  goalsUpdated: boolean;
} {
  const tx = savingsData.find((item) => item.id === txId);
  if (!tx) {
    return {
      ok: false,
      error: t("savings.errors.invalidData"),
      nextSavings: savingsData,
      nextGoals: goals,
      goalsUpdated: false,
    };
  }

  const txTotal = roundCurrency(Math.max(0, Number(tx.amount) || 0));
  const normalized = mergeAndNormalizeAllocations(draftAllocations);
  const allocSum = roundCurrency(
    normalized.reduce((s, e) => s + (Number(e.amount) || 0), 0)
  );

  if (allocSum > txTotal + 0.009) {
    return {
      ok: false,
      error: t("savings.txAlloc.errExceedsTotal", {
        sum: allocSum.toFixed(2),
        total: txTotal.toFixed(2),
      }),
      nextSavings: savingsData,
      nextGoals: goals,
      goalsUpdated: false,
    };
  }

  if (Math.abs(allocSum - txTotal) > 0.009) {
    return {
      ok: false,
      error: t("savings.txAlloc.errMustEqualTotal", {
        sum: allocSum.toFixed(2),
        total: txTotal.toFixed(2),
      }),
      nextSavings: savingsData,
      nextGoals: goals,
      goalsUpdated: false,
    };
  }

  const oldAllocs = getTransactionAllocations(tx, goals);
  const oldByGoal = sumAllocationsByGoalId(oldAllocs);
  const newByGoal = sumAllocationsByGoalId(normalized);
  const sign = tx.type === "expense" ? -1 : 1;

  const allGoalIds = new Set([...Array.from(oldByGoal.keys()), ...Array.from(newByGoal.keys())]);
  let goalsUpdated = false;
  const nowIso = new Date().toISOString();

  const nextGoals = goals.map((g) => {
    if (!allGoalIds.has(g.id)) return g;
    const oldAmt = oldByGoal.get(g.id) || 0;
    const newAmt = newByGoal.get(g.id) || 0;
    const delta = roundCurrency((newAmt - oldAmt) * sign);
    if (Math.abs(delta) <= 0.001) return g;
    goalsUpdated = true;
    return {
      ...g,
      allocatedAmount: roundCurrency(Math.max(0, g.allocatedAmount + delta)),
      updatedAt: nowIso,
    };
  });

  const nextSavings = savingsData.map((item) =>
    item.id === txId
      ? {
          ...item,
          allocations: normalized,
        }
      : item
  );

  return {
    ok: true,
    nextSavings,
    nextGoals,
    goalsUpdated,
  };
}

export function deleteSavingsTransactionWithAllocations(
  savingsData: IncomeItem[],
  goals: SavingsGoal[],
  txId: string
): {
  nextSavings: IncomeItem[];
  nextGoals: SavingsGoal[];
  goalsUpdated: boolean;
} {
  const tx = savingsData.find((item) => item.id === txId);
  if (!tx) {
    return { nextSavings: savingsData, nextGoals: goals, goalsUpdated: false };
  }

  const allocs = getTransactionAllocations(tx, goals);
  const byGoal = sumAllocationsByGoalId(allocs);
  const sign = tx.type === "expense" ? 1 : -1;
  const nowIso = new Date().toISOString();
  let goalsUpdated = false;

  const nextGoals = goals.map((g) => {
    const amt = byGoal.get(g.id);
    if (!amt || amt <= 0) return g;
    goalsUpdated = true;
    return {
      ...g,
      allocatedAmount: roundCurrency(Math.max(0, g.allocatedAmount + sign * amt)),
      updatedAt: nowIso,
    };
  });

  const nextSavings = savingsData.filter((item) => item.id !== txId);
  return { nextSavings, nextGoals, goalsUpdated };
}

export function deleteSpecificTransactionAllocations(
  savingsData: IncomeItem[],
  goals: SavingsGoal[],
  txId: string,
  allocationIdsToDelete: string[]
): {
  nextSavings: IncomeItem[];
  nextGoals: SavingsGoal[];
  goalsUpdated: boolean;
  transactionDeleted: boolean;
} {
  const tx = savingsData.find((item) => item.id === txId);
  if (!tx) {
    return {
      nextSavings: savingsData,
      nextGoals: goals,
      goalsUpdated: false,
      transactionDeleted: false,
    };
  }

  const idSet = new Set(allocationIdsToDelete);
  const currentAllocs = getTransactionAllocations(tx, goals);
  const toDelete = currentAllocs.filter((a) => idSet.has(a.id));
  const remaining = currentAllocs.filter((a) => !idSet.has(a.id));

  if (toDelete.length === 0) {
    return {
      nextSavings: savingsData,
      nextGoals: goals,
      goalsUpdated: false,
      transactionDeleted: false,
    };
  }

  if (remaining.length === 0) {
    const fullRes = deleteSavingsTransactionWithAllocations(savingsData, goals, txId);
    return {
      ...fullRes,
      transactionDeleted: true,
    };
  }

  const removedByGoal = sumAllocationsByGoalId(toDelete);
  const sign = tx.type === "expense" ? 1 : -1;
  const nowIso = new Date().toISOString();
  let goalsUpdated = false;

  const nextGoals = goals.map((g) => {
    const amt = removedByGoal.get(g.id);
    if (!amt || amt <= 0) return g;
    goalsUpdated = true;
    return {
      ...g,
      allocatedAmount: roundCurrency(Math.max(0, g.allocatedAmount + sign * amt)),
      updatedAt: nowIso,
    };
  });

  const nextAmount = roundCurrency(
    remaining.reduce((sum, entry) => sum + entry.amount, 0)
  );

  if (nextAmount <= 0) {
    return {
      nextSavings: savingsData.filter((item) => item.id !== txId),
      nextGoals,
      goalsUpdated,
      transactionDeleted: true,
    };
  }

  const nextSavings = savingsData.map((item) =>
    item.id === txId
      ? {
          ...item,
          amount: nextAmount,
          allocations: remaining,
        }
      : item
  );

  return {
    nextSavings,
    nextGoals,
    goalsUpdated,
    transactionDeleted: false,
  };
}

/**
 * Keeps transaction-level allocations synchronized when user moves money
 * from Unallocated Savings into a Goal / Emergency Fund via goal cards.
 */
export function syncTransactionsOnGoalAllocate(
  savingsData: IncomeItem[],
  goal: Pick<SavingsGoal, "id" | "name" | "isEmergencyFund">,
  amount: number
): IncomeItem[] {
  let remaining = roundCurrency(Number(amount) || 0);
  if (remaining <= 0 || savingsData.length === 0) return savingsData;

  const targetType = goal.isEmergencyFund ? "emergency" : "goal";
  const next = savingsData.map((tx) => ({
    ...tx,
    allocations: tx.allocations ? tx.allocations.map((a) => ({ ...a })) : undefined,
  }));

  const depositIndices = next
    .map((tx, idx) => ({ tx, idx }))
    .filter(({ tx }) => tx.type !== "expense" && Number(tx.amount) > 0)
    .sort((a, b) => {
      const ta = a.tx.timestamp || new Date(a.tx.date).getTime() || 0;
      const tb = b.tx.timestamp || new Date(b.tx.date).getTime() || 0;
      return ta - tb;
    });

  for (const { idx } of depositIndices) {
    if (remaining <= 0.005) break;
    const tx = next[idx];
    const allocs =
      Array.isArray(tx.allocations) && tx.allocations.length > 0
        ? tx.allocations
        : buildSingleTransactionAllocations(tx.amount, null);

    const unalloc = allocs.find((a) => a.targetType === "unallocated" && a.amount > 0);
    if (!unalloc) {
      tx.allocations = allocs;
      continue;
    }

    const move = roundCurrency(Math.min(remaining, unalloc.amount));
    if (move <= 0) continue;

    unalloc.amount = roundCurrency(unalloc.amount - move);
    const filtered = allocs.filter((a) => a.amount > 0.005);
    const existingGoalEntry = filtered.find((a) => a.goalId === goal.id);
    if (existingGoalEntry) {
      existingGoalEntry.amount = roundCurrency(existingGoalEntry.amount + move);
    } else {
      filtered.push({
        id: makeAllocationId(),
        targetType,
        goalId: goal.id,
        label: goal.name,
        amount: move,
      });
    }

    tx.allocations = filtered;
    remaining = roundCurrency(remaining - move);
  }

  return next;
}

/**
 * Keeps transaction-level allocations synchronized when user withdraws or releases
 * funds from a Goal / Emergency Fund back to Unallocated Savings.
 */
export function syncTransactionsOnGoalRelease(
  savingsData: IncomeItem[],
  goalId: string,
  amount?: number
): IncomeItem[] {
  let remaining =
    amount === undefined ? Number.POSITIVE_INFINITY : roundCurrency(Number(amount) || 0);
  if (remaining <= 0 || !goalId || savingsData.length === 0) return savingsData;

  let changed = false;
  const next = savingsData.map((tx) => ({
    ...tx,
    allocations: tx.allocations ? tx.allocations.map((a) => ({ ...a })) : undefined,
  }));

  for (let i = next.length - 1; i >= 0; i--) {
    if (remaining <= 0.005) break;
    const tx = next[i];
    if (tx.type === "expense" || !Array.isArray(tx.allocations)) continue;

    const entry = tx.allocations.find((a) => a.goalId === goalId && a.amount > 0);
    if (!entry) continue;

    const release = roundCurrency(Math.min(remaining, entry.amount));
    if (release <= 0) continue;

    changed = true;
    entry.amount = roundCurrency(entry.amount - release);
    const filtered = tx.allocations.filter((a) => a.amount > 0.005);
    const unalloc = filtered.find((a) => a.targetType === "unallocated");
    if (unalloc) {
      unalloc.amount = roundCurrency(unalloc.amount + release);
    } else {
      filtered.push({
        id: makeAllocationId(),
        targetType: "unallocated",
        label: UNALLOCATED_DEFAULT_LABEL,
        amount: release,
      });
    }

    tx.allocations = filtered;
    if (Number.isFinite(remaining)) {
      remaining = roundCurrency(remaining - release);
    }
  }

  return changed ? next : savingsData;
}

/**
 * Records a withdrawal transaction in Savings History when the user withdraws
 * funds directly from a Goal / Emergency Fund out of Total Savings (no Unallocated entry created).
 */
export function createGoalWithdrawalTransaction(
  savingsData: IncomeItem[],
  goal: Pick<SavingsGoal, "id" | "name" | "isEmergencyFund">,
  amount: number,
  note: string
): IncomeItem[] {
  const safeAmount = roundCurrency(Number(amount) || 0);
  if (safeAmount <= 0) return savingsData;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const withdrawalTx: IncomeItem = {
    id: `sav_goal_wd_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    categoryId: "savings_withdrawal",
    categoryName: "Теглене от спестявания",
    categoryIcon: "Wallet",
    categoryColor: "bg-rose-100 text-rose-600",
    amount: safeAmount,
    note: note.trim(),
    date: nowIso,
    createdAt: nowIso,
    timestamp: nowMs,
    type: "expense",
    allocations: buildSingleTransactionAllocations(safeAmount, goal),
  };

  return [...savingsData, withdrawalTx];
}

