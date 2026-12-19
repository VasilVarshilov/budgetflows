export interface OcrNextAvailabilityInput {
  nextCreditAt?: string | null;
  monthlyResetAt?: string | null;
  usedCredits?: number | null;
  monthlyMaxCredits?: number | null;
  locale: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  now?: Date;
}

function parseIsoDate(iso: string | null | undefined): Date | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function toUtcDayStartMs(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function resolveAuthoritativeTimestamp({
  nextCreditAt,
  monthlyResetAt,
  usedCredits,
  monthlyMaxCredits,
}: Pick<
  OcrNextAvailabilityInput,
  "nextCreditAt" | "monthlyResetAt" | "usedCredits" | "monthlyMaxCredits"
>): Date | null {
  const nextDate = parseIsoDate(nextCreditAt);
  const resetDate = parseIsoDate(monthlyResetAt);

  const monthlyPeriodEnded =
    typeof monthlyMaxCredits === "number" &&
    monthlyMaxCredits > 0 &&
    typeof usedCredits === "number" &&
    usedCredits >= monthlyMaxCredits;

  let authoritativeDate: Date | null = nextDate;
  if (
    monthlyPeriodEnded &&
    resetDate &&
    (!nextDate || resetDate.getTime() > nextDate.getTime())
  ) {
    authoritativeDate = resetDate;
  } else if (!authoritativeDate && resetDate) {
    authoritativeDate = resetDate;
  }

  return authoritativeDate;
}

/**
 * Formats the authoritative next-credit availability date from Supabase/server timestamps
 * in UTC using the active locale. Never guesses or hardcodes tomorrow when missing.
 */
export function resolveAuthoritativeOcrAvailabilityDate({
  nextCreditAt,
  monthlyResetAt,
  usedCredits,
  monthlyMaxCredits,
  locale,
}: Omit<OcrNextAvailabilityInput, "t" | "now">): string | null {
  const authoritativeDate = resolveAuthoritativeTimestamp({
    nextCreditAt,
    monthlyResetAt,
    usedCredits,
    monthlyMaxCredits,
  });
  if (!authoritativeDate) return null;

  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(authoritativeDate);
}

/**
 * Resolves the exhausted-credits message strictly from authoritative server timestamps:
 * - If the next credit becomes available tomorrow (UTC), displays the localized "tomorrow" copy.
 * - If the monthly period ended or the server reports a different availability date, formats and displays that exact date.
 */
export function resolveOcrNextAvailabilityMessage({
  nextCreditAt,
  monthlyResetAt,
  usedCredits,
  monthlyMaxCredits,
  locale,
  t,
  now = new Date(),
}: OcrNextAvailabilityInput): string {
  const authoritativeDate = resolveAuthoritativeTimestamp({
    nextCreditAt,
    monthlyResetAt,
    usedCredits,
    monthlyMaxCredits,
  });

  if (!authoritativeDate) {
    return t("ocr.noCreditsRemainingErr");
  }

  const todayUtcMs = toUtcDayStartMs(now);
  const tomorrowUtcMs = todayUtcMs + 86_400_000;
  const targetUtcMs = toUtcDayStartMs(authoritativeDate);

  if (targetUtcMs === tomorrowUtcMs) {
    return t("ocr.noCreditsRemainingErr");
  }

  const formattedDate = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(authoritativeDate);

  return t("ocr.noCreditsRemainingOnDateErr", { date: formattedDate });
}

/**
 * Resolves the exhausted AI credits message strictly from authoritative server timestamps:
 * - If the next AI credits become available tomorrow (UTC), displays the localized "tomorrow" copy.
 * - If the monthly period ended or the server reports a different availability date, formats and displays that exact date.
 */
export function resolveAiNextAvailabilityMessage({
  nextCreditAt,
  monthlyResetAt,
  usedCredits,
  monthlyMaxCredits,
  locale,
  t,
  now = new Date(),
}: OcrNextAvailabilityInput): string {
  const nextDate = parseIsoDate(nextCreditAt);
  const resetDate = parseIsoDate(monthlyResetAt);

  const monthlyPeriodEnded =
    typeof monthlyMaxCredits === "number" &&
    monthlyMaxCredits > 0 &&
    typeof usedCredits === "number" &&
    usedCredits >= monthlyMaxCredits;

  let authoritativeDate: Date | null = nextDate;
  if (
    monthlyPeriodEnded &&
    resetDate &&
    (!nextDate || resetDate.getTime() > nextDate.getTime())
  ) {
    authoritativeDate = resetDate;
  } else if (!authoritativeDate && resetDate) {
    authoritativeDate = resetDate;
  }

  if (!authoritativeDate) {
    return t("ai.credits.noCreditsRemainingErr");
  }

  const todayUtcMs = toUtcDayStartMs(now);
  const tomorrowUtcMs = todayUtcMs + 86_400_000;
  const targetUtcMs = toUtcDayStartMs(authoritativeDate);

  if (targetUtcMs === tomorrowUtcMs) {
    return t("ai.credits.noCreditsRemainingErr");
  }

  const formattedDate = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(authoritativeDate);

  return t("ai.credits.noCreditsRemainingOnDateErr", { date: formattedDate });
}
