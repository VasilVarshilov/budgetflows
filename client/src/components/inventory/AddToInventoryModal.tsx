import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  Package,
  Plus,
  Square,
  Tag,
  X,
} from "lucide-react";
import type {
  ExpenseCategory,
  ExpenseItem,
  HomeInventoryItem,
  InventoryUnit,
} from "@/types";
import {
  INVENTORY_UNITS,
  addMultipleHomeInventoryItems,
  normalizeExpirationDateKey,
  normalizeInventoryQuantity,
  normalizeMinStockThreshold,
} from "@/utils/homeInventoryStorage";
import {
  AVAILABLE_ICONS_MAP,
  HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
  getCategoryBadgeClasses,
  loadStoredInventoryCategories,
  suggestInventoryCategoryForName,
} from "@/utils/categoryStorage";
import {
  isDiscountReceiptItem,
  isTipReceiptItem,
  parseExpenseNote,
} from "@/utils/expenseFormatter";
import { parseDecimalInput, sanitizeDecimalInput } from "@/utils/formatting";
import { CategoryPicker } from "@/components/ui/CategoryPicker";
import { translateCategoryName, useI18n } from "@/i18n";

interface InventoryItemFormModalProps {
  isOpen: boolean;
  editingItem?: HomeInventoryItem | null;
  categories?: ExpenseCategory[];
  onCategoriesChanged?: (categories: ExpenseCategory[]) => void;
  onClose: () => void;
  onSave: (data: {
    name: string;
    categoryId?: string;
    categoryName?: string;
    quantity: number;
    minQuantity: number;
    unit: InventoryUnit;
    expirationDate?: string;
    notes?: string;
    adjustmentNote?: string;
  }) => void;
}

export const InventoryItemFormModal: React.FC<InventoryItemFormModalProps> = ({
  isOpen,
  editingItem,
  categories: propCategories,
  onCategoriesChanged,
  onClose,
  onSave,
}) => {
  const { language, t } = useI18n();
  const [localCategories, setLocalCategories] = useState<ExpenseCategory[]>(() =>
    propCategories && propCategories.length > 0
      ? propCategories
      : loadStoredInventoryCategories()
  );
  const categories =
    propCategories && propCategories.length > 0 ? propCategories : localCategories;

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [isCategoryPickerOpen, setIsCategoryPickerOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [minQuantity, setMinQuantity] = useState("0");
  const [unit, setUnit] = useState<InventoryUnit>("pcs");
  const [expirationDate, setExpirationDate] = useState("");
  const [notes, setNotes] = useState("");
  const [adjustmentNote, setAdjustmentNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const syncCats = () => {
      setLocalCategories(loadStoredInventoryCategories());
    };
    syncCats();
    window.addEventListener(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT, syncCats);
    return () => {
      window.removeEventListener(
        HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
        syncCats
      );
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const latestCats =
      propCategories && propCategories.length > 0
        ? propCategories
        : loadStoredInventoryCategories();

    if (editingItem) {
      setName(editingItem.name);
      const matchedCat =
        (editingItem.categoryId &&
          latestCats.find((c) => c.id === editingItem.categoryId)) ||
        (editingItem.categoryName &&
          latestCats.find(
            (c) =>
              c.name.trim().toLowerCase() ===
              editingItem.categoryName!.trim().toLowerCase()
          )) ||
        suggestInventoryCategoryForName(editingItem.name, latestCats);
      setCategoryId(matchedCat?.id || "");
      setCategoryTouched(true);
      setQuantity(String(editingItem.quantity));
      setMinQuantity(String(normalizeMinStockThreshold(editingItem.minQuantity)));
      setUnit(editingItem.unit);
      setExpirationDate(editingItem.expirationDate || "");
      setNotes(editingItem.notes || "");
      setAdjustmentNote("");
    } else {
      const defaultCat =
        latestCats.find((c) => c.id === "inv_other") || latestCats[0];
      setName("");
      setCategoryId(defaultCat?.id || "");
      setCategoryTouched(false);
      setQuantity("1");
      setMinQuantity("0");
      setUnit("pcs");
      setExpirationDate("");
      setNotes("");
      setAdjustmentNote("");
    }
    setIsCategoryPickerOpen(false);
    setError(null);
  }, [isOpen, editingItem, propCategories]);

  // Smart auto-suggest category as user types product name on new item
  useEffect(() => {
    if (!isOpen || editingItem || categoryTouched) return;
    const suggested = suggestInventoryCategoryForName(name, categories);
    if (suggested && suggested.id !== categoryId) {
      setCategoryId(suggested.id);
    }
  }, [name, isOpen, editingItem, categoryTouched, categories, categoryId]);

  const selectedCategory = useMemo(() => {
    return (
      categories.find((c) => c.id === categoryId) ||
      categories.find((c) => c.id === "inv_other") ||
      categories[0]
    );
  }, [categories, categoryId]);

  const parsedQuantityValue = useMemo(() => {
    const parsed = parseDecimalInput(quantity);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return normalizeInventoryQuantity(parsed);
  }, [quantity]);

  const quantityDiffers =
    Boolean(editingItem) &&
    parsedQuantityValue !== null &&
    Math.round((parsedQuantityValue - (editingItem?.quantity ?? 0)) * 1000) !== 0;

  if (!isOpen || typeof document === "undefined") return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("inventory.nameRequiredErr"));
      return;
    }
    const parsedQty = parseDecimalInput(quantity);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      setError(t("inventory.qtyInvalidErr"));
      return;
    }
    const parsedMinQty = minQuantity.trim()
      ? parseDecimalInput(minQuantity)
      : 0;
    if (!Number.isFinite(parsedMinQty) || parsedMinQty < 0) {
      setError(t("inventory.qtyInvalidErr"));
      return;
    }
    const normDate = normalizeExpirationDateKey(expirationDate);
    onSave({
      name: trimmedName,
      categoryId: selectedCategory?.id,
      categoryName: selectedCategory?.name,
      quantity: normalizeInventoryQuantity(parsedQty),
      minQuantity: normalizeMinStockThreshold(parsedMinQty),
      unit,
      expirationDate: normDate,
      notes: notes.trim() || undefined,
      ...(quantityDiffers && adjustmentNote.trim()
        ? { adjustmentNote: adjustmentNote.trim() }
        : {}),
    });
    onClose();
  };

  const CategoryIcon =
    (selectedCategory && AVAILABLE_ICONS_MAP[selectedCategory.iconName]) || Tag;
  const selectedCategoryDisplay = selectedCategory
    ? !selectedCategory.isCustom
      ? translateCategoryName(selectedCategory.name, language)
      : selectedCategory.name
    : t("inventory.chooseCategoryPlaceholder");

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={
        editingItem ? t("inventory.modalEditTitle") : t("inventory.modalAddTitle")
      }
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
              {editingItem
                ? t("inventory.modalEditTitle")
                : t("inventory.modalAddTitle")}
            </h3>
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

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {t("inventory.nameFieldLabel")} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("inventory.namePlaceholder")}
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Product Category Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {t("inventory.categoryFieldLabel")}
            </label>
            <button
              type="button"
              onClick={() => setIsCategoryPickerOpen(true)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(
                    selectedCategory?.colorClass
                  )}`}
                >
                  <CategoryIcon className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {selectedCategoryDisplay}
                </span>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t("inventory.quantityFieldLabel")}
              </label>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={quantity}
                onChange={(e) => {
                  setQuantity(sanitizeDecimalInput(e.target.value));
                  if (error) setError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t("inventory.minQuantityFieldLabel")}
              </label>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={minQuantity}
                onChange={(e) => {
                  setMinQuantity(sanitizeDecimalInput(e.target.value));
                  if (error) setError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t("inventory.unitFieldLabel")}
              </label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as InventoryUnit)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {INVENTORY_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t(`inventory.units.${u}`)} ({u})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
            {t("inventory.minQuantityHint")}
          </p>

          {editingItem && quantityDiffers && parsedQuantityValue !== null && (() => {
            const diff =
              Math.round((parsedQuantityValue - editingItem.quantity) * 1000) /
              1000;
            const unitLabel = t(`inventory.units.${unit}`);
            return (
              <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-indigo-800 dark:text-indigo-200">
                    {t("inventory.correctionPreviewLabel")}
                  </span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                    {editingItem.quantity} {unitLabel} → {parsedQuantityValue}{" "}
                    {unitLabel}{" "}
                    <span
                      className={
                        diff > 0
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-rose-700 dark:text-rose-300"
                      }
                    >
                      ({diff > 0 ? `+${diff}` : diff} {unitLabel})
                    </span>
                  </span>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {t("inventory.correctionNoteLabel")}
                  </label>
                  <input
                    type="text"
                    value={adjustmentNote}
                    onChange={(e) => setAdjustmentNote(e.target.value)}
                    placeholder={t("inventory.correctionNotePlaceholder")}
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            );
          })()}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {t("inventory.expirationFieldLabel")} ({t("common.optional")})
              </label>
              {expirationDate && (
                <button
                  type="button"
                  onClick={() => setExpirationDate("")}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {t("inventory.clearDateBtn")}
                </button>
              )}
            </div>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {t("inventory.notesFieldLabel")}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("inventory.notesPlaceholder")}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{editingItem ? t("common.saveChanges") : t("common.save")}</span>
            </button>
          </div>
        </form>
      </div>

      {isCategoryPickerOpen && (
        <CategoryPicker
          mode="inventory"
          elevated
          categories={categories}
          onSelect={(cat) => {
            setCategoryId(cat.id);
            setCategoryTouched(true);
            setIsCategoryPickerOpen(false);
          }}
          onCategoriesChanged={(updated) => {
            setLocalCategories(updated);
            onCategoriesChanged?.(updated);
          }}
          onClose={() => setIsCategoryPickerOpen(false)}
        />
      )}
    </div>,
    document.body
  );
};

interface DraftExpenseProductRow {
  key: string;
  selected: boolean;
  name: string;
  categoryId: string;
  quantity: string;
  unit: InventoryUnit;
  expirationDate: string;
  notes: string;
}

interface AddFromExpenseToInventoryModalProps {
  expense: ExpenseItem | null;
  onClose: () => void;
  onAdded?: (count: number) => void;
}

export const AddFromExpenseToInventoryModal: React.FC<
  AddFromExpenseToInventoryModalProps
> = ({ expense, onClose, onAdded }) => {
  const { language, t } = useI18n();
  const [inventoryCategories, setInventoryCategories] = useState<ExpenseCategory[]>(
    () => loadStoredInventoryCategories()
  );
  const [rows, setRows] = useState<DraftExpenseProductRow[]>([]);
  const [bulkDate, setBulkDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(() => {
    if (!expense) return null;
    return parseExpenseNote(expense.note, expense.merchantName, expense.receiptItems);
  }, [expense]);

  useEffect(() => {
    const syncCats = () => {
      setInventoryCategories(loadStoredInventoryCategories());
    };
    syncCats();
    window.addEventListener(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT, syncCats);
    return () => {
      window.removeEventListener(
        HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
        syncCats
      );
    };
  }, []);

  useEffect(() => {
    if (!expense || !parsed) {
      setRows([]);
      return;
    }

    const cats = loadStoredInventoryCategories();
    setInventoryCategories(cats);

    const resolveCatId = (itemName: string) =>
      suggestInventoryCategoryForName(itemName, cats)?.id ||
      cats.find((c) => c.id === "inv_other")?.id ||
      cats[0]?.id ||
      "";

    const receiptProducts = parsed.items.filter(
      (item) =>
        item &&
        item.name?.trim() &&
        !isDiscountReceiptItem(item) &&
        !isTipReceiptItem(item)
    );

    if (receiptProducts.length > 0) {
      setRows(
        receiptProducts.map((item, idx) => ({
          key: `${expense.id}_${idx}`,
          selected: true,
          name: item.name.trim(),
          categoryId: resolveCatId(item.name.trim()),
          quantity: String(
            item.quantity && Number.isFinite(item.quantity) && item.quantity > 0
              ? item.quantity
              : 1
          ),
          unit: "pcs",
          expirationDate: "",
          notes: "",
        }))
      );
    } else {
      const plainLines = (parsed.plainNote || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && line.length <= 60);

      if (plainLines.length > 0) {
        setRows(
          plainLines.map((line, idx) => ({
            key: `${expense.id}_note_${idx}`,
            selected: true,
            name: line,
            categoryId: resolveCatId(line),
            quantity: "1",
            unit: "pcs",
            expirationDate: "",
            notes: "",
          }))
        );
      } else {
        const fallbackName =
          parsed.merchantName?.trim() ||
          translateCategoryName(expense.categoryName, language);
        setRows([
          {
            key: `${expense.id}_fallback`,
            selected: true,
            name: fallbackName,
            categoryId: resolveCatId(fallbackName),
            quantity: "1",
            unit: "pcs",
            expirationDate: "",
            notes: "",
          },
        ]);
      }
    }

    setBulkDate("");
    setError(null);
  }, [expense, parsed, language]);

  if (!expense || typeof document === "undefined") return null;

  const selectedRows = rows.filter((r) => r.selected && r.name.trim());
  const allSelected = rows.length > 0 && rows.every((r) => r.selected);

  const toggleAll = () => {
    const next = !allSelected;
    setRows((prev) => prev.map((r) => ({ ...r, selected: next })));
    setError(null);
  };

  const applyBulkDate = () => {
    if (!bulkDate) return;
    setRows((prev) =>
      prev.map((r) => (r.selected ? { ...r, expirationDate: bulkDate } : r))
    );
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedRows.length === 0) {
      setError(t("inventory.fromExpenseModal.noItemsSelectedErr"));
      return;
    }

    const catsById = new Map(inventoryCategories.map((c) => [c.id, c]));

    const { addedCount } = addMultipleHomeInventoryItems(
      selectedRows.map((row) => {
        const matchedCat =
          catsById.get(row.categoryId) ||
          suggestInventoryCategoryForName(row.name, inventoryCategories);
        return {
          name: row.name.trim(),
          categoryId: matchedCat?.id,
          categoryName: matchedCat?.name,
          quantity: normalizeInventoryQuantity(row.quantity),
          minQuantity: 0,
          unit: row.unit,
          expirationDate: normalizeExpirationDateKey(row.expirationDate),
          notes: row.notes.trim() || undefined,
          sourceExpenseId: expense.id,
          sourceMerchant:
            parsed?.merchantName ||
            translateCategoryName(expense.categoryName, language),
        };
      })
    );

    if (onAdded) {
      onAdded(addedCount);
    }
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t("inventory.fromExpenseModal.title")}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                {t("inventory.fromExpenseModal.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("inventory.fromExpenseModal.subtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="flex flex-col flex-1 min-h-0">
          <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleAll}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              {allSelected ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>
                {allSelected
                  ? t("inventory.fromExpenseModal.deselectAll")
                  : t("inventory.fromExpenseModal.selectAll")}
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                aria-label={t("inventory.fromExpenseModal.defaultExpirationLabel")}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 tabular-nums"
              />
              <button
                type="button"
                disabled={!bulkDate}
                onClick={applyBulkDate}
                className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                {t("inventory.fromExpenseModal.applyDateToAll")}
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {rows.map((row) => (
              <div
                key={row.key}
                className={`p-3 rounded-2xl border transition-colors space-y-2.5 ${
                  row.selected
                    ? "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800/80 shadow-2xs"
                    : "bg-slate-50/60 dark:bg-slate-800/30 border-slate-200/70 dark:border-slate-800 opacity-65"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRows((prev) =>
                        prev.map((r) =>
                          r.key === row.key ? { ...r, selected: !r.selected } : r
                        )
                      );
                      if (error) setError(null);
                    }}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 shrink-0 cursor-pointer"
                  >
                    {row.selected ? (
                      <CheckSquare className="w-5 h-5" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400" />
                    )}
                  </button>

                  <input
                    type="text"
                    value={row.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r) =>
                          r.key === row.key ? { ...r, name: val } : r
                        )
                      );
                    }}
                    placeholder={t("inventory.fromExpenseModal.itemNamePlaceholder")}
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {row.selected && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-9">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {t("inventory.categoryFieldLabel")}
                      </label>
                      <select
                        value={row.categoryId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) =>
                              r.key === row.key ? { ...r, categoryId: val } : r
                            )
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                      >
                        {inventoryCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {!cat.isCustom
                              ? translateCategoryName(cat.name, language)
                              : cat.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {t("inventory.quantityFieldLabel")}
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={row.quantity}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) =>
                              r.key === row.key ? { ...r, quantity: val } : r
                            )
                          );
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {t("inventory.unitFieldLabel")}
                      </label>
                      <select
                        value={row.unit}
                        onChange={(e) => {
                          const val = e.target.value as InventoryUnit;
                          setRows((prev) =>
                            prev.map((r) =>
                              r.key === row.key ? { ...r, unit: val } : r
                            )
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                      >
                        {INVENTORY_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {t(`inventory.units.${u}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {t("inventory.expirationFieldLabel")}
                      </label>
                      <input
                        type="date"
                        value={row.expirationDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) =>
                              r.key === row.key
                                ? { ...r, expirationDate: val }
                                : r
                            )
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {t("inventory.fromExpenseModal.selectedCount", {
                count: selectedRows.length,
                total: rows.length,
              })}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {t("inventory.fromExpenseModal.saveSelectedBtn", {
                    count: selectedRows.length,
                  })}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
