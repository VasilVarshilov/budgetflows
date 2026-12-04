import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Calendar,
  Check,
  ChevronRight,
  Package,
  Plus,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type {
  ExpenseCategory,
  HomeInventoryItem,
  InventoryMovementRecord,
  InventoryUnit,
} from "@/types";
import {
  INVENTORY_UNITS,
  normalizeExpirationDateKey,
  normalizeMinStockThreshold,
  normalizePositiveQuantity,
  receiveInventoryStock,
  removeInventoryStock,
} from "@/utils/homeInventoryStorage";
import {
  AVAILABLE_ICONS_MAP,
  getCategoryBadgeClasses,
  suggestInventoryCategoryForName,
} from "@/utils/categoryStorage";
import { sanitizeDecimalInput } from "@/utils/formatting";
import { CategoryPicker } from "@/components/ui/CategoryPicker";
import { translateCategoryName, useI18n } from "@/i18n";

interface ReceiveDraftRow {
  rowKey: string;
  mode: "existing" | "new";
  existingItemId: string;
  name: string;
  categoryId: string;
  categoryTouched: boolean;
  quantity: string;
  minQuantity: string;
  unit: InventoryUnit;
  expirationDate: string;
  notes: string;
}

interface ReceiveStockModalProps {
  isOpen: boolean;
  items: HomeInventoryItem[];
  categories: ExpenseCategory[];
  actor?: string;
  onCategoriesChanged?: (categories: ExpenseCategory[]) => void;
  onClose: () => void;
  onCompleted: (result: {
    items: HomeInventoryItem[];
    movements: InventoryMovementRecord[];
    receivedCount: number;
  }) => void;
}

function makeDraftRow(
  items: HomeInventoryItem[],
  categories: ExpenseCategory[]
): ReceiveDraftRow {
  const defaultCat =
    categories.find((c) => c.id === "inv_other") || categories[0];
  return {
    rowKey: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    mode: items.length > 0 ? "existing" : "new",
    existingItemId: items[0]?.id || "",
    name: "",
    categoryId: defaultCat?.id || "",
    categoryTouched: false,
    quantity: "1",
    minQuantity: "0",
    unit: "pcs",
    expirationDate: "",
    notes: "",
  };
}

export const ReceiveStockModal: React.FC<ReceiveStockModalProps> = ({
  isOpen,
  items,
  categories,
  actor,
  onCategoriesChanged,
  onClose,
  onCompleted,
}) => {
  const { language, t } = useI18n();
  const [rows, setRows] = useState<ReceiveDraftRow[]>([]);
  const [activeCategoryRowKey, setActiveCategoryRowKey] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRows([makeDraftRow(items, categories)]);
    setActiveCategoryRowKey(null);
    setError(null);
  }, [isOpen, items, categories]);

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  const catsById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories]
  );

  if (!isOpen || typeof document === "undefined") return null;

  const updateRow = (rowKey: string, patch: Partial<ReceiveDraftRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        const next = { ...row, ...patch };
        if (
          patch.name !== undefined &&
          next.mode === "new" &&
          !next.categoryTouched
        ) {
          const suggested = suggestInventoryCategoryForName(
            patch.name,
            categories
          );
          if (suggested) {
            next.categoryId = suggested.id;
          }
        }
        return next;
      })
    );
    if (error) setError(null);
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, makeDraftRow(items, categories)]);
    if (error) setError(null);
  };

  const handleRemoveRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
    if (error) setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 1;
      const qty = normalizePositiveQuantity(row.quantity);
      if (qty <= 0) {
        setError(t("inventory.receiveModal.errInvalidQty", { row: rowNum }));
        return;
      }
      if (row.mode === "existing") {
        if (!row.existingItemId || !itemsById.has(row.existingItemId)) {
          setError(t("inventory.receiveModal.errSelectOrName", { row: rowNum }));
          return;
        }
      } else if (!row.name.trim()) {
        setError(t("inventory.receiveModal.errSelectOrName", { row: rowNum }));
        return;
      }
    }

    const entries = rows.map((row) => {
      const qty = normalizePositiveQuantity(row.quantity);
      const expDate = normalizeExpirationDateKey(row.expirationDate);
      if (row.mode === "existing") {
        return {
          mode: "existing" as const,
          existingItemId: row.existingItemId,
          quantity: qty,
          expirationDate: expDate,
          notes: row.notes.trim() || undefined,
        };
      }
      const chosenCat =
        catsById.get(row.categoryId) ||
        suggestInventoryCategoryForName(row.name, categories);
      return {
        mode: "new" as const,
        name: row.name.trim(),
        categoryId: chosenCat?.id,
        categoryName: chosenCat?.name,
        quantity: qty,
        minQuantity: normalizeMinStockThreshold(row.minQuantity),
        unit: row.unit,
        expirationDate: expDate,
        notes: row.notes.trim() || undefined,
      };
    });

    const result = receiveInventoryStock(entries, { actor });
    if (!result.ok) {
      const idx = (result.errorIndex ?? 0) + 1;
      setError(t("inventory.receiveModal.errInvalidQty", { row: idx }));
      return;
    }

    onCompleted({
      items: result.items,
      movements: result.movements,
      receivedCount: result.receivedCount,
    });
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t("inventory.receiveModal.title")}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ArrowDownToLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                {t("inventory.receiveModal.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("inventory.receiveModal.subtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {rows.map((row, index) => {
              const existingItem = row.existingItemId
                ? itemsById.get(row.existingItemId)
                : undefined;
              const rowCat =
                catsById.get(row.categoryId) ||
                categories.find((c) => c.id === "inv_other") ||
                categories[0];
              const RowCatIcon =
                (rowCat && AVAILABLE_ICONS_MAP[rowCat.iconName]) || Tag;
              const rowCatLabel = rowCat
                ? !rowCat.isCustom
                  ? translateCategoryName(rowCat.name, language)
                  : rowCat.name
                : t("inventory.chooseCategoryPlaceholder");

              return (
                <div
                  key={row.rowKey}
                  className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 space-y-3"
                >
                  {/* Row Header & Mode Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      {t("inventory.receiveModal.rowLabel", { row: index + 1 })}
                    </span>

                    <div className="flex items-center gap-2">
                      {items.length > 0 && (
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.rowKey, { mode: "existing" })
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              row.mode === "existing"
                                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs"
                                : "text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            {t("inventory.receiveModal.modeExisting")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.rowKey, { mode: "new" })
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              row.mode === "new"
                                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs"
                                : "text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            {t("inventory.receiveModal.modeNew")}
                          </button>
                        </div>
                      )}

                      {rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.rowKey)}
                          aria-label={t("inventory.receiveModal.removeRowAria")}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {row.mode === "existing" ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          {t("inventory.nameFieldLabel")} *
                        </label>
                        <select
                          value={row.existingItemId}
                          onChange={(e) =>
                            updateRow(row.rowKey, {
                              existingItemId: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          <option value="">
                            {t("inventory.receiveModal.selectProductPlaceholder")}
                          </option>
                          {items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} — {item.quantity}{" "}
                              {t(`inventory.units.${item.unit}`)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.receiveModal.qtyField")} * (
                            {existingItem
                              ? t(`inventory.units.${existingItem.unit}`)
                              : "—"}
                            )
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            spellCheck={false}
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                quantity: sanitizeDecimalInput(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.expirationFieldLabel")} (
                            {t("common.optional")})
                          </label>
                          <div className="relative">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="date"
                              value={row.expirationDate}
                              onChange={(e) =>
                                updateRow(row.rowKey, {
                                  expirationDate: e.target.value,
                                })
                              }
                              className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.notesFieldLabel")}
                          </label>
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) =>
                              updateRow(row.rowKey, { notes: e.target.value })
                            }
                            placeholder={t("inventory.notesPlaceholder")}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.nameFieldLabel")} *
                          </label>
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              updateRow(row.rowKey, { name: e.target.value })
                            }
                            placeholder={t(
                              "inventory.receiveModal.newProductPlaceholder"
                            )}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.categoryFieldLabel")}
                          </label>
                          <button
                            type="button"
                            onClick={() => setActiveCategoryRowKey(row.rowKey)}
                            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(
                                  rowCat?.colorClass
                                )}`}
                              >
                                <RowCatIcon className="w-3.5 h-3.5" />
                              </span>
                              <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {rowCatLabel}
                              </span>
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.receiveModal.qtyField")} *
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            spellCheck={false}
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                quantity: sanitizeDecimalInput(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.minQuantityFieldLabel")}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            spellCheck={false}
                            value={row.minQuantity}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                minQuantity: sanitizeDecimalInput(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.unitFieldLabel")}
                          </label>
                          <select
                            value={row.unit}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                unit: e.target.value as InventoryUnit,
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            {INVENTORY_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {t(`inventory.units.${u}`)} ({u})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.expirationFieldLabel")} (
                            {t("common.optional")})
                          </label>
                          <input
                            type="date"
                            value={row.expirationDate}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                expirationDate: e.target.value,
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.notesFieldLabel")}
                          </label>
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) =>
                              updateRow(row.rowKey, { notes: e.target.value })
                            }
                            placeholder={t("inventory.notesPlaceholder")}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleAddRow}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t("inventory.receiveModal.addProductBtn")}</span>
            </button>
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>{t("inventory.receiveModal.confirmBtn")}</span>
            </button>
          </div>
        </form>
      </div>

      {activeCategoryRowKey && (
        <CategoryPicker
          mode="inventory"
          elevated
          categories={categories}
          onSelect={(cat) => {
            updateRow(activeCategoryRowKey, {
              categoryId: cat.id,
              categoryTouched: true,
            });
            setActiveCategoryRowKey(null);
          }}
          onCategoriesChanged={(updated) => {
            onCategoriesChanged?.(updated);
          }}
          onClose={() => setActiveCategoryRowKey(null)}
        />
      )}
    </div>,
    document.body
  );
};

interface RemoveDraftRow {
  rowKey: string;
  itemId: string;
  quantity: string;
  notes: string;
}

interface RemoveStockModalProps {
  isOpen: boolean;
  items: HomeInventoryItem[];
  actor?: string;
  onClose: () => void;
  onCompleted: (result: {
    items: HomeInventoryItem[];
    movements: InventoryMovementRecord[];
    removedCount: number;
  }) => void;
}

export const RemoveStockModal: React.FC<RemoveStockModalProps> = ({
  isOpen,
  items,
  actor,
  onClose,
  onCompleted,
}) => {
  const { t } = useI18n();
  const availableItems = useMemo(
    () => items.filter((item) => item.quantity > 0),
    [items]
  );
  const [rows, setRows] = useState<RemoveDraftRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRows([
      {
        rowKey: `rem_${Date.now()}_0`,
        itemId: availableItems[0]?.id || "",
        quantity: "1",
        notes: "",
      },
    ]);
    setError(null);
  }, [isOpen, availableItems]);

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  if (!isOpen || typeof document === "undefined") return null;

  const updateRow = (rowKey: string, patch: Partial<RemoveDraftRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row))
    );
    if (error) setError(null);
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowKey: `rem_${Date.now()}_${prev.length}`,
        itemId: availableItems[0]?.id || "",
        quantity: "1",
        notes: "",
      },
    ]);
    if (error) setError(null);
  };

  const handleRemoveRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
    if (error) setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (availableItems.length === 0) return;

    const entries = rows.map((row, idx) => ({
      rowNum: idx + 1,
      itemId: row.itemId,
      quantity: normalizePositiveQuantity(row.quantity),
      notes: row.notes.trim() || undefined,
    }));

    for (const entry of entries) {
      if (!entry.itemId || !itemsById.has(entry.itemId)) {
        setError(
          t("inventory.removeModal.errSelectProduct", { row: entry.rowNum })
        );
        return;
      }
      if (entry.quantity <= 0) {
        setError(
          t("inventory.removeModal.errInvalidQty", { row: entry.rowNum })
        );
        return;
      }
    }

    const result = removeInventoryStock(
      entries.map(({ itemId, quantity, notes }) => ({
        itemId,
        quantity,
        notes,
      })),
      { actor }
    );

    if (!result.ok) {
      if (result.errorCode === "insufficient_stock") {
        setError(
          t("inventory.removeModal.errInsufficientStock", {
            name: result.itemName || "",
            available: result.available ?? 0,
          })
        );
      } else if (result.errorCode === "invalid_quantity") {
        setError(
          t("inventory.removeModal.errInvalidQty", {
            row: (result.errorIndex ?? 0) + 1,
          })
        );
      } else {
        setError(
          t("inventory.removeModal.errSelectProduct", {
            row: (result.errorIndex ?? 0) + 1,
          })
        );
      }
      return;
    }

    onCompleted({
      items: result.items,
      movements: result.movements,
      removedCount: result.removedCount,
    });
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t("inventory.removeModal.title")}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ArrowUpFromLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                {t("inventory.removeModal.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("inventory.removeModal.subtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {availableItems.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 text-center space-y-2">
                <Package className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {t("inventory.removeModal.noProductsAvailable")}
                </p>
              </div>
            ) : (
              <>
                {rows.map((row) => {
                  const selectedItem = row.itemId
                    ? itemsById.get(row.itemId)
                    : undefined;
                  const unitLabel = selectedItem
                    ? t(`inventory.units.${selectedItem.unit}`)
                    : "";

                  return (
                    <div
                      key={row.rowKey}
                      className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.nameFieldLabel")} *
                          </label>
                          <select
                            value={row.itemId}
                            onChange={(e) =>
                              updateRow(row.rowKey, { itemId: e.target.value })
                            }
                            className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                          >
                            <option value="">
                              {t("inventory.removeModal.selectProductPlaceholder")}
                            </option>
                            {availableItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} — {item.quantity}{" "}
                                {t(`inventory.units.${item.unit}`)}
                              </option>
                            ))}
                          </select>
                        </div>

                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.rowKey)}
                            aria-label={t("inventory.receiveModal.removeRowAria")}
                            className="mt-6 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              {t("inventory.removeModal.qtyField")} *
                            </label>
                            {selectedItem && (
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                {t("inventory.removeModal.availableStockLabel")}:{" "}
                                <strong className="text-slate-800 dark:text-slate-100">
                                  {selectedItem.quantity} {unitLabel}
                                </strong>
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            spellCheck={false}
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(row.rowKey, {
                                quantity: sanitizeDecimalInput(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {t("inventory.notesFieldLabel")}
                          </label>
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) =>
                              updateRow(row.rowKey, { notes: e.target.value })
                            }
                            placeholder={t(
                              "inventory.removeModal.notesPlaceholder"
                            )}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>
                      </div>

                      {selectedItem && (() => {
                        const qtyToRemove = normalizePositiveQuantity(row.quantity);
                        if (qtyToRemove <= 0) return null;
                        const remaining = Math.max(
                          0,
                          Math.round((selectedItem.quantity - qtyToRemove) * 1000) /
                            1000
                        );
                        return (
                          <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200/70 dark:border-slate-700/60 tabular-nums text-slate-600 dark:text-slate-300">
                            <span>
                              {selectedItem.quantity} {unitLabel} →{" "}
                              <strong className="text-slate-900 dark:text-white">
                                {remaining} {unitLabel}
                              </strong>
                            </span>
                            <span className="font-bold text-rose-700 dark:text-rose-300">
                              -{qtyToRemove} {unitLabel}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={handleAddRow}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t("inventory.removeModal.addRowBtn")}</span>
                </button>
              </>
            )}
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={availableItems.length === 0}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>{t("inventory.removeModal.confirmBtn")}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
