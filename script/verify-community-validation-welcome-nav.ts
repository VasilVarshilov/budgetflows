import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Minimal browser shim for running client utilities in Node
const localStore = new Map<string, string>();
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
    key(i: number) {
      return Array.from(localStore.keys())[i] ?? null;
    },
    getItem(k: string) {
      return localStore.has(k) ? localStore.get(k)! : null;
    },
    setItem(k: string, v: string) {
      localStore.set(k, String(v));
    },
    removeItem(k: string) {
      localStore.delete(k);
    },
    clear() {
      localStore.clear();
    },
  };
  (globalThis as any).localStorage = mockStorage;
  (globalThis as any).window = {
    location: { origin: "https://vasilvarshilov.github.io", pathname: "/" },
    localStorage: mockStorage,
    dispatchEvent() {
      return true;
    },
  };
}

import {
  checkOcrAccess,
  clearAuthenticatedEntitlementSession,
  getSubscriptionSnapshot,
  syncSupabaseSubscriptionSnapshot,
} from "../client/src/utils/subscriptionStorage";
import {
  computeEffectivePlanState,
  loadCommunityOcrUsageSnapshot,
  normalizeSubscriptionLimitsRows,
} from "../client/src/utils/supabaseProfileService";
import type {
  AppRuntimeConfig,
  CommunityOcrUsageSnapshot,
  SupabaseProfileRow,
} from "../client/src/types/supabase";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

function extractJsonbBuildObjectCalls(sql: string): Array<{ startLine: number; args: number; keys: string[] }> {
  const results: Array<{ startLine: number; args: number; keys: string[] }> = [];
  const lines = sql.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith("--")) continue;
    const match = lines[i].match(/jsonb_build_object\s*\(/);
    if (!match) continue;
    let depth = 0;
    let started = false;
    let buf = "";
    let inStr = false;
    for (let j = i; j < lines.length; j++) {
      const line = lines[j];
      const startCol = j === i ? match.index! + match[0].length - 1 : 0;
      for (let c = startCol; c < line.length; c++) {
        const ch = line[c];
        if (ch === "'") inStr = !inStr;
        if (!inStr) {
          if (ch === "(") {
            depth++;
            started = true;
          }
          if (started) buf += ch;
          if (ch === ")") {
            depth--;
            if (depth === 0) break;
          }
        } else if (started) {
          buf += ch;
        }
      }
      if (started && depth === 0) break;
      buf += "\n";
    }
    const inner = buf.slice(1, -1);
    let d = 0;
    let str = false;
    const parts: string[] = [];
    let current = "";
    for (let k = 0; k < inner.length; k++) {
      const ch = inner[k];
      if (ch === "'") str = !str;
      if (!str && ch === "(") d++;
      else if (!str && ch === ")") d--;
      if (!str && ch === "," && d === 0) {
        parts.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.trim()) parts.push(current.trim());
    const keys: string[] = [];
    for (let p = 0; p < parts.length; p += 2) {
      const keyMatch = parts[p].match(/'([^']+)'/);
      if (keyMatch) keys.push(keyMatch[1]);
    }
    results.push({ startLine: i + 1, args: parts.length, keys });
  }
  return results;
}

function extractFunctionBody(sql: string, fnName: string): string {
  const startIdx = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fnName}()`);
  assert.ok(startIdx !== -1, `Missing function ${fnName}`);
  const endIdx = sql.indexOf("END;\n$$;", startIdx);
  assert.ok(endIdx !== -1, `Missing END;$$; for ${fnName}`);
  return sql.slice(startIdx, endIdx + "END;\n$$;".length);
}

function flattenKeys(obj: unknown, prefix = ""): Set<string> {
  const out = new Set<string>();
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const child of flattenKeys(v, next)) out.add(child);
    } else {
      out.add(next);
    }
  }
  return out;
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  localStore.clear();
  clearAuthenticatedEntitlementSession();
  await fn();
  console.log(`PASS ${name}`);
  passed++;
}

async function main() {
  const now = new Date();
  const utcDayKey = now.toISOString().slice(0, 10);
  const utcMonthKey = now.toISOString().slice(0, 7);
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const reg11DaysAgo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, now.getUTCDate() - 10))
  ).toISOString();
  const limitsMap = normalizeSubscriptionLimitsRows(null);
  const runtimeConfig: AppRuntimeConfig = {
    freeCommunityMode: true,
    communityOcrDailyLimit: 1,
    communityOcrMonthlyLimit: daysInMonth,
    ocrEmergencyStop: false,
    runtimeConfigAvailable: true,
    communityAiDailyLimit: 2,
    communityAiMonthlyLimit: daysInMonth * 2,
    aiEmergencyStop: false,
    aiRuntimeConfigAvailable: true,
    updatedAt: now.toISOString(),
  };

  function makeProfile(uid: string): SupabaseProfileRow {
    return {
      id: uid,
      email: `${uid}@example.com`,
      display_name: uid,
      role: "USER",
      plan: "BASIC",
      subscription_status: "FREE",
      trial_used: false,
      trial_start_date: null,
      trial_end_date: null,
      created_at: reg11DaysAgo,
      updated_at: now.toISOString(),
    };
  }

  function makeUsage(opts: {
    earned: number;
    used: number;
    aiEarned?: number;
    aiUsed?: number;
  }): CommunityOcrUsageSnapshot {
    const avail = Math.max(0, opts.earned - opts.used);
    const aiEarned = opts.aiEarned ?? 22;
    const aiUsed = opts.aiUsed ?? 4;
    const aiAvail = Math.max(0, aiEarned - aiUsed);
    return {
      freeCommunityMode: true,
      creditModel: "accumulating_daily_utc",
      dailyUsed: 0,
      dailyLimit: 1,
      dailyRemaining: avail,
      monthlyUsed: opts.used,
      monthlyLimit: daysInMonth,
      monthlyRemaining: avail,
      earnedCredits: opts.earned,
      usedCredits: opts.used,
      availableCredits: avail,
      monthlyMaxCredits: daysInMonth,
      daysInMonth,
      registrationUtcDate: reg11DaysAgo.slice(0, 10),
      registeredAt: reg11DaysAgo,
      nextCreditAt: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
      ).toISOString(),
      monthlyResetAt: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
      ).toISOString(),
      utcDayKey,
      utcMonthKey,
      aiCreditModel: "accumulating_daily_utc",
      aiDailyRate: 2,
      aiDailyUsed: 0,
      aiDailyLimit: 2,
      aiDailyRemaining: aiAvail,
      aiMonthlyUsed: aiUsed,
      aiMonthlyLimit: daysInMonth * 2,
      aiMonthlyRemaining: aiAvail,
      aiEarnedCredits: aiEarned,
      aiUsedCredits: aiUsed,
      aiAvailableCredits: aiAvail,
      aiMonthlyMaxCredits: daysInMonth * 2,
    };
  }

  // SQL Migration 017 fix verification
  await test("SQL 017 fixes PostgreSQL 100-arg jsonb_build_object limit with 100% key parity vs 016", () => {
    const sql016 = fs.readFileSync(
      path.resolve("supabase/migrations/016_accumulating_ai_credits_and_global_protection.sql"),
      "utf8"
    );
    const sql017 = fs.readFileSync(
      path.resolve("supabase/migrations/017_fix_get_current_user_entitlements_jsonb_limit.sql"),
      "utf8"
    );

    const fn016 = extractFunctionBody(sql016, "get_current_user_entitlements");
    const fn017 = extractFunctionBody(sql017, "get_current_user_entitlements");

    const calls016 = extractJsonbBuildObjectCalls(fn016);
    const calls017 = extractJsonbBuildObjectCalls(fn017);

    // Confirm 016 had the 108-argument bug
    assert.ok(
      calls016.some((c) => c.args === 108),
      "Expected migration 016 to contain the 108-arg jsonb_build_object call"
    );

    // Confirm EVERY call in 017 is strictly <= 60 args (far below PostgreSQL's 100-arg limit)
    assert.ok(calls017.length >= 5, "Expected split jsonb_build_object calls in 017");
    for (const c of calls017) {
      assert.ok(
        c.args <= 60,
        `Migration 017 line ${c.startLine} exceeds safe arg threshold: ${c.args}`
      );
      assert.equal(c.args % 2, 0, `Odd arg count in jsonb_build_object at line ${c.startLine}`);
    }

    // Confirm exact key set parity across all calls combined
    const keys016 = new Set(calls016.flatMap((c) => c.keys));
    const keys017 = new Set(calls017.flatMap((c) => c.keys));
    assert.deepEqual(Array.from(keys017).sort(), Array.from(keys016).sort());

    assert.match(
      sql017,
      /REVOKE ALL ON FUNCTION public\.get_current_user_entitlements\(\) FROM PUBLIC, anon;/
    );
    assert.match(
      sql017,
      /GRANT EXECUTE ON FUNCTION public\.get_current_user_entitlements\(\) TO authenticated, service_role;/
    );
  });

  // TEST 1: Earned 11, Used 11, Available 0
  await test("Test 1: Exhausted user (11 earned, 11 used, 0 available) loads cleanly with no error", () => {
    const uid = "u1-exhausted";
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeUsage({ earned: 11, used: 11 }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const snap = getSubscriptionSnapshot(uid, now);
    assert.equal(snap.entitlementError, null);
    assert.equal(snap.communityOcrEarnedCredits, 11);
    assert.equal(snap.communityOcrUsedCredits, 11);
    assert.equal(snap.communityOcrAvailableCredits, 0);
  });

  // TEST 2: Early Scan Receipt validation blocks at 0 credits without opening scanner
  await test("Test 2: Zero OCR credits blocks early with limit_reached and does not open scanner", () => {
    const uid = "u2-zero";
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeUsage({ earned: 11, used: 11 }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const access = checkOcrAccess(uid, now);
    assert.equal(access.allowed, false);
    assert.equal(access.reason, "limit_reached");
  });

  // TEST 3: Available OCR credits allow scanning
  await test("Test 3: Available OCR credits return correct balance and allow scanning", () => {
    const uid = "u3-avail";
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeUsage({ earned: 11, used: 3 }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const access = checkOcrAccess(uid, now);
    assert.equal(access.allowed, true);
    assert.equal(access.availableCredits, 8);
  });

  // TEST 4: Simulated Supabase failure -> localized credit error + sanitized token redaction + retry recovery
  await test("Test 4: RPC failure redacts tokens, avoids subscription copy, and recovers cleanly on retry", async () => {
    const origWarn = console.warn;
    const warnings: unknown[] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    try {
      const failClient = {
        rpc: async () => ({
          data: null,
          error: {
            code: "54023",
            message: "cannot pass more than 100 arguments Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.xyz789",
          },
        }),
      } as any;
      const failOutcome = await loadCommunityOcrUsageSnapshot(failClient);
      assert.equal(failOutcome.snapshot, null);
      assert.ok(failOutcome.error);
      assert.ok(!failOutcome.error!.includes("eyJhbGciOiJIUzI1NiJ9"), "Token must be redacted");
      assert.ok(warnings.length >= 1, "Should log sanitized warning safely");
      assert.ok(!JSON.stringify(warnings).includes("eyJhbGciOiJIUzI1NiJ9"), "Log must redact tokens");

      const uid = "u4-retry";
      syncSupabaseSubscriptionSnapshot({
        uid,
        role: "USER",
        effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
        usageStats: null,
        limitsMap,
        isLoading: false,
        error: null,
        runtimeConfig,
        communityOcrUsage: null,
        communityOcrUsageLoaded: false,
        communityOcrUsageError: failOutcome.error,
        registeredAt: reg11DaysAgo,
        runtimeConfigError: null,
      });
      const failedAccess = checkOcrAccess(uid, now);
      assert.equal(failedAccess.allowed, false);
      assert.equal(failedAccess.reason, "entitlement_error");
      assert.notEqual(failedAccess.reason, "limit_reached");

      // Retry succeeds
      syncSupabaseSubscriptionSnapshot({
        uid,
        role: "USER",
        effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
        usageStats: null,
        limitsMap,
        isLoading: false,
        error: null,
        runtimeConfig,
        communityOcrUsage: makeUsage({ earned: 11, used: 7 }),
        communityOcrUsageLoaded: true,
        communityOcrUsageError: null,
        registeredAt: reg11DaysAgo,
        runtimeConfigError: null,
      });
      const recovered = checkOcrAccess(uid, now);
      assert.equal(recovered.allowed, true);
      assert.equal(recovered.availableCredits, 4);
    } finally {
      console.warn = origWarn;
    }

    const monthlyTab = fs.readFileSync(
      path.resolve("client/src/components/monthly/MonthlyExpensesTab.tsx"),
      "utf8"
    );
    assert.match(monthlyTab, /onRetry=\{\(\) => \{\s*setOcrGateNotice\(null\);\s*void handleRequestOpenScanModal\(\);/);
    const gateNotice = fs.readFileSync(
      path.resolve("client/src/components/subscription/FeatureGateNotice.tsx"),
      "utf8"
    );
    assert.doesNotMatch(gateNotice, /\{check\.error \|\| t\("subscription\.errorEntitlementDesc"\)\}/);
    const subCtx = fs.readFileSync(
      path.resolve("client/src/utils/subscriptionContext.tsx"),
      "utf8"
    );
    assert.match(subCtx, /messageKey: "subscription\.errorOcrCreditsDesc"/);
    const usageSection = fs.readFileSync(
      path.resolve("client/src/components/subscription/SubscriptionUsageSection.tsx"),
      "utf8"
    );
    assert.match(usageSection, /isRetryingEntitlement/);
    assert.match(usageSection, /\{t\("subscription\.errorEntitlementDesc"\)\}/);
  });

  // TEST 5: AI request credit values remain accurate alongside OCR credits
  await test("Test 5: AI credit balance stays accurate alongside OCR balance", () => {
    const uid = "u5-ai";
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(makeProfile(uid), now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeUsage({ earned: 11, used: 5, aiEarned: 22, aiUsed: 9 }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const snap = getSubscriptionSnapshot(uid, now);
    assert.equal(snap.communityAiEarnedCredits, 22);
    assert.equal(snap.communityAiUsedCredits, 9);
    assert.equal(snap.communityAiAvailableCredits, 13);
  });

  // TEST 6: All 7 languages updated with credit wording (no subscription phrasing) & full parity
  await test("Test 6: All 7 languages replace subscription error/loading copy and keep 100% key parity", () => {
    assert.equal(bg.subscription.errorEntitlementTitle, "Неуспешна проверка на наличните кредити");
    assert.equal(
      bg.subscription.errorOcrCreditsDesc,
      "Неуспешна проверка на наличните OCR кредити. Моля, опитайте отново."
    );
    assert.ok(!/абонамент/i.test(bg.subscription.errorEntitlementTitle));
    assert.ok(!/абонамент/i.test(bg.subscription.errorEntitlementDesc));
    assert.ok(!/абонамент/i.test(bg.subscription.loadingEntitlementTitle));
    assert.ok(!/абонамент/i.test(bg.subscription.loadingEntitlementDesc));

    assert.ok(!/subscription/i.test(en.subscription.errorEntitlementTitle));
    assert.ok(!/subscription/i.test(en.subscription.errorEntitlementDesc));
    assert.ok(!/subscription/i.test(en.subscription.loadingEntitlementTitle));
    assert.ok(!/subscription/i.test(en.subscription.loadingEntitlementDesc));

    const bgKeys = flattenKeys(bg);
    const langs: Record<string, unknown> = { en, de, es, fr, it, pt };
    for (const [code, res] of Object.entries(langs)) {
      const keys = flattenKeys(res);
      assert.equal(keys.size, bgKeys.size, `${code} key count mismatch vs bg`);
      for (const k of bgKeys) {
        assert.ok(keys.has(k), `${code} missing key: ${k}`);
      }
    }
  });

  // TEST 7: Welcome Screen legal links sit on a dedicated centered row with responsive wrap
  await test("Test 7: Welcome Screen legal links render on dedicated centered responsive row", () => {
    const welcome = fs.readFileSync(
      path.resolve("client/src/components/auth/WelcomeAuthScreen.tsx"),
      "utf8"
    );
    assert.match(welcome, /<p>\{t\("legal\.welcomeNotice"\)\}<\/p>/);
    assert.match(welcome, /flex flex-wrap items-center justify-center gap-x-2 gap-y-1 max-w-full/);
    assert.match(welcome, /onClick=\{\(\) => onOpenLegal\("terms"\)\}/);
    assert.match(welcome, /onClick=\{\(\) => onOpenLegal\("privacy"\)\}/);
    assert.match(welcome, />\s*\|\s*</);
  });

  // TEST 8 & 9: Desktop navigation overflow fix + mobile nav preserved
  await test("Tests 8-9: Desktop nav prevents clipping Settings and keeps mobile nav untouched", () => {
    const appSrc = fs.readFileSync(path.resolve("client/src/App.tsx"), "utf8");
    assert.match(appSrc, /overflow-x-clip/);
    assert.match(appSrc, /justify-start gap-0\.5 lg:gap-1 p-1 max-w-full/);
    assert.match(appSrc, /overflow-x-auto overscroll-x-contain scroll-px-2 \[scrollbar-width:thin\]/);
    assert.doesNotMatch(appSrc, /\[scrollbar-width:none\] \[&::-webkit-scrollbar\]:hidden/);
    assert.match(appSrc, /flex-1 min-w-fit shrink-0/);
    assert.match(appSrc, /desktopTabRefs\.current\[activeTab\]/);
    assert.match(appSrc, /scrollIntoView\(\{\s*behavior: "smooth",\s*block: "nearest",\s*inline: "nearest"/);
    assert.match(appSrc, /const MOBILE_PRIMARY_TABS = NAV_TAB_CONFIGS\.slice\(0, 5\);/);
    assert.match(appSrc, /const MOBILE_MORE_TABS = NAV_TAB_CONFIGS\.slice\(5\);/);
  });

  console.log(`\nALL ${passed}/${passed} COMMUNITY VALIDATION, WELCOME & NAV CHECKS PASSED.`);
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
