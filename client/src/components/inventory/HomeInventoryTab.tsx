import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  History,
  Package,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  StickyNote,
  Store,
  Tag,
  Trash2,
  TrendingDown,
  X,
  XCircle,
} from "lucide-react";
import type {
  ExpenseCategory,
  HomeInventoryItem,
  InventoryMovementRecord,
  InventoryMovementType,
  InventoryUnit,
} from "@/types";
import {
  HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT,
  HOME_INVENTORY_UPDATED_EVENT,
  addHomeInventoryItem,
  deleteHomeInventoryItem,
  formatInventoryDateDmy,
  formatInventoryTimeHm,
  getInventoryItemHealth,
  getMovementPreviousQuantity,
  loadHomeInventory,
  loadInventoryMovements,
  normalizeMinStockThreshold,
  reconcileExpirationMovements,
  updateHomeInventoryItem,
} from "@/utils/homeInventoryStorage";
import {
  AVAILABLE_ICONS_MAP,
  HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
  getCategoryBadgeClasses,
  loadStoredInventoryCategories,
} from "@/utils/categoryStorage";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { CategoryPicker } from "@/components/ui/CategoryPicker";
import { InventoryItemFormModal } from "./AddToInventoryModal";
import { InventoryExportModal } from "./InventoryExportModal";
import { ReceiveStockModal, RemoveStockModal } from "./StockOperationsModal";
import { translateCategoryName, useI18n } from "@/i18n";
import { FeatureGateNotice } from "@/components/subscription/FeatureGateNotice";
import { useSubscription } from "@/utils/subscriptionContext";

export type InventoryQuickFilter =
  | "all"
  | "expiring"
  | "expired"
  | "low_stock"
  | "ok";

type InventorySubTab = "inventory" | "movements";
type MovementFilter = "all" | InventoryMovementType;

interface HomeInventoryTabProps {
  onInventoryChanged?: () => void;
  actor?: string;
  pendingQuickFilter?: {
    filter: InventoryQuickFilter;
    categoryId?: string;
    nonce: number;
  } | null;
  onConsumePendingFilter?: () => void;
  onOpenSubscriptionUsage?: () => void;
}

function formatSignedQuantity(delta: number): string {
  const rounded = Math.round(delta * 1000) / 1000;
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

export const HomeInventoryTab: React.FC<HomeInventoryTabProps> = ({
  onInventoryChanged,
  actor,
  pendingQuickFilter,
  onConsumePendingFilter,
  onOpenSubscriptionUsage,
}) => {
  const { language, t } = useI18n();
  const { canUse, checkHomeInventory } = useSubscription();
  const [subTab, setSubTab] = useState<InventorySubTab>("inventory");
  const [items, setItems] = useState<HomeInventoryItem[]>(() =>
    loadHomeInventory()
  );
  const [categories, setCategories] = useState<ExpenseCategory[]>(() =>
    loadStoredInventoryCategories()
  );
  const [movements, setMovements] = useState<InventoryMovementRecord[]>(() =>
    loadInventoryMovements()
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [quickFilter, setQuickFilter] = useState<InventoryQuickFilter>("all");
  const [movementFilter, setMovementFilter] = useState<MovementFilter>("all");

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<HomeInventoryItem | null>(null);
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<HomeInventoryItem | null>(null);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isViewMenuOpen, setIsViewMenuOpen] = useState(false);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);

  const syncAllInventoryState = useCallback(() => {
    const loadedItems = loadHomeInventory();
    const { movements: syncedMovements, addedCount } =
      reconcileExpirationMovements(loadedItems);
    setItems(loadedItems);
    setCategories(loadStoredInventoryCategories());
    setMovements(syncedMovements);
    if (addedCount > 0) {
      onInventoryChanged?.();
    }
  }, [onInventoryChanged]);

  useEffect(() => {
    syncAllInventoryState();
    const handleMovementsUpdated = () => {
      setMovements(loadInventoryMovements());
    };
    const handleCategoriesUpdated = () => {
      setCategories(loadStoredInventoryCategories());
      setItems(loadHomeInventory());
    };

    window.addEventListener(HOME_INVENTORY_UPDATED_EVENT, syncAllInventoryState);
    window.addEventListener(
      HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
      handleCategoriesUpdated
    );
    window.addEventListener(
      HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT,
      handleMovementsUpdated
    );
    return () => {
      window.removeEventListener(
        HOME_INVENTORY_UPDATED_EVENT,
        syncAllInventoryState
      );
      window.removeEventListener(
        HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
        handleCategoriesUpdated
      );
      window.removeEventListener(
        HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT,
        handleMovementsUpdated
      );
    };
  }, [syncAllInventoryState]);

  useEffect(() => {
    if (!pendingQuickFilter) return;
    setSubTab("inventory");
    setQuickFilter(pendingQuickFilter.filter);
    setCategoryFilter(pendingQuickFilter.categoryId || "all");
    setSearchQuery("");
    onConsumePendingFilter?.();
  }, [pendingQuickFilter, onConsumePendingFilter]);

  useEffect(() => {
    if (!isViewMenuOpen) return;
    const handlePointerDown = (ev: PointerEvent) => {
      if (
        viewMenuRef.current &&
        ev.target instanceof Node &&
        !viewMenuRef.current.contains(ev.target)
      ) {
        setIsViewMenuOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setIsViewMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isViewMenuOpen]);

  const categoriesById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories]
  );

  const resolveItemCategory = useCallback(
    (item: { categoryId?: string; categoryName?: string }) => {
      const byId = item.categoryId
        ? categoriesById.get(item.categoryId)
        : undefined;
      const byName = item.categoryName
        ? categories.find(
            (c) =>
              c.name.trim().toLowerCase() ===
              item.categoryName!.trim().toLowerCase()
          )
        : undefined;
      const matched = byId ?? byName;
      const rawName = matched?.name || item.categoryName || "";
      const displayName = rawName
        ? !matched || !matched.isCustom
          ? translateCategoryName(rawName, language)
          : rawName
        : t("inventory.uncategorizedLabel");
      return {
        category: matched,
        rawName,
        displayName,
        iconName: matched?.iconName || "Package",
        colorClass: matched?.colorClass || "bg-slate-100 text-slate-600",
      };
    },
    [categories, categoriesById, language, t]
  );

  const enrichedItems = useMemo(() => {
    const now = new Date();
    return items
      .map((item) => ({
        item,
        health: getInventoryItemHealth(item, now),
        catMeta: resolveItemCategory(item),
      }))
      .sort((a, b) => {
        const urgencyRank = (entry: typeof a) => {
          if (entry.health.isExpired) return 0;
          if (entry.health.isExpiringSoon) return 1;
          if (entry.health.isLowStock) return 2;
          if (entry.health.expiration.status === "ok") return 3;
          return 4;
        };
        const rDiff = urgencyRank(a) - urgencyRank(b);
        if (rDiff !== 0) return rDiff;
        if (
          a.health.expiration.daysRemaining !== null &&
          b.health.expiration.daysRemaining !== null
        ) {
          const dDiff =
            a.health.expiration.daysRemaining - b.health.expiration.daysRemaining;
          if (dDiff !== 0) return dDiff;
        }
        return a.item.name.localeCompare(b.item.name);
      });
  }, [items, resolveItemCategory]);

  const stats = useMemo(() => {
    let lowStock = 0;
    let expiringSoon = 0;
    let expired = 0;
    let ok = 0;
    for (const entry of enrichedItems) {
      if (entry.health.isLowStock) lowStock++;
      if (entry.health.isExpiringSoon) expiringSoon++;
      if (entry.health.isExpired) expired++;
      if (entry.health.isOk) ok++;
    }
    return {
      total: enrichedItems.length,
      lowStock,
      expiringSoon,
      expired,
      ok,
    };
  }, [enrichedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, health, catMeta }) => {
      if (quickFilter === "expiring" && !health.isExpiringSoon) return false;
      if (quickFilter === "expired" && !health.isExpired) return false;
      if (quickFilter === "low_stock" && !health.isLowStock) return false;
      if (quickFilter === "ok" && !health.isOk) return false;

      if (categoryFilter !== "all") {
        const selectedCat = categoriesById.get(categoryFilter);
        const matchesId = item.categoryId === categoryFilter;
        const matchesName =
          selectedCat &&
          catMeta.rawName.trim().toLowerCase() ===
            selectedCat.name.trim().toLowerCase();
        if (!matchesId && !matchesName) return false;
      }

      if (q) {
        const rawCat = catMeta.rawName;
        const haystack = [
          item.name,
          rawCat,
          rawCat ? translateCategoryName(rawCat, "en") : "",
          rawCat ? translateCategoryName(rawCat, "bg") : "",
          rawCat ? translateCategoryName(rawCat, "es") : "",
          catMeta.displayName,
          item.notes || "",
          item.sourceMerchant || "",
          t(`inventory.units.${item.unit}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    enrichedItems,
    quickFilter,
    categoryFilter,
    categoriesById,
    searchQuery,
    t,
  ]);

  const filteredMovements = useMemo(() => {
    if (movementFilter === "all") return movements;
    return movements.filter((m) => m.action === movementFilter);
  }, [movements, movementFilter]);

  const handleSaveForm = (payload: {
    name: string;
    categoryId?: string;
    categoryName?: string;
    quantity: number;
    minQuantity: number;
    unit: InventoryUnit;
    expirationDate?: string;
    notes?: string;
    adjustmentNote?: string;
  }) => {
    const { adjustmentNote, ...itemPayload } = payload;
    if (editingItem) {
      const next = updateHomeInventoryItem(
        editingItem.id,
        itemPayload,
        undefined,
        { actor, adjustmentNote }
      );
      setItems(next);
    } else {
      const { items: next } = addHomeInventoryItem({ ...itemPayload, actor });
      setItems(next);
    }
    setMovements(loadInventoryMovements());
    onInventoryChanged?.();
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteItem) return;
    const next = deleteHomeInventoryItem(pendingDeleteItem.id);
    setItems(next);
    setPendingDeleteItem(null);
    onInventoryChanged?.();
  };

  const renderStockStatus = (
    health: ReturnType<typeof getInventoryItemHealth>
  ) => {
    if (health.isLowStock) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 dark:text-orange-300">
          <TrendingDown className="w-3.5 h-3.5 shrink-0" />
          <span>{t("inventory.lowStockText")}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{t("inventory.okText")}</span>
      </span>
    );
  };

  const renderExpirationStatus = (
    health: ReturnType<typeof getInventoryItemHealth>
  ) => {
    if (!health.expiration.normalizedDateKey) {
      return null;
    }
    if (health.isExpired) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{t("inventory.expiredText")}</span>
        </span>
      );
    }
    const days = Math.max(1, health.expiration.daysRemaining ?? 1);
    const dayWord =
      days === 1 ? t("common.daysSingular") : t("common.daysPlural");
    const expiresLabel = t("inventory.expiresInDaysBadge", { days, dayWord });

    if (health.isExpiringSoon) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{expiresLabel}</span>
        </span>
      );
    }
    return (
      <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
        {expiresLabel}
      </span>
    );
  };

  const renderMovementAction = (action: InventoryMovementType) => {
    switch (action) {
      case "receive":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
            <span>{t("inventory.movements.actionReceive")}</span>
          </span>
        );
      case "remove":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-orange-700 dark:text-orange-300">
            <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
            <span>{t("inventory.movements.actionRemove")}</span>
          </span>
        );
      case "expiration":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-300">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{t("inventory.movements.actionExpiration")}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 dark:text-indigo-300">
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{t("inventory.movements.actionAdjustment")}</span>
          </span>
        );
    }
  };

  if (!canUse("homeInventory")) {
    return (
      <div className="animate-in fade-in duration-200">
        <FeatureGateNotice
          check={checkHomeInventory()}
          onOpenSubscriptionUsage={onOpenSubscriptionUsage}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300 min-w-0">
      {/* Warehouse Header & Primary Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/70 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                {t("inventory.pageTitle")}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t("inventory.pageSubtitle")}
              </p>
            </div>
          </div>

          {/* Primary Warehouse Action Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsReceiveOpen(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="w-4 h-4 shrink-0" />
              <span>{t("inventory.receiveStockBtn")}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsRemoveOpen(true)}
              disabled={items.every((i) => i.quantity <= 0)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowUpFromLine className="w-4 h-4 shrink-0" />
              <span>{t("inventory.removeStockBtn")}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setIsFormOpen(true);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t("inventory.addBtn")}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCategoryManagerOpen(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Tag className="w-4 h-4 shrink-0" />
              <span>{t("inventory.manageCategoriesBtn")}</span>
            </button>

            {/* Open Inventory Export Dialog */}
            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{t("inventory.exportBtn")}</span>
            </button>
          </div>
        </div>

        {/* Sub-Tabs Switcher: Mobile "View" Dropdown + Tablet/Desktop Full-Label Segmented Control */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          {/* Mobile View Selector Dropdown (Option A - full untruncated labels) */}
          <div className="sm:hidden w-full" ref={viewMenuRef}>
            <span
              id="inventory-view-label"
              className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
            >
              {t("inventory.viewLabel")}
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsViewMenuOpen((prev) => !prev)}
                aria-labelledby="inventory-view-label"
                aria-expanded={isViewMenuOpen}
                aria-haspopup="listbox"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2.5 cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-700/80"
              >
                <span className="flex items-center gap-2 text-left leading-snug">
                  {subTab === "inventory" ? (
                    <Package className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  ) : (
                    <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  )}
                  <span>
                    {subTab === "inventory"
                      ? t("inventory.subTabInventory")
                      : t("inventory.subTabMovements")}
                  </span>
                  <span className="tabular-nums text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                    ({subTab === "inventory" ? stats.total : movements.length})
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
                    isViewMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isViewMenuOpen && (
                <div
                  role="listbox"
                  aria-labelledby="inventory-view-label"
                  className="absolute left-0 right-0 mt-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-40"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={subTab === "inventory"}
                    onClick={() => {
                      setSubTab("inventory");
                      setIsViewMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      subTab === "inventory"
                        ? "bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 leading-snug">
                      <Package className="w-4 h-4 shrink-0" />
                      <span>{t("inventory.subTabInventory")}</span>
                      <span className="tabular-nums text-xs opacity-75 shrink-0">
                        ({stats.total})
                      </span>
                    </span>
                    {subTab === "inventory" && (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="option"
                    aria-selected={subTab === "movements"}
                    onClick={() => {
                      setSubTab("movements");
                      setIsViewMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      subTab === "movements"
                        ? "bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 leading-snug">
                      <History className="w-4 h-4 shrink-0" />
                      <span>{t("inventory.subTabMovements")}</span>
                      <span className="tabular-nums text-xs opacity-75 shrink-0">
                        ({movements.length})
                      </span>
                    </span>
                    {subTab === "movements" && (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Tablet & Desktop Segmented Navigation (full untruncated labels with wrap fallback) */}
          <div className="hidden sm:inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 max-w-full">
            <button
              type="button"
              onClick={() => setSubTab("inventory")}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                subTab === "inventory"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Package className="w-4 h-4 shrink-0" />
              <span>{t("inventory.subTabInventory")}</span>
              <span className="tabular-nums text-xs opacity-75 shrink-0">
                ({stats.total})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("movements")}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                subTab === "movements"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <History className="w-4 h-4 shrink-0" />
              <span>{t("inventory.subTabMovements")}</span>
              <span className="tabular-nums text-xs opacity-75 shrink-0">
                ({movements.length})
              </span>
            </button>
          </div>
        </div>

        {/* Summary Counters Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              setSubTab("inventory");
              setQuickFilter("all");
            }}
            className="text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 transition-colors cursor-pointer"
          >
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
              {t("inventory.statsTotal")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5 block">
              {stats.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab("inventory");
              setQuickFilter("low_stock");
            }}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              stats.lowStock > 0
                ? "bg-orange-50/90 dark:bg-orange-950/30 border-orange-300 dark:border-orange-800"
                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/80"
            }`}
          >
            <span className="text-[11px] font-medium text-orange-700 dark:text-orange-300 block truncate">
              {t("inventory.statsLowStock")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-orange-700 dark:text-orange-300 tabular-nums mt-0.5 block">
              {stats.lowStock}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab("inventory");
              setQuickFilter("expiring");
            }}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              stats.expiringSoon > 0
                ? "bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800"
                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/80"
            }`}
          >
            <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 block truncate">
              {t("inventory.statsExpiringSoon")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5 block">
              {stats.expiringSoon}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab("inventory");
              setQuickFilter("expired");
            }}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              stats.expired > 0
                ? "bg-rose-50/90 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800"
                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/80"
            }`}
          >
            <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 block truncate">
              {t("inventory.statsExpired")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-rose-700 dark:text-rose-300 tabular-nums mt-0.5 block">
              {stats.expired}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab("inventory");
              setQuickFilter("ok");
            }}
            className="col-span-2 sm:col-span-1 text-left p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/60 transition-colors cursor-pointer"
          >
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 block truncate">
              {t("inventory.statsOk")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5 block">
              {stats.ok}
            </span>
          </button>
        </div>
      </div>

      {subTab === "inventory" ? (
        <>
          {/* Search, Category Filter & Quick Status Filters */}
          {items.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="relative md:col-span-2">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t("inventory.searchPlaceholder")}
                    className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label={t("common.clearFilters")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label={t("inventory.categoryFieldLabel")}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">{t("inventory.allCategoriesFilter")}</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {!cat.isCustom
                        ? translateCategoryName(cat.name, language)
                        : cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: "all",
                      label: `${t("inventory.filterAll")} (${stats.total})`,
                    },
                    {
                      id: "expiring",
                      label: `${t("inventory.filterExpiring")} (${stats.expiringSoon})`,
                    },
                    {
                      id: "expired",
                      label: `${t("inventory.filterExpired")} (${stats.expired})`,
                    },
                    {
                      id: "low_stock",
                      label: `${t("inventory.filterLowStock")} (${stats.lowStock})`,
                    },
                    {
                      id: "ok",
                      label: `${t("inventory.filterOk")} (${stats.ok})`,
                    },
                  ] as { id: InventoryQuickFilter; label: string }[]
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setQuickFilter(btn.id)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      quickFilter === btn.id
                        ? btn.id === "expired"
                          ? "bg-rose-600 text-white"
                          : btn.id === "expiring"
                          ? "bg-amber-600 text-white"
                          : btn.id === "low_stock"
                          ? "bg-orange-600 text-white"
                          : btn.id === "ok"
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-900 dark:bg-indigo-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Inventory Body: Empty / Filtered Empty / Warehouse Table + Mobile Cards */}
          {items.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 sm:p-12 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                <Package className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {t("inventory.emptyTitle")}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {t("inventory.emptyDesc")}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsReceiveOpen(true)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  <span>{t("inventory.receiveStockBtn")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setIsFormOpen(true);
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t("inventory.addFirstBtn")}</span>
                </button>
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
              <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">
                {t("inventory.emptyFilterTitle")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t("inventory.emptyFilterDesc")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuickFilter("all");
                  setCategoryFilter("all");
                  setSearchQuery("");
                }}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer pt-1"
              >
                {t("common.clearFilters")}
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Warehouse Data Table */}
              <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">
                          {t("inventory.tableHeaders.product")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.tableHeaders.category")}
                        </th>
                        <th className="py-3 px-3 text-right">
                          {t("inventory.tableHeaders.stockQty")}
                        </th>
                        <th className="py-3 px-3 text-right">
                          {t("inventory.tableHeaders.minThreshold")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.tableHeaders.status")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.tableHeaders.expiration")}
                        </th>
                        <th className="py-3 px-4 text-right">
                          {t("inventory.tableHeaders.actions")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {filteredItems.map(({ item, health, catMeta }) => {
                        const CatIcon =
                          AVAILABLE_ICONS_MAP[catMeta.iconName] || Package;
                        const minThreshold = normalizeMinStockThreshold(
                          item.minQuantity
                        );
                        const unitLabel = t(`inventory.units.${item.unit}`);
                        const expDateDmy = health.expiration.normalizedDateKey
                          ? formatInventoryDateDmy(
                              health.expiration.normalizedDateKey
                            )
                          : null;

                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              health.isExpired
                                ? "bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/70 dark:hover:bg-rose-950/25"
                                : health.isLowStock || health.isExpiringSoon
                                ? "bg-amber-50/30 dark:bg-amber-950/10 hover:bg-amber-50/60 dark:hover:bg-amber-950/20"
                                : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            }`}
                          >
                            {/* Product + Subtle Metadata */}
                            <td className="py-3 px-4 align-middle max-w-[260px]">
                              <div className="font-bold text-slate-900 dark:text-white break-words">
                                {item.name}
                              </div>
                              {(item.notes || item.sourceMerchant) && (
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                  {[
                                    item.notes,
                                    item.sourceMerchant
                                      ? t("inventory.sourceMerchantTag", {
                                          merchant: item.sourceMerchant,
                                        })
                                      : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              )}
                            </td>

                            {/* Category */}
                            <td className="py-3 px-3 align-middle whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <span
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(
                                    catMeta.colorClass
                                  )}`}
                                >
                                  <CatIcon className="w-3.5 h-3.5" />
                                </span>
                                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  {catMeta.displayName}
                                </span>
                              </div>
                            </td>

                            {/* Read-Only Current Stock (adjusted via Receive Stock / Remove Stock / Edit Product) */}
                            <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                              <span
                                className={`font-extrabold text-sm tabular-nums ${
                                  health.isLowStock
                                    ? "text-orange-700 dark:text-orange-300"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {item.quantity} {unitLabel}
                              </span>
                            </td>

                            {/* Minimum Threshold */}
                            <td className="py-3 px-3 align-middle text-right tabular-nums text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {minThreshold > 0
                                ? `${minThreshold} ${unitLabel}`
                                : "—"}
                            </td>

                            {/* Stock Status */}
                            <td className="py-3 px-3 align-middle whitespace-nowrap">
                              {renderStockStatus(health)}
                            </td>

                            {/* Expiration Date & Status (each rendered once, no duplication) */}
                            <td className="py-3 px-3 align-middle whitespace-nowrap">
                              <div className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                                {expDateDmy || t("inventory.noExpiryLabel")}
                              </div>
                              {expDateDmy && (
                                <div className="mt-0.5">
                                  {renderExpirationStatus(health)}
                                </div>
                              )}
                            </td>

                            {/* Actions */}
                            <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingItem(item);
                                    setIsFormOpen(true);
                                  }}
                                  title={t("common.edit")}
                                  aria-label={t("common.edit")}
                                  className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteItem(item)}
                                  title={t("common.delete")}
                                  aria-label={t("common.delete")}
                                  className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile / Tablet Responsive Cards */}
              <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredItems.map(({ item, health, catMeta }) => {
                  const CatIcon =
                    AVAILABLE_ICONS_MAP[catMeta.iconName] || Package;
                  const minThreshold = normalizeMinStockThreshold(
                    item.minQuantity
                  );
                  const unitLabel = t(`inventory.units.${item.unit}`);
                  const expDateDmy = health.expiration.normalizedDateKey
                    ? formatInventoryDateDmy(
                        health.expiration.normalizedDateKey
                      )
                    : null;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                        health.isExpired
                          ? "bg-rose-50/70 dark:bg-rose-950/25 border-rose-300 dark:border-rose-800"
                          : health.isExpiringSoon || health.isLowStock
                          ? "bg-amber-50/60 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      {/* Header: Product Name, Category, Edit/Delete */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1 space-y-1">
                          <h3 className="font-bold text-base text-slate-900 dark:text-white leading-snug break-words">
                            {item.name}
                          </h3>

                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(
                                catMeta.colorClass
                              )}`}
                            >
                              <CatIcon className="w-3 h-3" />
                            </span>
                            <span>{catMeta.displayName}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(item);
                              setIsFormOpen(true);
                            }}
                            title={t("common.edit")}
                            aria-label={t("common.edit")}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteItem(item)}
                            title={t("common.delete")}
                            aria-label={t("common.delete")}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Scannable Structured Specifications Grid (No +/- controls, no duplicate dates) */}
                      <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 grid grid-cols-2 gap-x-4 gap-y-2.5">
                        <div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            {t("inventory.currentStockLabel")}
                          </span>
                          <span
                            className={`text-sm font-extrabold tabular-nums mt-0.5 block ${
                              health.isLowStock
                                ? "text-orange-700 dark:text-orange-300"
                                : "text-slate-900 dark:text-white"
                            }`}
                          >
                            {item.quantity} {unitLabel}
                          </span>
                        </div>

                        <div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            {t("inventory.minThresholdLabel")}
                          </span>
                          <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5 block">
                            {minThreshold > 0
                              ? `${minThreshold} ${unitLabel}`
                              : "—"}
                          </span>
                        </div>

                        <div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            {t("inventory.statusLabel")}
                          </span>
                          <div className="mt-0.5">
                            {renderStockStatus(health)}
                          </div>
                        </div>

                        <div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            {t("inventory.expirationDateLabel")}
                          </span>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5 block">
                            {expDateDmy || t("inventory.noExpiryLabel")}
                          </span>
                        </div>

                        {expDateDmy && (
                          <div className="col-span-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/50 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {t("inventory.expirationStatusLabel")}
                            </span>
                            {renderExpirationStatus(health)}
                          </div>
                        )}
                      </div>

                      {(item.notes || item.sourceMerchant) && (
                        <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/50 space-y-1 text-xs">
                          {item.notes && (
                            <div className="flex items-start gap-1.5 text-slate-600 dark:text-slate-300">
                              <StickyNote className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                              <span className="break-words">{item.notes}</span>
                            </div>
                          )}
                          {item.sourceMerchant && (
                            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 text-[11px]">
                              <Store className="w-3 h-3 shrink-0" />
                              <span>
                                {t("inventory.sourceMerchantTag", {
                                  merchant: item.sourceMerchant,
                                })}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      ) : (
        /* Movement History Sub-Tab */
        <div className="space-y-4 min-w-0 max-w-full">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {t("inventory.movements.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                {t("inventory.movements.subtitle")}
              </p>
            </div>

            <div className="w-full sm:w-64 shrink-0">
              <label
                htmlFor="inventory-movement-filter"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                {t("inventory.movements.filterTypeLabel")}
              </label>
              <div className="relative">
                <select
                  id="inventory-movement-filter"
                  value={movementFilter}
                  onChange={(e) =>
                    setMovementFilter(e.target.value as MovementFilter)
                  }
                  className="w-full min-h-[44px] pl-3.5 pr-9 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none cursor-pointer"
                >
                  <option value="all">
                    {t("inventory.movements.filterAll")}
                  </option>
                  <option value="receive">
                    {t("inventory.movements.filterReceive")}
                  </option>
                  <option value="remove">
                    {t("inventory.movements.filterRemove")}
                  </option>
                  <option value="expiration">
                    {t("inventory.movements.filterExpiration")}
                  </option>
                  <option value="adjustment">
                    {t("inventory.movements.filterAdjustment")}
                  </option>
                </select>
                <ChevronDown
                  className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>

          {filteredMovements.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 sm:p-12 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                <History className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t("inventory.movements.emptyTitle")}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {t("inventory.movements.emptyDesc")}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Movements Table */}
              <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-3.5">
                          {t("inventory.movements.colDate")}
                        </th>
                        <th className="py-3 px-2.5">
                          {t("inventory.movements.colTime")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.movements.colAction")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.movements.colProduct")}
                        </th>
                        <th className="py-3 px-3 text-right">
                          {t("inventory.movements.colPreviousQty")}
                        </th>
                        <th className="py-3 px-3 text-right">
                          {t("inventory.movements.colNewQty")}
                        </th>
                        <th className="py-3 px-3 text-right">
                          {t("inventory.movements.colDifference")}
                        </th>
                        <th className="py-3 px-3">
                          {t("inventory.movements.colNotes")}
                        </th>
                        <th className="py-3 px-3.5">
                          {t("inventory.movements.colActor")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {filteredMovements.map((mov) => {
                        const unitLabel = t(`inventory.units.${mov.unit}`);
                        const catMeta = resolveItemCategory(mov);
                        const prevQty = getMovementPreviousQuantity(mov);
                        const dateDmy = formatInventoryDateDmy(mov.date);
                        const timeHm = formatInventoryTimeHm(mov.date);

                        return (
                          <tr
                            key={mov.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3 px-3.5 text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                              {dateDmy}
                            </td>
                            <td className="py-3 px-2.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {timeHm}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {renderMovementAction(mov.action)}
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {mov.itemName}
                              </div>
                              {mov.categoryName && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {catMeta.displayName}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                              {prevQty} {unitLabel}
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                              {mov.quantityAfter} {unitLabel}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                                mov.quantityDelta > 0
                                  ? "text-emerald-700 dark:text-emerald-300"
                                  : mov.quantityDelta < 0
                                  ? "text-rose-700 dark:text-rose-300"
                                  : "text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              {formatSignedQuantity(mov.quantityDelta)}{" "}
                              {unitLabel}
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 max-w-[240px] break-words">
                              {mov.notes || "—"}
                            </td>
                            <td className="py-3 px-3.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {mov.actor || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Movements List */}
              <div className="md:hidden space-y-2.5 min-w-0 max-w-full">
                {filteredMovements.map((mov) => {
                  const unitLabel = t(`inventory.units.${mov.unit}`);
                  const prevQty = getMovementPreviousQuantity(mov);
                  const dateDmy = formatInventoryDateDmy(mov.date);
                  const timeHm = formatInventoryTimeHm(mov.date);

                  return (
                    <div
                      key={mov.id}
                      className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 min-w-0 overflow-hidden"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {dateDmy} {timeHm}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            {renderMovementAction(mov.action)}
                          </div>
                          <div className="font-bold text-sm text-slate-900 dark:text-white break-words">
                            {mov.itemName}
                          </div>
                        </div>
                        <div
                          className={`font-extrabold text-sm tabular-nums shrink-0 ${
                            mov.quantityDelta > 0
                              ? "text-emerald-700 dark:text-emerald-300"
                              : mov.quantityDelta < 0
                              ? "text-rose-700 dark:text-rose-300"
                              : "text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {formatSignedQuantity(mov.quantityDelta)} {unitLabel}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span>
                          <strong className="text-slate-800 dark:text-slate-100">
                            {prevQty} {unitLabel} → {mov.quantityAfter}{" "}
                            {unitLabel}
                          </strong>
                        </span>
                        <span>
                          {t("inventory.movements.differenceLabel")}:{" "}
                          <strong
                            className={
                              mov.quantityDelta > 0
                                ? "text-emerald-700 dark:text-emerald-300"
                                : mov.quantityDelta < 0
                                ? "text-rose-700 dark:text-rose-300"
                                : "text-slate-700 dark:text-slate-200"
                            }
                          >
                            {formatSignedQuantity(mov.quantityDelta)}{" "}
                            {unitLabel}
                          </strong>
                        </span>
                      </div>

                      {(mov.notes || mov.actor) && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-2 gap-y-0.5 min-w-0">
                          {mov.notes && (
                            <span className="break-words min-w-0">
                              {mov.notes}
                            </span>
                          )}
                          {mov.actor && (
                            <span className="text-slate-400 break-words">
                              · {mov.actor}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      <InventoryItemFormModal
        isOpen={isFormOpen}
        editingItem={editingItem}
        categories={categories}
        onCategoriesChanged={(updated) => setCategories(updated)}
        onClose={() => {
          setIsFormOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveForm}
      />

      {/* Receive Stock Modal */}
      <ReceiveStockModal
        isOpen={isReceiveOpen}
        items={items}
        categories={categories}
        actor={actor}
        onCategoriesChanged={(updated) => setCategories(updated)}
        onClose={() => setIsReceiveOpen(false)}
        onCompleted={({ items: nextItems, movements: nextMovements }) => {
          setItems(nextItems);
          setMovements(nextMovements);
          onInventoryChanged?.();
        }}
      />

      {/* Remove Stock Modal */}
      <RemoveStockModal
        isOpen={isRemoveOpen}
        items={items}
        actor={actor}
        onClose={() => setIsRemoveOpen(false)}
        onCompleted={({ items: nextItems, movements: nextMovements }) => {
          setItems(nextItems);
          setMovements(nextMovements);
          onInventoryChanged?.();
        }}
      />

      {/* Manage Categories Modal */}
      {isCategoryManagerOpen && (
        <CategoryPicker
          mode="inventory"
          elevated
          categories={categories}
          onSelect={(cat) => {
            setCategoryFilter(cat.id);
            setIsCategoryManagerOpen(false);
          }}
          onCategoriesChanged={(updated) => {
            setCategories(updated);
            setItems(loadHomeInventory());
            onInventoryChanged?.();
          }}
          onClose={() => setIsCategoryManagerOpen(false)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDeleteDialog
        isOpen={Boolean(pendingDeleteItem)}
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={handleConfirmDelete}
        title={t("inventory.deleteConfirmTitle")}
        detailLabel={
          pendingDeleteItem
            ? `${t("inventory.deleteDetailPrefix")} ${pendingDeleteItem.name}`
            : undefined
        }
      />

      {/* Export Modal */}
      <InventoryExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        items={items}
        movements={movements}
        categories={categories}
      />
    </div>
  );
};
