import { unzipSync } from "fflate";
import {
  AppSettings,
  BackupData,
  BudgetConfig,
  CategoriesStore,
  ElectricityRecord,
  ExpenseCategory,
  ExpenseItem,
  IncomeItem,
  MonthlyRecord,
  RepeatFrequency,
} from "@/types";
import {
  buildXlsxWorkbookBytes,
  currencyCell,
  dateCell,
  headerCell,
  round2,
  SheetSpec,
  strCell,
} from "@/utils/excelExport";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getAiSuggestedIconAndColor,
  loadStoredCategories,
  loadStoredIncomeCategories,
} from "@/utils/categoryStorage";
import { MONTHS_BG } from "@/utils/comparisonStorage";
import { createEmptyMonthlyRecord, loadAppSettings } from "@/utils/incomeStorage";
import { RESOURCES, t } from "@/i18n/helpers";

export const EXCEL_TEMPLATE_FILENAME = "BudgetForce365_Template.xlsx";

export interface ExcelValidationResult {
  isValid: boolean;
  backup?: BackupData;
  errorMessage?: string;
}

interface ParsedCell {
  rawText: string;
  isDateStyle: boolean;
  cellType: string;
}

interface ParsedWorksheet {
  name: string;
  rows: ParsedCell[][];
}

// =========================================================================
// Template Generation (.xlsx)
// =========================================================================

export function buildExcelTemplateBytes(): Uint8Array {
  const expensesSheet: SheetSpec = {
    name: "Expenses",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [14, 20, 14, 28],
    rows: [
      [
        headerCell("Date"),
        headerCell("Category"),
        headerCell("Amount"),
        headerCell("Note"),
      ],
      [
        dateCell("2026-11-01"),
        strCell("Food"),
        currencyCell(15.5),
        strCell("Lunch"),
      ],
    ],
  };

  const incomesSheet: SheetSpec = {
    name: "Incomes",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [14, 20, 14, 28],
    rows: [
      [
        headerCell("Date"),
        headerCell("Category"),
        headerCell("Amount"),
        headerCell("Note"),
      ],
      [
        dateCell("2026-11-01"),
        strCell("Salary"),
        currencyCell(1800),
        strCell("Monthly salary"),
      ],
    ],
  };

  const savingsSheet: SheetSpec = {
    name: "Savings",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [14, 22, 14, 28],
    rows: [
      [
        headerCell("Date"),
        headerCell("Category"),
        headerCell("Amount"),
        headerCell("Note"),
      ],
      [
        dateCell("2026-11-01"),
        strCell("Emergency Fund"),
        currencyCell(200),
        strCell("Monthly savings"),
      ],
    ],
  };

  const budgetsSheet: SheetSpec = {
    name: "Budgets",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [24, 16, 30],
    rows: [
      [
        headerCell("Budget Category"),
        headerCell("Monthly Limit"),
        headerCell("Note"),
      ],
      [
        strCell("Food"),
        currencyCell(400),
        strCell("Monthly food budget"),
      ],
    ],
  };

  return buildXlsxWorkbookBytes([
    expensesSheet,
    incomesSheet,
    savingsSheet,
    budgetsSheet,
  ]);
}

export function downloadExcelTemplate(): {
  filename: string;
  sheets: string[];
} {
  const bytes = buildExcelTemplateBytes();
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;

  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = EXCEL_TEMPLATE_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return {
    filename: EXCEL_TEMPLATE_FILENAME,
    sheets: ["Expenses", "Incomes", "Savings", "Budgets"],
  };
}

// =========================================================================
// OOXML (.xlsx) Reader
// =========================================================================

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function parseXmlDocument(xmlText: string): Document | null {
  if (typeof DOMParser === "undefined") return null;
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    return null;
  }
  return doc;
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

function resolveZipTarget(baseDir: string, target: string): string {
  const cleanTarget = normalizeZipPath(target);
  if (cleanTarget.startsWith("xl/")) return cleanTarget;
  if (!baseDir) return cleanTarget;

  const baseParts = baseDir.split("/").filter(Boolean);
  for (const part of cleanTarget.split("/")) {
    if (part === "..") {
      baseParts.pop();
    } else if (part && part !== ".") {
      baseParts.push(part);
    }
  }
  return baseParts.join("/");
}

function findZipEntry(
  entries: Record<string, Uint8Array>,
  targetPath: string
): Uint8Array | undefined {
  const normalized = normalizeZipPath(targetPath);
  if (entries[normalized]) return entries[normalized];
  const lower = normalized.toLowerCase();
  for (const [key, val] of Object.entries(entries)) {
    if (normalizeZipPath(key).toLowerCase() === lower) {
      return val;
    }
  }
  return undefined;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const code = upper.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    }
  }
  return idx - 1;
}

function extractSharedStrings(entries: Record<string, Uint8Array>): string[] {
  const sstBytes = findZipEntry(entries, "xl/sharedStrings.xml");
  if (!sstBytes) return [];

  const doc = parseXmlDocument(decodeUtf8(sstBytes));
  if (!doc) return [];

  const result: string[] = [];
  const siNodes = doc.getElementsByTagName("si");
  for (let i = 0; i < siNodes.length; i++) {
    const si = siNodes[i];
    const tNodes = si.getElementsByTagName("t");
    let combined = "";
    for (let j = 0; j < tNodes.length; j++) {
      combined += tNodes[j].textContent || "";
    }
    result.push(combined);
  }
  return result;
}

const BUILTIN_DATE_FMT_IDS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function isDateFormatCode(formatCode: string): boolean {
  if (!formatCode) return false;
  // Strip quoted literal text and bracketed conditions/locales like [$-409] or [Red]
  const cleaned = formatCode
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "")
    .toLowerCase();

  return (
    /y{2,4}/.test(cleaned) ||
    /d{1,4}[/\-.]m{1,4}/.test(cleaned) ||
    /m{1,4}[/\-.]d{1,4}/.test(cleaned)
  );
}

function extractDateStyleIndices(
  entries: Record<string, Uint8Array>
): Set<number> {
  const dateStyleIndices = new Set<number>();
  const stylesBytes = findZipEntry(entries, "xl/styles.xml");
  if (!stylesBytes) return dateStyleIndices;

  const doc = parseXmlDocument(decodeUtf8(stylesBytes));
  if (!doc) return dateStyleIndices;

  const customNumFmts = new Map<number, string>();
  const numFmtNodes = doc.getElementsByTagName("numFmt");
  for (let i = 0; i < numFmtNodes.length; i++) {
    const el = numFmtNodes[i];
    const id = Number(el.getAttribute("numFmtId"));
    const code = el.getAttribute("formatCode") || "";
    if (Number.isFinite(id)) {
      customNumFmts.set(id, code);
    }
  }

  const cellXfsList = doc.getElementsByTagName("cellXfs");
  if (cellXfsList.length === 0) return dateStyleIndices;

  const xfNodes = cellXfsList[0].getElementsByTagName("xf");
  for (let i = 0; i < xfNodes.length; i++) {
    const xf = xfNodes[i];
    const numFmtId = Number(xf.getAttribute("numFmtId"));
    if (!Number.isFinite(numFmtId)) continue;

    if (BUILTIN_DATE_FMT_IDS.has(numFmtId)) {
      dateStyleIndices.add(i);
      continue;
    }

    const customCode = customNumFmts.get(numFmtId);
    if (customCode && isDateFormatCode(customCode)) {
      dateStyleIndices.add(i);
    }
  }

  return dateStyleIndices;
}

function parseWorksheetXml(
  xmlText: string,
  sharedStrings: string[],
  dateStyleIndices: Set<number>
): ParsedCell[][] | null {
  const doc = parseXmlDocument(xmlText);
  if (!doc) return null;

  const rowNodes = doc.getElementsByTagName("row");
  const rows: ParsedCell[][] = [];

  for (let r = 0; r < rowNodes.length; r++) {
    const rowEl = rowNodes[r];
    const rowNumAttr = Number(rowEl.getAttribute("r"));
    const targetRowIdx =
      Number.isFinite(rowNumAttr) && rowNumAttr >= 1 ? rowNumAttr - 1 : rows.length;

    while (rows.length <= targetRowIdx) {
      rows.push([]);
    }

    const cellNodes = rowEl.getElementsByTagName("c");
    const rowCells = rows[targetRowIdx];
    let fallbackColIdx = 0;

    for (let c = 0; c < cellNodes.length; c++) {
      const cellEl = cellNodes[c];
      const ref = cellEl.getAttribute("r") || "";
      const refMatch = ref.match(/^([A-Za-z]+)(\d+)$/);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : fallbackColIdx;
      fallbackColIdx = colIdx + 1;

      if (colIdx < 0) continue;
      while (rowCells.length <= colIdx) {
        rowCells.push({ rawText: "", isDateStyle: false, cellType: "" });
      }

      const cellType = cellEl.getAttribute("t") || "";
      const styleAttr = cellEl.getAttribute("s");
      const styleIdx = styleAttr !== null ? Number(styleAttr) : -1;
      const isDateStyle =
        cellType === "" &&
        Number.isFinite(styleIdx) &&
        dateStyleIndices.has(styleIdx);

      let rawText = "";
      if (cellType === "s") {
        const vNode = cellEl.getElementsByTagName("v")[0];
        const sstIdx = Number(vNode?.textContent?.trim() ?? "");
        rawText =
          Number.isInteger(sstIdx) && sstIdx >= 0 && sstIdx < sharedStrings.length
            ? sharedStrings[sstIdx]
            : "";
      } else if (cellType === "inlineStr") {
        const isNode = cellEl.getElementsByTagName("is")[0];
        if (isNode) {
          const tNodes = isNode.getElementsByTagName("t");
          for (let j = 0; j < tNodes.length; j++) {
            rawText += tNodes[j].textContent || "";
          }
        }
      } else {
        const vNode = cellEl.getElementsByTagName("v")[0];
        rawText = vNode?.textContent ?? "";
      }

      rowCells[colIdx] = {
        rawText,
        isDateStyle,
        cellType,
      };
    }
  }

  return rows;
}

function readWorkbookSheets(buffer: ArrayBuffer): {
  sheets?: ParsedWorksheet[];
  errorMessage?: string;
} {
  if (!buffer || buffer.byteLength === 0) {
    return { errorMessage: t("syncErrors.excelInvalidArchive") };
  }

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(buffer));
  } catch {
    return { errorMessage: t("syncErrors.excelInvalidArchive") };
  }

  const workbookBytes = findZipEntry(entries, "xl/workbook.xml");
  if (!workbookBytes) {
    return { errorMessage: t("syncErrors.excelInvalidArchive") };
  }

  const workbookDoc = parseXmlDocument(decodeUtf8(workbookBytes));
  if (!workbookDoc) {
    return { errorMessage: t("syncErrors.excelInvalidArchive") };
  }

  // Resolve relationship IDs -> worksheet file paths
  const relMap = new Map<string, string>();
  const relsBytes = findZipEntry(entries, "xl/_rels/workbook.xml.rels");
  if (relsBytes) {
    const relsDoc = parseXmlDocument(decodeUtf8(relsBytes));
    if (relsDoc) {
      const relNodes = relsDoc.getElementsByTagName("Relationship");
      for (let i = 0; i < relNodes.length; i++) {
        const rel = relNodes[i];
        const id = rel.getAttribute("Id") || "";
        const target = rel.getAttribute("Target") || "";
        if (id && target) {
          relMap.set(id, resolveZipTarget("xl", target));
        }
      }
    }
  }

  const sharedStrings = extractSharedStrings(entries);
  const dateStyleIndices = extractDateStyleIndices(entries);

  const sheetNodes = workbookDoc.getElementsByTagName("sheet");
  if (sheetNodes.length === 0) {
    return { errorMessage: t("syncErrors.excelEmptyWorkbook") };
  }

  const sheets: ParsedWorksheet[] = [];
  for (let i = 0; i < sheetNodes.length; i++) {
    const sheetEl = sheetNodes[i];
    const sheetName = (sheetEl.getAttribute("name") || "").trim();
    const relId =
      sheetEl.getAttribute("r:id") ||
      sheetEl.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id"
      ) ||
      "";
    const targetPath =
      (relId && relMap.get(relId)) || `xl/worksheets/sheet${i + 1}.xml`;

    const wsBytes = findZipEntry(entries, targetPath);
    if (!wsBytes) {
      return { errorMessage: t("syncErrors.excelInvalidArchive") };
    }

    const parsedRows = parseWorksheetXml(
      decodeUtf8(wsBytes),
      sharedStrings,
      dateStyleIndices
    );
    if (!parsedRows) {
      return { errorMessage: t("syncErrors.excelInvalidArchive") };
    }

    sheets.push({
      name: sheetName,
      rows: parsedRows,
    });
  }

  return { sheets };
}

// =========================================================================
// Parsing, Date & Numeric Normalization, and Multilingual Category Resolution
// =========================================================================

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) {
    return null;
  }
  const wholeDays = Math.floor(serial);
  // Excel's 1900 date system includes non-existent 1900-02-29 (serial 60)
  const adjustedDays = wholeDays === 60 ? 59 : wholeDays;
  const epochUtc = Date.UTC(1899, 11, 30);
  const dt = new Date(epochUtc + adjustedDays * 86400000);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  if (!isValidCalendarDate(y, m, day)) return null;
  return `${y}-${pad2(m)}-${pad2(day)}`;
}

function parseExcelCellDate(cell: ParsedCell | undefined): {
  ok: boolean;
  isoDate: string;
  timePart?: string;
} {
  if (!cell) return { ok: false, isoDate: "" };
  const trimmed = (cell.rawText || "").trim();
  if (!trimmed) return { ok: false, isoDate: "" };

  // 1. Numeric Excel serial date
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    const iso = excelSerialToIsoDate(serial);
    if (iso) {
      const frac = serial - Math.floor(serial);
      let timePart: string | undefined;
      if (frac > 0.00001) {
        const totalSeconds = Math.round(frac * 86400);
        const hh = Math.floor(totalSeconds / 3600) % 24;
        const mm = Math.floor((totalSeconds % 3600) / 60);
        const ss = totalSeconds % 60;
        timePart = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
      }
      return { ok: true, isoDate: iso, timePart };
    }
    if (cell.isDateStyle) {
      return { ok: false, isoDate: "" };
    }
  }

  // 2. YYYY-MM-DD or YYYY/MM/DD (optionally with time suffix)
  const ymdMatch = trimmed.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?.*)?$/
  );
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, isoDate: "" };
    }
    const isoDate = `${y}-${pad2(m)}-${pad2(d)}`;
    const timePart =
      ymdMatch[4] !== undefined
        ? `${pad2(Number(ymdMatch[4]))}:${pad2(Number(ymdMatch[5]))}:${pad2(Number(ymdMatch[6] || 0))}`
        : undefined;
    return { ok: true, isoDate, timePart };
  }

  // 3. DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, isoDate: "" };
    }
    return { ok: true, isoDate: `${y}-${pad2(m)}-${pad2(d)}` };
  }

  return { ok: false, isoDate: "" };
}

function parseExcelAmount(cell: ParsedCell | undefined): {
  ok: boolean;
  value: number;
} {
  if (!cell) return { ok: false, value: NaN };
  const raw = (cell.rawText || "").trim();
  if (!raw) return { ok: false, value: NaN };

  // Reject alphabetic gibberish other than known currency codes
  const stripped = raw
    .replace(/\u00A0/g, " ")
    .replace(/(EUR|BGN|USD|GBP|лв\.?|€|\$|£)/gi, "")
    .replace(/\s+/g, "")
    .trim();

  if (!stripped || !/^[+-]?[\d.,]+$/.test(stripped)) {
    return { ok: false, value: NaN };
  }

  let normalized = stripped;
  const hasComma = normalized.includes(",");
  const hasDot = normalized.includes(".");

  if (hasComma && hasDot) {
    const lastComma = normalized.lastIndexOf(",");
    const lastDot = normalized.lastIndexOf(".");
    if (lastComma > lastDot) {
      // European format: 1.234,56
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      // US format: 1,234.56
      normalized = normalized.replace(/,/g, "");
    }
  } else if (hasComma) {
    const commaMatches = normalized.match(/,/g) || [];
    if (commaMatches.length > 1) {
      normalized = normalized.replace(/,/g, "");
    } else {
      normalized = normalized.replace(",", ".");
    }
  } else if (hasDot) {
    const dotMatches = normalized.match(/\./g) || [];
    if (dotMatches.length > 1) {
      normalized = normalized.replace(/\./g, "");
    }
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { ok: false, value: NaN };
  }
  return { ok: true, value: round2(num) };
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\(eur\)\s*$/i, "")
    .replace(/\s*\(kwh\)\s*$/i, "")
    .trim();
}

function isRowEmpty(row: ParsedCell[]): boolean {
  return row.every((c) => !c || !(c.rawText || "").trim());
}

function getRowCellText(row: ParsedCell[], colIndex: number): string {
  if (colIndex < 0 || colIndex >= row.length) return "";
  return (row[colIndex]?.rawText || "").trim();
}

function findColumnIndex(
  headerRow: ParsedCell[],
  aliases: string[]
): number {
  const normalizedAliases = aliases.map((a) => normalizeHeaderKey(a));
  for (let i = 0; i < headerRow.length; i++) {
    const cellText = normalizeHeaderKey(headerRow[i]?.rawText || "");
    if (!cellText) continue;
    if (normalizedAliases.includes(cellText)) {
      return i;
    }
  }
  return -1;
}

function deterministicHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

function buildIsoTimestampFromDateAndTime(
  isoDate: string,
  timeStr?: string
): { dateIso: string; timestamp: number } {
  const [yStr, mStr, dStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);

  let hh = 12;
  let mm = 0;
  let ss = 0;
  if (timeStr) {
    const tMatch = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (tMatch) {
      hh = Math.min(23, Math.max(0, Number(tMatch[1])));
      mm = Math.min(59, Math.max(0, Number(tMatch[2])));
      ss = Math.min(59, Math.max(0, Number(tMatch[3] || 0)));
    }
  }

  const dt = new Date(y, m, d, hh, mm, ss, 0);
  const padTime = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
  return {
    dateIso: `${isoDate}T${padTime}.000Z`,
    timestamp: dt.getTime(),
  };
}

function getMonthKeyFromIsoDate(isoDate: string): string {
  const parts = isoDate.split("-");
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const monthBg = MONTHS_BG[monthIdx] || MONTHS_BG[0];
  return `${monthBg} ${year}`;
}

function resolveCanonicalBudgetName(rawName: string): string {
  const trimmed = rawName.trim();
  const norm = trimmed.toLowerCase();
  if (
    norm === "общ месечен бюджет" ||
    norm === "total monthly budget" ||
    norm === "presupuesto mensual total" ||
    norm === "__total_monthly__"
  ) {
    return "__TOTAL_MONTHLY__";
  }

  for (const lang of ["bg", "en", "es"] as const) {
    const defaultsMap = RESOURCES[lang].budgets.defaults as Record<string, string>;
    for (const [bgName, localizedName] of Object.entries(defaultsMap)) {
      if (
        bgName.toLowerCase() === norm ||
        localizedName.toLowerCase() === norm
      ) {
        return bgName;
      }
    }
  }

  return trimmed;
}

class CategoryResolver {
  private readonly expenseByKey = new Map<string, ExpenseCategory>();
  private readonly incomeByKey = new Map<string, ExpenseCategory>();
  readonly expenseList: ExpenseCategory[];
  readonly incomeList: ExpenseCategory[];

  constructor(initialExpense: ExpenseCategory[], initialIncome: ExpenseCategory[]) {
    this.expenseList = initialExpense.map((c) => ({ ...c }));
    this.incomeList = initialIncome.map((c) => ({ ...c }));

    this.indexDefaults(DEFAULT_CATEGORIES, "expense");
    this.indexDefaults(DEFAULT_INCOME_CATEGORIES, "income");

    for (const cat of this.expenseList) {
      this.register(cat, "expense");
    }
    for (const cat of this.incomeList) {
      this.register(cat, "income");
    }
  }

  private indexDefaults(
    defaults: ExpenseCategory[],
    kind: "expense" | "income"
  ): void {
    for (const def of defaults) {
      const targetList = kind === "expense" ? this.expenseList : this.incomeList;
      const actual =
        targetList.find((c) => c.id === def.id) ||
        targetList.find(
          (c) => c.name.trim().toLowerCase() === def.name.trim().toLowerCase()
        ) ||
        def;

      const map = kind === "expense" ? this.expenseByKey : this.incomeByKey;
      map.set(def.name.trim().toLowerCase(), actual);
      map.set(def.id.trim().toLowerCase(), actual);

      for (const lang of ["bg", "en", "es"] as const) {
        const resMap = RESOURCES[lang].categories[kind] as Record<string, string>;
        const translated = resMap[def.name];
        if (translated) {
          map.set(translated.trim().toLowerCase(), actual);
        }
      }
    }
  }

  register(cat: ExpenseCategory, kind: "expense" | "income"): void {
    const map = kind === "expense" ? this.expenseByKey : this.incomeByKey;
    const list = kind === "expense" ? this.expenseList : this.incomeList;
    if (!list.some((existing) => existing.id === cat.id)) {
      list.push(cat);
    }
    map.set(cat.name.trim().toLowerCase(), cat);
    map.set(cat.id.trim().toLowerCase(), cat);
  }

  resolve(
    rawName: string,
    kind: "expense" | "income",
    createIfMissing = true
  ): ExpenseCategory {
    const trimmed = rawName.trim();
    const norm = trimmed.toLowerCase();
    const map = kind === "expense" ? this.expenseByKey : this.incomeByKey;

    const existing = map.get(norm);
    if (existing) return existing;

    // Special savings alias
    if (
      norm === "emergency fund" ||
      norm === "авариен фонд" ||
      norm === "fondo de emergencia"
    ) {
      const emergencyCat: ExpenseCategory = {
        id: "xl_cat_emergency_fund",
        name: trimmed,
        iconName: "Shield",
        colorClass: "bg-emerald-100 text-emerald-600",
        isCustom: true,
      };
      if (createIfMissing) {
        map.set(norm, emergencyCat);
      }
      return emergencyCat;
    }

    const suggested = getAiSuggestedIconAndColor(trimmed);
    const created: ExpenseCategory = {
      id: `xl_cat_${kind}_${deterministicHash(norm)}`,
      name: trimmed,
      iconName: suggested.iconName,
      colorClass: suggested.colorClass,
      isCustom: true,
    };

    if (createIfMissing) {
      this.register(created, kind);
    }
    return created;
  }
}

function parseBooleanCell(raw: string, defaultVal: boolean): boolean {
  const norm = raw.trim().toLowerCase();
  if (!norm) return defaultVal;
  if (["не", "no", "false", "0", "planned", "планиран"].includes(norm)) {
    return false;
  }
  if (["да", "yes", "sí", "si", "true", "1", "completed", "изпълнен"].includes(norm)) {
    return true;
  }
  return defaultVal;
}

function parseRepeatCell(raw: string): RepeatFrequency {
  const norm = raw.trim().toLowerCase();
  if (!norm || ["не", "no", "never", "никога", "nunca"].includes(norm)) {
    return "never";
  }
  if (norm.includes("ежедн") || norm.includes("daily") || norm.includes("diari")) {
    return "daily";
  }
  if (norm.includes("2 седм") || norm.includes("biweekly") || norm.includes("quincen")) {
    return "biweekly";
  }
  if (norm.includes("седм") || norm.includes("weekly") || norm.includes("seman")) {
    return "weekly";
  }
  if (norm.includes("3 мес") || norm.includes("quarter") || norm.includes("trimest")) {
    return "quarterly";
  }
  if (norm.includes("6 мес") || norm.includes("semiannual") || norm.includes("semest")) {
    return "semiannual";
  }
  if (norm.includes("год") || norm.includes("year") || norm.includes("anual")) {
    return "yearly";
  }
  if (norm.includes("мес") || norm.includes("month") || norm.includes("mensu")) {
    return "monthly";
  }
  return "never";
}

function isRecurringTypeLabel(rawType: string): boolean {
  const norm = rawType.trim().toLowerCase();
  return (
    norm.includes("повтаря") ||
    norm.includes("fixed") ||
    norm.includes("recurr")
  );
}

// =========================================================================
// Main Excel Workbook Validator & Parser
// =========================================================================

const ALLOWED_SHEET_CANONICAL_MAP: Record<
  string,
  "expenses" | "incomes" | "savings" | "budgets" | "electricity" | "categories" | "summary"
> = {
  expenses: "expenses",
  incomes: "incomes",
  income: "incomes",
  savings: "savings",
  budgets: "budgets",
  electricity: "electricity",
  categories: "categories",
  summary: "summary",
};

const SUPPORTED_TEMPLATE_SHEETS_LABEL = "Expenses, Incomes, Savings, Budgets";

export function validateAndParseExcelBuffer(
  buffer: ArrayBuffer,
  currentSnapshot?: BackupData | null
): ExcelValidationResult {
  const workbookResult = readWorkbookSheets(buffer);
  if (!workbookResult.sheets) {
    return {
      isValid: false,
      errorMessage:
        workbookResult.errorMessage || t("syncErrors.excelInvalidArchive"),
    };
  }

  const sheets = workbookResult.sheets;
  if (sheets.length === 0) {
    return {
      isValid: false,
      errorMessage: t("syncErrors.excelEmptyWorkbook"),
    };
  }

  // 1. Validate sheet names
  const sheetsByType = new Map<
    string,
    { sheet: ParsedWorksheet; type: (typeof ALLOWED_SHEET_CANONICAL_MAP)[string] }
  >();

  for (const sheet of sheets) {
    const canonical = ALLOWED_SHEET_CANONICAL_MAP[sheet.name.trim().toLowerCase()];
    if (!canonical) {
      return {
        isValid: false,
        errorMessage: t("syncErrors.excelInvalidSheetName", {
          sheet: sheet.name || "(unnamed)",
          allowed: SUPPORTED_TEMPLATE_SHEETS_LABEL,
        }),
      };
    }
    sheetsByType.set(canonical, { sheet, type: canonical });
  }

  // Seed CategoryResolver from current app state + optional Categories sheet
  const baseExpenseCats =
    currentSnapshot?.data?.categories?.expenseCategories ||
    loadStoredCategories();
  const baseIncomeCats =
    currentSnapshot?.data?.categories?.incomeCategories ||
    loadStoredIncomeCategories();
  const categoryResolver = new CategoryResolver(baseExpenseCats, baseIncomeCats);

  // 2. Parse optional Categories sheet first (if present)
  const categoriesEntry = sheetsByType.get("categories");
  let importedCategoriesRowsCount = 0;
  if (categoriesEntry) {
    const nonEmptyRows = categoriesEntry.sheet.rows.filter((r) => !isRowEmpty(r));
    if (nonEmptyRows.length > 0) {
      const headerRow = nonEmptyRows[0];
      const idCol = findColumnIndex(headerRow, ["ID"]);
      const typeCol = findColumnIndex(headerRow, ["Type", "Тип", "Tipo"]);
      const nameCol = findColumnIndex(headerRow, ["Name", "Име", "Nombre"]);
      const iconCol = findColumnIndex(headerRow, ["Icon", "Икона", "Icono"]);
      const originCol = findColumnIndex(headerRow, [
        "Origin",
        "Произход",
        "Origen",
      ]);

      if (typeCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Type",
            sheet: categoriesEntry.sheet.name,
          }),
        };
      }
      if (nameCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Name",
            sheet: categoriesEntry.sheet.name,
          }),
        };
      }

      for (let i = 1; i < nonEmptyRows.length; i++) {
        const row = nonEmptyRows[i];
        const catName = getRowCellText(row, nameCol);
        if (!catName) continue;
        const typeRaw = getRowCellText(row, typeCol).toLowerCase();
        const kind: "expense" | "income" =
          typeRaw.includes("приход") ||
          typeRaw.includes("income") ||
          typeRaw.includes("ingreso")
            ? "income"
            : "expense";
        const catId = getRowCellText(row, idCol);
        const iconName = getRowCellText(row, iconCol);
        const originRaw = getRowCellText(row, originCol).toLowerCase();
        const isCustom = originRaw.includes("потребител") || originRaw.includes("custom");

        const existing = categoryResolver.resolve(catName, kind, false);
        const suggested = getAiSuggestedIconAndColor(catName);
        categoryResolver.register(
          {
            id: catId || existing.id,
            name: catName,
            iconName: iconName || existing.iconName || suggested.iconName,
            colorClass: existing.colorClass || suggested.colorClass,
            ...(isCustom ? { isCustom: true } : {}),
          },
          kind
        );
        importedCategoriesRowsCount += 1;
      }
    }
  }

  const monthlyRecords: Record<string, MonthlyRecord> = {};
  const ensureMonthRecord = (monthKey: string): MonthlyRecord => {
    if (!monthlyRecords[monthKey]) {
      monthlyRecords[monthKey] = createEmptyMonthlyRecord(monthKey);
    }
    return monthlyRecords[monthKey];
  };

  const occurrenceTracker = new Map<string, number>();
  const nextOccurrence = (sig: string): number => {
    const count = (occurrenceTracker.get(sig) || 0) + 1;
    occurrenceTracker.set(sig, count);
    return count;
  };

  let importedDataRowsCount = 0;
  let totalExpensesCount = 0;

  // 3. Parse Expenses sheet
  const expensesEntry = sheetsByType.get("expenses");
  if (expensesEntry) {
    const sheet = expensesEntry.sheet;
    let headerRowIdx = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      if (!isRowEmpty(sheet.rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = sheet.rows[headerRowIdx];
      const dateCol = findColumnIndex(headerRow, ["Date", "Дата", "Fecha"]);
      const categoryCol = findColumnIndex(headerRow, [
        "Category",
        "Категория",
        "Categoría",
        "Categoria",
      ]);
      const amountCol = findColumnIndex(headerRow, [
        "Amount",
        "Amount (EUR)",
        "Сума",
        "Сума (EUR)",
        "Importe",
        "Importe (EUR)",
      ]);

      if (dateCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Date",
            sheet: sheet.name,
          }),
        };
      }
      if (categoryCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Category",
            sheet: sheet.name,
          }),
        };
      }
      if (amountCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Amount",
            sheet: sheet.name,
          }),
        };
      }

      const timeCol = findColumnIndex(headerRow, ["Time", "Час", "Hora"]);
      const typeCol = findColumnIndex(headerRow, ["Type", "Тип", "Tipo"]);
      const budgetCatCol = findColumnIndex(headerRow, [
        "Budget Category",
        "Бюджетна категория",
      ]);
      const descCol = findColumnIndex(headerRow, [
        "Description",
        "Описание",
        "Descripción",
      ]);
      const completedCol = findColumnIndex(headerRow, [
        "Completed",
        "Изпълнен",
        "Completado",
      ]);
      const recurringCol = findColumnIndex(headerRow, [
        "Recurring",
        "Повтаряемост",
        "Recurrente",
      ]);
      const noteCol = findColumnIndex(headerRow, [
        "Note",
        "Notes",
        "Бележка",
        "Бележки",
        "Nota",
        "Notas",
      ]);

      for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r];
        if (isRowEmpty(row)) continue;
        const excelRowNum = r + 1;

        const parsedDate = parseExcelCellDate(row[dateCol]);
        if (!parsedDate.ok) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidDate", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, dateCol) || "—",
            }),
          };
        }

        const catRaw = getRowCellText(row, categoryCol);
        if (!catRaw) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelMissingCategory", {
              sheet: sheet.name,
              row: excelRowNum,
            }),
          };
        }

        const parsedAmt = parseExcelAmount(row[amountCol]);
        if (!parsedAmt.ok || parsedAmt.value <= 0) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidAmount", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, amountCol) || "—",
            }),
          };
        }

        const category = categoryResolver.resolve(catRaw, "expense", true);
        const timeText = getRowCellText(row, timeCol) || parsedDate.timePart;
        const { dateIso, timestamp } = buildIsoTimestampFromDateAndTime(
          parsedDate.isoDate,
          timeText
        );
        const monthKey = getMonthKeyFromIsoDate(parsedDate.isoDate);

        const rawNote = getRowCellText(row, noteCol);
        const rawDesc = getRowCellText(row, descCol);
        const note =
          rawNote ||
          (rawDesc &&
          rawDesc.toLowerCase() !== catRaw.toLowerCase() &&
          rawDesc.toLowerCase() !== category.name.toLowerCase()
            ? rawDesc
            : "");

        const rawType = getRowCellText(row, typeCol);
        const rawRecurring = getRowCellText(row, recurringCol);
        const parsedRepeat = parseRepeatCell(rawRecurring);
        const isRecurring =
          isRecurringTypeLabel(rawType) || parsedRepeat !== "never";
        const finalRepeat: RepeatFrequency =
          parsedRepeat !== "never"
            ? parsedRepeat
            : isRecurring
            ? "monthly"
            : "never";

        const completed = parseBooleanCell(
          getRowCellText(row, completedCol),
          true
        );

        const rawBudgetCat = getRowCellText(row, budgetCatCol);
        const sig = `exp|${parsedDate.isoDate}|${category.id}|${parsedAmt.value.toFixed(2)}|${note}|${isRecurring}`;
        const occ = nextOccurrence(sig);
        const id = `xl_${isRecurring ? "fix" : "exp"}_${deterministicHash(sig)}_${occ}`;

        const expenseItem: ExpenseItem = {
          id,
          categoryId: category.id,
          categoryName: category.name,
          categoryIcon: category.iconName,
          categoryColor: category.colorClass,
          ...(rawBudgetCat ? { budgetCategoryName: rawBudgetCat } : {}),
          amount: parsedAmt.value,
          ...(note ? { note } : {}),
          date: dateIso,
          expectedDate: parsedDate.isoDate,
          createdAt: dateIso,
          timestamp,
          repeat: finalRepeat,
          isRecurring,
          ...(isRecurring ? { isFixedItem: true } : {}),
          completed,
          status: completed ? "completed" : "planned",
          ...(completed ? { completedAt: dateIso } : {}),
        };

        const monthRec = ensureMonthRecord(monthKey);
        if (isRecurring) {
          monthRec.expenses!.fixed_expenses.push(expenseItem);
        } else {
          monthRec.expenses!.additional_expenses.push(expenseItem);
        }
        totalExpensesCount += 1;
        importedDataRowsCount += 1;
      }
    }
  }

  // 4. Parse Incomes sheet
  const incomesEntry = sheetsByType.get("incomes");
  const topLevelIncomes: IncomeItem[] = [];
  if (incomesEntry) {
    const sheet = incomesEntry.sheet;
    let headerRowIdx = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      if (!isRowEmpty(sheet.rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = sheet.rows[headerRowIdx];
      const dateCol = findColumnIndex(headerRow, ["Date", "Дата", "Fecha"]);
      const categoryCol = findColumnIndex(headerRow, [
        "Category",
        "Категория",
        "Categoría",
        "Categoria",
      ]);
      const amountCol = findColumnIndex(headerRow, [
        "Amount",
        "Amount (EUR)",
        "Сума",
        "Сума (EUR)",
        "Importe",
        "Importe (EUR)",
      ]);

      if (dateCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Date",
            sheet: sheet.name,
          }),
        };
      }
      if (categoryCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Category",
            sheet: sheet.name,
          }),
        };
      }
      if (amountCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Amount",
            sheet: sheet.name,
          }),
        };
      }

      const timeCol = findColumnIndex(headerRow, ["Time", "Час", "Hora"]);
      const typeCol = findColumnIndex(headerRow, ["Type", "Тип", "Tipo"]);
      const descCol = findColumnIndex(headerRow, [
        "Description",
        "Описание",
        "Descripción",
      ]);
      const completedCol = findColumnIndex(headerRow, [
        "Completed",
        "Изпълнен",
        "Completado",
      ]);
      const recurringCol = findColumnIndex(headerRow, [
        "Recurring",
        "Повтаряемост",
        "Recurrente",
      ]);
      const noteCol = findColumnIndex(headerRow, [
        "Note",
        "Notes",
        "Бележка",
        "Бележки",
        "Nota",
        "Notas",
      ]);

      for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r];
        if (isRowEmpty(row)) continue;
        const excelRowNum = r + 1;

        const parsedDate = parseExcelCellDate(row[dateCol]);
        if (!parsedDate.ok) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidDate", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, dateCol) || "—",
            }),
          };
        }

        const catRaw = getRowCellText(row, categoryCol);
        if (!catRaw) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelMissingCategory", {
              sheet: sheet.name,
              row: excelRowNum,
            }),
          };
        }

        const parsedAmt = parseExcelAmount(row[amountCol]);
        if (!parsedAmt.ok || parsedAmt.value <= 0) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidAmount", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, amountCol) || "—",
            }),
          };
        }

        const category = categoryResolver.resolve(catRaw, "income", true);
        const timeText = getRowCellText(row, timeCol) || parsedDate.timePart;
        const { dateIso, timestamp } = buildIsoTimestampFromDateAndTime(
          parsedDate.isoDate,
          timeText
        );
        const monthKey = getMonthKeyFromIsoDate(parsedDate.isoDate);

        const rawNote = getRowCellText(row, noteCol);
        const rawDesc = getRowCellText(row, descCol);
        const isGenericDesc =
          rawDesc === "Допълнителен приход" ||
          rawDesc === "Повтарящ се приход" ||
          rawDesc.toLowerCase() === catRaw.toLowerCase() ||
          rawDesc.toLowerCase() === category.name.toLowerCase();
        const note = rawNote || (!isGenericDesc ? rawDesc : "");

        const rawType = getRowCellText(row, typeCol);
        const parsedRepeat = parseRepeatCell(getRowCellText(row, recurringCol));
        const isRecurring =
          isRecurringTypeLabel(rawType) || parsedRepeat !== "never";
        const finalRepeat: RepeatFrequency =
          parsedRepeat !== "never"
            ? parsedRepeat
            : isRecurring
            ? "monthly"
            : "never";
        const completed = parseBooleanCell(
          getRowCellText(row, completedCol),
          true
        );

        const sig = `inc|${parsedDate.isoDate}|${category.id}|${parsedAmt.value.toFixed(2)}|${note}`;
        const occ = nextOccurrence(sig);
        const id = `xl_inc_${deterministicHash(sig)}_${occ}`;

        const incomeItem: IncomeItem = {
          id,
          categoryId: category.id,
          categoryName: category.name,
          categoryIcon: category.iconName,
          categoryColor: category.colorClass,
          amount: parsedAmt.value,
          ...(note ? { note } : {}),
          date: dateIso,
          expectedDate: parsedDate.isoDate,
          createdAt: dateIso,
          timestamp,
          type: "income",
          repeat: finalRepeat,
          isRecurring,
          ...(isRecurring ? { isFixedItem: true } : {}),
          completed,
          status: completed ? "completed" : "planned",
          ...(completed ? { completedAt: dateIso } : {}),
        };

        const monthRec = ensureMonthRecord(monthKey);
        monthRec.incomes = monthRec.incomes || [];
        monthRec.incomes.push(incomeItem);
        topLevelIncomes.push(incomeItem);
        importedDataRowsCount += 1;
      }
    }
  }

  // 5. Parse Savings sheet
  const savingsEntry = sheetsByType.get("savings");
  const savingsItems: IncomeItem[] = [];
  if (savingsEntry) {
    const sheet = savingsEntry.sheet;
    let headerRowIdx = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      if (!isRowEmpty(sheet.rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = sheet.rows[headerRowIdx];
      const dateCol = findColumnIndex(headerRow, ["Date", "Дата", "Fecha"]);
      const categoryCol = findColumnIndex(headerRow, [
        "Category",
        "Категория",
        "Categoría",
        "Categoria",
      ]);
      const amountCol = findColumnIndex(headerRow, [
        "Amount",
        "Amount (EUR)",
        "Сума",
        "Сума (EUR)",
        "Importe",
        "Importe (EUR)",
      ]);

      if (dateCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Date",
            sheet: sheet.name,
          }),
        };
      }
      if (categoryCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Category",
            sheet: sheet.name,
          }),
        };
      }
      if (amountCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Amount",
            sheet: sheet.name,
          }),
        };
      }

      const timeCol = findColumnIndex(headerRow, ["Time", "Час", "Hora"]);
      const actionCol = findColumnIndex(headerRow, [
        "Action",
        "Действие",
        "Acción",
      ]);
      const noteCol = findColumnIndex(headerRow, [
        "Note",
        "Notes",
        "Бележка",
        "Бележки",
        "Nota",
        "Notas",
      ]);

      for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r];
        if (isRowEmpty(row)) continue;

        const firstCell = getRowCellText(row, 0);
        const firstLower = firstCell.toLowerCase();
        // Stop cleanly at exported Savings Goals summary section
        if (
          firstLower.startsWith("спестовни цели") ||
          firstLower.startsWith("общо спестявания") ||
          firstLower === "goal name"
        ) {
          break;
        }

        const excelRowNum = r + 1;
        const parsedDate = parseExcelCellDate(row[dateCol]);
        if (!parsedDate.ok) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidDate", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, dateCol) || "—",
            }),
          };
        }

        const catRaw = getRowCellText(row, categoryCol);
        if (!catRaw) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelMissingCategory", {
              sheet: sheet.name,
              row: excelRowNum,
            }),
          };
        }

        const parsedAmt = parseExcelAmount(row[amountCol]);
        if (!parsedAmt.ok || parsedAmt.value === 0) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidAmount", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, amountCol) || "—",
            }),
          };
        }

        const actionRaw = getRowCellText(row, actionCol).toLowerCase();
        const isWithdrawal =
          parsedAmt.value < 0 ||
          actionRaw.includes("теглен") ||
          actionRaw.includes("withdraw") ||
          actionRaw.includes("retiro");
        const absAmount = round2(Math.abs(parsedAmt.value));

        const category = categoryResolver.resolve(catRaw, "expense", false);
        const timeText = getRowCellText(row, timeCol) || parsedDate.timePart;
        const { dateIso, timestamp } = buildIsoTimestampFromDateAndTime(
          parsedDate.isoDate,
          timeText
        );
        const note = getRowCellText(row, noteCol);

        const sig = `sav|${parsedDate.isoDate}|${catRaw}|${isWithdrawal ? "-" : "+"}${absAmount.toFixed(2)}|${note}`;
        const occ = nextOccurrence(sig);
        const id = `xl_sav_${deterministicHash(sig)}_${occ}`;

        savingsItems.push({
          id,
          categoryId: category.id,
          categoryName:
            catRaw.toLowerCase() === "спестявания" ? "Спестявания" : category.name,
          categoryIcon:
            catRaw.toLowerCase() === "спестявания"
              ? "PiggyBank"
              : category.iconName,
          categoryColor: category.colorClass,
          amount: absAmount,
          ...(note ? { note } : {}),
          date: dateIso,
          expectedDate: parsedDate.isoDate,
          createdAt: dateIso,
          timestamp,
          type: isWithdrawal ? "expense" : "income",
        });
        importedDataRowsCount += 1;
      }
    }
  }

  // 6. Parse Budgets sheet
  const budgetsEntry = sheetsByType.get("budgets");
  const importedBudgets: BudgetConfig[] = [];
  if (budgetsEntry) {
    const sheet = budgetsEntry.sheet;
    let headerRowIdx = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      if (!isRowEmpty(sheet.rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = sheet.rows[headerRowIdx];
      const budgetIdCol = findColumnIndex(headerRow, [
        "Budget ID",
        "ID",
      ]);
      const budgetCatCol = findColumnIndex(headerRow, [
        "Budget Category",
        "Category",
        "Name",
        "Бюджетна категория",
        "Категория",
        "Categoría de presupuesto",
        "Categoría",
      ]);
      const linkedCatIdCol = findColumnIndex(headerRow, [
        "Linked Category ID",
      ]);
      const monthEvalCol = findColumnIndex(headerRow, [
        "Month Evaluated",
      ]);
      const limitCol = findColumnIndex(headerRow, [
        "Monthly Limit",
        "Monthly Limit (EUR)",
        "Limit",
        "Amount",
        "Amount (EUR)",
        "Месечен лимит",
        "Месечен лимит (EUR)",
        "Лимит",
        "Límite mensual",
        "Límite mensual (EUR)",
      ]);

      if (budgetCatCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Budget Category",
            sheet: sheet.name,
          }),
        };
      }
      if (limitCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Monthly Limit",
            sheet: sheet.name,
          }),
        };
      }

      for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r];
        if (isRowEmpty(row)) continue;
        const excelRowNum = r + 1;

        const rawCategory = getRowCellText(row, budgetCatCol);
        if (!rawCategory) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelMissingCategory", {
              sheet: sheet.name,
              row: excelRowNum,
            }),
          };
        }

        const parsedLimit = parseExcelAmount(row[limitCol]);
        if (!parsedLimit.ok || parsedLimit.value < 0) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidAmount", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, limitCol) || "—",
            }),
          };
        }

        const rawBudgetId = getRowCellText(row, budgetIdCol);
        const canonicalName = resolveCanonicalBudgetName(rawCategory);
        const isTotalBudget =
          rawBudgetId === "total_monthly" ||
          canonicalName === "__TOTAL_MONTHLY__";

        if (isTotalBudget) {
          importedBudgets.push({
            id: "total_monthly",
            categoryName: "__TOTAL_MONTHLY__",
            monthlyLimit: parsedLimit.value,
            period: "all",
          });
        } else {
          const rawLinkedIds = getRowCellText(row, linkedCatIdCol)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

          const resolvedCat = categoryResolver.resolve(
            canonicalName,
            "expense",
            true
          );
          const categoryIds =
            rawLinkedIds.length > 0 ? rawLinkedIds : [resolvedCat.id];

          importedBudgets.push({
            id:
              rawBudgetId ||
              `xl_bud_${deterministicHash(canonicalName.toLowerCase())}`,
            categoryName: canonicalName,
            categoryId: categoryIds.length === 1 ? categoryIds[0] : undefined,
            categoryIds,
            monthlyLimit: parsedLimit.value,
            period: getRowCellText(row, monthEvalCol) || "all",
          });
        }
        importedDataRowsCount += 1;
      }
    }
  }

  // 7. Parse optional Electricity sheet (from BudgetForce365_Export.xlsx)
  const electricityEntry = sheetsByType.get("electricity");
  const electricityHistory: ElectricityRecord[] = [];
  if (electricityEntry) {
    const sheet = electricityEntry.sheet;
    let headerRowIdx = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      if (!isRowEmpty(sheet.rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = sheet.rows[headerRowIdx];
      const dateCol = findColumnIndex(headerRow, ["Date", "Дата", "Fecha"]);
      const periodCol = findColumnIndex(headerRow, ["Period", "Период"]);
      const monthCol = findColumnIndex(headerRow, ["Month", "Месец"]);
      const yearCol = findColumnIndex(headerRow, ["Year", "Година"]);
      const prevT1Col = findColumnIndex(headerRow, ["Prev T1", "Prev T1 (kWh)"]);
      const currT1Col = findColumnIndex(headerRow, ["Curr T1", "Curr T1 (kWh)"]);
      const consT1Col = findColumnIndex(headerRow, ["Cons T1", "Cons T1 (kWh)"]);
      const prevT2Col = findColumnIndex(headerRow, ["Prev T2", "Prev T2 (kWh)"]);
      const currT2Col = findColumnIndex(headerRow, ["Curr T2", "Curr T2 (kWh)"]);
      const consT2Col = findColumnIndex(headerRow, ["Cons T2", "Cons T2 (kWh)"]);
      const totalConsCol = findColumnIndex(headerRow, [
        "Total Cons",
        "Total Cons (kWh)",
      ]);
      const priceT1Col = findColumnIndex(headerRow, [
        "Price T1",
        "Price T1 (EUR/kWh)",
      ]);
      const priceT2Col = findColumnIndex(headerRow, [
        "Price T2",
        "Price T2 (EUR/kWh)",
      ]);
      const costEm1Col = findColumnIndex(headerRow, [
        "Cost EM1",
        "Cost EM1 (EUR)",
      ]);
      const em2RemCol = findColumnIndex(headerRow, [
        "EM2 Remainder",
        "EM2 Remainder (EUR)",
      ]);
      const totalInvoiceCol = findColumnIndex(headerRow, [
        "Total Invoice",
        "Total Invoice (EUR)",
        "Amount",
        "Amount (EUR)",
      ]);
      const calcTypeCol = findColumnIndex(headerRow, ["Calculator Type"]);
      const noteCol = findColumnIndex(headerRow, [
        "Note",
        "Notes",
        "Бележка",
        "Бележки",
      ]);

      if (periodCol === -1 && (monthCol === -1 || yearCol === -1)) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Period",
            sheet: sheet.name,
          }),
        };
      }
      if (totalInvoiceCol === -1) {
        return {
          isValid: false,
          errorMessage: t("syncErrors.excelMissingColumn", {
            column: "Total Invoice (EUR)",
            sheet: sheet.name,
          }),
        };
      }

      const numOrZero = (row: ParsedCell[], col: number): number => {
        if (col === -1) return 0;
        const p = parseExcelAmount(row[col]);
        return p.ok ? p.value : 0;
      };

      for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
        const row = sheet.rows[r];
        if (isRowEmpty(row)) continue;
        const excelRowNum = r + 1;

        const totalInv = parseExcelAmount(row[totalInvoiceCol]);
        if (!totalInv.ok || totalInv.value < 0) {
          return {
            isValid: false,
            errorMessage: t("syncErrors.excelInvalidAmount", {
              sheet: sheet.name,
              row: excelRowNum,
              value: getRowCellText(row, totalInvoiceCol) || "—",
            }),
          };
        }

        let createdAt = new Date().toISOString();
        if (dateCol !== -1 && getRowCellText(row, dateCol)) {
          const pd = parseExcelCellDate(row[dateCol]);
          if (!pd.ok) {
            return {
              isValid: false,
              errorMessage: t("syncErrors.excelInvalidDate", {
                sheet: sheet.name,
                row: excelRowNum,
                value: getRowCellText(row, dateCol),
              }),
            };
          }
          createdAt = `${pd.isoDate}T12:00:00.000Z`;
        }

        const month = getRowCellText(row, monthCol) || MONTHS_BG[0];
        const year =
          getRowCellText(row, yearCol) || String(new Date().getFullYear());
        const periodLabel =
          getRowCellText(row, periodCol) || `${month} ${year}`.trim();

        const prevT1 = numOrZero(row, prevT1Col);
        const currT1 = numOrZero(row, currT1Col);
        const consT1 = numOrZero(row, consT1Col);
        const prevT2 = numOrZero(row, prevT2Col);
        const currT2 = numOrZero(row, currT2Col);
        const consT2 = numOrZero(row, consT2Col);
        const totalCons = numOrZero(row, totalConsCol);
        const priceT1 = numOrZero(row, priceT1Col);
        const priceT2 = numOrZero(row, priceT2Col);
        const costEm1 = numOrZero(row, costEm1Col);
        const em2Remainder = numOrZero(row, em2RemCol);
        const calcTypeRaw = getRowCellText(row, calcTypeCol).toLowerCase();
        const meterMode: "single" | "double" = calcTypeRaw.includes("1")
          ? "single"
          : "double";

        const sig = `elec|${periodLabel}|${totalInv.value.toFixed(2)}|${totalCons.toFixed(2)}`;
        const occ = nextOccurrence(sig);

        electricityHistory.push({
          id: `xl_elec_${deterministicHash(sig)}_${occ}`,
          createdAt,
          month,
          year,
          periodLabel,
          previousReading: prevT1 + prevT2,
          prevT1,
          prevT2,
          currentReading: currT1 + currT2,
          currT1,
          currT2,
          consumption: totalCons,
          consT1,
          consT2,
          unitPrice: totalCons > 0 ? round2(costEm1 / totalCons) : 0,
          priceT1,
          priceT2,
          totalCost: totalInv.value,
          costEm1,
          em2Remainder,
          ...(getRowCellText(row, noteCol)
            ? { note: getRowCellText(row, noteCol) }
            : {}),
          meterMode,
          source: "imported",
        });
        importedDataRowsCount += 1;
      }
    }
  }

  if (importedDataRowsCount === 0 && importedCategoriesRowsCount === 0) {
    return {
      isValid: false,
      errorMessage: t("syncErrors.excelNoDataRows"),
    };
  }

  const resolvedCategories: CategoriesStore = {
    expenseCategories: categoryResolver.expenseList,
    incomeCategories: categoryResolver.incomeList,
  };

  const baseSettings: AppSettings =
    currentSnapshot?.data?.settings || loadAppSettings();

  const monthsCovered = Object.keys(monthlyRecords);
  const totalIncomesCount = topLevelIncomes.length;

  const backup: BackupData = {
    version: "1.0-excel",
    appName: "Budget Force 365",
    exportDate: new Date().toISOString(),
    summary: {
      incomeCount: totalIncomesCount,
      expensesCount: totalExpensesCount,
      savingsCount: savingsItems.length,
      electricityCount: electricityHistory.length,
      categoriesCount:
        resolvedCategories.expenseCategories.length +
        resolvedCategories.incomeCategories.length,
      budgetsCount: importedBudgets.length,
      monthsCovered,
    },
    data: {
      income: topLevelIncomes,
      expenses: {
        monthlyRecords,
        totalExpensesCount,
      },
      savings: savingsItems,
      electricityHistory,
      ...(currentSnapshot?.data?.electricityLastReadings
        ? { electricityLastReadings: currentSnapshot.data.electricityLastReadings }
        : {}),
      categories: resolvedCategories,
      budgets: importedBudgets,
      settings: baseSettings,
      recurringIncomes: currentSnapshot?.data?.recurringIncomes || [],
    },
  };

  return {
    isValid: true,
    backup,
  };
}
