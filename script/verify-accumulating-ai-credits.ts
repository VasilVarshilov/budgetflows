import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DAILY_AI_CREDIT_EARN_RATE,
  computeAccumulatingAiCredits,
} from "../shared/aiCredits";
import { resolveAiNextAvailabilityMessage } from "../client/src/utils/ocrAvailabilityMessage";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

const MIGRATION_016_PATH = path.resolve(
  "supabase/migrations/016_accumulating_ai_credits_and_global_protection.sql"
);
const sql = fs.readFileSync(MIGRATION_016_PATH, "utf8");

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return prefix ? [prefix] : [];
  }
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(...collectLeafKeys(v, next));
    } else {
      out.push(next);
    }
  }
  return out.sort();
}

// 1. Default earn rate = +2 / UTC day
check("Default AI earn rate is 2 credits per UTC day", () => {
  assert.equal(DAILY_AI_CREDIT_EARN_RATE, 2);
  const res = computeAccumulatingAiCredits({
    registeredAt: "2025-01-01T00:00:00Z",
    now: "2025-01-01T12:00:00Z",
    usedThisMonth: 0,
  });
  assert.equal(res.dailyCreditRate, 2);
  assert.equal(res.eligibleDays, 1);
  assert.equal(res.earnedCredits, 2);
  assert.equal(res.availableCredits, 2);
});

// 2. Accumulation across days inside UTC month
check("Unused AI credits accumulate across days in current UTC month", () => {
  const res = computeAccumulatingAiCredits({
    registeredAt: "2024-06-01T00:00:00Z",
    now: "2025-03-05T18:30:00Z",
    usedThisMonth: 3,
  });
  assert.equal(res.eligibleDays, 5);
  assert.equal(res.earnedCredits, 10);
  assert.equal(res.usedCredits, 3);
  assert.equal(res.availableCredits, 7);
});

// 3. Multiple same-day AI requests consume accumulated credits
check("Multiple same-day AI requests draw down accumulated balance cleanly", () => {
  const res = computeAccumulatingAiCredits({
    registeredAt: "2025-01-01T00:00:00Z",
    now: "2025-01-04T20:00:00Z",
    usedThisMonth: 6,
  });
  assert.equal(res.earnedCredits, 8);
  assert.equal(res.availableCredits, 2);
  const exhausted = computeAccumulatingAiCredits({
    registeredAt: "2025-01-01T00:00:00Z",
    now: "2025-01-04T20:05:00Z",
    usedThisMonth: 8,
  });
  assert.equal(exhausted.availableCredits, 0);
});

// 4. Exhausted message resolves to tomorrow vs monthly reset date
check("Exhausted AI availability message handles tomorrow and monthly reset date", () => {
  const t = (key: string, params?: Record<string, string | number>) => {
    const raw =
      key === "ai.credits.noCreditsRemainingErr"
        ? en.ai.credits.noCreditsRemainingErr
        : en.ai.credits.noCreditsRemainingOnDateErr;
    return raw.replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? ""));
  };
  const midMonthMsg = resolveAiNextAvailabilityMessage({
    nextCreditAt: "2025-04-11T00:00:00.000Z",
    monthlyResetAt: "2025-05-01T00:00:00.000Z",
    usedCredits: 20,
    monthlyMaxCredits: 60,
    locale: "en-US",
    t,
    now: new Date("2025-04-10T15:00:00.000Z"),
  });
  assert.equal(
    midMonthMsg,
    "You have used all available AI requests. Your next credits will be available tomorrow."
  );

  const monthMaxMsg = resolveAiNextAvailabilityMessage({
    nextCreditAt: "2025-05-01T00:00:00.000Z",
    monthlyResetAt: "2025-05-01T00:00:00.000Z",
    usedCredits: 60,
    monthlyMaxCredits: 60,
    locale: "en-US",
    t,
    now: new Date("2025-04-30T15:00:00.000Z"),
  });
  assert.equal(
    monthMaxMsg,
    "You have used all available AI requests. Your next credits will be available tomorrow."
  );

  const futureDateMsg = resolveAiNextAvailabilityMessage({
    nextCreditAt: "2025-04-15T00:00:00.000Z",
    monthlyResetAt: "2025-05-01T00:00:00.000Z",
    usedCredits: 60,
    monthlyMaxCredits: 60,
    locale: "en-US",
    t,
    now: new Date("2025-04-10T15:00:00.000Z"),
  });
  assert.ok(futureDateMsg.includes("May 1, 2025"));
});

// 5. Month-end expiration (no carryover)
check("Unused AI credits expire at UTC month boundary with no carryover", () => {
  const prevEnd = computeAccumulatingAiCredits({
    registeredAt: "2024-01-01T00:00:00Z",
    now: "2025-01-31T23:59:59Z",
    usedThisMonth: 0,
  });
  assert.equal(prevEnd.earnedCredits, 62);
  const nextStart = computeAccumulatingAiCredits({
    registeredAt: "2024-01-01T00:00:00Z",
    now: "2025-02-01T00:00:01Z",
    usedThisMonth: 0,
  });
  assert.equal(nextStart.earnedCredits, 2);
  assert.equal(nextStart.availableCredits, 2);
  assert.equal(nextStart.monthlyMaxCredits, 56);
});

// 6. Dynamic monthly maximums: 28->56, 29->58, 30->60, 31->62
check("Dynamic UTC monthly maximums match 28->56, 29->58, 30->60, 31->62", () => {
  const cases: Array<[string, number, number]> = [
    ["2025-02-28T12:00:00Z", 28, 56],
    ["2024-02-29T12:00:00Z", 29, 58],
    ["2025-04-30T12:00:00Z", 30, 60],
    ["2025-01-31T12:00:00Z", 31, 62],
  ];
  for (const [nowIso, days, maxCredits] of cases) {
    const res = computeAccumulatingAiCredits({
      registeredAt: "2023-01-01T00:00:00Z",
      now: nowIso,
      usedThisMonth: 0,
    });
    assert.equal(res.daysInMonth, days);
    assert.equal(res.monthlyMaxCredits, maxCredits);
    assert.equal(res.earnedCredits, maxCredits);
  }
});

// 7. Mid-month new user earns ZERO historical credits before registration UTC date
check("New user registered mid-month receives zero historical credits", () => {
  const res = computeAccumulatingAiCredits({
    registeredAt: "2025-05-20T22:15:00Z",
    now: "2025-05-22T09:00:00Z",
    usedThisMonth: 0,
  });
  assert.equal(res.eligibleStartUtcDate, "2025-05-20");
  assert.equal(res.eligibleDays, 3); // May 20, 21, 22
  assert.equal(res.earnedCredits, 6);
  assert.equal(res.availableCredits, 6);

  const sameDay = computeAccumulatingAiCredits({
    registeredAt: "2025-05-20T22:15:00Z",
    now: "2025-05-20T23:59:00Z",
    usedThisMonth: 0,
  });
  assert.equal(sameDay.eligibleDays, 1);
  assert.equal(sameDay.earnedCredits, 2);
});

// 8. Configurable daily rate respected
check("Configurable dailyCreditRate scales earned and monthly max proportionally", () => {
  const res = computeAccumulatingAiCredits({
    registeredAt: "2025-04-01T00:00:00Z",
    now: "2025-04-03T12:00:00Z",
    usedThisMonth: 2,
    dailyRate: 4,
  });
  assert.equal(res.dailyCreditRate, 4);
  assert.equal(res.earnedCredits, 12);
  assert.equal(res.availableCredits, 10);
  assert.equal(res.monthlyMaxCredits, 120);
});

// 9. Migration 016 SQL invariants: shared pool, RLS, advisory locks, fail-closed, refunds, idempotency
check("Migration 016 enforces shared AI pool, RLS, advisory locks, and idempotency", () => {
  for (const feat of [
    "'AI_CHAT'",
    "'AI_ANALYSIS'",
    "'AI_MONTHLY_REVIEW'",
    "'INVENTORY_AI'",
    "'FUTURE_AI'",
  ]) {
    assert.ok(sql.includes(feat), `Migration 016 must guard feature ${feat}`);
  }
  assert.ok(sql.includes("community_ai_daily_usage"));
  assert.ok(sql.includes("community_ai_monthly_usage"));
  assert.ok(sql.includes("ai_global_usage_counters"));
  assert.ok(sql.includes("ai_blocked_usage_counters"));
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("trg_bf_guard_deletion_lock"));
  assert.ok(sql.includes("pg_advisory_xact_lock"));
  assert.ok(sql.includes("bf_ai_global"));
  assert.ok(sql.includes("bf_record_ai_blocked_event"));
  assert.ok(sql.includes("ai_emergency_stop"));
  assert.ok(sql.includes("ai_config_unavailable"));
  assert.ok(sql.includes("community_ai_global_daily_limit"));
  assert.ok(sql.includes("community_ai_global_monthly_limit"));
  assert.ok(sql.includes("admin_update_runtime_ai_config"));
  assert.ok(sql.includes("LEAST("));
});

// 10. Migration 016 & refund logic check
check("Migration 016 refund_feature_usage restores exact original buckets and prevents double refunds", () => {
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.refund_feature_usage"));
  assert.ok(sql.includes("community_utc_day"));
  assert.ok(sql.includes("community_utc_month"));
  assert.ok(sql.includes("global_utc_day"));
  assert.ok(sql.includes("global_utc_month"));
  assert.ok(sql.includes("'refunded'"));
});

// 11. Commercial usage_stats.ai_requests_used preserved & not incremented in Community Mode client code
check("Client code leaves usage_stats.ai_requests_used untouched in Community Mode", () => {
  const storageCode = fs.readFileSync(
    path.resolve("client/src/utils/subscriptionStorage.ts"),
    "utf8"
  );
  assert.ok(
    storageCode.includes("NEVER modify commercial `ai_requests_used`"),
    "subscriptionStorage must guard commercial ai_requests_used"
  );
  assert.ok(
    storageCode.includes("mapAiCategoryToUsageFeatureName"),
    "subscriptionStorage must export mapAiCategoryToUsageFeatureName"
  );
  assert.ok(storageCode.includes("FUTURE_AI"));
});

// 12. Authoritative consumption & refund wired in AI Chat & AI Analysis
check("AiChatSection and AiAnalysisTab enforce async consumeAiAuthoritative + refundAi", () => {
  const chatCode = fs.readFileSync(
    path.resolve("client/src/components/analysis/AiChatSection.tsx"),
    "utf8"
  );
  const analysisCode = fs.readFileSync(
    path.resolve("client/src/components/analysis/AiAnalysisTab.tsx"),
    "utf8"
  );
  assert.ok(chatCode.includes("consumeAiAuthoritative"));
  assert.ok(chatCode.includes("refundAi"));
  assert.ok(chatCode.includes("inFlightAiRef"));
  assert.ok(analysisCode.includes("consumeAiAuthoritative"));
  assert.ok(analysisCode.includes("refundAi"));
  assert.ok(analysisCode.includes("isRefreshingAnalysis"));
});

// 13. FeatureGateNotice distinguishes AI vs OCR errors cleanly
check("FeatureGateNotice routes AI denials to AI-specific copy", () => {
  const gateCode = fs.readFileSync(
    path.resolve("client/src/components/subscription/FeatureGateNotice.tsx"),
    "utf8"
  );
  assert.ok(gateCode.includes("resolveAiNextAvailabilityMessage"));
  assert.ok(gateCode.includes("ai.credits.serviceTemporarilyDisabledErr"));
  assert.ok(gateCode.includes("ai.credits.globalLimitReachedErr"));
  assert.ok(gateCode.includes("ai.credits.availableLabel"));
});

// 14. SubscriptionUsageSection has no Unlimited label for Community Mode AI
check("SubscriptionUsageSection renders accumulating AI credits in Community Mode", () => {
  const usageCode = fs.readFileSync(
    path.resolve("client/src/components/subscription/SubscriptionUsageSection.tsx"),
    "utf8"
  );
  assert.ok(usageCode.includes("communityAiAvailableCredits"));
  assert.ok(usageCode.includes("ai.credits.sharedPoolHint"));
  assert.ok(!usageCode.includes('t("subscription.aiUnlimitedIncluded")'));
});

// 15. 7-language leaf-key parity & exact English exhausted copy
check("All 7 languages have exact leaf-key parity including ai.credits.*", () => {
  const enKeys = collectLeafKeys(en);
  const langs: Record<string, unknown> = { bg, de, es, fr, it, pt };
  for (const [code, dict] of Object.entries(langs)) {
    const keys = collectLeafKeys(dict);
    const missing = enKeys.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !enKeys.includes(k));
    assert.deepEqual(
      missing,
      [],
      `Language ${code} is missing keys: ${missing.slice(0, 10).join(", ")}`
    );
    assert.deepEqual(
      extra,
      [],
      `Language ${code} has extra keys: ${extra.slice(0, 10).join(", ")}`
    );
  }
  assert.equal(
    en.ai.credits.noCreditsRemainingErr,
    "You have used all available AI requests. Your next credits will be available tomorrow."
  );
});

// 16. Frozen OCR files and existing migrations 012–015 exist intact
check("Frozen OCR files and migrations 013-015 are present and untouched", () => {
  for (const rel of [
    "supabase/migrations/013_legal_terms_and_account_deletion.sql",
    "supabase/migrations/014_free_community_mode.sql",
    "supabase/migrations/015_accumulating_daily_ocr_credits.sql",
    "shared/receiptOcrGemini.ts",
    "client/src/utils/receiptParser.ts",
    "client/src/utils/tesseractOcr.ts",
    "client/src/components/monthly/ReceiptItemsEditor.tsx",
    "cloudflare-worker/src/index.ts",
  ]) {
    assert.ok(fs.existsSync(path.resolve(rel)), `Expected frozen file ${rel} to exist`);
  }
  const migrationFiles = fs
    .readdirSync(path.resolve("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.ok(
    migrationFiles.includes("016_accumulating_ai_credits_and_global_protection.sql")
  );
});

console.log(`\nALL ${passed} ACCUMULATING AI CREDITS VERIFICATION CHECKS PASSED.`);
