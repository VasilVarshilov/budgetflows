export const DAILY_OCR_CREDIT_EARN_RATE = 1;

export interface AccumulatingOcrCreditCalculation {
  creditModel: "accumulating_daily_utc";
  dailyCreditRate: number;
  utcDayKey: string;
  utcMonthKey: string;
  registrationUtcDate: string;
  eligibleStartUtcDate: string;
  daysInMonth: number;
  eligibleDays: number;
  earnedCredits: number;
  usedCredits: number;
  availableCredits: number;
  monthlyMaxCredits: number;
  nextCreditAt: string;
  monthlyResetAt: string;
}

function parseValidDate(input: Date | string | null | undefined, fallback: Date): Date {
  if (input instanceof Date) {
    return Number.isFinite(input.getTime()) ? input : fallback;
  }
  if (typeof input === "string" && input.trim()) {
    const parsed = new Date(input.trim());
    if (Number.isFinite(parsed.getTime())) {
      return parsed;
    }
  }
  return fallback;
}

function toUtcDayStartMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function formatUtcDayKey(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return d.toISOString().slice(0, 10);
}

export function formatUtcMonthKey(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return d.toISOString().slice(0, 7);
}

export function getUtcDaysInMonth(input: Date | string = new Date()): number {
  const d = parseValidDate(input, new Date());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function getNextUtcMidnightIso(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
  ).toISOString();
}

export function getNextUtcMonthResetIso(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0)).toISOString();
}

export function computeAccumulatingOcrCredits(params: {
  registeredAt?: Date | string | null;
  now?: Date | string | null;
  usedThisMonth?: number | null;
}): AccumulatingOcrCreditCalculation {
  const nowDate = parseValidDate(params.now, new Date());
  const regDate = parseValidDate(params.registeredAt, nowDate);

  const utcDayKey = formatUtcDayKey(nowDate);
  const utcMonthKey = formatUtcMonthKey(nowDate);
  const registrationUtcDate = formatUtcDayKey(regDate);
  const daysInMonth = getUtcDaysInMonth(nowDate);

  const todayMs = toUtcDayStartMs(nowDate);
  const monthStartMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1);
  const regDayMs = toUtcDayStartMs(regDate);
  const eligibleStartMs = Math.max(monthStartMs, regDayMs);
  const eligibleStartUtcDate = new Date(eligibleStartMs).toISOString().slice(0, 10);

  let eligibleDays = 0;
  if (todayMs >= eligibleStartMs) {
    const dayDiff = Math.floor((todayMs - eligibleStartMs) / 86_400_000);
    eligibleDays = Math.min(daysInMonth, dayDiff + 1);
  }

  const earnedCredits = Math.min(daysInMonth, Math.max(0, eligibleDays * DAILY_OCR_CREDIT_EARN_RATE));
  const usedCredits =
    typeof params.usedThisMonth === "number" && Number.isFinite(params.usedThisMonth)
      ? Math.max(0, Math.floor(params.usedThisMonth))
      : 0;
  const availableCredits = Math.max(0, earnedCredits - usedCredits);

  return {
    creditModel: "accumulating_daily_utc",
    dailyCreditRate: DAILY_OCR_CREDIT_EARN_RATE,
    utcDayKey,
    utcMonthKey,
    registrationUtcDate,
    eligibleStartUtcDate,
    daysInMonth,
    eligibleDays,
    earnedCredits,
    usedCredits,
    availableCredits,
    monthlyMaxCredits: daysInMonth,
    nextCreditAt: getNextUtcMidnightIso(nowDate),
    monthlyResetAt: getNextUtcMonthResetIso(nowDate),
  };
}
