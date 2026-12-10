import { MONTHS_BG } from "./comparisonStorage";
import { parseMonthKeyToYearMonth } from "./recurrenceEngine";
import { userStorage } from "./userStorage";

export interface StoredTabMonthState {
  selectedMonth: number; // 1..12
  selectedYear: number;
  lastViewedMonth: string; // "YYYY-MM"
}

export interface TabMonthResolution {
  monthKey: string;
  rolledOver: boolean;
  state: StoredTabMonthState;
}

export function formatYearMonthTag(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatMonthKeyFromYearMonth(month: number, year: number): string {
  const safeIndex = Math.max(0, Math.min(11, Math.trunc(month) - 1));
  return `${MONTHS_BG[safeIndex]} ${year}`;
}

export function getCurrentCalendarMonthKey(now: Date = new Date()): string {
  return `${MONTHS_BG[now.getMonth()]} ${now.getFullYear()}`;
}

function parseStoredTabMonthState(raw: string | null): StoredTabMonthState | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("{")) return null;

  try {
    const parsed = JSON.parse(trimmed) as Partial<StoredTabMonthState>;
    const selectedMonth = Number(parsed?.selectedMonth);
    const selectedYear = Number(parsed?.selectedYear);
    const lastViewedMonth =
      typeof parsed?.lastViewedMonth === "string" ? parsed.lastViewedMonth.trim() : "";

    if (
      Number.isInteger(selectedMonth) &&
      selectedMonth >= 1 &&
      selectedMonth <= 12 &&
      Number.isInteger(selectedYear) &&
      selectedYear >= 1900 &&
      selectedYear <= 2200 &&
      /^\d{4}-\d{2}$/.test(lastViewedMonth)
    ) {
      return { selectedMonth, selectedYear, lastViewedMonth };
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Resolves the stored month selection for Expenses or Income tabs.
 * Stores `selectedMonth`, `selectedYear`, and `lastViewedMonth` ("YYYY-MM").
 * Whenever `currentMonth !== lastViewedMonth` (month rollover), automatically resets
 * the default selection back to the current calendar month.
 */
export function resolveStoredTabMonth(
  baseKey: string,
  specificUid?: string,
  now: Date = new Date()
): TabMonthResolution {
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const currentYearMonth = formatYearMonthTag(now);
  const currentMonthKey = getCurrentCalendarMonthKey(now);

  const raw = userStorage.getItem(baseKey, specificUid);
  const structured = parseStoredTabMonthState(raw);

  if (structured) {
    if (structured.lastViewedMonth !== currentYearMonth) {
      const resetState: StoredTabMonthState = {
        selectedMonth: currentMonth,
        selectedYear: currentYear,
        lastViewedMonth: currentYearMonth,
      };
      userStorage.setJSON(baseKey, resetState, specificUid);
      return {
        monthKey: currentMonthKey,
        rolledOver: true,
        state: resetState,
      };
    }

    return {
      monthKey: formatMonthKeyFromYearMonth(structured.selectedMonth, structured.selectedYear),
      rolledOver: false,
      state: structured,
    };
  }

  // Backward compatibility: migrate legacy plain-string values (e.g. "Ноември 2026")
  // that lacked `lastViewedMonth`. If the stored month differs from current month, roll over.
  if (raw) {
    const legacyParsed = parseMonthKeyToYearMonth(raw);
    if (legacyParsed) {
      const isCurrentMonth =
        legacyParsed.year === currentYear && legacyParsed.monthIndex + 1 === currentMonth;
      const migratedState: StoredTabMonthState = {
        selectedMonth: currentMonth,
        selectedYear: currentYear,
        lastViewedMonth: currentYearMonth,
      };
      userStorage.setJSON(baseKey, migratedState, specificUid);
      return {
        monthKey: currentMonthKey,
        rolledOver: !isCurrentMonth,
        state: migratedState,
      };
    }
  }

  const initialState: StoredTabMonthState = {
    selectedMonth: currentMonth,
    selectedYear: currentYear,
    lastViewedMonth: currentYearMonth,
  };
  userStorage.setJSON(baseKey, initialState, specificUid);
  return {
    monthKey: currentMonthKey,
    rolledOver: false,
    state: initialState,
  };
}

/**
 * Persists user-selected month/year together with `lastViewedMonth` (actual current month),
 * preserving manual navigation within the active month while rolling over on the next month.
 */
export function saveSelectedTabMonth(
  baseKey: string,
  monthKey: string,
  specificUid?: string,
  now: Date = new Date()
): StoredTabMonthState {
  const parsed = parseMonthKeyToYearMonth(monthKey);
  const selectedMonth = parsed ? parsed.monthIndex + 1 : now.getMonth() + 1;
  const selectedYear = parsed ? parsed.year : now.getFullYear();
  const state: StoredTabMonthState = {
    selectedMonth,
    selectedYear,
    lastViewedMonth: formatYearMonthTag(now),
  };
  userStorage.setJSON(baseKey, state, specificUid);
  userStorage.markLocalModified(specificUid);
  return state;
}
