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
  HOME_INVENTORY_UPDATED_EVENT,
  INVENTORY_UNITS,
  type ExpenseImportInventoryEntry,
  type InventoryProductGroup,
  findMatchingInventoryProduct,
  formatInventoryDateDmy,
  groupInventoryProducts,
  importExpenseItemsToInventory,
  loadHomeInventory,
  normalizeExpirationDateKey,
  normalizeInventoryQuantity,
  normalizeMinStockThreshold,
  normalizePositiveQuantity,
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
import { useSubscription } from "@/utils/subscriptionContext";
import { FeatureGateNotice } from "@/components/subscription/FeatureGateNotice";
import { PremiumFeatureDialog } from "@/components/subscription/PremiumFeatureDialog";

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

const CREATE_NEW_PRODUCT_VALUE = "__new__";

type BatchSelectionMode = "existing_batch" | "new_batch";

interface DraftExpenseProductRow {
  key: string;
  receiptName: string;
  selected: boolean;
  linkTarget: string; // CREATE_NEW_PRODUCT_VALUE or InventoryProductGroup.key
  autoMatched: boolean;
  batchMode: BatchSelectionMode;
  targetBatchId: string;
  name: string;
  categoryId: string;
  quantity: string;
  minQuantity: string;
  unit: InventoryUnit;
  expirationDate: string;
  notes: string;
}

interface AddFromExpenseToInventoryModalProps {
  expense: ExpenseItem | null;
  onClose: () => void;
  onAdded?: (count: number) => void;
  onOpenSubscriptionUsage?: () => void;
}

function resolveCategoryIdForItem(
  item: { categoryId?: string; categoryName?: string; name: string },
  cats: ExpenseCategory[]
): string {
  if (item.categoryId && cats.some((c) => c.id === item.categoryId)) {
    return item.categoryId;
  }
  if (item.categoryName) {
    const lower = item.categoryName.trim().toLowerCase();
    const byName = cats.find((c) => c.name.trim().toLowerCase() === lower);
    if (byName) return byName.id;
  }
  return (
    suggestInventoryCategoryForName(item.name, cats)?.id ||
    cats.find((c) => c.id === "inv_other")?.id ||
    cats[0]?.id ||
    ""
  );
}

export const AddFromExpenseToInventoryModal: React.FC<
  AddFromExpenseToInventoryModalProps
> = ({ expense, onClose, onAdded, onOpenSubscriptionUsage }) => {
  const { language, t } = useI18n();
  const {
    checkHomeInventory,
    canAddFromExpenseToInventory,
    isEntitlementLoading,
    entitlementError,
  } = useSubscription();
  const addFromExpenseAccess = checkHomeInventory();
  const hasAddFromExpenseAccess = canAddFromExpenseToInventory();
  const [inventoryCategories, setInventoryCategories] = useState<ExpenseCategory[]>(
    () => loadStoredInventoryCategories()
  );
  const [existingItems, setExistingItems] = useState<HomeInventoryItem[]>(() =>
    loadHomeInventory()
  );
  const [rows, setRows] = useState<DraftExpenseProductRow[]>([]);
  const [bulkDate, setBulkDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  const productGroups = useMemo(
    () => groupInventoryProducts(existingItems),
    [existingItems]
  );

  const productGroupsByKey = useMemo(
    () => new Map(productGroups.map((g) => [g.key, g])),
    [productGroups]
  );

  const parsed = useMemo(() => {
    if (!expense) return null;
    return parseExpenseNote(expense.note, expense.merchantName, expense.receiptItems);
  }, [expense]);

  useEffect(() => {
    const syncCats = () => {
      setInventoryCategories(loadStoredInventoryCategories());
    };
    const syncInv = () => {
      setExistingItems(loadHomeInventory());
    };
    syncCats();
    syncInv();
    window.addEventListener(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT, syncCats);
    window.addEventListener(HOME_INVENTORY_UPDATED_EVENT, syncInv);
    return () => {
      window.removeEventListener(
        HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
        syncCats
      );
      window.removeEventListener(HOME_INVENTORY_UPDATED_EVENT, syncInv);
    };
  }, []);

  useEffect(() => {
    if (!expense || !parsed) {
      setRows([]);
      return;
    }

    const cats = loadStoredInventoryCategories();
    setInventoryCategories(cats);

    const liveItems = loadHomeInventory();
    setExistingItems(liveItems);
    const liveGroups = groupInventoryProducts(liveItems);

    const resolveFallbackCatId = (itemName: string) =>
      suggestInventoryCategoryForName(itemName, cats)?.id ||
      cats.find((c) => c.id === "inv_other")?.id ||
      cats[0]?.id ||
      "";

    const buildDraftRow = (
      key: string,
      rawName: string,
      qtyValue: number
    ): DraftExpenseProductRow => {
      const trimmedName = rawName.trim();
      const matchedGroup = findMatchingInventoryProduct(trimmedName, liveGroups);
      const qtyStr = String(
        Number.isFinite(qtyValue) && qtyValue > 0 ? qtyValue : 1
      );

      if (matchedGroup) {
        const template = matchedGroup.templateItem;
        const defaultBatch = matchedGroup.batches[0];
        return {
          key,
          receiptName: trimmedName,
          selected: true,
          linkTarget: matchedGroup.key,
          autoMatched: true,
          batchMode: "existing_batch",
          targetBatchId: defaultBatch?.id || "",
          name: matchedGroup.name,
          categoryId: resolveCategoryIdForItem(template, cats),
          quantity: qtyStr,
          minQuantity: String(normalizeMinStockThreshold(template.minQuantity)),
          unit: template.unit,
          expirationDate: defaultBatch?.expirationDate || "",
          notes: "",
        };
      }

      return {
        key,
        receiptName: trimmedName,
        selected: true,
        linkTarget: CREATE_NEW_PRODUCT_VALUE,
        autoMatched: false,
        batchMode: "new_batch",
        targetBatchId: "",
        name: trimmedName,
        categoryId: resolveFallbackCatId(trimmedName),
        quantity: qtyStr,
        minQuantity: "0",
        unit: "pcs",
        expirationDate: "",
        notes: "",
      };
    };

    const receiptProducts = parsed.items.filter(
      (item) =>
        item &&
        item.name?.trim() &&
        !isDiscountReceiptItem(item) &&
        !isTipReceiptItem(item)
    );

    if (receiptProducts.length > 0) {
      setRows(
        receiptProducts.map((item, idx) =>
          buildDraftRow(
            `${expense.id}_${idx}`,
            item.name.trim(),
            item.quantity && Number.isFinite(item.quantity) && item.quantity > 0
              ? item.quantity
              : 1
          )
        )
      );
    } else {
      const plainLines = (parsed.plainNote || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && line.length <= 60);

      if (plainLines.length > 0) {
        setRows(
          plainLines.map((line, idx) =>
            buildDraftRow(`${expense.id}_note_${idx}`, line, 1)
          )
        );
      } else {
        const fallbackName =
          parsed.merchantName?.trim() ||
          translateCategoryName(expense.categoryName, language);
        setRows([buildDraftRow(`${expense.id}_fallback`, fallbackName, 1)]);
      }
    }

    setBulkDate("");
    setError(null);
  }, [expense, parsed, language]);

  if (!expense || typeof document === "undefined") return null;

  if (isEntitlementLoading || entitlementError) {
    return createPortal(
      <div
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl">
          <FeatureGateNotice
            check={addFromExpenseAccess}
            compact
            onDismiss={onClose}
            onOpenSubscriptionUsage={onOpenSubscriptionUsage}
          />
        </div>
      </div>,
      document.body
    );
  }

  if (!hasAddFromExpenseAccess) {
    return (
      <PremiumFeatureDialog
        isOpen={true}
        variant="inventory"
        onClose={onClose}
        onUpgradeToPremium={onOpenSubscriptionUsage}
      />
    );
  }

  const selectedRows = rows.filter(
    (r) =>
      r.selected &&
      (r.linkTarget !== CREATE_NEW_PRODUCT_VALUE || Boolean(r.name.trim()))
  );
  const allChecked = rows.length > 0 && rows.every((r) => r.selected);

  const toggleAll = () => {
    const next = !allChecked;
    setRows((prev) => prev.map((r) => ({ ...r, selected: next })));
    setError(null);
  };

  const applyBulkDate = () => {
    if (!bulkDate) return;
    setRows((prev) =>
      prev.map((row) => {
        if (!row.selected) return row;
        if (row.linkTarget === CREATE_NEW_PRODUCT_VALUE) {
          return { ...row, expirationDate: bulkDate };
        }
        const group = productGroupsByKey.get(row.linkTarget);
        if (!group) return { ...row, expirationDate: bulkDate };

        const batchWithSameDate = group.batches.find(
          (b) => normalizeExpirationDateKey(b.expirationDate) === bulkDate
        );
        if (batchWithSameDate) {
          return {
            ...row,
            batchMode: "existing_batch",
            targetBatchId: batchWithSameDate.id,
            expirationDate: bulkDate,
          };
        }

        const currentBatch = group.batches.find((b) => b.id === row.targetBatchId);
        if (
          row.batchMode === "existing_batch" &&
          currentBatch?.expirationDate &&
          currentBatch.expirationDate !== bulkDate
        ) {
          return {
            ...row,
            batchMode: "new_batch",
            expirationDate: bulkDate,
          };
        }

        return { ...row, expirationDate: bulkDate };
      })
    );
  };

  const handleProductLinkChange = (rowKey: string, nextTarget: string) => {
    setError(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;

        if (nextTarget === CREATE_NEW_PRODUCT_VALUE) {
          const fallbackName = row.receiptName || row.name;
          const suggestedCatId =
            suggestInventoryCategoryForName(fallbackName, inventoryCategories)
              ?.id ||
            inventoryCategories.find((c) => c.id === "inv_other")?.id ||
            inventoryCategories[0]?.id ||
            "";
          return {
            ...row,
            linkTarget: CREATE_NEW_PRODUCT_VALUE,
            autoMatched: false,
            batchMode: "new_batch",
            targetBatchId: "",
            name: fallbackName,
            categoryId: suggestedCatId,
            minQuantity: "0",
            unit: "pcs",
          };
        }

        const group = productGroupsByKey.get(nextTarget);
        if (!group) return row;

        const template = group.templateItem;
        const defaultBatch = group.batches[0];
        const autoMatch = findMatchingInventoryProduct(
          row.receiptName,
          productGroups
        );
        return {
          ...row,
          linkTarget: group.key,
          autoMatched: autoMatch?.key === group.key,
          batchMode: "existing_batch",
          targetBatchId: defaultBatch?.id || "",
          name: group.name,
          categoryId: resolveCategoryIdForItem(template, inventoryCategories),
          minQuantity: String(normalizeMinStockThreshold(template.minQuantity)),
          unit: template.unit,
          expirationDate: defaultBatch?.expirationDate || "",
        };
      })
    );
  };

  const handleBatchModeChange = (
    rowKey: string,
    mode: BatchSelectionMode,
    group?: InventoryProductGroup
  ) => {
    setError(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        if (mode === "existing_batch") {
          const chosenBatch =
            group?.batches.find((b) => b.id === row.targetBatchId) ||
            group?.batches[0];
          return {
            ...row,
            batchMode: "existing_batch",
            targetBatchId: chosenBatch?.id || row.targetBatchId,
            expirationDate: chosenBatch?.expirationDate || "",
          };
        }

        const currentBatch = group?.batches.find(
          (b) => b.id === row.targetBatchId
        );
        const shouldClearDate =
          Boolean(currentBatch?.expirationDate) &&
          row.expirationDate === currentBatch?.expirationDate;
        return {
          ...row,
          batchMode: "new_batch",
          expirationDate: shouldClearDate ? "" : row.expirationDate,
        };
      })
    );
  };

  const handleTargetBatchChange = (
    rowKey: string,
    batchId: string,
    group?: InventoryProductGroup
  ) => {
    const batch = group?.batches.find((b) => b.id === batchId);
    setRows((prev) =>
      prev.map((row) =>
        row.key === rowKey
          ? {
              ...row,
              targetBatchId: batchId,
              expirationDate: batch?.expirationDate || "",
            }
          : row
      )
    );
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAddFromExpenseAccess) return;
    const checkedRows = rows.filter((r) => r.selected);
    if (checkedRows.length === 0) {
      setError(t("inventory.fromExpenseModal.noItemsSelectedErr"));
      return;
    }

    const catsById = new Map(inventoryCategories.map((c) => [c.id, c]));
    const sourceMerchant =
      parsed?.merchantName?.trim() ||
      translateCategoryName(expense.categoryName, language);

    const entries: ExpenseImportInventoryEntry[] = [];

    for (const row of checkedRows) {
      const qtyNum = normalizePositiveQuantity(parseDecimalInput(row.quantity));
      if (qtyNum <= 0) {
        setError(
          t("inventory.fromExpenseModal.errInvalidQty", {
            name: row.name.trim() || row.receiptName,
          })
        );
        return;
      }

      if (row.linkTarget === CREATE_NEW_PRODUCT_VALUE) {
        const trimmedName = row.name.trim();
        if (!trimmedName) {
          setError(t("inventory.fromExpenseModal.errEmptyName"));
          return;
        }
        const matchedCat =
          catsById.get(row.categoryId) ||
          suggestInventoryCategoryForName(trimmedName, inventoryCategories);
        entries.push({
          mode: "new_product",
          name: trimmedName,
          categoryId: matchedCat?.id,
          categoryName: matchedCat?.name,
          quantity: qtyNum,
          minQuantity: normalizeMinStockThreshold(
            parseDecimalInput(row.minQuantity)
          ),
          unit: row.unit,
          expirationDate: normalizeExpirationDateKey(row.expirationDate),
          notes: row.notes.trim() || undefined,
          sourceExpenseId: expense.id,
          sourceMerchant,
        });
        continue;
      }

      const group = productGroupsByKey.get(row.linkTarget);
      if (!group) {
        const fallbackName = row.name.trim() || row.receiptName;
        const matchedCat =
          catsById.get(row.categoryId) ||
          suggestInventoryCategoryForName(fallbackName, inventoryCategories);
        entries.push({
          mode: "new_product",
          name: fallbackName,
          categoryId: matchedCat?.id,
          categoryName: matchedCat?.name,
          quantity: qtyNum,
          minQuantity: normalizeMinStockThreshold(
            parseDecimalInput(row.minQuantity)
          ),
          unit: row.unit,
          expirationDate: normalizeExpirationDateKey(row.expirationDate),
          notes: row.notes.trim() || undefined,
          sourceExpenseId: expense.id,
          sourceMerchant,
        });
        continue;
      }

      const template = group.templateItem;
      const resolvedCat =
        (template.categoryId && catsById.get(template.categoryId)) ||
        (row.categoryId && catsById.get(row.categoryId)) ||
        suggestInventoryCategoryForName(group.name, inventoryCategories);

      const matchedBatch = group.batches.find((b) => b.id === row.targetBatchId);
      const effectiveMode =
        row.batchMode === "existing_batch" && matchedBatch
          ? "existing_batch"
          : "new_batch";

      entries.push({
        mode: effectiveMode,
        ...(effectiveMode === "existing_batch" && matchedBatch
          ? { targetBatchId: matchedBatch.id }
          : {}),
        name: group.name,
        categoryId: resolvedCat?.id || template.categoryId,
        categoryName: resolvedCat?.name || template.categoryName,
        quantity: qtyNum,
        minQuantity: normalizeMinStockThreshold(template.minQuantity),
        unit: template.unit,
        expirationDate: normalizeExpirationDateKey(row.expirationDate),
        notes: row.notes.trim() || undefined,
        sourceExpenseId: expense.id,
        sourceMerchant,
      });
    }

    const result = importExpenseItemsToInventory(entries, {
      labels: {
        sourceExpenseImport: t(
          "inventory.fromExpenseModal.movementSourceExpenseImport"
        ),
        batchExpirationLabel: t(
          "inventory.fromExpenseModal.movementBatchExpirationLabel"
        ),
        newBatchCreatedLabel: t(
          "inventory.fromExpenseModal.movementNewBatchCreatedLabel"
        ),
        expirationLabel: t(
          "inventory.fromExpenseModal.movementExpirationLabel"
        ),
        noExpiryLabel: t("inventory.fromExpenseModal.movementNoExpiryLabel"),
      },
    });

    if (!result.ok) {
      setError(t("inventory.fromExpenseModal.noItemsSelectedErr"));
      return;
    }

    if (onAdded) {
      onAdded(result.importedCount);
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
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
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
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="flex flex-col flex-1 min-h-0">
          <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleAll}
              className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              {allChecked ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>
                {allChecked
                  ? t("inventory.fromExpenseModal.deselectAll")
                  : t("inventory.fromExpenseModal.selectAll")}
              </span>
            </button>

            <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                aria-label={t("inventory.fromExpenseModal.defaultExpirationLabel")}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 tabular-nums"
              />
              <button
                type="button"
                disabled={!bulkDate}
                onClick={applyBulkDate}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                {t("inventory.fromExpenseModal.applyDateToAll")}
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {rows.map((row) => {
              const linkedGroup =
                row.linkTarget !== CREATE_NEW_PRODUCT_VALUE
                  ? productGroupsByKey.get(row.linkTarget)
                  : undefined;
              const isExistingProduct = Boolean(linkedGroup);
              const parsedQty = parseDecimalInput(row.quantity);
              const validPositiveQty =
                Number.isFinite(parsedQty) && parsedQty > 0
                  ? Math.round(parsedQty * 1000) / 1000
                  : 0;

              const targetBatch = linkedGroup
                ? linkedGroup.batches.find((b) => b.id === row.targetBatchId) ||
                  linkedGroup.batches[0]
                : undefined;

              const unitLabel = t(`inventory.units.${row.unit}`);
              const resolvedCatObj = inventoryCategories.find(
                (c) => c.id === row.categoryId
              );
              const resolvedCatLabel = resolvedCatObj
                ? !resolvedCatObj.isCustom
                  ? translateCategoryName(resolvedCatObj.name, language)
                  : resolvedCatObj.name
                : linkedGroup?.templateItem.categoryName
                ? translateCategoryName(
                    linkedGroup.templateItem.categoryName,
                    language
                  )
                : "";

              const previewBatchAfter =
                targetBatch && validPositiveQty > 0
                  ? Math.round((targetBatch.quantity + validPositiveQty) * 1000) /
                    1000
                  : targetBatch?.quantity ?? 0;

              return (
                <div
                  key={row.key}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-colors space-y-3 ${
                    row.selected
                      ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                      : "bg-slate-50/70 dark:bg-slate-800/30 border-slate-200/70 dark:border-slate-800 opacity-65"
                  }`}
                >
                  {/* Item Header + Selection */}
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? { ...r, selected: !r.selected }
                              : r
                          )
                        );
                        if (error) setError(null);
                      }}
                      className="w-10 h-10 sm:w-8 sm:h-8 -ml-1 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 shrink-0 cursor-pointer"
                      aria-label={row.receiptName || row.name}
                    >
                      {row.selected ? (
                        <CheckSquare className="w-5 h-5" />
                      ) : (
                        <Square className="w-5 h-5 text-slate-400" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold text-slate-900 dark:text-white break-words">
                          {row.receiptName || row.name}
                        </span>
                        {isExistingProduct && row.autoMatched && (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            · {t("inventory.fromExpenseModal.autoMatchedTag")}
                          </span>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          {t("inventory.fromExpenseModal.inventoryProductLabel")}
                        </label>
                        <select
                          value={
                            isExistingProduct
                              ? row.linkTarget
                              : CREATE_NEW_PRODUCT_VALUE
                          }
                          onChange={(e) =>
                            handleProductLinkChange(row.key, e.target.value)
                          }
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value={CREATE_NEW_PRODUCT_VALUE}>
                            ＋{" "}
                            {t(
                              "inventory.fromExpenseModal.createNewProductOption"
                            )}
                          </option>
                          {productGroups.length > 0 && (
                            <optgroup
                              label={t(
                                "inventory.fromExpenseModal.existingProductsGroup"
                              )}
                            >
                              {productGroups.map((group) => {
                                const gUnit = t(
                                  `inventory.units.${group.templateItem.unit}`
                                );
                                return (
                                  <option key={group.key} value={group.key}>
                                    {group.name} · {group.totalQuantity} {gUnit}{" "}
                                    ({group.batches.length}{" "}
                                    {t(
                                      "inventory.fromExpenseModal.batchCountLabel"
                                    )}
                                    )
                                  </option>
                                );
                              })}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    </div>
                  </div>

                  {row.selected && isExistingProduct && linkedGroup && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 sm:pl-10">
                      {/* Selected Product & Auto-Filled Settings Summary */}
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-500 dark:text-slate-400">
                            {t("inventory.fromExpenseModal.selectedProductLabel")}:
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {linkedGroup.name}
                          </span>
                          {resolvedCatLabel && (
                            <span className="text-slate-600 dark:text-slate-300">
                              · {resolvedCatLabel}
                            </span>
                          )}
                          <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                            · {t("inventory.fromExpenseModal.minThresholdShort")}:{" "}
                            {row.minQuantity} {unitLabel}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                            · {t("inventory.fromExpenseModal.totalInStockShort")}:{" "}
                            {linkedGroup.totalQuantity} {unitLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t("inventory.fromExpenseModal.autoFilledNotice")}
                        </p>
                      </div>

                      {/* Batch Mode Radio Selector */}
                      <div
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                        role="radiogroup"
                        aria-label={t(
                          "inventory.fromExpenseModal.selectBatchLabel"
                        )}
                      >
                        <label
                          className={`min-h-[44px] flex items-start gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                            row.batchMode === "existing_batch"
                              ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/35 text-slate-900 dark:text-white"
                              : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`batchMode_${row.key}`}
                            checked={row.batchMode === "existing_batch"}
                            onChange={() =>
                              handleBatchModeChange(
                                row.key,
                                "existing_batch",
                                linkedGroup
                              )
                            }
                            className="mt-0.5 accent-indigo-600"
                          />
                          <span className="min-w-0">
                            <span className="block text-xs font-bold">
                              {t("inventory.fromExpenseModal.batchModeExisting")}
                            </span>
                            {targetBatch && (
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {targetBatch.quantity} {unitLabel} →{" "}
                                {previewBatchAfter} {unitLabel}
                                {validPositiveQty > 0
                                  ? ` (+${validPositiveQty})`
                                  : ""}
                              </span>
                            )}
                          </span>
                        </label>

                        <label
                          className={`min-h-[44px] flex items-start gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                            row.batchMode === "new_batch"
                              ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35 text-slate-900 dark:text-white"
                              : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`batchMode_${row.key}`}
                            checked={row.batchMode === "new_batch"}
                            onChange={() =>
                              handleBatchModeChange(
                                row.key,
                                "new_batch",
                                linkedGroup
                              )
                            }
                            className="mt-0.5 accent-emerald-600"
                          />
                          <span className="min-w-0">
                            <span className="block text-xs font-bold">
                              {t("inventory.fromExpenseModal.batchModeNew")}
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              0 {unitLabel} → {validPositiveQty} {unitLabel}
                              {validPositiveQty > 0
                                ? ` (+${validPositiveQty})`
                                : ""}
                            </span>
                          </span>
                        </label>
                      </div>

                      {/* Target Batch Selector when adding to existing batch */}
                      {row.batchMode === "existing_batch" && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.fromExpenseModal.selectBatchLabel")}
                          </label>
                          <select
                            value={targetBatch?.id || ""}
                            onChange={(e) =>
                              handleTargetBatchChange(
                                row.key,
                                e.target.value,
                                linkedGroup
                              )
                            }
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          >
                            {linkedGroup.batches.map((batch) => {
                              const expFormatted = batch.expirationDate
                                ? formatInventoryDateDmy(batch.expirationDate)
                                : t(
                                    "inventory.fromExpenseModal.noExpirationOption"
                                  );
                              const bUnit = t(`inventory.units.${batch.unit}`);
                              return (
                                <option key={batch.id} value={batch.id}>
                                  {expFormatted} · {batch.quantity} {bUnit}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}

                      {row.batchMode === "new_batch" && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                          {t("inventory.fromExpenseModal.newBatchExpirationHint")}
                        </p>
                      )}

                      {/* Editable Quantity, Editable Expiration Date, Read-only Auto-filled Category/Unit/Threshold */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.quantityFieldLabel")}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.quantity}
                            onChange={(e) => {
                              const val = sanitizeDecimalInput(e.target.value);
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? { ...r, quantity: val }
                                    : r
                                )
                              );
                            }}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.unitFieldLabel")}
                          </label>
                          <input
                            type="text"
                            value={unitLabel}
                            disabled
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-600 dark:text-slate-300 cursor-not-allowed"
                          />
                        </div>

                        <div className="col-span-2">
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>
                      </div>

                      <div>
                        <input
                          type="text"
                          value={row.notes}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key ? { ...r, notes: val } : r
                              )
                            );
                          }}
                          placeholder={t(
                            "inventory.fromExpenseModal.notesFieldPlaceholder"
                          )}
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    </div>
                  )}

                  {/* Create New Product Editable Fields */}
                  {row.selected && !isExistingProduct && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 sm:pl-10">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          {t("inventory.nameFieldLabel")}
                        </label>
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
                          placeholder={t(
                            "inventory.fromExpenseModal.itemNamePlaceholder"
                          )}
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="col-span-2 sm:col-span-2">
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.categoryFieldLabel")}
                          </label>
                          <select
                            value={row.categoryId}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? { ...r, categoryId: val }
                                    : r
                                )
                              );
                            }}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white"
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
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.quantityFieldLabel")}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.quantity}
                            onChange={(e) => {
                              const val = sanitizeDecimalInput(e.target.value);
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? { ...r, quantity: val }
                                    : r
                                )
                              );
                            }}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white"
                          >
                            {INVENTORY_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {t(`inventory.units.${u}`)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.minQuantityFieldLabel")}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.minQuantity}
                            onChange={(e) => {
                              const val = sanitizeDecimalInput(e.target.value);
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? { ...r, minQuantity: val }
                                    : r
                                )
                              );
                            }}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-2">
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {t("inventory.notesFieldLabel")}
                          </label>
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, notes: val } : r
                                )
                              );
                            }}
                            placeholder={t(
                              "inventory.fromExpenseModal.notesFieldPlaceholder"
                            )}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {t("inventory.fromExpenseModal.selectedCount", {
                count: selectedRows.length,
                total: rows.length,
              })}
            </span>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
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

