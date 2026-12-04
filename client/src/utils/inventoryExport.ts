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
  normalizeMinStockThreshold,
} from "@/utils/homeInventoryStorage";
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

export interface InventoryExportParams {
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  categories: ExpenseCategory[];
  language?: SupportedLanguage;
  referenceDate?: Date;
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
  const lang: SupportedLanguage = params.language ?? "en";
  const refDate = params.referenceDate ? new Date(params.referenceDate) : new Date();
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const lowStockItems: HomeInventoryItem[] = [];
  const expiringOrExpiredItems: HomeInventoryItem[] = [];

  for (const item of params.items) {
    const h = getInventoryItemHealth(item, refDate);
    if (h.isLowStock) lowStockItems.push(item);
    if (h.isExpired || h.isExpiringSoon) expiringOrExpiredItems.push(item);
  }

  const lines: string[] = [
    "=============================================================================",
    "                  BUDGET FORCE 365 - HOME INVENTORY REPORT                   ",
    "=============================================================================",
    `Generated:            ${formatLocalizedDateTime(refDate, lang)}`,
    `Total Products:       ${params.items.length}`,
    `Low Stock Alerts:     ${lowStockItems.length}`,
    `Expiring / Expired:   ${expiringOrExpiredItems.length}`,
    `Movement Records:     ${params.movements.length}`,
    "",
    "-----------------------------------------------------------------------------",
    "1. INVENTORY STATE",
    "-----------------------------------------------------------------------------",
  ];

  if (params.items.length === 0) {
    lines.push("No products in Home Inventory.");
  } else {
    params.items.forEach((item, idx) => {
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
  lines.push("-----------------------------------------------------------------------------");
  lines.push("2. LOW STOCK ALERTS");
  lines.push("-----------------------------------------------------------------------------");
  if (lowStockItems.length === 0) {
    lines.push("All products meet their minimum stock threshold.");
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
  lines.push("-----------------------------------------------------------------------------");
  lines.push("3. EXPIRATION DATES & ALERTS");
  lines.push("-----------------------------------------------------------------------------");
  if (expiringOrExpiredItems.length === 0) {
    lines.push("No expired or expiring-soon (<= 3 days) items.");
  } else {
    expiringOrExpiredItems.forEach((item) => {
      const status = resolveStatusSummary(item, lang, refDate);
      lines.push(
        `• ${item.name}: ${status.expirationDateText} | ${status.expirationStatusText} (Stock: ${item.quantity} ${t(`inventory.units.${item.unit}`, undefined, lang)})`
      );
    });
  }

  lines.push("");
  lines.push("-----------------------------------------------------------------------------");
  lines.push("4. MOVEMENT HISTORY");
  lines.push("-----------------------------------------------------------------------------");
  if (params.movements.length === 0) {
    lines.push("No inventory movements recorded.");
  } else {
    params.movements.forEach((mov) => {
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

  lines.push("=============================================================================");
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
  const lang: SupportedLanguage = params.language ?? "en";
  const refDate = params.referenceDate ? new Date(params.referenceDate) : new Date();
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  // Sheet 1: Inventory State
  const invRows = params.items.map((item) => {
    const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
    const minQty = normalizeMinStockThreshold(item.minQuantity);
    const status = resolveStatusSummary(item, lang, refDate);
    const variance =
      minQty > 0 ? Math.round((item.quantity - minQty) * 1000) / 1000 : 0;

    return [
      boldTextCell(item.name),
      strCell(catLabel),
      numCell(item.quantity, STYLE.TEXT),
      numCell(minQty, STYLE.TEXT),
      numCell(variance, STYLE.TEXT),
      strCell(t(`inventory.units.${item.unit}`, undefined, lang)),
      strCell(status.stockStatusLabel),
      item.expirationDate
        ? dateCell(item.expirationDate)
        : strCell(t("inventory.noExpiryLabel", undefined, lang)),
      strCell(status.expirationStatusText),
      strCell(item.notes || ""),
      strCell(item.sourceMerchant || ""),
    ];
  });

  const currentSheet: SheetSpec = {
    name: "Inventory State",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [26, 20, 14, 15, 14, 10, 16, 15, 22, 30, 20],
    rows: [
      [
        headerCell("Product"),
        headerCell("Category"),
        headerCell("Current Stock"),
        headerCell("Threshold"),
        headerCell("Threshold Variance"),
        headerCell("Unit"),
        headerCell("Status"),
        headerCell("Expiration Date"),
        headerCell("Expiration Status"),
        headerCell("Notes"),
        headerCell("Source"),
      ],
      ...invRows,
    ],
  };

  // Sheet 2: Low Stock & Expiry Alerts
  const lowStockRows = params.items
    .filter((item) => getInventoryItemHealth(item, refDate).isLowStock)
    .map((item) => {
      const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
      const minQty = normalizeMinStockThreshold(item.minQuantity);
      const shortage = Math.round(Math.max(0, minQty - item.quantity) * 1000) / 1000;
      return [
        boldTextCell(item.name),
        strCell(catLabel),
        numCell(item.quantity, STYLE.TEXT),
        numCell(minQty, STYLE.TEXT),
        numCell(shortage, STYLE.TEXT),
        strCell(t(`inventory.units.${item.unit}`, undefined, lang)),
        strCell(t("inventory.lowStockText", undefined, lang)),
      ];
    });

  const expiryRows = params.items
    .filter((item) => {
      const h = getInventoryItemHealth(item, refDate);
      return h.isExpired || h.isExpiringSoon;
    })
    .map((item) => {
      const h = getInventoryItemHealth(item, refDate);
      const status = resolveStatusSummary(item, lang, refDate);
      const catLabel = resolveItemCategoryLabel(item, categoriesById, lang);
      return [
        boldTextCell(item.name),
        strCell(catLabel),
        numCell(item.quantity, STYLE.TEXT),
        strCell(t(`inventory.units.${item.unit}`, undefined, lang)),
        item.expirationDate ? dateCell(item.expirationDate) : strCell(""),
        intCell(h.expiration.daysRemaining ?? 0),
        strCell(status.expirationStatusText),
      ];
    });

  const alertsSheet: SheetSpec = {
    name: "Low Stock & Expiry",
    freezeHeader: false,
    autoFilter: false,
    minColWidths: [26, 20, 14, 15, 16, 12, 22],
    rows: [
      [sectionCell("Low Stock Alerts (Current Stock < Minimum Threshold)")],
      [
        headerCell("Product"),
        headerCell("Category"),
        headerCell("Current Stock"),
        headerCell("Threshold"),
        headerCell("Shortage"),
        headerCell("Unit"),
        headerCell("Status"),
      ],
      ...(lowStockRows.length > 0
        ? lowStockRows
        : [[strCell("No low stock alerts")]]),
      [],
      [sectionCell("Expiration Alerts (Expired & Expiring <= 3 Days)")],
      [
        headerCell("Product"),
        headerCell("Category"),
        headerCell("Current Stock"),
        headerCell("Unit"),
        headerCell("Expiration Date"),
        headerCell("Days Remaining"),
        headerCell("Expiration Status"),
      ],
      ...(expiryRows.length > 0
        ? expiryRows
        : [[strCell("No expiration alerts")]]),
    ],
  };

  // Sheet 3: Movement History
  const movementRows = params.movements.map((mov) => {
    const catLabel = resolveItemCategoryLabel(mov, categoriesById, lang);
    const actionLabel = translateMovementAction(mov.action, lang);
    const unitLabel = t(`inventory.units.${mov.unit}`, undefined, lang);
    const prevQty = getMovementPreviousQuantity(mov);
    return [
      dateCell(mov.dateKey),
      strCell(formatInventoryTimeHm(mov.date)),
      boldTextCell(actionLabel),
      strCell(mov.itemName),
      strCell(catLabel),
      numCell(prevQty, STYLE.TEXT),
      numCell(mov.quantityAfter, STYLE.TEXT),
      strCell(formatSignedDelta(mov.quantityDelta)),
      strCell(unitLabel),
      strCell(mov.notes || ""),
      strCell(mov.actor || ""),
    ];
  });

  const movementSheet: SheetSpec = {
    name: "Movement History",
    freezeHeader: true,
    autoFilter: true,
    minColWidths: [13, 9, 20, 24, 18, 14, 14, 13, 10, 28, 20],
    rows: [
      [
        headerCell("Date"),
        headerCell("Time"),
        headerCell("Operation"),
        headerCell("Product"),
        headerCell("Category"),
        headerCell("Old Quantity"),
        headerCell("New Quantity"),
        headerCell("Difference"),
        headerCell("Unit"),
        headerCell("Note"),
        headerCell("Actor"),
      ],
      ...movementRows,
    ],
  };

  // Sheet 4: Summary
  const expiredCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpired
  ).length;
  const expiringCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpiringSoon
  ).length;
  const okCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isOk
  ).length;

  const summarySheet: SheetSpec = {
    name: "Summary",
    freezeHeader: false,
    autoFilter: false,
    minColWidths: [34, 18],
    rows: [
      [sectionCell("Budget Force 365 - Home Inventory Summary")],
      [boldTextCell("Export Date"), dateCell(refDate.toISOString().slice(0, 10))],
      [boldTextCell("Total Products"), intCell(params.items.length)],
      [boldTextCell("Products OK"), intCell(okCount)],
      [boldTextCell("Low Stock Alerts"), intCell(lowStockRows.length)],
      [boldTextCell("Expiring Soon (<= 3 days)"), intCell(expiringCount)],
      [boldTextCell("Expired Products"), intCell(expiredCount)],
      [boldTextCell("Total Categories"), intCell(params.categories.length)],
      [boldTextCell("Movement History Entries"), intCell(params.movements.length)],
    ],
  };

  return buildXlsxWorkbookBytes([
    currentSheet,
    alertsSheet,
    movementSheet,
    summarySheet,
  ]);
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
  const lang: SupportedLanguage = params.language ?? "en";
  const refDate = params.referenceDate ? new Date(params.referenceDate) : new Date();
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const lowStockCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isLowStock
  ).length;
  const expiringCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpiringSoon
  ).length;
  const expiredCount = params.items.filter(
    (i) => getInventoryItemHealth(i, refDate).isExpired
  ).length;

  const invDisplay = params.items.slice(0, 22);
  const movDisplay = params.movements.slice(0, 14);

  const width = 1360;
  const invRowsHeight = Math.max(1, invDisplay.length) * 40 + 48;
  const movRowsHeight = Math.max(1, movDisplay.length) * 38 + 48;
  const height = 296 + invRowsHeight + 76 + movRowsHeight + 64;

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

  ctx.fillStyle = "#94a3b8";
  ctx.font = "13px sans-serif";
  ctx.fillText(
    `Generated: ${formatLocalizedDateTime(refDate, lang)} • Products: ${params.items.length} • Movements: ${params.movements.length}`,
    40,
    78
  );

  // KPI strip (4 boxes)
  const kpiY = 136;
  const kpiW = (width - 80 - 48) / 4;
  const kpis = [
    {
      label: "TOTAL PRODUCTS",
      value: String(params.items.length),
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
      label: "EXPIRED PRODUCTS",
      value: String(expiredCount),
      color: expiredCount > 0 ? "#be123c" : "#0f172a",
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

  // Section 1: Inventory State
  const invSectionLabelY = 248;
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("INVENTORY STATE", 40, invSectionLabelY);

  const invTableY = 262;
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
    ctx.fillText("No products in inventory.", 56, invTableY + 66);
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
      ctx.font = status.isExpired || status.isExpiringSoon ? "bold 11px sans-serif" : "11px sans-serif";
      ctx.fillText(status.expirationStatusText.slice(0, 24), 1110, rowY + 25);
    });
  }

  // Section 2: Movement History
  const movTableY = invTableY + invRowsHeight + 44;
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("MOVEMENT HISTORY", 40, movTableY - 12);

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
    ctx.fillText("No movements recorded yet.", 56, movTableY + 62);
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
      ctx.fillText(translateMovementAction(mov.action, lang).slice(0, 22), 230, rowY + 23);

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

  ctx.fillStyle = "#94a3b8";
  ctx.font = "12px sans-serif";
  ctx.fillText(
    `Budget Force 365 • Home Inventory Warehouse • ${params.items.length} products, ${params.movements.length} movements`,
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
