import {
  ExpenseItem,
  IncomeItem,
  MonthlyRecord,
  ReceiptItemDetail,
  RecurringIncomeTemplate,
  RepeatFrequency,
  TransactionLocation,
} from "@/types";
import { MONTHS_BG } from "./comparisonStorage";
import { isRecordCompleted } from "./expenseStatus";
import { createEmptyMonthlyRecord } from "./incomeStorage";
import { STORAGE_BASE_RECURRENCE_DISMISSED, userStorage } from "./userStorage";
import {
  formatShortMonthIndex,
  getCurrentLanguage,
  t,
  translateWeekday,
} from "@/i18n/helpers";

export interface RepeatOptionMeta {
  value: RepeatFrequency;
  labelBg: string;
  shortLabelBg: string;
}

export const REPEAT_OPTIONS: RepeatOptionMeta[] = [
  { value: "never", labelBg: "Никога", shortLabelBg: "Никога" },
  { value: "daily", labelBg: "Ежедневно", shortLabelBg: "Ежедневно" },
  { value: "weekly", labelBg: "Седмично", shortLabelBg: "Седмично" },
  { value: "biweekly", labelBg: "На 2 седмици", shortLabelBg: "На 2 седмици" },
  { value: "monthly", labelBg: "Месечно", shortLabelBg: "Месечно" },
  { value: "quarterly", labelBg: "На 3 месеца", shortLabelBg: "На 3 месеца" },
  { value: "semiannual", labelBg: "На 6 месеца", shortLabelBg: "На 6 месеца" },
  { value: "yearly", labelBg: "Годишно", shortLabelBg: "Годишно" },
];

export const WEEKDAY_NAMES_BG = [
  "Неделя",
  "Понеделник",
  "Вторник",
  "Сряда",
  "Четвъртък",
  "Петък",
  "Събота",
] as const;

export const WEEKDAY_SHORT_NAMES_BG = [
  "Нд",
  "Пн",
  "Вт",
  "Ср",
  "Чт",
  "Пт",
  "Сб",
] as const;

/** Monday-first order for Bulgarian UI controls (values match Date.getDay(): 0=Sun..6=Sat). */
export const WEEKDAY_ORDER_MON_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

export const MONTH_NAMES_FULL_BG = MONTHS_BG;

export const MONTH_NAMES_SHORT_BG = [
  "яну",
  "фев",
  "мар",
  "апр",
  "май",
  "юни",
  "юли",
  "авг",
  "сеп",
  "окт",
  "ное",
  "дек",
] as const;

export const MONTHLY_DAY_PRESETS = [1, 5, 10, 15, 20, 25, 30] as const;

export interface RecurrenceScheduleConfig {
  dayOfMonth?: number; // 1..31
  monthOfYear?: number; // 0..11
  dayOfWeek?: number; // 0 (Sun)..6 (Sat)
}

const REPEAT_SET = new Set<RepeatFrequency>(REPEAT_OPTIONS.map((o) => o.value));

export function normalizeRepeatValue(
  repeat?: RepeatFrequency | string | null
): RepeatFrequency {
  if (repeat && REPEAT_SET.has(repeat as RepeatFrequency)) {
    return repeat as RepeatFrequency;
  }
  return "never";
}

export function isRepeatingFrequency(
  repeat?: RepeatFrequency | string | null
): boolean {
  return normalizeRepeatValue(repeat) !== "never";
}

export function isFixedByRepeat(
  item?: Pick<ExpenseItem, "repeat"> | Pick<IncomeItem, "repeat"> | null
): boolean {
  return isRepeatingFrequency(item?.repeat);
}

export function clampDayOfMonth(day?: number): number {
  if (typeof day !== "number" || !Number.isFinite(day)) return 1;
  return Math.min(31, Math.max(1, Math.round(day)));
}

export function clampMonthOfYear(month?: number): number {
  if (typeof month !== "number" || !Number.isFinite(month)) return 0;
  return Math.min(11, Math.max(0, Math.round(month)));
}

export function clampDayOfWeek(dow?: number): number {
  if (typeof dow !== "number" || !Number.isFinite(dow)) return 1;
  const n = Math.round(dow);
  return ((n % 7) + 7) % 7;
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Parses a date string safely in local midday time (avoiding UTC midnight date drift).
 */
export function parseSafeLocalDate(raw?: string | null): Date | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoOnly) {
    return new Date(
      Number(isoOnly[1]),
      Number(isoOnly[2]) - 1,
      Number(isoOnly[3]),
      12,
      0,
      0,
      0
    );
  }

  const bgDot = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (bgDot) {
    return new Date(
      Number(bgDot[3]),
      Number(bgDot[2]) - 1,
      Number(bgDot[1]),
      12,
      0,
      0,
      0
    );
  }

  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return new Date(
      parsed.getFullYear(),
      parsed.getMonth(),
      parsed.getDate(),
      12,
      0,
      0,
      0
    );
  }

  return null;
}

export function extractScheduleDefaultsFromDate(
  dateStr?: string | null,
  fallbackMonthKey?: string
): { dayOfMonth: number; monthOfYear: number; dayOfWeek: number } {
  const parsed = parseSafeLocalDate(dateStr);
  if (parsed) {
    return {
      dayOfMonth: parsed.getDate(),
      monthOfYear: parsed.getMonth(),
      dayOfWeek: parsed.getDay(),
    };
  }
  const monthInfo = parseMonthKeyToYearMonth(fallbackMonthKey);
  if (monthInfo) {
    const d = new Date(monthInfo.year, monthInfo.monthIndex, 1, 12, 0, 0, 0);
    return {
      dayOfMonth: 1,
      monthOfYear: d.getMonth(),
      dayOfWeek: d.getDay(),
    };
  }
  const today = new Date();
  return {
    dayOfMonth: today.getDate(),
    monthOfYear: today.getMonth(),
    dayOfWeek: today.getDay(),
  };
}

/**
 * Returns normalized recurrence schedule parameters for an ExpenseItem / IncomeItem,
 * filling missing schedule parts cleanly from expectedDate / date / createdAt / monthKey.
 */
export function getItemRecurrenceSchedule(
  item?: Partial<
    Pick<
      ExpenseItem,
      | "repeat"
      | "recurrenceDayOfMonth"
      | "recurrenceMonthOfYear"
      | "recurrenceDayOfWeek"
      | "expectedDate"
      | "date"
      | "createdAt"
    >
  > & { dateKey?: string } | null,
  fallbackMonthKey?: string
): RecurrenceScheduleConfig {
  if (!item) return {};
  const repeat = normalizeRepeatValue(item.repeat);
  if (repeat === "never" || repeat === "daily") return {};

  const defaults = extractScheduleDefaultsFromDate(
    item.expectedDate || item.dateKey || item.date || item.createdAt,
    fallbackMonthKey
  );

  if (repeat === "weekly" || repeat === "biweekly") {
    const dow =
      typeof item.recurrenceDayOfWeek === "number" &&
      Number.isFinite(item.recurrenceDayOfWeek)
        ? clampDayOfWeek(item.recurrenceDayOfWeek)
        : defaults.dayOfWeek;
    return { dayOfWeek: dow };
  }

  const dom =
    typeof item.recurrenceDayOfMonth === "number" &&
    Number.isFinite(item.recurrenceDayOfMonth)
      ? clampDayOfMonth(item.recurrenceDayOfMonth)
      : defaults.dayOfMonth;

  if (repeat === "yearly") {
    const moy =
      typeof item.recurrenceMonthOfYear === "number" &&
      Number.isFinite(item.recurrenceMonthOfYear)
        ? clampMonthOfYear(item.recurrenceMonthOfYear)
        : defaults.monthOfYear;
    return { dayOfMonth: dom, monthOfYear: moy };
  }

  // monthly | quarterly | semiannual
  return { dayOfMonth: dom };
}

/**
 * Ensures explicit schedule fields on an item match its Repeat frequency.
 * Handles automatic data migration for legacy recurring records (e.g. Repeat=Monthly & Date=20.11.2026 -> recurrenceDayOfMonth=20)
 * and repairs legacy generated child records whose expectedDate accidentally remained on a prior month.
 */
export function normalizeScheduleFieldsForItem<T extends ExpenseItem>(
  item: T,
  fallbackMonthKey?: string
): { item: T; changed: boolean } {
  const repeat = normalizeRepeatValue(item.repeat);
  let nextExpectedDate = item.expectedDate;
  let repairedExpectedDate = false;

  // Repair legacy auto-generated child occurrences where expectedDate inherited the root's earlier month
  if (
    item.recurrenceSourceId &&
    item.recurrenceOccurrenceKey &&
    /^\d{4}-\d{2}-\d{2}$/.test(item.recurrenceOccurrenceKey) &&
    item.expectedDate !== item.recurrenceOccurrenceKey
  ) {
    const dateParsed = parseSafeLocalDate(item.date);
    const dateMonth = dateParsed ? toYyyyMmDd(dateParsed).slice(0, 7) : null;
    const occMonth = item.recurrenceOccurrenceKey.slice(0, 7);
    if (
      !item.expectedDate ||
      (dateParsed && toYyyyMmDd(dateParsed) === item.recurrenceOccurrenceKey) ||
      (dateMonth === occMonth && item.expectedDate.slice(0, 7) !== occMonth)
    ) {
      nextExpectedDate = item.recurrenceOccurrenceKey;
      repairedExpectedDate = true;
    }
  }

  const effectiveForSchedule = repairedExpectedDate
    ? { ...item, expectedDate: nextExpectedDate }
    : item;
  const resolved = getItemRecurrenceSchedule(effectiveForSchedule, fallbackMonthKey);

  const nextDom = resolved.dayOfMonth;
  const nextMoy = resolved.monthOfYear;
  const nextDow = resolved.dayOfWeek;

  const scheduleChanged =
    item.recurrenceDayOfMonth !== nextDom ||
    item.recurrenceMonthOfYear !== nextMoy ||
    item.recurrenceDayOfWeek !== nextDow ||
    repairedExpectedDate;

  if (!scheduleChanged) {
    return { item, changed: false };
  }

  // Strip undefined keys cleanly for JSON/storage hygiene
  const updated: T = { ...item };
  if (repairedExpectedDate) {
    updated.expectedDate = nextExpectedDate;
  }
  if (repeat === "never" || repeat === "daily") {
    delete updated.recurrenceDayOfMonth;
    delete updated.recurrenceMonthOfYear;
    delete updated.recurrenceDayOfWeek;
  } else if (repeat === "weekly" || repeat === "biweekly") {
    delete updated.recurrenceDayOfMonth;
    delete updated.recurrenceMonthOfYear;
    updated.recurrenceDayOfWeek = nextDow;
  } else if (repeat === "yearly") {
    updated.recurrenceDayOfMonth = nextDom;
    updated.recurrenceMonthOfYear = nextMoy;
    delete updated.recurrenceDayOfWeek;
  } else {
    updated.recurrenceDayOfMonth = nextDom;
    delete updated.recurrenceMonthOfYear;
    delete updated.recurrenceDayOfWeek;
  }

  return { item: updated, changed: true };
}

/**
 * Builds clean schedule fields object to attach when creating/updating a transaction from a form.
 */
export function buildScheduleFieldsForRepeat(
  repeat: RepeatFrequency,
  schedule: RecurrenceScheduleConfig | undefined,
  anchorDateStr?: string,
  fallbackMonthKey?: string
): {
  recurrenceDayOfMonth?: number;
  recurrenceMonthOfYear?: number;
  recurrenceDayOfWeek?: number;
} {
  if (repeat === "never" || repeat === "daily") {
    return {
      recurrenceDayOfMonth: undefined,
      recurrenceMonthOfYear: undefined,
      recurrenceDayOfWeek: undefined,
    };
  }
  const defaults = extractScheduleDefaultsFromDate(anchorDateStr, fallbackMonthKey);

  if (repeat === "weekly" || repeat === "biweekly") {
    return {
      recurrenceDayOfMonth: undefined,
      recurrenceMonthOfYear: undefined,
      recurrenceDayOfWeek:
        typeof schedule?.dayOfWeek === "number"
          ? clampDayOfWeek(schedule.dayOfWeek)
          : defaults.dayOfWeek,
    };
  }

  const dom =
    typeof schedule?.dayOfMonth === "number"
      ? clampDayOfMonth(schedule.dayOfMonth)
      : defaults.dayOfMonth;

  if (repeat === "yearly") {
    const moy =
      typeof schedule?.monthOfYear === "number"
        ? clampMonthOfYear(schedule.monthOfYear)
        : defaults.monthOfYear;
    return {
      recurrenceDayOfMonth: dom,
      recurrenceMonthOfYear: moy,
      recurrenceDayOfWeek: undefined,
    };
  }

  return {
    recurrenceDayOfMonth: dom,
    recurrenceMonthOfYear: undefined,
    recurrenceDayOfWeek: undefined,
  };
}

/**
 * Returns the normalized Repeat setting stored on the item.
 * Note: Child recurring occurrences preserve their inherited repeat (e.g. "monthly")
 * so Fixed/Additional classification remains 100% consistent with Repeat = Single Source of Truth.
 */
export function resolveItemRepeat(
  item?: Pick<ExpenseItem, "repeat"> | null
): RepeatFrequency {
  if (!item) return "never";
  return normalizeRepeatValue(item.repeat);
}

/**
 * Only root records (without recurrenceSourceId or recurringTemplateId) with Repeat !== "never" spawn future instances.
 * Child occurrences and confirmed RecurringIncomeTemplate occurrences keep repeat !== "never"
 * for Fixed classification without creating duplicate generator chains.
 */
export function isRecurringScheduleRoot(
  item?: (Pick<ExpenseItem, "repeat" | "recurrenceSourceId"> & {
    recurringTemplateId?: string;
  }) | null
): boolean {
  if (!item || item.recurrenceSourceId || item.recurringTemplateId) return false;
  return isRepeatingFrequency(item.repeat);
}

export function isSubMonthlyFrequency(repeat?: RepeatFrequency | string | null): boolean {
  const normalized = normalizeRepeatValue(repeat);
  return normalized === "daily" || normalized === "weekly" || normalized === "biweekly";
}

type RepeatLabelSource =
  | RecurrenceScheduleConfig
  | (Partial<
      Pick<
        ExpenseItem,
        | "recurrenceDayOfMonth"
        | "recurrenceMonthOfYear"
        | "recurrenceDayOfWeek"
        | "expectedDate"
        | "date"
      >
    > & { dateKey?: string });

export function formatRepeatLabel(
  repeat?: RepeatFrequency,
  source?: RepeatLabelSource | null
): string {
  const lang = getCurrentLanguage();
  const normalized = normalizeRepeatValue(repeat);
  const baseLabel = t(`recurrence.${normalized}`, undefined, lang);

  if (!source || normalized === "never" || normalized === "daily") {
    return baseLabel;
  }

  const asItem = source as Partial<
    Pick<
      ExpenseItem,
      | "recurrenceDayOfMonth"
      | "recurrenceMonthOfYear"
      | "recurrenceDayOfWeek"
      | "expectedDate"
      | "date"
    >
  > & { dateKey?: string };
  const asCfg = source as RecurrenceScheduleConfig;

  const hasItemFields =
    "recurrenceDayOfMonth" in asItem ||
    "recurrenceMonthOfYear" in asItem ||
    "recurrenceDayOfWeek" in asItem ||
    "expectedDate" in asItem ||
    "date" in asItem ||
    "dateKey" in asItem;

  const resolved: RecurrenceScheduleConfig = hasItemFields
    ? getItemRecurrenceSchedule({ ...asItem, repeat: normalized })
    : asCfg;

  if (normalized === "weekly" || normalized === "biweekly") {
    if (typeof resolved.dayOfWeek === "number") {
      const dayName = translateWeekday(clampDayOfWeek(resolved.dayOfWeek), false, lang);
      return `${baseLabel} (${dayName})`;
    }
    return baseLabel;
  }

  if (normalized === "yearly") {
    if (
      typeof resolved.dayOfMonth === "number" &&
      typeof resolved.monthOfYear === "number"
    ) {
      const d = clampDayOfMonth(resolved.dayOfMonth);
      const m = formatShortMonthIndex(clampMonthOfYear(resolved.monthOfYear), lang);
      return `${baseLabel} (${d} ${m})`;
    }
    return baseLabel;
  }

  // monthly | quarterly | semiannual
  if (typeof resolved.dayOfMonth === "number") {
    const d = clampDayOfMonth(resolved.dayOfMonth);
    return `${baseLabel} (${t("recurrence.dayOrdinal", { day: d }, lang)})`;
  }

  return baseLabel;
}

/**
 * Partitions fixed and additional expense arrays strictly by Repeat as Single Source of Truth:
 * - Repeat !== "never" -> Fixed Expenses (isFixedItem: true, isRecurring: true)
 * - Repeat === "never" -> Additional Expenses (isFixedItem: undefined, isRecurring: false)
 * Also migrates/normalizes explicit recurrence schedule fields idempotently.
 */
export function partitionExpensesByRepeat(
  fixedList: ExpenseItem[],
  additionalList: ExpenseItem[],
  sourceRepeatById?: Map<string, RepeatFrequency>,
  sourceScheduleById?: Map<string, RecurrenceScheduleConfig>,
  monthKey?: string
): {
  fixedExpenses: ExpenseItem[];
  additionalExpenses: ExpenseItem[];
  changed: boolean;
} {
  const fixedOut: ExpenseItem[] = [];
  const additionalOut: ExpenseItem[] = [];
  const seenIds = new Set<string>();
  let changed = false;

  const getEffectiveRepeat = (item: ExpenseItem): RepeatFrequency => {
    const direct = normalizeRepeatValue(item.repeat);
    if (direct !== "never") return direct;
    if (item.recurrenceSourceId && sourceRepeatById?.has(item.recurrenceSourceId)) {
      const parentRepeat = sourceRepeatById.get(item.recurrenceSourceId);
      if (parentRepeat && parentRepeat !== "never") {
        return parentRepeat;
      }
    }
    return "never";
  };

  const applyScheduleNorm = (item: ExpenseItem): ExpenseItem => {
    let candidate = item;
    if (
      item.recurrenceSourceId &&
      sourceScheduleById?.has(item.recurrenceSourceId)
    ) {
      const parentSched = sourceScheduleById.get(item.recurrenceSourceId)!;
      const missingDom =
        typeof candidate.recurrenceDayOfMonth !== "number" &&
        typeof parentSched.dayOfMonth === "number";
      const missingMoy =
        typeof candidate.recurrenceMonthOfYear !== "number" &&
        typeof parentSched.monthOfYear === "number";
      const missingDow =
        typeof candidate.recurrenceDayOfWeek !== "number" &&
        typeof parentSched.dayOfWeek === "number";
      if (missingDom || missingMoy || missingDow) {
        candidate = {
          ...candidate,
          ...(missingDom ? { recurrenceDayOfMonth: parentSched.dayOfMonth } : {}),
          ...(missingMoy ? { recurrenceMonthOfYear: parentSched.monthOfYear } : {}),
          ...(missingDow ? { recurrenceDayOfWeek: parentSched.dayOfWeek } : {}),
        };
        changed = true;
      }
    }
    const schedRes = normalizeScheduleFieldsForItem(candidate, monthKey);
    if (schedRes.changed) changed = true;
    return schedRes.item;
  };

  for (const item of fixedList) {
    if (!item || (item.id && seenIds.has(item.id))) {
      changed = true;
      continue;
    }
    if (item.id) seenIds.add(item.id);

    const effectiveRepeat = getEffectiveRepeat(item);
    if (effectiveRepeat !== "never") {
      const needsFlagUpdate =
        item.repeat !== effectiveRepeat ||
        item.isRecurring !== true ||
        item.isFixedItem !== true;
      if (needsFlagUpdate) changed = true;
      const base = needsFlagUpdate
        ? {
            ...item,
            repeat: effectiveRepeat,
            isRecurring: true,
            isFixedItem: true,
          }
        : item;
      fixedOut.push(applyScheduleNorm(base));
    } else {
      // Fixed Expense with Repeat = Never -> must move to Additional Expenses
      changed = true;
      additionalOut.push(
        applyScheduleNorm({
          ...item,
          repeat: "never",
          isRecurring: false,
          isFixedItem: undefined,
        })
      );
    }
  }

  for (const item of additionalList) {
    if (!item || (item.id && seenIds.has(item.id))) {
      changed = true;
      continue;
    }
    if (item.id) seenIds.add(item.id);

    const effectiveRepeat = getEffectiveRepeat(item);
    if (effectiveRepeat !== "never") {
      // Additional Expense with Repeat != Never -> must move to Fixed Expenses
      changed = true;
      fixedOut.push(
        applyScheduleNorm({
          ...item,
          repeat: effectiveRepeat,
          isRecurring: true,
          isFixedItem: true,
        })
      );
    } else {
      const needsFlagUpdate =
        item.repeat !== "never" ||
        item.isRecurring !== false ||
        Boolean(item.isFixedItem);
      if (needsFlagUpdate) changed = true;
      const base = needsFlagUpdate
        ? {
            ...item,
            repeat: "never" as const,
            isRecurring: false,
            isFixedItem: undefined,
          }
        : item;
      additionalOut.push(applyScheduleNorm(base));
    }
  }

  return { fixedExpenses: fixedOut, additionalExpenses: additionalOut, changed };
}

function resolveIncomeEffectiveRepeat(
  inc: IncomeItem,
  sourceRepeatById?: Map<string, RepeatFrequency>
): RepeatFrequency {
  const direct = normalizeRepeatValue(inc.repeat);
  if (direct !== "never") return direct;

  if (inc.recurrenceSourceId && sourceRepeatById?.has(inc.recurrenceSourceId)) {
    const parentRepeat = sourceRepeatById.get(inc.recurrenceSourceId);
    if (parentRepeat && parentRepeat !== "never") {
      return parentRepeat;
    }
  }

  // Confirmed legacy RecurringIncomeTemplate occurrences keep their schedule frequency
  // without becoming new root generators (since recurringTemplateId / frequency are preserved).
  if (inc.recurringTemplateId && inc.frequency) {
    if (inc.frequency === "weekly" || inc.frequency === "monthly" || inc.frequency === "yearly") {
      return inc.frequency;
    }
  }

  return "never";
}

export function normalizeIncomeByRepeat(
  inc: IncomeItem,
  sourceRepeatById?: Map<string, RepeatFrequency>,
  sourceScheduleById?: Map<string, RecurrenceScheduleConfig>,
  monthKey?: string
): { item: IncomeItem; changed: boolean } {
  const effectiveRepeat = resolveIncomeEffectiveRepeat(inc, sourceRepeatById);
  const isFixed = effectiveRepeat !== "never";
  const flagChanged =
    inc.repeat !== effectiveRepeat ||
    inc.isRecurring !== isFixed ||
    Boolean(inc.isFixedItem) !== isFixed;

  let candidate: IncomeItem = flagChanged
    ? {
        ...inc,
        repeat: effectiveRepeat,
        isRecurring: isFixed,
        isFixedItem: isFixed,
      }
    : inc;

  let inheritedSchedule = false;
  if (
    candidate.recurrenceSourceId &&
    sourceScheduleById?.has(candidate.recurrenceSourceId)
  ) {
    const parentSched = sourceScheduleById.get(candidate.recurrenceSourceId)!;
    const missingDom =
      typeof candidate.recurrenceDayOfMonth !== "number" &&
      typeof parentSched.dayOfMonth === "number";
    const missingMoy =
      typeof candidate.recurrenceMonthOfYear !== "number" &&
      typeof parentSched.monthOfYear === "number";
    const missingDow =
      typeof candidate.recurrenceDayOfWeek !== "number" &&
      typeof parentSched.dayOfWeek === "number";
    if (missingDom || missingMoy || missingDow) {
      candidate = {
        ...candidate,
        ...(missingDom ? { recurrenceDayOfMonth: parentSched.dayOfMonth } : {}),
        ...(missingMoy ? { recurrenceMonthOfYear: parentSched.monthOfYear } : {}),
        ...(missingDow ? { recurrenceDayOfWeek: parentSched.dayOfWeek } : {}),
      };
      inheritedSchedule = true;
    }
  }

  const schedRes = normalizeScheduleFieldsForItem(candidate, monthKey);
  if (!flagChanged && !inheritedSchedule && !schedRes.changed) {
    return { item: inc, changed: false };
  }

  return {
    item: schedRes.item,
    changed: true,
  };
}

function getYearMonthScore(ym?: { year: number; monthIndex: number } | null): number | null {
  if (!ym) return null;
  return ym.year * 12 + ym.monthIndex;
}

function getEffectiveOccurrenceDateKey(
  item?: Pick<ExpenseItem, "expectedDate" | "date" | "createdAt" | "recurrenceOccurrenceKey"> | null,
  fallbackMonthKey?: string
): string | null {
  if (!item) return null;
  const parsed =
    parseSafeLocalDate(item.expectedDate) ||
    parseSafeLocalDate(item.recurrenceOccurrenceKey) ||
    parseSafeLocalDate(item.date) ||
    parseSafeLocalDate(item.createdAt);
  if (parsed) {
    return toYyyyMmDd(parsed);
  }
  const ym = parseMonthKeyToYearMonth(fallbackMonthKey);
  if (ym) {
    return `${ym.year}-${String(ym.monthIndex + 1).padStart(2, "0")}-01`;
  }
  return null;
}

function locationsEqual(
  a?: TransactionLocation,
  b?: TransactionLocation
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    (a.placeName || "") === (b.placeName || "") &&
    (a.address || "") === (b.address || "") &&
    a.lat === b.lat &&
    a.lng === b.lng
  );
}

function receiptItemsEqual(
  a?: ReceiptItemDetail[],
  b?: ReceiptItemDetail[]
): boolean {
  const arrA = Array.isArray(a) ? a : [];
  const arrB = Array.isArray(b) ? b : [];
  if (arrA.length === 0 && arrB.length === 0) return true;
  if (arrA.length !== arrB.length) return false;
  return JSON.stringify(arrA) === JSON.stringify(arrB);
}

function isOccurrenceAfterRule(
  ruleItem: Pick<ExpenseItem, "expectedDate" | "date" | "createdAt" | "recurrenceOccurrenceKey" | "repeat">,
  ruleMonthKey: string,
  childItem: Pick<ExpenseItem, "expectedDate" | "date" | "createdAt" | "recurrenceOccurrenceKey">,
  childMonthKey: string
): boolean {
  const ruleYmScore = getYearMonthScore(
    resolveItemOccurrenceYearMonth(ruleItem, ruleMonthKey) ?? parseMonthKeyToYearMonth(ruleMonthKey)
  );
  const childYmScore = getYearMonthScore(
    resolveItemOccurrenceYearMonth(childItem, childMonthKey) ?? parseMonthKeyToYearMonth(childMonthKey)
  );
  if (ruleYmScore !== null && childYmScore !== null) {
    if (childYmScore > ruleYmScore) return true;
    if (childYmScore < ruleYmScore) return false;
  }
  if (isSubMonthlyFrequency(ruleItem.repeat)) {
    const ruleDateKey = getEffectiveOccurrenceDateKey(ruleItem, ruleMonthKey);
    const childDateKey = getEffectiveOccurrenceDateKey(childItem, childMonthKey);
    if (ruleDateKey && childDateKey) {
      return childDateKey > ruleDateKey;
    }
  }
  return false;
}

export function haveRuleDefinitionFieldsChanged(
  prevItem?: ExpenseItem | IncomeItem | null,
  nextItem?: ExpenseItem | IncomeItem | null,
  prevMonthKey?: string,
  nextMonthKey?: string
): boolean {
  if (!prevItem || !nextItem) return Boolean(nextItem);
  if (prevItem.categoryId !== nextItem.categoryId) return true;
  if (prevItem.categoryName !== nextItem.categoryName) return true;
  if (prevItem.categoryIcon !== nextItem.categoryIcon) return true;
  if (prevItem.categoryColor !== nextItem.categoryColor) return true;
  if ((prevItem.merchantName || "") !== (nextItem.merchantName || "")) return true;
  if (Number(prevItem.amount) !== Number(nextItem.amount)) return true;
  if ((prevItem.note || "") !== (nextItem.note || "")) return true;
  if (!receiptItemsEqual(prevItem.receiptItems, nextItem.receiptItems)) return true;
  if (!locationsEqual(prevItem.location, nextItem.location)) return true;
  if ((prevItem.budgetCategoryId || "") !== (nextItem.budgetCategoryId || "")) return true;
  if ((prevItem.budgetCategoryName || "") !== (nextItem.budgetCategoryName || "")) return true;
  if (normalizeRepeatValue(prevItem.repeat) !== normalizeRepeatValue(nextItem.repeat)) {
    return true;
  }

  const prevSched = getItemRecurrenceSchedule(prevItem, prevMonthKey);
  const nextSched = getItemRecurrenceSchedule(nextItem, nextMonthKey);
  if (
    prevSched.dayOfMonth !== nextSched.dayOfMonth ||
    prevSched.monthOfYear !== nextSched.monthOfYear ||
    prevSched.dayOfWeek !== nextSched.dayOfWeek
  ) {
    return true;
  }

  return false;
}

/**
 * Applies the current recurring rule definition (Name/Category, Amount, Note, Location, Budget, Repeat, Schedule)
 * onto an UNCOMPLETED generated child occurrence while preserving child completion & audit metadata.
 * Past completed occurrences are NEVER modified.
 */
export function applyRuleDefinitionToOccurrence<T extends ExpenseItem>(
  rule: ExpenseItem | IncomeItem,
  child: T,
  ruleMonthKey: string,
  childMonthKey: string,
  options?: { newSourceId?: string }
): { item: T; changed: boolean } {
  if (isRecordCompleted(child)) {
    return { item: child, changed: false };
  }

  const normalizedRepeat = normalizeRepeatValue(rule.repeat);
  if (normalizedRepeat === "never") {
    return { item: child, changed: false };
  }

  const schedule = getItemRecurrenceSchedule({ ...rule, repeat: normalizedRepeat }, ruleMonthKey);
  const nextSourceId = options?.newSourceId ?? child.recurrenceSourceId;

  let nextExpectedDate = child.expectedDate;
  let nextDate = child.date;
  let nextOccurrenceKey = child.recurrenceOccurrenceKey;

  if (!isSubMonthlyFrequency(normalizedRepeat) && typeof schedule.dayOfMonth === "number") {
    const childYm =
      resolveItemOccurrenceYearMonth(child, childMonthKey) ??
      parseMonthKeyToYearMonth(childMonthKey);
    if (childYm) {
      const targetDay = Math.min(
        clampDayOfMonth(schedule.dayOfMonth),
        daysInMonth(childYm.year, childYm.monthIndex)
      );
      const alignedDate = new Date(childYm.year, childYm.monthIndex, targetDay, 12, 0, 0, 0);
      const alignedKey = toYyyyMmDd(alignedDate);
      const currentEffective = getEffectiveOccurrenceDateKey(child, childMonthKey);
      if (currentEffective !== alignedKey || child.expectedDate !== alignedKey) {
        nextExpectedDate = alignedKey;
        nextDate = alignedDate.toISOString();
        if (child.recurrenceOccurrenceKey && /^\d{4}-\d{2}-\d{2}$/.test(child.recurrenceOccurrenceKey)) {
          nextOccurrenceKey = alignedKey;
        }
      }
    }
  }

  const nextNote = rule.note && rule.note.trim() ? rule.note : undefined;
  const nextMerchant = rule.merchantName && rule.merchantName.trim() ? rule.merchantName : undefined;
  const nextLocation = rule.location ? { ...rule.location } : undefined;
  const nextBudgetId = rule.budgetCategoryId || undefined;
  const nextBudgetName = rule.budgetCategoryName || undefined;
  const nextReceiptItems =
    Array.isArray(rule.receiptItems) && rule.receiptItems.length > 0
      ? rule.receiptItems.map((it) => ({ ...it }))
      : undefined;

  const prevDom = child.recurrenceDayOfMonth;
  const prevMoy = child.recurrenceMonthOfYear;
  const prevDow = child.recurrenceDayOfWeek;
  const nextDom = normalizedRepeat === "daily" || normalizedRepeat === "weekly" || normalizedRepeat === "biweekly"
    ? undefined
    : schedule.dayOfMonth;
  const nextMoy = normalizedRepeat === "yearly" ? schedule.monthOfYear : undefined;
  const nextDow =
    normalizedRepeat === "weekly" || normalizedRepeat === "biweekly"
      ? schedule.dayOfWeek
      : undefined;

  const hasChanges =
    child.categoryId !== rule.categoryId ||
    child.categoryName !== rule.categoryName ||
    child.categoryIcon !== rule.categoryIcon ||
    child.categoryColor !== rule.categoryColor ||
    (child.merchantName || undefined) !== nextMerchant ||
    Number(child.amount) !== Number(rule.amount) ||
    (child.note || undefined) !== nextNote ||
    !receiptItemsEqual(child.receiptItems, nextReceiptItems) ||
    !locationsEqual(child.location, nextLocation) ||
    (child.budgetCategoryId || undefined) !== nextBudgetId ||
    (child.budgetCategoryName || undefined) !== nextBudgetName ||
    child.repeat !== normalizedRepeat ||
    child.isRecurring !== true ||
    child.isFixedItem !== true ||
    prevDom !== nextDom ||
    prevMoy !== nextMoy ||
    prevDow !== nextDow ||
    child.expectedDate !== nextExpectedDate ||
    child.date !== nextDate ||
    child.recurrenceOccurrenceKey !== nextOccurrenceKey ||
    child.recurrenceSourceId !== nextSourceId;

  if (!hasChanges) {
    return { item: child, changed: false };
  }

  const updated: T = {
    ...child,
    categoryId: rule.categoryId,
    categoryName: rule.categoryName,
    categoryIcon: rule.categoryIcon,
    categoryColor: rule.categoryColor,
    amount: rule.amount,
    repeat: normalizedRepeat,
    isRecurring: true,
    isFixedItem: true,
    date: nextDate,
    expectedDate: nextExpectedDate,
    recurrenceSourceId: nextSourceId,
  };

  if (nextNote !== undefined) updated.note = nextNote;
  else delete updated.note;

  if (nextMerchant !== undefined) updated.merchantName = nextMerchant;
  else delete updated.merchantName;

  if (nextLocation !== undefined) updated.location = nextLocation;
  else delete updated.location;

  if (nextBudgetId !== undefined) updated.budgetCategoryId = nextBudgetId;
  else delete updated.budgetCategoryId;

  if (nextBudgetName !== undefined) updated.budgetCategoryName = nextBudgetName;
  else delete updated.budgetCategoryName;

  if (nextReceiptItems !== undefined) updated.receiptItems = nextReceiptItems;
  else delete updated.receiptItems;

  if (nextOccurrenceKey !== undefined) updated.recurrenceOccurrenceKey = nextOccurrenceKey;
  else delete updated.recurrenceOccurrenceKey;

  if (typeof nextDom === "number") updated.recurrenceDayOfMonth = nextDom;
  else delete updated.recurrenceDayOfMonth;

  if (typeof nextMoy === "number") updated.recurrenceMonthOfYear = nextMoy;
  else delete updated.recurrenceMonthOfYear;

  if (typeof nextDow === "number") updated.recurrenceDayOfWeek = nextDow;
  else delete updated.recurrenceDayOfWeek;

  return { item: updated, changed: true };
}

export interface NormalizeMonthlyDataResult {
  updatedMonthlyData: Record<string, MonthlyRecord>;
  migratedCount: number;
}

/**
 * Audits all MonthlyRecord entries and enforces Repeat & Recurring Rules as Single Source of Truth:
 * 1. Fixed Expenses with Repeat = Never -> moved to Additional Expenses.
 * 2. Additional Expenses with Repeat != Never -> moved to Fixed Expenses.
 * 3. Legacy generated child occurrences inherit parent Repeat & Schedule.
 * 4. Existing recurring records automatically migrate sensible schedule defaults.
 * 5. Uncompleted future auto-generated occurrences always stay synced with their active recurring rule definition
 *    (past completed occurrences are NEVER modified).
 * Strictly idempotent.
 */
export function normalizeMonthlyDataConsistency(
  monthlyData: Record<string, MonthlyRecord>
): NormalizeMonthlyDataResult {
  if (!monthlyData || typeof monthlyData !== "object") {
    return { updatedMonthlyData: monthlyData, migratedCount: 0 };
  }

  const sourceRepeatById = new Map<string, RepeatFrequency>();
  const sourceScheduleById = new Map<string, RecurrenceScheduleConfig>();
  const sourceRootById = new Map<
    string,
    { item: ExpenseItem | IncomeItem; monthKey: string; kind: "expense" | "income" }
  >();

  Object.entries(monthlyData).forEach(([monthKey, rec]) => {
    if (!rec) return;
    const registerRoot = (
      item: ExpenseItem | IncomeItem | undefined,
      kind: "expense" | "income"
    ) => {
      if (
        !item ||
        !item.id ||
        item.recurrenceSourceId ||
        (item as IncomeItem).recurringTemplateId
      ) {
        return;
      }
      const r = normalizeRepeatValue(item.repeat);
      if (r !== "never") {
        sourceRepeatById.set(item.id, r);
        sourceScheduleById.set(
          item.id,
          getItemRecurrenceSchedule({ ...item, repeat: r }, monthKey)
        );
        sourceRootById.set(item.id, { item, monthKey, kind });
      }
    };
    if (Array.isArray(rec.expenses?.fixed_expenses)) {
      rec.expenses.fixed_expenses.forEach((item) => registerRoot(item, "expense"));
    }
    if (Array.isArray(rec.expenses?.additional_expenses)) {
      rec.expenses.additional_expenses.forEach((item) => registerRoot(item, "expense"));
    }
    if (Array.isArray(rec.incomes)) {
      rec.incomes.forEach((item) => registerRoot(item, "income"));
    }
  });

  let updatedMonthlyData: Record<string, MonthlyRecord> | null = null;
  let migratedCount = 0;

  for (const [monthKey, rec] of Object.entries(monthlyData)) {
    if (!rec) continue;
    let recChanged = false;
    let nextExpenses = rec.expenses;
    let nextIncomes = rec.incomes;

    if (rec.expenses) {
      const hasFixedArr = Array.isArray(rec.expenses.fixed_expenses);
      const hasAddArr = Array.isArray(rec.expenses.additional_expenses);
      if (hasFixedArr || hasAddArr) {
        const fixedArr = hasFixedArr ? rec.expenses.fixed_expenses : [];
        const addArr = hasAddArr ? rec.expenses.additional_expenses : [];
        const partitioned = partitionExpensesByRepeat(
          fixedArr,
          addArr,
          sourceRepeatById,
          sourceScheduleById,
          monthKey
        );

        let syncedFixedChanged = false;
        const syncedFixed = partitioned.fixedExpenses.map((item) => {
          if (!item.recurrenceSourceId || isRecordCompleted(item)) {
            return item;
          }
          const rootMeta = sourceRootById.get(item.recurrenceSourceId);
          if (!rootMeta || rootMeta.kind !== "expense") {
            return item;
          }
          const occKey = getEffectiveOccurrenceDateKey(item, monthKey);
          if (
            rootMeta.item.recurrenceSupersededFromDate &&
            occKey &&
            occKey >= rootMeta.item.recurrenceSupersededFromDate
          ) {
            return item;
          }
          if (!isOccurrenceAfterRule(rootMeta.item, rootMeta.monthKey, item, monthKey)) {
            return item;
          }
          const synced = applyRuleDefinitionToOccurrence(
            rootMeta.item,
            item,
            rootMeta.monthKey,
            monthKey
          );
          if (synced.changed) syncedFixedChanged = true;
          return synced.item;
        });

        if (partitioned.changed || syncedFixedChanged) {
          recChanged = true;
          nextExpenses = {
            ...rec.expenses,
            fixed_expenses: syncedFixed,
            additional_expenses: partitioned.additionalExpenses,
          };
        }
      }
    }

    if (Array.isArray(rec.incomes)) {
      const seenIncIds = new Set<string>();
      const normalizedList: IncomeItem[] = [];
      let incomesChanged = false;

      for (const inc of rec.incomes) {
        if (!inc || (inc.id && seenIncIds.has(inc.id))) {
          incomesChanged = true;
          continue;
        }
        if (inc.id) seenIncIds.add(inc.id);
        const res = normalizeIncomeByRepeat(
          inc,
          sourceRepeatById,
          sourceScheduleById,
          monthKey
        );
        let finalInc = res.item;
        if (res.changed) incomesChanged = true;

        if (
          finalInc.recurrenceSourceId &&
          !finalInc.recurringTemplateId &&
          !isRecordCompleted(finalInc)
        ) {
          const rootMeta = sourceRootById.get(finalInc.recurrenceSourceId);
          if (rootMeta && rootMeta.kind === "income") {
            const occKey = getEffectiveOccurrenceDateKey(finalInc, monthKey);
            const superseded =
              rootMeta.item.recurrenceSupersededFromDate &&
              occKey &&
              occKey >= rootMeta.item.recurrenceSupersededFromDate;
            if (
              !superseded &&
              isOccurrenceAfterRule(rootMeta.item, rootMeta.monthKey, finalInc, monthKey)
            ) {
              const synced = applyRuleDefinitionToOccurrence(
                rootMeta.item,
                finalInc,
                rootMeta.monthKey,
                monthKey
              );
              if (synced.changed) {
                finalInc = synced.item;
                incomesChanged = true;
              }
            }
          }
        }

        normalizedList.push(finalInc);
      }

      if (incomesChanged) {
        recChanged = true;
        nextIncomes = normalizedList;
      }
    }

    if (recChanged) {
      if (!updatedMonthlyData) {
        updatedMonthlyData = { ...monthlyData };
      }
      updatedMonthlyData[monthKey] = {
        ...rec,
        expenses: nextExpenses,
        incomes: nextIncomes,
      };
      migratedCount += 1;
    }
  }

  return {
    updatedMonthlyData: updatedMonthlyData ?? monthlyData,
    migratedCount,
  };
}

export interface PropagateRuleUpdateParams {
  editedItem: ExpenseItem | IncomeItem;
  editedMonthKey: string;
  kind: "expense" | "income";
  prevItem?: ExpenseItem | IncomeItem | null;
}

/**
 * Propagates edits from a recurring rule (root OR intermediate generated occurrence promoted into
 * a continuation rule) to all future UNCOMPLETED occurrences while leaving past COMPLETED occurrences intact.
 */
export function propagateRuleUpdateAcrossMonthlyData(
  monthlyData: Record<string, MonthlyRecord>,
  params: PropagateRuleUpdateParams
): { updatedMonthlyData: Record<string, MonthlyRecord>; updatedCount: number } {
  const { editedItem, editedMonthKey, kind, prevItem } = params;
  if (!monthlyData || typeof monthlyData !== "object" || !editedItem?.id) {
    return { updatedMonthlyData: monthlyData, updatedCount: 0 };
  }

  const normalizedRepeat = normalizeRepeatValue(editedItem.repeat);
  if (normalizedRepeat === "never") {
    return { updatedMonthlyData: monthlyData, updatedCount: 0 };
  }

  // Only propagate when it's an edited existing rule (or rule fields changed vs prevItem)
  if (prevItem && !haveRuleDefinitionFieldsChanged(prevItem, editedItem, editedMonthKey, editedMonthKey)) {
    return { updatedMonthlyData: monthlyData, updatedCount: 0 };
  }

  const oldSourceId = editedItem.recurrenceSourceId;
  const editedTemplateId = (editedItem as IncomeItem).recurringTemplateId;
  const isChildPromotion = Boolean(oldSourceId && !editedTemplateId);

  let activeRule: ExpenseItem | IncomeItem = editedItem;
  let updatedCount = 0;
  let nextMonthlyData: Record<string, MonthlyRecord> | null = null;

  const ensureClonedMonth = (mKey: string): MonthlyRecord | null => {
    const src = (nextMonthlyData ?? monthlyData)[mKey];
    if (!src) return null;
    if (!nextMonthlyData) {
      nextMonthlyData = { ...monthlyData };
    }
    if (nextMonthlyData[mKey] === monthlyData[mKey]) {
      nextMonthlyData[mKey] = {
        ...src,
        expenses: src.expenses
          ? {
              ...src.expenses,
              fixed_expenses: Array.isArray(src.expenses.fixed_expenses)
                ? [...src.expenses.fixed_expenses]
                : [],
              additional_expenses: Array.isArray(src.expenses.additional_expenses)
                ? [...src.expenses.additional_expenses]
                : [],
            }
          : {
              saved_em2_eur: 0,
              fixed_expenses: [],
              additional_expenses: [],
            },
        incomes: Array.isArray(src.incomes) ? [...src.incomes] : [],
      };
    }
    return nextMonthlyData[mKey];
  };

  // If user edited a generated child occurrence (e.g. November generated from October root),
  // promote it to become the continuation rule from editedMonthKey onward without altering
  // the past completed October root's own Name/Amount/Note/Category.
  if (isChildPromotion && oldSourceId) {
    const editedYm =
      resolveItemOccurrenceYearMonth(editedItem, editedMonthKey) ??
      parseMonthKeyToYearMonth(editedMonthKey);
    const supersedeBoundary =
      !isSubMonthlyFrequency(normalizedRepeat) && editedYm
        ? `${editedYm.year}-${String(editedYm.monthIndex + 1).padStart(2, "0")}-01`
        : getEffectiveOccurrenceDateKey(editedItem, editedMonthKey) || undefined;

    const promotedRule: ExpenseItem | IncomeItem = { ...editedItem };
    delete promotedRule.recurrenceSourceId;
    delete promotedRule.recurrenceOccurrenceKey;
    activeRule = promotedRule;

    // Update promoted item in editedMonthKey
    const editedRec = ensureClonedMonth(editedMonthKey);
    if (editedRec) {
      if (kind === "expense" && editedRec.expenses) {
        editedRec.expenses.fixed_expenses = (editedRec.expenses.fixed_expenses || []).map((it) =>
          it.id === promotedRule.id ? promotedRule : it
        );
      } else if (kind === "income" && Array.isArray(editedRec.incomes)) {
        editedRec.incomes = editedRec.incomes.map((it) =>
          it.id === promotedRule.id ? (promotedRule as IncomeItem) : it
        );
      }
    }

    // Mark predecessor root with recurrenceSupersededFromDate (leaving all financial/display fields intact)
    if (supersedeBoundary) {
      for (const [mKey, rec] of Object.entries(nextMonthlyData ?? monthlyData)) {
        if (!rec) continue;
        if (kind === "expense") {
          const foundInFixed = (rec.expenses?.fixed_expenses || []).some((it) => it.id === oldSourceId);
          const foundInAdd = (rec.expenses?.additional_expenses || []).some((it) => it.id === oldSourceId);
          if (foundInFixed || foundInAdd) {
            const cloned = ensureClonedMonth(mKey);
            if (cloned?.expenses) {
              if (foundInFixed) {
                cloned.expenses.fixed_expenses = (cloned.expenses.fixed_expenses || []).map((it) =>
                  it.id === oldSourceId
                    ? { ...it, recurrenceSupersededFromDate: supersedeBoundary }
                    : it
                );
              }
              if (foundInAdd) {
                cloned.expenses.additional_expenses = (cloned.expenses.additional_expenses || []).map((it) =>
                  it.id === oldSourceId
                    ? { ...it, recurrenceSupersededFromDate: supersedeBoundary }
                    : it
                );
              }
            }
            break;
          }
        } else {
          const foundInInc = (rec.incomes || []).some((it) => it.id === oldSourceId);
          if (foundInInc) {
            const cloned = ensureClonedMonth(mKey);
            if (cloned && Array.isArray(cloned.incomes)) {
              cloned.incomes = cloned.incomes.map((it) =>
                it.id === oldSourceId
                  ? { ...it, recurrenceSupersededFromDate: supersedeBoundary }
                  : it
              );
            }
            break;
          }
        }
      }
    }
  }

  const targetMatchSourceIds = new Set<string>([activeRule.id]);
  if (isChildPromotion && oldSourceId) {
    targetMatchSourceIds.add(oldSourceId);
  }

  for (const [mKey, rec] of Object.entries(nextMonthlyData ?? monthlyData)) {
    if (!rec) continue;
    if (kind === "expense" && rec.expenses) {
      const lists: Array<"fixed_expenses" | "additional_expenses"> = [
        "fixed_expenses",
        "additional_expenses",
      ];
      for (const listName of lists) {
        const arr = rec.expenses[listName];
        if (!Array.isArray(arr) || arr.length === 0) continue;
        arr.forEach((child, idx) => {
          if (
            !child ||
            child.id === activeRule.id ||
            !child.recurrenceSourceId ||
            !targetMatchSourceIds.has(child.recurrenceSourceId)
          ) {
            return;
          }
          if (isRecordCompleted(child)) return;
          if (!isOccurrenceAfterRule(activeRule, editedMonthKey, child, mKey)) return;

          const res = applyRuleDefinitionToOccurrence(
            activeRule,
            child,
            editedMonthKey,
            mKey,
            { newSourceId: activeRule.id }
          );
          if (res.changed) {
            const cloned = ensureClonedMonth(mKey);
            if (cloned?.expenses) {
              cloned.expenses[listName][idx] = res.item;
              updatedCount += 1;
            }
          }
        });
      }
    } else if (kind === "income" && Array.isArray(rec.incomes)) {
      rec.incomes.forEach((child, idx) => {
        if (!child || child.id === activeRule.id) return;
        const matchedSourceId =
          (child.recurrenceSourceId && targetMatchSourceIds.has(child.recurrenceSourceId)) ||
          (editedTemplateId && child.recurringTemplateId === editedTemplateId);
        if (!matchedSourceId) return;
        if (isRecordCompleted(child)) return;
        if (!isOccurrenceAfterRule(activeRule, editedMonthKey, child, mKey)) return;

        const res = applyRuleDefinitionToOccurrence(
          activeRule,
          child,
          editedMonthKey,
          mKey,
          { newSourceId: activeRule.id }
        );
        if (res.changed) {
          const cloned = ensureClonedMonth(mKey);
          if (cloned && Array.isArray(cloned.incomes)) {
            cloned.incomes[idx] = res.item as IncomeItem;
            updatedCount += 1;
          }
        }
      });
    }
  }

  return {
    updatedMonthlyData: nextMonthlyData ?? monthlyData,
    updatedCount,
  };
}

/**
 * Prevents newly inserted generated/linked recurring items from creating a second occurrence
 * for the same RecurringRuleID + Month + Year (or exact date for sub-monthly frequencies),
 * while NEVER deleting or dropping pre-existing records already saved in `previousList`.
 */
export function filterOutNewlyInsertedRuleDuplicates<T extends ExpenseItem>(
  incomingList: T[],
  previousList: T[] | undefined,
  monthKey: string
): T[] {
  if (!Array.isArray(incomingList) || incomingList.length === 0) {
    return Array.isArray(incomingList) ? incomingList : [];
  }

  const prevArr = Array.isArray(previousList) ? previousList : [];
  const prevIds = new Set(prevArr.map((it) => it?.id).filter(Boolean) as string[]);
  const targetYm = parseMonthKeyToYearMonth(monthKey);

  // Start by collecting existing items (those whose ID already existed in previousList)
  // so existing user data is never removed, then vet newly added child/template items against them.
  const kept: T[] = [];
  const seenIds = new Set<string>();
  const keptExistingForDedup: T[] = incomingList.filter(
    (it) => it && it.id && prevIds.has(it.id)
  );

  for (const item of incomingList) {
    if (!item) continue;
    if (item.id && seenIds.has(item.id)) continue;

    const isPreExisting = Boolean(item.id && prevIds.has(item.id));
    if (isPreExisting) {
      if (item.id) seenIds.add(item.id);
      kept.push(item);
      continue;
    }

    const linkedRuleIds: string[] = [];
    if (item.recurrenceSourceId) linkedRuleIds.push(item.recurrenceSourceId);
    const tplId = (item as IncomeItem).recurringTemplateId;
    if (tplId && tplId !== item.recurrenceSourceId) linkedRuleIds.push(tplId);

    if (linkedRuleIds.length > 0) {
      const pool = [...keptExistingForDedup, ...kept];
      const repeat = normalizeRepeatValue(item.repeat);
      const isSubMonthly = isSubMonthlyFrequency(repeat);
      const itemDateKey = getEffectiveOccurrenceDateKey(item, monthKey);
      const itemYm = resolveItemOccurrenceYearMonth(item, monthKey) ?? targetYm;

      const isDuplicate = linkedRuleIds.some((ruleId) => {
        if (isSubMonthly) {
          return pool.some((existing) => {
            if (!getItemRuleIds(existing).includes(ruleId)) return false;
            const exDateKey = getEffectiveOccurrenceDateKey(existing, monthKey);
            return Boolean(itemDateKey && exDateKey && itemDateKey === exDateKey);
          });
        }
        if (!itemYm) return false;
        return hasRuleOccurrenceInMonth(
          pool,
          ruleId,
          itemYm.year,
          itemYm.monthIndex,
          monthKey
        );
      });

      if (isDuplicate) {
        continue;
      }
    }

    if (item.id) seenIds.add(item.id);
    kept.push(item);
  }

  return kept;
}

/**
 * Propagates edits on a RecurringIncomeTemplate to all linked future UNCOMPLETED IncomeItems.
 * Past completed occurrences remain untouched.
 */
export function propagateRecurringTemplateToMonthlyData(
  monthlyData: Record<string, MonthlyRecord>,
  template: RecurringIncomeTemplate
): { updatedMonthlyData: Record<string, MonthlyRecord>; updatedCount: number } {
  if (!monthlyData || typeof monthlyData !== "object" || !template?.id) {
    return { updatedMonthlyData: monthlyData, updatedCount: 0 };
  }

  const repeatMap: Record<RecurringIncomeTemplate["frequency"], RepeatFrequency> = {
    weekly: "weekly",
    monthly: "monthly",
    yearly: "yearly",
  };
  const repeat = repeatMap[template.frequency] || "monthly";
  const syntheticRule: IncomeItem = {
    id: template.id,
    categoryId: template.categoryId,
    categoryName: template.categoryName,
    categoryIcon: template.categoryIcon,
    categoryColor: template.categoryColor,
    amount: template.amount,
    note: template.note || "",
    ...(template.location ? { location: template.location } : {}),
    date: template.startDate ? `${template.startDate}T12:00:00.000Z` : new Date().toISOString(),
    expectedDate: template.startDate,
    type: "income",
    repeat,
    frequency: template.frequency,
    recurrenceDayOfMonth: template.frequency === "weekly" ? undefined : template.dayOfMonth,
    recurrenceMonthOfYear: template.frequency === "yearly" ? template.monthOfYear : undefined,
    recurrenceDayOfWeek: template.frequency === "weekly" ? template.dayOfWeek : undefined,
    isRecurring: true,
    isFixedItem: true,
  };
  const startMonthKey = template.startDate
    ? (() => {
        const d = parseSafeLocalDate(template.startDate);
        return d ? formatMonthKeyFromDate(d) : "";
      })()
    : "";

  let nextMonthlyData: Record<string, MonthlyRecord> | null = null;
  let updatedCount = 0;

  for (const [mKey, rec] of Object.entries(monthlyData)) {
    if (!rec || !Array.isArray(rec.incomes) || rec.incomes.length === 0) continue;
    const sourceIncomes = rec.incomes;
    sourceIncomes.forEach((child, idx) => {
      if (!child) return;
      if (
        child.recurringTemplateId !== template.id &&
        child.recurrenceSourceId !== template.id
      ) {
        return;
      }
      if (isRecordCompleted(child)) return;

      const res = applyRuleDefinitionToOccurrence(
        syntheticRule,
        child,
        startMonthKey || mKey,
        mKey
      );
      if (res.changed) {
        if (!nextMonthlyData) nextMonthlyData = { ...monthlyData };
        if (nextMonthlyData[mKey] === monthlyData[mKey]) {
          nextMonthlyData[mKey] = {
            ...rec,
            incomes: [...sourceIncomes],
          };
        }
        nextMonthlyData[mKey].incomes![idx] = {
          ...(res.item as IncomeItem),
          frequency: template.frequency,
          recurringTemplateId: template.id,
        };
        updatedCount += 1;
      }
    });
  }

  return {
    updatedMonthlyData: nextMonthlyData ?? monthlyData,
    updatedCount,
  };
}

export function makeRecurrenceTombstoneKey(
  sourceId: string,
  occurrenceKey: string
): string {
  return `${sourceId}::${occurrenceKey}`;
}

export function getDismissedRecurrenceKeys(): Set<string> {
  const raw = userStorage.getJSON<string[]>(STORAGE_BASE_RECURRENCE_DISMISSED, []);
  return new Set(Array.isArray(raw) ? raw : []);
}

export function markRecurrenceDismissed(
  sourceId?: string,
  occurrenceKey?: string
): void {
  if (!sourceId || !occurrenceKey) return;
  const existing = getDismissedRecurrenceKeys();
  const composite = makeRecurrenceTombstoneKey(sourceId, occurrenceKey);
  if (existing.has(composite)) return;
  existing.add(composite);
  // Keep latest 500 tombstones to avoid unbounded growth
  const pruned = Array.from(existing).slice(-500);
  userStorage.setJSON(STORAGE_BASE_RECURRENCE_DISMISSED, pruned);
  userStorage.markLocalModified();
}

function toYyyyMmDd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseAnchorDate(
  item: Pick<ExpenseItem, "expectedDate" | "date" | "createdAt">,
  fallbackMonthKey: string
): Date | null {
  const candidates = [item.expectedDate, item.date, item.createdAt];
  for (const raw of candidates) {
    const parsed = parseSafeLocalDate(raw);
    if (parsed) return parsed;
  }
  const monthInfo = parseMonthKeyToYearMonth(fallbackMonthKey);
  if (monthInfo) {
    return new Date(monthInfo.year, monthInfo.monthIndex, 1, 12, 0, 0, 0);
  }
  return null;
}

export function parseMonthKeyToYearMonth(
  monthKey?: string
): { year: number; monthIndex: number } | null {
  if (!monthKey) return null;
  const parts = monthKey.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const monthIndex = MONTHS_BG.indexOf(parts[0]);
  const year = parseInt(parts[1], 10);
  if (monthIndex === -1 || isNaN(year)) return null;
  return { year, monthIndex };
}

function formatMonthKeyFromDate(d: Date): string {
  return `${MONTHS_BG[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Steps from an anchor date cleanly using explicit schedule fields (dayOfMonth, monthOfYear, dayOfWeek)
 * without calendar drift (e.g. Jan 31 -> Feb 28 -> Mar 31, or 15 Jan -> 15 Apr -> 15 Jul -> 15 Oct).
 */
export function advanceOccurrenceDate(
  anchorDate: Date,
  anchorDay: number,
  frequency: Exclude<RepeatFrequency, "never">,
  stepIndex: number,
  schedule?: RecurrenceScheduleConfig
): Date {
  const baseYear = anchorDate.getFullYear();
  const baseMonth = anchorDate.getMonth();
  const baseDay = anchorDate.getDate();

  switch (frequency) {
    case "daily":
      return new Date(baseYear, baseMonth, baseDay + stepIndex, 12, 0, 0, 0);

    case "weekly":
    case "biweekly": {
      const intervalDays = frequency === "biweekly" ? 14 : 7;
      const targetDow =
        typeof schedule?.dayOfWeek === "number"
          ? clampDayOfWeek(schedule.dayOfWeek)
          : anchorDate.getDay();
      const rawDiff = (targetDow - anchorDate.getDay() + 7) % 7;
      const firstDeltaDays = rawDiff === 0 ? intervalDays : rawDiff;
      return new Date(
        baseYear,
        baseMonth,
        baseDay + firstDeltaDays + (stepIndex - 1) * intervalDays,
        12,
        0,
        0,
        0
      );
    }

    case "monthly":
    case "quarterly":
    case "semiannual": {
      const monthStep =
        frequency === "monthly" ? 1 : frequency === "quarterly" ? 3 : 6;
      const targetDay = clampDayOfMonth(schedule?.dayOfMonth ?? anchorDay);
      const totalMonths = baseYear * 12 + baseMonth + stepIndex * monthStep;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = ((totalMonths % 12) + 12) % 12;
      const maxDayInMonth = daysInMonth(targetYear, targetMonth);
      const clampedDay = Math.min(targetDay, maxDayInMonth);
      return new Date(targetYear, targetMonth, clampedDay, 12, 0, 0, 0);
    }

    case "yearly": {
      const targetMonth =
        typeof schedule?.monthOfYear === "number"
          ? clampMonthOfYear(schedule.monthOfYear)
          : baseMonth;
      const targetDay = clampDayOfMonth(schedule?.dayOfMonth ?? anchorDay);
      const candBaseDay = Math.min(targetDay, daysInMonth(baseYear, targetMonth));
      const occursLaterSameYear =
        targetMonth > baseMonth ||
        (targetMonth === baseMonth && candBaseDay > baseDay);
      const firstYear = occursLaterSameYear ? baseYear : baseYear + 1;
      const targetYear = firstYear + (stepIndex - 1);
      const maxDayInMonth = daysInMonth(targetYear, targetMonth);
      const clampedDay = Math.min(targetDay, maxDayInMonth);
      return new Date(targetYear, targetMonth, clampedDay, 12, 0, 0, 0);
    }
  }
}

export interface GenerateRecurringOptions {
  referenceDate?: Date;
  dismissedKeys?: Set<string>;
}

export interface GeneratedRecurringItemMeta {
  id: string;
  monthKey: string;
  bucket: "fixed" | "income";
  categoryName: string;
  amount: number;
  occurrenceKey: string;
  sourceId: string;
}

export interface GenerateRecurringResult {
  updatedMonthlyData: Record<string, MonthlyRecord>;
  generatedCount: number;
  generatedItems: GeneratedRecurringItemMeta[];
}

const MAX_OCCURRENCES_PER_SOURCE = 120;

export function makeRuleMonthYearKey(
  ruleId: string,
  year: number,
  monthIndex: number
): string {
  return `${ruleId}::${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function getItemRuleIds(
  item?: (Pick<ExpenseItem, "id" | "recurrenceSourceId"> & {
    recurringTemplateId?: string;
  }) | null
): string[] {
  if (!item) return [];
  const ids: string[] = [];
  if (item.recurrenceSourceId) ids.push(item.recurrenceSourceId);
  if (item.recurringTemplateId && item.recurringTemplateId !== item.recurrenceSourceId) {
    ids.push(item.recurringTemplateId);
  }
  if (ids.length === 0 && item.id) {
    ids.push(item.id);
  }
  return ids;
}

export function resolveItemOccurrenceYearMonth(
  item?: Pick<ExpenseItem, "recurrenceOccurrenceKey" | "expectedDate" | "date"> | null,
  fallbackMonthKey?: string
): { year: number; monthIndex: number } | null {
  if (item?.recurrenceOccurrenceKey) {
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(item.recurrenceOccurrenceKey.trim());
    if (match) {
      const y = Number(match[1]);
      const mIdx = Number(match[2]) - 1;
      if (Number.isInteger(y) && mIdx >= 0 && mIdx <= 11) {
        return { year: y, monthIndex: mIdx };
      }
    }
  }
  const parsedDate = parseSafeLocalDate(item?.expectedDate || item?.date);
  if (parsedDate) {
    return { year: parsedDate.getFullYear(), monthIndex: parsedDate.getMonth() };
  }
  return parseMonthKeyToYearMonth(fallbackMonthKey);
}

export function hasRuleOccurrenceInMonth(
  items:
    | Array<
        Pick<
          ExpenseItem,
          "id" | "recurrenceSourceId" | "recurrenceOccurrenceKey" | "expectedDate" | "date"
        > & { recurringTemplateId?: string }
      >
    | undefined,
  ruleId: string,
  year: number,
  monthIndex: number,
  monthKey?: string
): boolean {
  if (!ruleId || !Array.isArray(items) || items.length === 0) return false;
  const targetRuleMonthKey = makeRuleMonthYearKey(ruleId, year, monthIndex);
  const containerYm = monthKey ? parseMonthKeyToYearMonth(monthKey) : null;
  const containerMatches =
    Boolean(containerYm) &&
    makeRuleMonthYearKey(ruleId, containerYm!.year, containerYm!.monthIndex) ===
      targetRuleMonthKey;

  for (const item of items) {
    if (!item) continue;
    const ruleIds = getItemRuleIds(item);
    if (!ruleIds.includes(ruleId)) continue;
    if (containerMatches) return true;
    const itemYm = resolveItemOccurrenceYearMonth(item, monthKey);
    if (
      itemYm &&
      makeRuleMonthYearKey(ruleId, itemYm.year, itemYm.monthIndex) === targetRuleMonthKey
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Generates due recurring instances (ALWAYS with completed = false) across all months
 * strictly up to the real-world date cutoff derived from `referenceDate` (`new Date()`):
 * - Sub-monthly (`daily`, `weekly`, `biweekly`): up to end of real today.
 * - Monthly / quarterly / semiannual / yearly: up to end of the real current calendar month.
 * Never depends on UI-selected month navigation (`currentMonth` / `selectedMonth`).
 * Every recurring Expense generates into Fixed Expenses (`fixed_expenses`), and every generated
 * child sets `expectedDate: occKey` and preserves `repeat` + schedule fields alongside
 * `recurrenceSourceId` without spawning duplicate chains.
 * Enforces strict unique-key deduplication:
 * - Monthly / quarterly / semiannual / yearly: at most one occurrence per `ruleId + month + year`.
 * - Sub-monthly (`daily`, `weekly`, `biweekly`): at most one occurrence per `ruleId + YYYY-MM-DD`.
 */
export function generateDueRecurringInstances(
  monthlyData: Record<string, MonthlyRecord>,
  options: GenerateRecurringOptions = {}
): GenerateRecurringResult {
  if (!monthlyData || typeof monthlyData !== "object") {
    return { updatedMonthlyData: monthlyData, generatedCount: 0, generatedItems: [] };
  }

  const refDate = options.referenceDate ? new Date(options.referenceDate) : new Date();
  const endOfToday = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
    23,
    59,
    59,
    999
  );
  const dismissed = options.dismissedKeys ?? getDismissedRecurrenceKeys();

  // Track all existing occurrences across all records:
  // 1) exact date key (`ruleId::YYYY-MM-DD`) for sub-monthly & exact tombstone matching
  // 2) rule+month+year key (`ruleId::YYYY-MM`) to prevent >1 occurrence per rule/month/year
  const existingKeys = new Set<string>();
  const existingRuleMonthKeys = new Set<string>();
  const registerItemKey = (
    item?: (Pick<
      ExpenseItem,
      "id" | "recurrenceSourceId" | "recurrenceOccurrenceKey" | "expectedDate" | "date"
    > & { recurringTemplateId?: string }) | null,
    containerMonthKey?: string
  ) => {
    if (!item) return;
    const ruleIds = getItemRuleIds(item);
    if (ruleIds.length === 0) return;

    const itemYm = resolveItemOccurrenceYearMonth(item, containerMonthKey);
    const containerYm = containerMonthKey ? parseMonthKeyToYearMonth(containerMonthKey) : null;
    const parsedExactDate = parseSafeLocalDate(item.expectedDate || item.date);
    const exactDateStr = parsedExactDate ? toYyyyMmDd(parsedExactDate) : null;

    for (const ruleId of ruleIds) {
      if (item.recurrenceOccurrenceKey) {
        existingKeys.add(makeRecurrenceTombstoneKey(ruleId, item.recurrenceOccurrenceKey));
      }
      if (exactDateStr) {
        existingKeys.add(makeRecurrenceTombstoneKey(ruleId, exactDateStr));
      }
      if (itemYm) {
        existingRuleMonthKeys.add(makeRuleMonthYearKey(ruleId, itemYm.year, itemYm.monthIndex));
      }
      if (containerYm) {
        existingRuleMonthKeys.add(
          makeRuleMonthYearKey(ruleId, containerYm.year, containerYm.monthIndex)
        );
      }
    }
  };

  Object.entries(monthlyData).forEach(([monthKey, rec]) => {
    if (!rec) return;
    if (Array.isArray(rec.expenses?.fixed_expenses)) {
      rec.expenses.fixed_expenses.forEach((item) => registerItemKey(item, monthKey));
    }
    if (Array.isArray(rec.expenses?.additional_expenses)) {
      rec.expenses.additional_expenses.forEach((item) => registerItemKey(item, monthKey));
    }
    if (Array.isArray(rec.incomes)) {
      rec.incomes.forEach((item) => registerItemKey(item, monthKey));
    }
  });

  type SourceSpec = {
    sourceMonthKey: string;
    bucket: "fixed" | "income";
    item: ExpenseItem | IncomeItem;
    repeat: Exclude<RepeatFrequency, "never">;
  };

  const sources: SourceSpec[] = [];

  Object.entries(monthlyData).forEach(([monthKey, rec]) => {
    if (!rec) return;
    if (Array.isArray(rec.expenses?.fixed_expenses)) {
      rec.expenses.fixed_expenses.forEach((item) => {
        if (isRecurringScheduleRoot(item)) {
          sources.push({
            sourceMonthKey: monthKey,
            bucket: "fixed",
            item,
            repeat: normalizeRepeatValue(item.repeat) as Exclude<RepeatFrequency, "never">,
          });
        }
      });
    }
    if (Array.isArray(rec.expenses?.additional_expenses)) {
      rec.expenses.additional_expenses.forEach((item) => {
        if (isRecurringScheduleRoot(item)) {
          // Any repeating expense generates into Fixed Expenses
          sources.push({
            sourceMonthKey: monthKey,
            bucket: "fixed",
            item,
            repeat: normalizeRepeatValue(item.repeat) as Exclude<RepeatFrequency, "never">,
          });
        }
      });
    }
    if (Array.isArray(rec.incomes)) {
      rec.incomes.forEach((item) => {
        if (isRecurringScheduleRoot(item)) {
          sources.push({
            sourceMonthKey: monthKey,
            bucket: "income",
            item,
            repeat: normalizeRepeatValue(item.repeat) as Exclude<RepeatFrequency, "never">,
          });
        }
      });
    }
  });

  if (sources.length === 0) {
    return { updatedMonthlyData: monthlyData, generatedCount: 0, generatedItems: [] };
  }

  let updatedMonthlyData: Record<string, MonthlyRecord> | null = null;
  let generatedCount = 0;
  const generatedItems: GeneratedRecurringItemMeta[] = [];

  const ensureClonedRecord = (targetMonthKey: string): MonthlyRecord => {
    if (!updatedMonthlyData) {
      updatedMonthlyData = { ...monthlyData };
    }
    const existingRec = updatedMonthlyData[targetMonthKey];
    if (!existingRec) {
      const created = createEmptyMonthlyRecord(targetMonthKey);
      updatedMonthlyData[targetMonthKey] = created;
      return created;
    }
    if (existingRec === monthlyData[targetMonthKey]) {
      const cloned: MonthlyRecord = {
        ...existingRec,
        expenses: existingRec.expenses
          ? {
              ...existingRec.expenses,
              fixed_expenses: Array.isArray(existingRec.expenses.fixed_expenses)
                ? [...existingRec.expenses.fixed_expenses]
                : [],
              additional_expenses: Array.isArray(existingRec.expenses.additional_expenses)
                ? [...existingRec.expenses.additional_expenses]
                : [],
            }
          : {
              saved_em2_eur: 0,
              fixed_expenses: [],
              additional_expenses: [],
            },
        incomes: Array.isArray(existingRec.incomes) ? [...existingRec.incomes] : [],
      };
      updatedMonthlyData[targetMonthKey] = cloned;
      return cloned;
    }
    return existingRec;
  };

  for (const src of sources) {
    const anchorDate = parseAnchorDate(src.item, src.sourceMonthKey);
    if (!anchorDate) continue;

    const schedule = getItemRecurrenceSchedule(
      { ...src.item, repeat: src.repeat },
      src.sourceMonthKey
    );
    const anchorDay = schedule.dayOfMonth ?? anchorDate.getDate();

    const isSubMonthly =
      src.repeat === "daily" || src.repeat === "weekly" || src.repeat === "biweekly";
    const endOfCurrentCalendarMonth = new Date(
      refDate.getFullYear(),
      refDate.getMonth() + 1,
      0,
      23,
      59,
      59,
      999
    );

    const cutoff = isSubMonthly ? endOfToday : endOfCurrentCalendarMonth;

    for (let step = 1; step <= MAX_OCCURRENCES_PER_SOURCE; step++) {
      const occDate = advanceOccurrenceDate(
        anchorDate,
        anchorDay,
        src.repeat,
        step,
        schedule
      );
      if (occDate.getTime() > cutoff.getTime()) {
        break;
      }

      const targetMonthKey = formatMonthKeyFromDate(occDate);
      const occKey = toYyyyMmDd(occDate);
      if (
        src.item.recurrenceSupersededFromDate &&
        occKey >= src.item.recurrenceSupersededFromDate
      ) {
        break;
      }
      const compositeKey = makeRecurrenceTombstoneKey(src.item.id, occKey);
      const ruleMonthKey = makeRuleMonthYearKey(
        src.item.id,
        occDate.getFullYear(),
        occDate.getMonth()
      );

      if (existingKeys.has(compositeKey) || dismissed.has(compositeKey)) {
        continue;
      }

      if (!isSubMonthly && existingRuleMonthKeys.has(ruleMonthKey)) {
        continue;
      }

      const targetRecord = ensureClonedRecord(targetMonthKey);

      if (
        !isSubMonthly &&
        ((src.bucket === "fixed" &&
          hasRuleOccurrenceInMonth(
            targetRecord.expenses?.fixed_expenses,
            src.item.id,
            occDate.getFullYear(),
            occDate.getMonth(),
            targetMonthKey
          )) ||
          (src.bucket === "income" &&
            hasRuleOccurrenceInMonth(
              targetRecord.incomes,
              src.item.id,
              occDate.getFullYear(),
              occDate.getMonth(),
              targetMonthKey
            )))
      ) {
        existingRuleMonthKeys.add(ruleMonthKey);
        continue;
      }

      const occIso = occDate.toISOString();
      const occTs = occDate.getTime();
      const newIdPrefix = src.bucket === "fixed" ? "fix_rec" : "inc_rec";
      const safeKey = occKey.replace(/-/g, "");
      const generatedId = `${newIdPrefix}_${src.item.id}_${safeKey}_${Math.random()
        .toString(36)
        .substring(2, 6)}`;

      const baseGenerated: ExpenseItem = {
        ...src.item,
        id: generatedId,
        date: occIso,
        expectedDate: occKey,
        createdAt: new Date().toISOString(),
        timestamp: occTs,
        completed: false,
        status: "planned",
        completedAt: undefined,
        repeat: src.repeat,
        isRecurring: true,
        recurrenceSourceId: src.item.id,
        recurrenceOccurrenceKey: occKey,
        ...(typeof schedule.dayOfMonth === "number"
          ? { recurrenceDayOfMonth: schedule.dayOfMonth }
          : {}),
        ...(typeof schedule.monthOfYear === "number"
          ? { recurrenceMonthOfYear: schedule.monthOfYear }
          : {}),
        ...(typeof schedule.dayOfWeek === "number"
          ? { recurrenceDayOfWeek: schedule.dayOfWeek }
          : {}),
        sourceMonth: targetMonthKey,
        isFixedItem: true,
      };

      if (src.bucket === "fixed") {
        if (!targetRecord.expenses) {
          targetRecord.expenses = {
            saved_em2_eur: 0,
            fixed_expenses: [],
            additional_expenses: [],
          };
        }
        targetRecord.expenses.fixed_expenses.push(baseGenerated);
      } else {
        const incItem: IncomeItem = {
          ...(baseGenerated as IncomeItem),
          type: (src.item as IncomeItem).type || "income",
          isFixedItem: true,
        };
        if (!Array.isArray(targetRecord.incomes)) {
          targetRecord.incomes = [];
        }
        targetRecord.incomes.push(incItem);
      }

      existingKeys.add(compositeKey);
      existingRuleMonthKeys.add(ruleMonthKey);
      generatedCount += 1;
      generatedItems.push({
        id: generatedId,
        monthKey: targetMonthKey,
        bucket: src.bucket,
        categoryName: src.item.categoryName,
        amount: Number(src.item.amount) || 0,
        occurrenceKey: occKey,
        sourceId: src.item.id,
      });
    }
  }

  return {
    updatedMonthlyData: updatedMonthlyData ?? monthlyData,
    generatedCount,
    generatedItems,
  };
}
