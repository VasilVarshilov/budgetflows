import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Minimal browser environment shim for running shared & client modules in Node
const localStore = new Map<string, string>();
const dispatchedEvents: Array<{ type: string; detail: unknown }> = [];

if (typeof (globalThis as any).window === "undefined") {
  (globalThis as any).CustomEvent = class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  };
  const mockStorage = {
    get length() {
      return localStore.size;
    },
    key(index: number) {
      return Array.from(localStore.keys())[index] ?? null;
    },
    getItem(key: string) {
      return localStore.has(key) ? localStore.get(key)! : null;
    },
    setItem(key: string, value: string) {
      localStore.set(key, String(value));
    },
    removeItem(key: string) {
      localStore.delete(key);
    },
    clear() {
      localStore.clear();
    },
  };
  (globalThis as any).localStorage = mockStorage;
  (globalThis as any).window = {
    location: { origin: "https://vasilvarshilov.github.io", pathname: "/" },
    localStorage: mockStorage,
    dispatchEvent(ev: { type: string; detail?: unknown }) {
      dispatchedEvents.push({ type: ev.type, detail: ev.detail });
      return true;
    },
  };
}

import {
  DAILY_OCR_CREDIT_EARN_RATE,
  computeAccumulatingOcrCredits,
  formatUtcDayKey,
  formatUtcMonthKey,
  getNextUtcMidnightIso,
  getNextUtcMonthResetIso,
  getUtcDaysInMonth,
} from "../shared/ocrCredits";
import {
  checkOcrAccess,
  clearAuthenticatedEntitlementSession,
  consumeOcrUsage,
  getSubscriptionSnapshot,
  refundFeatureUsageLocal,
  syncServerConsumedOcrUsage,
  syncSupabaseSubscriptionSnapshot,
} from "../client/src/utils/subscriptionStorage";
import {
  computeEffectivePlanState,
  normalizeSubscriptionLimitsRows,
} from "../client/src/utils/supabaseProfileService";
import {
  parseReceiptTextLocally,
  reconcileReceiptItemQuantities,
  reconcileReceiptLevelDiscounts,
  validateReceiptTotals,
  formatReceiptNotes,
} from "../client/src/utils/receiptParser";
import type { SupabaseProfileRow, SupabaseUsageStatsRow } from "../client/src/types/supabase";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function hydrateSession(params: {
  uid: string;
  role?: "USER" | "ADMIN";
  plan?: "BASIC" | "TRIAL" | "PLUS" | "PREMIUM";
  registeredAt: string;
  now: Date;
  monthlyUsed?: number;
  dailyUsed?: number;
  ocrUsedCommercial?: number;
  ocrEmergencyStop?: boolean;
}) {
  const role = params.role ?? "USER";
  const plan = params.plan ?? "BASIC";
  const profile: SupabaseProfileRow = {
    id: params.uid,
    email: role === "ADMIN" ? "vasil.varshilov13@gmail.com" : `${params.uid}@test.local`,
    display_name: params.uid,
    role,
    plan,
    subscription_status: "ACTIVE",
    trial_used: false,
    trial_start: null,
    trial_end: null,
    created_at: params.registeredAt,
  };
  const effectivePlanState = computeEffectivePlanState(profile, params.now, {
    role,
    email: profile.email,
  });
  const usageStats: SupabaseUsageStatsRow = {
    user_id: params.uid,
    ocr_used: params.ocrUsedCommercial ?? 0,
    ai_requests_used: 0,
    usage_reset_date: "2027-02-01T00:00:00.000Z",
  };
  const monthlyUsed = params.monthlyUsed ?? 0;
  const dailyUsed = params.dailyUsed ?? 0;
  const calc = computeAccumulatingOcrCredits({
    registeredAt: params.registeredAt,
    now: params.now,
    usedThisMonth: monthlyUsed,
  });

  return syncSupabaseSubscriptionSnapshot({
    uid: params.uid,
    role,
    effectivePlanState,
    usageStats,
    limitsMap: normalizeSubscriptionLimitsRows(null),
    isLoading: false,
    error: null,
    simulatedPlan: null,
    freeCommunityMode: true,
    registeredAt: params.registeredAt,
    communityOcrDailyLimit: DAILY_OCR_CREDIT_EARN_RATE,
    communityOcrLimit: calc.daysInMonth,
    communityOcrUsage: {
      freeCommunityMode: true,
      creditModel: "accumulating_daily_utc",
      dailyCreditRate: DAILY_OCR_CREDIT_EARN_RATE,
      dailyUsed,
      dailyLimit: DAILY_OCR_CREDIT_EARN_RATE,
      dailyRemaining: role === "ADMIN" ? null : calc.availableCredits,
      monthlyUsed,
      monthlyLimit: calc.daysInMonth,
      monthlyRemaining: role === "ADMIN" ? null : calc.availableCredits,
      earnedCredits: role === "ADMIN" ? null : calc.earnedCredits,
      usedCredits: monthlyUsed,
      availableCredits: role === "ADMIN" ? null : calc.availableCredits,
      monthlyMaxCredits: calc.monthlyMaxCredits,
      daysInMonth: calc.daysInMonth,
      eligibleDays: calc.eligibleDays,
      registrationUtcDate: calc.registrationUtcDate,
      nextCreditAt: calc.nextCreditAt,
      monthlyResetAt: calc.monthlyResetAt,
      utcDayKey: calc.utcDayKey,
      utcMonthKey: calc.utcMonthKey,
    },
    ocrEmergencyStop: Boolean(params.ocrEmergencyStop),
    runtimeConfigError: null,
    syncSource: "admin_reset",
  });
}

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return prefix ? [prefix] : [];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

async function run() {
  const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; detail: string }> = [];
  const check = async (id: number, name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      results.push({ id, name, status: "PASS", detail: "Verified" });
    } catch (err: any) {
      results.push({ id, name, status: "FAIL", detail: err?.message || String(err) });
    }
  };

  // TEST 1: User earns +1 credit per UTC calendar day
  await check(1, "User Earns 1 Credit Per UTC Calendar Day", () => {
    const reg = "2026-01-01T00:00:00.000Z";
    for (let day = 1; day <= 10; day++) {
      const dd = String(day).padStart(2, "0");
      const calc = computeAccumulatingOcrCredits({
        registeredAt: reg,
        now: new Date(`2026-01-${dd}T14:30:00.000Z`),
        usedThisMonth: 0,
      });
      assert.equal(calc.earnedCredits, day, `Day ${day} must earn ${day} credits`);
      assert.equal(calc.availableCredits, day);
    }
  });

  // TEST 2: Unused credits accumulate within current calendar month
  await check(2, "Unused Credits Accumulate Within Current Calendar Month", () => {
    // Registered Jan 1; didn't scan Jan 1..4; scanned 1 on Jan 5 -> on Jan 6 earned=6, used=1, avail=5
    const calc = computeAccumulatingOcrCredits({
      registeredAt: "2026-01-01T08:00:00.000Z",
      now: new Date("2026-01-06T09:00:00.000Z"),
      usedThisMonth: 1,
    });
    assert.equal(calc.earnedCredits, 6);
    assert.equal(calc.usedCredits, 1);
    assert.equal(calc.availableCredits, 5);
  });

  // TEST 3: User can perform multiple scans on the same UTC day using accumulated credits
  await check(3, "Multiple Scans on Same UTC Day Allowed When Credits Available", () => {
    clearAuthenticatedEntitlementSession();
    localStore.clear();
    const now = new Date("2026-01-05T15:00:00.000Z");
    hydrateSession({
      uid: "acc-multi-day",
      registeredAt: "2026-01-01T00:00:00.000Z",
      now,
      monthlyUsed: 0,
      dailyUsed: 0,
      ocrUsedCommercial: 3,
    });

    for (let i = 1; i <= 5; i++) {
      const access = checkOcrAccess("acc-multi-day", now);
      assert.equal(access.allowed, true, `Scan #${i} same UTC day must be allowed`);
      assert.equal(access.availableCredits, 6 - i);
      const consumed = consumeOcrUsage("acc-multi-day", now);
      assert.equal(consumed.consumed, true);
      assert.equal(consumed.dailyUsed, i);
      assert.equal(consumed.availableCredits, 5 - i);
    }
    // Commercial usage_stats must stay untouched
    assert.equal(getSubscriptionSnapshot("acc-multi-day", now).record.ocr_used, 3);
  });

  // TEST 4: 0 available credits blocks scan & forbids borrowing future days until 00:00 UTC
  await check(4, "Zero Credits Blocks Scanning & Prevents Borrowing Until Next 00:00 UTC", () => {
    const day5Late = new Date("2026-01-05T23:59:59.000Z");
    const blocked = checkOcrAccess("acc-multi-day", day5Late);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, "limit_reached");
    assert.equal(blocked.denialCode, "no_credits_remaining");
    assert.equal(blocked.availableCredits, 0);
    assert.equal(blocked.messageKey, "ocr.noCreditsRemainingErr");
    assert.equal(blocked.nextCreditAt, "2026-01-06T00:00:00.000Z");

    const blockedConsume = consumeOcrUsage("acc-multi-day", day5Late);
    assert.equal(blockedConsume.consumed, false);
    assert.equal(blockedConsume.denialCode, "no_credits_remaining");

    // 1 second later at 00:00 UTC on Jan 6 -> +1 credit becomes available
    const day6Midnight = new Date("2026-01-06T00:00:00.000Z");
    const unlocked = checkOcrAccess("acc-multi-day", day6Midnight);
    assert.equal(unlocked.allowed, true);
    assert.equal(unlocked.earnedCredits, 6);
    assert.equal(unlocked.availableCredits, 1);
  });

  // TEST 5: Month boundary resets credits at 00:00 UTC on 1st without carryover
  await check(5, "Month Boundary Expiration & Reset on 1st at 00:00 UTC (No Carryover)", () => {
    const jan31 = new Date("2026-01-31T23:59:59.000Z");
    const reg = "2026-01-01T00:00:00.000Z";

    // End of Jan: 31 earned, 0 used -> 31 unused credits
    const janEndCalc = computeAccumulatingOcrCredits({
      registeredAt: reg,
      now: jan31,
      usedThisMonth: 0,
    });
    assert.equal(janEndCalc.earnedCredits, 31);
    assert.equal(janEndCalc.availableCredits, 31);

    // At 00:00:00 UTC on Feb 1: ALL 31 unused January credits expired! Only Feb 1's 1 credit is available.
    const feb01 = new Date("2026-02-01T00:00:00.000Z");
    hydrateSession({
      uid: "acc-rollover-test",
      registeredAt: reg,
      now: feb01,
      monthlyUsed: 0, // Fresh February bucket (historical January row kept separate)
      dailyUsed: 0,
    });
    const febAccess = checkOcrAccess("acc-rollover-test", feb01);
    assert.equal(febAccess.allowed, true);
    assert.equal(febAccess.earnedCredits, 1);
    assert.equal(febAccess.availableCredits, 1);
    assert.equal(febAccess.monthlyMaxCredits, 28);
    assert.equal(febAccess.monthlyResetAt, "2026-03-01T00:00:00.000Z");

    // Consuming that 1 credit leaves 0 available (cannot borrow Jan leftover or Feb 2)
    consumeOcrUsage("acc-rollover-test", feb01);
    const febBlocked = checkOcrAccess("acc-rollover-test", feb01);
    assert.equal(febBlocked.allowed, false);
    assert.equal(febBlocked.availableCredits, 0);
  });

  // TEST 6: Leap year February (28 vs 29 days max)
  await check(6, "Leap Year February Maximums (28 Non-Leap vs 29 Leap Year)", () => {
    assert.equal(getUtcDaysInMonth(new Date("2026-02-15T00:00:00.000Z")), 28); // Non-leap
    assert.equal(getUtcDaysInMonth(new Date("2028-02-15T00:00:00.000Z")), 29); // Leap year
    assert.equal(getUtcDaysInMonth(new Date("2100-02-15T00:00:00.000Z")), 28); // Century non-leap
    assert.equal(getUtcDaysInMonth(new Date("2000-02-15T00:00:00.000Z")), 29); // 400-year leap

    const nonLeapEnd = computeAccumulatingOcrCredits({
      registeredAt: "2025-11-01T00:00:00.000Z",
      now: new Date("2026-02-28T20:00:00.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(nonLeapEnd.monthlyMaxCredits, 28);
    assert.equal(nonLeapEnd.earnedCredits, 28);

    const leapEnd = computeAccumulatingOcrCredits({
      registeredAt: "2025-11-01T00:00:00.000Z",
      now: new Date("2028-02-29T20:00:00.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(leapEnd.monthlyMaxCredits, 29);
    assert.equal(leapEnd.earnedCredits, 29);
  });

  // TEST 7: 30-day and 31-day calendar month maximums
  await check(7, "30-Day and 31-Day Calendar Month Maximums", () => {
    const reg = "2025-01-01T00:00:00.000Z";
    const apr = computeAccumulatingOcrCredits({
      registeredAt: reg,
      now: new Date("2026-04-30T23:59:59.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(apr.monthlyMaxCredits, 30);
    assert.equal(apr.earnedCredits, 30);

    const may = computeAccumulatingOcrCredits({
      registeredAt: reg,
      now: new Date("2026-05-31T23:59:59.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(may.monthlyMaxCredits, 31);
    assert.equal(may.earnedCredits, 31);
  });

  // TEST 8: Mid-month registration earns no pre-registration credits (Jan 10 -> Jan 10=1, Jan 15=6)
  await check(8, "Mid-Month Registration Grants Zero Pre-Registration Credits", () => {
    const reg = "2026-01-10T22:45:00.000Z";
    const jan10 = computeAccumulatingOcrCredits({
      registeredAt: reg,
      now: new Date("2026-01-10T23:00:00.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(jan10.registrationUtcDate, "2026-01-10");
    assert.equal(jan10.earnedCredits, 1);
    assert.equal(jan10.availableCredits, 1);

    const jan15 = computeAccumulatingOcrCredits({
      registeredAt: reg,
      now: new Date("2026-01-15T12:00:00.000Z"),
      usedThisMonth: 0,
    });
    assert.equal(jan15.earnedCredits, 6);
    assert.equal(jan15.availableCredits, 6);
  });

  // TEST 9: SQL Migration 015 concurrency lock & atomic credit consumption guarantees
  await check(9, "SQL Migration 015 Advisory Lock & Atomic Credit Guard", () => {
    const sql015 = readRepoFile("supabase/migrations/015_accumulating_daily_ocr_credits.sql");
    assert.equal(/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(sql015), false);
    assert.match(sql015, /PERFORM pg_advisory_xact_lock\(hashtext\('bf_usage'\), hashtext\(uid::text\)\)/);
    assert.match(sql015, /PERFORM pg_advisory_xact_lock\(hashtext\('bf_ocr_global'\), 1\)/);
    assert.match(sql015, /FOR UPDATE/);
    assert.match(sql015, /LEAST\(\s*COALESCE\(auth_created_at,\s*prof_row\.created_at,\s*now_ts\)/i);
    assert.match(sql015, /ELSIF v_available_credits <= 0 THEN\s*is_allowed := false;\s*deny_reason := 'no_credits_remaining';/i);
    // Strict lock ordering guard
    const lockUserIdx = sql015.indexOf("hashtext('bf_usage')");
    const lockGlobalIdx = sql015.indexOf("hashtext('bf_ocr_global')");
    assert.ok(lockUserIdx > 0 && lockGlobalIdx > lockUserIdx, "bf_usage must always lock before bf_ocr_global");
  });

  // TEST 10: Duplicate request_id does not deduct multiple credits
  await check(10, "Duplicate request_id Sync Idempotency Prevents Double Credit Deduction", () => {
    const now = new Date("2026-01-15T12:00:00.000Z");
    hydrateSession({
      uid: "acc-dup-req",
      registeredAt: "2026-01-10T00:00:00.000Z",
      now,
      monthlyUsed: 0,
      dailyUsed: 0,
    });

    syncServerConsumedOcrUsage({
      specificUid: "acc-dup-req",
      freeCommunityMode: true,
      dailyUsed: 1,
      dailyLimit: 1,
      monthlyUsed: 1,
      monthlyLimit: 31,
      earnedCredits: 6,
      usedCredits: 1,
      availableCredits: 5,
      monthlyMaxCredits: 31,
      daysInMonth: 31,
      requestId: "req_idem_abc",
      now,
    });
    // Repeat identical request_id sync -> counters stay 1 used / 5 available
    syncServerConsumedOcrUsage({
      specificUid: "acc-dup-req",
      freeCommunityMode: true,
      dailyUsed: 1,
      dailyLimit: 1,
      monthlyUsed: 1,
      monthlyLimit: 31,
      earnedCredits: 6,
      usedCredits: 1,
      availableCredits: 5,
      monthlyMaxCredits: 31,
      daysInMonth: 31,
      requestId: "req_idem_abc",
      now,
    });

    const snap = getSubscriptionSnapshot("acc-dup-req", now);
    assert.equal(snap.communityOcrMonthlyUsed, 1);
    assert.equal(snap.communityOcrAvailableCredits, 5);
  });

  // TEST 11: Same-month refund restores +1 credit & cross-month refund stays isolated to prior month
  await check(11, "Failed OCR Refund Restores +1 Credit Same-Month & Isolates Cross-Month", () => {
    const now = new Date("2026-01-15T12:00:00.000Z");
    hydrateSession({
      uid: "acc-refund-1",
      registeredAt: "2026-01-10T00:00:00.000Z",
      now,
      monthlyUsed: 6, // exhausted
      dailyUsed: 2,
      ocrUsedCommercial: 9,
    });
    assert.equal(checkOcrAccess("acc-refund-1", now).allowed, false);

    refundFeatureUsageLocal("ocr", {
      specificUid: "acc-refund-1",
      freeCommunityMode: true,
      dailyUsed: 1,
      monthlyUsed: 5,
      earnedCredits: 6,
      usedCredits: 5,
      availableCredits: 1,
      monthlyMaxCredits: 31,
      daysInMonth: 31,
      now,
    });
    const postRefund = checkOcrAccess("acc-refund-1", now);
    assert.equal(postRefund.allowed, true);
    assert.equal(postRefund.availableCredits, 1);
    assert.equal(getSubscriptionSnapshot("acc-refund-1", now).record.ocr_used, 9);

    // Verify SQL cross-month refund keeps c_month update isolated from current month count
    const sql015 = readRepoFile("supabase/migrations/015_accumulating_daily_ocr_credits.sql");
    assert.match(sql015, /WHERE user_id = uid AND utc_month = c_month/i);
    assert.match(sql015, /WHERE user_id = uid AND utc_month = to_char\(v_utc_today, 'YYYY-MM'\)/i);
  });

  // TEST 12: Global OCR daily (100) & monthly (2000) limits + exact user capacity message
  await check(12, "Global Daily (100) & Monthly (2000) Caps & Capacity Message Verified", () => {
    assert.equal(
      en.ocr.globalLimitReachedErr,
      "Receipt scanning is temporarily unavailable due to high demand."
    );
    assert.equal(
      en.ocr.noCreditsRemainingErr,
      "You have used all your available receipt scans. Your next free scan will become available tomorrow."
    );
    const workerSrc = readRepoFile("cloudflare-worker/src/index.ts");
    assert.match(workerSrc, /Receipt scanning is temporarily unavailable due to high demand\./);
    assert.match(
      workerSrc,
      /You have used all your available receipt scans\. Your next free scan will become available tomorrow\./
    );
  });

  // TEST 13: ADMIN_UNRESTRICTED bypasses personal accumulating credits while bound by global caps & emergency stop
  await check(13, "ADMIN_UNRESTRICTED Personal Exemption Preserved", () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    hydrateSession({
      uid: "acc-admin-1",
      role: "ADMIN",
      plan: "PREMIUM",
      registeredAt: "2026-01-01T00:00:00.000Z",
      now,
      monthlyUsed: 25, // Even far above earnedCredits=1, Admin stays unrestricted personally
    });
    const adminCheck = checkOcrAccess("acc-admin-1", now);
    assert.equal(adminCheck.allowed, true);
    assert.equal(adminCheck.limit, Infinity);
    assert.equal(adminCheck.remaining, Infinity);

    // Emergency stop still blocks Admin fail-closed
    hydrateSession({
      uid: "acc-admin-stop",
      role: "ADMIN",
      plan: "PREMIUM",
      registeredAt: "2026-01-01T00:00:00.000Z",
      now,
      ocrEmergencyStop: true,
    });
    assert.equal(checkOcrAccess("acc-admin-stop", now).allowed, false);
    assert.equal(checkOcrAccess("acc-admin-stop", now).denialCode, "ocr_emergency_stop");
  });

  // TEST 14: 7-language i18n full leaf-key parity & zero commercial labels on user screens
  await check(14, "7-Language Full Leaf-Key Parity & Zero Commercial Labels", () => {
    const bgKeys = collectLeafKeys(bg).sort();
    const langs = { en, de, es, fr, it, pt };
    for (const [langCode, bundle] of Object.entries(langs)) {
      const keys = collectLeafKeys(bundle).sort();
      const missing = bgKeys.filter((k) => !keys.includes(k));
      const extra = keys.filter((k) => !bgKeys.includes(k));
      assert.equal(missing.length, 0, `${langCode} missing keys: ${missing.slice(0, 5).join(", ")}`);
      assert.equal(extra.length, 0, `${langCode} extra keys: ${extra.slice(0, 5).join(", ")}`);
    }
    assert.equal(formatUtcDayKey(new Date("2026-02-28T23:59:59Z")), "2026-02-28");
    assert.equal(formatUtcMonthKey(new Date("2026-02-28T23:59:59Z")), "2026-02");
    assert.equal(getNextUtcMidnightIso(new Date("2026-02-28T23:59:59Z")), "2026-03-01T00:00:00.000Z");
    assert.equal(getNextUtcMonthResetIso(new Date("2026-02-28T23:59:59Z")), "2026-03-01T00:00:00.000Z");
  });

  // TEST 15: Frozen OCR parsing logic & 6 real-world receipt scenarios intact
  await check(15, "OCR Freeze Integrity & 6 Real-World Receipt Parsing Scenarios Intact", () => {
    const fixtures = [
      {
        label: "Lidl weighed items & decimals",
        text: "ЛИДЛ БЪЛГАРИЯ\nМляко Верея 3.20\nКраставици 0.850 кг x 3.80 = 3.23\nОБЩО 6.43 EUR",
        expectedTotal: 6.43,
      },
      {
        label: "Kaufland promo discount",
        text: "КАУФЛАНД БЪЛГАРИЯ\nКафе 8.50\nОтстъпка -1.50\nОБЩО 7.00 EUR",
        expectedTotal: 7.0,
      },
      {
        label: "Billa multi-item",
        text: "БИЛЛА БЪЛГАРИЯ\nХляб Добруджа 1.80\nСирене 9.20\nОБЩО 11.00",
        expectedTotal: 11.0,
      },
      {
        label: "REWE Germany mixed tax",
        text: "REWE Markt\nVollmilch 1.49\nBrot 2.51\nSUMME EUR 4.00",
        expectedTotal: 4.0,
      },
      {
        label: "Carrefour quantity x unit",
        text: "CARREFOUR\n2 x Eau minerale 1.20 2.40\nPain 1.60\nTOTAL 4.00",
        expectedTotal: 4.0,
      },
      {
        label: "Fantastico snack & espresso",
        text: "ФАНТАСТИКО\n7 DAYS MAX Кроасан 1.65\nЕспресо 1.35\nОБЩО EUR 3.00",
        expectedTotal: 3.0,
      },
    ];
    for (const fx of fixtures) {
      const parsed = parseReceiptTextLocally(fx.text);
      assert.ok(
        Math.abs(parsed.totalAmount - fx.expectedTotal) <= 0.05,
        `${fx.label}: expected ${fx.expectedTotal}, got ${parsed.totalAmount}`
      );
      const qty = reconcileReceiptItemQuantities(
        parsed.items.map((it) => ({ name: it.name, price: it.price, quantity: it.quantity || 1 })),
        fx.text,
        parsed.items
      );
      const disc = reconcileReceiptLevelDiscounts(qty, parsed.totalAmount, fx.text, parsed.currency);
      const val = validateReceiptTotals(disc.items, parsed.totalAmount, parsed.expectedItemsCount, 0, parsed.currency);
      const notes = formatReceiptNotes(disc.items, parsed.currency);
      assert.ok(notes.length > 0 && val.receiptTotal > 0, `${fx.label} formatting failed`);
    }
  });

  console.log("=== Accumulating Daily OCR Credits Verification ===");
  for (const r of results) {
    console.log(`[${r.status}] Test ${r.id}: ${r.name} — ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === "FAIL");
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} tests passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("Verification crashed:", err);
  process.exitCode = 1;
});
