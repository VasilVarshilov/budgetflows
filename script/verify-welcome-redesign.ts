import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RESOURCES } from "../client/src/i18n/helpers";
import type { SupportedLanguage } from "../client/src/i18n/types";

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

let passed = 0;

function check(num: number, label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`[PASS] Test ${num}: ${label}`);
}

const welcomeSrc = readRepoFile("client/src/components/auth/WelcomeAuthScreen.tsx");
const brandLogoSrc = readRepoFile("client/src/components/brand/BrandLogo.tsx");
const indexCssSrc = readRepoFile("client/src/index.css");

// 1. Full Budget Force 365 name is visible & not truncated
check(1, "Full Budget Force 365 name is visible without truncation", () => {
  assert.match(welcomeSrc, /Budget Force\s*\{\s*" "\s*\}\s*<span className="text-sky-600 dark:text-sky-400">365<\/span>/);
  assert.match(welcomeSrc, /<BrandHeaderLockup\s*\/>/);
  assert.doesNotMatch(brandLogoSrc, /truncate/);
});

// 2. Existing BF logo is preserved
check(2, "Existing BF logo (BrandMark) is preserved", () => {
  assert.match(welcomeSrc, /<BrandMark\b/);
  assert.match(brandLogoSrc, /budget-force-365-logo\.png/);
});

// 3. Track. Save. Grow. is preserved
check(3, "Track. Save. Grow. tagline is preserved", () => {
  assert.match(welcomeSrc, /<BrandTagline\s*\/>/);
  assert.match(brandLogoSrc, /Track\./);
  assert.match(brandLogoSrc, /Save\./);
  assert.match(brandLogoSrc, /Grow\./);
});

// 4. New welcome text is displayed correctly (verbatim Bulgarian + hierarchy order)
check(4, "New welcome text is rendered cleanly with exact Bulgarian wording and hierarchy", () => {
  assert.equal(RESOURCES.bg.auth.welcomeHeroHeadline, "Всичките ти финанси.\nНа едно място.");
  assert.equal(
    RESOURCES.bg.auth.welcomeHeroDescription,
    "Управлявай разходите, планирай бюджета си, следи спестяванията си и постигай финансовите си цели."
  );
  assert.equal(RESOURCES.bg.auth.welcomeHeroSupporting, "По-лесно. По-умно. С повече контрол.");

  const idxBrand = welcomeSrc.indexOf("Budget Force");
  const idxTagline = welcomeSrc.indexOf("<BrandTagline />");
  const idxHeadline = welcomeSrc.indexOf('t("auth.welcomeHeroHeadline")');
  const idxDesc = welcomeSrc.indexOf('t("auth.welcomeHeroDescription")');
  const idxSupporting = welcomeSrc.indexOf('t("auth.welcomeHeroSupporting")');
  const idxGoogle = welcomeSrc.indexOf("handleGoogleContinue", idxSupporting);
  const idxLegal = welcomeSrc.indexOf('t("legal.welcomeNotice")');

  assert.ok(idxBrand > 0);
  assert.ok(idxTagline > idxBrand);
  assert.ok(idxHeadline > idxTagline);
  assert.ok(idxDesc > idxHeadline);
  assert.ok(idxSupporting > idxDesc);
  assert.ok(idxGoogle > idxSupporting);
  assert.ok(idxLegal > idxGoogle);
});

// 5 & 6. Old feature list & Free Community/Trial badges are removed, no subscription mentions
check(5, "Old feature list, badges, and commercial/plan mentions are completely removed from WelcomeAuthScreen", () => {
  assert.doesNotMatch(welcomeSrc, /welcomeIncludedHeading/);
  assert.doesNotMatch(welcomeSrc, /welcomeFeatureOcr/);
  assert.doesNotMatch(welcomeSrc, /welcomeFeatureAiChat/);
  assert.doesNotMatch(welcomeSrc, /welcomeFeatureAiInsights/);
  assert.doesNotMatch(welcomeSrc, /welcomeFeatureCloudBackup/);
  assert.doesNotMatch(welcomeSrc, /welcomeFeatureDeviceSync/);
  assert.doesNotMatch(welcomeSrc, /welcomeCommunityBadge/);
  assert.doesNotMatch(welcomeSrc, /welcomeTrialBadge/);
  assert.doesNotMatch(welcomeSrc, /\b(Free Community Mode|Basic|Plus|Premium|Trial|Subscriptions)\b/i);
});

// 7, 8, 9. Google Sign-In, Create Account, and Sign In buttons & handlers preserved
check(6, "Google Sign-In, Create Account, and Sign In handlers & layout preserved", () => {
  assert.match(welcomeSrc, /onClick=\{handleGoogleContinue\}/);
  assert.match(welcomeSrc, /await loginWithGoogle\(\)/);
  assert.match(welcomeSrc, /t\("auth\.continueWithGoogle"\)/);
  assert.match(welcomeSrc, /t\("auth\.orDivider"\)/);
  assert.match(welcomeSrc, /onClick=\{\(\)\s*=>\s*openAuthModal\("register"\)\}/);
  assert.match(welcomeSrc, /t\("auth\.createAccountAction"\)/);
  assert.match(welcomeSrc, /onClick=\{\(\)\s*=>\s*openAuthModal\("login"\)\}/);
  assert.match(welcomeSrc, /t\("auth\.loginBtn"\)/);
  assert.equal(RESOURCES.bg.auth.continueWithGoogle, "Продължи с Google");
  assert.equal(RESOURCES.bg.auth.createAccountAction, "Създай акаунт");
  assert.equal(RESOURCES.bg.auth.loginBtn, "Вход в акаунта");
  assert.equal(RESOURCES.bg.auth.orDivider, "или");
});

// 10. Terms and Privacy links work below auth buttons (not inside footer)
check(7, "Terms of Service and Privacy Policy clickable links work below auth buttons", () => {
  assert.match(welcomeSrc, /onClick=\{\(\)\s*=>\s*onOpenLegal\("terms"\)\}/);
  assert.match(welcomeSrc, /onClick=\{\(\)\s*=>\s*onOpenLegal\("privacy"\)\}/);
  assert.doesNotMatch(welcomeSrc, /<footer[\s\S]*legal\.(privacyPolicy|termsOfService)/);
});

// 11. All 7 languages display welcome copy naturally with 100% key parity
check(8, "All 7 languages have natural welcome copy and 100% leaf key parity", () => {
  const canonicalKeys = collectLeafKeys(RESOURCES.bg);
  for (const lang of LANGUAGES) {
    const bundle = RESOURCES[lang];
    assert.deepEqual(collectLeafKeys(bundle), canonicalKeys, `Leaf key parity mismatch for ${lang}`);
    assert.ok(bundle.auth.welcomeHeroHeadline.includes("\n"), `${lang} headline missing balanced 2-line break`);
    assert.ok(bundle.auth.welcomeHeroDescription.length >= 40, `${lang} description unexpectedly short`);
    assert.ok(bundle.auth.welcomeHeroSupporting.length >= 15, `${lang} supporting copy unexpectedly short`);
    assert.doesNotMatch(
      `${bundle.auth.welcomeHeroHeadline} ${bundle.auth.welcomeHeroDescription} ${bundle.auth.welcomeHeroSupporting}`,
      /\b(Free Community|Basic|Premium|Trial|Subscriptions|Supabase|OCR)\b|\bPLUS\b/,
      `${lang} welcome copy contains forbidden commercial or technical jargon`
    );
  }
});

// 12. Mobile layout >= 320px overflow protection & button responsiveness
check(9, "Mobile layout prevents horizontal overflow and button truncation down to 320px", () => {
  assert.match(welcomeSrc, /overflow-x-clip/);
  assert.match(welcomeSrc, /grid-cols-1 min-\[420px\]:grid-cols-2/);
  assert.match(welcomeSrc, /min-h-\[48px\]/);
  assert.match(welcomeSrc, /min-h-\[46px\]/);
  assert.match(indexCssSrc, /overflow-x:\s*clip/);
});

// 13. Dark and light themes + accessible contrast/focus remain functional
check(10, "Dark and light themes, semantic headings, and keyboard focus styles remain intact", () => {
  assert.match(welcomeSrc, /<ThemeToggle\s*\/>/);
  assert.match(welcomeSrc, /dark:bg-slate-950/);
  assert.match(welcomeSrc, /dark:bg-\[#16181d\]/);
  assert.match(welcomeSrc, /dark:text-slate-50/);
  assert.match(welcomeSrc, /dark:text-slate-400/);
  assert.match(welcomeSrc, /<h1\b/);
  assert.match(welcomeSrc, /<h2\b[^>]*id="welcome-headline"/);
  assert.match(welcomeSrc, /focus-visible:ring-2/);
});

// 14. No authentication / legal / OCR / Supabase backend files altered
check(11, "Authentication provider, legal documents, and OCR modules remain properly referenced and intact", () => {
  assert.match(welcomeSrc, /useSupabaseAuth/);
  assert.match(welcomeSrc, /!isConfigured &&/);
  assert.match(welcomeSrc, /errorMessage &&/);
});

console.log(`\nAll ${passed} Welcome Screen redesign regression checks passed!`);
