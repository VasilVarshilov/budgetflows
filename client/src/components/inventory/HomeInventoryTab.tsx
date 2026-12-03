import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  StickyNote,
  Store,
  Trash2,
  XCircle,
} from "lucide-react";
import type { HomeInventoryItem } from "@/types";
import {
  HOME_INVENTORY_UPDATED_EVENT,
  addHomeInventoryItem,
  adjustHomeInventoryQuantity,
  deleteHomeInventoryItem,
  getInventoryExpirationInfo,
  loadHomeInventory,
  updateHomeInventoryItem,
} from "@/utils/homeInventoryStorage";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { InventoryItemFormModal } from "./AddToInventoryModal";
import { formatLocalizedDate, useI18n } from "@/i18n";

type InventoryFilter = "all" | "expiring" | "expired" | "valid";

interface HomeInventoryTabProps {
  onInventoryChanged?: () => void;
}

function formatExpirationDateDisplay(
  dateKey: string,
  language: "bg" | "en" | "es"
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const dt = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    12,
    0,
    0
  );
  return formatLocalizedDate(dt, language);
}

export const HomeInventoryTab: React.FC<HomeInventoryTabProps> = ({
  onInventoryChanged,
}) => {
  const { language, t } = useI18n();
  const [items, setItems] = useState<HomeInventoryItem[]>(() =>
    loadHomeInventory()
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<InventoryFilter>("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<HomeInventoryItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<HomeInventoryItem | null>(null);

  const reloadItems = useCallback(() => {
    setItems(loadHomeInventory());
  }, []);

  useEffect(() => {
    reloadItems();
    window.addEventListener(HOME_INVENTORY_UPDATED_EVENT, reloadItems);
    return () => {
      window.removeEventListener(HOME_INVENTORY_UPDATED_EVENT, reloadItems);
    };
  }, [reloadItems]);

  const enrichedItems = useMemo(() => {
    const now = new Date();
    return items
      .map((item) => ({
        item,
        expInfo: getInventoryExpirationInfo(item.expirationDate, now),
      }))
      .sort((a, b) => {
        const rank = (status: string) => {
          switch (status) {
            case "expired":
              return 0;
            case "expiring_soon":
              return 1;
            case "ok":
              return 2;
            default:
              return 3;
          }
        };
        const rDiff = rank(a.expInfo.status) - rank(b.expInfo.status);
        if (rDiff !== 0) return rDiff;
        if (a.expInfo.daysRemaining !== null && b.expInfo.daysRemaining !== null) {
          const dDiff = a.expInfo.daysRemaining - b.expInfo.daysRemaining;
          if (dDiff !== 0) return dDiff;
        }
        return a.item.name.localeCompare(b.item.name);
      });
  }, [items]);

  const stats = useMemo(() => {
    let expiringSoon = 0;
    let expired = 0;
    let noExpiry = 0;
    for (const entry of enrichedItems) {
      if (entry.expInfo.status === "expiring_soon") expiringSoon++;
      else if (entry.expInfo.status === "expired") expired++;
      else if (entry.expInfo.status === "none") noExpiry++;
    }
    return {
      total: enrichedItems.length,
      expiringSoon,
      expired,
      noExpiry,
    };
  }, [enrichedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, expInfo }) => {
      if (filter === "expiring" && expInfo.status !== "expiring_soon") {
        return false;
      }
      if (filter === "expired" && expInfo.status !== "expired") {
        return false;
      }
      if (
        filter === "valid" &&
        expInfo.status !== "ok" &&
        expInfo.status !== "none"
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          item.name,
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
  }, [enrichedItems, filter, searchQuery, t]);

  const handleSaveForm = (payload: {
    name: string;
    quantity: number;
    unit: string;
    expirationDate?: string;
    notes?: string;
  }) => {
    if (editingItem) {
      const next = updateHomeInventoryItem(editingItem.id, payload);
      setItems(next);
    } else {
      const { items: next } = addHomeInventoryItem(payload);
      setItems(next);
    }
    onInventoryChanged?.();
  };

  const handleStepQuantity = (item: HomeInventoryItem, delta: number) => {
    const step =
      item.unit === "kg" || item.unit === "l"
        ? delta * 0.5
        : item.unit === "g" || item.unit === "ml"
        ? delta * 50
        : delta;
    const next = adjustHomeInventoryQuantity(item.id, step);
    setItems(next);
    onInventoryChanged?.();
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteItem) return;
    const next = deleteHomeInventoryItem(pendingDeleteItem.id);
    setItems(next);
    setPendingDeleteItem(null);
    onInventoryChanged?.();
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300 min-w-0">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {t("inventory.pageTitle")}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t("inventory.pageSubtitle")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingItem(null);
              setIsFormOpen(true);
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t("inventory.addBtn")}</span>
          </button>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
              {t("inventory.statsTotal")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5 block">
              {stats.total}
            </span>
          </div>

          <div
            className={`p-3 rounded-2xl border ${
              stats.expiringSoon > 0
                ? "bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800"
                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70"
            }`}
          >
            <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 block truncate">
              {t("inventory.statsExpiringSoon")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5 block">
              {stats.expiringSoon}
            </span>
          </div>

          <div
            className={`p-3 rounded-2xl border ${
              stats.expired > 0
                ? "bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800"
                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70"
            }`}
          >
            <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 block truncate">
              {t("inventory.statsExpired")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-rose-700 dark:text-rose-300 tabular-nums mt-0.5 block">
              {stats.expired}
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
              {t("inventory.statsNoExpiry")}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5 block">
              {stats.noExpiry}
            </span>
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      {items.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 sm:p-4 shadow-xs space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("inventory.searchPlaceholder")}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `${t("inventory.filterAll")} (${stats.total})` },
                {
                  id: "expiring",
                  label: `${t("inventory.filterExpiring")} (${stats.expiringSoon})`,
                },
                {
                  id: "expired",
                  label: `${t("inventory.filterExpired")} (${stats.expired})`,
                },
                { id: "valid", label: t("inventory.filterValid") },
              ] as { id: InventoryFilter; label: string }[]
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  filter === btn.id
                    ? btn.id === "expired"
                      ? "bg-rose-600 text-white"
                      : btn.id === "expiring"
                      ? "bg-amber-500 text-white"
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

      {/* Inventory Cards List */}
      {items.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-8 sm:p-12 text-center space-y-3 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <Package className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            {t("inventory.emptyTitle")}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {t("inventory.emptyDesc")}
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingItem(null);
              setIsFormOpen(true);
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer mt-2"
          >
            <Plus className="w-4 h-4" />
            <span>{t("inventory.addFirstBtn")}</span>
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-8 text-center space-y-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">
            {t("inventory.emptyFilterTitle")}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("inventory.emptyFilterDesc")}
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter("all");
              setSearchQuery("");
            }}
            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer pt-1"
          >
            {t("common.clearFilters")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredItems.map(({ item, expInfo }) => {
            const isExpired = expInfo.status === "expired";
            const isExpiring = expInfo.status === "expiring_soon";
            const isOk = expInfo.status === "ok";
            const days = expInfo.daysRemaining ?? 0;
            const dayWord =
              days === 1 ? t("common.daysSingular") : t("common.daysPlural");
            const unitLabel = t(`inventory.units.${item.unit}`);

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 shadow-xs transition-colors flex flex-col justify-between gap-3 ${
                  isExpired
                    ? "bg-rose-50/75 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800"
                    : isExpiring
                    ? "bg-amber-50/75 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700"
                    : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800"
                }`}
              >
                {/* Top row: Title, Expiration Status, Actions */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h3
                      className={`font-bold text-base leading-snug break-words ${
                        isExpired
                          ? "text-rose-900 dark:text-rose-100"
                          : isExpiring
                          ? "text-amber-950 dark:text-amber-100"
                          : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {item.name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isExpired && expInfo.normalizedDateKey && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{t("inventory.expiredBadge")}</span>
                          <span className="font-medium tabular-nums">
                            ({formatExpirationDateDisplay(expInfo.normalizedDateKey, language)})
                          </span>
                        </span>
                      )}

                      {isExpiring && expInfo.normalizedDateKey && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("inventory.expiresInDaysBadge", {
                              days,
                              dayWord,
                            })}
                          </span>
                          <span className="font-medium tabular-nums">
                            ({formatExpirationDateDisplay(expInfo.normalizedDateKey, language)})
                          </span>
                        </span>
                      )}

                      {isOk && expInfo.normalizedDateKey && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("inventory.validUntilLabel", {
                              date: formatExpirationDateDisplay(
                                expInfo.normalizedDateKey,
                                language
                              ),
                            })}
                          </span>
                        </span>
                      )}

                      {expInfo.status === "none" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[11px] font-medium">
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span>{t("inventory.noExpiryLabel")}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Edit & Delete actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItem(item);
                        setIsFormOpen(true);
                      }}
                      title={t("common.edit")}
                      aria-label={t("common.edit")}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteItem(item)}
                      title={t("common.delete")}
                      aria-label={t("common.delete")}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Notes / Source tag */}
                {(item.notes || item.sourceMerchant) && (
                  <div className="space-y-1 text-xs">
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

                {/* Bottom row: One-handed Quantity Stepper */}
                <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t("inventory.quantityFieldLabel")}
                  </span>

                  <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-950/60 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => handleStepQuantity(item, -1)}
                      disabled={item.quantity <= 0}
                      aria-label={t("inventory.decreaseQtyAria")}
                      className="w-9 h-9 rounded-lg flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <span className="min-w-[68px] text-center font-extrabold text-sm text-slate-900 dark:text-white tabular-nums px-1.5">
                      {item.quantity} {unitLabel}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleStepQuantity(item, 1)}
                      aria-label={t("inventory.increaseQtyAria")}
                      className="w-9 h-9 rounded-lg flex items-center justify-center bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <InventoryItemFormModal
        isOpen={isFormOpen}
        editingItem={editingItem}
        onClose={() => {
          setIsFormOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveForm}
      />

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
    </div>
  );
};
