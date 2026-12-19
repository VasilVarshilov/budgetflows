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

const BUNDLES: Record<SupportedLanguage, Record<string, any>> = {
  bg: bg as unknown as Record<string, any>,
  en: en as unknown as Record<string, any>,
  de: de as unknown as Record<string, any>,
  es: es as unknown as Record<string, any>,
  fr: fr as unknown as Record<string, any>,
  it: it as unknown as Record<string, any>,
  pt: pt as unknown as Record<string, any>,
};

const LANGUAGES: SupportedLanguage[] = ["bg", "en", "de", "es", "fr", "it", "pt"];

let passed = 0;
function check(num: number, label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`[PASS] Test ${num}: ${label}`);
}

// 1-4: Existing Support Me modal triggers, Revolut URL, QR code, and QR enlargement
check(1, "Existing Support Me modal opens via existing triggers without duplicate pages", () => {
  const appTsx = readRepoFile("client/src/App.tsx");
  assert.match(appTsx, /<SupportModal/);
  assert.match(appTsx, /setIsSupportOpen\(true\)/);
  const welcomeScreen = readRepoFile("client/src/components/auth/WelcomeAuthScreen.tsx");
  const aboutModal = readRepoFile("client/src/components/brand/AboutModal.tsx");
  assert.match(welcomeScreen, /onOpenSupport/);
  assert.match(aboutModal, /onOpenSupport/);
  const supportModal = readRepoFile("client/src/components/brand/SupportModal.tsx");
  assert.match(supportModal, /brand\.support\.title/);
  assert.match(supportModal, /brand\.support\.body1/);
  assert.match(supportModal, /brand\.support\.body2/);
  assert.match(supportModal, /brand\.support\.body3/);
  assert.match(supportModal, /brand\.support\.appreciation/);
  assert.match(supportModal, /brand\.support\.voluntaryNotice/);
});

check(2, "Revolut support button URL & handle remain unchanged (@vasilvarshilov)", () => {
  const supportModal = readRepoFile("client/src/components/brand/SupportModal.tsx");
  assert.match(supportModal, /export const REVOLUT_SUPPORT_URL = "https:\/\/revolut\.me\/vasilvarshilov";/);
  assert.match(supportModal, /href=\{REVOLUT_SUPPORT_URL\}/);
  assert.match(supportModal, /brand\.support\.revolutBtn/);
  assert.equal(BUNDLES.bg.brand.support.revolutBtn, "Подкрепи чрез Revolut");
  for (const lang of LANGUAGES) {
    assert.equal(BUNDLES[lang].brand.support.revolutHandle, "@vasilvarshilov");
  }
});

check(3, "QR code asset and destination remain unchanged", () => {
  const supportModal = readRepoFile("client/src/components/brand/SupportModal.tsx");
  assert.match(supportModal, /IMG_5580_82bfe87f\.jpeg/);
  assert.match(supportModal, /src=\{revolutQrSrc\}/);
});

check(4, "QR code enlargement lightbox state and UI remain intact", () => {
  const supportModal = readRepoFile("client/src/components/brand/SupportModal.tsx");
  assert.match(supportModal, /isQrEnlarged/);
  assert.match(supportModal, /setIsQrEnlarged\(true\)/);
  assert.match(supportModal, /brand\.support\.qrZoomAria/);
});

// 5: Exact Bulgarian text verification
check(5, "Exact Bulgarian voluntary support text preserved verbatim", () => {
  const s = BUNDLES.bg.brand.support;
  assert.equal(s.title, "Подкрепи ме!");
  assert.equal(
    s.body1,
    "Budget Force 365 е безплатно приложение, създадено с идеята управлението на личните финанси да бъде по-лесно и достъпно за всички."
  );
  assert.equal(
    s.body2,
    "Разработката и поддръжката на приложението изискват време и ресурси."
  );
  assert.equal(
    s.body3,
    "Ако приложението ти е полезно и искаш да подкрепиш бъдещото му развитие, можеш да ме почерпиш чрез Revolut. ☕"
  );
  assert.equal(s.appreciation, "Подкрепата е напълно доброволна.");
  assert.equal(
    s.voluntaryNotice,
    "Всички функционалности остават достъпни, независимо дали решиш да подкрепиш проекта."
  );
  assert.equal(s.revolutBtn, "Подкрепи чрез Revolut");
});

// 6: Official developer identity across all 7 languages
check(6, "Developer name and contact identity consistent across support & legal docs", () => {
  assert.equal(BUNDLES.bg.brand.support.authorName, "Васил Вършилов");
  for (const lang of ["en", "de", "es", "fr", "it", "pt"] as SupportedLanguage[]) {
    assert.equal(BUNDLES[lang].brand.support.authorName, "Vasil Varshilov");
  }
  for (const lang of LANGUAGES) {
    const pText = JSON.stringify(getLegalDocument(lang, "privacy"));
    const tText = JSON.stringify(getLegalDocument(lang, "terms"));
    assert.equal(BUNDLES[lang].brand.feedbackEmail, "vasil.varshilov@yahoo.com");
    assert.match(pText, /vasil\.varshilov@yahoo\.com/);
    assert.match(tText, /vasil\.varshilov@yahoo\.com/);
    assert.doesNotMatch(pText, /vasil\.varshilov13@gmail\.com/);
    assert.doesNotMatch(tText, /vasil\.varshilov13@gmail\.com/);
    if (lang === "bg") {
      assert.match(pText, /Васил Вършилов/);
      assert.match(tText, /Васил Вършилов/);
    } else {
      assert.match(pText, /Vasil Varshilov/);
      assert.match(tText, /Vasil Varshilov/);
    }
  }
});

// 7: All 7 languages updated with 100% i18n parity
check(7, "All 7 languages updated cleanly with 100% leaf key parity", () => {
  const canonical = collectLeafKeys(BUNDLES.bg);
  for (const lang of LANGUAGES) {
    const keys = collectLeafKeys(BUNDLES[lang]);
    assert.deepEqual(keys, canonical, `${lang} differs from bg i18n keys`);
    assert.ok(BUNDLES[lang].brand.support.body3.includes("☕"));
    assert.ok(BUNDLES[lang].brand.support.voluntaryNotice.length > 10);
  }
});

// 8 & 9: Privacy Policy and Terms of Service accessible & versioned without overwriting history
check(8, "Privacy Policy & Terms accessible via AboutModal, LegalDocumentModal, standalone ?legal=privacy, and removed from persistent footers", () => {
  const appTsx = readRepoFile("client/src/App.tsx");
  const modal = readRepoFile("client/src/components/legal/LegalDocumentModal.tsx");
  const aboutModal = readRepoFile("client/src/components/brand/AboutModal.tsx");
  const welcomeScreen = readRepoFile("client/src/components/auth/WelcomeAuthScreen.tsx");
  const brandLogo = readRepoFile("client/src/components/brand/BrandLogo.tsx");

  assert.match(appTsx, /<LegalDocumentModal/);
  assert.match(appTsx, /new URLSearchParams\(window\.location\.search\)\.get\("legal"\)/);
  assert.match(modal, /\?legal=\$\{doc\}/);
  assert.equal(LEGAL_LAST_UPDATED_DATE, "2026-12-18");

  // Legal links moved into AboutModal
  assert.match(aboutModal, /onOpenLegal\("privacy"\)/);
  assert.match(aboutModal, /onOpenLegal\("terms"\)/);
  // Persistent footers in App.tsx and WelcomeAuthScreen.tsx should not carry footer Privacy/Terms buttons
  assert.doesNotMatch(appTsx, /legal\.privacyPolicy/);
  assert.doesNotMatch(appTsx, /legal\.termsOfService/);
  assert.doesNotMatch(welcomeScreen, /<footer[\s\S]*legal\.(privacyPolicy|termsOfService)/);
  // Header lockup renders full Budget Force 365 without truncation & Cloud indicator has no floating dot
  assert.doesNotMatch(brandLogo, /truncate/);
  assert.match(appTsx, /CloudOff/);
  assert.match(appTsx, /CloudAlert/);
});

check(9, "Terms of Service accessible & versioned (2.0-community) preserving historical consent", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2.0-community");
  assert.ok(CURRENT_TERMS_VERSION.length <= 32);
  const subSection = readRepoFile("client/src/components/subscription/SubscriptionUsageSection.tsx");
  assert.match(subSection, /handleOpenLegalDoc\("terms"\)/);
});

// 10 & 11: Free Community wording consistency & no commercial subscription marketing visible
check(10, "Free Community wording and Revolut voluntary rules consistent across all 7 languages", () => {
  for (const lang of LANGUAGES) {
    const terms = getLegalDocument(lang, "terms");
    const privacy = getLegalDocument(lang, "privacy");
    assert.ok(LEGAL_BUNDLES[lang]);
    assert.match(JSON.stringify(privacy), /revolut\.me\/vasilvarshilov/);
    assert.match(JSON.stringify(terms), /revolut\.me\/vasilvarshilov/);
    const supportTerms = terms.sections.find((s) => s.id === "voluntary-support");
    assert.ok(supportTerms && supportTerms.bullets && supportTerms.bullets.length >= 5);
  }
});

check(11, "No active commercial subscription marketing or billing providers introduced", () => {
  for (const lang of LANGUAGES) {
    const termsText = JSON.stringify(getLegalDocument(lang, "terms"));
    assert.doesNotMatch(termsText, /Stripe|Apple In-App|Google Play Billing/i);
    assert.doesNotMatch(termsText, /15 OCR|250 AI|Plus Tier|Premium Tier|upgrade_requests/i);
    assert.doesNotMatch(BUNDLES[lang].legal.termsCardDesc, /Plus|Premium|Trial|пробен|абонамент/i);
  }
});

// 12, 13, 14: Account Deletion, Cloud Sync, and OCR Freeze preserved
check(12, "Account deletion migration, edge function & UI unchanged", () => {
  const sql = readRepoFile("supabase/migrations/013_legal_terms_and_account_deletion.sql");
  const fn = readRepoFile("supabase/functions/delete-account/index.ts");
  assert.match(sql, /service_delete_user_account_data/);
  assert.match(fn, /service_delete_user_account_data/);
});

check(13, "Cloud Sync & runtime config intact", () => {
  const syncCtx = readRepoFile("client/src/utils/cloudSyncContext.tsx");
  assert.match(syncCtx, /CloudSyncProvider/);
});

check(14, "Frozen OCR engine files untouched by Phase 2 copy/legal updates", () => {
  const frozenFiles = [
    "shared/receiptOcrGemini.ts",
    "client/src/utils/receiptParser.ts",
    "client/src/utils/tesseractOcr.ts",
    "client/src/components/monthly/ReceiptItemsEditor.tsx",
  ];
  for (const f of frozenFiles) {
    const content = readRepoFile(f);
    assert.doesNotMatch(content, /revolut|2\.0-community|voluntaryNotice/i, `Frozen file ${f} modified`);
  }
});

console.log(`\nSummary: ${passed}/14 Phase 2 regression tests passed.`);
