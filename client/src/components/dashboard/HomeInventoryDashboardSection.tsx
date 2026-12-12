import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Crown,
  Lock,
  Package,
  Plus,
  TrendingDown,
  XCircle,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart as RechartsPieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { ExpenseCategory, HomeInventoryItem } from "@/types";
import {
  HOME_INVENTORY_UPDATED_EVENT,
  getInventoryItemHealth,
  loadHomeInventory,
} from "@/utils/homeInventoryStorage";
import {
  HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
  loadStoredInventoryCategories,
} from "@/utils/categoryStorage";
import { getCategoryColor } from "@/utils/colors";
import { translateCategoryName, useI18n } from "@/i18n";
import { useSubscription } from "@/utils/subscriptionContext";
import { PremiumFeatureDialog } from "@/components/subscription/PremiumFeatureDialog";
import type { InventoryQuickFilter } from "@/components/inventory/HomeInventoryTab";

interface HomeInventoryDashboardSectionProps {
  onOpenInventory?: (filter: InventoryQuickFilter, categoryId?: string) => void;
  onOpenSubscriptionUsage?: () => void;
  resetRevision?: number;
}

interface HealthSegment {
  id: InventoryQuickFilter;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

interface CategoryDistributionRow {
  key: string;
  categoryId?: string;
  rawName: string;
  displayName: string;
  count: number;
  percentage: number;
  color: string;
}

const HEALTH_COLORS = {
  healthy: "#16a34a", // Green
  expiring: "#eab308", // Yellow
  lowStock: "#2563eb", // Blue
  expired: "#dc2626", // Red
} as const;

const CORE_CATEGORY_NAMES = [
  "Храна",
  "Напитки",
  "Почистващи препарати",
  "Лекарства",
  "За домашни любимци",
  "Други",
] as const;

interface HealthTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: HealthSegment }>;
  productWordFor: (count: number) => string;
}

const HealthDonutTooltip: React.FC<HealthTooltipProps> = ({
  active,
  payload,
  productWordFor,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const seg = payload[0].payload;
  const StatusIcon =
    seg.id === "ok"
      ? CheckCircle2
      : seg.id === "expiring"
      ? AlertTriangle
      : seg.id === "low_stock"
      ? TrendingDown
      : XCircle;
  return (
    <div className="bg-slate-900 text-white px-3 py-2 rounded-xl shadow-lg border border-slate-700/80 text-xs max-w-[220px] z-50">
      <div className="flex items-center justify-between gap-3 font-bold">
        <span className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: seg.color }}
          />
          <StatusIcon
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: seg.color }}
            aria-hidden="true"
          />
          <span className="truncate">{seg.label}</span>
        </span>
        <span className="tabular-nums shrink-0">{seg.percentage.toFixed(1)}%</span>
      </div>
      <div className="text-slate-300 font-semibold tabular-nums mt-1">
        {seg.count} {productWordFor(seg.count)}
      </div>
    </div>
  );
};

export const HomeInventoryDashboardSection: React.FC<
  HomeInventoryDashboardSectionProps
> = ({ onOpenInventory, onOpenSubscriptionUsage, resetRevision = 0 }) => {
  const { t, language } = useI18n();
  const { canUseHomeInventory, isEntitlementLoading, entitlementError } = useSubscription();
  const hasInventoryAccess = canUseHomeInventory();
  const showPremiumLock = !hasInventoryAccess && !isEntitlementLoading && !entitlementError;
  const [isPremiumDialogOpen, setIsPremiumDialogOpen] = useState(false);
  const [items, setItems] = useState<HomeInventoryItem[]>(() =>
    loadHomeInventory()
  );
  const [categories, setCategories] = useState<ExpenseCategory[]>(() =>
    loadStoredInventoryCategories()
  );
  const [hoveredHealthId, setHoveredHealthId] =
    useState<InventoryQuickFilter | null>(null);

  const reloadInventory = useCallback(() => {
    setItems(loadHomeInventory());
    setCategories(loadStoredInventoryCategories());
  }, []);

  useEffect(() => {
    reloadInventory();
  }, [reloadInventory, resetRevision]);

  useEffect(() => {
    window.addEventListener(HOME_INVENTORY_UPDATED_EVENT, reloadInventory);
    window.addEventListener(
      HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
      reloadInventory
    );
    window.addEventListener("homebudget:data-restored", reloadInventory);
    window.addEventListener("budgetflows:account-changed", reloadInventory);
    window.addEventListener("storage", reloadInventory);
    return () => {
      window.removeEventListener(HOME_INVENTORY_UPDATED_EVENT, reloadInventory);
      window.removeEventListener(
        HOME_INVENTORY_CATEGORIES_UPDATED_EVENT,
        reloadInventory
      );
      window.removeEventListener("homebudget:data-restored", reloadInventory);
      window.removeEventListener("budgetflows:account-changed", reloadInventory);
      window.removeEventListener("storage", reloadInventory);
    };
  }, [reloadInventory]);

  const productWordFor = useCallback(
    (count: number) =>
      count === 1
        ? t("dashboard.inventoryOverview.productSingular")
        : t("dashboard.inventoryOverview.productPlural"),
    [t]
  );

  const overview = useMemo(() => {
    const now = new Date();
    const totalProducts = items.length;
    let activeProducts = 0;
    let healthyCount = 0;
    let expiringSoonCount = 0;
    let expiringThisWeekCount = 0;
    let lowStockCount = 0;
    let expiredCount = 0;

    const categoriesById = new Map(categories.map((c) => [c.id, c]));
    const categoriesByLowerName = new Map(
      categories.map((c) => [c.name.trim().toLowerCase(), c])
    );

    const categoryBuckets = new Map<
      string,
      {
        key: string;
        categoryId?: string;
        rawName: string;
        colorClass?: string;
        count: number;
      }
    >();

    // Ensure the 6 core inventory categories are represented cleanly
    for (const coreName of CORE_CATEGORY_NAMES) {
      const cat = categoriesByLowerName.get(coreName.toLowerCase());
      const bucketKey = cat ? `cat:${cat.id}` : `name:${coreName.toLowerCase()}`;
      categoryBuckets.set(bucketKey, {
        key: bucketKey,
        categoryId: cat?.id,
        rawName: cat?.name || coreName,
        colorClass: cat?.colorClass,
        count: 0,
      });
    }

    for (const item of items) {
      const health = getInventoryItemHealth(item, now);
      if (item.quantity > 0 && !health.isExpired) {
        activeProducts += 1;
      }
      if (health.isOk) healthyCount += 1;
      if (health.isExpiringSoon) expiringSoonCount += 1;
      if (
        health.expiration.daysRemaining !== null &&
        health.expiration.daysRemaining >= 1 &&
        health.expiration.daysRemaining <= 7
      ) {
        expiringThisWeekCount += 1;
      }
      if (health.isLowStock) lowStockCount += 1;
      if (health.isExpired) expiredCount += 1;

      const byId = item.categoryId ? categoriesById.get(item.categoryId) : undefined;
      const byName = item.categoryName
        ? categoriesByLowerName.get(item.categoryName.trim().toLowerCase())
        : undefined;
      const fallbackOther =
        !item.categoryId && !item.categoryName
          ? categoriesByLowerName.get("други")
          : undefined;
      const matched = byId ?? byName ?? fallbackOther;
      const rawName = matched?.name || item.categoryName?.trim() || "Други";
      const bucketKey = matched
        ? `cat:${matched.id}`
        : `name:${rawName.toLowerCase()}`;

      const existing = categoryBuckets.get(bucketKey);
      if (existing) {
        existing.count += 1;
      } else {
        categoryBuckets.set(bucketKey, {
          key: bucketKey,
          categoryId: matched?.id,
          rawName,
          colorClass: matched?.colorClass,
          count: 1,
        });
      }
    }

    const healthSum =
      healthyCount + expiringSoonCount + lowStockCount + expiredCount;
    const denom = healthSum > 0 ? healthSum : 1;

    const healthSegments: HealthSegment[] = [
      {
        id: "ok",
        label: t("dashboard.inventoryOverview.healthyLabel"),
        count: healthyCount,
        percentage: (healthyCount / denom) * 100,
        color: HEALTH_COLORS.healthy,
      },
      {
        id: "expiring",
        label: t("dashboard.inventoryOverview.expiringSoonLabel"),
        count: expiringSoonCount,
        percentage: (expiringSoonCount / denom) * 100,
        color: HEALTH_COLORS.expiring,
      },
      {
        id: "low_stock",
        label: t("dashboard.inventoryOverview.lowStockLabel"),
        count: lowStockCount,
        percentage: (lowStockCount / denom) * 100,
        color: HEALTH_COLORS.lowStock,
      },
      {
        id: "expired",
        label: t("dashboard.inventoryOverview.expiredLabel"),
        count: expiredCount,
        percentage: (expiredCount / denom) * 100,
        color: HEALTH_COLORS.expired,
      },
    ];

    const categoryRows: CategoryDistributionRow[] = Array.from(
      categoryBuckets.values()
    )
      .map((entry) => {
        const matchedCat = entry.categoryId
          ? categoriesById.get(entry.categoryId)
          : undefined;
        const displayName =
          !matchedCat || !matchedCat.isCustom
            ? translateCategoryName(entry.rawName, language)
            : entry.rawName;
        return {
          key: entry.key,
          categoryId: entry.categoryId,
          rawName: entry.rawName,
          displayName,
          count: entry.count,
          percentage: totalProducts > 0 ? (entry.count / totalProducts) * 100 : 0,
          color: getCategoryColor(entry.rawName, entry.colorClass),
        };
      })
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        const aIsOther = a.rawName === "Други" ? 1 : 0;
        const bIsOther = b.rawName === "Други" ? 1 : 0;
        if (aIsOther !== bIsOther) return aIsOther - bIsOther;
        return a.displayName.localeCompare(b.displayName);
      });

    return {
      totalProducts,
      activeProducts,
      healthyCount,
      expiringSoonCount,
      expiringThisWeekCount,
      lowStockCount,
      expiredCount,
      healthSegments,
      activePieSegments: healthSegments.filter((s) => s.count > 0),
      categoryRows,
      maxCategoryCount: Math.max(...categoryRows.map((r) => r.count), 1),
    };
  }, [items, categories, language, t]);

  const statusCards: Array<{
    id: InventoryQuickFilter;
    title: string;
    description: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
    cardClass: string;
    iconWrapClass: string;
    countClass: string;
  }> = [
    {
      id: "expiring",
      title: t("dashboard.inventoryOverview.cardExpiringTitle"),
      description: t("dashboard.inventoryOverview.cardExpiringDesc"),
      count: overview.expiringSoonCount,
      icon: AlertTriangle,
      cardClass:
        overview.expiringSoonCount > 0
          ? "bg-yellow-50/80 dark:bg-yellow-950/25 border-yellow-300/90 dark:border-yellow-800/70 hover:bg-yellow-50 dark:hover:bg-yellow-950/40"
          : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/70",
      iconWrapClass:
        overview.expiringSoonCount > 0
          ? "bg-yellow-100 dark:bg-yellow-900/50 text-yellow-700 dark:text-yellow-300"
          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",
      countClass:
        overview.expiringSoonCount > 0
          ? "text-yellow-800 dark:text-yellow-300"
          : "text-slate-700 dark:text-slate-200",
    },
    {
      id: "low_stock",
      title: t("dashboard.inventoryOverview.cardLowStockTitle"),
      description: t("dashboard.inventoryOverview.cardLowStockDesc"),
      count: overview.lowStockCount,
      icon: TrendingDown,
      cardClass:
        overview.lowStockCount > 0
          ? "bg-blue-50/80 dark:bg-blue-950/25 border-blue-300/90 dark:border-blue-800/70 hover:bg-blue-50 dark:hover:bg-blue-950/40"
          : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/70",
      iconWrapClass:
        overview.lowStockCount > 0
          ? "bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300"
          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",
      countClass:
        overview.lowStockCount > 0
          ? "text-blue-700 dark:text-blue-300"
          : "text-slate-700 dark:text-slate-200",
    },
    {
      id: "expired",
      title: t("dashboard.inventoryOverview.cardExpiredTitle"),
      description: t("dashboard.inventoryOverview.cardExpiredDesc"),
      count: overview.expiredCount,
      icon: XCircle,
      cardClass:
        overview.expiredCount > 0
          ? "bg-red-50/80 dark:bg-red-950/25 border-red-300/90 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/40"
          : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/70",
      iconWrapClass:
        overview.expiredCount > 0
          ? "bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300"
          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",
      countClass:
        overview.expiredCount > 0
          ? "text-red-700 dark:text-red-300"
          : "text-slate-700 dark:text-slate-200",
    },
  ];

  return (
    <section
      className="space-y-3 pt-1"
      aria-labelledby="home-inventory-overview-heading"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-0.5">
        <div className="min-w-0">
          <h3
            id="home-inventory-overview-heading"
            className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <Package className="w-4 h-4 sm:w-5 sm:h-5 text-teal-600 dark:text-teal-400 shrink-0" />
            <span className="truncate">
              {t("dashboard.inventoryOverview.sectionTitle")}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t("dashboard.inventoryOverview.sectionSubtitle")}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            hasInventoryAccess
              ? onOpenInventory?.("all")
              : showPremiumLock
              ? setIsPremiumDialogOpen(true)
              : undefined
          }
          className="self-start sm:self-auto min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#16181d] hover:bg-slate-50 dark:hover:bg-slate-800 text-teal-700 dark:text-teal-300 font-semibold border border-slate-200 dark:border-slate-800 text-xs inline-flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
        >
          {showPremiumLock && (
            <Lock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
          )}
          <span>{t("dashboard.inventoryOverview.openInventoryBtn")}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {/* Empty State / Premium Gate / Overview Content */}
      {isEntitlementLoading ? (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {t("subscription.loadingEntitlementDesc")}
        </div>
      ) : !hasInventoryAccess ? (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-purple-200/80 dark:border-purple-900/50 p-5 sm:p-6 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200/70 dark:border-purple-800/60 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                  <Crown className="w-3 h-3 shrink-0" />
                  <span>{t("subscription.plans.PREMIUM.name")}</span>
                </span>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {t("subscription.premiumInventoryGate.title")}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t("subscription.premiumInventoryGate.subtitle")}{" "}
                  {t("subscription.premiumInventoryGate.itemHomeInventory")} ·{" "}
                  {t("subscription.premiumInventoryGate.itemInventoryTracking")} ·{" "}
                  {t("subscription.premiumInventoryGate.itemInventoryAnalytics")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsPremiumDialogOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span>{t("subscription.upgradeToPremiumBtn")}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            {[
              {
                label: t("subscription.premiumInventoryGate.itemHomeInventory"),
                icon: Package,
              },
              {
                label: t("subscription.premiumInventoryGate.itemInventoryInsights"),
                icon: Check,
              },
              {
                label: t("subscription.premiumInventoryGate.itemInventoryAnalytics"),
                icon: BarChart3,
              },
            ].map((entry) => {
              const IconComp = entry.icon;
              return (
                <button
                  key={entry.label}
                  type="button"
                  onClick={() => setIsPremiumDialogOpen(true)}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 hover:bg-purple-50/60 dark:hover:bg-purple-950/30 border border-slate-200/80 dark:border-slate-700/70 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <IconComp className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                    <span className="truncate">{entry.label}</span>
                  </span>
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      ) : overview.totalProducts === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-6 sm:p-8 text-center space-y-3 shadow-2xs">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/70 dark:border-teal-800/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mx-auto">
            <Package className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200 max-w-md mx-auto">
            {t("dashboard.inventoryOverview.emptyState")}
          </p>
          <button
            type="button"
            onClick={() => onOpenInventory?.("all")}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t("dashboard.inventoryOverview.emptyCtaBtn")}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Inventory Summary Strip + Quick-Filter Status Cards */}
          <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-5 shadow-2xs space-y-4">
            {/* Compact Inventory Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => onOpenInventory?.("all")}
                className="text-left min-w-0 rounded-xl p-1.5 -m-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                  {t("dashboard.inventoryOverview.summaryTotalLabel")}
                </span>
                <span className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums block mt-0.5 truncate">
                  {t("dashboard.inventoryOverview.summaryTotalValue", {
                    count: overview.totalProducts,
                    unit: productWordFor(overview.totalProducts),
                  })}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenInventory?.("all")}
                className="text-left min-w-0 rounded-xl p-1.5 -m-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                  {t("dashboard.inventoryOverview.summaryActiveLabel")}
                </span>
                <span className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums block mt-0.5 truncate">
                  {t("dashboard.inventoryOverview.summaryActiveValue", {
                    count: overview.activeProducts,
                  })}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenInventory?.("expiring")}
                className="text-left min-w-0 rounded-xl p-1.5 -m-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                  {t("dashboard.inventoryOverview.summaryExpiringWeekLabel")}
                </span>
                <span
                  className={`text-base sm:text-lg font-extrabold tabular-nums block mt-0.5 ${
                    overview.expiringThisWeekCount > 0
                      ? "text-yellow-700 dark:text-yellow-300"
                      : "text-slate-900 dark:text-white"
                  }`}
                >
                  {overview.expiringThisWeekCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenInventory?.("low_stock")}
                className="text-left min-w-0 rounded-xl p-1.5 -m-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                  {t("dashboard.inventoryOverview.summaryLowStockLabel")}
                </span>
                <span
                  className={`text-base sm:text-lg font-extrabold tabular-nums block mt-0.5 ${
                    overview.lowStockCount > 0
                      ? "text-blue-700 dark:text-blue-300"
                      : "text-slate-900 dark:text-white"
                  }`}
                >
                  {overview.lowStockCount}
                </span>
              </button>
            </div>

            {/* 3 Tappable Quick-Filter Status Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {statusCards.map((card) => {
                const IconComp = card.icon;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onOpenInventory?.(card.id)}
                    aria-label={`${card.title}: ${card.count} ${productWordFor(
                      card.count
                    )} — ${t("dashboard.inventoryOverview.tapToFilterHint")}`}
                    className={`w-full min-h-[76px] p-3.5 rounded-2xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${card.cardClass}`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.iconWrapClass}`}
                      >
                        <IconComp className="w-5 h-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {card.title}
                        </div>
                        <div
                          className={`text-base sm:text-lg font-extrabold tabular-nums leading-tight mt-0.5 ${card.countClass}`}
                        >
                          {card.count} {productWordFor(card.count)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {card.description}
                        </div>
                      </div>
                    </div>
                    <ChevronRight
                      className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Insights: Health Donut Chart + Categories Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4">
            {/* Chart 1: Inventory Health Overview (Donut Chart) */}
            <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-3 min-w-0">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {t("dashboard.inventoryOverview.healthChartTitle")}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {t("dashboard.inventoryOverview.healthChartSubtitle")}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                {/* Donut Graphic */}
                <div className="relative w-44 h-44 sm:w-48 sm:h-48 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <RechartsPieChart>
                      <Pie
                        data={overview.activePieSegments}
                        cx="50%"
                        cy="50%"
                        startAngle={90}
                        endAngle={-270}
                        innerRadius={52}
                        outerRadius={76}
                        paddingAngle={
                          overview.activePieSegments.length > 1 ? 3 : 0
                        }
                        dataKey="count"
                        stroke="none"
                        isAnimationActive={false}
                        onClick={(entry: HealthSegment) => {
                          if (entry?.id) {
                            onOpenInventory?.(entry.id);
                          }
                        }}
                      >
                        {overview.activePieSegments.map((seg) => {
                          const isDimmed =
                            hoveredHealthId !== null &&
                            hoveredHealthId !== seg.id;
                          return (
                            <Cell
                              key={seg.id}
                              fill={seg.color}
                              fillOpacity={isDimmed ? 0.35 : 1}
                              className="cursor-pointer outline-none"
                              onMouseEnter={() => setHoveredHealthId(seg.id)}
                              onMouseLeave={() => setHoveredHealthId(null)}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip
                        content={
                          <HealthDonutTooltip productWordFor={productWordFor} />
                        }
                      />
                    </RechartsPieChart>
                  </ResponsiveContainer>

                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-2 text-center">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t("dashboard.inventoryOverview.centerTotalLabel")}
                    </span>
                    <span className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
                      {overview.totalProducts}
                    </span>
                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {productWordFor(overview.totalProducts)}
                    </span>
                  </div>
                </div>

                {/* Interactive Status Breakdown Legend */}
                <div className="w-full flex-1 space-y-1.5 min-w-0">
                  {overview.healthSegments.map((seg) => {
                    const isHighlighted = hoveredHealthId === seg.id;
                    const StatusIcon =
                      seg.id === "ok"
                        ? CheckCircle2
                        : seg.id === "expiring"
                        ? AlertTriangle
                        : seg.id === "low_stock"
                        ? TrendingDown
                        : XCircle;
                    const iconColorClass =
                      seg.id === "ok"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : seg.id === "expiring"
                        ? "text-yellow-600 dark:text-yellow-400"
                        : seg.id === "low_stock"
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-red-600 dark:text-red-400";
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => onOpenInventory?.(seg.id)}
                        onMouseEnter={() => setHoveredHealthId(seg.id)}
                        onMouseLeave={() => setHoveredHealthId(null)}
                        className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          isHighlighted
                            ? "bg-slate-100 dark:bg-slate-800/90"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: seg.color }}
                            aria-hidden="true"
                          />
                          <StatusIcon
                            className={`w-4 h-4 shrink-0 ${iconColorClass}`}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {seg.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 tabular-nums text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {seg.count}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 w-11 text-right font-medium">
                            {seg.percentage.toFixed(0)}%
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Chart 2: Inventory Categories Distribution (Mobile-Friendly Horizontal Bars) */}
            <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-3 min-w-0">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {t("dashboard.inventoryOverview.categoryChartTitle")}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {t("dashboard.inventoryOverview.categoryChartSubtitle")}
                </p>
              </div>

              <div className="space-y-2 max-h-[280px] overflow-y-auto pr-0.5">
                {overview.categoryRows.map((row) => {
                  const fillWidthPct =
                    row.count > 0 && overview.maxCategoryCount > 0
                      ? Math.max(6, (row.count / overview.maxCategoryCount) * 100)
                      : 0;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => onOpenInventory?.("all", row.categoryId)}
                      className="w-full min-h-[42px] px-2 py-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer text-left space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {row.displayName}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {row.count}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 w-10 text-right font-medium">
                            {row.percentage.toFixed(0)}%
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${fillWidthPct}%`,
                            backgroundColor: row.color,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <PremiumFeatureDialog
        isOpen={isPremiumDialogOpen}
        variant="inventory"
        onClose={() => setIsPremiumDialogOpen(false)}
        onUpgradeToPremium={onOpenSubscriptionUsage}
      />
    </section>
  );
};
