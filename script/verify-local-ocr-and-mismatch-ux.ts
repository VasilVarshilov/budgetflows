import fs from "node:fs";
import path from "node:path";
import { bg } from "../client/src/i18n/resources/bg";
import { en } from "../client/src/i18n/resources/en";
import { de } from "../client/src/i18n/resources/de";
import { es } from "../client/src/i18n/resources/es";
import { fr } from "../client/src/i18n/resources/fr";
import { it } from "../client/src/i18n/resources/it";
import { pt } from "../client/src/i18n/resources/pt";
import {
  resolveAuthoritativeOcrAvailabilityDate,
  resolveOcrNextAvailabilityMessage,
} from "../client/src/utils/ocrAvailabilityMessage";
import { validateReceiptTotals } from "../client/src/utils/receiptParser";

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    console.log(`PASS: ${label}`);
    passed++;
  } else {
    console.error(`FAIL: ${label}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

function collectLeafKeys(obj: Record<string, any>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const scanModalSrc = read("client/src/components/monthly/ScanReceiptModal.tsx");
const itemsEditorSrc = read("client/src/components/monthly/ReceiptItemsEditor.tsx");
const expensesTabSrc = read("client/src/components/monthly/MonthlyExpensesTab.tsx");
const featureGateSrc = read("client/src/components/subscription/FeatureGateNotice.tsx");
const tesseractSrc = read("client/src/utils/tesseractOcr.ts");

// 1. Existing Tesseract utility preserved and reused
assert(
  tesseractSrc.includes("export async function runClientOcr(") &&
    !tesseractSrc.includes("gemini") &&
    !tesseractSrc.includes("/api/ocr/receipt"),
  "1. Existing tesseractOcr.ts runs locally without Gemini or API calls"
);

// Extract runLocalOnlyScanWorkflow body safely for targeted assertions
const localWorkflowStart = scanModalSrc.indexOf("const runLocalOnlyScanWorkflow = async");
const localWorkflowEnd = scanModalSrc.indexOf("const handleProceedFromPreview = () =>");
assert(
  localWorkflowStart !== -1 && localWorkflowEnd > localWorkflowStart,
  "2. runLocalOnlyScanWorkflow exists cleanly inside ScanReceiptModal"
);
const localWorkflowBody = scanModalSrc.slice(localWorkflowStart, localWorkflowEnd);

// 2. Local OCR never calls Gemini, Worker API, AI features, or consumes credits
assert(
  localWorkflowBody.includes("runClientOcr(") &&
    localWorkflowBody.includes("parseReceiptTextLocally(") &&
    !localWorkflowBody.includes("fetch(") &&
    !localWorkflowBody.includes("ocrEndpoint") &&
    !localWorkflowBody.includes("consumeOcrUsage") &&
    !localWorkflowBody.includes("syncServerConsumedOcrUsage") &&
    !localWorkflowBody.includes("checkOcrAccess") &&
    !localWorkflowBody.includes("GEMINI_RECEIPT_MODELS"),
  "3. Local OCR reuses runClientOcr + parseReceiptTextLocally with zero Gemini/Worker calls and zero credit consumption"
);

// 3. Failure path preserves image, avoids Gemini fallback, goes to review for manual entry
assert(
  localWorkflowBody.includes("ocrFailed") &&
    localWorkflowBody.includes('ocrResult.languagesUsed === "timeout"') &&
    localWorkflowBody.includes('ocrResult.languagesUsed === "error"') &&
    localWorkflowBody.includes("ocrRawText.trim().length === 0") &&
    localWorkflowBody.includes('setLocalNoAiError(t("ocr.localNoAiFailedErr"))') &&
    localWorkflowBody.includes('setStep("review")') &&
    !localWorkflowBody.includes("setImagePreview(null)"),
  "4. Local OCR failure/timeout/empty text preserves image and routes cleanly to manual review without calling Gemini"
);

// 4. Exhausted credits dialog in both entry points (MonthlyExpensesTab & ScanReceiptModal)
assert(
  expensesTabSrc.includes("scanModalInitialEngine") &&
    expensesTabSrc.includes("onScanWithoutAi") &&
    expensesTabSrc.includes('initialScanEngine={scanModalInitialEngine}') &&
    featureGateSrc.includes('t("ocr.quotaDialogTitle")') &&
    featureGateSrc.includes('t("ocr.scanWithoutAiBtn")') &&
    featureGateSrc.includes("resolveAuthoritativeOcrAvailabilityDate"),
  "5. MonthlyExpensesTab + FeatureGateNotice offer Scan without AI with authoritative availability date when OCR credits are exhausted"
);

assert(
  scanModalSrc.includes("setQuotaExhaustedDialog(ocrAccess)") &&
    scanModalSrc.includes('aria-labelledby="ocr-quota-exhausted-title"') &&
    scanModalSrc.includes("resolveAuthoritativeOcrAvailabilityDate") &&
    scanModalSrc.includes("runLocalOnlyScanWorkflow(prepared)"),
  "6. ScanReceiptModal preview/scan shows accessible OCR Quota Exhausted dialog with Scan without AI and authoritative date"
);

// 5. Authoritative date helper never hardcodes tomorrow
const authDateFarFuture = resolveAuthoritativeOcrAvailabilityDate({
  nextCreditAt: "2027-01-01T00:00:00.000Z",
  monthlyResetAt: "2027-01-01T00:00:00.000Z",
  usedCredits: 31,
  monthlyMaxCredits: 31,
  locale: "en-GB",
});
assert(
  Boolean(authDateFarFuture && authDateFarFuture.includes("2027") && authDateFarFuture.includes("January")),
  "7. Authoritative availability date formats exact Supabase UTC date (not hardcoded tomorrow)",
  String(authDateFarFuture)
);

const authDateNull = resolveAuthoritativeOcrAvailabilityDate({
  nextCreditAt: null,
  monthlyResetAt: null,
  usedCredits: 10,
  monthlyMaxCredits: 31,
  locale: "bg-BG",
});
assert(
  authDateNull === null,
  "8. Authoritative availability date returns null when server timestamp is missing (never guesses tomorrow)"
);

// Ensure resolveOcrNextAvailabilityMessage still works identically
const msgFuture = resolveOcrNextAvailabilityMessage({
  nextCreditAt: "2027-01-01T00:00:00.000Z",
  monthlyResetAt: "2027-01-01T00:00:00.000Z",
  usedCredits: 31,
  monthlyMaxCredits: 31,
  locale: "en-GB",
  t: (k, params) => `${k}:${params?.date || ""}`,
  now: new Date("2026-12-19T12:00:00.000Z"),
});
assert(
  msgFuture.includes("ocr.noCreditsRemainingOnDateErr") && msgFuture.includes("2027"),
  "9. Existing resolveOcrNextAvailabilityMessage preserves authoritative date logic",
  msgFuture
);

// 6. Local OCR disclaimer banner shown in review step
assert(
  scanModalSrc.includes("localOnlyMode && (") &&
    scanModalSrc.includes('t("ocr.localNoAiWarning")') &&
    bg.ocr.localNoAiWarning ===
      "Разпознаването без AI може да е по-неточно. Проверете артикулите, количествата и сумите преди запис." &&
    en.ocr.localNoAiWarning ===
      "Recognition without AI may be less accurate. Please review items, quantities and totals before saving.",
  "10. Local OCR accuracy disclaimer matches exact required BG and EN copy"
);

// 7. Mismatch confirmation button replaces small checkbox with >=44px touch target
assert(
  !itemsEditorSrc.includes('type="checkbox"\n                checked={confirmMismatchOverride}') &&
    !itemsEditorSrc.includes("checked={confirmMismatchOverride}") &&
    itemsEditorSrc.includes("min-h-[44px]") &&
    itemsEditorSrc.includes("aria-pressed={confirmMismatchOverride}") &&
    itemsEditorSrc.includes('t("ocr.mismatchConfirmBtn")') &&
    itemsEditorSrc.includes('t("ocr.mismatchConfirmedBtn")') &&
    itemsEditorSrc.includes('t("ocr.mismatchDescription")') &&
    itemsEditorSrc.includes("fmtPrice(itemsFullSum)") &&
    itemsEditorSrc.includes("fmtPrice(receiptTotalDisplay)") &&
    itemsEditorSrc.includes("fmtPrice(mismatchDifference)"),
  "11. ReceiptItemsEditor replaces checkbox with min-h-[44px] confirmation button and displays sum, total, and absolute difference"
);

// 8. Editing items OR receipt total resets confirmation; saving stays blocked until confirmed
const amountOnChangeMatch = scanModalSrc.match(
  /value=\{amount\}[\s\S]{0,180}onChange=\{\(e\) => \{[\s\S]{0,160}\}\}/
);
assert(
  Boolean(
    amountOnChangeMatch &&
      amountOnChangeMatch[0].includes("setConfirmMismatchOverride(false)")
  ) &&
    scanModalSrc.includes("setConfirmMismatchOverride(false);") &&
    scanModalSrc.includes("if (hasFullReceiptMismatch && !confirmMismatchOverride)") &&
    scanModalSrc.includes("(hasFullReceiptMismatch && !confirmMismatchOverride)"),
  "12. Editing receipt total or items resets mismatch confirmation and saving stays blocked until confirmed"
);

// 9. Existing > 5% mismatch threshold calculations remain unchanged
const withinThreshold = validateReceiptTotals(
  [{ name: "Item", price: 9.6, quantity: 1 }],
  10.0,
  undefined,
  0,
  "€"
);
const overThreshold = validateReceiptTotals(
  [{ name: "Item", price: 9.4, quantity: 1 }],
  10.0,
  undefined,
  0,
  "€"
);
assert(
  withinThreshold.isMismatch === false && overThreshold.isMismatch === true,
  "13. Existing > 5% mismatch threshold calculation is unchanged (4% ok, 6% mismatch)"
);

// 10. Exact required copy verification (BG & EN)
assert(
  bg.ocr.quotaDialogTitle === "Нямате налични AI сканирания" &&
    bg.ocr.quotaDialogDesc ===
      "Използвахте всички налични AI сканирания на касови бележки. Следващият кредит ще бъде наличен на посочената дата. Можете да продължите със стандартно OCR разпознаване без AI." &&
    bg.ocr.scanWithoutAiBtn === "Сканирай без AI" &&
    en.ocr.scanWithoutAiBtn === "Scan without AI" &&
    bg.ocr.mismatchTitle === "Има разлика в сумите" &&
    bg.ocr.mismatchDescription ===
      "Сумата на артикулите не съвпада с общата сума на касовата бележка." &&
    bg.ocr.mismatchConfirmBtn === "Потвърждавам разликата" &&
    bg.ocr.mismatchConfirmedBtn === "Разликата е потвърдена" &&
    en.ocr.mismatchConfirmBtn === "Confirm difference" &&
    en.ocr.mismatchConfirmedBtn === "Difference confirmed",
  "14. All required BG/EN UI strings match verbatim"
);

// 11. 100% leaf-key parity across all 7 languages
const resources = { bg, en, de, es, fr, it, pt };
const bgKeys = collectLeafKeys(bg);
let parityOk = true;
for (const [lang, res] of Object.entries(resources)) {
  if (lang === "bg") continue;
  const keys = collectLeafKeys(res);
  const missing = bgKeys.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !bgKeys.includes(k));
  if (missing.length > 0 || extra.length > 0) {
    console.error(`Parity mismatch in ${lang}: missing=${missing.length} (${missing.slice(0, 5).join(", ")}), extra=${extra.length} (${extra.slice(0, 5).join(", ")})`);
    parityOk = false;
  }
}
assert(
  parityOk,
  `15. 100% translation leaf-key parity across all 7 languages (${bgKeys.length} keys each)`
);

// 12. Verify Gemini OCR endpoint and prompts untouched
assert(
  scanModalSrc.includes('"/api/ocr/receipt"') &&
    scanModalSrc.includes("GEMINI_RECEIPT_MODELS"),
  "16. Existing Gemini OCR pipeline endpoint and model definitions remain intact"
);

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
