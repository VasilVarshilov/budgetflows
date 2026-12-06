import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Package,
  X,
} from "lucide-react";
import type {
  ExpenseCategory,
  HomeInventoryItem,
  InventoryMovementRecord,
} from "@/types";
import {
  InventoryExportFilterOptions,
  InventoryExportPeriodPreset,
  exportInventoryToExcel,
  exportInventoryToPng,
  exportInventoryToTxt,
  prepareInventoryExportData,
} from "@/utils/inventoryExport";
import { formatLocalDateKey } from "@/utils/exportEngine";
import { useI18n } from "@/i18n";

interface InventoryExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  categories: ExpenseCategory[];
}

const PERIOD_PRESETS: InventoryExportPeriodPreset[] = [
  "current_month",
  "previous_month",
  "last_3_months",
  "last_6_months",
  "last_12_months",
  "custom",
  "all",
];

export const InventoryExportModal: React.FC<InventoryExportModalProps> = ({
  isOpen,
  onClose,
  items,
  movements,
  categories,
}) => {
  const { language, t } = useI18n();

  const [periodPreset, setPeriodPreset] =
    useState<InventoryExportPeriodPreset>("last_3_months");
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateKey(d);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() =>
    formatLocalDateKey(new Date())
  );

  const [includeInventoryState, setIncludeInventoryState] = useState(true);
  const [includeMovementHistory, setIncludeMovementHistory] = useState(true);
  const [includeExpired, setIncludeExpired] = useState(true);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFeedbackMessage(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const filterOptions: InventoryExportFilterOptions = useMemo(
    () => ({
      periodPreset,
      customStartDate,
      customEndDate,
      includeInventoryState,
      includeMovementHistory,
      includeExpired,
    }),
    [
      periodPreset,
      customStartDate,
      customEndDate,
      includeInventoryState,
      includeMovementHistory,
      includeExpired,
    ]
  );

  const previewData = useMemo(
    () =>
      prepareInventoryExportData({
        items,
        movements,
        categories,
        language,
        options: filterOptions,
      }),
    [items, movements, categories, language, filterOptions]
  );

  if (!isOpen) return null;

  const hasAnySection = includeInventoryState || includeMovementHistory;

  const getPresetLabel = (preset: InventoryExportPeriodPreset): string => {
    switch (preset) {
      case "current_month":
        return t("inventory.exportModal.periodCurrentMonth");
      case "previous_month":
        return t("inventory.exportModal.periodPreviousMonth");
      case "last_3_months":
        return t("inventory.exportModal.periodLast3Months");
      case "last_6_months":
        return t("inventory.exportModal.periodLast6Months");
      case "last_12_months":
        return t("inventory.exportModal.periodLast12Months");
      case "custom":
        return t("inventory.exportModal.periodCustom");
      case "all":
      default:
        return t("inventory.exportModal.periodAllTime");
    }
  };

  const handleRunExport = (format: "txt" | "png" | "excel") => {
    if (!hasAnySection) return;
    const params = {
      items,
      movements,
      categories,
      language,
      referenceDate: previewData.refDate,
      options: filterOptions,
    };
    if (format === "txt") {
      exportInventoryToTxt(params);
      setFeedbackMessage(t("inventory.exportModal.toastTxtSuccess"));
    } else if (format === "png") {
      exportInventoryToPng(params);
      setFeedbackMessage(t("inventory.exportModal.toastPngSuccess"));
    } else {
      exportInventoryToExcel(params);
      setFeedbackMessage(t("inventory.exportModal.toastExcelSuccess"));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inventory-export-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl modal-panel-safe sm:max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-xs shrink-0">
              <Download className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="inventory-export-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight truncate"
              >
                {t("inventory.exportModal.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("inventory.exportModal.subtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer shrink-0"
            aria-label={t("common.close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
          {/* 1. Movement Period Filter */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{t("inventory.exportModal.periodHeading")}</span>
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t("inventory.exportModal.periodAppliesHint")}
              </span>
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-700"
              role="group"
              aria-label={t("inventory.exportModal.periodHeading")}
            >
              {PERIOD_PRESETS.map((preset) => {
                const selected = periodPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPeriodPreset(preset)}
                    aria-pressed={selected}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer text-center ${
                      preset === "all" ? "col-span-2 sm:col-span-3" : ""
                    } ${
                      selected
                        ? "bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-200 shadow-2xs"
                        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {getPresetLabel(preset)}
                  </button>
                );
              })}
            </div>

            {periodPreset === "custom" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="min-w-0">
                  <label
                    htmlFor="inv-export-from-date"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1"
                  >
                    {t("exportCenter.fromDate")}
                  </label>
                  <input
                    id="inv-export-from-date"
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full min-w-0 max-w-full min-h-[42px] text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="inv-export-to-date"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1"
                  >
                    {t("exportCenter.toDate")}
                  </label>
                  <input
                    id="inv-export-to-date"
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full min-w-0 max-w-full min-h-[42px] text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Export Content Options */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
              {t("inventory.exportModal.optionsHeading")}
            </span>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <label className="min-h-[46px] px-3.5 py-2.5 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInventoryState}
                  onChange={(e) => setIncludeInventoryState(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white block">
                    {t("inventory.exportModal.includeInventoryState")}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {t("inventory.exportModal.includeInventoryStateHint")}
                  </span>
                </div>
              </label>

              <label className="min-h-[46px] px-3.5 py-2.5 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMovementHistory}
                  onChange={(e) => setIncludeMovementHistory(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white block">
                    {t("inventory.exportModal.includeMovementHistory")}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {t("inventory.exportModal.includeMovementHistoryHint")}
                  </span>
                </div>
              </label>

              <label className="min-h-[46px] px-3.5 py-2.5 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExpired}
                  onChange={(e) => setIncludeExpired(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white block">
                    {t("inventory.exportModal.includeExpiredItems")}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    {t("inventory.exportModal.includeExpiredItemsHint")}
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* 3. Live Export Preview */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
              {t("inventory.exportModal.previewHeading")}
            </span>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t("inventory.exportModal.previewPeriodLabel")}
                </span>
                <div className="text-right">
                  <span className="text-xs sm:text-sm font-bold text-indigo-700 dark:text-indigo-300 block">
                    {previewData.periodLabel}
                  </span>
                  {previewData.dateRangeText !== previewData.periodLabel && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums block">
                      {previewData.dateRangeText}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {t("inventory.exportModal.previewIncludedMovements")}
                    </span>
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {includeMovementHistory
                      ? previewData.filteredMovements.length
                      : t("inventory.exportModal.excludedShort")}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Package className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {t("inventory.exportModal.previewInventoryItems")}
                    </span>
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {includeInventoryState
                      ? previewData.filteredItems.length
                      : t("inventory.exportModal.excludedShort")}
                  </div>
                  {includeInventoryState &&
                    !includeExpired &&
                    previewData.expiredExcludedCount > 0 && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block tabular-nums">
                        {t("inventory.exportModal.expiredExcludedNote", {
                          count: previewData.expiredExcludedCount,
                        })}
                      </span>
                    )}
                </div>
              </div>
            </div>
          </div>

          {!hasAnySection && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t("inventory.exportModal.selectSectionError")}</span>
            </div>
          )}

          {feedbackMessage && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-semibold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{feedbackMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Format Buttons */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
          >
            {t("common.close")}
          </button>

          <button
            type="button"
            disabled={!hasAnySection}
            onClick={() => handleRunExport("txt")}
            className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 text-slate-700 dark:text-slate-200 font-semibold border border-slate-300 dark:border-slate-700 rounded-xl shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed text-xs sm:text-sm whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>TXT</span>
          </button>

          <button
            type="button"
            disabled={!hasAnySection}
            onClick={() => handleRunExport("png")}
            className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white font-semibold rounded-xl shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed text-xs sm:text-sm whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            disabled={!hasAnySection}
            onClick={() => handleRunExport("excel")}
            className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-semibold rounded-xl shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed text-xs sm:text-sm whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>Excel (.xlsx)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
