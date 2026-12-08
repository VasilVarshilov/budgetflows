import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import { MonthlyRecord } from "@/types";
import {
  CategoryTrendItem,
  CategoryTrendPeriod,
  computeCategoryTrends,
} from "@/utils/categoryTrends";
import {
  AVAILABLE_ICONS_MAP,
  getCategoryBadgeClasses,
} from "@/utils/categoryStorage";
import {
  formatShortMonthIndex,
  translateCategoryName,
  useI18n,
  type SupportedLanguage,
} from "@/i18n";

interface CategoryTrendsSectionProps {
  monthlyData: Record<string, MonthlyRecord>;
  categoriesRevision?: number;
}

const INTERACTIVE_DRAG_EXCLUDE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="switch"], [data-no-drag="true"]';

const PERIOD_OPTIONS: CategoryTrendPeriod[] = ["3m", "6m", "12m", "all"];

interface MiniChartProps {
  item: CategoryTrendItem;
  language: SupportedLanguage;
}

const CategoryTrendMiniChart: React.FC<MiniChartProps> = ({ item, language }) => {
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  useEffect(() => {
    setFocusedIdx(null);
  }, [item.categoryName, item.points.length]);

  const points = item.points;
  const maxAmount = Math.max(...points.map((p) => p.amount), 1);
  const count = points.length;
  const activeIdx =
    focusedIdx !== null && focusedIdx >= 0 && focusedIdx < count
      ? focusedIdx
      : count - 1;
  const activePoint = points[activeIdx];
  const firstPoint = points[0];
  const lastPoint = points[count - 1];
  const hasMultipleYears =
    new Set(points.map((p) => p.year)).size > 1;

  const polylinePoints = points
    .map((p, idx) => {
      const x = ((idx + 0.5) / count) * 1000;
      const ratio = maxAmount > 0 ? p.amount / maxAmount : 0;
      const y = 88 - ratio * 72;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const areaPoints = `0,96 ${polylinePoints} 1000,96`;

  const formatMonthShort = (idx: number, year: number) => {
    const m = formatShortMonthIndex(idx, language);
    return hasMultipleYears ? `${m} '${String(year).slice(-2)}` : m;
  };

  const rangeLabel =
    firstPoint && lastPoint
      ? `${formatMonthShort(firstPoint.monthIndex, firstPoint.year)} – ${formatMonthShort(
          lastPoint.monthIndex,
          lastPoint.year
        )}`
      : "";

  return (
    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5" data-no-drag="true">
      {/* Compact 1-line Range & Interactive Point Readout */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        <span className="truncate">{rangeLabel}</span>
        {activePoint && (
          <span className="shrink-0">
            {formatMonthShort(activePoint.monthIndex, activePoint.year)}:{" "}
            <strong className="font-semibold text-slate-900 dark:text-white">
              €{activePoint.amount.toFixed(2)}
            </strong>
          </span>
        )}
      </div>

      {/* Compact Secondary Sparkline + Slim Mini-Bars */}
      <div className="relative h-9 sm:h-10 w-full select-none">
        <svg
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <polygon
            points={areaPoints}
            fill={item.color}
            fillOpacity={0.08}
          />
          <polyline
            fill="none"
            stroke={item.color}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            points={polylinePoints}
          />
        </svg>

        <div className="relative z-10 h-full flex items-end gap-1">
          {points.map((p, idx) => {
            const ratio = maxAmount > 0 ? p.amount / maxAmount : 0;
            const heightPct = p.amount > 0 ? Math.max(14, Math.round(ratio * 78)) : 6;
            const isHighlighted = idx === activeIdx;
            const dotBottomPct = 12 + ratio * 72;

            return (
              <button
                key={p.monthKey}
                type="button"
                onClick={() => setFocusedIdx(idx)}
                onMouseEnter={() => setFocusedIdx(idx)}
                onFocus={() => setFocusedIdx(idx)}
                aria-label={`${formatMonthShort(p.monthIndex, p.year)}: €${p.amount.toFixed(2)}`}
                className="relative flex-1 h-full flex items-end justify-center cursor-pointer focus-visible:outline-none"
              >
                <span
                  className="w-full max-w-[16px] sm:max-w-[20px] rounded-t-xs transition-opacity duration-150"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: item.color,
                    opacity: isHighlighted ? 0.5 : 0.18,
                  }}
                />
                {isHighlighted && (
                  <span
                    aria-hidden="true"
                    className="absolute w-1.5 h-1.5 rounded-full border border-white dark:border-[#16181d]"
                    style={{
                      bottom: `calc(${dotBottomPct}% - 3px)`,
                      backgroundColor: item.color,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const CategoryTrendsSection: React.FC<CategoryTrendsSectionProps> = ({
  monthlyData,
  categoriesRevision = 0,
}) => {
  const { t, language } = useI18n();
  const [period, setPeriod] = useState<CategoryTrendPeriod>("6m");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDraggingMouse, setIsDraggingMouse] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const trendsResult = useMemo(
    () => computeCategoryTrends(monthlyData, period),
    [monthlyData, period, categoriesRevision]
  );

  const items = trendsResult.categories;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Clamp active index when period filter changes or categories list shrinks
  useEffect(() => {
    setActiveIndex(0);
    if (trackRef.current) {
      trackRef.current.scrollLeft = 0;
    }
  }, [period]);

  useEffect(() => {
    if (items.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0);
    } else if (activeIndex >= items.length) {
      setActiveIndex(items.length - 1);
    }
  }, [items.length, activeIndex]);

  const programmaticTargetRef = useRef<number | null>(null);
  const scrollSyncTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startIndex: number;
    hasDragged: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startIndex: 0,
    hasDragged: false,
  });

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  const scrollToIndex = useCallback(
    (targetIdx: number, behavior: ScrollBehavior = "smooth") => {
      const track = trackRef.current;
      if (!track || itemsRef.current.length === 0) return;
      const clamped = Math.max(0, Math.min(itemsRef.current.length - 1, targetIdx));
      const width = track.clientWidth;
      if (width <= 0) return;

      if (clamped !== activeIndexRef.current) {
        setActiveIndex(clamped);
      }

      const resolvedBehavior: ScrollBehavior = prefersReducedMotion()
        ? "auto"
        : behavior;
      programmaticTargetRef.current =
        resolvedBehavior === "smooth" ? clamped : null;

      track.scrollTo({
        left: clamped * width,
        behavior: resolvedBehavior,
      });

      if (resolvedBehavior === "smooth") {
        window.setTimeout(() => {
          if (programmaticTargetRef.current === clamped) {
            programmaticTargetRef.current = null;
          }
        }, 480);
      }
    },
    []
  );

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const width = track.clientWidth;
    if (width > 0 && !dragStateRef.current.active) {
      const expectedLeft = activeIndex * width;
      if (
        Math.abs(track.scrollLeft - expectedLeft) > 2 &&
        programmaticTargetRef.current === null
      ) {
        track.scrollLeft = expectedLeft;
      }
    }
  }, [activeIndex, items.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!trackRef.current || dragStateRef.current.active) return;
      const w = trackRef.current.clientWidth;
      if (w > 0) {
        trackRef.current.scrollLeft = activeIndexRef.current * w;
      }
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [trendsResult.hasEnoughHistory, items.length]);

  const handleTrackScroll = useCallback(() => {
    if (dragStateRef.current.active) return;
    const track = trackRef.current;
    if (!track || itemsRef.current.length === 0) return;
    const width = track.clientWidth;
    if (width <= 0) return;

    const currentIdx = Math.max(
      0,
      Math.min(itemsRef.current.length - 1, Math.round(track.scrollLeft / width))
    );

    if (programmaticTargetRef.current !== null) {
      if (currentIdx === programmaticTargetRef.current) {
        programmaticTargetRef.current = null;
      }
      return;
    }

    if (scrollSyncTimerRef.current !== null) {
      window.clearTimeout(scrollSyncTimerRef.current);
    }

    if (currentIdx !== activeIndexRef.current) {
      setActiveIndex(currentIdx);
    }

    scrollSyncTimerRef.current = window.setTimeout(() => {
      if (!trackRef.current || dragStateRef.current.active) return;
      const w = trackRef.current.clientWidth;
      if (w <= 0) return;
      const settledIdx = Math.max(
        0,
        Math.min(
          itemsRef.current.length - 1,
          Math.round(trackRef.current.scrollLeft / w)
        )
      );
      if (settledIdx !== activeIndexRef.current) {
        setActiveIndex(settledIdx);
      }
    }, 90);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || items.length <= 1) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(INTERACTIVE_DRAG_EXCLUDE_SELECTOR)) {
      return;
    }
    const track = trackRef.current;
    if (!track) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: track.scrollLeft,
      startIndex: activeIndexRef.current,
      hasDragged: false,
    };
    programmaticTargetRef.current = null;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const track = trackRef.current;
    if (!track) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (!drag.hasDragged) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.active = false;
        return;
      }
      drag.hasDragged = true;
      setIsDraggingMouse(true);
      track.style.scrollSnapType = "none";
      try {
        track.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    e.preventDefault();
    track.scrollLeft = drag.startScrollLeft - dx;
  };

  const finishMouseDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const track = trackRef.current;
    const dx = e.clientX - drag.startX;
    const wasDragged = drag.hasDragged;
    const startIdx = drag.startIndex;

    drag.active = false;
    drag.pointerId = null;
    drag.hasDragged = false;
    setIsDraggingMouse(false);

    if (track) {
      track.style.scrollSnapType = "x mandatory";
      try {
        if (track.hasPointerCapture(e.pointerId)) {
          track.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }

      if (wasDragged) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);

        const w = Math.max(1, track.clientWidth);
        const flickThreshold = Math.min(90, w * 0.14);
        let nextIdx = Math.round(track.scrollLeft / w);
        if (dx < -flickThreshold) {
          nextIdx = Math.min(itemsRef.current.length - 1, startIdx + 1);
        } else if (dx > flickThreshold) {
          nextIdx = Math.max(0, startIdx - 1);
        }
        scrollToIndex(nextIdx, "smooth");
      }
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleCarouselKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) {
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (activeIndex > 0) scrollToIndex(activeIndex - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (activeIndex < items.length - 1) scrollToIndex(activeIndex + 1);
    }
  };

  const getPeriodLabel = (opt: CategoryTrendPeriod, short = false) => {
    switch (opt) {
      case "3m":
        return short
          ? t("dashboard.categoryTrends.period3mShort")
          : t("dashboard.categoryTrends.period3m");
      case "6m":
        return short
          ? t("dashboard.categoryTrends.period6mShort")
          : t("dashboard.categoryTrends.period6m");
      case "12m":
        return short
          ? t("dashboard.categoryTrends.period12mShort")
          : t("dashboard.categoryTrends.period12m");
      case "all":
      default:
        return short
          ? t("dashboard.categoryTrends.periodAllShort")
          : t("dashboard.categoryTrends.periodAll");
    }
  };

  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex < items.length - 1;
  const prevCategory = canGoPrev ? items[activeIndex - 1] : null;
  const nextCategory = canGoNext ? items[activeIndex + 1] : null;

  return (
    <section className="space-y-3 pt-1">
      {/* Section Header & Period Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-0.5">
        <div className="min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="truncate">{t("dashboard.categoryTrends.sectionTitle")}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t("dashboard.categoryTrends.sectionSubtitle")}
          </p>
        </div>

        {/* Period Filter Selector */}
        <div
          className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 shrink-0"
          role="group"
          aria-label={t("dashboard.periodLabel")}
        >
          {PERIOD_OPTIONS.map((opt) => {
            const selected = period === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setPeriod(opt)}
                aria-pressed={selected}
                className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap text-center ${
                  selected
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <span className="hidden sm:inline">{getPeriodLabel(opt, false)}</span>
                <span className="sm:hidden">{getPeriodLabel(opt, true)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State or Swipe Carousel */}
      {!trendsResult.hasEnoughHistory || items.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-6 text-center space-y-1.5 shadow-2xs">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t("dashboard.categoryTrends.emptyState")}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("dashboard.categoryTrends.emptyHint")}
          </p>
        </div>
      ) : (
        <div
          className="space-y-3 outline-none"
          onKeyDown={handleCarouselKeyDown}
          tabIndex={-1}
          aria-roledescription="carousel"
          aria-label={t("dashboard.categoryTrends.ariaLabel")}
        >
          {/* Horizontal Snap Track */}
          <div className="relative group">
            <div
              ref={trackRef}
              onScroll={handleTrackScroll}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishMouseDrag}
              onPointerCancel={finishMouseDrag}
              onClickCapture={handleClickCapture}
              className={`flex items-start overflow-x-auto snap-x snap-mandatory [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-3xl ${
                items.length > 1
                  ? isDraggingMouse
                    ? "cursor-grabbing select-none"
                    : "cursor-grab"
                  : ""
              }`}
            >
              {items.map((item, idx) => {
                const isActive = idx === activeIndex;
                const displayName = translateCategoryName(
                  item.categoryName,
                  language
                );
                const IconComp =
                  AVAILABLE_ICONS_MAP[item.iconName] || ShoppingBag;

                const pointsCount = item.points.length;
                const currentPoint = pointsCount > 0 ? item.points[pointsCount - 1] : null;
                const previousPoint = pointsCount >= 2 ? item.points[pointsCount - 2] : null;
                const previousAmount = previousPoint?.amount ?? 0;
                const averageAmount = pointsCount > 0 ? item.totalSpent / pointsCount : 0;
                const momDelta =
                  Math.round((item.latestAmount - previousAmount + Number.EPSILON) * 100) /
                  100;

                const currentMonthLabel = currentPoint
                  ? formatShortMonthIndex(currentPoint.monthIndex, language)
                  : "";
                const previousMonthLabel = previousPoint
                  ? formatShortMonthIndex(previousPoint.monthIndex, language)
                  : "";

                const isUp = item.direction === "up";
                const isDown = item.direction === "down";
                const isNew = item.direction === "new";

                const trendToneClass = isUp
                  ? "text-rose-600 dark:text-rose-400"
                  : isDown
                  ? "text-emerald-600 dark:text-emerald-400"
                  : isNew
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-slate-600 dark:text-slate-300";

                const diffIsSavings = momDelta < -0.005;
                const diffIsIncrease = momDelta > 0.005;
                const diffToneClass = diffIsSavings
                  ? "text-emerald-600 dark:text-emerald-400"
                  : diffIsIncrease
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-slate-600 dark:text-slate-300";

                const StatusIcon = isDown
                  ? CheckCircle2
                  : isUp || isNew
                  ? AlertTriangle
                  : ArrowRight;

                const statusLabel = isDown
                  ? t("dashboard.categoryTrends.statusDecreasing")
                  : isUp
                  ? t("dashboard.categoryTrends.statusIncreasing")
                  : isNew
                  ? t("dashboard.categoryTrends.statusNew")
                  : t("dashboard.categoryTrends.statusStable");

                const statusToneClass = isDown
                  ? "text-emerald-700 dark:text-emerald-400"
                  : isUp
                  ? "text-rose-700 dark:text-rose-400"
                  : isNew
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-slate-600 dark:text-slate-300";

                return (
                  <div
                    key={item.categoryName}
                    role="group"
                    aria-roledescription="slide"
                    aria-label={t("dashboard.categoryTrends.slideAria", {
                      index: idx + 1,
                      total: items.length,
                      name: displayName,
                    })}
                    aria-hidden={!isActive}
                    className={`w-full shrink-0 snap-center snap-always ${
                      !isActive ? "max-h-[420px] overflow-hidden" : ""
                    }`}
                  >
                    <div className="rounded-3xl bg-white dark:bg-[#16181d] border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-6 shadow-2xs space-y-3.5">
                      {/* Card Header: Category + Actionable Status */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(
                              item.colorClass
                            )}`}
                          >
                            <IconComp className="w-5 h-5" />
                          </span>
                          <div className="min-w-0">
                            <h4
                              className="font-bold text-slate-900 dark:text-white text-base sm:text-lg leading-tight truncate"
                              title={displayName}
                            >
                              {displayName}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {getPeriodLabel(period, false)} ·{" "}
                              {t("dashboard.categoryTrends.monthsCount", {
                                count: pointsCount,
                              })}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold shrink-0 ${statusToneClass}`}
                        >
                          <StatusIcon className="w-4 h-4 shrink-0" />
                          <span>{statusLabel}</span>
                        </div>
                      </div>

                      {/* Primary Financial Insights Grid (Current, Previous, Trend, Savings/Difference) */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3.5 py-3.5 border-y border-slate-100 dark:border-slate-800/80">
                        {/* Current Month */}
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.currentMonth")}
                            {currentMonthLabel ? ` · ${currentMonthLabel}` : ""}
                          </span>
                          <span className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight block mt-0.5">
                            €{item.latestAmount.toFixed(2)}
                          </span>
                        </div>

                        {/* Previous Month */}
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.previousMonth")}
                            {previousMonthLabel ? ` · ${previousMonthLabel}` : ""}
                          </span>
                          <span className="text-xl sm:text-2xl font-bold text-slate-700 dark:text-slate-200 tabular-nums tracking-tight block mt-0.5">
                            €{previousAmount.toFixed(2)}
                          </span>
                        </div>

                        {/* Trend */}
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.trendTitle")}
                          </span>
                          {isNew || item.percentChange === null ? (
                            <span
                              className={`text-lg sm:text-xl font-extrabold tabular-nums block mt-0.5 ${trendToneClass}`}
                            >
                              {t("dashboard.categoryTrends.newBadge")}
                            </span>
                          ) : (
                            <span
                              className={`text-lg sm:text-xl font-extrabold tabular-nums block mt-0.5 ${trendToneClass}`}
                            >
                              {isUp ? "▲" : isDown ? "▼" : "→"}{" "}
                              {item.percentChange > 0
                                ? `+${item.percentChange}%`
                                : `${item.percentChange}%`}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                            {isNew || item.percentChange === null
                              ? t("dashboard.categoryTrends.newInPeriod")
                              : item.direction === "flat"
                              ? t("dashboard.categoryTrends.noChange")
                              : t("dashboard.categoryTrends.overLastMonths", {
                                  count: item.spanMonths,
                                })}
                          </span>
                        </div>

                        {/* Savings / Difference */}
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.savingsDifference")}
                          </span>
                          <span
                            className={`text-lg sm:text-xl font-extrabold tabular-nums block mt-0.5 ${diffToneClass}`}
                          >
                            {diffIsIncrease ? "+" : ""}€
                            {Math.abs(momDelta).toFixed(2)}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                            {diffIsSavings
                              ? t("dashboard.categoryTrends.savedHint")
                              : diffIsIncrease
                              ? t("dashboard.categoryTrends.increaseHint")
                              : t("dashboard.categoryTrends.sameAsPrevHint")}
                          </span>
                        </div>
                      </div>

                      {/* Secondary Period Summary Metrics (Average & Total For Period) */}
                      <div className="grid grid-cols-2 gap-x-4">
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.average")}
                          </span>
                          <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums block mt-0.5">
                            €{averageAmount.toFixed(2)}
                          </span>
                        </div>

                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                            {t("dashboard.categoryTrends.totalForPeriod")}
                          </span>
                          <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums block mt-0.5">
                            €{item.totalSpent.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Compact Supporting Sparkline & Mini-Bar Visual Aid */}
                      <CategoryTrendMiniChart item={item} language={language} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Swipe Controls: ← Prev Category · Dot Indicators + Counter · Next Category → */}
          <div className="flex items-center justify-between gap-2 sm:gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => canGoPrev && scrollToIndex(activeIndex - 1)}
              disabled={!canGoPrev}
              aria-label={t("dashboard.categoryTrends.prevAria")}
              className="min-h-[44px] min-w-[44px] max-w-[38%] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-2xl bg-white dark:bg-[#16181d] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer shadow-2xs"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              {prevCategory && (
                <span className="text-xs font-semibold truncate hidden min-[420px]:inline">
                  {translateCategoryName(prevCategory.categoryName, language)}
                </span>
              )}
            </button>

            <div className="flex flex-col items-center gap-1 min-w-0">
              <div
                className="flex items-center justify-center gap-1 sm:gap-1.5 flex-wrap"
                role="navigation"
                aria-label={t("dashboard.categoryTrends.indicatorsAria")}
              >
                {items.map((item, idx) => {
                  const isSelected = idx === activeIndex;
                  const label = translateCategoryName(
                    item.categoryName,
                    language
                  );
                  return (
                    <button
                      key={item.categoryName}
                      type="button"
                      onClick={() => scrollToIndex(idx)}
                      aria-label={t("dashboard.categoryTrends.dotAria", {
                        index: idx + 1,
                        name: label,
                      })}
                      aria-current={isSelected ? "page" : undefined}
                      className="min-h-[36px] min-w-[20px] sm:min-w-[24px] flex items-center justify-center cursor-pointer group/dot"
                    >
                      <span
                        className={`block rounded-full transition-all duration-200 ${
                          isSelected
                            ? "w-5 h-2 bg-slate-900 dark:bg-white"
                            : "w-2 h-2 bg-slate-300 dark:bg-slate-600 group-hover/dot:bg-slate-400 dark:group-hover/dot:bg-slate-500"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {activeIndex + 1} / {items.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => canGoNext && scrollToIndex(activeIndex + 1)}
              disabled={!canGoNext}
              aria-label={t("dashboard.categoryTrends.nextAria")}
              className="min-h-[44px] min-w-[44px] max-w-[38%] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-2xl bg-white dark:bg-[#16181d] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer shadow-2xs"
            >
              {nextCategory && (
                <span className="text-xs font-semibold truncate hidden min-[420px]:inline">
                  {translateCategoryName(nextCategory.categoryName, language)}
                </span>
              )}
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
