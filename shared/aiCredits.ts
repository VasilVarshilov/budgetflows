export const DAILY_AI_CREDIT_EARN_RATE = 2;

export interface AccumulatingAiCreditCalculation {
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

export function formatAiUtcDayKey(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return d.toISOString().slice(0, 10);
}

export function formatAiUtcMonthKey(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return d.toISOString().slice(0, 7);
}

export function getAiUtcDaysInMonth(input: Date | string = new Date()): number {
  const d = parseValidDate(input, new Date());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function getNextAiUtcMidnightIso(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
  ).toISOString();
}

export function getNextAiUtcMonthResetIso(input: Date | string = new Date()): string {
  const d = parseValidDate(input, new Date());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0)).toISOString();
}

export function computeAccumulatingAiCredits(params: {
  registeredAt?: Date | string | null;
  now?: Date | string | null;
  usedThisMonth?: number | null;
  dailyRate?: number | null;
}): AccumulatingAiCreditCalculation {
  const nowDate = parseValidDate(params.now, new Date());
  const regDate = parseValidDate(params.registeredAt, nowDate);
  const dailyCreditRate =
    typeof params.dailyRate === "number" && Number.isFinite(params.dailyRate) && params.dailyRate >= 1
      ? Math.floor(params.dailyRate)
      : DAILY_AI_CREDIT_EARN_RATE;

  const utcDayKey = formatAiUtcDayKey(nowDate);
  const utcMonthKey = formatAiUtcMonthKey(nowDate);
  const registrationUtcDate = formatAiUtcDayKey(regDate);
  const daysInMonth = getAiUtcDaysInMonth(nowDate);
  const monthlyMaxCredits = daysInMonth * dailyCreditRate;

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

  const earnedCredits = Math.min(
    monthlyMaxCredits,
    Math.max(0, eligibleDays * dailyCreditRate)
  );
  const usedCredits =
    typeof params.usedThisMonth === "number" && Number.isFinite(params.usedThisMonth)
      ? Math.max(0, Math.floor(params.usedThisMonth))
      : 0;
  const availableCredits = Math.max(0, earnedCredits - usedCredits);

  return {
    creditModel: "accumulating_daily_utc",
    dailyCreditRate,
    utcDayKey,
    utcMonthKey,
    registrationUtcDate,
    eligibleStartUtcDate,
    daysInMonth,
    eligibleDays,
    earnedCredits,
    usedCredits,
    availableCredits,
    monthlyMaxCredits,
    nextCreditAt: getNextAiUtcMidnightIso(nowDate),
    monthlyResetAt: getNextAiUtcMonthResetIso(nowDate),
  };
}
