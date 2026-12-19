import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { APP_FEATURES_CONFIG } from "../client/src/config/appFeatures";
import { getIntlLocale, RESOURCES } from "../client/src/i18n/helpers";
import { LANGUAGE_OPTIONS, type SupportedLanguage } from "../client/src/i18n/types";
import { resolveOcrNextAvailabilityMessage } from "../client/src/utils/ocrAvailabilityMessage";

const LANGUAGES: readonly SupportedLanguage[] = ["bg", "en", "de", "es", "fr", "it", "pt"];
const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
    const next = prefix ? `${prefix}.${key}` : key;
    keys.push(...collectLeafKeys((obj as Record<string, unknown>)[key], next));
  }
  return keys;
}

function getNestedValue(obj: unknown, dotPath: string): unknown {
  return dotPath.split(".").reduce<unknown>((acc, part) => {
    if (acc && typeof acc === "object" && !Array.isArray(acc)) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, obj);
}

function makeTranslator(lang: SupportedLanguage) {
  const bundle = RESOURCES[lang];
  return (key: string, params?: Record<string, string | number>): string => {
    const raw = getNestedValue(bundle, key);
    if (typeof raw !== "string") return key;
    if (!params) return raw;
    return raw.replace(/\{(\w+)\}/g, (_match, name) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : `{${name}}`
    );
  };
}

let passed = 0;
function check(num: number, label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`[PASS] Test ${num}: ${label}`);
}

const settingsSrc = readRepoFile("client/src/components/subscription/SubscriptionUsageSection.tsx");
const i18nIndexSrc = readRepoFile("client/src/i18n/index.tsx");
const switcherSrc = readRepoFile("client/src/components/ui/LanguageSwitcher.tsx");
const aboutSrc = readRepoFile("client/src/components/brand/AboutModal.tsx");
const gateSrc = readRepoFile("client/src/components/subscription/FeatureGateNotice.tsx");
const scanSrc = readRepoFile("client/src/components/monthly/ScanReceiptModal.tsx");

// 1. Settings language selector reuses single I18nProvider state & persists across reload/header sync
check(1, "Settings language selector reuses single useI18n state and stays synced with header switcher", () => {
  assert.match(settingsSrc, /const\s*\{\s*t,\s*language,\s*setLanguage,\s*options\s*\}\s*=\s*useI18n\(\)/);
  assert.match(settingsSrc, /id="settings-language-select"/);
  assert.match(settingsSrc, /value=\{language\}/);
  assert.match(settingsSrc, /onChange=\{\(e\)\s*=>\s*setLanguage\(e\.target\.value as SupportedLanguage\)\}/);
  assert.match(settingsSrc, /options\.map/);
  // No duplicate language state in Settings
  assert.doesNotMatch(settingsSrc, /useState<SupportedLanguage>/);
  // Header switcher & i18n provider share same persistence mechanism
  assert.match(switcherSrc, /useI18n\(\)/);
  assert.match(i18nIndexSrc, /setStoredLanguage/);
  assert.match(i18nIndexSrc, /syncLanguageToAccountSettings/);
});

// 2. All 7 languages supported in LanguageSwitcher + Settings
check(2, "All 7 supported languages present with localized language.settingsDesc", () => {
  assert.deepEqual(
    LANGUAGE_OPTIONS.map((opt) => opt.code).sort(),
    [...LANGUAGES].sort()
  );
  for (const lang of LANGUAGES) {
    assert.ok(RESOURCES[lang].language.label.trim().length > 0);
    assert.ok(RESOURCES[lang].language.settingsDesc.trim().length > 0);
  }
});

// 3. AboutModal Main App Features button, back/close navigation, and centralized config
check(3, "AboutModal opens Main App Features from centralized APP_FEATURES_CONFIG and resets cleanly", () => {
  assert.equal(RESOURCES.bg.brand.aboutFeaturesBtn, "Основни функционалности на приложението");
  assert.equal(RESOURCES.en.brand.aboutFeaturesBtn, "Main App Features");
  assert.match(aboutSrc, /APP_FEATURES_CONFIG/);
  assert.match(aboutSrc, /t\("brand\.aboutFeaturesBtn"\)/);
  assert.match(aboutSrc, /t\("brand\.aboutFeaturesBackBtn"\)/);
  assert.match(aboutSrc, /setShowFeatures\(true\)/);
  assert.match(aboutSrc, /setShowFeatures\(false\)/);
  assert.match(aboutSrc, /overflow-y-auto/);
});

// 4. All 19 verified features exist in centralized config and avoid DB/RPC/table jargon
check(4, "Centralized APP_FEATURES_CONFIG covers all 19 implemented features with clean user-facing copy", () => {
  const expectedIds = [
    "incomeExpenses",
    "budgets",
    "savingsGoals",
    "emergencyFund",
    "financialCalendar",
    "reportsStatistics",
    "receiptOcr",
    "aiChat",
    "aiAnalysis",
    "monthlyAiReview",
    "homeInventory",
    "inventoryAnalytics",
    "addInventoryFromExpenses",
    "shoppingChecklist",
    "googleDriveBackup",
    "dataImportExport",
    "supabaseCloudSync",
    "multiDeviceAccess",
    "notifications",
  ];
  assert.deepEqual(
    APP_FEATURES_CONFIG.map((f) => f.id),
    expectedIds
  );

  const forbiddenJargon = /\b(rpc|sql|postgres|pgvector|localstorage|supabase_user|ocr_daily_usage|migration|jsonb)\b/i;
  for (const lang of LANGUAGES) {
    const t = makeTranslator(lang);
    assert.ok(t("brand.featuresList.subtitle").length > 10);
    for (const feat of APP_FEATURES_CONFIG) {
      const title = t(feat.titleKey);
      const desc = t(feat.descriptionKey);
      assert.notEqual(title, feat.titleKey, `Missing ${feat.titleKey} in ${lang}`);
      assert.notEqual(desc, feat.descriptionKey, `Missing ${feat.descriptionKey} in ${lang}`);
      assert.doesNotMatch(title, forbiddenJargon);
      assert.doesNotMatch(desc, forbiddenJargon);
    }
  }
});

// 5. OCR exhausted messages remove "безплатно" / "free" across all 7 languages
check(5, "OCR exhausted messages remove 'безплатно' / 'free' across all 7 languages", () => {
  assert.equal(
    RESOURCES.bg.ocr.noCreditsRemainingErr,
    "Използвахте всички налични сканирания на касови бележки. Следващото сканиране ще бъде налично утре."
  );
  assert.equal(
    RESOURCES.en.ocr.noCreditsRemainingErr,
    "You have used all your available receipt scans. Your next scan will become available tomorrow."
  );

  const forbiddenFreePattern = /\b(free|безплат\p{L}*|kostenlos\p{L}*|gratuit\p{L}*|gratuito|gratuita|gratis)\b/iu;
  for (const lang of LANGUAGES) {
    const ocr = RESOURCES[lang].ocr;
    for (const key of [
      "freeLimitReachedErr",
      "dailyLimitReachedErr",
      "noCreditsRemainingErr",
      "noCreditsRemainingOnDateErr",
    ] as const) {
      assert.doesNotMatch(ocr[key], forbiddenFreePattern, `${lang}.ocr.${key} must not contain free/безплатно`);
    }
  }
});

// 6. OCR exhausted dialog removes "(10 / 10)" confusing counter badge and uses "Затвори" / "Close"
check(6, "FeatureGateNotice uses scansAvailableLabel without fraction and renders Close button", () => {
  assert.equal(RESOURCES.bg.subscription.scansAvailableLabel, "Налични сканирания");
  assert.equal(RESOURCES.en.subscription.scansAvailableLabel, "Available scans");
  assert.equal(RESOURCES.bg.common.close, "Затвори");
  assert.equal(RESOURCES.en.common.close, "Close");

  assert.match(gateSrc, /t\("subscription\.scansAvailableLabel"\)/);
  assert.match(gateSrc, /t\("subscription\.scansUsedThisMonthSummary"/);
  assert.doesNotMatch(gateSrc, /t\("subscription\.creditsAvailableNow"\)/);
  // Close button used for limitReached / community modal instead of notNowBtn
  assert.match(gateSrc, /isCommunity \|\| isLimitReached[\s\S]*t\("common\.close"\)/);
});

// 7. Authoritative server date logic: tomorrow vs later month-end / custom date
check(7, "resolveOcrNextAvailabilityMessage respects authoritative server nextCreditAt/monthlyResetAt dates", () => {
  const bgT = makeTranslator("bg");
  const enT = makeTranslator("en");
  const now = new Date("2026-04-10T14:30:00.000Z");

  // Case A: server next_credit_at is tomorrow UTC -> shows tomorrow copy
  const tomorrowMsgBg = resolveOcrNextAvailabilityMessage({
    nextCreditAt: "2026-04-11T00:00:00.000Z",
    monthlyResetAt: "2026-05-01T00:00:00.000Z",
    usedCredits: 10,
    monthlyMaxCredits: 30,
    locale: getIntlLocale("bg"),
    t: bgT,
    now,
  });
  assert.equal(tomorrowMsgBg, RESOURCES.bg.ocr.noCreditsRemainingErr);

  // Case B: monthly cap exhausted (e.g. Apr 29 used 30/30) -> prefers monthlyResetAt (May 1), displaying May 1 date instead of "tomorrow"
  const apr29 = new Date("2026-04-29T14:30:00.000Z");
  const may1Msg = resolveOcrNextAvailabilityMessage({
    nextCreditAt: "2026-04-30T00:00:00.000Z",
    monthlyResetAt: "2026-05-01T00:00:00.000Z",
    usedCredits: 30,
    monthlyMaxCredits: 30,
    locale: getIntlLocale("en"),
    t: enT,
    now: apr29,
  });
  assert.match(may1Msg, /May 1, 2026/);
  assert.doesNotMatch(may1Msg, /tomorrow/i);

  // Case C: server next_credit_at is multiple days in the future -> shows exact date, not "tomorrow"
  const futureMsgEn = resolveOcrNextAvailabilityMessage({
    nextCreditAt: "2026-04-15T00:00:00.000Z",
    monthlyResetAt: "2026-05-01T00:00:00.000Z",
    usedCredits: 10,
    monthlyMaxCredits: 30,
    locale: getIntlLocale("en"),
    t: enT,
    now,
  });
  assert.match(futureMsgEn, /April 15, 2026/);
  assert.doesNotMatch(futureMsgEn, /tomorrow/i);

  const futureMsgBg = resolveOcrNextAvailabilityMessage({
    nextCreditAt: "2026-04-15T00:00:00.000Z",
    monthlyResetAt: "2026-05-01T00:00:00.000Z",
    usedCredits: 10,
    monthlyMaxCredits: 30,
    locale: getIntlLocale("bg"),
    t: bgT,
    now,
  });
  assert.match(futureMsgBg, /15 април 2026/);
  assert.doesNotMatch(futureMsgBg, /утре/i);

  // Wired into both FeatureGateNotice and ScanReceiptModal
  assert.match(gateSrc, /resolveOcrNextAvailabilityMessage/);
  assert.match(scanSrc, /resolveOcrNextAvailabilityMessage/);
});

// 8. 100% i18n leaf-key parity across all 7 languages
check(8, "All 7 language bundles share identical leaf key structure", () => {
  const baseKeys = collectLeafKeys(RESOURCES.bg);
  for (const lang of LANGUAGES) {
    const langKeys = collectLeafKeys(RESOURCES[lang]);
    assert.deepEqual(langKeys, baseKeys, `Key mismatch in ${lang}`);
  }
});

console.log(`\nALL ${passed} SETTINGS / ABOUT / OCR UX VERIFICATION TESTS PASSED.`);
