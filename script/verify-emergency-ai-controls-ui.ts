/**
 * Offline verification suite for Phase E2-B:
 * Emergency AI Controls Admin Panel UI, API Integration, Audit Logs,
 * 7-Language Localization, and Local AI View Gating (Tests A–X).
 *
 * Strictly non-destructive: mocks SupabaseClient in memory and performs
 * targeted static source assertions. Does NOT connect to or execute SQL
 * against any live Supabase/PostgreSQL database.
 *
 * Run with: npx tsx script/verify-emergency-ai-controls-ui.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ADMIN_EMERGENCY_CONTROL_ACTIONS,
  isAdminEmergencyControlAction,
  setAdminAiEmergencyControl,
} from "../client/src/utils/adminApi";
import type { AdminEmergencyControlAction } from "../client/src/types/admin";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    console.error(err);
  }
}

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(relPath), "utf8");
}

function flattenLeafKeys(obj: unknown, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const keyPath = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flattenLeafKeys(v, keyPath));
    } else {
      out[keyPath] = v;
    }
  }
  return out;
}

interface MockState {
  ocr_emergency_stop: boolean;
  ai_emergency_stop: boolean;
}

interface MockRpcCall {
  fn: string;
  params: Record<string, unknown>;
}

function createMockSupabaseClient(options: {
  initialState?: MockState;
  isAdmin?: boolean;
  authenticated?: boolean;
  rpcError?: string;
  rpcOverrideData?: unknown;
}) {
  const state: MockState = {
    ocr_emergency_stop: options.initialState?.ocr_emergency_stop ?? false,
    ai_emergency_stop: options.initialState?.ai_emergency_stop ?? false,
  };
  const rpcCalls: MockRpcCall[] = [];
  const authenticated = options.authenticated ?? true;
  const isAdmin = options.isAdmin ?? true;

  const client = {
    auth: {
      getUser: async () =>
        authenticated
          ? {
              data: {
                user: {
                  id: "00000000-0000-0000-0000-000000000001",
                  email: isAdmin ? "admin@example.com" : "user@example.com",
                },
              },
              error: null,
            }
          : { data: { user: null }, error: null },
      getSession: async () => ({
        data: { session: null },
        error: null,
      }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === "profiles") {
              return {
                data: { role: isAdmin ? "ADMIN" : "USER" },
                error: null,
              };
            }
            return { data: null, error: null };
          },
        }),
      }),
    }),
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalls.push({ fn, params });
      if (options.rpcError) {
        return { data: null, error: { message: options.rpcError } };
      }
      if (options.rpcOverrideData !== undefined) {
        return { data: options.rpcOverrideData, error: null };
      }
      if (fn !== "admin_set_ai_emergency_controls") {
        return { data: null, error: { message: `Unexpected RPC: ${fn}` } };
      }
      const action = String(params.p_action || "").toUpperCase();
      const previous_state = { ...state };
      switch (action) {
        case "STOP_ALL_AI":
          state.ocr_emergency_stop = true;
          state.ai_emergency_stop = true;
          break;
        case "RESUME_ALL_AI":
          state.ocr_emergency_stop = false;
          state.ai_emergency_stop = false;
          break;
        case "STOP_OCR":
          state.ocr_emergency_stop = true;
          break;
        case "RESUME_OCR":
          state.ocr_emergency_stop = false;
          break;
        case "STOP_AI":
          state.ai_emergency_stop = true;
          break;
        case "RESUME_AI":
          state.ai_emergency_stop = false;
          break;
        default:
          return { data: null, error: { message: "Invalid emergency action." } };
      }
      const changed =
        previous_state.ocr_emergency_stop !== state.ocr_emergency_stop ||
        previous_state.ai_emergency_stop !== state.ai_emergency_stop;
      const ts = "2026-12-23T12:00:00.000Z";
      return {
        data: {
          ok: true,
          action,
          changed,
          previous_state,
          new_state: { ...state },
          updated_at: ts,
          recorded_at: ts,
        },
        error: null,
      };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    state,
    rpcCalls,
  };
}

const cardSrc = read("client/src/components/admin/AdminEmergencyControlsCard.tsx");
const portalSrc = read("client/src/components/admin/AdminPortalTab.tsx");
const auditSrc = read("client/src/components/admin/AdminAuditLogSection.tsx");
const adminApiSrc = read("client/src/utils/adminApi.ts");
const aiAnalysisTabSrc = read("client/src/components/analysis/AiAnalysisTab.tsx");
const aiChatSectionSrc = read("client/src/components/analysis/AiChatSection.tsx");
const dashboardTabSrc = read("client/src/components/dashboard/DashboardTab.tsx");
const dashboardCardsSrc = read("client/src/components/dashboard/DashboardCards.tsx");

async function main() {
  // Test A: STOP_ALL_AI
  await runTest("A: STOP_ALL_AI sets both flags true and sanitizes p_note to 300 chars", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: false, ai_emergency_stop: false },
    });
    const longNote = "  " + "x".repeat(350) + "  ";
    const res = await setAdminAiEmergencyControl("STOP_ALL_AI", longNote, mock.client);
    assert.equal(res.ok, true);
    assert.equal(res.action, "STOP_ALL_AI");
    assert.equal(res.changed, true);
    assert.deepEqual(res.previous_state, { ocr_emergency_stop: false, ai_emergency_stop: false });
    assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: true });
    assert.equal(mock.rpcCalls.length, 1);
    assert.equal(mock.rpcCalls[0].fn, "admin_set_ai_emergency_controls");
    assert.equal((mock.rpcCalls[0].params.p_note as string).length, 300);
  });

  // Test B: RESUME_ALL_AI
  await runTest("B: RESUME_ALL_AI sets both flags false", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: true, ai_emergency_stop: true },
    });
    const res = await setAdminAiEmergencyControl("RESUME_ALL_AI", "incident cleared", mock.client);
    assert.equal(res.ok, true);
    assert.equal(res.changed, true);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: false });
    assert.equal(mock.rpcCalls[0].params.p_note, "incident cleared");
  });

  // Test C: STOP_OCR independent
  await runTest("C: STOP_OCR stops OCR only without changing AI flag", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: false, ai_emergency_stop: false },
    });
    const res = await setAdminAiEmergencyControl("STOP_OCR", undefined, mock.client);
    assert.equal(res.changed, true);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: false });
    assert.equal(mock.rpcCalls[0].params.p_note, null);
  });

  // Test D: RESUME_OCR independent
  await runTest("D: RESUME_OCR resumes OCR only while keeping AI stopped", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: true, ai_emergency_stop: true },
    });
    const res = await setAdminAiEmergencyControl("RESUME_OCR", undefined, mock.client);
    assert.equal(res.changed, true);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: true });
  });

  // Test E: STOP_AI independent
  await runTest("E: STOP_AI stops AI only without changing OCR flag", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: false, ai_emergency_stop: false },
    });
    const res = await setAdminAiEmergencyControl("STOP_AI", undefined, mock.client);
    assert.equal(res.changed, true);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: true });
  });

  // Test F: RESUME_AI independent
  await runTest("F: RESUME_AI resumes AI only while keeping OCR stopped", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: true, ai_emergency_stop: true },
    });
    const res = await setAdminAiEmergencyControl("RESUME_AI", undefined, mock.client);
    assert.equal(res.changed, true);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: true, ai_emergency_stop: false });
  });

  // Test G: Confirmation dialog required for all 6 actions
  await runTest("G: AlertDialog confirmation is required for all 6 emergency actions", () => {
    assert.match(cardSrc, /from "@\/components\/ui\/alert-dialog"/);
    for (const action of ADMIN_EMERGENCY_CONTROL_ACTIONS) {
      assert.ok(
        cardSrc.includes(`openConfirmation("${action}")`),
        `Expected openConfirmation("${action}") in AdminEmergencyControlsCard.tsx`
      );
      assert.ok(
        cardSrc.includes(`case "${action}":`),
        `Expected dialog copy case "${action}" in AdminEmergencyControlsCard.tsx`
      );
    }
    const directCalls = cardSrc.match(/onExecuteAction\(/g) || [];
    assert.equal(
      directCalls.length,
      1,
      "onExecuteAction must only be called inside handleConfirmAction"
    );
  });

  // Test H: Cancel triggers zero RPC calls
  await runTest("H: Cancelling confirmation clears pending action without executing RPC", () => {
    assert.match(cardSrc, /const closeConfirmation = \(\) => \{[\s\S]*?setPendingDialogAction\(null\)/);
    assert.match(cardSrc, /<AlertDialogCancel[\s\S]*?onClick=\{closeConfirmation\}/);
    assert.match(cardSrc, /if \(!open\) closeConfirmation\(\);/);
    assert.doesNotMatch(
      cardSrc.slice(cardSrc.indexOf("const closeConfirmation"), cardSrc.indexOf("const handleConfirmAction")),
      /onExecuteAction/
    );
  });

  // Test I: Non-admin & unauthenticated rejection
  await runTest("I: Non-admin and unauthenticated callers are blocked from calling the RPC", async () => {
    const nonAdmin = createMockSupabaseClient({ isAdmin: false, authenticated: true });
    await assert.rejects(
      () => setAdminAiEmergencyControl("STOP_ALL_AI", undefined, nonAdmin.client),
      /admin/i
    );
    assert.equal(nonAdmin.rpcCalls.length, 0);

    const anon = createMockSupabaseClient({ authenticated: false });
    await assert.rejects(
      () => setAdminAiEmergencyControl("STOP_ALL_AI", undefined, anon.client),
      /authentication required/i
    );
    assert.equal(anon.rpcCalls.length, 0);

    await assert.rejects(
      () =>
        setAdminAiEmergencyControl(
          "INVALID_ACTION" as AdminEmergencyControlAction,
          undefined,
          createMockSupabaseClient({}).client
        ),
      /invalid emergency control action/i
    );

    assert.equal(isAdminEmergencyControlAction("STOP_ALL_AI"), true);
    assert.equal(isAdminEmergencyControlAction("DROP_DATABASE"), false);
    assert.match(cardSrc, /const stopDisabled = !isAuthorizedAdmin \|\| isSubmitting;/);
    assert.match(cardSrc, /const resumeDisabled = !isAuthorizedAdmin \|\| isSubmitting \|\| !isStateVerified;/);
    assert.match(portalSrc, /if \(!isAuthorizedAdmin \|\| !user\?\.id\)/);
  });

  // Test J: RPC failure & malformed payload handling (no optimistic state flip)
  await runTest("J: RPC failure and malformed response throw without optimistic flag mutation", async () => {
    const failing = createMockSupabaseClient({ rpcError: "Permission denied" });
    await assert.rejects(
      () => setAdminAiEmergencyControl("STOP_OCR", undefined, failing.client),
      /Permission denied/
    );
    assert.deepEqual(failing.state, { ocr_emergency_stop: false, ai_emergency_stop: false });

    const malformed = createMockSupabaseClient({
      rpcOverrideData: { ok: true, new_state: { ocr_emergency_stop: "yes" } },
    });
    await assert.rejects(
      () => setAdminAiEmergencyControl("STOP_OCR", undefined, malformed.client),
      /valid committed state/i
    );

    const missingOk = createMockSupabaseClient({
      rpcOverrideData: {
        ok: false,
        previous_state: { ocr_emergency_stop: false, ai_emergency_stop: false },
        new_state: { ocr_emergency_stop: true, ai_emergency_stop: false },
      },
    });
    await assert.rejects(
      () => setAdminAiEmergencyControl("STOP_OCR", undefined, missingOk.client),
      /valid committed state/i
    );

    assert.match(portalSrc, /migrationMissingNotice/);
    assert.match(portalSrc, /admin_set_ai_emergency_controls/);
    assert.doesNotMatch(cardSrc, /setOcrStopped|setAiStopped/);
  });

  // Test K: Monitoring refresh failure yields unverified_after_success & UNKNOWN state
  await runTest("K: Unverified monitoring telemetry shows UNKNOWN and unverified_after_success", () => {
    assert.match(cardSrc, /!runtimeMode\.telemetryUnavailable/);
    assert.match(cardSrc, /runtimeMode\.runtimeConfigAvailable/);
    assert.match(cardSrc, /return "unknown"/);
    assert.match(cardSrc, /resumeDisabled = !isAuthorizedAdmin \|\| isSubmitting \|\| !isStateVerified/);
    assert.match(cardSrc, /outcome\.status === "unverified_after_success"/);
    assert.match(cardSrc, /statusUnverifiedAfterSuccess/);
    assert.match(portalSrc, /status: "unverified_after_success"/);
  });

  // Test L: Repeated STOP is idempotent (changed: false)
  await runTest("L: Repeated STOP_ALL_AI returns changed=false and maps to successNoChange", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: true, ai_emergency_stop: true },
    });
    const res = await setAdminAiEmergencyControl("STOP_ALL_AI", "double check", mock.client);
    assert.equal(res.ok, true);
    assert.equal(res.changed, false);
    assert.match(cardSrc, /outcome\.result\.changed[\s\S]*?successChanged[\s\S]*?successNoChange/);
  });

  // Test M: Repeated RESUME is idempotent (changed: false)
  await runTest("M: Repeated RESUME_OCR returns changed=false and preserves AI flag", async () => {
    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: false, ai_emergency_stop: true },
    });
    const res = await setAdminAiEmergencyControl("RESUME_OCR", undefined, mock.client);
    assert.equal(res.ok, true);
    assert.equal(res.changed, false);
    assert.deepEqual(res.new_state, { ocr_emergency_stop: false, ai_emergency_stop: true });
  });

  // Test N: Stale-response guard + independent sequential transitions
  await runTest("N: Stale-response sequence guard and independent focus/visibility refresh exist", async () => {
    assert.match(portalSrc, /const overviewRequestSeqRef = useRef\(0\);/);
    assert.match(portalSrc, /if \(seq !== overviewRequestSeqRef\.current\)/);
    assert.match(portalSrc, /window\.addEventListener\("focus", handleFocus\)/);
    assert.match(portalSrc, /document\.addEventListener\("visibilitychange", handleVisibility\)/);

    const mock = createMockSupabaseClient({
      initialState: { ocr_emergency_stop: false, ai_emergency_stop: false },
    });
    const [r1, r2] = await Promise.all([
      setAdminAiEmergencyControl("STOP_OCR", undefined, mock.client),
      setAdminAiEmergencyControl("STOP_AI", undefined, mock.client),
    ]);
    assert.equal(r1.ok && r2.ok, true);
    assert.deepEqual(mock.state, { ocr_emergency_stop: true, ai_emergency_stop: true });
  });

  // Test O: Audit log action filters include all 6 actions
  await runTest("O: AdminAuditLogSection includes all 6 emergency actions in filters and badges", () => {
    for (const action of ADMIN_EMERGENCY_CONTROL_ACTIONS) {
      assert.ok(auditSrc.includes(`"${action}"`), `Missing audit filter action: ${action}`);
    }
    assert.match(auditSrc, /action\.startsWith\("STOP_"\)/);
    assert.match(auditSrc, /action\.startsWith\("RESUME_"\)/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.targetGlobal/);
  });

  // Test P: Audit formatting renders Active/Stopped, Changed/No change, and optional Note
  await runTest("P: Audit summary formats OCR/AI boolean states, changed flag, and optional note", () => {
    assert.match(auditSrc, /entry\.previousValue\?\.ocr_emergency_stop/);
    assert.match(auditSrc, /entry\.newValue\?\.ocr_emergency_stop/);
    assert.match(auditSrc, /entry\.previousValue\?\.ai_emergency_stop/);
    assert.match(auditSrc, /entry\.newValue\?\.ai_emergency_stop/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.stateActive/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.stateStopped/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.changedLabel/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.noChangeLabel/);
    assert.match(auditSrc, /adminEmergencyControls\.audit\.noteLabel/);
    assert.doesNotMatch(auditSrc, /service_role|SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY/);
  });

  // Test Q: 7-language key parity for adminEmergencyControls
  await runTest("Q: Exact 7-language leaf-key parity for adminEmergencyControls", () => {
    const locales = { bg, en, de, es, fr, it, pt };
    const bgFlat = flattenLeafKeys((bg as any).adminEmergencyControls);
    const bgKeys = Object.keys(bgFlat).sort();
    assert.ok(bgKeys.length > 20, "Expected rich adminEmergencyControls dictionary");

    for (const [lang, resource] of Object.entries(locales)) {
      const ns = (resource as any).adminEmergencyControls;
      assert.ok(ns && typeof ns === "object", `Missing adminEmergencyControls in ${lang}`);
      const flat = flattenLeafKeys(ns);
      const keys = Object.keys(flat).sort();
      assert.deepEqual(keys, bgKeys, `Key mismatch in locale ${lang}`);
      for (const k of keys) {
        const val = flat[k];
        assert.equal(typeof val, "string", `Non-string value in ${lang}.${k}`);
        assert.ok((val as string).trim().length > 0, `Empty translation in ${lang}.${k}`);
      }
    }

    assert.equal(
      (en as any).adminEmergencyControls.serviceUnavailableUserMessage,
      "AI services are temporarily unavailable. Please try again later."
    );
  });

  // Test R: Scan without AI / Tesseract untouched
  await runTest("R: Scan without AI (tesseractOcr.ts) does not reference emergency stop flags", () => {
    const tesseractCandidates = [
      "client/src/utils/tesseractOcr.ts",
      "client/src/utils/receiptTesseract.ts",
    ].filter((p) => fs.existsSync(path.resolve(p)));
    assert.ok(tesseractCandidates.length >= 1, "Expected local Tesseract OCR file");
    for (const p of tesseractCandidates) {
      const src = read(p);
      assert.doesNotMatch(src, /ocr_emergency_stop|ocrEmergencyStop|ai_emergency_stop|aiEmergencyStop/);
    }
  });

  // Test S: Manual receipt entry untouched
  await runTest("S: Manual expense/receipt entry components do not reference emergency stop flags", () => {
    const candidates = [
      "client/src/components/receipt/ReceiptReviewModal.tsx",
      "client/src/components/expenses/AddExpenseModal.tsx",
    ].filter((p) => fs.existsSync(path.resolve(p)));
    for (const p of candidates) {
      const src = read(p);
      assert.doesNotMatch(src, /admin_set_ai_emergency_controls|AdminEmergencyControls/);
    }
  });

  // Test T: Local AI view gating in all 4 components
  await runTest("T: Local AI views gate generation & show exact unavailable message when stopped", () => {
    assert.match(aiAnalysisTabSrc, /const isAiStopped = Boolean\(/);
    assert.match(aiAnalysisTabSrc, /if \(isBasicRestricted \|\| isAiStopped\)/);
    assert.match(aiAnalysisTabSrc, /adminEmergencyControls\.serviceUnavailableUserMessage/);
    assert.match(aiAnalysisTabSrc, /disabled=\{!aiAnalysisAccess\.allowed \|\| isAiStopped \|\| isRefreshingAnalysis\}/);
    assert.match(aiAnalysisTabSrc, /disabled=\{!monthlyReviewAccess\.allowed \|\| isAiStopped \|\| isRefreshingAnalysis\}/);
    assert.match(aiAnalysisTabSrc, /\{!isAiStopped && \(\s*<div className="grid grid-cols-2 sm:grid-cols-4/);

    assert.match(aiChatSectionSrc, /const isAiStopped = Boolean\(/);
    assert.match(aiChatSectionSrc, /currentReviewAccess\.reason === "service_unavailable"/);
    assert.match(aiChatSectionSrc, /disabled=\{isSubmittingAi \|\| !currentChatAccess\.allowed \|\| isAiStopped\}/);
    assert.match(aiChatSectionSrc, /disabled=\{!currentChatAccess\.allowed \|\| isAiStopped \|\| isSubmittingAi\}/);
    assert.match(aiChatSectionSrc, /adminEmergencyControls\.serviceUnavailableUserMessage/);

    assert.match(dashboardTabSrc, /const \{ canUse, checkAi, aiEmergencyStop \} = useSubscription\(\);/);
    assert.match(dashboardTabSrc, /if \(!canUseAiAnalysis \|\| isAiStopped\)/);

    assert.match(dashboardCardsSrc, /const \{ canUse, checkAi, aiEmergencyStop \} = useSubscription\(\);/);
    assert.match(dashboardCardsSrc, /if \(isAiStopped\)/);
    assert.match(dashboardCardsSrc, /adminEmergencyControls\.serviceUnavailableUserMessage/);
  });

  // Test U: Frozen AI/OCR/Worker/Server files untouched by emergency control UI
  await runTest("U: Frozen backend, worker, OCR, and AI engine files contain no admin UI hooks", () => {
    const frozenFiles = [
      "client/src/utils/aiChatEngine.ts",
      "client/src/utils/aiAnalysisEngine.ts",
      "shared/receiptOcrGemini.ts",
      "cloudflare-worker/src/index.ts",
      "server/routes.ts",
    ];
    for (const p of frozenFiles) {
      const src = read(p);
      assert.doesNotMatch(src, /admin_set_ai_emergency_controls|AdminEmergencyControls|setAdminAiEmergencyControl/);
    }
  });

  // Test V: Credit calculation math untouched
  await runTest("V: Credit calculation modules remain free of emergency control mutations", () => {
    for (const p of ["shared/ocrCredits.ts", "shared/aiCredits.ts"]) {
      const src = read(p);
      assert.doesNotMatch(src, /admin_set_ai_emergency_controls|AdminEmergencyControls/);
    }
  });

  // Test W: Admin API uses RPC only (no direct app_runtime_config update or service_role)
  await runTest("W: setAdminAiEmergencyControl uses RPC only without direct UPDATE or service_role", () => {
    const fnStart = adminApiSrc.indexOf("export async function setAdminAiEmergencyControl");
    const fnEnd = adminApiSrc.indexOf("export async function sendDeviceHeartbeat", fnStart);
    assert.ok(fnStart !== -1 && fnEnd !== -1);
    const fnBody = adminApiSrc.slice(fnStart, fnEnd);
    assert.match(fnBody, /supabase\.rpc\("admin_set_ai_emergency_controls"/);
    assert.doesNotMatch(fnBody, /\.from\(["']app_runtime_config["']\)/);
    assert.doesNotMatch(fnBody, /\.update\(/);
    assert.doesNotMatch(fnBody, /service_role|SUPABASE_SERVICE_ROLE_KEY/);
  });

  // Test X: Migrations 021–026 remain prepared & unexecuted structure intact
  await runTest("X: Migrations 021–026 exist and Migration 026 keeps strict privileges", () => {
    for (const file of [
      "supabase/migrations/021_ocr_anti_abuse_ledger.sql",
      "supabase/migrations/022_ocr_anti_abuse_credit_integration.sql",
      "supabase/migrations/023_ocr_anti_abuse_refund_integration.sql",
      "supabase/migrations/024_ocr_anti_abuse_current_month_backfill_tools.sql",
      "supabase/migrations/025_ocr_anti_abuse_purge_scheduler.sql",
      "supabase/migrations/026_emergency_ai_controls.sql",
    ]) {
      assert.ok(fs.existsSync(path.resolve(file)), `Missing migration file: ${file}`);
    }
    const mig026 = read("supabase/migrations/026_emergency_ai_controls.sql");
    assert.match(mig026, /CREATE OR REPLACE FUNCTION public\.admin_set_ai_emergency_controls/);
    assert.match(mig026, /REVOKE ALL ON FUNCTION public\.admin_set_ai_emergency_controls\(text, text\)\s+FROM PUBLIC, anon, service_role;/i);
    assert.match(mig026, /GRANT EXECUTE ON FUNCTION public\.admin_set_ai_emergency_controls\(text, text\)\s+TO authenticated;/i);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
