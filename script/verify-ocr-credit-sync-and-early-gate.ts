import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Minimal browser shim for Node verification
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
  syncServerConsumedOcrUsage,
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

const now = new Date();
const utcDayKey = now.toISOString().slice(0, 10);
const utcMonthKey = now.toISOString().slice(0, 7);
const daysInMonth = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
).getUTCDate();
const nextCreditAt = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
).toISOString();
const monthlyResetAt = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
).toISOString();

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

const limitsMap = normalizeSubscriptionLimitsRows(null);

function makeProfile(uid: string, email: string, createdAt: string): SupabaseProfileRow {
  return {
    id: uid,
    email,
    display_name: email.split("@")[0],
    role: "USER",
    plan: "BASIC",
    subscription_status: "FREE",
    trial_used: false,
    trial_start_date: null,
    trial_end_date: null,
    created_at: createdAt,
    updated_at: now.toISOString(),
  };
}

function makeCommunityUsage(opts: {
  earnedCredits: number;
  usedCredits: number;
  dailyUsed?: number;
  registeredAt: string;
}): CommunityOcrUsageSnapshot {
  const available = Math.max(0, opts.earnedCredits - opts.usedCredits);
  return {
    freeCommunityMode: true,
    creditModel: "accumulating_daily_utc",
    dailyUsed: opts.dailyUsed ?? 0,
    dailyLimit: 1,
    dailyRemaining: available,
    monthlyUsed: opts.usedCredits,
    monthlyLimit: daysInMonth,
    monthlyRemaining: available,
    earnedCredits: opts.earnedCredits,
    usedCredits: opts.usedCredits,
    availableCredits: available,
    monthlyMaxCredits: daysInMonth,
    daysInMonth,
    registrationUtcDate: opts.registeredAt.slice(0, 10),
    registeredAt: opts.registeredAt,
    nextCreditAt,
    monthlyResetAt,
    utcDayKey,
    utcMonthKey,
  };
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
  const reg11DaysAgo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, now.getUTCDate() - 10))
  ).toISOString();
  const reg5DaysAgo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, now.getUTCDate() - 4))
  ).toISOString();

  // TEST A: Earned 11, Used 11 -> Logout -> Login -> Must NEVER show 11 available
  await test("Test A: Earned 11 / Used 11 stays 11/11/0 after logout and login", () => {
    const uidA = "user-a-exhausted";
    const profileA = makeProfile(uidA, "a@example.com", reg11DaysAgo);
    const planStateA = computeEffectivePlanState(profileA, now, { role: "USER" });

    // Initial logged-in state with 11 earned, 11 used, 0 available
    syncSupabaseSubscriptionSnapshot({
      uid: uidA,
      role: "USER",
      effectivePlanState: planStateA,
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 11,
        usedCredits: 11,
        dailyUsed: 1,
        registeredAt: reg11DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    let snap = getSubscriptionSnapshot(uidA, now);
    assert.equal(snap.communityOcrEarnedCredits, 11);
    assert.equal(snap.communityOcrUsedCredits, 11);
    assert.equal(snap.communityOcrAvailableCredits, 0);

    // Logout
    clearAuthenticatedEntitlementSession();

    // Login starts — communityOcrUsage is NOT loaded yet (previously synthesized earned=11, used=0, available=11!)
    syncSupabaseSubscriptionSnapshot({
      uid: uidA,
      role: "USER",
      effectivePlanState: planStateA,
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: null,
      communityOcrUsageLoaded: false,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    snap = getSubscriptionSnapshot(uidA, now);
    assert.equal(snap.isEntitlementLoading, true, "Must treat unresolved usage as loading");
    assert.equal(snap.communityOcrEarnedCredits, null, "Must NOT synthesize earned credits before load");
    assert.equal(snap.communityOcrAvailableCredits, null, "Must NOT synthesize available=11 before load");
    const duringLoadAccess = checkOcrAccess(uidA, now);
    assert.equal(duringLoadAccess.allowed, false);
    assert.equal(duringLoadAccess.reason, "entitlement_loading");

    // Authoritative Supabase response arrives
    syncSupabaseSubscriptionSnapshot({
      uid: uidA,
      role: "USER",
      effectivePlanState: planStateA,
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 11,
        usedCredits: 11,
        dailyUsed: 1,
        registeredAt: reg11DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    snap = getSubscriptionSnapshot(uidA, now);
    assert.equal(snap.isEntitlementLoading, false);
    assert.equal(snap.communityOcrEarnedCredits, 11);
    assert.equal(snap.communityOcrUsedCredits, 11);
    assert.equal(snap.communityOcrAvailableCredits, 0);
    const afterLoadAccess = checkOcrAccess(uidA, now);
    assert.equal(afterLoadAccess.allowed, false);
    assert.equal(afterLoadAccess.reason, "limit_reached");
  });

  // TEST B: Zero available credits blocks early before opening scanner
  await test("Test B: 0 available credits blocks early with limit_reached and keeps Scan without AI", () => {
    const uid = "user-b-zero";
    const profile = makeProfile(uid, "b@example.com", reg11DaysAgo);
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profile, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 11,
        usedCredits: 11,
        dailyUsed: 0,
        registeredAt: reg11DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const access = checkOcrAccess(uid, now);
    assert.equal(access.allowed, false);
    assert.equal(access.reason, "limit_reached");
    assert.equal(access.availableCredits, 0);
    assert.equal(access.earnedCredits, 11);
    assert.equal(access.usedCredits, 11);

    const monthlyTab = fs.readFileSync(
      path.resolve("client/src/components/monthly/MonthlyExpensesTab.tsx"),
      "utf8"
    );
    assert.match(monthlyTab, /const access = await checkOcrAuthoritative\(\);/);
    assert.match(monthlyTab, /if \(!access\.allowed\) \{[\s\S]*?setOcrGateNotice\(access\);[\s\S]*?return;/);
    assert.match(monthlyTab, /onScanWithoutAi=/);
    assert.match(monthlyTab, /setScanModalInitialEngine\("local"\)/);
  });

  // TEST C: Available credits allow scanner and decrement cleanly after consumption
  await test("Test C: Available credits allow scanning and update balance after consumption", () => {
    const uid = "user-c-avail";
    const profile = makeProfile(uid, "c@example.com", reg11DaysAgo);
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profile, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 11,
        usedCredits: 5,
        dailyUsed: 0,
        registeredAt: reg11DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const before = checkOcrAccess(uid, now);
    assert.equal(before.allowed, true);
    assert.equal(before.availableCredits, 6);

    syncServerConsumedOcrUsage(
      {
        freeCommunityMode: true,
        earnedCredits: 11,
        usedCredits: 6,
        availableCredits: 5,
        monthlyMaxCredits: daysInMonth,
        dailyUsed: 1,
        monthlyUsed: 6,
        utcDayKey,
        utcMonthKey,
      },
      uid
    );
    const after = getSubscriptionSnapshot(uid, now);
    assert.equal(after.communityOcrEarnedCredits, 11);
    assert.equal(after.communityOcrUsedCredits, 6);
    assert.equal(after.communityOcrAvailableCredits, 5);
  });

  // TEST D: Switch between two accounts with zero cross-account staleness
  await test("Test D: Account switch isolates OCR balances without stale cross-account leak", () => {
    const uidA = "acct-a";
    const uidB = "acct-b";
    const profileA = makeProfile(uidA, "acct-a@example.com", reg11DaysAgo);
    const profileB = makeProfile(uidB, "acct-b@example.com", reg5DaysAgo);

    syncSupabaseSubscriptionSnapshot({
      uid: uidA,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profileA, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 11,
        usedCredits: 11,
        registeredAt: reg11DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    assert.equal(getSubscriptionSnapshot(uidA, now).communityOcrAvailableCredits, 0);

    // Switch to account B: pending load window must NOT show A's 11/11/0 or synthetic 5/0/5
    syncSupabaseSubscriptionSnapshot({
      uid: uidB,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profileB, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: null,
      communityOcrUsageLoaded: false,
      communityOcrUsageError: null,
      registeredAt: reg5DaysAgo,
      runtimeConfigError: null,
    });
    const pendingB = getSubscriptionSnapshot(uidB, now);
    assert.equal(pendingB.isEntitlementLoading, true);
    assert.equal(pendingB.communityOcrEarnedCredits, null);
    assert.equal(pendingB.communityOcrUsedCredits, 0);
    assert.equal(pendingB.communityOcrAvailableCredits, null);

    // Account B authoritative balance loads
    syncSupabaseSubscriptionSnapshot({
      uid: uidB,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profileB, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: makeCommunityUsage({
        earnedCredits: 5,
        usedCredits: 1,
        registeredAt: reg5DaysAgo,
      }),
      communityOcrUsageLoaded: true,
      communityOcrUsageError: null,
      registeredAt: reg5DaysAgo,
      runtimeConfigError: null,
    });
    const snapB = getSubscriptionSnapshot(uidB, now);
    assert.equal(snapB.communityOcrEarnedCredits, 5);
    assert.equal(snapB.communityOcrUsedCredits, 1);
    assert.equal(snapB.communityOcrAvailableCredits, 4);
    assert.equal(checkOcrAccess(uidB, now).allowed, true);
  });

  // TEST E: Scan without AI bypasses AI OCR credit check & consumes 0 credits
  await test("Test E: Scan without AI remains unblocked and untouched", () => {
    const monthlyTab = fs.readFileSync(
      path.resolve("client/src/components/monthly/MonthlyExpensesTab.tsx"),
      "utf8"
    );
    assert.match(
      monthlyTab,
      /onScanWithoutAi=\{[\s\S]*?setOcrGateNotice\(null\);\s*setScanModalInitialEngine\("local"\);\s*setIsScanModalOpen\(true\);/
    );
  });

  // TEST F: Session restore never temporarily shows synthetic earned=11, used=0, available=11
  await test("Test F: Session restore waits for authoritative balance without misleading values", () => {
    const uid = "user-f-restore";
    const profile = makeProfile(uid, "f@example.com", reg11DaysAgo);
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profile, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: true,
      error: null,
      runtimeConfig,
      communityOcrUsage: null,
      communityOcrUsageLoaded: false,
      communityOcrUsageError: null,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const restoring = getSubscriptionSnapshot(uid, now);
    assert.equal(restoring.isEntitlementLoading, true);
    assert.equal(restoring.communityOcrEarnedCredits, null);
    assert.equal(restoring.communityOcrAvailableCredits, null);
    assert.equal(checkOcrAccess(uid, now).reason, "entitlement_loading");
  });

  // TEST G: Network / RPC failure produces entitlement_error, NOT limit_reached or 11 available
  await test("Test G: RPC/network failure returns entitlement_error instead of exhausted credits", async () => {
    const failingClient = {
      rpc: async () => ({
        data: null,
        error: { message: "Network request failed" },
      }),
    } as any;
    const outcome = await loadCommunityOcrUsageSnapshot(failingClient);
    assert.equal(outcome.snapshot, null);
    assert.equal(outcome.error, "Network request failed");

    const uid = "user-g-err";
    const profile = makeProfile(uid, "g@example.com", reg11DaysAgo);
    syncSupabaseSubscriptionSnapshot({
      uid,
      role: "USER",
      effectivePlanState: computeEffectivePlanState(profile, now, { role: "USER" }),
      usageStats: null,
      limitsMap,
      isLoading: false,
      error: null,
      runtimeConfig,
      communityOcrUsage: null,
      communityOcrUsageLoaded: false,
      communityOcrUsageError: outcome.error,
      registeredAt: reg11DaysAgo,
      runtimeConfigError: null,
    });
    const snap = getSubscriptionSnapshot(uid, now);
    assert.equal(snap.isEntitlementLoading, false);
    assert.equal(snap.entitlementError, "Network request failed");
    assert.equal(snap.communityOcrEarnedCredits, null);
    assert.equal(snap.communityOcrAvailableCredits, null);
    const access = checkOcrAccess(uid, now);
    assert.equal(access.allowed, false);
    assert.equal(access.reason, "entitlement_error");
    assert.notEqual(access.reason, "limit_reached");
  });

  // TEST H: All 7 language labels updated + 100% leaf-key parity
  await test("Test H: subscription.ocrUsedLabel updated across all 7 languages with full parity", () => {
    assert.equal(bg.subscription.ocrUsedLabel, "OCR сканирания");
    assert.equal(en.subscription.ocrUsedLabel, "OCR scans");
    assert.equal(de.subscription.ocrUsedLabel, "OCR-Scans");
    assert.equal(es.subscription.ocrUsedLabel, "Escaneos OCR");
    assert.equal(fr.subscription.ocrUsedLabel, "Scans OCR");
    assert.equal(it.subscription.ocrUsedLabel, "Scansioni OCR");
    assert.equal(pt.subscription.ocrUsedLabel, "Digitalizações OCR");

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

  // TEST I: Source-level guards for auth context, subscription context, and Settings UI
  await test("Test I: Source-level synchronization and Settings guards verified", () => {
    const authCtx = fs.readFileSync(
      path.resolve("client/src/utils/supabaseAuthContext.tsx"),
      "utf8"
    );
    assert.match(authCtx, /const resetUserScopedState = useCallback/);
    assert.match(authCtx, /communityOcrUsageRef\.current = null/);
    assert.match(authCtx, /const refreshCommunityOcrUsage = useCallback/);
    assert.match(authCtx, /communityOcrUsageLoaded: hasCommunityUsageForUser/);
    assert.match(authCtx, /communityOcrUsageError,/);

    const subCtx = fs.readFileSync(
      path.resolve("client/src/utils/subscriptionContext.tsx"),
      "utf8"
    );
    assert.match(subCtx, /const checkOcrAuthoritative = useCallback/);
    assert.match(subCtx, /reason: "entitlement_error"/);

    const usageSection = fs.readFileSync(
      path.resolve("client/src/components/subscription/SubscriptionUsageSection.tsx"),
      "utf8"
    );
    assert.match(usageSection, /isOcrBalanceLoading/);
    assert.match(usageSection, /showOcrBalanceUnavailable/);
  });

  console.log(`\nALL ${passed}/${passed} OCR SYNC & EARLY GATE CHECKS PASSED.`);
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
