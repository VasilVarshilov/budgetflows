/**
 * Offline verification suite for Migration 026:
 * Secure Emergency AI Controls RPC & Audit Logging (Tests A–T).
 *
 * Strictly non-destructive: performs static SQL assertions + isolated in-memory
 * transactional simulation mirroring Migration 026's exact authorization,
 * row-locking, idempotency, rollback, and audit-logging semantics.
 * Does NOT connect to or execute SQL against any live PostgreSQL database.
 *
 * Run with: npx tsx script/verify-emergency-ai-controls.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    console.error(err);
  }
}

function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
}

const mig026Raw = fs.readFileSync(
  path.resolve("supabase/migrations/026_emergency_ai_controls.sql"),
  "utf8"
);
const mig026 = stripSqlComments(mig026Raw);

const mig010Raw = fs.readFileSync(
  path.resolve("supabase/migrations/010_premium_cloud_protection_and_drive_binding.sql"),
  "utf8"
);
const mig020aRaw = fs.readFileSync(
  path.resolve("supabase/migrations/020a_prepare_secure_feature_usage_refunds.sql"),
  "utf8"
);
const mig020bRaw = fs.readFileSync(
  path.resolve("supabase/migrations/020b_revoke_legacy_refund_feature_usage.sql"),
  "utf8"
);

const EXISTING_AUDIT_ACTIONS_010 = [
  "PLAN_CHANGED",
  "TRIAL_EXPIRED",
  "USAGE_RESET",
  "OCR_USAGE_RESET",
  "AI_USAGE_RESET",
  "ROLE_CHANGED",
  "PROMOTED_TO_ADMIN",
  "DEMOTED_TO_USER",
  "UPGRADE_APPROVED",
  "UPGRADE_REJECTED",
  "SUBSCRIPTION_STATUS_UPDATED",
  "PROFILE_RECOVERED",
  "GOOGLE_DRIVE_UNBOUND",
  "MANUAL_MODIFICATION",
];

const EMERGENCY_ACTIONS = [
  "STOP_ALL_AI",
  "RESUME_ALL_AI",
  "STOP_OCR",
  "RESUME_OCR",
  "STOP_AI",
  "RESUME_AI",
] as const;

type EmergencyAction = (typeof EMERGENCY_ACTIONS)[number];

interface RuntimeConfigRow {
  id: number;
  free_community_mode: boolean;
  community_ocr_daily_limit: number;
  community_ocr_monthly_limit: number;
  community_ocr_global_daily_limit: number;
  community_ocr_global_monthly_limit: number;
  community_ai_daily_limit: number;
  community_ai_monthly_limit: number;
  community_ai_global_daily_limit: number;
  community_ai_global_monthly_limit: number;
  ocr_emergency_stop: boolean;
  ai_emergency_stop: boolean;
  updated_at: string;
  updated_by: string | null;
}

interface AuditLogRow {
  admin_user_id: string;
  admin_email: string;
  action: string;
  target_user_id: null;
  target_email: null;
  previous_value: { ocr_emergency_stop: boolean; ai_emergency_stop: boolean };
  new_value: { ocr_emergency_stop: boolean; ai_emergency_stop: boolean };
  details: { source: string; changed: boolean; note: string | null };
  created_at: string;
}

interface CallerContext {
  uid: string | null;
  email: string | null;
  role: "anon" | "authenticated";
  isAdmin: boolean;
}

function createEmergencyControlsSimulator(opts?: {
  configMissing?: boolean;
  failAuditInsert?: boolean;
}) {
  let configRow: RuntimeConfigRow | null = opts?.configMissing
    ? null
    : {
        id: 1,
        free_community_mode: true,
        community_ocr_daily_limit: 1,
        community_ocr_monthly_limit: 31,
        community_ocr_global_daily_limit: 100,
        community_ocr_global_monthly_limit: 2000,
        community_ai_daily_limit: 2,
        community_ai_monthly_limit: 62,
        community_ai_global_daily_limit: 200,
        community_ai_global_monthly_limit: 4000,
        ocr_emergency_stop: false,
        ai_emergency_stop: false,
        updated_at: "2026-12-23T00:00:00.000Z",
        updated_by: null,
      };

  const userCredits = { ocrUsed: 5, aiUsed: 4 };
  const globalCounters = { ocrDaily: 12, ocrMonthly: 80, aiDaily: 19, aiMonthly: 120 };
  const auditLogs: AuditLogRow[] = [];
  const allowedActions = new Set<string>([
    ...EXISTING_AUDIT_ACTIONS_010,
    ...EMERGENCY_ACTIONS,
  ]);
  let failAuditInsert = Boolean(opts?.failAuditInsert);
  let tick = 0;

  function adminSetAiEmergencyControls(
    caller: CallerContext,
    rawAction: string | null | undefined,
    rawNote?: string | null
  ) {
    // PostgreSQL ACL check: anon has zero EXECUTE privilege
    if (caller.role !== "authenticated") {
      throw Object.assign(new Error("permission denied for function admin_set_ai_emergency_controls"), {
        code: "42501",
      });
    }

    // Server-side admin verification inside SECURITY DEFINER RPC
    if (!caller.uid || !caller.isAdmin) {
      throw Object.assign(new Error("Unauthorized: admin access required."), {
        code: "42501",
      });
    }

    const action = String(rawAction ?? "").trim().toUpperCase();
    if (!EMERGENCY_ACTIONS.includes(action as EmergencyAction)) {
      throw Object.assign(new Error("Invalid emergency control action."), {
        code: "22023",
      });
    }

    const noteTrimmed = String(rawNote ?? "").trim().slice(0, 300);
    const note = noteTrimmed.length > 0 ? noteTrimmed : null;

    // Transactional snapshot simulating FOR UPDATE + atomic rollback on error
    const prevSnapshot = configRow ? { ...configRow } : null;
    const prevAuditLen = auditLogs.length;

    try {
      if (!configRow) {
        throw Object.assign(new Error("Runtime configuration row is missing."), {
          code: "55000",
        });
      }

      const prev = { ...configRow };
      let targetOcr = prev.ocr_emergency_stop;
      let targetAi = prev.ai_emergency_stop;

      switch (action as EmergencyAction) {
        case "STOP_ALL_AI":
          targetOcr = true;
          targetAi = true;
          break;
        case "RESUME_ALL_AI":
          targetOcr = false;
          targetAi = false;
          break;
        case "STOP_OCR":
          targetOcr = true;
          break;
        case "RESUME_OCR":
          targetOcr = false;
          break;
        case "STOP_AI":
          targetAi = true;
          break;
        case "RESUME_AI":
          targetAi = false;
          break;
      }

      const changed =
        targetOcr !== prev.ocr_emergency_stop || targetAi !== prev.ai_emergency_stop;

      tick += 1;
      const nowIso = new Date(Date.UTC(2026, 11, 23, 4, 0, tick)).toISOString();

      if (changed) {
        configRow = {
          ...prev,
          ocr_emergency_stop: targetOcr,
          ai_emergency_stop: targetAi,
          updated_at: nowIso,
          updated_by: caller.uid,
        };
      }

      const next = { ...configRow };

      if (!allowedActions.has(action)) {
        throw Object.assign(new Error("CHECK violation: admin_audit_logs_action_check"), {
          code: "23514",
        });
      }

      if (failAuditInsert) {
        throw Object.assign(new Error("Simulated audit log insert failure"), {
          code: "XX000",
        });
      }

      auditLogs.push({
        admin_user_id: caller.uid,
        admin_email: (caller.email ?? "").trim() || "admin",
        action,
        target_user_id: null,
        target_email: null,
        previous_value: {
          ocr_emergency_stop: prev.ocr_emergency_stop,
          ai_emergency_stop: prev.ai_emergency_stop,
        },
        new_value: {
          ocr_emergency_stop: next.ocr_emergency_stop,
          ai_emergency_stop: next.ai_emergency_stop,
        },
        details: {
          source: "emergency_ai_controls",
          changed,
          note,
        },
        created_at: nowIso,
      });

      return {
        ok: true,
        action,
        changed,
        previous_state: {
          ocr_emergency_stop: prev.ocr_emergency_stop,
          ai_emergency_stop: prev.ai_emergency_stop,
        },
        new_state: {
          ocr_emergency_stop: next.ocr_emergency_stop,
          ai_emergency_stop: next.ai_emergency_stop,
        },
        updated_at: next.updated_at,
        recorded_at: nowIso,
      };
    } catch (err) {
      // Atomic rollback of both config row and audit log insert
      configRow = prevSnapshot;
      auditLogs.length = prevAuditLen;
      throw err;
    }
  }

  return {
    getConfig: () => (configRow ? { ...configRow } : null),
    getCredits: () => ({ ...userCredits }),
    getGlobalCounters: () => ({ ...globalCounters }),
    getAuditLogs: () => auditLogs.map((l) => ({ ...l })),
    setFailAuditInsert: (v: boolean) => {
      failAuditInsert = v;
    },
    adminSetAiEmergencyControls,
  };
}

const ADMIN_A: CallerContext = {
  uid: "11111111-1111-4111-8111-111111111111",
  email: "admin-a@example.com",
  role: "authenticated",
  isAdmin: true,
};
const ADMIN_B: CallerContext = {
  uid: "22222222-2222-4222-8222-222222222222",
  email: "admin-b@example.com",
  role: "authenticated",
  isAdmin: true,
};
const NORMAL_USER: CallerContext = {
  uid: "33333333-3333-4333-8333-333333333333",
  email: "user@example.com",
  role: "authenticated",
  isAdmin: false,
};
const ANON_USER: CallerContext = {
  uid: null,
  email: null,
  role: "anon",
  isAdmin: false,
};

// ---------------------------------------------------------------------------
// Static SQL Structure, ACL & Independence Checks
// ---------------------------------------------------------------------------

runTest("Static: Migration 026 is transactional, additive, and uses SECURITY DEFINER + locked search_path", () => {
  assert.match(mig026, /^\s*BEGIN;/m, "Must start with BEGIN;");
  assert.match(mig026, /COMMIT;\s*$/m, "Must end with COMMIT;");
  assert.equal((mig026.match(/\bBEGIN;/g) || []).length, 1, "Single BEGIN; required");
  assert.equal((mig026.match(/\bCOMMIT;/g) || []).length, 1, "Single COMMIT; required");
  assert.match(mig026, /SECURITY DEFINER/i);
  assert.match(mig026, /SET search_path = pg_catalog, public, auth/i);
  assert.match(mig026, /FOR UPDATE;/i, "Must acquire row lock via FOR UPDATE");
  assert.ok(!/INSERT\s+INTO\s+public\.app_runtime_config/i.test(mig026), "Must never insert default config row");
  assert.ok(!/DROP\s+TABLE/i.test(mig026), "Must never drop tables");
  assert.ok(!/DELETE\s+FROM\s+public\.admin_audit_logs/i.test(mig026), "Must never delete audit logs");
  assert.ok(!/ALTER\s+TABLE\s+public\.app_runtime_config/i.test(mig026), "Must not alter app_runtime_config schema");
  assert.ok(!/GRANT\s+UPDATE\s+ON\s+public\.app_runtime_config/i.test(mig026), "Must not grant direct UPDATE on config");
});

runTest("Static: All 14 existing audit actions preserved and all 6 emergency actions added", () => {
  for (const act of EXISTING_AUDIT_ACTIONS_010) {
    assert.ok(mig010Raw.includes(`'${act}'`), `Expected ${act} in Migration 010`);
    assert.ok(mig026.includes(`'${act}'`), `Migration 026 dropped existing audit action: ${act}`);
  }
  for (const act of EMERGENCY_ACTIONS) {
    assert.ok(mig026.includes(`'${act}'`), `Migration 026 missing emergency action: ${act}`);
  }
});

runTest("Static: Strict ACLs (REVOKE PUBLIC/anon/service_role, GRANT authenticated only) & no privileged leaks", () => {
  assert.match(
    mig026,
    /REVOKE ALL ON FUNCTION public\.admin_set_ai_emergency_controls\(text, text\)\s+FROM PUBLIC, anon, service_role;/i
  );
  assert.match(
    mig026,
    /GRANT EXECUTE ON FUNCTION public\.admin_set_ai_emergency_controls\(text, text\)\s+TO authenticated;/i
  );
  assert.match(mig026, /USING ERRCODE = '42501'/i);
  assert.match(mig026, /public\.is_current_user_admin\(\)/i);
  // Extract RETURN jsonb_build_object(...) block and verify no sensitive fields are exposed
  const returnMatch = mig026.match(/RETURN\s+jsonb_build_object\([\s\S]*?\);/);
  assert.ok(returnMatch, "RETURN jsonb_build_object block missing");
  assert.ok(!/'updated_by'|'admin_email'|'hmac_secret'|'service_role'|'identity_hash'/i.test(returnMatch[0]));
  // Ensure mandatory audit log insert is NOT skipped via IF to_regclass(...) or exception handler
  const fnBody = mig026.slice(mig026.indexOf("CREATE OR REPLACE FUNCTION"));
  assert.ok(!/EXCEPTION\s+WHEN/i.test(fnBody), "Must not swallow audit insert errors");
  assert.ok(!/to_regclass\('public\.admin_audit_logs'\)/i.test(fnBody), "Audit insert inside RPC must be unconditional");
});

runTest("Test T: Migration 026 is completely independent of Migrations 021–025", () => {
  assert.ok(!/ocr_identity_credit_ledger/i.test(mig026));
  assert.ok(!/ocr_anti_abuse_config/i.test(mig026));
  assert.ok(!/ocr_ledger_request_bindings/i.test(mig026));
  assert.ok(!/bf_resolve_ocr_identity_ledger/i.test(mig026));
  assert.ok(!/pg_cron/i.test(mig026));
  assert.ok(!/admin_get_runtime_ocr_monitoring/i.test(mig026), "Must keep FOR UPDATE transaction minimal");
});

runTest("Test S: Secure Refund migrations (020a/020b) remain untouched and unreferenced", () => {
  assert.ok(mig020aRaw.includes("service_refund_feature_usage"));
  assert.ok(mig020bRaw.includes("REVOKE"));
  assert.ok(!/service_refund_feature_usage|bf_execute_feature_usage_refund|refund_ai_feature_usage/i.test(mig026));
});

// ---------------------------------------------------------------------------
// Behavioral Simulation Tests (A–R)
// ---------------------------------------------------------------------------

runTest("Test A: STOP_ALL_AI stops both OCR and AI atomically", () => {
  const sim = createEmergencyControlsSimulator();
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI", "Incident containment");
  assert.equal(res.ok, true);
  assert.equal(res.action, "STOP_ALL_AI");
  assert.equal(res.changed, true);
  assert.deepEqual(res.previous_state, { ocr_emergency_stop: false, ai_emergency_stop: false });
  assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: true });
  assert.equal(sim.getConfig()?.ocr_emergency_stop, true);
  assert.equal(sim.getConfig()?.ai_emergency_stop, true);
});

runTest("Test B: RESUME_ALL_AI resumes both OCR and AI atomically", () => {
  const sim = createEmergencyControlsSimulator();
  sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI");
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_ALL_AI", "Resolved");
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  assert.deepEqual(res.previous_state, { ocr_emergency_stop: true, ai_emergency_stop: true });
  assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: false });
});

runTest("Test C: STOP_OCR stops OCR while preserving AI state", () => {
  const sim = createEmergencyControlsSimulator();
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_OCR");
  assert.equal(res.changed, true);
  assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: false });
  assert.equal(sim.getConfig()?.ocr_emergency_stop, true);
  assert.equal(sim.getConfig()?.ai_emergency_stop, false);
});

runTest("Test D: RESUME_OCR resumes OCR while preserving AI stopped state", () => {
  const sim = createEmergencyControlsSimulator();
  sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI");
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_OCR");
  assert.equal(res.changed, true);
  assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: true });
});

runTest("Test E: STOP_AI stops AI while preserving OCR state", () => {
  const sim = createEmergencyControlsSimulator();
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_AI");
  assert.equal(res.changed, true);
  assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: true });
});

runTest("Test F: RESUME_AI resumes AI while preserving OCR stopped state", () => {
  const sim = createEmergencyControlsSimulator();
  sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI");
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_AI");
  assert.equal(res.changed, true);
  assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: false });
});

runTest("Test G: Anonymous caller rejected with 42501", () => {
  const sim = createEmergencyControlsSimulator();
  assert.throws(
    () => sim.adminSetAiEmergencyControls(ANON_USER, "STOP_ALL_AI"),
    (err: any) => err?.code === "42501"
  );
  assert.equal(sim.getConfig()?.ocr_emergency_stop, false);
  assert.equal(sim.getAuditLogs().length, 0);
});

runTest("Test H: Authenticated non-admin rejected with 42501", () => {
  const sim = createEmergencyControlsSimulator();
  assert.throws(
    () => sim.adminSetAiEmergencyControls(NORMAL_USER, "STOP_ALL_AI"),
    (err: any) => err?.code === "42501"
  );
  assert.equal(sim.getConfig()?.ocr_emergency_stop, false);
  assert.equal(sim.getAuditLogs().length, 0);
});

runTest("Test I: Invalid action rejected with 22023", () => {
  const sim = createEmergencyControlsSimulator();
  for (const bad of ["", "DISABLE_EVERYTHING", "RESET_CREDITS", "STOP_OCR; DROP TABLE profiles;", null]) {
    assert.throws(
      () => sim.adminSetAiEmergencyControls(ADMIN_A, bad),
      (err: any) => err?.code === "22023"
    );
  }
  assert.equal(sim.getAuditLogs().length, 0);
});

runTest("Test J: Missing app_runtime_config row id=1 fails closed without inserting defaults", () => {
  const sim = createEmergencyControlsSimulator({ configMissing: true });
  assert.throws(
    () => sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI"),
    (err: any) => err?.code === "55000"
  );
  assert.equal(sim.getConfig(), null);
  assert.equal(sim.getAuditLogs().length, 0);
});

runTest("Test K: Serialized concurrent admin STOP_OCR + STOP_AI preserves both updates (no lost update)", () => {
  const sim = createEmergencyControlsSimulator();
  // Modeled as serialized execution under FOR UPDATE row lock on id = 1
  const r1 = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_OCR", "Admin A stop OCR");
  const r2 = sim.adminSetAiEmergencyControls(ADMIN_B, "STOP_AI", "Admin B stop AI");
  assert.equal(r1.changed, true);
  assert.equal(r2.changed, true);
  assert.deepEqual(sim.getConfig()?.ocr_emergency_stop, true);
  assert.deepEqual(sim.getConfig()?.ai_emergency_stop, true);
  assert.equal(sim.getAuditLogs().length, 2);
});

runTest("Test L: Repeated STOP is idempotent (changed=false, still audit-logged, updated_at preserved)", () => {
  const sim = createEmergencyControlsSimulator();
  const first = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_OCR", "First stop");
  const second = sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_OCR", "Duplicate stop");
  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.equal(sim.getConfig()?.updated_at, first.updated_at);
  assert.equal(sim.getAuditLogs().length, 2);
  assert.equal(sim.getAuditLogs()[1].details.changed, false);
});

runTest("Test M: Repeated RESUME is idempotent (changed=false, still audit-logged)", () => {
  const sim = createEmergencyControlsSimulator();
  const res = sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_ALL_AI", "Confirm active");
  assert.equal(res.changed, false);
  assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: false });
  assert.equal(sim.getAuditLogs().length, 1);
  assert.equal(sim.getAuditLogs()[0].details.changed, false);
});

runTest("Test N: Audit entry records exact admin ID, action, timestamp, previous/new state, sanitized note", () => {
  const sim = createEmergencyControlsSimulator();
  const longNote = "  " + "x".repeat(400) + "  ";
  sim.adminSetAiEmergencyControls(ADMIN_A, "stop_ocr", longNote);
  const log = sim.getAuditLogs()[0];
  assert.equal(log.admin_user_id, ADMIN_A.uid);
  assert.equal(log.admin_email, ADMIN_A.email);
  assert.equal(log.action, "STOP_OCR");
  assert.equal(log.target_user_id, null);
  assert.equal(log.target_email, null);
  assert.deepEqual(log.previous_value, { ocr_emergency_stop: false, ai_emergency_stop: false });
  assert.deepEqual(log.new_value, { ocr_emergency_stop: true, ai_emergency_stop: false });
  assert.equal(log.details.source, "emergency_ai_controls");
  assert.equal(log.details.changed, true);
  assert.equal(log.details.note?.length, 300);
});

runTest("Test O: Audit insertion failure rolls back emergency flag update atomically", () => {
  const sim = createEmergencyControlsSimulator({ failAuditInsert: true });
  assert.throws(() => sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI"));
  assert.equal(sim.getConfig()?.ocr_emergency_stop, false);
  assert.equal(sim.getConfig()?.ai_emergency_stop, false);
  assert.equal(sim.getAuditLogs().length, 0);
});

runTest("Test P, Q & R: Credit counters, global limits, and Free Community mode are untouched", () => {
  const sim = createEmergencyControlsSimulator();
  const beforeCfg = sim.getConfig()!;
  const beforeCredits = sim.getCredits();
  const beforeGlobal = sim.getGlobalCounters();

  sim.adminSetAiEmergencyControls(ADMIN_A, "STOP_ALL_AI");
  sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_OCR");
  sim.adminSetAiEmergencyControls(ADMIN_A, "RESUME_ALL_AI");

  const afterCfg = sim.getConfig()!;
  assert.equal(afterCfg.free_community_mode, beforeCfg.free_community_mode);
  assert.equal(afterCfg.community_ocr_daily_limit, beforeCfg.community_ocr_daily_limit);
  assert.equal(afterCfg.community_ocr_monthly_limit, beforeCfg.community_ocr_monthly_limit);
  assert.equal(afterCfg.community_ocr_global_daily_limit, beforeCfg.community_ocr_global_daily_limit);
  assert.equal(afterCfg.community_ocr_global_monthly_limit, beforeCfg.community_ocr_global_monthly_limit);
  assert.equal(afterCfg.community_ai_daily_limit, beforeCfg.community_ai_daily_limit);
  assert.equal(afterCfg.community_ai_monthly_limit, beforeCfg.community_ai_monthly_limit);
  assert.equal(afterCfg.community_ai_global_daily_limit, beforeCfg.community_ai_global_daily_limit);
  assert.equal(afterCfg.community_ai_global_monthly_limit, beforeCfg.community_ai_global_monthly_limit);
  assert.deepEqual(sim.getCredits(), beforeCredits);
  assert.deepEqual(sim.getGlobalCounters(), beforeGlobal);
});

console.log(
  `\nEmergency AI Controls Summary: ${passed} passed, ${failed} failed (offline static + simulation only; live PostgreSQL tests NOT run).`
);

if (failed > 0) {
  process.exit(1);
}
