import { ExpenseCategory, ExpenseItem, MonthlyRecord } from "@/types";
import { isCompletedExpense } from "./expenseStatus";
import { getCategoryColor } from "./colors";
import { loadStoredCategories, resolveCategoryDisplayIcon } from "./categoryStorage";
import { MONTHS_BG } from "./comparisonStorage";

export type CategoryTrendPeriod = "3m" | "6m" | "12m" | "all";

export interface CategoryTrendMonthPoint {
  monthKey: string;
  monthIndex: number;
  year: number;
  ordinal: number;
  amount: number;
}

export type CategoryTrendDirection = "up" | "down" | "flat" | "new";

export interface CategoryTrendItem {
  categoryName: string;
  iconName: string;
  colorClass?: string;
  color: string;
  totalSpent: number;
  latestAmount: number;
  baselineAmount: number;
  deltaAmount: number;
  percentChange: number | null;
  direction: CategoryTrendDirection;
  spanMonths: number;
  activeMonthsCount: number;
  impactScore: number;
  points: CategoryTrendMonthPoint[];
}

export interface CategoryTrendsResult {
  period: CategoryTrendPeriod;
  hasEnoughHistory: boolean;
  months: {
    monthKey: string;
    monthIndex: number;
    year: number;
    ordinal: number;
  }[];
  categories: CategoryTrendItem[];
}

interface ParsedMonthEntry {
  monthKey: string;
  monthIndex: number;
  year: number;
  ordinal: number;
  record: MonthlyRecord;
  categoryTotals: Map<
    string,
    {
      amount: number;
      icon?: string;
      colorClass?: string;
    }
  >;
  totalCompletedExpenses: number;
}

function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function parseMonthKeyParts(
  key: string
): { monthIndex: number; year: number; ordinal: number } | null {
  const parts = key.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const monthIndex = MONTHS_BG.indexOf(parts[0]);
  const year = parseInt(parts[1], 10);
  if (monthIndex === -1 || isNaN(year)) return null;
  return { monthIndex, year, ordinal: year * 12 + monthIndex };
}

function addCategoryExpense(
  map: ParsedMonthEntry["categoryTotals"],
  name: string,
  amount: number,
  icon?: string,
  colorClass?: string
): number {
  const cleanName = (name || "").trim() || "Други";
  const safeAmt = Number(amount) || 0;
  if (safeAmt <= 0) return 0;
  const existing = map.get(cleanName);
  if (existing) {
    existing.amount = roundCurrency(existing.amount + safeAmt);
    if (!existing.icon && icon) existing.icon = icon;
    if (!existing.colorClass && colorClass) existing.colorClass = colorClass;
  } else {
    map.set(cleanName, {
      amount: roundCurrency(safeAmt),
      icon,
      colorClass,
    });
  }
  return safeAmt;
}

function extractMonthExpensesByCategory(
  record: MonthlyRecord
): {
  categoryTotals: ParsedMonthEntry["categoryTotals"];
  totalCompletedExpenses: number;
} {
  const categoryTotals: ParsedMonthEntry["categoryTotals"] = new Map();
  let totalCompletedExpenses = 0;
  const exp = record?.expenses;
  if (!exp) return { categoryTotals, totalCompletedExpenses: 0 };

  if (Array.isArray(exp.fixed_expenses)) {
    for (const item of exp.fixed_expenses as ExpenseItem[]) {
      if (!item || !isCompletedExpense(item)) continue;
      totalCompletedExpenses += addCategoryExpense(
        categoryTotals,
        item.categoryName,
        item.amount,
        item.categoryIcon,
        item.categoryColor
      );
    }
  } else if (exp.fixed_expenses) {
    const leg = exp.fixed_expenses as any;
    totalCompletedExpenses += addCategoryExpense(
      categoryTotals,
      "Кредит",
      Number(leg.credit_eur) || 0
    );
    totalCompletedExpenses += addCategoryExpense(
      categoryTotals,
      "Телефон",
      Number(leg.phone_eur) || 0
    );
    totalCompletedExpenses += addCategoryExpense(
      categoryTotals,
      "Интернет",
      Number(leg.internet_eur) || 0
    );
  }

  if (Array.isArray(exp.additional_expenses)) {
    for (const item of exp.additional_expenses as ExpenseItem[]) {
      if (!item || !isCompletedExpense(item)) continue;
      totalCompletedExpenses += addCategoryExpense(
        categoryTotals,
        item.categoryName,
        item.amount,
        item.categoryIcon,
        item.categoryColor
      );
    }
  }

  return {
    categoryTotals,
    totalCompletedExpenses: roundCurrency(totalCompletedExpenses),
  };
}

function getPeriodMonthSpan(period: CategoryTrendPeriod): number | null {
  switch (period) {
    case "3m":
      return 3;
    case "6m":
      return 6;
    case "12m":
      return 12;
    case "all":
    default:
      return null;
  }
}

export function computeCategoryTrends(
  monthlyData: Record<string, MonthlyRecord>,
  period: CategoryTrendPeriod,
  storedCategories?: ExpenseCategory[]
): CategoryTrendsResult {
  const parsedMonths: ParsedMonthEntry[] = [];

  for (const [key, record] of Object.entries(monthlyData || {})) {
    if (!record) continue;
    const parts = parseMonthKeyParts(key);
    if (!parts) continue;
    const { categoryTotals, totalCompletedExpenses } =
      extractMonthExpensesByCategory(record);
    if (totalCompletedExpenses <= 0) continue;

    parsedMonths.push({
      monthKey: key,
      monthIndex: parts.monthIndex,
      year: parts.year,
      ordinal: parts.ordinal,
      record,
      categoryTotals,
      totalCompletedExpenses,
    });
  }

  parsedMonths.sort((a, b) => a.ordinal - b.ordinal);

  if (parsedMonths.length < 2) {
    return {
      period,
      hasEnoughHistory: false,
      months: parsedMonths.map((m) => ({
        monthKey: m.monthKey,
        monthIndex: m.monthIndex,
        year: m.year,
        ordinal: m.ordinal,
      })),
      categories: [],
    };
  }

  const span = getPeriodMonthSpan(period);
  const latestOrdinal = parsedMonths[parsedMonths.length - 1].ordinal;
  const windowMonths =
    span === null
      ? parsedMonths
      : parsedMonths.filter((m) => m.ordinal >= latestOrdinal - (span - 1));

  if (windowMonths.length < 2) {
    return {
      period,
      hasEnoughHistory: false,
      months: windowMonths.map((m) => ({
        monthKey: m.monthKey,
        monthIndex: m.monthIndex,
        year: m.year,
        ordinal: m.ordinal,
      })),
      categories: [],
    };
  }

  const catalog = storedCategories ?? loadStoredCategories();
  const catalogByName = new Map(
    catalog.map((c) => [c.name.trim().toLowerCase(), c])
  );

  // Collect all unique category names in the selected window
  const categoryMetaMap = new Map<
    string,
    {
      iconName?: string;
      colorClass?: string;
    }
  >();

  for (const m of windowMonths) {
    m.categoryTotals.forEach((info, catName) => {
      const prev = categoryMetaMap.get(catName);
      if (!prev) {
        categoryMetaMap.set(catName, {
          iconName: info.icon,
          colorClass: info.colorClass,
        });
      } else {
        if (info.icon) prev.iconName = info.icon;
        if (info.colorClass) prev.colorClass = info.colorClass;
      }
    });
  }

  const rawItems: Omit<CategoryTrendItem, "impactScore">[] = [];

  categoryMetaMap.forEach((meta, categoryName) => {
    const storedCat = catalogByName.get(categoryName.toLowerCase());
    const colorClass = meta.colorClass || storedCat?.colorClass;
    const iconName =
      resolveCategoryDisplayIcon(
        meta.iconName || storedCat?.iconName,
        categoryName
      ) || "ShoppingBag";
    const color = getCategoryColor(categoryName, colorClass);

    const points: CategoryTrendMonthPoint[] = windowMonths.map((m) => ({
      monthKey: m.monthKey,
      monthIndex: m.monthIndex,
      year: m.year,
      ordinal: m.ordinal,
      amount: m.categoryTotals.get(categoryName)?.amount ?? 0,
    }));

    const totalSpent = roundCurrency(
      points.reduce((sum, p) => sum + p.amount, 0)
    );
    if (totalSpent <= 0) return;

    const nonZeroIndices = points
      .map((p, idx) => (p.amount > 0 ? idx : -1))
      .filter((idx) => idx !== -1);

    const activeMonthsCount = nonZeroIndices.length;
    const firstNonZeroIdx = nonZeroIndices[0] ?? 0;
    const latestPoint = points[points.length - 1];
    const baselineAmount = points[firstNonZeroIdx]?.amount ?? 0;
    const latestAmount = latestPoint?.amount ?? 0;

    let percentChange: number | null = null;
    let deltaAmount = 0;
    let direction: CategoryTrendDirection = "flat";
    let spanMonths = points.length - firstNonZeroIdx;

    // Only a single data point and it's in the very latest month: new category in period
    if (activeMonthsCount === 1 && firstNonZeroIdx === points.length - 1) {
      direction = "new";
      percentChange = null;
      deltaAmount = latestAmount;
      spanMonths = 1;
    } else if (baselineAmount > 0) {
      deltaAmount = roundCurrency(latestAmount - baselineAmount);
      percentChange = Math.round((deltaAmount / baselineAmount) * 100);
      if (percentChange > 0) direction = "up";
      else if (percentChange < 0) direction = "down";
      else direction = "flat";
      spanMonths = Math.max(2, points.length - firstNonZeroIdx);
    }

    rawItems.push({
      categoryName,
      iconName,
      colorClass,
      color,
      totalSpent,
      latestAmount,
      baselineAmount,
      deltaAmount,
      percentChange,
      direction,
      spanMonths,
      activeMonthsCount,
      points,
    });
  });

  if (rawItems.length === 0) {
    return {
      period,
      hasEnoughHistory: false,
      months: windowMonths.map((m) => ({
        monthKey: m.monthKey,
        monthIndex: m.monthIndex,
        year: m.year,
        ordinal: m.ordinal,
      })),
      categories: [],
    };
  }

  // Require at least one category with >= 2 active months OR overall >= 2 months with expenses
  const maxTotal = Math.max(...rawItems.map((i) => i.totalSpent), 1);
  const maxAbsDelta = Math.max(
    ...rawItems.map((i) =>
      i.percentChange !== null ? Math.abs(i.deltaAmount) : 0
    ),
    1
  );

  const ranked: CategoryTrendItem[] = rawItems
    .map((item) => {
      const spendingScore = item.totalSpent / maxTotal;
      const pct = item.percentChange ?? 0;
      const growthScore =
        pct > 0
          ? Math.min(1, pct / 100)
          : Math.min(0.35, Math.abs(pct) / 150);
      const deltaScore =
        item.percentChange !== null ? Math.abs(item.deltaAmount) / maxAbsDelta : 0;
      const continuityBonus = item.activeMonthsCount >= 2 ? 0.12 : 0;
      const impactScore =
        spendingScore * 0.5 +
        growthScore * 0.25 +
        deltaScore * 0.13 +
        continuityBonus;

      return {
        ...item,
        impactScore: Math.round(impactScore * 1000) / 1000,
      };
    })
    .sort((a, b) => {
      if (Math.abs(b.impactScore - a.impactScore) > 0.001) {
        return b.impactScore - a.impactScore;
      }
      return b.totalSpent - a.totalSpent;
    });

  return {
    period,
    hasEnoughHistory: true,
    months: windowMonths.map((m) => ({
      monthKey: m.monthKey,
      monthIndex: m.monthIndex,
      year: m.year,
      ordinal: m.ordinal,
    })),
    categories: ranked,
  };
}
