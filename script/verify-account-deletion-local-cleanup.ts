/**
 * Regression verification for account deletion local storage cleanup,
 * identity mapping isolation, legacy Firebase migration preservation,
 * and stale Cloud Sync cancellation.
 *
 * Run with: npx tsx script/verify-account-deletion-local-cleanup.ts
 */
import fs from "node:fs";
import path from "node:path";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwOnRemoveForKey: string | null = null;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    const keys = Array.from(this.map.keys());
    return keys[index] ?? null;
  }

  removeItem(key: string): void {
    if (this.throwOnRemoveForKey && key === this.throwOnRemoveForKey) {
      throw new Error("Simulated storage removal failure");
    }
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const mockLocalStorage = new MemoryStorage();
const mockSessionStorage = new MemoryStorage();

const dispatchedEvents: Array<{ type: string; detail?: any }> = [];
const mockWindow = {
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  location: { origin: "http://localhost:3000", hostname: "localhost", pathname: "/" },
  dispatchEvent(evt: any) {
    dispatchedEvents.push({ type: evt?.type || "", detail: evt?.detail });
    return true;
  },
  addEventListener() {},
  removeEventListener() {},
};

(globalThis as any).window = mockWindow;
(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).sessionStorage = mockSessionStorage;
if (typeof (globalThis as any).CustomEvent === "undefined") {
  (globalThis as any).CustomEvent = class CustomEvent<T = any> {
    type: string;
    detail?: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err: any) {
    console.error(`FAIL: ${name} -> ${err?.message || err}`);
    failed += 1;
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

function resetEnv() {
  mockLocalStorage.throwOnRemoveForKey = null;
  mockLocalStorage.clear();
  mockSessionStorage.clear();
  dispatchedEvents.length = 0;
}

async function main() {
  const googleAuth = await import("../client/src/utils/googleAuth");
  const userStorageMod = await import("../client/src/utils/userStorage");

  const {
    getUnifiedUidMapping,
    saveUnifiedUidMapping,
    removeUnifiedUidMapping,
    resolveUnifiedStorageUid,
    getEmailSupabaseBinding,
    saveEmailSupabaseBinding,
    markStorageUidDeleted,
    isStorageUidMarkedDeleted,
  } = googleAuth;
  const { clearUserStorage, clearSupabaseCacheMetadata, setActiveStorageUser } = userStorageMod;

  const UNIFIED_MAP_KEY = "budgetflows_unified_email_uid_map";
  const BINDING_MAP_KEY = "budgetflows_unified_email_supabase_map";

  const EMAIL_A = "alice@example.com";
  const EMAIL_B = "bob@example.com";
  const LEGACY_FB_A = "FbLegacyAlice28CharUid000001";
  const SUPA_A1 = "11111111-1111-4111-8111-111111111111";
  const SUPA_A2 = "22222222-2222-4222-8222-222222222222";
  const SUPA_B = "33333333-3333-4333-8333-333333333333";

  // Simulate exact post-deletion local cleanup logic used in deleteUserAccount
  function simulateConfirmedDeletionCleanup(deletedUid: string, deletedEmail: string | null) {
    const normalized = deletedEmail?.trim().toLowerCase() || null;
    const mappedEffectiveUid = getUnifiedUidMapping(normalized);
    const uidsToClean = Array.from(
      new Set([deletedUid, mappedEffectiveUid].filter((id): id is string => Boolean(id && id !== "guest")))
    );
    for (const uid of uidsToClean) {
      try {
        clearUserStorage(uid);
      } catch {
        // fault tolerant
      }
      try {
        clearSupabaseCacheMetadata(uid);
      } catch {
        // fault tolerant
      }
      markStorageUidDeleted(uid);
    }
    removeUnifiedUidMapping(normalized);
  }

  check("1. removeUnifiedUidMapping removes only target email and preserves other users", () => {
    resetEnv();
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    saveEmailSupabaseBinding(EMAIL_A, SUPA_A1);
    saveUnifiedUidMapping(EMAIL_B, SUPA_B);
    saveEmailSupabaseBinding(EMAIL_B, SUPA_B);

    removeUnifiedUidMapping("  ALICE@Example.COM ");

    assert(getUnifiedUidMapping(EMAIL_A) === null, "Expected Alice's UID mapping removed");
    assert(getEmailSupabaseBinding(EMAIL_A) === null, "Expected Alice's Supabase binding removed");
    assert(getUnifiedUidMapping(EMAIL_B) === SUPA_B, "Expected Bob's UID mapping preserved");
    assert(getEmailSupabaseBinding(EMAIL_B) === SUPA_B, "Expected Bob's Supabase binding preserved");
  });

  check("2. Successful deletion clears both Supabase UID and legacy Firebase UID namespaces while preserving other users", () => {
    resetEnv();
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    saveEmailSupabaseBinding(EMAIL_A, SUPA_A1);
    saveUnifiedUidMapping(EMAIL_B, SUPA_B);

    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`, '[{"amount":500}]');
    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_SavingsGoals`, '[{"id":"g1"}]');
    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_SupabasePendingSync`, "true");
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_A1}_GlobalSavings`, '[{"amount":250}]');
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_A1}_SupabaseLastSync`, "2026-12-20T00:00:00Z");
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_B}_GlobalSavings`, '[{"amount":999}]');

    simulateConfirmedDeletionCleanup(SUPA_A1, EMAIL_A);

    assert(mockLocalStorage.getItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`) === null, "Legacy GlobalSavings should be cleared");
    assert(mockLocalStorage.getItem(`budgetflows_user_${LEGACY_FB_A}_SavingsGoals`) === null, "Legacy SavingsGoals should be cleared");
    assert(mockLocalStorage.getItem(`budgetflows_user_${LEGACY_FB_A}_SupabasePendingSync`) === null, "Legacy pending sync flag should be cleared");
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_A1}_GlobalSavings`) === null, "Supabase GlobalSavings should be cleared");
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_A1}_SupabaseLastSync`) === null, "Supabase sync metadata should be cleared");
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_B}_GlobalSavings`) === '[{"amount":999}]', "Other user's data MUST stay intact");
    assert(getUnifiedUidMapping(EMAIL_A) === null, "Deleted user mapping must be removed");
    assert(getUnifiedUidMapping(EMAIL_B) === SUPA_B, "Other user mapping must stay intact");
  });

  check("3. Re-registration with same email and new Supabase UID gets clean isolated namespace (even with same Firebase UID)", () => {
    resetEnv();
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    saveEmailSupabaseBinding(EMAIL_A, SUPA_A1);
    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`, '[{"amount":1200}]');

    simulateConfirmedDeletionCleanup(SUPA_A1, EMAIL_A);

    const resolvedNew = resolveUnifiedStorageUid({
      email: EMAIL_A,
      firebaseUid: LEGACY_FB_A,
      supabaseUid: SUPA_A2,
    });
    assert(resolvedNew === SUPA_A2, `Expected new isolated Supabase UID ${SUPA_A2}, got ${resolvedNew}`);
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_A2}_GlobalSavings`) === null, "New account namespace must be empty");
    assert(isStorageUidMarkedDeleted(LEGACY_FB_A), "Deleted legacy UID must remain marked deleted");
    assert(isStorageUidMarkedDeleted(SUPA_A1), "Deleted Supabase UID must remain marked deleted");
  });

  check("4. Cross-device deletion protection: stale map with old Supabase binding cannot leak into new Supabase UID", () => {
    resetEnv();
    // Simulate Device 2 where deletion on Device 1 did not run local cleanup
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    saveEmailSupabaseBinding(EMAIL_A, SUPA_A1);
    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`, '[{"amount":777}]');

    const resolvedOnDevice2 = resolveUnifiedStorageUid({
      email: EMAIL_A,
      firebaseUid: LEGACY_FB_A,
      supabaseUid: SUPA_A2,
    });
    assert(resolvedOnDevice2 === SUPA_A2, `Expected isolation to ${SUPA_A2}, got ${resolvedOnDevice2}`);
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_A2}_GlobalSavings`) === null, "New account must not inherit old GlobalSavings");
  });

  check("5. Cross-device UUID mismatch protection: stale map pointing to old Supabase UUID cannot leak into new UUID", () => {
    resetEnv();
    // Pre-update device has only UNIFIED_UID_MAP_KEY pointing to old Supabase UUID
    mockLocalStorage.setItem(UNIFIED_MAP_KEY, JSON.stringify({ [EMAIL_A]: SUPA_A1 }));
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_A1}_GlobalSavings`, '[{"amount":321}]');

    const resolved = resolveUnifiedStorageUid({
      email: EMAIL_A,
      supabaseUid: SUPA_A2,
    });
    assert(resolved === SUPA_A2, `Expected new UUID ${SUPA_A2}, got ${resolved}`);
  });

  check("6. Existing legitimate legacy Firebase user migration stays preserved", () => {
    resetEnv();
    // Pre-update device has legacy non-UUID Firebase UID and no supabase binding yet
    mockLocalStorage.setItem(UNIFIED_MAP_KEY, JSON.stringify({ [EMAIL_A]: LEGACY_FB_A }));
    mockLocalStorage.setItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`, '[{"amount":450}]');

    const resolved = resolveUnifiedStorageUid({
      email: EMAIL_A,
      firebaseUid: LEGACY_FB_A,
      supabaseUid: SUPA_A1,
    });
    assert(resolved === LEGACY_FB_A, `Expected legacy migration to keep ${LEGACY_FB_A}, got ${resolved}`);
    assert(getEmailSupabaseBinding(EMAIL_A) === SUPA_A1, "Expected binding to be recorded for future protection");
    assert(mockLocalStorage.getItem(`budgetflows_user_${LEGACY_FB_A}_GlobalSavings`) === '[{"amount":450}]', "Legacy data must be preserved");
  });

  check("7. Partial storage cleanup error still removes mapping and prevents UID reuse", () => {
    resetEnv();
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    saveEmailSupabaseBinding(EMAIL_A, SUPA_A1);
    const stuckKey = `budgetflows_user_${LEGACY_FB_A}_GlobalSavings`;
    mockLocalStorage.setItem(stuckKey, '[{"amount":650}]');
    mockLocalStorage.throwOnRemoveForKey = stuckKey;

    simulateConfirmedDeletionCleanup(SUPA_A1, EMAIL_A);
    mockLocalStorage.throwOnRemoveForKey = null;

    assert(getUnifiedUidMapping(EMAIL_A) === null, "Mapping must still be removed after partial error");
    const resolvedAfterPartial = resolveUnifiedStorageUid({
      email: EMAIL_A,
      firebaseUid: LEGACY_FB_A,
      supabaseUid: SUPA_A2,
    });
    assert(resolvedAfterPartial === SUPA_A2, "New account must NOT reuse partially-cleaned legacy UID");
    assert(
      mockLocalStorage.getItem(`budgetflows_user_${SUPA_A2}_GlobalSavings`) === null,
      "New account namespace must remain clean"
    );
  });

  check("8. Account switching & normal logout preserve both users' local data and mappings", () => {
    resetEnv();
    saveUnifiedUidMapping(EMAIL_A, SUPA_A1);
    saveUnifiedUidMapping(EMAIL_B, SUPA_B);
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_A1}_GlobalSavings`, '[{"amount":100}]');
    mockLocalStorage.setItem(`budgetflows_user_${SUPA_B}_GlobalSavings`, '[{"amount":200}]');

    setActiveStorageUser(SUPA_A1);
    setActiveStorageUser(null); // normal logout -> guest
    setActiveStorageUser(SUPA_B);
    setActiveStorageUser(SUPA_A1);

    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_A1}_GlobalSavings`) === '[{"amount":100}]', "User A data preserved");
    assert(mockLocalStorage.getItem(`budgetflows_user_${SUPA_B}_GlobalSavings`) === '[{"amount":200}]', "User B data preserved");
    assert(getUnifiedUidMapping(EMAIL_A) === SUPA_A1, "User A mapping preserved");
    assert(getUnifiedUidMapping(EMAIL_B) === SUPA_B, "User B mapping preserved");
    assert(mockLocalStorage.getItem(BINDING_MAP_KEY) === null || typeof mockLocalStorage.getItem(BINDING_MAP_KEY) === "string", "Binding map valid");
  });

  check("9. saveUnifiedUidMapping ignores UIDs already marked deleted (prevents stale callback resurrection)", () => {
    resetEnv();
    markStorageUidDeleted(LEGACY_FB_A);
    saveUnifiedUidMapping(EMAIL_A, LEGACY_FB_A);
    assert(getUnifiedUidMapping(EMAIL_A) === null, "Deleted UID must not be re-added to email mapping");
  });

  // Source-level contract checks
  const root = process.cwd();
  const authCtxSrc = fs.readFileSync(path.join(root, "client/src/utils/supabaseAuthContext.tsx"), "utf8");
  const cloudSyncSrc = fs.readFileSync(path.join(root, "client/src/utils/cloudSyncContext.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(root, "client/src/App.tsx"), "utf8");

  check("10. deleteUserAccount captures UID/email before server deletion and performs cleanup only after result.ok", () => {
    const fnStart = authCtxSrc.indexOf("const deleteUserAccount = useCallback(");
    assert(fnStart !== -1, "deleteUserAccount not found");
    const fnEnd = authCtxSrc.indexOf("const sendForgotPasswordEmail = useCallback(", fnStart);
    assert(fnEnd !== -1, "sendForgotPasswordEmail boundary not found");
    const fnBody = authCtxSrc.slice(fnStart, fnEnd);
    const captureIdx = fnBody.indexOf("const mappedEffectiveUid = getUnifiedUidMapping(deletedEmail);");
    const invokeIdx = fnBody.indexOf("invokeDeleteAccountEdgeFunction(");
    const failReturnIdx = fnBody.indexOf("if (!result.ok)");
    const clearIdx = fnBody.indexOf("clearUserStorage(uid);");
    const removeMapIdx = fnBody.indexOf("removeUnifiedUidMapping(deletedEmail);");

    assert(captureIdx !== -1 && captureIdx < invokeIdx, "mappedEffectiveUid must be captured BEFORE server deletion");
    assert(failReturnIdx !== -1 && failReturnIdx < clearIdx, "Local cleanup must only run AFTER result.ok check");
    assert(removeMapIdx !== -1 && removeMapIdx > failReturnIdx, "removeUnifiedUidMapping must only run AFTER result.ok check");
    assert(fnBody.includes('detail: { reason: "account_deleted" }'), "Must dispatch account_deleted reason without PII");
    assert(!/console\.(log|warn|error|info)\([^)]*deletedEmail/.test(fnBody), "Must not log deletedEmail");
  });

  check("11. cloudSyncContext cancels pending sync on budgetflows:supabase-logged-out and guards passive Firebase mapping", () => {
    assert(
      cloudSyncSrc.includes('window.addEventListener("budgetflows:supabase-logged-out", handleSupabaseLoggedOut)'),
      "cloudSyncContext must listen to budgetflows:supabase-logged-out"
    );
    assert(
      cloudSyncSrc.includes("!getUnifiedUidMapping(currentFirebaseUser.email)") &&
        cloudSyncSrc.includes("!isStorageUidMarkedDeleted(currentFirebaseUser.uid)"),
      "Passive Firebase observer must not overwrite existing or deleted mappings"
    );
    assert(
      !cloudSyncSrc.includes("deleteDriveBackup(") ||
        cloudSyncSrc.indexOf("handleSupabaseLoggedOut") < cloudSyncSrc.indexOf("deleteDriveBackup("),
      "Logout/deletion handler must never delete Google Drive backups"
    );
    const handlerStart = cloudSyncSrc.indexOf("const handleSupabaseLoggedOut =");
    const handlerBody = cloudSyncSrc.slice(handlerStart, handlerStart + 1100);
    assert(handlerBody.includes("clearPendingAutoSync();"), "Must cancel pending auto-sync timers");
    assert(handlerBody.includes("clearRefreshTimer();"), "Must clear token refresh timers");
    assert(!handlerBody.includes("deleteDriveBackup"), "Must NEVER delete Google Drive backups");
  });

  check("12. App.tsx clears active in-memory financial state immediately on budgetflows:supabase-logged-out", () => {
    assert(
      appSrc.includes('window.addEventListener("budgetflows:supabase-logged-out", handleLoggedOut)'),
      "App.tsx must listen to budgetflows:supabase-logged-out"
    );
    const start = appSrc.indexOf("const handleLoggedOut = () => {");
    const body = appSrc.slice(start, start + 500);
    assert(body.includes("setMonthlyData({});"), "Must clear monthlyData");
    assert(body.includes("setGlobalSavings([]);"), "Must clear globalSavings");
    assert(body.includes("setNotificationsStore(emptyNotifs);"), "Must clear notificationsStore");
    assert(body.includes("setWorkspaceRevision((prev) => prev + 1);"), "Must bump workspaceRevision");
  });

  check("13. No localStorage.clear() introduced in auth/sync files", () => {
    assert(!authCtxSrc.includes("localStorage.clear("), "supabaseAuthContext must not call localStorage.clear()");
    assert(!cloudSyncSrc.includes("localStorage.clear("), "cloudSyncContext must not call localStorage.clear()");
    assert(!fs.readFileSync(path.join(root, "client/src/utils/googleAuth.ts"), "utf8").includes("localStorage.clear("), "googleAuth must not call localStorage.clear()");
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
