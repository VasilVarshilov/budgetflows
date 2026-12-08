import React, { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Pencil,
  CheckCircle2,
  Clock,
  Repeat,
  Store,
  StickyNote,
  Receipt,
  Target,
  ShieldCheck,
  Wallet,
  ShoppingBag,
} from "lucide-react";
import type {
  ExpenseItem,
  IncomeItem,
  MonthlyRecord,
  SavingsAllocationEntry,
} from "@/types";
import type { AiChatOpenRecordTarget } from "./AiChatSection";
import { useI18n } from "@/i18n";
import {
  formatLocalizedDate,
  formatLocalizedMonthYear,
  translateBudgetName,
  translateCategoryName,
  translateGoalName,
} from "@/i18n/helpers";
import {
  AVAILABLE_ICONS_MAP,
  getCategoryBadgeClasses,
  resolveCategoryDisplayIcon,
} from "@/utils/categoryStorage";
import { loadBudgets } from "@/utils/budgetStorage";
import { parseLocalDateKey, resolveRecordDateKey } from "@/utils/calendarEngine";
import { isRecordCompleted } from "@/utils/expenseStatus";
import { formatRepeatLabel } from "@/utils/recurrenceEngine";
import {
  formatSignedCurrency,
  isDiscountReceiptItem,
  isTipReceiptItem,
  parseExpenseNote,
} from "@/utils/expenseFormatter";
import { cleanReceiptDiscountLabel } from "@shared/receiptOcrGemini";
import {
  getTransactionAllocations,
  loadSavingsGoals,
} from "@/utils/savingsGoalsStorage";
import { LocationCard } from "@/components/common/LocationCard";

export interface AiChatTransactionDetailsModalProps {
  target: AiChatOpenRecordTarget | null;
  monthlyData: Record<string, MonthlyRecord>;
  globalSavings: IncomeItem[];
  onClose: () => void;
  onEdit?: (target: AiChatOpenRecordTarget) => void;
}

interface ResolvedModalRecord {
  target: AiChatOpenRecordTarget;
  kind: "fixed" | "additional" | "income" | "savings";
  monthKey: string;
  item: ExpenseItem | IncomeItem;
}

export const AiChatTransactionDetailsModal: React.FC<
  AiChatTransactionDetailsModalProps
> = ({ target, monthlyData, globalSavings, onClose, onEdit }) => {
  const { t, language } = useI18n();

  const resolved = useMemo<ResolvedModalRecord | null>(() => {
    if (!target) return null;

    if (target.kind === "savings") {
      const match = (globalSavings || []).find((s) => s.id === target.id);
      if (!match) return null;
      return {
        target,
        kind: "savings",
        monthKey: target.monthKey || "",
        item: match,
      };
    }

    if (target.kind === "income") {
      if (target.monthKey && monthlyData[target.monthKey]) {
        const direct = (monthlyData[target.monthKey].incomes || []).find(
          (i) => i.id === target.id
        );
        if (direct) {
          return {
            target,
            kind: "income",
            monthKey: target.monthKey,
            item: direct,
          };
        }
      }
      for (const [mKey, rec] of Object.entries(monthlyData || {})) {
        const found = (rec?.incomes || []).find((i) => i.id === target.id);
        if (found) {
          return {
            target: { ...target, monthKey: mKey },
            kind: "income",
            monthKey: mKey,
            item: found,
          };
        }
      }
      return null;
    }

    if (target.monthKey && monthlyData[target.monthKey]) {
      const exp = monthlyData[target.monthKey].expenses;
      if (target.kind === "fixed") {
        const fixed = (exp?.fixed_expenses || []).find((e) => e.id === target.id);
        if (fixed) {
          return {
            target,
            kind: "fixed",
            monthKey: target.monthKey,
            item: fixed,
          };
        }
      } else {
        const add = (exp?.additional_expenses || []).find(
          (e) => e.id === target.id
        );
        if (add) {
          return {
            target,
            kind: "additional",
            monthKey: target.monthKey,
            item: add,
          };
        }
      }
    }

    for (const [mKey, rec] of Object.entries(monthlyData || {})) {
      const exp = rec?.expenses;
      if (!exp) continue;
      const fixed = (exp.fixed_expenses || []).find((e) => e.id === target.id);
      if (fixed) {
        return {
          target: { ...target, kind: "fixed", monthKey: mKey },
          kind: "fixed",
          monthKey: mKey,
          item: fixed,
        };
      }
      const add = (exp.additional_expenses || []).find(
        (e) => e.id === target.id
      );
      if (add) {
        return {
          target: { ...target, kind: "additional", monthKey: mKey },
          kind: "additional",
          monthKey: mKey,
          item: add,
        };
      }
    }

    return null;
  }, [target, monthlyData, globalSavings]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [target, onClose]);

  const budgets = useMemo(() => {
    if (!resolved || (resolved.kind !== "fixed" && resolved.kind !== "additional")) {
      return [];
    }
    return loadBudgets().categoryBudgets;
  }, [resolved]);

  const savingsGoals = useMemo(() => {
    if (!resolved || resolved.kind !== "savings") return [];
    return loadSavingsGoals();
  }, [resolved]);

  if (!target || !resolved || typeof document === "undefined") {
    return null;
  }

  const { item, kind, monthKey } = resolved;
  const isExpense = kind === "fixed" || kind === "additional";
  const isIncome = kind === "income";
  const isSavings = kind === "savings";

  const iconKey =
    resolveCategoryDisplayIcon(item.categoryIcon, item.categoryName) ||
    "ShoppingBag";
  const IconComp = AVAILABLE_ICONS_MAP[iconKey] || ShoppingBag;
  const badgeClasses = getCategoryBadgeClasses(
    item.categoryColor ||
      (isIncome
        ? "bg-emerald-100 text-emerald-600"
        : isSavings
        ? "bg-indigo-100 text-indigo-600"
        : "bg-slate-100 text-slate-600")
  );

  const localizedCategory = translateCategoryName(item.categoryName, language);

  const resolvedDateKey = monthKey
    ? resolveRecordDateKey(item, monthKey)
    : undefined;
  const formattedDate = resolvedDateKey
    ? formatLocalizedDate(parseLocalDateKey(resolvedDateKey), language)
    : formatLocalizedDate(item.date, language);

  const isCompleted = isSavings ? true : isRecordCompleted(item);

  const hasRepeat = Boolean(
    (item.repeat && item.repeat !== "never") ||
      item.isRecurring ||
      kind === "fixed" ||
      item.isFixedItem
  );
  const repeatText =
    item.repeat && item.repeat !== "never"
      ? formatRepeatLabel(item.repeat, item)
      : kind === "fixed" || item.isFixedItem || item.isRecurring
      ? t("expenses.recurringBadge")
      : "";

  const parsedReceipt = isExpense
    ? parseExpenseNote(item.note, item.merchantName, item.receiptItems)
    : null;
  const hasReceiptItems = Boolean(
    parsedReceipt && parsedReceipt.items && parsedReceipt.items.length > 0
  );

  const localizedBudgetLabel = (() => {
    if (!isExpense || !item.budgetCategoryId || item.budgetCategoryId === "none") {
      return "";
    }
    const matched = budgets.find((b) => b.id === item.budgetCategoryId);
    const rawName =
      matched?.categoryName || item.budgetCategoryName || item.budgetCategoryId;
    return rawName ? translateBudgetName(rawName, language) : "";
  })();

  const savingsTx = isSavings ? (item as IncomeItem) : null;
  const savingsBreakdown = savingsTx
    ? getTransactionAllocations(savingsTx, savingsGoals)
    : [];

  const resolveAllocationLabel = (
    entry: Pick<SavingsAllocationEntry, "targetType" | "goalId" | "label">
  ): string => {
    if (entry.targetType === "unallocated") {
      return t("savings.goalJarNoneOption");
    }
    if (entry.targetType === "emergency") {
      return t("savings.emergencyFundTitle");
    }
    const matched = entry.goalId
      ? savingsGoals.find((g) => g.id === entry.goalId)
      : undefined;
    if (matched) {
      return translateGoalName(
        matched.name,
        Boolean(matched.isEmergencyFund),
        language
      );
    }
    return translateGoalName(entry.label, false, language);
  };

  const amountText = (() => {
    const val = Number(item.amount) || 0;
    if (isIncome) return `+€${val.toFixed(2)}`;
    if (isSavings) {
      return `${savingsTx?.type === "expense" ? "-" : "+"}€${val.toFixed(2)}`;
    }
    return `€${val.toFixed(2)}`;
  })();

  const amountColorClass = (() => {
    if (isIncome) {
      return isCompleted
        ? "text-emerald-600 dark:text-emerald-400"
        : "text-amber-700 dark:text-amber-300";
    }
    if (isSavings) {
      return savingsTx?.type === "expense"
        ? "text-red-500 dark:text-red-400"
        : "text-emerald-600 dark:text-emerald-400";
    }
    return isCompleted
      ? "text-slate-900 dark:text-white"
      : "text-amber-700 dark:text-amber-300";
  })();

  const typeBadgeLabel = isSavings
    ? t("nav.savings")
    : isIncome
    ? t("calendar.incomeLabel")
    : t("calendar.expenseLabel");

  const plainNote = isExpense ? parsedReceipt?.plainNote : item.note;

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 dark:bg-black/75 backdrop-blur-xs sheet-backdrop-safe animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-chat-tx-details-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col sheet-panel-safe sm:max-h-[90dvh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Sticky Modal Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <h3
              id="ai-chat-tx-details-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              {t("savings.txAlloc.detailsModalTitle")}
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 shrink-0">
              {typeBadgeLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={t("common.close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Read-Only Content */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
          {/* Primary Summary Card */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/75 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${badgeClasses}`}
                >
                  <IconComp className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900 dark:text-white text-base break-words">
                    {localizedCategory}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {!isSavings && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                          isCompleted
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                            : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 shrink-0" />
                        )}
                        <span>
                          {isCompleted
                            ? t("calendar.statusCompleted")
                            : isIncome
                            ? t("income.plannedBadge")
                            : t("expenses.plannedBadge")}
                        </span>
                      </span>
                    )}

                    {localizedBudgetLabel && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 max-w-full">
                        <Target className="w-3 h-3 shrink-0" />
                        <span className="truncate">{localizedBudgetLabel}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <span
                className={`text-lg sm:text-xl font-extrabold tabular-nums shrink-0 ${amountColorClass}`}
              >
                {amountText}
              </span>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">
                  {t("common.date")}
                </span>
                <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {formattedDate}
                </span>
              </div>

              {monthKey && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">
                    {t("common.month")}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {formatLocalizedMonthYear(monthKey, language)}
                  </span>
                </div>
              )}

              {hasRepeat && repeatText && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 dark:text-slate-400 block">
                    {t("recurrence.repeatLabel")}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 mt-0.5">
                    <Repeat className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>{repeatText}</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Merchant Badge (Expenses) */}
          {isExpense && parsedReceipt?.merchantName && (
            <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 max-w-full">
              <Store className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="truncate uppercase tracking-wide">
                {parsedReceipt.merchantName}
              </span>
            </div>
          )}

          {/* Note Section */}
          {plainNote && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 shrink-0" />
                <span>{t("expenses.noteLabel")}</span>
              </span>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line break-words leading-relaxed">
                {plainNote}
              </p>
            </div>
          )}

          {/* Receipt Items Breakdown (Expenses) */}
          {isExpense && hasReceiptItems && parsedReceipt && (
            <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span>
                    {t("expenses.itemsHeaderCount", {
                      count: parsedReceipt.items.length,
                    })}
                  </span>
                </span>
              </div>
              <ul className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-xs">
                {parsedReceipt.items.map((rItem, idx) => {
                  const curSym = parsedReceipt.currencySymbol || "€";
                  const fmtItemPrice = (val: number) =>
                    formatSignedCurrency(val, curSym);
                  const netPrice = rItem.finalPrice ?? rItem.price;
                  const isNegDiscount = isDiscountReceiptItem(rItem);
                  const isTip = isTipReceiptItem(rItem);
                  const hasDisc = Boolean(
                    rItem.discount &&
                      rItem.discount > 0 &&
                      rItem.originalPrice !== undefined
                  );
                  return (
                    <li
                      key={idx}
                      className="flex items-start justify-between gap-3 text-slate-700 dark:text-slate-200 py-2 first:pt-0.5 last:pb-0.5"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block break-words leading-snug">
                          {isNegDiscount ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">
                              <span aria-hidden="true">🏷</span>
                              <span>
                                {rItem.quantity && rItem.quantity > 1
                                  ? `${rItem.quantity} x ${cleanReceiptDiscountLabel(rItem.name)}`
                                  : cleanReceiptDiscountLabel(rItem.name)}
                              </span>
                            </span>
                          ) : isTip ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-semibold">
                              <span aria-hidden="true">💰</span>
                              <span>{rItem.name}</span>
                            </span>
                          ) : (
                            <>
                              •{" "}
                              {rItem.quantity && rItem.quantity >= 1
                                ? `${rItem.quantity} x `
                                : ""}
                              {rItem.name}
                            </>
                          )}
                        </span>
                        {hasDisc &&
                          rItem.originalPrice !== undefined &&
                          rItem.discount !== undefined && (
                            <div className="mt-0.5 pl-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                              <span className="text-slate-400 dark:text-slate-500 line-through">
                                {fmtItemPrice(rItem.originalPrice)}
                              </span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                -{fmtItemPrice(rItem.discount)}{" "}
                                {rItem.discountLabel
                                  ? cleanReceiptDiscountLabel(rItem.discountLabel)
                                  : t("ocr.discountWord")}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300 font-medium">
                                {t("ocr.finalItemPrice", {
                                  price: fmtItemPrice(netPrice),
                                })}
                              </span>
                            </div>
                          )}
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        {hasDisc && rItem.originalPrice !== undefined && (
                          <span className="block text-[10px] text-slate-400 dark:text-slate-500 line-through leading-none mb-0.5">
                            {fmtItemPrice(rItem.originalPrice)}
                          </span>
                        )}
                        <span
                          className={`font-semibold ${
                            isNegDiscount
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-900 dark:text-slate-100"
                          }`}
                        >
                          {fmtItemPrice(netPrice)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Savings Allocation Breakdown */}
          {isSavings && savingsTx && (
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                {t("savings.txAlloc.breakdownSection")}
              </span>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                {savingsBreakdown.map((entry) => {
                  const isEmergency = entry.targetType === "emergency";
                  const isUnalloc = entry.targetType === "unallocated";
                  return (
                    <div
                      key={entry.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isEmergency
                              ? "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                              : isUnalloc
                              ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {isEmergency ? (
                            <ShieldCheck className="w-4 h-4" />
                          ) : isUnalloc ? (
                            <Wallet className="w-4 h-4" />
                          ) : (
                            <Target className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 leading-snug">
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            €{entry.amount.toFixed(2)}
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 mx-1.5">
                            →
                          </span>
                          <span className="font-medium text-slate-800 dark:text-slate-200 break-words">
                            {resolveAllocationLabel(entry)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-sm">
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    {t("savings.txAlloc.totalLabel")}
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                    €{Number(savingsTx.amount).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Attached Physical Location */}
          {(item.location?.placeName || item.location?.address) && (
            <LocationCard location={item.location} showHeading compact />
          )}
        </div>

        {/* Footer: Optional Edit & Close */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-white dark:bg-slate-900">
          {onEdit && (
            <button
              type="button"
              onClick={() => {
                const editTarget: AiChatOpenRecordTarget = {
                  ...resolved.target,
                  mode: "edit",
                };
                onClose();
                onEdit(editTarget);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>
                {isSavings
                  ? t("savings.txAlloc.editAllocationsBtn")
                  : t("common.edit")}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
