import { IncomeItem, SavingsGoal } from "@/types";
import type { SupportedLanguage } from "@/i18n/types";
import { getIntlLocale } from "@/i18n/helpers";

export type SavingsGoalEtaStatus =
  | "completed"
  | "estimated"
  | "insufficient_data";

export interface SavingsGoalEtaResult {
  status: SavingsGoalEtaStatus;
  remainingAmount: number;
  averageMonthlyContribution: number;
  estimatedMonthsExact: number | null;
  estimatedMonthsRounded: number | null;
  expectedCompletionDate: Date | null;
  contributionMonthsCount: number;
  contributionEventsCount: number;
}

function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function parseTransactionDate(tx: IncomeItem): Date | null {
  const candidates = [tx.date, tx.createdAt];
  for (const raw of candidates) {
    if (typeof raw === "string" && raw.trim()) {
      const d = new Date(raw);
      if (!isNaN(d.getTime())) return d;
    }
  }
  if (typeof tx.timestamp === "number" && Number.isFinite(tx.timestamp)) {
    const d = new Date(tx.timestamp);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
}

function getGoalAllocationFromTransaction(
  tx: IncomeItem,
  goal: Pick<SavingsGoal, "id" | "isEmergencyFund">
): number {
  if (!Array.isArray(tx.allocations) || tx.allocations.length === 0) {
    return 0;
  }

  let matched = 0;
  for (const alloc of tx.allocations) {
    if (!alloc) continue;
    const isDirectMatch = alloc.goalId === goal.id;
    const isEmergencyFallback =
      Boolean(goal.isEmergencyFund) &&
      alloc.targetType === "emergency" &&
      !alloc.goalId;
    if (isDirectMatch || isEmergencyFallback) {
      matched += Math.max(0, Number(alloc.amount) || 0);
    }
  }

  return roundCurrency(matched);
}

/**
 * Pure read-only estimator for Savings Goal ETA based on actual contribution history.
 * Does NOT modify any goal balances or savings totals.
 */
export function calculateSavingsGoalEta(
  goal: Pick<SavingsGoal, "id" | "targetAmount" | "allocatedAmount" | "isEmergencyFund">,
  savingsData: IncomeItem[],
  now: Date = new Date()
): SavingsGoalEtaResult {
  const target = Math.max(0, Number(goal.targetAmount) || 0);
  const allocated = Math.max(0, Number(goal.allocatedAmount) || 0);
  const remainingAmount = roundCurrency(Math.max(0, target - allocated));

  if (target > 0 && remainingAmount <= 0.005) {
    return {
      status: "completed",
      remainingAmount: 0,
      averageMonthlyContribution: 0,
      estimatedMonthsExact: 0,
      estimatedMonthsRounded: 0,
      expectedCompletionDate: null,
      contributionMonthsCount: 0,
      contributionEventsCount: 0,
    };
  }

  let totalDeposits = 0;
  let totalWithdrawals = 0;
  let contributionEventsCount = 0;
  const distinctDepositMonths = new Set<number>();
  let earliestMonthOrdinal = Number.POSITIVE_INFINITY;
  let latestMonthOrdinal = Number.NEGATIVE_INFINITY;

  for (const tx of savingsData || []) {
    if (!tx) continue;
    const allocAmount = getGoalAllocationFromTransaction(tx, goal);
    if (allocAmount <= 0) continue;

    const txDate = parseTransactionDate(tx);
    if (!txDate) continue;

    const monthOrdinal = txDate.getFullYear() * 12 + txDate.getMonth();

    if (tx.type === "expense") {
      totalWithdrawals += allocAmount;
    } else {
      totalDeposits += allocAmount;
      contributionEventsCount += 1;
      distinctDepositMonths.add(monthOrdinal);
      if (monthOrdinal < earliestMonthOrdinal) earliestMonthOrdinal = monthOrdinal;
      if (monthOrdinal > latestMonthOrdinal) latestMonthOrdinal = monthOrdinal;
    }
  }

  const netContributed = roundCurrency(totalDeposits - totalWithdrawals);

  if (
    contributionEventsCount === 0 ||
    !Number.isFinite(earliestMonthOrdinal) ||
    !Number.isFinite(latestMonthOrdinal) ||
    netContributed <= 0
  ) {
    return {
      status: "insufficient_data",
      remainingAmount,
      averageMonthlyContribution: 0,
      estimatedMonthsExact: null,
      estimatedMonthsRounded: null,
      expectedCompletionDate: null,
      contributionMonthsCount: distinctDepositMonths.size,
      contributionEventsCount,
    };
  }

  const spanMonths = Math.max(1, latestMonthOrdinal - earliestMonthOrdinal + 1);
  const averageMonthlyContribution = roundCurrency(netContributed / spanMonths);

  if (averageMonthlyContribution <= 0) {
    return {
      status: "insufficient_data",
      remainingAmount,
      averageMonthlyContribution: 0,
      estimatedMonthsExact: null,
      estimatedMonthsRounded: null,
      expectedCompletionDate: null,
      contributionMonthsCount: distinctDepositMonths.size,
      contributionEventsCount,
    };
  }

  const estimatedMonthsExact = remainingAmount / averageMonthlyContribution;
  const estimatedMonthsRounded = Math.max(1, Math.ceil(estimatedMonthsExact));

  // Cap projection window safely to 100 years (36,525 days) so Date never overflows
  const estimatedDays = Math.min(
    36525,
    Math.max(1, Math.round(estimatedMonthsExact * 30.4375))
  );
  const expectedCompletionDate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + estimatedDays
  );

  return {
    status: "estimated",
    remainingAmount,
    averageMonthlyContribution,
    estimatedMonthsExact,
    estimatedMonthsRounded,
    expectedCompletionDate,
    contributionMonthsCount: distinctDepositMonths.size,
    contributionEventsCount,
  };
}

export function formatEtaFullDate(
  date: Date,
  lang: SupportedLanguage
): string {
  return date.toLocaleDateString(getIntlLocale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatEtaMonthYear(
  date: Date,
  lang: SupportedLanguage
): string {
  return date.toLocaleDateString(getIntlLocale(lang), {
    month: "short",
    year: "numeric",
  });
}
