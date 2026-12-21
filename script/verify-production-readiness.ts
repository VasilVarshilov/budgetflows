import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LEGAL_BUNDLES, getLegalDocument } from "../client/src/components/legal/legalContent";
import {
  CURRENT_TERMS_VERSION,
  LEGAL_LAST_UPDATED_DATE,
} from "../client/src/components/legal/legalTypes";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";
import type { SupportedLanguage } from "../client/src/i18n/types";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

const LANGUAGES: SupportedLanguage[] = ["en", "bg", "de", "es", "fr", "it", "pt"];
const RESOURCES: Record<SupportedLanguage, Record<string, unknown>> = {
  bg: bg as unknown as Record<string, unknown>,
  en: en as unknown as Record<string, unknown>,
  de: de as unknown as Record<string, unknown>,
  es: es as unknown as Record<string, unknown>,
  fr: fr as unknown as Record<string, unknown>,
  it: it as unknown as Record<string, unknown>,
  pt: pt as unknown as Record<string, unknown>,
};

check("Legal constants and 7-language bundles exist cleanly", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2.0-community");
  assert.equal(LEGAL_LAST_UPDATED_DATE, "2026-12-20");
  for (const lang of LANGUAGES) {
    assert.ok(LEGAL_BUNDLES[lang], `Missing bundle for ${lang}`);
    const privacy = getLegalDocument(lang, "privacy");
    const terms = getLegalDocument(lang, "terms");
    assert.equal(privacy.sections.length, 12, `Expected 12 privacy sections in ${lang}`);
    assert.equal(terms.sections.length, 19, `Expected 19 terms sections in ${lang}`);
  }
});

check("Privacy Policy and Terms resolve all placeholders and disclose verified operator, West EU Supabase region, CPDP, Drive appDataFolder, Revolut, and tracker disavowals across all 7 languages", () => {
  for (const lang of LANGUAGES) {
    const privacyText = JSON.stringify(getLegalDocument(lang, "privacy"));
    const termsText = JSON.stringify(getLegalDocument(lang, "terms"));
    const combined = `${privacyText}\n${termsText}`;

    assert.doesNotMatch(combined, /\[PLACEHOLDER:/i, `${lang}: unresolved [PLACEHOLDER: ...] markers remain`);
    assert.doesNotMatch(combined, /Standard Contractual Clauses|\bSCCs?\b/i, `${lang}: unverified blanket SCC claim found`);
    assert.match(combined, /GitHub Pages/i, `${lang}: missing GitHub Pages disclosure`);
    assert.match(combined, /Supabase/i, `${lang}: missing Supabase disclosure`);
    assert.match(privacyText, /West EU/i, `${lang}: missing Supabase West EU disclosure`);
    assert.match(privacyText, /eu-west-1/, `${lang}: missing Supabase eu-west-1 region disclosure`);
    assert.match(privacyText, /https:\/\/cpdp\.bg\//, `${lang}: missing CPDP website`);
    assert.match(privacyText, /kzld@cpdp\.bg/, `${lang}: missing CPDP email`);
    assert.match(combined, /Cloudflare/i, `${lang}: missing Cloudflare disclosure`);
    assert.match(combined, /budgetflows/, `${lang}: missing budgetflows Worker identity`);
    assert.match(combined, /Gemini/i, `${lang}: missing Gemini OCR disclosure`);
    assert.match(combined, /appDataFolder/, `${lang}: missing Google Drive appDataFolder disclosure`);
    assert.match(combined, /Google.?Drive/i, `${lang}: missing Google Drive disclosure`);
    assert.match(combined, /Revolut/i, `${lang}: missing Revolut disclosure`);
    assert.match(combined, /vasil\.varshilov@yahoo\.com/, `${lang}: missing controller contact email`);
    assert.doesNotMatch(combined, /vasil\.varshilov13@gmail\.com/, `${lang}: stale admin email leaked into legal docs`);
    if (lang === "bg") {
      assert.match(combined, /Васил Вършилов/, "bg: missing Cyrillic operator name");
      assert.match(combined, /Пловдив, България/, "bg: missing Plovdiv, Bulgaria");
      assert.match(
        privacyText,
        /Основната база данни на Budget Force 365 се хоства чрез Supabase в региона West EU \(Ирландия\), Европейски съюз\./,
        "bg: missing verbatim Supabase West EU (Ireland) sentence"
      );
      assert.match(
        privacyText,
        /Budget Force 365 използва технически и диагностични логове за осигуряване на сигурността, установяване на грешки и поддържане на нормалната работа на приложението\./,
        "bg: missing verbatim technical logs retention base sentence"
      );
    } else {
      assert.match(combined, /Vasil Varshilov/, `${lang}: missing Latin operator name`);
      assert.match(combined, /Plovdiv/, `${lang}: missing Plovdiv location`);
    }
    if (lang === "en") {
      assert.match(
        privacyText,
        /The primary database of Budget Force 365 is hosted through Supabase in the West EU \(Ireland\) region, European Union\./,
        "en: missing verbatim Supabase West EU (Ireland) sentence"
      );
    }

    // Ensure analytics disavowal section explicitly names and disavows trackers
    assert.match(privacyText, /Google Analytics/i, `${lang}: missing Google Analytics disavowal`);
    assert.match(privacyText, /Meta Pixel/i, `${lang}: missing Meta Pixel disavowal`);
    assert.match(privacyText, /Mixpanel/i, `${lang}: missing Mixpanel disavowal`);
    const noTrackersSection = getLegalDocument(lang, "privacy").sections.find(
      (s) => s.id === "no-trackers"
    );
    assert.ok(noTrackersSection, `${lang}: missing no-trackers section`);
    const noTrackersBody = noTrackersSection.paragraphs.join(" ");
    assert.match(
      noTrackersBody,
      /(does not include|не включва|не използва|не съдържа|bindet ausdrücklich kein|verwendet keine|weder|strictly excludes|no incluye|no utiliza|n'utilise|n'inclut aucun|n'inclut|non utilizza|non include|não inclui|não utiliza)/i,
      `${lang}: missing explicit disavowal verb in no-trackers section`
    );

    // Terms Free Community & voluntary support sections
    assert.ok(
      getLegalDocument(lang, "terms").sections.some((s) => s.id === "free-service"),
      `${lang}: missing free-service Terms section`
    );
    assert.ok(
      getLegalDocument(lang, "terms").sections.some((s) => s.id === "voluntary-support"),
      `${lang}: missing voluntary-support Terms section`
    );
    assert.ok(
      getLegalDocument(lang, "terms").sections.some((s) => s.id === "technical-limits"),
      `${lang}: missing technical-limits Terms section`
    );
    assert.doesNotMatch(termsText, /15 OCR|250 AI|upgrade_requests/i, `${lang}: commercial plan quota marketing leaked into Terms`);
  }
});

check("All 7 i18n resource bundles have 100% leaf key parity with canonical bg schema", () => {
  const canonicalKeys = collectLeafKeys(RESOURCES.bg);
  assert.ok(canonicalKeys.includes("auth.termsConsentRequired"));
  assert.ok(canonicalKeys.includes("legal.privacyPolicy"));
  assert.ok(canonicalKeys.includes("legal.termsOfService"));
  assert.ok(canonicalKeys.includes("accountDeletion.finalConfirmBtn"));
  assert.ok(canonicalKeys.includes("subscription.upgradeHistoryTitle"));

  for (const lang of LANGUAGES) {
    const langKeys = collectLeafKeys(RESOURCES[lang]);
    const missing = canonicalKeys.filter((k) => !langKeys.includes(k));
    const extra = langKeys.filter((k) => !canonicalKeys.includes(k));
    assert.deepEqual(missing, [], `${lang} is missing keys: ${missing.join(", ")}`);
    assert.deepEqual(extra, [], `${lang} has extra keys: ${extra.join(", ")}`);
  }
});

check("Signup Terms consent is unchecked by default and enforced via server RPC + TermsAcceptanceGate", () => {
  const authModal = readRepoFile("client/src/components/auth/AuthModal.tsx");
  assert.match(authModal, /useState\(false\)/, "termsAccepted must default to false");
  assert.match(authModal, /termsConsentRequired/, "Must enforce consent error before register");
  assert.match(authModal, /mode === "register"/, "Consent checkbox shown on register");

  const termsGate = readRepoFile("client/src/components/auth/TermsAcceptanceGate.tsx");
  assert.match(termsGate, /useState\(false\)/, "TermsAcceptanceGate checkbox must default to false");
  assert.match(termsGate, /recordTermsAcceptance/);

  const authCtx = readRepoFile("client/src/utils/supabaseAuthContext.tsx");
  assert.doesNotMatch(authCtx, /PENDING_TERMS_VERSION_KEY/);
  assert.doesNotMatch(authCtx, /PENDING_TERMS_ACCEPTED_AT_KEY/);
  assert.match(authCtx, /POST_REAUTH_TAB_KEY/);
  assert.match(authCtx, /termsAccepted/);

  const profileSvc = readRepoFile("client/src/utils/supabaseProfileService.ts");
  assert.match(profileSvc, /accept_current_user_terms/);
  assert.match(profileSvc, /invokeDeleteAccountEdgeFunction/);

  const serverRoutes = readRepoFile("server/routes.ts");
  assert.match(serverRoutes, /ACCOUNT_DELETION_IN_PROGRESS/);
  assert.doesNotMatch(serverRoutes, /req\.body\??\.termsAcceptedAt/);
});

check("Migration 013 implements secure Terms tracking, keyed tombstone, admin protection, and service_role erasure RPCs", () => {
  const sql = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
  assert.match(sql, /ADD COLUMN terms_version text NULL/i);
  assert.match(sql, /ADD COLUMN terms_accepted_at timestamptz NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.account_deletion_logs/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.account_deletion_requests/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.terms_acceptance_history/i);
  assert.match(sql, /REVOKE ALL ON public\.account_deletion_logs FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.accept_current_user_terms/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.service_delete_user_account_data/i);
  assert.match(sql, /bf_protect_profile_terms_integrity/i);
  assert.match(sql, /auth\.role\(\) IS DISTINCT FROM 'service_role'/i);
  assert.match(sql, /ADMIN_ACCOUNT_PROTECTED/);
  assert.match(sql, /vasil\.varshilov13@gmail\.com/);
  assert.match(sql, /sha256\(/i);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.service_delete_user_account_data\(uuid, text\) FROM PUBLIC, anon, authenticated/i
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.service_delete_user_account_data\(uuid, text\) TO service_role/i
  );
});

check("Edge Function delete-account enforces strict CORS, cross-user rejection, admin protection, recent reauth, and ordered durable purge", () => {
  const fn = readRepoFile("supabase/functions/delete-account/index.ts");
  assert.doesNotMatch(fn, /\.endsWith\("\.run\.app"\)/);
  assert.match(fn, /CORS_ORIGIN_FORBIDDEN/);
  assert.match(fn, /CROSS_USER_TARGET_FORBIDDEN/);
  assert.match(fn, /adminClient\.auth\.getUser\(accessToken\)/);
  assert.match(fn, /acknowledgedIrreversible !== true/);
  assert.match(fn, /confirmationText \|\| ""\)\.trim\(\) !== "DELETE"/);
  assert.match(fn, /ADMIN_ACCOUNT_PROTECTED/);
  assert.match(fn, /REAUTH_MAX_AGE_SECONDS = 600/);
  assert.match(fn, /service_check_and_record_reauth_attempt/);
  assert.match(fn, /signInWithPassword/);
  assert.match(fn, /INVALID_PASSWORD/);
  const beginIdx = fn.indexOf("service_begin_account_deletion");
  const storageIdx = fn.indexOf("await purgeUserStorageAcrossAllBuckets(");
  const rpcIdx = fn.indexOf("service_delete_user_account_data");
  const authDelIdx = fn.indexOf("adminClient.auth.admin.deleteUser");
  const finalizeIdx = fn.indexOf("service_finalize_account_deletion");
  assert.ok(
    beginIdx > 0 &&
      storageIdx > beginIdx &&
      rpcIdx > storageIdx &&
      authDelIdx > rpcIdx &&
      finalizeIdx > authDelIdx,
    "Deletion order must be begin -> storage cleanup -> DB RPC -> Auth deleteUser -> finalize"
  );
});

check("Account Deletion UI, Subscription Management tabs, Legal Modal, and App wiring are intact", () => {
  const deletionCard = readRepoFile("client/src/components/subscription/AccountDeletionCard.tsx");
  assert.match(deletionCard, /REAUTH_WINDOW_SECONDS = 600/);
  assert.doesNotMatch(deletionCard, /parseJwtIssuedAtSeconds/);
  assert.match(deletionCard, /isAdmin/);
  assert.match(deletionCard, /confirmInput\.trim\(\) === "DELETE"/);
  assert.match(deletionCard, /accountDeletion\.googleDriveWarning/);
  assert.match(deletionCard, /showFinalConfirmModal/);

  const subSection = readRepoFile("client/src/components/subscription/SubscriptionUsageSection.tsx");
  assert.match(subSection, /"subscription" \| "account" \| "legal"/);
  assert.match(subSection, /upgradeHistoryTitle/);
  assert.match(subSection, /trialEligibilityLabel/);
  assert.match(subSection, /AccountDeletionCard/);

  const appTsx = readRepoFile("client/src/App.tsx");
  assert.match(appTsx, /TermsAcceptanceGate/);
  assert.match(appTsx, /LegalDocumentModal/);
  assert.match(appTsx, /onOpenLegal=\{\(doc\) =>/);
  assert.match(appTsx, /new URLSearchParams\(window\.location\.search\)\.get\("legal"\)/);
  assert.match(appTsx, /budgetflows:open-legal/);
  assert.match(appTsx, /POST_REAUTH_TAB_KEY/);
  assert.match(appTsx, /onOpenAccount=\{\(\) => \{/);
});

check("CI workflow hardening, Dependabot config, and preserved Cloudflare Worker config are verified", () => {
  const backupYml = readRepoFile(".github/workflows/supabase-backup.yml");
  assert.doesNotMatch(backupYml, /version:\s*latest/, "supabase/setup-cli must not float on latest");
  assert.match(backupYml, /version:\s*"3\.6\.0"/, "supabase/setup-cli should be pinned to 3.6.0");

  const dependabot = readRepoFile(".github/dependabot.yml");
  assert.match(dependabot, /package-ecosystem:\s*"npm"/);
  assert.match(dependabot, /directory:\s*"\/cloudflare-worker"/);
  assert.match(dependabot, /package-ecosystem:\s*"github-actions"/);

  const wrangler = readRepoFile("cloudflare-worker/wrangler.toml");
  assert.match(wrangler, /name\s*=\s*"budgetflows"/, "Cloudflare Worker production name must remain budgetflows");
});

console.log(`\nALL ${passed} PRODUCTION READINESS CHECKS PASSED.`);
