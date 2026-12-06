import type {
  ExpenseCategory,
  HomeInventoryItem,
  InventoryMovementRecord,
  InventoryMovementType,
} from "@/types";
import {
  formatInventoryDateDmy,
  formatInventoryTimeHm,
  getInventoryItemHealth,
  getMovementPreviousQuantity,
  normalizeExpirationDateKey,
  normalizeMinStockThreshold,
} from "@/utils/homeInventoryStorage";
import {
  ExportDateWindowPreset,
  ExportPeriodWindow,
  formatLocalDateKey,
  isDateKeyInExportWindow,
  resolveExportPeriodWindow,
} from "@/utils/exportEngine";
import {
  STYLE,
  buildXlsxWorkbookBytes,
  dateCell,
  headerCell,
  intCell,
  numCell,
  sectionCell,
  strCell,
  boldTextCell,
  type SheetSpec,
} from "@/utils/excelExport";
import {
  formatLocalizedDateTime,
  t,
  translateCategoryName,
  type SupportedLanguage,
} from "@/i18n";

export type InventoryExportPeriodPreset = ExportDateWindowPreset;

export interface InventoryExportFilterOptions {
  periodPreset: InventoryExportPeriodPreset;
  customStartDate?: string; // YYYY-MM-DD
  customEndDate?: string; // YYYY-MM-DD
  includeInventoryState: boolean;
  includeMovementHistory: boolean;
  includeExpired: boolean;
}

export interface InventoryExportParams {
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  categories: ExpenseCategory[];
  language?: SupportedLanguage;
  referenceDate?: Date;
  options?: InventoryExportFilterOptions;
}

export interface PreparedInventoryExportData {
  lang: SupportedLanguage;
  refDate: Date;
  options: InventoryExportFilterOptions;
  window: ExportPeriodWindow;
  periodLabel: string;
  dateRangeText: string;
  filteredItems: HomeInventoryItem[];
  filteredMovements: InventoryMovementRecord[];
  expiredExcludedCount: number;
  totalRawItemsCount: number;
  totalRawMovementsCount: number;
}

const DEFAULT_EXPORT_OPTIONS: InventoryExportFilterOptions = {
  periodPreset: "all",
  includeInventoryState: true,
  includeMovementHistory: true,
  includeExpired: true,
};

function resolveMovementDateKey(mov: InventoryMovementRecord): string | null {
  const fromKey = normalizeExpirationDateKey(mov.dateKey);
  if (fromKey) return fromKey;
  if (mov.date) {
    const dt = new Date(mov.date);
    if (!Number.isNaN(dt.getTime())) {
      return formatLocalDateKey(dt);
    }
  }
  return null;
}

export function getInventoryPeriodDisplayLabel(
  preset: InventoryExportPeriodPreset,
  window: ExportPeriodWindow,
  lang: SupportedLanguage
): { periodLabel: string; dateRangeText: string } {
  const startFormatted = window.startDateKey
    ? formatInventoryDateDmy(window.startDateKey)
    : "";
  const endFormatted = window.endDateKey
    ? formatInventoryDateDmy(window.endDateKey)
    : "";
  const dateRangeText =
    startFormatted && endFormatted
      ? `${startFormatted} – ${endFormatted}`
      : t("inventory.exportModal.periodAllTime", undefined, lang);

  switch (preset) {
    case "current_month":
      return {
        periodLabel: t(
          "inventory.exportModal.periodCurrentMonth",
          undefined,
          lang
        ),
        dateRangeText,
      };
    case "previous_month":
      return {
        periodLabel: t(
          "inventory.exportModal.periodPreviousMonth",
          undefined,
          lang
        ),
        dateRangeText,
      };
    case "last_3_months":
      return {
        periodLabel: t(
          "inventory.exportModal.periodLast3Months",
          undefined,
          lang
        ),
        dateRangeText,
      };
    case "last_6_months":
      return {
        periodLabel: t(
          "inventory.exportModal.periodLast6Months",
          undefined,
          lang
        ),
        dateRangeText,
      };
    case "last_12_months":
      return {
        periodLabel: t(
          "inventory.exportModal.periodLast12Months",
          undefined,
          lang
        ),
        dateRangeText,
      };
    case "custom":
      return {
        periodLabel: dateRangeText,
        dateRangeText,
      };
    case "all":
    default:
      return {
        periodLabel: t("inventory.exportModal.periodAllTime", undefined, lang),
        dateRangeText: t("inventory.exportModal.periodAllTime", undefined, lang),
      };
  }
}

export function prepareInventoryExportData(
  params: InventoryExportParams
): PreparedInventoryExportData {
  const lang: SupportedLanguage = params.language ?? "en";
  const refDate = params.referenceDate
    ? new Date(params.referenceDate)
    : new Date();
  const options: InventoryExportFilterOptions = {
    ...DEFAULT_EXPORT_OPTIONS,
    ...params.options,
  };

  const window = resolveExportPeriodWindow({
    preset: options.periodPreset,
    customStartDate: options.customStartDate,
    customEndDate: options.customEndDate,
    referenceDate: refDate,
  });

  const { periodLabel, dateRangeText } = getInventoryPeriodDisplayLabel(
    options.periodPreset,
    window,
    lang
  );

  let expiredExcludedCount = 0;
  let filteredItems: HomeInventoryItem[] = [];
  if (options.includeInventoryState) {
    if (options.includeExpired) {
      filteredItems = [...params.items];
    } else {
      filteredItems = params.items.filter((item) => {
        const isExp = getInventoryItemHealth(item, refDate).isExpired;
        if (isExp) expiredExcludedCount++;
        return !isExp;
      });
    }
  }

  const filteredMovements: InventoryMovementRecord[] =
    options.includeMovementHistory
      ? params.movements.filter((mov) =>
          isDateKeyInExportWindow(resolveMovementDateKey(mov), window)
        )
      : [];

  return {
    lang,
    refDate,
    options,
    window,
    periodLabel,
    dateRangeText,
    filteredItems,
    filteredMovements,
    expiredExcludedCount,
    totalRawItemsCount: params.items.length,
    totalRawMovementsCount: params.movements.length,
  };
}

function resolveItemCategoryLabel(
  item: { categoryId?: string; categoryName?: string },
  categoriesById: Map<string, ExpenseCategory>,
  lang: SupportedLanguage
): string {
  const cat = item.categoryId ? categoriesById.get(item.categoryId) : undefined;
  const rawName = cat?.name || item.categoryName || "";
  if (!rawName) {
    return t("inventory.uncategorizedLabel", undefined, lang);
  }
  return !cat || !cat.isCustom
    ? translateCategoryName(rawName, lang)
    : rawName;
}

function resolveStatusSummary(
  item: HomeInventoryItem,
  lang: SupportedLanguage,
  refDate: Date
): {
  stockStatusLabel: string;
  expirationDateText: string;
  expirationStatusText: string;
  isLowStock: boolean;
  isExpiringSoon: boolean;
  isExpired: boolean;
} {
  const health = getInventoryItemHealth(item, refDate);
  const stockStatusLabel = health.isLowStock
    ? t("inventory.lowStockText", undefined, lang)
    : t("inventory.okText", undefined, lang);

  const expirationDateText = health.expiration.normalizedDateKey
    ? formatInventoryDateDmy(health.expiration.normalizedDateKey)
    : t("inventory.noExpiryLabel", undefined, lang);

  let expirationStatusText = "—";
  if (health.isExpired) {
    expirationStatusText = t("inventory.expiredText", undefined, lang);
  } else if (
    health.expiration.normalizedDateKey &&
    health.expiration.daysRemaining !== null
  ) {
    const days = Math.max(1, health.expiration.daysRemaining);
    const dayWord =
      days === 1
        ? t("common.daysSingular", undefined, lang)
        : t("common.daysPlural", undefined, lang);
    expirationStatusText = `${t("inventory.expiresInLabel", undefined, lang)}: ${days} ${dayWord}`;
  }

  return {
    stockStatusLabel,
    expirationDateText,
    expirationStatusText,
    isLowStock: health.isLowStock,
    isExpiringSoon: health.isExpiringSoon,
    isExpired: health.isExpired,
  };
}

function translateMovementAction(
  action: InventoryMovementType,
  lang: SupportedLanguage
): string {
  switch (action) {
    case "receive":
      return t("inventory.movements.actionReceive", undefined, lang);
    case "remove":
      return t("inventory.movements.actionRemove", undefined, lang);
    case "expiration":
      return t("inventory.movements.actionExpiration", undefined, lang);
    default:
      return t("inventory.movements.actionAdjustment", undefined, lang);
  }
}

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export function buildInventoryTxtReport(params: InventoryExportParams): string {
  const prepared = prepareInventoryExportData(params);
  const {
    lang,
    refDate,
    options,
    periodLabel,
    dateRangeText,
    filteredItems,
    filteredMovements,
  } = prepared;
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const lowStockItems: HomeInventoryItem[] = [];
  const expiringOrExpiredItems: HomeInventoryItem[] = [];

  if (options.includeInventoryState) {
    for (const item of filteredItems) {
      const h = getInventoryItemHealth(item, refDate);
      if (h.isLowStock) lowStockItems.push(item);
      if (h.isExpired || h.isExpiringSoon) expiringOrExpiredItems.push(item);
    }
  }

  const periodDisplay =
    periodLabel === dateRangeText
      ? periodLabel
      : `${periodLabel} (${dateRangeText})`;

  const lines: string[] = [
    "=============================================================================",
    "                  BUDGET FORCE 365 - HOME INVENTORY REPORT                   ",
    "=============================================================================",
    `Generated:            ${formatLocalizedDateTime(refDate, lang)}`,
    `Movement Period:      ${periodDisplay}`,
    `Inventory Snapshot:   ${options.includeInventoryState ? "Included" : "Excluded"}`,
    `Movement History:     ${options.includeMovementHistory ? "Included" : "Excluded"}`,
    `Expired Items:        ${options.includeExpired ? "Included" : "Excluded"}`,
  ];

  if (options.includeInventoryState) {
    lines.push(`Inventory Items:      ${filteredItems.length}`);
    lines.push(`Low Stock Alerts:     ${lowStockItems.length}`);
    lines.push(`Expiring / Expired:   ${expiringOrExpiredItems.length}`);
  }
  if (options.includeMovementHistory) {
    lines.push(`Included Movements:   ${filteredMovements.length}`);
  }

  let sectionNum = 1;

  if (options.includeInventoryState) {
    lines.push("");
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    lines.push(`${sectionNum++}. INVENTORY STATE`);
    lines.push(
      "-----------------------------------------------------------------------------"
    );

    if (filteredItems.length === 0) {
      lines.push("No matching products in Home Inventory.");
    } else {
      filteredItems.forEach((item, idx) => {
        const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
        const unitLabel = t(`inventory.units.${item.unit}`, undefined, lang);
        const minQty = normalizeMinStockThreshold(item.minQuantity);
        const status = resolveStatusSummary(item, lang, refDate);
        const thresholdText = minQty > 0 ? `${minQty} ${unitLabel}` : "—";
        lines.push(`#${idx + 1} ${item.name} [${catLabel}]`);
        lines.push(
          `   Current Stock: ${item.quantity} ${unitLabel} | Minimum Threshold: ${thresholdText} | Status: ${status.stockStatusLabel}`
        );
        lines.push(
          `   Expiration Date: ${status.expirationDateText}${
            status.expirationStatusText !== "—"
              ? ` | Expiration Status: ${status.expirationStatusText}`
              : ""
          }`
        );
        if (item.notes) {
          lines.push(`   Notes: ${item.notes}`);
        }
        lines.push(
          "-----------------------------------------------------------------------------"
        );
      });
    }

    lines.push("");
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    lines.push(`${sectionNum++}. LOW STOCK ALERTS`);
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    if (lowStockItems.length === 0) {
      lines.push("All included products meet their minimum stock threshold.");
    } else {
      lowStockItems.forEach((item) => {
        const unitLabel = t(`inventory.units.${item.unit}`, undefined, lang);
        const minQty = normalizeMinStockThreshold(item.minQuantity);
        const deficit = Math.round((minQty - item.quantity) * 1000) / 1000;
        lines.push(
          `• ${item.name}: ${item.quantity} ${unitLabel} (Min: ${minQty} ${unitLabel}, Shortage: ${deficit} ${unitLabel})`
        );
      });
    }

    lines.push("");
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    lines.push(`${sectionNum++}. EXPIRATION DATES & ALERTS`);
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    if (expiringOrExpiredItems.length === 0) {
      lines.push("No matching expired or expiring-soon (<= 3 days) items.");
    } else {
      expiringOrExpiredItems.forEach((item) => {
        const status = resolveStatusSummary(item, lang, refDate);
        lines.push(
          `• ${item.name}: ${status.expirationDateText} | ${status.expirationStatusText} (Stock: ${item.quantity} ${t(`inventory.units.${item.unit}`, undefined, lang)})`
        );
      });
    }
  }

  if (options.includeMovementHistory) {
    lines.push("");
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    lines.push(`${sectionNum++}. MOVEMENT HISTORY (${periodDisplay})`);
    lines.push(
      "-----------------------------------------------------------------------------"
    );
    if (filteredMovements.length === 0) {
      lines.push("No inventory movements recorded in the selected period.");
    } else {
      filteredMovements.forEach((mov) => {
        const actionLabel = translateMovementAction(mov.action, lang);
        const unitLabel = t(`inventory.units.${mov.unit}`, undefined, lang);
        const datePart = formatInventoryDateDmy(mov.date || mov.dateKey);
        const timePart = formatInventoryTimeHm(mov.date);
        const prevQty = getMovementPreviousQuantity(mov);
        const notesPart = mov.notes ? ` | Note: ${mov.notes}` : "";
        const actorPart = mov.actor ? ` | By: ${mov.actor}` : "";
        lines.push(
          `• ${datePart} ${timePart} | ${actionLabel} | ${mov.itemName} | ${prevQty} ${unitLabel} -> ${mov.quantityAfter} ${unitLabel} | Difference: ${formatSignedDelta(mov.quantityDelta)} ${unitLabel}${notesPart}${actorPart}`
        );
      });
    }
  }

  lines.push(
    "============================================================================="
  );
  lines.push("Generated automatically by Budget Force 365 • Home Inventory Warehouse");
  return lines.join("\n");
}

export function exportInventoryToTxt(params: InventoryExportParams): void {
  const content = buildInventoryTxtReport(params);
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `BudgetForce365_HomeInventory_${dateTag}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildInventoryWorkbookBytes(
  params: InventoryExportParams
): Uint8Array {
  const prepared = prepareInventoryExportData(params);
  const {
    lang,
    refDate,
    options,
    periodLabel,
    dateRangeText,
    filteredItems,
    filteredMovements,
  } = prepared;
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const sheets: SheetSpec[] = [];
  let lowStockCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;
  let okCount = 0;

  if (options.includeInventoryState) {
    okCount = filteredItems.filter(
      (i) => getInventoryItemHealth(i, refDate).isOk
    ).length;
    expiringCount = filteredItems.filter(
      (i) => getInventoryItemHealth(i, refDate).isExpiringSoon
    ).length;

    // Sheet 1: Current Inventory
    const invRows = filteredItems.map((item) => {
      const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
      const minQty = normalizeMinStockThreshold(item.minQuantity);
      const status = resolveStatusSummary(item, lang, refDate);
      const unitLabel = t(`inventory.units.${item.unit}`, undefined, lang);
      const combinedStatus =
        status.isExpired && status.isLowStock
          ? `${status.stockStatusLabel} • ${status.expirationStatusText}`
          : status.isExpired
          ? status.expirationStatusText
          : status.isExpiringSoon
          ? `${status.stockStatusLabel} • ${status.expirationStatusText}`
          : status.stockStatusLabel;

      return [
        boldTextCell(item.name),
        strCell(catLabel),
        numCell(item.quantity, STYLE.TEXT),
        strCell(unitLabel),
        numCell(minQty, STYLE.TEXT),
        strCell(combinedStatus),
        item.expirationDate
          ? dateCell(item.expirationDate)
          : strCell(t("inventory.noExpiryLabel", undefined, lang)),
      ];
    });

    sheets.push({
      name: "Current Inventory",
      freezeHeader: true,
      autoFilter: true,
      minColWidths: [28, 20, 15, 11, 13, 24, 16],
      rows: [
        [
          headerCell("Product Name"),
          headerCell("Category"),
          headerCell("Current Stock"),
          headerCell("Unit"),
          headerCell("Threshold"),
          headerCell("Status"),
          headerCell("Expiration Date"),
        ],
        ...invRows,
      ],
    });
  }

  // Sheet 2: Movement History
  if (options.includeMovementHistory) {
    const movementRows = filteredMovements.map((mov) => {
      const actionLabel = translateMovementAction(mov.action, lang);
      const prevQty = getMovementPreviousQuantity(mov);
      const movDateKey =
        normalizeExpirationDateKey(mov.dateKey) ||
        resolveMovementDateKey(mov) ||
        "";
      return [
        movDateKey ? dateCell(movDateKey) : strCell(""),
        strCell(formatInventoryTimeHm(mov.date)),
        boldTextCell(actionLabel),
        strCell(mov.itemName),
        numCell(prevQty, STYLE.TEXT),
        numCell(mov.quantityAfter, STYLE.TEXT),
        numCell(mov.quantityDelta, STYLE.TEXT),
        strCell(mov.notes || ""),
      ];
    });

    sheets.push({
      name: "Movement History",
      freezeHeader: true,
      autoFilter: true,
      minColWidths: [13, 9, 20, 26, 14, 14, 13, 32],
      rows: [
        [
          headerCell("Date"),
          headerCell("Time"),
          headerCell("Movement Type"),
          headerCell("Product"),
          headerCell("Old Quantity"),
          headerCell("New Quantity"),
          headerCell("Difference"),
          headerCell("Notes"),
        ],
        ...movementRows,
      ],
    });
  }

  if (options.includeInventoryState) {
    // Sheet 3: Expired Items (only included when Include Expired Items is checked)
    const expiredItemsList = filteredItems.filter(
      (i) => getInventoryItemHealth(i, refDate).isExpired
    );
    expiredCount = expiredItemsList.length;

    if (options.includeExpired) {
      const expiredRows = expiredItemsList.map((item) => {
        const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
        return [
          boldTextCell(item.name),
          strCell(catLabel),
          item.expirationDate ? dateCell(item.expirationDate) : strCell(""),
          numCell(item.quantity, STYLE.TEXT),
          strCell(t("inventory.expiredText", undefined, lang)),
        ];
      });

      sheets.push({
        name: "Expired Items",
        freezeHeader: true,
        autoFilter: true,
        minColWidths: [28, 20, 16, 13, 18],
        rows: [
          [
            headerCell("Product"),
            headerCell("Category"),
            headerCell("Expiration Date"),
            headerCell("Quantity"),
            headerCell("Status"),
          ],
          ...expiredRows,
        ],
      });
    }

    // Sheet 4: Low Stock Products
    const lowStockItemsList = filteredItems.filter(
      (item) => getInventoryItemHealth(item, refDate).isLowStock
    );
    lowStockCount = lowStockItemsList.length;

    const lowStockRows = lowStockItemsList.map((item) => {
      const minQty = normalizeMinStockThreshold(item.minQuantity);
      const diff = Math.round((item.quantity - minQty) * 1000) / 1000;
      return [
        boldTextCell(item.name),
        numCell(item.quantity, STYLE.TEXT),
        numCell(minQty, STYLE.TEXT),
        numCell(diff, STYLE.TEXT),
        strCell(t("inventory.lowStockText", undefined, lang)),
      ];
    });

    sheets.push({
      name: "Low Stock Products",
      freezeHeader: true,
      autoFilter: true,
      minColWidths: [28, 17, 19, 14, 18],
      rows: [
        [
          headerCell("Product"),
          headerCell("Current Quantity"),
          headerCell("Minimum Threshold"),
          headerCell("Difference"),
          headerCell("Status"),
        ],
        ...lowStockRows,
      ],
    });
  }

  // Summary Sheet (metadata & audit overview)
  const summaryRows: SheetSpec["rows"] = [
    [sectionCell("Budget Force 365 - Home Inventory Summary")],
    [boldTextCell("Export Date"), dateCell(refDate.toISOString().slice(0, 10))],
    [boldTextCell("Movement Period"), strCell(periodLabel)],
    [boldTextCell("Date Range"), strCell(dateRangeText)],
    [
      boldTextCell("Include Current Inventory State"),
      strCell(options.includeInventoryState ? "Yes" : "No"),
    ],
    [
      boldTextCell("Include Movement History"),
      strCell(options.includeMovementHistory ? "Yes" : "No"),
    ],
    [
      boldTextCell("Include Expired Items"),
      strCell(options.includeExpired ? "Yes" : "No"),
    ],
  ];

  if (options.includeInventoryState) {
    summaryRows.push(
      [boldTextCell("Exported Inventory Items"), intCell(filteredItems.length)],
      [boldTextCell("Products OK"), intCell(okCount)],
      [boldTextCell("Low Stock Alerts"), intCell(lowStockCount)],
      [boldTextCell("Expiring Soon (<= 3 days)"), intCell(expiringCount)],
      [boldTextCell("Expired Products"), intCell(expiredCount)]
    );
  }
  summaryRows.push([
    boldTextCell("Total Categories"),
    intCell(params.categories.length),
  ]);
  if (options.includeMovementHistory) {
    summaryRows.push([
      boldTextCell("Included Movement Entries"),
      intCell(filteredMovements.length),
    ]);
  }

  sheets.push({
    name: "Summary",
    freezeHeader: false,
    autoFilter: false,
    minColWidths: [34, 24],
    rows: summaryRows,
  });

  return buildXlsxWorkbookBytes(sheets);
}

export function exportInventoryToExcel(params: InventoryExportParams): void {
  const bytes = buildInventoryWorkbookBytes(params);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `BudgetForce365_HomeInventory_${dateTag}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportInventoryToPng(params: InventoryExportParams): void {
  if (typeof document === "undefined") return;
  const prepared = prepareInventoryExportData(params);
  const {
    lang,
    refDate,
    options,
    periodLabel,
    dateRangeText,
    filteredItems,
    filteredMovements,
  } = prepared;
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const lowStockCount = filteredItems.filter(
    (i) => getInventoryItemHealth(i, refDate).isLowStock
  ).length;
  const expiringCount = filteredItems.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpiringSoon
  ).length;
  const expiredCount = filteredItems.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpired
  ).length;

  const receiveMovementsCount = filteredMovements.filter(
    (m) => m.action === "receive"
  ).length;
  const removeMovementsCount = filteredMovements.filter(
    (m) => m.action === "remove"
  ).length;
  const otherMovementsCount =
    filteredMovements.length - receiveMovementsCount - removeMovementsCount;

  const invDisplay = options.includeInventoryState
    ? filteredItems.slice(0, 22)
    : [];
  const movDisplay = options.includeMovementHistory
    ? filteredMovements.slice(0, 14)
    : [];

  const width = 1360;
  const invRowsHeight = options.includeInventoryState
    ? Math.max(1, invDisplay.length) * 40 + 48
    : 0;
  const movRowsHeight = options.includeMovementHistory
    ? Math.max(1, movDisplay.length) * 38 + 48
    : 0;

  let totalHeight = 256; // Header + KPI strip
  if (options.includeInventoryState) {
    totalHeight += 32 + invRowsHeight;
  }
  if (options.includeMovementHistory) {
    totalHeight += (options.includeInventoryState ? 44 : 32) + movRowsHeight;
  }
  totalHeight += 64; // Footer

  const height = Math.max(380, totalHeight);

  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.scale(2, 2);

  // Canvas background
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, width, height);

  // Top dark header
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, width, 114);
  ctx.fillStyle = "#4f46e5";
  ctx.fillRect(0, 111, width, 3);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("BUDGET FORCE 365 • HOME INVENTORY WAREHOUSE REPORT", 40, 48);

  const periodMeta =
    periodLabel === dateRangeText
      ? periodLabel
      : `${periodLabel} (${dateRangeText})`;
  const subtitleParts = [
    `Generated: ${formatLocalizedDateTime(refDate, lang)}`,
    `Period: ${periodMeta}`,
  ];
  if (options.includeInventoryState) {
    subtitleParts.push(`Items: ${filteredItems.length}`);
  }
  if (options.includeMovementHistory) {
    subtitleParts.push(`Movements: ${filteredMovements.length}`);
  }
  if (!options.includeExpired) {
    subtitleParts.push("Expired: Excluded");
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = "13px sans-serif";
  ctx.fillText(subtitleParts.join(" • "), 40, 78);

  // KPI strip (4 boxes)
  const kpiY = 136;
  const kpiW = (width - 80 - 48) / 4;
  const kpis = options.includeInventoryState
    ? [
        {
          label: "INVENTORY ITEMS",
          value: String(filteredItems.length),
          color: "#0f172a",
        },
        {
          label: "LOW STOCK ALERTS",
          value: String(lowStockCount),
          color: lowStockCount > 0 ? "#c2410c" : "#047857",
        },
        {
          label: "EXPIRING SOON (<= 3D)",
          value: String(expiringCount),
          color: expiringCount > 0 ? "#b45309" : "#0f172a",
        },
        {
          label: options.includeExpired
            ? "EXPIRED PRODUCTS"
            : "EXPIRED (EXCLUDED)",
          value: options.includeExpired ? String(expiredCount) : "Excluded",
          color:
            options.includeExpired && expiredCount > 0 ? "#be123c" : "#64748b",
        },
      ]
    : [
        {
          label: "INCLUDED MOVEMENTS",
          value: String(filteredMovements.length),
          color: "#0f172a",
        },
        {
          label: "RECEIVE STOCK",
          value: String(receiveMovementsCount),
          color: "#047857",
        },
        {
          label: "REMOVE STOCK",
          value: String(removeMovementsCount),
          color: "#c2410c",
        },
        {
          label: "CORRECTIONS / EXPIRY",
          value: String(otherMovementsCount),
          color: "#4338ca",
        },
      ];

  kpis.forEach((kpi, i) => {
    const x = 40 + i * (kpiW + 16);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(x, kpiY, kpiW, 82, 10);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(kpi.label, x + 16, kpiY + 26);

    ctx.fillStyle = kpi.color;
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(kpi.value, x + 16, kpiY + 60);
  });

  let nextY = 248;

  // Section 1: Inventory State (when enabled)
  if (options.includeInventoryState) {
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText(
      `INVENTORY STATE (${filteredItems.length})`,
      40,
      nextY
    );

    const invTableY = nextY + 14;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(40, invTableY, width - 80, invRowsHeight, 10);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.roundRect(40, invTableY, width - 80, 40, [10, 10, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText("PRODUCT", 56, invTableY + 25);
    ctx.fillText("CATEGORY", 320, invTableY + 25);
    ctx.fillText("CURRENT STOCK", 520, invTableY + 25);
    ctx.fillText("THRESHOLD", 670, invTableY + 25);
    ctx.fillText("STATUS", 805, invTableY + 25);
    ctx.fillText("EXPIRATION DATE", 955, invTableY + 25);
    ctx.fillText("EXPIRATION STATUS", 1110, invTableY + 25);

    if (invDisplay.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px sans-serif";
      ctx.fillText("No matching products in inventory.", 56, invTableY + 66);
    } else {
      invDisplay.forEach((item, idx) => {
        const rowY = invTableY + 40 + idx * 40;
        if (idx % 2 === 1) {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(41, rowY, width - 82, 40);
        }
        ctx.strokeStyle = "#f1f5f9";
        ctx.beginPath();
        ctx.moveTo(40, rowY + 40);
        ctx.lineTo(width - 40, rowY + 40);
        ctx.stroke();

        const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
        const minQty = normalizeMinStockThreshold(item.minQuantity);
        const status = resolveStatusSummary(item, lang, refDate);
        const unitLabel = t(`inventory.units.${item.unit}`, undefined, lang);

        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(item.name.slice(0, 30), 56, rowY + 25);

        ctx.fillStyle = "#475569";
        ctx.font = "12px sans-serif";
        ctx.fillText(catLabel.slice(0, 22), 320, rowY + 25);

        ctx.fillStyle = status.isLowStock ? "#c2410c" : "#0f172a";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(`${item.quantity} ${unitLabel}`, 520, rowY + 25);

        ctx.fillStyle = "#64748b";
        ctx.font = "12px sans-serif";
        ctx.fillText(
          minQty > 0 ? `${minQty} ${unitLabel}` : "—",
          670,
          rowY + 25
        );

        ctx.fillStyle = status.isLowStock ? "#c2410c" : "#047857";
        ctx.font = "bold 11px sans-serif";
        ctx.fillText(status.stockStatusLabel.slice(0, 18), 805, rowY + 25);

        ctx.fillStyle = "#475569";
        ctx.font = "12px sans-serif";
        ctx.fillText(status.expirationDateText.slice(0, 16), 955, rowY + 25);

        ctx.fillStyle = status.isExpired
          ? "#be123c"
          : status.isExpiringSoon
          ? "#b45309"
          : "#475569";
        ctx.font =
          status.isExpired || status.isExpiringSoon
            ? "bold 11px sans-serif"
            : "11px sans-serif";
        ctx.fillText(status.expirationStatusText.slice(0, 24), 1110, rowY + 25);
      });
    }

    nextY = invTableY + invRowsHeight + 44;
  }

  // Section 2: Movement History (when enabled)
  if (options.includeMovementHistory) {
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText(
      `MOVEMENT HISTORY (${filteredMovements.length}) • ${periodLabel.toUpperCase()}`,
      40,
      nextY - 12
    );

    const movTableY = nextY;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(40, movTableY, width - 80, movRowsHeight, 10);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(40, movTableY, width - 80, 38, [10, 10, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText("DATE", 56, movTableY + 24);
    ctx.fillText("TIME", 155, movTableY + 24);
    ctx.fillText("OPERATION", 230, movTableY + 24);
    ctx.fillText("PRODUCT", 410, movTableY + 24);
    ctx.fillText("OLD QTY", 680, movTableY + 24);
    ctx.fillText("NEW QTY", 800, movTableY + 24);
    ctx.fillText("DIFFERENCE", 920, movTableY + 24);
    ctx.fillText("NOTE", 1055, movTableY + 24);

    if (movDisplay.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "12px sans-serif";
      ctx.fillText(
        "No movements recorded in the selected period.",
        56,
        movTableY + 62
      );
    } else {
      movDisplay.forEach((mov, idx) => {
        const rowY = movTableY + 38 + idx * 38;
        if (idx % 2 === 1) {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(41, rowY, width - 82, 38);
        }
        ctx.strokeStyle = "#f1f5f9";
        ctx.beginPath();
        ctx.moveTo(40, rowY + 38);
        ctx.lineTo(width - 40, rowY + 38);
        ctx.stroke();

        const unitLabel = t(`inventory.units.${mov.unit}`, undefined, lang);
        const prevQty = getMovementPreviousQuantity(mov);
        const dateStr = formatInventoryDateDmy(mov.date || mov.dateKey);
        const timeStr = formatInventoryTimeHm(mov.date);

        ctx.fillStyle = "#475569";
        ctx.font = "11px sans-serif";
        ctx.fillText(dateStr, 56, rowY + 23);
        ctx.fillText(timeStr, 155, rowY + 23);

        ctx.fillStyle =
          mov.action === "receive"
            ? "#047857"
            : mov.action === "remove"
            ? "#c2410c"
            : mov.action === "expiration"
            ? "#be123c"
            : "#4338ca";
        ctx.font = "bold 11px sans-serif";
        ctx.fillText(
          translateMovementAction(mov.action, lang).slice(0, 22),
          230,
          rowY + 23
        );

        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(mov.itemName.slice(0, 28), 410, rowY + 23);

        ctx.fillStyle = "#475569";
        ctx.font = "12px sans-serif";
        ctx.fillText(`${prevQty} ${unitLabel}`, 680, rowY + 23);
        ctx.fillText(`${mov.quantityAfter} ${unitLabel}`, 800, rowY + 23);

        ctx.fillStyle =
          mov.quantityDelta > 0
            ? "#047857"
            : mov.quantityDelta < 0
            ? "#be123c"
            : "#64748b";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(
          `${formatSignedDelta(mov.quantityDelta)} ${unitLabel}`,
          920,
          rowY + 23
        );

        ctx.fillStyle = "#64748b";
        ctx.font = "11px sans-serif";
        ctx.fillText((mov.notes || "—").slice(0, 32), 1055, rowY + 23);
      });
    }
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = "12px sans-serif";
  ctx.fillText(
    `Budget Force 365 • Home Inventory Warehouse • ${periodLabel}`,
    40,
    height - 22
  );

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = dataUrl;
  link.download = `BudgetForce365_HomeInventory_${dateTag}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
