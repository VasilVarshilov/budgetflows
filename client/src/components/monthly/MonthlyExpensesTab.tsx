import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Plus,
  Trash2,
  Wallet,
  Phone,
  Wifi,
  Calendar,
  CalendarDays,
  CreditCard,
  Home,
  Droplets,
  Zap,
  Fuel,
  Car,
  Utensils,
  UtensilsCrossed,
  Scissors,
  Film,
  Pill,
  PawPrint,
  Sparkles,
  Shirt,
  Heart,
  Gift,
  GraduationCap,
  Bus,
  ShoppingBag,
  CircleHelp,
  RefreshCw,
  Repeat,
  Shield,
  Pencil,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Search,
  Camera,
  Upload,
  Store,
  Receipt,
  Target,
  Layers,
  Clock,
  StickyNote,
  ShoppingCart,
  Package,
  Lock,
  Loader2,
} from "lucide-react";
import {
  ExpenseCategory,
  ExpenseItem,
  MonthlyRecord,
  BudgetConfig,
  RepeatFrequency,
  OpenRecordTarget,
  TransactionLocation,
  ReceiptItemDetail,
  ShoppingChecklistItem,
} from "@/types";
import {
  parseExpenseNote,
  formatSignedCurrency,
  isDiscountReceiptItem,
  isTipReceiptItem,
} from "@/utils/expenseFormatter";
import { formatReceiptNotes } from "@/utils/receiptParser";
import { cleanReceiptDiscountLabel } from "@shared/receiptOcrGemini";
import {
  isCompletedExpense,
  isPlannedExpense,
  isRecordCompleted,
  toggleRecordCompletion,
} from "@/utils/expenseStatus";
import { LocationCard } from "@/components/common/LocationCard";
import { LocationPickerField } from "@/components/common/LocationPickerField";
import { ReceiptItemsEditor } from "@/components/monthly/ReceiptItemsEditor";
import { AddFromExpenseToInventoryModal } from "@/components/inventory/AddToInventoryModal";
import { normalizeLocation } from "@/utils/locationUtils";
import {
  buildScheduleFieldsForRepeat,
  extractScheduleDefaultsFromDate,
  formatRepeatLabel,
  getItemRecurrenceSchedule,
  isRepeatingFrequency,
  markRecurrenceDismissed,
  normalizeRepeatValue,
  parseMonthKeyToYearMonth,
  partitionExpensesByRepeat,
  RecurrenceScheduleConfig,
  resolveItemRepeat,
} from "@/utils/recurrenceEngine";
import {
  dateKeyToStableIso,
  getMonthKeyFromDateKey,
  parseLocalDateKey,
  resolveRecordDateKey,
  toLocalDateKey,
} from "@/utils/calendarEngine";
import {
  RecurrenceCompletionRows,
  CompletionSwitch,
} from "@/components/ui/RecurrenceCompletionRows";
import { InputGroup } from "@/components/ui/InputGroup";
import { CategoryPicker } from "@/components/ui/CategoryPicker";
import {
  FieldErrorText,
  FormValidationAlert,
} from "@/components/common/FormValidationFeedback";
import {
  clearFieldError,
  focusFirstInvalidElement,
  FormFieldErrors,
  getFormSummaryError,
  INVALID_FIELD_CLASSES,
  validateNonNegativeAmountField,
  validatePositiveAmountField,
} from "@/utils/formValidation";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { ScanReceiptModal } from "@/components/monthly/ScanReceiptModal";
import { ShoppingChecklistModal } from "@/components/monthly/ShoppingChecklistModal";
import { FeatureGateNotice } from "@/components/subscription/FeatureGateNotice";
import { PremiumFeatureDialog } from "@/components/subscription/PremiumFeatureDialog";
import { TrialUpgradeDialog } from "@/components/subscription/TrialUpgradeDialog";
import { useSubscription } from "@/utils/subscriptionContext";
import type { FeatureAccessCheckResult } from "@/types/subscription";
import { MonthPickerControl } from "@/components/ui/MonthPickerControl";
import {
  AVAILABLE_ICONS_MAP,
  loadStoredCategories,
  getCategoryBadgeClasses,
  resolveCategoryDisplayIcon,
} from "@/utils/categoryStorage";
import {
  loadBudgets,
  findMatchingBudgetCategoryId,
  isExpenseMatchingBudget,
} from "@/utils/budgetStorage";
import {
  ExpenseFilterToolbar,
  ExpenseFiltersState,
  DEFAULT_FILTERS,
} from "@/components/monthly/ExpenseFilterToolbar";
import {
  sanitizeDecimalInput,
  parseDecimalInput,
  compareExpensesChronologically,
  getExpenseCreationTimestamp,
} from "@/utils/formatting";
import {
  isManualElectricityExpense,
  upsertElectricityRecordFromExpense,
  deleteElectricityRecordByExpenseId,
} from "@/utils/electricityStorage";
import {
  useI18n,
  formatLocalizedMonthYear,
  translateCategoryName,
  translateBudgetName,
  formatLocalizedDate,
} from "@/i18n";
import { MONTHS_BG } from "@/utils/comparisonStorage";

// Map за иконките, поддържащ всички налични иконки и AI предложения
const ICON_MAP: Record<string, any> = AVAILABLE_ICONS_MAP;

const PREDEFINED_CATEGORIES: ExpenseCategory[] = [
  {
    id: "water",
    name: "Вода",
    iconName: "Droplets",
    colorClass: "bg-blue-100 text-blue-500",
  },
  {
    id: "electricity",
    name: "Ток",
    iconName: "Zap",
    colorClass: "bg-yellow-100 text-yellow-600",
  },
  {
    id: "fuel",
    name: "Гориво",
    iconName: "Fuel",
    colorClass: "bg-red-100 text-red-500",
  },
  {
    id: "car",
    name: "Кола",
    iconName: "Car",
    colorClass: "bg-zinc-100 text-zinc-600",
  },
  {
    id: "food",
    name: "Храна",
    iconName: "Utensils",
    colorClass: "bg-orange-100 text-orange-500",
  },
  {
    id: "hair",
    name: "Фризьор",
    iconName: "Scissors",
    colorClass: "bg-purple-100 text-purple-500",
  },
  {
    id: "restaurant",
    name: "Ресторант",
    iconName: "UtensilsCrossed",
    colorClass: "bg-yellow-100 text-yellow-600",
  },
  {
    id: "cinema",
    name: "Кино",
    iconName: "Film",
    colorClass: "bg-indigo-100 text-indigo-500",
  },
  {
    id: "pharmacy",
    name: "Аптека",
    iconName: "Pill",
    colorClass: "bg-emerald-100 text-emerald-600",
  },
  {
    id: "pets",
    name: "Домашни любимци",
    iconName: "PawPrint",
    colorClass: "bg-amber-100 text-amber-600",
  },
  {
    id: "cleaning",
    name: "Почистване",
    iconName: "Sparkles",
    colorClass: "bg-cyan-100 text-cyan-500",
  },
  {
    id: "clothes",
    name: "Дрехи",
    iconName: "Shirt",
    colorClass: "bg-pink-100 text-pink-500",
  },
  {
    id: "cosmetics",
    name: "Козметика",
    iconName: "Heart",
    colorClass: "bg-rose-100 text-rose-500",
  },
  {
    id: "gifts",
    name: "Подаръци",
    iconName: "Gift",
    colorClass: "bg-fuchsia-100 text-fuchsia-500",
  },
  {
    id: "education",
    name: "Образование",
    iconName: "GraduationCap",
    colorClass: "bg-blue-100 text-blue-500",
  },
  {
    id: "health",
    name: "Здраве",
    iconName: "Heart",
    colorClass: "bg-red-50 text-red-600",
  },
  {
    id: "transport",
    name: "Транспорт",
    iconName: "Bus",
    colorClass: "bg-slate-100 text-slate-600",
  },
  {
    id: "taxi",
    name: "Такси и услуги",
    iconName: "Receipt",
    colorClass: "bg-yellow-50 text-yellow-600",
  },
  {
    id: "other",
    name: "Други",
    iconName: "ShoppingBag",
    colorClass: "bg-emerald-100 text-emerald-500",
  },
];

// Categories for Fixed Expenses
const FIXED_CATEGORIES: ExpenseCategory[] = [
  {
    id: "credit",
    name: "Кредит",
    iconName: "CreditCard",
    colorClass: "bg-blue-100 text-blue-600",
  },
  {
    id: "phone",
    name: "Телефон",
    iconName: "Phone",
    colorClass: "bg-indigo-100 text-indigo-600",
  },
  {
    id: "internet",
    name: "Интернет",
    iconName: "Wifi",
    colorClass: "bg-cyan-100 text-cyan-600",
  },
  {
    id: "rent",
    name: "Наем",
    iconName: "Home",
    colorClass: "bg-emerald-100 text-emerald-600",
  },
  {
    id: "subscription",
    name: "Абонамент",
    iconName: "RefreshCw",
    colorClass: "bg-purple-100 text-purple-600",
  },
  {
    id: "insurance",
    name: "Застраховка",
    iconName: "Shield",
    colorClass: "bg-red-100 text-red-600",
  },
];

export function buildCleanManualReceiptItems(
  items: ReceiptItemDetail[]
): ReceiptItemDetail[] {
  return items.map((it) => ({
    name: it.name,
    price: it.finalPrice ?? it.price,
    quantity: it.quantity && it.quantity >= 1 ? it.quantity : 1,
    ...(it.isPriceUnset ? { isPriceUnset: true } : {}),
    ...(it.discount && it.discount > 0 && it.originalPrice !== undefined
      ? {
          originalPrice: it.originalPrice,
          discount: it.discount,
          finalPrice: it.finalPrice ?? it.price,
          ...(it.discountLabel ? { discountLabel: it.discountLabel } : {}),
        }
      : {}),
  }));
}

export function buildCombinedExpenseNote(
  plainUserNote: string,
  cleanItems: ReceiptItemDetail[],
  currency = "€"
): string | undefined {
  const pricedManualItems = cleanItems.filter((it) => !it.isPriceUnset);
  const itemsFormattedNote =
    pricedManualItems.length > 0
      ? formatReceiptNotes(pricedManualItems, currency).replace(
          /([$€£])-(\d)/g,
          "-$1$2"
        )
      : "";
  const cleanUserNote = plainUserNote.trim();
  return cleanUserNote
    ? itemsFormattedNote
      ? `${cleanUserNote}\n${itemsFormattedNote}`
      : cleanUserNote
    : itemsFormattedNote || undefined;
}

export function getReceiptItemsSum(items: ReceiptItemDetail[]): number {
  return parseFloat(
    items.reduce((sum, it) => sum + (it.finalPrice ?? it.price), 0).toFixed(2)
  );
}

export function getTipDiscountAdjustmentSum(
  items: ReceiptItemDetail[]
): number {
  return parseFloat(
    items
      .filter((it) => isTipReceiptItem(it) || isDiscountReceiptItem(it))
      .reduce((sum, it) => sum + (it.finalPrice ?? it.price), 0)
      .toFixed(2)
  );
}

export function hasNonAdjustmentItems(items: ReceiptItemDetail[]): boolean {
  return items.some((it) => !isTipReceiptItem(it) && !isDiscountReceiptItem(it));
}

export function hasSameNonAdjustmentItems(
  prevItems: ReceiptItemDetail[],
  nextItems: ReceiptItemDetail[]
): boolean {
  const serialize = (items: ReceiptItemDetail[]) =>
    items
      .filter((it) => !isTipReceiptItem(it) && !isDiscountReceiptItem(it))
      .map((it) => ({
        name: it.name,
        quantity: it.quantity || 1,
        price: it.price,
        finalPrice: it.finalPrice ?? null,
        discount: it.discount ?? null,
        originalPrice: it.originalPrice ?? null,
        isPriceUnset: Boolean(it.isPriceUnset),
      }));
  const a = serialize(prevItems);
  const b = serialize(nextItems);
  if (a.length !== b.length) return false;
  return a.every(
    (item, idx) =>
      item.name === b[idx].name &&
      item.quantity === b[idx].quantity &&
      item.price === b[idx].price &&
      item.finalPrice === b[idx].finalPrice &&
      item.discount === b[idx].discount &&
      item.originalPrice === b[idx].originalPrice &&
      item.isPriceUnset === b[idx].isPriceUnset
  );
}

export function computeNextExpenseAmountAfterItemsChange({
  prevAmountStr,
  prevItems,
  nextItems,
  amountLocked,
  clearWhenEmpty,
}: {
  prevAmountStr: string;
  prevItems: ReceiptItemDetail[];
  nextItems: ReceiptItemDetail[];
  amountLocked: boolean;
  clearWhenEmpty: boolean;
}): { nextAmountStr: string | null; shouldClearError: boolean } {
  if (!amountLocked) {
    if (nextItems.length === 0) {
      return {
        nextAmountStr: clearWhenEmpty ? "" : null,
        shouldClearError: false,
      };
    }
    const itemsSum = getReceiptItemsSum(nextItems);
    const hasPriced = nextItems.some((it) => !it.isPriceUnset);
    if (itemsSum > 0) {
      return {
        nextAmountStr: itemsSum.toFixed(2),
        shouldClearError: true,
      };
    }
    if (hasPriced && itemsSum <= 0) {
      return {
        nextAmountStr: "0.00",
        shouldClearError: true,
      };
    }
    return {
      nextAmountStr: clearWhenEmpty ? "" : null,
      shouldClearError: false,
    };
  }

  if (hasSameNonAdjustmentItems(prevItems, nextItems)) {
    const adjDelta = parseFloat(
      (
        getTipDiscountAdjustmentSum(nextItems) -
        getTipDiscountAdjustmentSum(prevItems)
      ).toFixed(2)
    );
    if (adjDelta !== 0) {
      const parsedBase = parseDecimalInput(prevAmountStr);
      const baseAmount = isNaN(parsedBase) ? 0 : parsedBase;
      const updated = Math.max(0, parseFloat((baseAmount + adjDelta).toFixed(2)));
      return {
        nextAmountStr: updated.toFixed(2),
        shouldClearError: true,
      };
    }
  }

  return { nextAmountStr: null, shouldClearError: false };
}

function doesExpenseAmountMatchItems(
  expenseAmount: number,
  items: ReceiptItemDetail[]
): boolean {
  if (items.length === 0) return false;
  const itemsSum = getReceiptItemsSum(items);
  return itemsSum > 0 && Math.abs(expenseAmount - itemsSum) <= 0.01;
}

interface MonthlyExpensesTabProps {
  currentMonth: string;
  onSaveExpenses: (data: any, targetMonth?: string) => void;
  initialData?: any;
  allMonthlyData?: Record<string, MonthlyRecord>;
  onMonthChange?: (newMonth: string) => void;
  onOpenCalendar?: (dateKey?: string) => void;
  pendingRecordTarget?: OpenRecordTarget | null;
  onConsumeRecordTarget?: () => void;
  onOpenSubscriptionUsage?: () => void;
}

export const MonthlyExpensesTab: React.FC<MonthlyExpensesTabProps> = ({
  currentMonth,
  onSaveExpenses,
  initialData,
  allMonthlyData = {},
  onMonthChange,
  onOpenCalendar,
  pendingRecordTarget,
  onConsumeRecordTarget,
  onOpenSubscriptionUsage,
}) => {
  const { t, language } = useI18n();
  const { checkOcrAuthoritative, canUse, isEntitlementLoading, entitlementError } = useSubscription();
  // Helper to create fixed item (always recurring Monthly by default)
  function createFixedItem(
    name: string,
    amount: number,
    icon: string,
    color: string,
    isRecurring: boolean = true,
    timestampOffset: number = 0,
  ): ExpenseItem {
    const nowMs = Date.now() + timestampOffset;
    const nowIso = new Date(nowMs).toISOString();
    return {
      id: `fix_${nowMs}_${Math.random().toString(36).substring(2, 9)}`,
      categoryId: name.toLowerCase(),
      categoryName: name,
      categoryIcon: icon,
      categoryColor: color,
      amount: amount,
      date: nowIso,
      createdAt: nowIso,
      timestamp: nowMs,
      isRecurring: isRecurring,
      isFixedItem: isRecurring ? true : undefined,
      repeat: isRecurring ? "monthly" : "never",
      completed: true,
      status: "completed",
      completedAt: nowIso,
    };
  }

  function resolveMonthExpensesFromData(sourceData?: any): {
    fixed: ExpenseItem[];
    additional: ExpenseItem[];
  } {
    const savedFixed = sourceData?.expenses?.fixed_expenses;
    const savedAdditionalRaw: ExpenseItem[] = Array.isArray(
      sourceData?.expenses?.additional_expenses
    )
      ? sourceData.expenses.additional_expenses
      : [];

    let rawFixed: ExpenseItem[] = [];

    if (Array.isArray(savedFixed)) {
      if (savedFixed.length > 0 || savedAdditionalRaw.length > 0) {
        rawFixed = savedFixed.map((item) => {
          let amount = item.amount;
          if (item.categoryName === "Кредит" && item.amount === 353.69) {
            amount = 321.32;
          }
          return {
            ...item,
            amount,
          };
        });
      }
    } else if (savedFixed && !Array.isArray(savedFixed)) {
      const legacy: ExpenseItem[] = [];
      if (savedFixed.credit_eur > 0) {
        const creditAmount =
          savedFixed.credit_eur === 353.69
            ? 321.32
            : savedFixed.credit_eur;
        legacy.push(
          createFixedItem(
            "Кредит",
            creditAmount,
            "CreditCard",
            "bg-blue-100 text-blue-600",
            true,
          ),
        );
      }
      if (savedFixed.phone_eur)
        legacy.push(
          createFixedItem(
            "Телефон",
            savedFixed.phone_eur,
            "Phone",
            "bg-indigo-100 text-indigo-600",
            true,
          ),
        );
      if (savedFixed.internet_eur)
        legacy.push(
          createFixedItem(
            "Интернет",
            savedFixed.internet_eur,
            "Wifi",
            "bg-cyan-100 text-cyan-600",
            true,
          ),
        );
      rawFixed = legacy;
    }

    const { fixedExpenses: normalizedFixed, additionalExpenses: normalizedAdditional } =
      partitionExpensesByRepeat(rawFixed, savedAdditionalRaw, undefined, undefined, currentMonth);

    return { fixed: normalizedFixed, additional: normalizedAdditional };
  }

  // Initialize Fixed & Variable Expenses strictly partitioned by Repeat
  const initialPartition = resolveMonthExpensesFromData(initialData);
  const [fixedExpenses, setFixedExpenses] = useState<ExpenseItem[]>(
    () => initialPartition.fixed,
  );
  const [expenses, setExpenses] = useState<ExpenseItem[]>(
    () => initialPartition.additional,
  );

  // Refs to prevent phantom saves on initial mount, month switching, or external propagation updates
  const hasInitializedSaveRef = useRef<boolean>(false);
  const lastMonthRef = useRef<string>(currentMonth);
  const prevInitialPropRef = useRef<any>(initialData);
  const syncingMonthSnapshotRef = useRef<string | null>(null);
  const prevDataRef = useRef<string>("");

  // Sync state if month changes OR initialData updates externally (e.g. recurring propagation / generation / Dashboard toggle)
  useEffect(() => {
    const monthChanged = lastMonthRef.current !== currentMonth;
    const initialPropChanged = prevInitialPropRef.current !== initialData;
    if (!monthChanged && !initialPropChanged) return;

    lastMonthRef.current = currentMonth;
    prevInitialPropRef.current = initialData;

    const { fixed: nextFixed, additional: nextAdditional } =
      resolveMonthExpensesFromData(initialData);

    const nextSnapshot = JSON.stringify({
      saved_em2_eur: initialData?.expenses?.saved_em2_eur || 0,
      fixed_expenses: nextFixed,
      additional_expenses: nextAdditional,
    });

    // If only our own save echoed back via initialData, do not reset state unnecessarily
    if (!monthChanged && nextSnapshot === prevDataRef.current) {
      return;
    }

    syncingMonthSnapshotRef.current = nextSnapshot;
    setFixedExpenses(nextFixed);
    setExpenses(nextAdditional);

    if (monthChanged) {
      const nextDefaultDate = getDefaultDateKeyForMonth(currentMonth);
      setExpenseDate(nextDefaultDate);
      setFixedDate(nextDefaultDate);
    }
  }, [currentMonth, initialData]);

  // UI State - initialized from persistent storage
  const [categories, setCategories] = useState<ExpenseCategory[]>(() =>
    loadStoredCategories(),
  );

  // Sync categories if storage updates
  const handleCategoriesChanged = (updated: ExpenseCategory[]) => {
    setCategories(updated);
  };

  // User-defined Budget Categories for assignment
  const [budgetCategories, setBudgetCategories] = useState<BudgetConfig[]>(() =>
    loadBudgets().categoryBudgets
  );

  useEffect(() => {
    const refreshBudgets = () => {
      setBudgetCategories(loadBudgets().categoryBudgets);
      setCategories(loadStoredCategories());
    };
    refreshBudgets();
    window.addEventListener("storage", refreshBudgets);
    window.addEventListener("homebudget:budgets-updated", refreshBudgets);
    window.addEventListener("homebudget:categories-updated", refreshBudgets);
    return () => {
      window.removeEventListener("storage", refreshBudgets);
      window.removeEventListener("homebudget:budgets-updated", refreshBudgets);
      window.removeEventListener("homebudget:categories-updated", refreshBudgets);
    };
  }, []);

  const getDefaultDateKeyForMonth = (monthKey: string): string => {
    const today = new Date();
    const ym = parseMonthKeyToYearMonth(monthKey);
    if (!ym) return toLocalDateKey(today);
    if (ym.year === today.getFullYear() && ym.monthIndex === today.getMonth()) {
      return toLocalDateKey(today);
    }
    const lastDay = new Date(ym.year, ym.monthIndex + 1, 0).getDate();
    const clampedDay = Math.min(today.getDate(), lastDay);
    return toLocalDateKey(new Date(ym.year, ym.monthIndex, clampedDay, 12, 0, 0, 0));
  };

  // Add Variable Expense Form State
  const [isAddingExpense, setIsAddingExpense] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [selectedCategory, setSelectedCategory] =
    useState<ExpenseCategory | null>(null);
  const [selectedBudgetCategoryId, setSelectedBudgetCategoryId] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [expenseDate, setExpenseDate] = useState<string>(() =>
    getDefaultDateKeyForMonth(currentMonth)
  );
  const [expenseRepeat, setExpenseRepeat] = useState<RepeatFrequency>("never");
  const [expenseSchedule, setExpenseSchedule] = useState<RecurrenceScheduleConfig>({});
  const [expenseCompleted, setExpenseCompleted] = useState<boolean>(true);
  const [expenseLocation, setExpenseLocation] = useState<TransactionLocation | undefined>(
    undefined
  );
  const [expenseMerchantName, setExpenseMerchantName] = useState("");
  const [manualExpenseItems, setManualExpenseItems] = useState<ReceiptItemDetail[]>([]);
  const [manualAmountLocked, setManualAmountLocked] = useState(false);
  const [convertedFromChecklistName, setConvertedFromChecklistName] = useState<string | null>(
    null
  );
  const addExpenseFormRef = useRef<HTMLDivElement>(null);
  const addExpenseCategoryBtnRef = useRef<HTMLButtonElement>(null);
  const addExpenseAmountInputRef = useRef<HTMLInputElement>(null);
  const addExpenseDateInputRef = useRef<HTMLInputElement>(null);
  const [addExpenseErrors, setAddExpenseErrors] = useState<
    FormFieldErrors<"category" | "amount" | "date">
  >({});

  // Edit Variable Expense State
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const editExpenseCategoryBtnRef = useRef<HTMLButtonElement>(null);
  const editExpenseAmountInputRef = useRef<HTMLInputElement>(null);
  const editExpenseDateInputRef = useRef<HTMLInputElement>(null);
  const [editExpenseErrors, setEditExpenseErrors] = useState<
    FormFieldErrors<"category" | "amount" | "date">
  >({});
  const [editExpenseCategory, setEditExpenseCategory] =
    useState<ExpenseCategory | null>(null);
  const [showEditExpenseCategoryPicker, setShowEditExpenseCategoryPicker] =
    useState(false);
  const [editExpenseAmount, setEditExpenseAmount] = useState("");
  const [editExpenseNote, setEditExpenseNote] = useState("");
  const [editExpenseMerchantName, setEditExpenseMerchantName] = useState("");
  const [editExpenseItems, setEditExpenseItems] = useState<ReceiptItemDetail[]>([]);
  const [editExpenseCurrency, setEditExpenseCurrency] = useState("€");
  const [editExpenseAmountLocked, setEditExpenseAmountLocked] = useState(true);
  const [editExpenseDate, setEditExpenseDate] = useState<string>(() =>
    getDefaultDateKeyForMonth(currentMonth)
  );
  const [editExpenseBudgetCategoryId, setEditExpenseBudgetCategoryId] = useState<string>("");
  const [editExpenseRepeat, setEditExpenseRepeat] = useState<RepeatFrequency>("never");
  const [editExpenseSchedule, setEditExpenseSchedule] = useState<RecurrenceScheduleConfig>({});
  const [editExpenseCompleted, setEditExpenseCompleted] = useState<boolean>(true);
  const [editExpenseLocation, setEditExpenseLocation] = useState<TransactionLocation | undefined>(
    undefined
  );
  const [editExpenseIsGenerated, setEditExpenseIsGenerated] = useState<boolean>(false);
  const [editingExpenseSourceMonth, setEditingExpenseSourceMonth] = useState<string | null>(null);
  const [editingExpenseIsFixed, setEditingExpenseIsFixed] = useState(false);

  // --- Smart Search, Filter & Sort State ---
  const [expenseFilters, setExpenseFilters] = useState<ExpenseFiltersState>(DEFAULT_FILTERS);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isFullWidthMode, setIsFullWidthMode] = useState<boolean>(false);
  const [expandedExpenseIds, setExpandedExpenseIds] = useState<Set<string>>(new Set());
  const [inventoryTargetExpense, setInventoryTargetExpense] =
    useState<ExpenseItem | null>(null);
  const [isInventoryPremiumDialogOpen, setIsInventoryPremiumDialogOpen] =
    useState(false);
  const [inventoryAddedFeedback, setInventoryAddedFeedback] = useState<{
    expenseId: string;
    count: number;
  } | null>(null);
  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const PAGE_SIZE = 25; // Optimize for large datasets: 25 items per page

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const focusHighlightedRecord = (id: string) => {
    setHighlightedRecordId(id);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRecordId((cur) => (cur === id ? null : cur));
    }, 4500);
  };

  const toggleExpandExpense = (id: string) => {
    setExpandedExpenseIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Add Fixed Expense Form State (defaults Repeat to "monthly" since Fixed = Recurring)
  const [isAddingFixed, setIsAddingFixed] = useState(false);
  const [showFixedCategoryPicker, setShowFixedCategoryPicker] = useState(false);
  const [selectedFixedCategory, setSelectedFixedCategory] =
    useState<ExpenseCategory | null>(null);
  const [selectedFixedBudgetCategoryId, setSelectedFixedBudgetCategoryId] = useState<string>("");
  const [fixedAmount, setFixedAmount] = useState("");
  const [fixedDate, setFixedDate] = useState<string>(() =>
    getDefaultDateKeyForMonth(currentMonth)
  );
  const [fixedRepeat, setFixedRepeat] = useState<RepeatFrequency>("monthly");
  const [fixedSchedule, setFixedSchedule] = useState<RecurrenceScheduleConfig>(() => ({
    dayOfMonth: extractScheduleDefaultsFromDate(getDefaultDateKeyForMonth(currentMonth), currentMonth).dayOfMonth,
  }));
  const [fixedCompleted, setFixedCompleted] = useState<boolean>(true);
  const [fixedNote, setFixedNote] = useState("");
  const [fixedLocation, setFixedLocation] = useState<TransactionLocation | undefined>(
    undefined
  );
  const addFixedCategoryBtnRef = useRef<HTMLButtonElement>(null);
  const addFixedAmountInputRef = useRef<HTMLInputElement>(null);
  const addFixedDateInputRef = useRef<HTMLInputElement>(null);
  const [addFixedErrors, setAddFixedErrors] = useState<
    FormFieldErrors<"category" | "amount" | "date">
  >({});

  // Edit Fixed Expense State
  const [editingFixedId, setEditingFixedId] = useState<string | null>(null);
  const editFixedCategoryBtnRef = useRef<HTMLButtonElement>(null);
  const editFixedAmountInputRef = useRef<HTMLInputElement>(null);
  const editFixedDateInputRef = useRef<HTMLInputElement>(null);
  const [editFixedErrors, setEditFixedErrors] = useState<
    FormFieldErrors<"category" | "amount" | "date">
  >({});
  const [editFixedCategory, setEditFixedCategory] =
    useState<ExpenseCategory | null>(null);
  const [showEditFixedCategoryPicker, setShowEditFixedCategoryPicker] =
    useState(false);
  const [editFixedNote, setEditFixedNote] = useState("");
  const [editFixedMerchantName, setEditFixedMerchantName] = useState("");
  const [editFixedItems, setEditFixedItems] = useState<ReceiptItemDetail[]>([]);
  const [editFixedCurrency, setEditFixedCurrency] = useState("€");
  const [editFixedAmountLocked, setEditFixedAmountLocked] = useState(true);
  const [editFixedAmount, setEditFixedAmount] = useState("");
  const [editFixedDate, setEditFixedDate] = useState<string>(() =>
    getDefaultDateKeyForMonth(currentMonth)
  );
  const [editFixedBudgetCategoryId, setEditFixedBudgetCategoryId] = useState<string>("");
  const [editFixedRepeat, setEditFixedRepeat] = useState<RepeatFrequency>("monthly");
  const [editFixedSchedule, setEditFixedSchedule] = useState<RecurrenceScheduleConfig>({});
  const [editFixedCompleted, setEditFixedCompleted] = useState<boolean>(true);
  const [editFixedLocation, setEditFixedLocation] = useState<TransactionLocation | undefined>(
    undefined
  );
  const [editFixedIsGenerated, setEditFixedIsGenerated] = useState<boolean>(false);

  // Receipt Scan & Shopping Checklist & Notification State & Delete Confirmation State
  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [scanModalInitialEngine, setScanModalInitialEngine] = useState<"default" | "local">("default");
  const [ocrGateNotice, setOcrGateNotice] = useState<FeatureAccessCheckResult | null>(null);
  const [isOcrTrialDialogOpen, setIsOcrTrialDialogOpen] = useState(false);
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [isCheckingOcrAccess, setIsCheckingOcrAccess] = useState(false);

  const handleRequestOpenScanModal = async () => {
    if (isCheckingOcrAccess) return;
    setIsCheckingOcrAccess(true);
    try {
      const access = await checkOcrAuthoritative();
      if (!access.allowed) {
        if (access.reason === "plan_restricted") {
          setOcrGateNotice(null);
          setIsOcrTrialDialogOpen(true);
          return;
        }
        setOcrGateNotice(access);
        return;
      }
      setOcrGateNotice(null);
      setIsOcrTrialDialogOpen(false);
      setScanModalInitialEngine("default");
      setIsScanModalOpen(true);
    } finally {
      setIsCheckingOcrAccess(false);
    }
  };
  const [importNotification, setImportNotification] = useState<{
    message: string;
    type: "success" | "info";
  } | null>(null);
  const [pendingDeleteFixed, setPendingDeleteFixed] = useState<ExpenseItem | null>(null);
  const [pendingDeleteExpenseItem, setPendingDeleteExpenseItem] = useState<
    (ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean }) | null
  >(null);
  const lastConsumedTargetNonceRef = useRef<number | null>(null);

  const handleConvertChecklistToExpense = (payload: {
    checklistName: string;
    items: ShoppingChecklistItem[];
  }) => {
    const convertedItems: ReceiptItemDetail[] = payload.items.map((item) => ({
      name: item.text,
      quantity: 1,
      price: 0,
      isPriceUnset: true,
    }));

    setIsChecklistModalOpen(false);
    setIsAddingExpense(true);
    setSelectedCategory(null);
    setSelectedBudgetCategoryId("");
    setAmount("");
    setManualAmountLocked(false);
    setNote("");
    setExpenseMerchantName("");
    setExpenseDate(getDefaultDateKeyForMonth(currentMonth));
    setExpenseRepeat("never");
    setExpenseSchedule({});
    setExpenseCompleted(true);
    setExpenseLocation(undefined);
    setManualExpenseItems(convertedItems);
    setConvertedFromChecklistName(payload.checklistName);
    setAddExpenseErrors({});

    window.setTimeout(() => {
      addExpenseFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 60);
  };

  const handleExpenseFromReceipt = (newExpense: ExpenseItem) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const enrichedExpense: ExpenseItem = {
      ...newExpense,
      createdAt: newExpense.createdAt || nowIso,
      timestamp: newExpense.timestamp || nowMs,
      repeat: "never",
      completed: true,
      status: "completed",
      completedAt: newExpense.completedAt || nowIso,
    };
    setExpenses((prev) => [...prev, enrichedExpense]);
    if (isManualElectricityExpense(enrichedExpense)) {
      upsertElectricityRecordFromExpense(enrichedExpense, currentMonth);
    }
    setImportNotification({
      message: t("expenses.receiptAddedToast", {
        merchant: enrichedExpense.merchantName || translateCategoryName(enrichedExpense.categoryName, language),
        amount: enrichedExpense.amount.toFixed(2),
      }),
      type: "success",
    });
    setTimeout(() => {
      setImportNotification(null);
    }, 5000);
  };

  // Persist data only when user actually modifies local expenses
  useEffect(() => {
    const dataToSave = {
      saved_em2_eur: initialData?.expenses?.saved_em2_eur || 0,
      fixed_expenses: fixedExpenses,
      additional_expenses: expenses,
    };

    const dataString = JSON.stringify(dataToSave);

    // Never persist on initial mount
    if (!hasInitializedSaveRef.current) {
      hasInitializedSaveRef.current = true;
      lastMonthRef.current = currentMonth;
      prevDataRef.current = dataString;
      return;
    }

    // Wait until month transition state has finished syncing before saving again
    if (syncingMonthSnapshotRef.current !== null) {
      if (syncingMonthSnapshotRef.current === dataString) {
        prevDataRef.current = dataString;
        syncingMonthSnapshotRef.current = null;
      }
      return;
    }

    // Only trigger save if user actually changed expense data
    if (prevDataRef.current !== dataString) {
      prevDataRef.current = dataString;
      onSaveExpenses(dataToSave, currentMonth);
    }
  }, [fixedExpenses, expenses, onSaveExpenses, initialData, currentMonth]);

  // --- Candidate Expenses Collection across Months & Types ---
  const candidateExpenses = useMemo(() => {
    // 1. Current Month filter (unless "lastAdded" is active so newly added records in other months remain immediately discoverable)
    if (expenseFilters.monthFilter === "current" && expenseFilters.sortBy !== "lastAdded") {
      let items: (ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean })[] = expenses.map(
        (e) => ({ ...e, sourceMonth: currentMonth, isFixedItem: false })
      );
      if (expenseFilters.includeFixed) {
        items = [
          ...items,
          ...fixedExpenses.map((f) => ({ ...f, sourceMonth: currentMonth, isFixedItem: true })),
        ];
      }
      return items;
    }

    // 2. Specific Month filter
    if (
      expenseFilters.monthFilter !== "all" &&
      expenseFilters.monthFilter !== "custom" &&
      allMonthlyData[expenseFilters.monthFilter]
    ) {
      const targetMonth = expenseFilters.monthFilter;
      const isCur = targetMonth === currentMonth;
      const rec = allMonthlyData[targetMonth];
      const vars = isCur
        ? expenses
        : rec?.expenses?.additional_expenses || [];
      let items: (ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean })[] = vars.map(
        (e) => ({ ...e, sourceMonth: targetMonth, isFixedItem: false })
      );

      if (expenseFilters.includeFixed) {
        const fixes = isCur
          ? fixedExpenses
          : rec?.expenses?.fixed_expenses || [];
        items = [
          ...items,
          ...fixes.map((f) => ({ ...f, sourceMonth: targetMonth, isFixedItem: true })),
        ];
      }
      return items;
    }

    // 3. All Months or Custom Date Range filter
    const allItems: (ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean })[] = [];
    const allMonthKeys = Object.keys(allMonthlyData);
    if (!allMonthKeys.includes(currentMonth)) {
      allMonthKeys.push(currentMonth);
    }

    for (const m of allMonthKeys) {
      const isCur = m === currentMonth;
      const rec = allMonthlyData[m];
      const monthVars = isCur ? expenses : rec?.expenses?.additional_expenses || [];

      for (const item of monthVars) {
        allItems.push({ ...item, sourceMonth: m, isFixedItem: false });
      }

      if (expenseFilters.includeFixed) {
        const monthFixed = isCur ? fixedExpenses : rec?.expenses?.fixed_expenses || [];
        for (const item of monthFixed) {
          allItems.push({ ...item, sourceMonth: m, isFixedItem: true });
        }
      }
    }

    return allItems;
  }, [
    expenses,
    fixedExpenses,
    allMonthlyData,
    currentMonth,
    expenseFilters.monthFilter,
    expenseFilters.includeFixed,
    expenseFilters.sortBy,
  ]);

  // --- Smart Search, Filter & Sort Pipeline ---
  const filteredExpenses = useMemo(() => {
    const term = expenseFilters.searchTerm.trim().toLowerCase();
    const hasCategoryFilter = expenseFilters.categoryId !== "all";
    const minVal = expenseFilters.minAmount !== "" ? parseDecimalInput(expenseFilters.minAmount) : null;
    const maxVal = expenseFilters.maxAmount !== "" ? parseDecimalInput(expenseFilters.maxAmount) : null;
    const isCustomDate = expenseFilters.monthFilter === "custom";
    const startIso = expenseFilters.startDate ? expenseFilters.startDate + "T00:00:00" : null;
    const endIso = expenseFilters.endDate ? expenseFilters.endDate + "T23:59:59" : null;

    return candidateExpenses
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        // Smart Search by Note, Category, Location, Amount
        if (term) {
          const noteMatch = item.note && item.note.toLowerCase().includes(term);
          const catMatch = item.categoryName && item.categoryName.toLowerCase().includes(term);
          const locMatch =
            (item.location?.placeName &&
              item.location.placeName.toLowerCase().includes(term)) ||
            (item.location?.address &&
              item.location.address.toLowerCase().includes(term));
          const amtStr = item.amount.toString();
          const amtFixed = item.amount.toFixed(2);
          const amtMatch = amtStr.includes(term) || amtFixed.includes(term);

          if (!noteMatch && !catMatch && !locMatch && !amtMatch) {
            return false;
          }
        }

        // Filter by Category
        if (hasCategoryFilter) {
          const catSelected = expenseFilters.categoryId.toLowerCase();
          const matchesCategory =
            item.categoryName.toLowerCase() === catSelected ||
            item.categoryId.toLowerCase() === catSelected;
          if (!matchesCategory) return false;
        }

        // Filter by Budget Category
        if (expenseFilters.budgetCategoryId && expenseFilters.budgetCategoryId !== "all") {
          if (expenseFilters.budgetCategoryId === "none") {
            if (item.budgetCategoryId && item.budgetCategoryId !== "none" && item.budgetCategoryId !== "no_budget") {
              return false;
            }
          } else {
            const targetBudget = budgetCategories.find((b) => b.id === expenseFilters.budgetCategoryId);
            if (targetBudget) {
              if (!isExpenseMatchingBudget(item, targetBudget)) {
                return false;
              }
            } else if (item.budgetCategoryId !== expenseFilters.budgetCategoryId) {
              return false;
            }
          }
        }

        // Filter by Amount Range
        if (minVal !== null && !isNaN(minVal) && item.amount < minVal) {
          return false;
        }
        if (maxVal !== null && !isNaN(maxVal) && item.amount > maxVal) {
          return false;
        }

        // Filter by Custom Date Range
        if (isCustomDate) {
          const recDateKey = resolveRecordDateKey(item, item.sourceMonth || currentMonth);
          const recIso = dateKeyToStableIso(recDateKey);
          if (startIso && recIso < startIso) return false;
          if (endIso && recIso > endIso) return false;
        }

        // Filter by Expense Status ("all" | "completed" | "planned")
        if (expenseFilters.statusFilter === "completed" && !isCompletedExpense(item)) {
          return false;
        }
        if (expenseFilters.statusFilter === "planned" && !isPlannedExpense(item)) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        switch (expenseFilters.sortBy) {
          case "lastAdded":
            return (
              getExpenseCreationTimestamp(b.item) - getExpenseCreationTimestamp(a.item) ||
              compareExpensesChronologically(a.item, b.item, "desc", a.idx, b.idx)
            );
          case "oldest":
            return compareExpensesChronologically(a.item, b.item, "asc", a.idx, b.idx);
          case "highest":
            return (
              b.item.amount - a.item.amount ||
              compareExpensesChronologically(a.item, b.item, "desc", a.idx, b.idx)
            );
          case "lowest":
            return (
              a.item.amount - b.item.amount ||
              compareExpensesChronologically(a.item, b.item, "desc", a.idx, b.idx)
            );
          case "newest":
          default:
            return compareExpensesChronologically(a.item, b.item, "desc", a.idx, b.idx);
        }
      })
      .map(({ item }) => item);
  }, [candidateExpenses, expenseFilters, budgetCategories]);

  // Pagination for large dataset optimization
  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedExpenses = useMemo(() => {
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return filteredExpenses.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredExpenses, safePage, PAGE_SIZE]);

  const totalFilteredSum = useMemo(() => {
    return filteredExpenses
      .filter((item) => isCompletedExpense(item))
      .reduce((sum, item) => sum + item.amount, 0);
  }, [filteredExpenses]);

  const totalFilteredPlannedSum = useMemo(() => {
    return filteredExpenses
      .filter((item) => isPlannedExpense(item))
      .reduce((sum, item) => sum + item.amount, 0);
  }, [filteredExpenses]);

  // --- Helpers & Handlers for Variable Expenses ---

  const resolveExpenseCategoryObject = (item: ExpenseItem): ExpenseCategory => {
    const byId = item.categoryId
      ? categories.find((c) => c.id === item.categoryId)
      : undefined;
    if (byId) return byId;
    const byName = item.categoryName
      ? categories.find(
          (c) => c.name.trim().toLowerCase() === item.categoryName.trim().toLowerCase()
        )
      : undefined;
    if (byName) return byName;
    return {
      id: item.categoryId || item.categoryName || "other",
      name: item.categoryName || "Други",
      iconName:
        resolveCategoryDisplayIcon(item.categoryIcon, item.categoryName) ||
        "ShoppingBag",
      colorClass: item.categoryColor || "bg-slate-100 text-slate-600",
    };
  };

  const resolveDisplayBudgetName = (item: ExpenseItem): string => {
    if (!item.budgetCategoryId || item.budgetCategoryId === "none") return "";
    const liveBudget = budgetCategories.find((b) => b.id === item.budgetCategoryId);
    return liveBudget?.categoryName || item.budgetCategoryName || item.budgetCategoryId;
  };

  const handleAddNewCategory = (newCat: ExpenseCategory) => {
    setCategories(loadStoredCategories());
    handleSelectCategory(newCat);
  };

  const handleSelectCategory = (cat: ExpenseCategory) => {
    setSelectedCategory(cat);
    setAddExpenseErrors((prev) => clearFieldError(prev, "category"));
    setShowCategoryPicker(false);
    const suggested = findMatchingBudgetCategoryId(cat.id, cat.name, budgetCategories);
    if (suggested) {
      setSelectedBudgetCategoryId(suggested);
    }
  };

  const handleAddExpense = () => {
    const nextErrors: FormFieldErrors<"category" | "amount" | "date"> = {};
    if (!selectedCategory) {
      nextErrors.category = t("common.validation.selectCategory");
    }
    const amountValidation = validatePositiveAmountField(amount, {
      required: t("common.validation.enterAmount"),
      invalid: t("common.validation.invalidAmount"),
    });
    if (!amountValidation.valid) {
      nextErrors.amount = amountValidation.error;
    }
    if (!expenseDate || !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      nextErrors.date = t("common.validation.selectDate");
    }

    if (Object.keys(nextErrors).length > 0 || !selectedCategory) {
      setAddExpenseErrors(nextErrors);
      focusFirstInvalidElement(["category", "amount", "date"], nextErrors, {
        category: addExpenseCategoryBtnRef,
        amount: addExpenseAmountInputRef,
        date: addExpenseDateInputRef,
      });
      return;
    }

    const parsedAmount = amountValidation.value;

    const chosenBudget = budgetCategories.find(
      (b) => b.id === selectedBudgetCategoryId
    );

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const safeDateKey =
      expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
        ? expenseDate
        : getDefaultDateKeyForMonth(currentMonth);
    const targetMonthKey = getMonthKeyFromDateKey(safeDateKey);
    const normalizedRepeat = normalizeRepeatValue(expenseRepeat);
    const goesToFixed = isRepeatingFrequency(normalizedRepeat);

    const normalizedLocation = normalizeLocation(expenseLocation);
    const scheduleFields = buildScheduleFieldsForRepeat(
      normalizedRepeat,
      expenseSchedule,
      safeDateKey,
      targetMonthKey
    );

    const cleanManualItems = buildCleanManualReceiptItems(manualExpenseItems);
    const combinedNote = buildCombinedExpenseNote(note, cleanManualItems, "€");
    const cleanMerchantName = expenseMerchantName.trim();

    const newExpense: ExpenseItem = {
      id: `${goesToFixed ? "fix" : "exp"}_${nowMs}`,
      categoryId: selectedCategory.id,
      categoryName: selectedCategory.name,
      categoryIcon: selectedCategory.iconName,
      categoryColor: selectedCategory.colorClass,
      budgetCategoryId: selectedBudgetCategoryId || undefined,
      budgetCategoryName: chosenBudget ? chosenBudget.categoryName : undefined,
      amount: parsedAmount,
      ...(cleanMerchantName ? { merchantName: cleanMerchantName } : {}),
      receiptItems: cleanManualItems.length > 0 ? cleanManualItems : undefined,
      note: combinedNote,
      ...(normalizedLocation ? { location: normalizedLocation } : {}),
      date: dateKeyToStableIso(safeDateKey),
      expectedDate: safeDateKey,
      createdAt: nowIso,
      timestamp: nowMs,
      repeat: normalizedRepeat,
      ...scheduleFields,
      isRecurring: goesToFixed,
      isFixedItem: goesToFixed ? true : undefined,
      completed: expenseCompleted,
      status: expenseCompleted ? "completed" : "planned",
      completedAt: expenseCompleted ? nowIso : undefined,
    };

    if (targetMonthKey === currentMonth) {
      if (goesToFixed) {
        setFixedExpenses((prev) => [...prev, newExpense]);
      } else {
        setExpenses((prev) => [...prev, newExpense]);
      }
    } else {
      const targetRecord = allMonthlyData[targetMonthKey];
      const existingExpenses = targetRecord?.expenses || {
        saved_em2_eur: 0,
        fixed_expenses: [],
        additional_expenses: [],
      };
      onSaveExpenses(
        {
          ...existingExpenses,
          fixed_expenses: goesToFixed
            ? [...(existingExpenses.fixed_expenses || []), newExpense]
            : existingExpenses.fixed_expenses || [],
          additional_expenses: goesToFixed
            ? existingExpenses.additional_expenses || []
            : [...(existingExpenses.additional_expenses || []), newExpense],
        },
        targetMonthKey
      );
    }

    if (isRecordCompleted(newExpense) && isManualElectricityExpense(newExpense)) {
      upsertElectricityRecordFromExpense(newExpense, targetMonthKey);
    }

    // Reset form
    setIsAddingExpense(false);
    setSelectedCategory(null);
    setSelectedBudgetCategoryId("");
    setAmount("");
    setNote("");
    setExpenseMerchantName("");
    setExpenseDate(getDefaultDateKeyForMonth(currentMonth));
    setExpenseRepeat("never");
    setExpenseSchedule({});
    setExpenseCompleted(true);
    setExpenseLocation(undefined);
    setManualExpenseItems([]);
    setManualAmountLocked(false);
    setConvertedFromChecklistName(null);
    setAddExpenseErrors({});
  };

  const handleManualExpenseItemsChange = (nextItems: ReceiptItemDetail[]) => {
    const result = computeNextExpenseAmountAfterItemsChange({
      prevAmountStr: amount,
      prevItems: manualExpenseItems,
      nextItems,
      amountLocked: manualAmountLocked,
      clearWhenEmpty: true,
    });
    setManualExpenseItems(nextItems);
    if (result.nextAmountStr !== null) {
      setAmount(result.nextAmountStr);
    }
    if (result.shouldClearError) {
      setAddExpenseErrors((prev) => clearFieldError(prev, "amount"));
    }
  };

  const handleDeleteExpense = (id: string) => {
    const target = expenses.find((e) => e.id === id);
    if (target?.recurrenceSourceId && target?.recurrenceOccurrenceKey) {
      markRecurrenceDismissed(target.recurrenceSourceId, target.recurrenceOccurrenceKey);
    }
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    deleteElectricityRecordByExpenseId(id);
    if (editingExpenseId === id) {
      setEditingExpenseId(null);
    }
  };

  const handleDeleteExpenseItem = (
    expense: ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean }
  ) => {
    const targetMonth = expense.sourceMonth || currentMonth;
    const isFixedTarget =
      Boolean(expense.isFixedItem) || isRepeatingFrequency(expense.repeat);

    if (targetMonth === currentMonth) {
      if (isFixedTarget) {
        handleDeleteFixedExpense(expense.id);
      } else {
        handleDeleteExpense(expense.id);
      }
    } else {
      if (expense.recurrenceSourceId && expense.recurrenceOccurrenceKey) {
        markRecurrenceDismissed(expense.recurrenceSourceId, expense.recurrenceOccurrenceKey);
      }
      const record = allMonthlyData[targetMonth];
      if (record && record.expenses) {
        const updatedFixed = isFixedTarget
          ? (record.expenses.fixed_expenses || []).filter((e) => e.id !== expense.id)
          : record.expenses.fixed_expenses;
        const updatedAdd = !isFixedTarget
          ? (record.expenses.additional_expenses || []).filter((e) => e.id !== expense.id)
          : record.expenses.additional_expenses;
        onSaveExpenses(
          {
            ...record.expenses,
            fixed_expenses: updatedFixed,
            additional_expenses: updatedAdd,
          },
          targetMonth
        );
      }
      deleteElectricityRecordByExpenseId(expense.id);
    }
  };

  const handleStartEditExpense = (
    expense: ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean }
  ) => {
    const resolvedMonth = expense.sourceMonth || currentMonth;
    const parsedReceipt = parseExpenseNote(
      expense.note,
      expense.merchantName,
      expense.receiptItems
    );
    const initialItems = (parsedReceipt.items || []).map((it) => ({ ...it }));

    setEditingExpenseId(expense.id);
    setEditExpenseCategory(resolveExpenseCategoryObject(expense));
    setEditExpenseAmount(expense.amount.toString());
    setEditExpenseNote(parsedReceipt.plainNote || "");
    setEditExpenseMerchantName(
      parsedReceipt.merchantName || expense.merchantName || ""
    );
    setEditExpenseItems(initialItems);
    setEditExpenseCurrency(parsedReceipt.currencySymbol || "€");
    setEditExpenseAmountLocked(
      !doesExpenseAmountMatchItems(expense.amount, initialItems)
    );
    setEditExpenseDate(resolveRecordDateKey(expense, resolvedMonth));
    setEditExpenseBudgetCategoryId(expense.budgetCategoryId || "");
    setEditExpenseRepeat(resolveItemRepeat(expense));
    setEditExpenseSchedule(getItemRecurrenceSchedule(expense, resolvedMonth));
    setEditExpenseCompleted(isRecordCompleted(expense));
    setEditExpenseLocation(expense.location);
    setEditExpenseIsGenerated(Boolean(expense.recurrenceSourceId));
    setEditingExpenseSourceMonth(resolvedMonth);
    setEditingExpenseIsFixed(
      Boolean(expense.isFixedItem) || isRepeatingFrequency(expense.repeat)
    );
    setEditExpenseErrors({});
  };

  const handleEditExpenseItemsChange = (nextItems: ReceiptItemDetail[]) => {
    const result = computeNextExpenseAmountAfterItemsChange({
      prevAmountStr: editExpenseAmount,
      prevItems: editExpenseItems,
      nextItems,
      amountLocked: editExpenseAmountLocked,
      clearWhenEmpty: false,
    });
    setEditExpenseItems(nextItems);
    if (result.nextAmountStr !== null) {
      setEditExpenseAmount(result.nextAmountStr);
    }
    if (result.shouldClearError) {
      setEditExpenseErrors((prev) => clearFieldError(prev, "amount"));
    }
  };

  const handleSaveEditExpense = (id: string) => {
    const nextErrors: FormFieldErrors<"category" | "amount" | "date"> = {};
    if (!editExpenseCategory) {
      nextErrors.category = t("common.validation.selectCategory");
    }
    const amountValidation = validateNonNegativeAmountField(editExpenseAmount, {
      required: t("common.validation.enterAmount"),
      invalid: t("common.validation.invalidNonNegativeAmount"),
    });
    if (!amountValidation.valid) {
      nextErrors.amount = amountValidation.error;
    }
    if (!editExpenseDate || !/^\d{4}-\d{2}-\d{2}$/.test(editExpenseDate)) {
      nextErrors.date = t("common.validation.selectDate");
    }

    if (Object.keys(nextErrors).length > 0) {
      setEditExpenseErrors(nextErrors);
      focusFirstInvalidElement(["category", "amount", "date"], nextErrors, {
        category: editExpenseCategoryBtnRef,
        amount: editExpenseAmountInputRef,
        date: editExpenseDateInputRef,
      });
      return;
    }

    const val = amountValidation.value;

    const oldMonth = editingExpenseSourceMonth || currentMonth;
    const safeDateKey =
      editExpenseDate && /^\d{4}-\d{2}-\d{2}$/.test(editExpenseDate)
        ? editExpenseDate
        : getDefaultDateKeyForMonth(oldMonth);
    const targetMonth = getMonthKeyFromDateKey(safeDateKey);
    const cleanItems = buildCleanManualReceiptItems(editExpenseItems);
    const combinedNote = buildCombinedExpenseNote(
      editExpenseNote,
      cleanItems,
      editExpenseCurrency || "€"
    );
    const cleanMerchantName = editExpenseMerchantName.trim();
    const chosenBudget = budgetCategories.find(
      (b) => b.id === editExpenseBudgetCategoryId
    );
    const nowIso = new Date().toISOString();
    const effectiveRepeat = normalizeRepeatValue(editExpenseRepeat);
    const willBeFixed = isRepeatingFrequency(effectiveRepeat);
    const normalizedLocation = normalizeLocation(editExpenseLocation);
    const scheduleFields = buildScheduleFieldsForRepeat(
      effectiveRepeat,
      editExpenseSchedule,
      safeDateKey,
      targetMonth
    );

    const buildUpdated = (item: ExpenseItem): ExpenseItem => ({
      ...item,
      categoryId: editExpenseCategory?.id || item.categoryId,
      categoryName: editExpenseCategory?.name || item.categoryName,
      categoryIcon: editExpenseCategory?.iconName || item.categoryIcon,
      categoryColor: editExpenseCategory?.colorClass || item.categoryColor,
      amount: val,
      note: combinedNote,
      location: normalizedLocation,
      merchantName: cleanMerchantName || undefined,
      receiptItems: cleanItems.length > 0 ? cleanItems : undefined,
      date: dateKeyToStableIso(safeDateKey),
      expectedDate: safeDateKey,
      budgetCategoryId: editExpenseBudgetCategoryId || undefined,
      budgetCategoryName: chosenBudget ? chosenBudget.categoryName : undefined,
      repeat: effectiveRepeat,
      ...scheduleFields,
      isRecurring: willBeFixed,
      isFixedItem: willBeFixed ? true : undefined,
      completed: editExpenseCompleted,
      status: editExpenseCompleted ? "completed" : "planned",
      completedAt: editExpenseCompleted ? item.completedAt || nowIso : undefined,
    });

    const sourceItem =
      oldMonth === currentMonth
        ? fixedExpenses.find((item) => item.id === id) ||
          expenses.find((item) => item.id === id)
        : (allMonthlyData[oldMonth]?.expenses?.fixed_expenses || []).find(
            (i) => i.id === id
          ) ||
          (allMonthlyData[oldMonth]?.expenses?.additional_expenses || []).find(
            (i) => i.id === id
          );

    if (sourceItem) {
      const updatedItem = buildUpdated(sourceItem);

      if (oldMonth === targetMonth) {
        if (targetMonth === currentMonth) {
          if (willBeFixed) {
            setExpenses((prev) => prev.filter((item) => item.id !== id));
            setFixedExpenses((prev) =>
              prev.some((item) => item.id === id)
                ? prev.map((item) => (item.id === id ? updatedItem : item))
                : [...prev, updatedItem]
            );
          } else {
            setFixedExpenses((prev) => prev.filter((item) => item.id !== id));
            setExpenses((prev) =>
              prev.some((item) => item.id === id)
                ? prev.map((item) => (item.id === id ? updatedItem : item))
                : [...prev, updatedItem]
            );
          }
        } else {
          const record = allMonthlyData[targetMonth];
          const oldFixed = record?.expenses?.fixed_expenses || [];
          const oldAdd = record?.expenses?.additional_expenses || [];
          onSaveExpenses(
            {
              saved_em2_eur: record?.expenses?.saved_em2_eur || 0,
              fixed_expenses: willBeFixed
                ? [...oldFixed.filter((i) => i.id !== id), updatedItem]
                : oldFixed.filter((i) => i.id !== id),
              additional_expenses: willBeFixed
                ? oldAdd.filter((i) => i.id !== id)
                : [...oldAdd.filter((i) => i.id !== id), updatedItem],
            },
            targetMonth
          );
        }
      } else {
        // Cross-month move due to Expected Date edit
        if (oldMonth === currentMonth) {
          setFixedExpenses((prev) => prev.filter((i) => i.id !== id));
          setExpenses((prev) => prev.filter((i) => i.id !== id));
        } else {
          const oldRec = allMonthlyData[oldMonth];
          if (oldRec?.expenses) {
            onSaveExpenses(
              {
                ...oldRec.expenses,
                fixed_expenses: (oldRec.expenses.fixed_expenses || []).filter(
                  (i) => i.id !== id
                ),
                additional_expenses: (
                  oldRec.expenses.additional_expenses || []
                ).filter((i) => i.id !== id),
              },
              oldMonth
            );
          }
        }

        if (targetMonth === currentMonth) {
          if (willBeFixed) {
            setFixedExpenses((prev) => [...prev, updatedItem]);
          } else {
            setExpenses((prev) => [...prev, updatedItem]);
          }
        } else {
          const targetRec = allMonthlyData[targetMonth];
          const destExp = targetRec?.expenses || {
            saved_em2_eur: 0,
            fixed_expenses: [],
            additional_expenses: [],
          };
          onSaveExpenses(
            {
              ...destExp,
              fixed_expenses: willBeFixed
                ? [...(destExp.fixed_expenses || []), updatedItem]
                : destExp.fixed_expenses || [],
              additional_expenses: willBeFixed
                ? destExp.additional_expenses || []
                : [...(destExp.additional_expenses || []), updatedItem],
            },
            targetMonth
          );
        }
      }

      if (isRecordCompleted(updatedItem)) {
        upsertElectricityRecordFromExpense(updatedItem, targetMonth);
      } else if (isManualElectricityExpense(updatedItem)) {
        deleteElectricityRecordByExpenseId(updatedItem.id);
      }
    }
    setEditingExpenseId(null);
    setEditExpenseItems([]);
    setEditExpenseMerchantName("");
    setEditExpenseAmountLocked(true);
  };

  const handleToggleExpenseCompletion = (
    expense: ExpenseItem & { sourceMonth?: string; isFixedItem?: boolean },
    nextCompleted: boolean
  ) => {
    const targetMonth = expense.sourceMonth || currentMonth;
    const isFixed =
      Boolean(expense.isFixedItem) || isRepeatingFrequency(expense.repeat);

    if (isFixed) {
      handleToggleFixedCompletion(expense.id, nextCompleted, targetMonth);
      return;
    }

    if (targetMonth === currentMonth) {
      const toggled = toggleRecordCompletion(expense, nextCompleted);
      setExpenses((prev) =>
        prev.map((item) =>
          item.id === expense.id ? toggleRecordCompletion(item, nextCompleted) : item
        )
      );
      if (isRecordCompleted(toggled)) {
        upsertElectricityRecordFromExpense(toggled, targetMonth);
      } else if (isManualElectricityExpense(toggled)) {
        deleteElectricityRecordByExpenseId(toggled.id);
      }
    } else {
      const record = allMonthlyData[targetMonth];
      if (record && record.expenses) {
        let updatedItem: ExpenseItem | null = null;
        const updatedAdd = (record.expenses.additional_expenses || []).map((item) => {
          if (item.id === expense.id) {
            updatedItem = toggleRecordCompletion(item, nextCompleted);
            return updatedItem;
          }
          return item;
        });
        onSaveExpenses(
          {
            ...record.expenses,
            additional_expenses: updatedAdd,
          },
          targetMonth
        );
        if (updatedItem) {
          if (isRecordCompleted(updatedItem)) {
            upsertElectricityRecordFromExpense(updatedItem, targetMonth);
          } else if (isManualElectricityExpense(updatedItem)) {
            deleteElectricityRecordByExpenseId((updatedItem as ExpenseItem).id);
          }
        }
      }
    }
  };

  const handleCancelEditExpense = () => {
    setEditingExpenseId(null);
    setEditExpenseItems([]);
    setEditExpenseMerchantName("");
    setEditExpenseAmountLocked(true);
    setEditExpenseErrors({});
  };

  // --- Handlers for Fixed Expenses ---

  const handleAddNewFixedCategory = (name: string) => {
    const newCat: ExpenseCategory = {
      id: `custom_fixed_${Date.now()}`,
      name,
      iconName: "CreditCard",
      colorClass: "bg-slate-100 text-slate-500",
      isCustom: true,
    };
    handleSelectFixedCategory(newCat);
  };

  const handleSelectFixedCategory = (cat: ExpenseCategory) => {
    setSelectedFixedCategory(cat);
    setAddFixedErrors((prev) => clearFieldError(prev, "category"));
    setShowFixedCategoryPicker(false);
    const suggested = findMatchingBudgetCategoryId(cat.id, cat.name, budgetCategories);
    if (suggested) {
      setSelectedFixedBudgetCategoryId(suggested);
    }
  };

  const handleAddFixedExpense = () => {
    const nextErrors: FormFieldErrors<"category" | "amount" | "date"> = {};
    if (!selectedFixedCategory) {
      nextErrors.category = t("common.validation.selectCategory");
    }
    const amountValidation = validatePositiveAmountField(fixedAmount, {
      required: t("common.validation.enterAmount"),
      invalid: t("common.validation.invalidAmount"),
    });
    if (!amountValidation.valid) {
      nextErrors.amount = amountValidation.error;
    }
    if (!fixedDate || !/^\d{4}-\d{2}-\d{2}$/.test(fixedDate)) {
      nextErrors.date = t("common.validation.selectDate");
    }

    if (Object.keys(nextErrors).length > 0 || !selectedFixedCategory) {
      setAddFixedErrors(nextErrors);
      focusFirstInvalidElement(["category", "amount", "date"], nextErrors, {
        category: addFixedCategoryBtnRef,
        amount: addFixedAmountInputRef,
        date: addFixedDateInputRef,
      });
      return;
    }

    const parsed = amountValidation.value;

    const chosenBudget = budgetCategories.find(
      (b) => b.id === selectedFixedBudgetCategoryId
    );

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const safeDateKey =
      fixedDate && /^\d{4}-\d{2}-\d{2}$/.test(fixedDate)
        ? fixedDate
        : getDefaultDateKeyForMonth(currentMonth);
    const targetMonthKey = getMonthKeyFromDateKey(safeDateKey);
    const normalizedRepeat = normalizeRepeatValue(fixedRepeat);
    const goesToFixed = isRepeatingFrequency(normalizedRepeat);

    const normalizedLocation = normalizeLocation(fixedLocation);
    const scheduleFields = buildScheduleFieldsForRepeat(
      normalizedRepeat,
      fixedSchedule,
      safeDateKey,
      targetMonthKey
    );

    const trimmedFixedNote = fixedNote.trim();
    const newItem: ExpenseItem = {
      id: `${goesToFixed ? "fix" : "exp"}_${nowMs}`,
      categoryId: selectedFixedCategory.id,
      categoryName: selectedFixedCategory.name,
      categoryIcon: selectedFixedCategory.iconName,
      categoryColor: selectedFixedCategory.colorClass,
      budgetCategoryId: selectedFixedBudgetCategoryId || undefined,
      budgetCategoryName: chosenBudget ? chosenBudget.categoryName : undefined,
      amount: parsed,
      ...(trimmedFixedNote ? { note: trimmedFixedNote } : {}),
      ...(normalizedLocation ? { location: normalizedLocation } : {}),
      date: dateKeyToStableIso(safeDateKey),
      expectedDate: safeDateKey,
      createdAt: nowIso,
      timestamp: nowMs,
      repeat: normalizedRepeat,
      ...scheduleFields,
      isRecurring: goesToFixed,
      isFixedItem: goesToFixed ? true : undefined,
      completed: fixedCompleted,
      status: fixedCompleted ? "completed" : "planned",
      completedAt: fixedCompleted ? nowIso : undefined,
    };

    if (targetMonthKey === currentMonth) {
      if (goesToFixed) {
        setFixedExpenses((prev) => [...prev, newItem]);
      } else {
        setExpenses((prev) => [...prev, newItem]);
      }
    } else {
      const targetRec = allMonthlyData[targetMonthKey];
      const existingExp = targetRec?.expenses || {
        saved_em2_eur: 0,
        fixed_expenses: [],
        additional_expenses: [],
      };
      onSaveExpenses(
        {
          ...existingExp,
          fixed_expenses: goesToFixed
            ? [...(existingExp.fixed_expenses || []), newItem]
            : existingExp.fixed_expenses || [],
          additional_expenses: goesToFixed
            ? existingExp.additional_expenses || []
            : [...(existingExp.additional_expenses || []), newItem],
        },
        targetMonthKey
      );
    }

    if (isRecordCompleted(newItem) && isManualElectricityExpense(newItem)) {
      upsertElectricityRecordFromExpense(newItem, targetMonthKey);
    }

    // Reset form (Fixed defaults back to "monthly")
    const resetFixedDate = getDefaultDateKeyForMonth(currentMonth);
    setIsAddingFixed(false);
    setSelectedFixedCategory(null);
    setSelectedFixedBudgetCategoryId("");
    setFixedAmount("");
    setFixedDate(resetFixedDate);
    setFixedRepeat("monthly");
    setFixedSchedule({
      dayOfMonth: extractScheduleDefaultsFromDate(resetFixedDate, currentMonth).dayOfMonth,
    });
    setFixedCompleted(true);
    setFixedNote("");
    setFixedLocation(undefined);
    setAddFixedErrors({});
  };

  const handleDeleteFixedExpense = (id: string) => {
    const target = fixedExpenses.find((e) => e.id === id);
    if (target?.recurrenceSourceId && target?.recurrenceOccurrenceKey) {
      markRecurrenceDismissed(target.recurrenceSourceId, target.recurrenceOccurrenceKey);
    }
    setFixedExpenses((prev) => prev.filter((e) => e.id !== id));
    deleteElectricityRecordByExpenseId(id);
    if (editingFixedId === id) {
      setEditingFixedId(null);
    }
  };

  const handleStartEditFixed = (item: ExpenseItem) => {
    const parsedReceipt = parseExpenseNote(
      item.note,
      item.merchantName,
      item.receiptItems
    );
    const initialItems = (parsedReceipt.items || []).map((it) => ({ ...it }));

    setEditingFixedId(item.id);
    setEditFixedCategory(resolveExpenseCategoryObject(item));
    setEditFixedNote(parsedReceipt.plainNote || "");
    setEditFixedMerchantName(
      parsedReceipt.merchantName || item.merchantName || ""
    );
    setEditFixedItems(initialItems);
    setEditFixedCurrency(parsedReceipt.currencySymbol || "€");
    setEditFixedAmountLocked(
      !doesExpenseAmountMatchItems(item.amount, initialItems)
    );
    setEditFixedAmount(item.amount.toString());
    setEditFixedDate(resolveRecordDateKey(item, currentMonth));
    setEditFixedBudgetCategoryId(item.budgetCategoryId || "");
    setEditFixedRepeat(resolveItemRepeat(item));
    setEditFixedSchedule(getItemRecurrenceSchedule(item, currentMonth));
    setEditFixedCompleted(isRecordCompleted(item));
    setEditFixedLocation(item.location);
    setEditFixedIsGenerated(Boolean(item.recurrenceSourceId));
    setEditFixedErrors({});
  };

  const handleEditFixedItemsChange = (nextItems: ReceiptItemDetail[]) => {
    const result = computeNextExpenseAmountAfterItemsChange({
      prevAmountStr: editFixedAmount,
      prevItems: editFixedItems,
      nextItems,
      amountLocked: editFixedAmountLocked,
      clearWhenEmpty: false,
    });
    setEditFixedItems(nextItems);
    if (result.nextAmountStr !== null) {
      setEditFixedAmount(result.nextAmountStr);
    }
    if (result.shouldClearError) {
      setEditFixedErrors((prev) => clearFieldError(prev, "amount"));
    }
  };

  const handleSaveEditFixed = (id: string) => {
    const nextErrors: FormFieldErrors<"category" | "amount" | "date"> = {};
    if (!editFixedCategory) {
      nextErrors.category = t("common.validation.selectCategory");
    }
    const amountValidation = validateNonNegativeAmountField(editFixedAmount, {
      required: t("common.validation.enterAmount"),
      invalid: t("common.validation.invalidNonNegativeAmount"),
    });
    if (!amountValidation.valid) {
      nextErrors.amount = amountValidation.error;
    }
    if (!editFixedDate || !/^\d{4}-\d{2}-\d{2}$/.test(editFixedDate)) {
      nextErrors.date = t("common.validation.selectDate");
    }

    if (Object.keys(nextErrors).length > 0) {
      setEditFixedErrors(nextErrors);
      focusFirstInvalidElement(["category", "amount", "date"], nextErrors, {
        category: editFixedCategoryBtnRef,
        amount: editFixedAmountInputRef,
        date: editFixedDateInputRef,
      });
      return;
    }

    const val = amountValidation.value;

    const chosenBudget = budgetCategories.find(
      (b) => b.id === editFixedBudgetCategoryId
    );
    const nowIso = new Date().toISOString();

    const existingItem = fixedExpenses.find((item) => item.id === id);
    if (!existingItem) {
      setEditingFixedId(null);
      return;
    }

    const safeDateKey =
      editFixedDate && /^\d{4}-\d{2}-\d{2}$/.test(editFixedDate)
        ? editFixedDate
        : getDefaultDateKeyForMonth(currentMonth);
    const targetMonthKey = getMonthKeyFromDateKey(safeDateKey);
    const effectiveRepeat = normalizeRepeatValue(editFixedRepeat);
    const willStayFixed = isRepeatingFrequency(effectiveRepeat);
    const normalizedLocation = normalizeLocation(editFixedLocation);
    const scheduleFields = buildScheduleFieldsForRepeat(
      effectiveRepeat,
      editFixedSchedule,
      safeDateKey,
      targetMonthKey
    );

    const cleanItems = buildCleanManualReceiptItems(editFixedItems);
    const combinedNote = buildCombinedExpenseNote(
      editFixedNote,
      cleanItems,
      editFixedCurrency || "€"
    );
    const cleanMerchantName = editFixedMerchantName.trim();
    const updatedItem: ExpenseItem = {
      ...existingItem,
      categoryId: editFixedCategory?.id || existingItem.categoryId,
      categoryName: editFixedCategory?.name || existingItem.categoryName,
      categoryIcon: editFixedCategory?.iconName || existingItem.categoryIcon,
      categoryColor: editFixedCategory?.colorClass || existingItem.categoryColor,
      amount: val,
      note: combinedNote,
      merchantName: cleanMerchantName || undefined,
      receiptItems: cleanItems.length > 0 ? cleanItems : undefined,
      location: normalizedLocation,
      date: dateKeyToStableIso(safeDateKey),
      expectedDate: safeDateKey,
      budgetCategoryId: editFixedBudgetCategoryId || undefined,
      budgetCategoryName: chosenBudget ? chosenBudget.categoryName : undefined,
      repeat: effectiveRepeat,
      ...scheduleFields,
      isRecurring: willStayFixed,
      isFixedItem: willStayFixed ? true : undefined,
      completed: editFixedCompleted,
      status: editFixedCompleted ? "completed" : "planned",
      completedAt: editFixedCompleted
        ? existingItem.completedAt || nowIso
        : undefined,
    };

    if (targetMonthKey === currentMonth) {
      if (willStayFixed) {
        setFixedExpenses((prev) =>
          prev.map((item) => (item.id === id ? updatedItem : item))
        );
      } else {
        // Repeat changed from Recurring -> Never: move automatically to Additional Expenses
        setFixedExpenses((prev) => prev.filter((item) => item.id !== id));
        setExpenses((prev) =>
          prev.some((item) => item.id === id)
            ? prev.map((item) => (item.id === id ? updatedItem : item))
            : [...prev, updatedItem]
        );
      }
    } else {
      setFixedExpenses((prev) => prev.filter((item) => item.id !== id));
      const targetRec = allMonthlyData[targetMonthKey];
      const destExp = targetRec?.expenses || {
        saved_em2_eur: 0,
        fixed_expenses: [],
        additional_expenses: [],
      };
      onSaveExpenses(
        {
          ...destExp,
          fixed_expenses: willStayFixed
            ? [...(destExp.fixed_expenses || []), updatedItem]
            : destExp.fixed_expenses || [],
          additional_expenses: willStayFixed
            ? destExp.additional_expenses || []
            : [...(destExp.additional_expenses || []), updatedItem],
        },
        targetMonthKey
      );
    }

    if (isRecordCompleted(updatedItem)) {
      upsertElectricityRecordFromExpense(updatedItem, targetMonthKey);
    } else if (isManualElectricityExpense(updatedItem)) {
      deleteElectricityRecordByExpenseId(updatedItem.id);
    }
    setEditingFixedId(null);
  };

  const handleToggleFixedCompletion = (
    id: string,
    nextCompleted: boolean,
    targetMonth: string = currentMonth
  ) => {
    if (targetMonth === currentMonth) {
      const target = fixedExpenses.find((i) => i.id === id);
      const updated = target ? toggleRecordCompletion(target, nextCompleted) : null;
      setFixedExpenses((prev) =>
        prev.map((item) =>
          item.id === id ? toggleRecordCompletion(item, nextCompleted) : item
        )
      );
      if (updated) {
        if (isRecordCompleted(updated)) {
          upsertElectricityRecordFromExpense(updated, targetMonth);
        } else if (isManualElectricityExpense(updated)) {
          deleteElectricityRecordByExpenseId(updated.id);
        }
      }
      return;
    }

    const record = allMonthlyData[targetMonth];
    if (record && record.expenses && Array.isArray(record.expenses.fixed_expenses)) {
      let updatedItem: ExpenseItem | null = null;
      const updatedFixed = record.expenses.fixed_expenses.map((item) => {
        if (item.id === id) {
          updatedItem = toggleRecordCompletion(item, nextCompleted);
          return updatedItem;
        }
        return item;
      });
      onSaveExpenses(
        {
          ...record.expenses,
          fixed_expenses: updatedFixed,
        },
        targetMonth
      );
      if (updatedItem) {
        if (isRecordCompleted(updatedItem)) {
          upsertElectricityRecordFromExpense(updatedItem, targetMonth);
        } else if (isManualElectricityExpense(updatedItem)) {
          deleteElectricityRecordByExpenseId((updatedItem as ExpenseItem).id);
        }
      }
    }
  };

  const handleCancelEditFixed = () => {
    setEditingFixedId(null);
    setEditFixedItems([]);
    setEditFixedMerchantName("");
    setEditFixedAmountLocked(true);
    setEditFixedErrors({});
  };

  const totalFixed = fixedExpenses
    .filter((item) => isCompletedExpense(item))
    .reduce((sum, item) => sum + item.amount, 0);
  const totalVariable = expenses
    .filter((item) => isCompletedExpense(item))
    .reduce((sum, item) => sum + item.amount, 0);
  const totalExpenses = totalFixed + totalVariable;

  const totalPlannedFixed = fixedExpenses
    .filter((item) => isPlannedExpense(item))
    .reduce((sum, item) => sum + item.amount, 0);
  const totalPlannedVariable = expenses
    .filter((item) => isPlannedExpense(item))
    .reduce((sum, item) => sum + item.amount, 0);
  const totalPlannedExpenses = totalPlannedFixed + totalPlannedVariable;

  // Open specific expense when navigated from Calendar / Dashboard / AI Chat
  useEffect(() => {
    if (!pendingRecordTarget || pendingRecordTarget.kind !== "expense") return;
    if (lastConsumedTargetNonceRef.current === pendingRecordTarget.nonce) return;
    if (pendingRecordTarget.monthKey !== currentMonth) return;

    const isDetailsMode = pendingRecordTarget.mode === "details";

    const fixedMatch = fixedExpenses.find(
      (i) => i.id === pendingRecordTarget.recordId
    );
    if (fixedMatch) {
      lastConsumedTargetNonceRef.current = pendingRecordTarget.nonce;
      setIsFullWidthMode(false);
      if (isDetailsMode) {
        setEditingFixedId(null);
        setEditingExpenseId(null);
        setExpandedExpenseIds((prev) => {
          const next = new Set(prev);
          next.add(fixedMatch.id);
          return next;
        });
        focusHighlightedRecord(fixedMatch.id);
      } else {
        handleStartEditFixed(fixedMatch);
      }
      onConsumeRecordTarget?.();
      setTimeout(() => {
        document
          .getElementById(`expense-record-${fixedMatch.id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
      return;
    }

    const varMatch = expenses.find(
      (i) => i.id === pendingRecordTarget.recordId
    );
    if (varMatch) {
      lastConsumedTargetNonceRef.current = pendingRecordTarget.nonce;
      if (isDetailsMode) {
        setExpenseFilters({
          ...DEFAULT_FILTERS,
          monthFilter: "current",
          includeFixed: false,
        });
        setEditingFixedId(null);
        setEditingExpenseId(null);
        setExpandedExpenseIds((prev) => {
          const next = new Set(prev);
          next.add(varMatch.id);
          return next;
        });
        focusHighlightedRecord(varMatch.id);
      } else {
        setExpenseFilters((prev) => ({
          ...DEFAULT_FILTERS,
          monthFilter: "current",
          includeFixed: prev.includeFixed,
        }));
        handleStartEditExpense({
          ...varMatch,
          sourceMonth: currentMonth,
          isFixedItem: false,
        });
      }
      onConsumeRecordTarget?.();
      setTimeout(() => {
        document
          .getElementById(`expense-record-${varMatch.id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
      return;
    }

    // Fallback check in case target belongs to allMonthlyData snapshot
    const rec = allMonthlyData[pendingRecordTarget.monthKey];
    const inOtherFixed = rec?.expenses?.fixed_expenses?.find(
      (i) => i.id === pendingRecordTarget.recordId
    );
    const inOtherVar = rec?.expenses?.additional_expenses?.find(
      (i) => i.id === pendingRecordTarget.recordId
    );
    if (inOtherFixed) {
      lastConsumedTargetNonceRef.current = pendingRecordTarget.nonce;
      setExpenseFilters({
        ...DEFAULT_FILTERS,
        monthFilter: pendingRecordTarget.monthKey,
        includeFixed: true,
      });
      if (isDetailsMode) {
        setEditingFixedId(null);
        setEditingExpenseId(null);
        setExpandedExpenseIds((prev) => {
          const next = new Set(prev);
          next.add(inOtherFixed.id);
          return next;
        });
        focusHighlightedRecord(inOtherFixed.id);
      } else {
        handleStartEditExpense({
          ...inOtherFixed,
          sourceMonth: pendingRecordTarget.monthKey,
          isFixedItem: true,
        });
      }
      onConsumeRecordTarget?.();
    } else if (inOtherVar) {
      lastConsumedTargetNonceRef.current = pendingRecordTarget.nonce;
      setExpenseFilters({
        ...DEFAULT_FILTERS,
        monthFilter: pendingRecordTarget.monthKey,
      });
      if (isDetailsMode) {
        setEditingFixedId(null);
        setEditingExpenseId(null);
        setExpandedExpenseIds((prev) => {
          const next = new Set(prev);
          next.add(inOtherVar.id);
          return next;
        });
        focusHighlightedRecord(inOtherVar.id);
      } else {
        handleStartEditExpense({
          ...inOtherVar,
          sourceMonth: pendingRecordTarget.monthKey,
          isFixedItem: false,
        });
      }
      onConsumeRecordTarget?.();
    }
  }, [
    pendingRecordTarget,
    currentMonth,
    fixedExpenses,
    expenses,
    allMonthlyData,
    onConsumeRecordTarget,
  ]);

  // Keep edited or inspected variable expense visible on its current page & scroll it into view
  useEffect(() => {
    const activeFocusId = editingExpenseId || highlightedRecordId;
    if (!activeFocusId) return;
    const idx = filteredExpenses.findIndex((i) => i.id === activeFocusId);
    if (idx !== -1) {
      const targetPage = Math.floor(idx / PAGE_SIZE) + 1;
      if (targetPage !== safePage) {
        setCurrentPage(targetPage);
      }
      setTimeout(() => {
        document
          .getElementById(`expense-record-${activeFocusId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    }
  }, [editingExpenseId, highlightedRecordId, filteredExpenses, safePage, PAGE_SIZE]);

  // Available months list for filter toolbar (only months that have stored records, newest first)
  const recordedMonthKeys = useMemo(() => {
    return Object.keys(allMonthlyData || {}).sort((a, b) => {
      const pa = parseMonthKeyToYearMonth(a);
      const pb = parseMonthKeyToYearMonth(b);
      if (!pa && !pb) return a.localeCompare(b);
      if (!pa) return 1;
      if (!pb) return -1;
      if (pb.year !== pa.year) return pb.year - pa.year;
      return pb.monthIndex - pa.monthIndex;
    });
  }, [allMonthlyData]);

  const shiftMonth = (delta: number) => {
    if (!onMonthChange) return;
    const parsed = parseMonthKeyToYearMonth(currentMonth);
    if (!parsed) return;
    const target = new Date(parsed.year, parsed.monthIndex + delta, 1);
    onMonthChange(`${MONTHS_BG[target.getMonth()]} ${target.getFullYear()}`);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Top Header & Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 transition-colors">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-white">
              {t("expenses.pageTitle")}
            </h2>

            {/* Month Switcher (supports previous & future months) */}
            {onMonthChange ? (
              <MonthPickerControl
                currentMonth={currentMonth}
                onMonthChange={onMonthChange}
                onShiftMonth={shiftMonth}
              />
            ) : (
              <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 ml-1 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800 px-2.5 py-0.5 rounded-full">
                {formatLocalizedMonthYear(currentMonth, language)}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t("expenses.pageSubtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 self-end sm:self-center">
          {/* Add Expense Button (Moved above recurring expenses) */}
          <button
            onClick={() => {
              setAddExpenseErrors({});
              setIsAddingExpense((prev) => !prev);
            }}
            className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-semibold transition-all shadow-sm active:scale-95"
            title={t("expenses.addExpenseTooltip")}
          >
            <Plus className="w-4 h-4" />
            <span>{t("expenses.addExpenseBtn")}</span>
          </button>

          {/* Scan Receipt Button - Single entry point */}
          <button
            onClick={() => void handleRequestOpenScanModal()}
            disabled={isCheckingOcrAccess}
            className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-xs sm:text-sm font-semibold transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-70 disabled:cursor-wait"
            title={t("expenses.scanReceiptTooltip")}
          >
            {isCheckingOcrAccess ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">{t("expenses.scanReceiptLongBtn")}</span>
            <span className="sm:hidden">{t("expenses.scanReceiptBtn")}</span>
          </button>

          {/* Shopping Checklist Button - Positioned directly next to Scan Receipt */}
          <button
            type="button"
            onClick={() => setIsChecklistModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold transition-all shadow-sm active:scale-95 cursor-pointer"
            title={t("expenses.shoppingChecklistTooltip")}
          >
            <ShoppingCart className="w-4 h-4" />
            <span className="hidden sm:inline">{t("expenses.shoppingChecklistLongBtn")}</span>
            <span className="sm:hidden">{t("expenses.shoppingChecklistBtn")}</span>
          </button>

          <div className="text-right pl-2 border-l border-slate-100 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block uppercase font-medium tracking-wider">
              {t("expenses.totalRealized")}
            </span>
            <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tabular-nums">
              €{totalExpenses.toFixed(2)}
            </span>
            {totalPlannedExpenses > 0 && (
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 block tabular-nums">
                {t("expenses.plannedBadge")}: €{totalPlannedExpenses.toFixed(2)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Import Notification Banner */}
      {importNotification && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between text-emerald-800 dark:text-emerald-200 text-sm animate-in slide-in-from-top-2 duration-300">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <span className="font-semibold">{importNotification.message}</span>
          </div>
          <button
            onClick={() => setImportNotification(null)}
            className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Add Variable Expense Form Panel - Positioned above Fixed Expenses */}
      {isAddingExpense && (
        <div
          ref={addExpenseFormRef}
          className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-md border-2 border-indigo-200 dark:border-indigo-800 animate-in slide-in-from-top-3 relative space-y-4"
        >
          <button
            onClick={() => {
              setIsAddingExpense(false);
              setConvertedFromChecklistName(null);
              setAddExpenseErrors({});
            }}
            className="absolute top-3 right-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Plus className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-slate-800 dark:text-white text-base">
                  {t("expenses.newAdditionalTitle")}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t("expenses.newAdditionalSubtitle")}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isCheckingOcrAccess}
              onClick={() => {
                setIsAddingExpense(false);
                void handleRequestOpenScanModal();
              }}
              className="mr-7 flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-violet-50 to-indigo-50 dark:from-violet-950/40 dark:to-indigo-950/40 hover:from-violet-100 hover:to-indigo-100 dark:hover:from-violet-900/60 dark:hover:to-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-semibold transition-all active:scale-95 shadow-2xs disabled:opacity-70 disabled:cursor-wait"
              title={t("expenses.scanWithCameraBtn")}
            >
              {isCheckingOcrAccess ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              )}
              <span>{t("expenses.scanWithCameraBtn")}</span>
            </button>
          </div>

          {convertedFromChecklistName && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                {t("expenses.shoppingChecklistModal.convertedBannerHint", {
                  name: convertedFromChecklistName,
                })}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Category Selector Trigger */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {t("expenses.categoryLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
              </label>
              <button
                ref={addExpenseCategoryBtnRef}
                type="button"
                onClick={() => setShowCategoryPicker(true)}
                aria-invalid={Boolean(addExpenseErrors.category) || undefined}
                className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:border-indigo-300 dark:hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 transition-all text-left cursor-pointer ${
                  addExpenseErrors.category ? INVALID_FIELD_CLASSES : ""
                }`}
              >
                {selectedCategory ? (
                  <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-medium">
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center ${getCategoryBadgeClasses(selectedCategory.colorClass)}`}
                    >
                      {selectedCategory.iconName &&
                      ICON_MAP[selectedCategory.iconName] ? (
                        React.createElement(
                          ICON_MAP[selectedCategory.iconName],
                          { className: "w-3 h-3 text-current" },
                        )
                      ) : (
                        <div className="w-2 h-2 rounded-full bg-current" />
                      )}
                    </span>
                    {translateCategoryName(selectedCategory.name, language)}
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400 text-sm">
                    {t("expenses.selectCategoryPlaceholder")}
                  </span>
                )}
                <Plus className="w-4 h-4 text-slate-400" />
              </button>
              <FieldErrorText error={addExpenseErrors.category} />
            </div>

            <InputGroup
              label={t("expenses.amountEurInputLabel")}
              value={amount}
              onChange={(val) => {
                setAmount(val);
                setManualAmountLocked(val.trim().length > 0);
                setAddExpenseErrors((prev) => clearFieldError(prev, "amount"));
              }}
              placeholder="0.00"
              inputRef={addExpenseAmountInputRef}
              error={addExpenseErrors.amount}
              requiredIndicator
            />
          </div>

          {/* Budget Category Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                {t("expenses.budgetCategoryLabel")}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                {t("expenses.budgetCategoryHint")}
              </span>
            </label>
            <select
              value={selectedBudgetCategoryId}
              onChange={(e) => setSelectedBudgetCategoryId(e.target.value)}
              className="w-full px-3 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all shadow-sm text-sm text-slate-900 dark:text-white"
            >
              <option value="">{t("expenses.budgetCategoryAuto")}</option>
              <option value="none">{t("expenses.budgetNoneOpt")}</option>
              {budgetCategories.map((b) => (
                <option key={b.id} value={b.id}>
                  {t("expenses.budgetLimitOpt", {
                    name: translateBudgetName(b.categoryName, language),
                    limit: b.monthlyLimit.toFixed(0),
                  })}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {t("expenses.merchantLabel")}
              </label>
              <input
                type="text"
                value={expenseMerchantName}
                onChange={(e) => setExpenseMerchantName(e.target.value)}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all shadow-sm text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400"
                placeholder={t("expenses.merchantPlaceholder")}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {!expenseCompleted ? t("expenses.expectedDateLabel") : t("expenses.dateLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
              </label>
              <input
                ref={addExpenseDateInputRef}
                type="date"
                value={expenseDate}
                onChange={(e) => {
                  setExpenseDate(e.target.value);
                  setAddExpenseErrors((prev) => clearFieldError(prev, "date"));
                }}
                aria-invalid={Boolean(addExpenseErrors.date) || undefined}
                className={`w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm text-slate-900 dark:text-white ${
                  addExpenseErrors.date ? INVALID_FIELD_CLASSES : ""
                }`}
              />
              <FieldErrorText error={addExpenseErrors.date} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {t("expenses.noteOptionalLabel")}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all shadow-sm text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400"
              placeholder={t("expenses.additionalNotePlaceholder")}
            />
          </div>

          {/* Optional Manual Receipt Items Section (Reuses Scan Review Item Workflow) */}
          <ReceiptItemsEditor
            mode="manualExpense"
            items={manualExpenseItems}
            onChangeItems={(nextItems) => handleManualExpenseItemsChange(nextItems)}
            currency="€"
            showSyncAmountAction={
              manualAmountLocked &&
              hasNonAdjustmentItems(manualExpenseItems) &&
              Math.abs(
                (parseDecimalInput(amount) || 0) -
                  getReceiptItemsSum(manualExpenseItems)
              ) > 0.01
            }
            onRequestSyncAmount={(itemsSum) => {
              setAmount(itemsSum.toFixed(2));
              setManualAmountLocked(false);
            }}
          />

          <RecurrenceCompletionRows
            repeat={expenseRepeat}
            onRepeatChange={setExpenseRepeat}
            schedule={expenseSchedule}
            onScheduleChange={setExpenseSchedule}
            anchorDate={expenseDate}
            completed={expenseCompleted}
            onCompletedChange={setExpenseCompleted}
          />

          <LocationPickerField
            value={expenseLocation}
            onChange={setExpenseLocation}
          />

          <FormValidationAlert
            message={getFormSummaryError(
              addExpenseErrors,
              t("common.validation.completeRequiredFields")
            )}
          />

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={handleAddExpense}
              className="flex-1 min-h-[44px] bg-indigo-600 text-white py-2.5 rounded-lg text-sm font-semibold hover:bg-indigo-700 active:scale-[0.99] transition-all shadow-sm cursor-pointer"
            >
              {t("expenses.addExpenseBtn")}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAddingExpense(false);
                setManualExpenseItems([]);
                setManualAmountLocked(false);
                setExpenseMerchantName("");
                setConvertedFromChecklistName(null);
                setAddExpenseErrors({});
              }}
              className="min-h-[44px] px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-sm font-semibold transition-colors cursor-pointer"
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      <div className={isFullWidthMode ? "space-y-6" : "grid grid-cols-1 lg:grid-cols-2 gap-6"}>
        {/* Left Column: Fixed Monthly Expenses */}
        {!isFullWidthMode && (
          <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-500" />
                {t("expenses.fixedTitle")}
              </h3>
              <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full font-medium">
                {fixedExpenses.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="text-right">
                <span className="text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  €{totalFixed.toFixed(2)}
                </span>
                {totalPlannedFixed > 0 && (
                  <span className="block text-[10px] font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    {t("expenses.plannedBadge")}: €{totalPlannedFixed.toFixed(2)}
                  </span>
                )}
              </div>
              {!isAddingFixed && (
                <button
                  onClick={() => {
                    setAddFixedErrors({});
                    setIsAddingFixed(true);
                  }}
                  className="p-1.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors shadow-sm"
                  title={t("expenses.addFixedTooltip")}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Add Recurring Expense Form */}
          {isAddingFixed && (
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl shadow-sm border border-blue-200 dark:border-blue-900/60 animate-in slide-in-from-top-2 relative space-y-3">
              <button
                onClick={() => {
                  setIsAddingFixed(false);
                  setAddFixedErrors({});
                }}
                className="absolute top-3 right-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>

              <h4 className="text-xs font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                {t("expenses.newFixedTitle")}
              </h4>

              <div>
                <button
                  ref={addFixedCategoryBtnRef}
                  type="button"
                  onClick={() => setShowFixedCategoryPicker(true)}
                  aria-invalid={Boolean(addFixedErrors.category) || undefined}
                  className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm hover:border-blue-300 dark:hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 transition-all text-left cursor-pointer ${
                    addFixedErrors.category ? INVALID_FIELD_CLASSES : ""
                  }`}
                >
                  {selectedFixedCategory ? (
                    <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-medium">
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center ${getCategoryBadgeClasses(selectedFixedCategory.colorClass)}`}
                      >
                        {ICON_MAP[selectedFixedCategory.iconName] ? (
                          React.createElement(
                            ICON_MAP[selectedFixedCategory.iconName],
                            { className: "w-3.5 h-3.5 text-current" },
                          )
                        ) : (
                          <div className="w-2 h-2 rounded-full bg-current" />
                        )}
                      </span>
                      {translateCategoryName(selectedFixedCategory.name, language)}
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {t("expenses.fixedCategoryPlaceholder")}
                    </span>
                  )}
                  <Plus className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <FieldErrorText error={addFixedErrors.category} />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  {t("expenses.budgetCategoryLabel")}
                </label>
                <select
                  value={selectedFixedBudgetCategoryId}
                  onChange={(e) => setSelectedFixedBudgetCategoryId(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="">{t("expenses.budgetCategoryAuto")}</option>
                  <option value="none">{t("expenses.budgetNoneOpt")}</option>
                  {budgetCategories.map((b) => (
                    <option key={b.id} value={b.id}>
                      {t("expenses.budgetLimitOpt", {
                        name: translateBudgetName(b.categoryName, language),
                        limit: b.monthlyLimit.toFixed(0),
                      })}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {!fixedCompleted ? t("expenses.expectedDateLabel") : t("expenses.dateLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                </label>
                <input
                  ref={addFixedDateInputRef}
                  type="date"
                  value={fixedDate}
                  onChange={(e) => {
                    setFixedDate(e.target.value);
                    setAddFixedErrors((prev) => clearFieldError(prev, "date"));
                  }}
                  aria-invalid={Boolean(addFixedErrors.date) || undefined}
                  className={`w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none ${
                    addFixedErrors.date ? INVALID_FIELD_CLASSES : ""
                  }`}
                />
                <FieldErrorText error={addFixedErrors.date} />
              </div>

              <div>
                <div className="flex gap-2">
                  <input
                    ref={addFixedAmountInputRef}
                    type="text"
                    inputMode="decimal"
                    value={fixedAmount}
                    onChange={(e) => {
                      setFixedAmount(sanitizeDecimalInput(e.target.value));
                      setAddFixedErrors((prev) => clearFieldError(prev, "amount"));
                    }}
                    placeholder={t("expenses.amountPlaceholderShort")}
                    aria-invalid={Boolean(addFixedErrors.amount) || undefined}
                    className={`flex-1 min-h-[44px] sm:min-h-[40px] px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none ${
                      addFixedErrors.amount ? INVALID_FIELD_CLASSES : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handleAddFixedExpense}
                    className="px-4 py-2 min-h-[44px] sm:min-h-[40px] bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 active:scale-[0.99] transition-all shadow-sm cursor-pointer"
                  >
                    {t("common.add")}
                  </button>
                </div>
                <FieldErrorText error={addFixedErrors.amount} />
              </div>

              <FormValidationAlert
                message={getFormSummaryError(
                  addFixedErrors,
                  t("common.validation.completeRequiredFields")
                )}
              />

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {t("expenses.noteOptionalLabel")}
                </label>
                <input
                  type="text"
                  value={fixedNote}
                  onChange={(e) => setFixedNote(e.target.value)}
                  placeholder={t("expenses.notePlaceholder")}
                  className="w-full px-3 py-2 min-h-[40px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>

              <RecurrenceCompletionRows
                repeat={fixedRepeat}
                onRepeatChange={setFixedRepeat}
                schedule={fixedSchedule}
                onScheduleChange={setFixedSchedule}
                anchorDate={fixedDate}
                completed={fixedCompleted}
                onCompletedChange={setFixedCompleted}
              />

              <LocationPickerField
                value={fixedLocation}
                onChange={setFixedLocation}
                compact
              />
            </div>
          )}

          {/* Fixed Expenses List */}
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {fixedExpenses.map((item) => {
              const isEditing = editingFixedId === item.id;

              if (isEditing) {
                return (
                  <div
                    key={item.id}
                    id={`expense-record-${item.id}`}
                    className="p-4 bg-blue-50/60 dark:bg-blue-950/30 border-l-4 border-blue-500 space-y-3 animate-in fade-in duration-200"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                        {t("expenses.editingFixedHeader")}
                      </span>
                      <button
                        type="button"
                        onClick={handleCancelEditFixed}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                        title={t("common.cancel")}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          {t("expenses.expenseCategoryField")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                        </label>
                        <button
                          ref={editFixedCategoryBtnRef}
                          type="button"
                          onClick={() => setShowEditFixedCategoryPicker(true)}
                          aria-invalid={Boolean(editFixedErrors.category) || undefined}
                          className={`w-full flex items-center justify-between px-3 py-2 min-h-[42px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:border-blue-400 dark:hover:border-blue-500 transition-all text-left text-sm cursor-pointer ${
                            editFixedErrors.category ? INVALID_FIELD_CLASSES : ""
                          }`}
                        >
                          {editFixedCategory ? (
                            <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-medium min-w-0">
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(editFixedCategory.colorClass)}`}
                              >
                                {editFixedCategory.iconName && ICON_MAP[editFixedCategory.iconName] ? (
                                  React.createElement(ICON_MAP[editFixedCategory.iconName], {
                                    className: "w-3 h-3 text-current",
                                  })
                                ) : (
                                  <span className="w-2 h-2 rounded-full bg-current" />
                                )}
                              </span>
                              <span className="truncate">
                                {translateCategoryName(editFixedCategory.name, language)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              {t("expenses.selectCategoryPlaceholder")}
                            </span>
                          )}
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                        <FieldErrorText error={editFixedErrors.category} />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          {t("expenses.amountLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                        </label>
                        <input
                          ref={editFixedAmountInputRef}
                          type="text"
                          inputMode="decimal"
                          value={editFixedAmount}
                          onChange={(e) => {
                            setEditFixedAmount(sanitizeDecimalInput(e.target.value));
                            setEditFixedAmountLocked(true);
                            setEditFixedErrors((prev) => clearFieldError(prev, "amount"));
                          }}
                          aria-invalid={Boolean(editFixedErrors.amount) || undefined}
                          className={`w-full px-3 py-2 min-h-[42px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-sm outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-slate-800 dark:text-white tabular-nums ${
                            editFixedErrors.amount ? INVALID_FIELD_CLASSES : ""
                          }`}
                          placeholder={t("expenses.amountPlaceholderShort")}
                        />
                        <FieldErrorText error={editFixedErrors.amount} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          {t("expenses.budgetCategoryLabel")}
                        </label>
                        <select
                          value={editFixedBudgetCategoryId}
                          onChange={(e) => setEditFixedBudgetCategoryId(e.target.value)}
                          className="w-full px-3 py-2 min-h-[42px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">{t("expenses.budgetCategoryAuto")}</option>
                          <option value="none">{t("expenses.budgetNoneOpt")}</option>
                          {budgetCategories.map((b) => (
                            <option key={b.id} value={b.id}>
                              {t("expenses.budgetLimitOpt", {
                                name: translateBudgetName(b.categoryName, language),
                                limit: b.monthlyLimit.toFixed(0),
                              })}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          {!editFixedCompleted ? t("expenses.expectedDateLabel") : t("expenses.dateLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                        </label>
                        <input
                          ref={editFixedDateInputRef}
                          type="date"
                          value={editFixedDate}
                          onChange={(e) => {
                            setEditFixedDate(e.target.value);
                            setEditFixedErrors((prev) => clearFieldError(prev, "date"));
                          }}
                          aria-invalid={Boolean(editFixedErrors.date) || undefined}
                          className={`w-full px-3 py-2 min-h-[42px] sm:min-h-[38px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-blue-500 ${
                            editFixedErrors.date ? INVALID_FIELD_CLASSES : ""
                          }`}
                        />
                        <FieldErrorText error={editFixedErrors.date} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          {t("expenses.merchantLabel")}
                        </label>
                        <input
                          type="text"
                          value={editFixedMerchantName}
                          onChange={(e) => setEditFixedMerchantName(e.target.value)}
                          className="w-full px-3 py-2 min-h-[40px] sm:min-h-[36px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-blue-500"
                          placeholder={t("expenses.merchantPlaceholder")}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                          {t("expenses.noteOptionalLabel")}
                        </label>
                        <input
                          type="text"
                          value={editFixedNote}
                          onChange={(e) => setEditFixedNote(e.target.value)}
                          className="w-full px-3 py-2 min-h-[40px] sm:min-h-[36px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-blue-500"
                          placeholder={t("expenses.notePlaceholder")}
                        />
                      </div>
                    </div>

                    <ReceiptItemsEditor
                      mode="manualExpense"
                      items={editFixedItems}
                      onChangeItems={(nextItems) => handleEditFixedItemsChange(nextItems)}
                      currency={editFixedCurrency || "€"}
                      showSyncAmountAction={
                        editFixedAmountLocked &&
                        hasNonAdjustmentItems(editFixedItems) &&
                        Math.abs(
                          (parseDecimalInput(editFixedAmount) || 0) -
                            getReceiptItemsSum(editFixedItems)
                        ) > 0.01
                      }
                      onRequestSyncAmount={(itemsSum) => {
                        setEditFixedAmount(itemsSum.toFixed(2));
                        setEditFixedAmountLocked(false);
                        setEditFixedErrors((prev) => clearFieldError(prev, "amount"));
                      }}
                    />

                    <RecurrenceCompletionRows
                      repeat={editFixedRepeat}
                      onRepeatChange={setEditFixedRepeat}
                      schedule={editFixedSchedule}
                      onScheduleChange={setEditFixedSchedule}
                      anchorDate={editFixedDate}
                      completed={editFixedCompleted}
                      onCompletedChange={setEditFixedCompleted}
                      completedHint={
                        editFixedIsGenerated
                          ? t("expenses.generatedAutoRecord")
                          : undefined
                      }
                    />

                    <LocationPickerField
                      value={editFixedLocation}
                      onChange={setEditFixedLocation}
                      compact
                    />

                    <FormValidationAlert
                      message={getFormSummaryError(
                        editFixedErrors,
                        t("common.validation.completeRequiredFields")
                      )}
                    />

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleCancelEditFixed}
                        className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        {t("common.cancel")}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEditFixed(item.id)}
                        className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {t("common.save")}
                      </button>
                    </div>
                  </div>
                );
              }

              const isPlanned = isPlannedExpense(item);
              const budgetLabel = resolveDisplayBudgetName(item);
              const localizedBudgetLabel = budgetLabel ? translateBudgetName(budgetLabel, language) : "";
              const dateKey = resolveRecordDateKey(item, currentMonth);
              const formattedDate = formatLocalizedDate(parseLocalDateKey(dateKey), language);
              const repeatLabel =
                item.repeat && item.repeat !== "never"
                  ? formatRepeatLabel(item.repeat, item)
                  : t("expenses.periodicLabel").replace(/:$/, "");

              const isHighlighted = highlightedRecordId === item.id;

              return (
                <div
                  key={item.id}
                  id={`expense-record-${item.id}`}
                  className={`px-3 py-2.5 sm:px-4 sm:py-3 group transition-all ${
                    isHighlighted
                      ? "bg-indigo-50/70 dark:bg-indigo-950/35 ring-2 ring-inset ring-indigo-500"
                      : isPlanned
                      ? "bg-amber-50/45 dark:bg-amber-950/20 hover:bg-amber-50/75 dark:hover:bg-amber-950/30"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  {/* Row 1: Category Icon + Title (+ Planned indicator) | Amount (+ Desktop actions) */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(item.categoryColor)}`}
                      >
                        {(() => {
                          const fixedIcon = resolveCategoryDisplayIcon(
                            item.categoryIcon,
                            item.categoryName
                          );
                          return fixedIcon && ICON_MAP[fixedIcon] ? (
                            React.createElement(ICON_MAP[fixedIcon], {
                              className: "w-4 h-4 text-current",
                            })
                          ) : (
                            <div className="w-2 h-2 rounded-full bg-current" />
                          );
                        })()}
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className="font-semibold text-slate-900 dark:text-slate-100 text-sm truncate"
                          title={translateCategoryName(item.categoryName, language)}
                        >
                          {translateCategoryName(item.categoryName, language)}
                        </span>
                        {isPlanned && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-amber-100/90 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded-md border border-amber-200/80 dark:border-amber-800 shrink-0">
                            <Clock className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                            <span>{t("expenses.plannedBadge")}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <span
                        className={`font-bold text-sm sm:text-base tabular-nums ${
                          isPlanned
                            ? "text-amber-700 dark:text-amber-300"
                            : "text-slate-900 dark:text-white"
                        }`}
                      >
                        €{item.amount.toFixed(2)}
                      </span>
                      <div className="hidden sm:flex items-center gap-1">
                        <CompletionSwitch
                          checked={!isPlanned}
                          onChange={(val) => handleToggleFixedCompletion(item.id, val)}
                          ariaLabel={t("expenses.markCompletedAria", {
                            name: translateCategoryName(item.categoryName, language),
                          })}
                          size="sm"
                        />
                        <button
                          onClick={() => handleStartEditFixed(item)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title={t("common.edit")}
                          aria-label={t("common.edit")}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setPendingDeleteFixed(item)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-red-500 dark:hover:text-red-400 p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title={t("common.delete")}
                          aria-label={t("common.delete")}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Clean Inline Metadata (Zero Duplication) + Compact Mobile Actions */}
                  <div className="flex items-center justify-between gap-2 mt-1 pl-[42px] sm:pl-[46px]">
                    <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 min-w-0 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap shrink-0">
                        <Repeat className="w-3 h-3 shrink-0" />
                        <span>{repeatLabel}</span>
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      {isPlanned && onOpenCalendar ? (
                        <button
                          type="button"
                          onClick={() => onOpenCalendar(dateKey)}
                          className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer tabular-nums shrink-0"
                          title={t("expenses.openInCalendarTooltip")}
                        >
                          <CalendarDays className="w-3 h-3 shrink-0" />
                          <span>{formattedDate}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                          <CalendarDays className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{formattedDate}</span>
                        </span>
                      )}
                      {localizedBudgetLabel && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span
                            className="inline-flex items-center gap-1 min-w-0 max-w-[140px] sm:max-w-[190px] text-emerald-700 dark:text-emerald-400 font-medium"
                            title={t("expenses.budgetTooltipPrefix", { name: localizedBudgetLabel })}
                          >
                            <Target className="w-3 h-3 shrink-0" />
                            <span className="truncate">{localizedBudgetLabel}</span>
                          </span>
                        </>
                      )}
                    </div>

                    {/* Compact Mobile Action Row */}
                    <div className="flex sm:hidden items-center gap-0.5 shrink-0">
                      <CompletionSwitch
                        checked={!isPlanned}
                        onChange={(val) => handleToggleFixedCompletion(item.id, val)}
                        ariaLabel={t("expenses.markCompletedAria", {
                          name: translateCategoryName(item.categoryName, language),
                        })}
                        size="sm"
                      />
                      <button
                        onClick={() => handleStartEditFixed(item)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        title={t("common.edit")}
                        aria-label={t("common.edit")}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setPendingDeleteFixed(item)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-500 dark:hover:text-red-400 p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        title={t("common.delete")}
                        aria-label={t("common.delete")}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const parsedFixed = parseExpenseNote(
                      item.note,
                      item.merchantName,
                      item.receiptItems
                    );
                    const hasFixedMerchant = Boolean(parsedFixed.merchantName);
                    const hasFixedNote =
                      Boolean(parsedFixed.plainNote) &&
                      parsedFixed.plainNote!.trim().toLowerCase() !==
                        item.categoryName.trim().toLowerCase();
                    const hasFixedItems = parsedFixed.items && parsedFixed.items.length > 0;
                    if (!hasFixedMerchant && !hasFixedNote && !hasFixedItems) return null;
                    return (
                      <div className="mt-2 pl-[42px] sm:pl-[46px] space-y-2">
                        {hasFixedMerchant && (
                          <div>
                            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-100 dark:border-slate-800/80 max-w-full">
                              <Store className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span className="truncate uppercase tracking-wide">
                                {parsedFixed.merchantName}
                              </span>
                            </div>
                          </div>
                        )}
                        {hasFixedNote && (
                          <div className="p-2.5 bg-amber-50/60 dark:bg-amber-950/25 rounded-lg border border-amber-200/70 dark:border-amber-800/60 space-y-1">
                            <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                              <StickyNote className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              {t("expenses.noteLabel")}
                            </span>
                            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line break-words leading-relaxed">
                              {parsedFixed.plainNote}
                            </p>
                          </div>
                        )}
                        {hasFixedItems && (
                          <div className="p-2.5 bg-slate-50/80 dark:bg-slate-800/50 rounded-lg border border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-indigo-500" />
                              {t("expenses.itemsHeaderCount", { count: parsedFixed.items.length })}
                            </span>
                            <ul className="space-y-1 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                              {parsedFixed.items.map((sub, idx) => {
                                const isNegDiscount = isDiscountReceiptItem(sub);
                                const isTip = isTipReceiptItem(sub);
                                return (
                                  <li
                                    key={idx}
                                    className="flex items-start justify-between gap-2 text-slate-700 dark:text-slate-300"
                                  >
                                    <span className="break-words min-w-0 flex-1">
                                      {isNegDiscount ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">
                                          <span aria-hidden="true">🏷</span>
                                          <span>
                                            {sub.quantity && sub.quantity > 1
                                              ? `${sub.quantity} x ${cleanReceiptDiscountLabel(sub.name)}`
                                              : cleanReceiptDiscountLabel(sub.name)}
                                          </span>
                                        </span>
                                      ) : isTip ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-semibold">
                                          <span aria-hidden="true">💰</span>
                                          <span>
                                            {language === "bg"
                                              ? sub.name
                                              : t("expenses.tipLabel").replace(/:$/, "")}
                                          </span>
                                        </span>
                                      ) : (
                                        <>
                                          • {sub.quantity && sub.quantity >= 1 ? `${sub.quantity} x ` : ""}
                                          {sub.name}
                                        </>
                                      )}
                                    </span>
                                    <span
                                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                                        isNegDiscount
                                          ? "text-emerald-700 dark:text-emerald-400"
                                          : "text-slate-900 dark:text-slate-100"
                                      }`}
                                    >
                                      {sub.isPriceUnset
                                        ? "—"
                                        : formatSignedCurrency(
                                            sub.finalPrice ?? sub.price,
                                            parsedFixed.currencySymbol || "€"
                                          )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {(item.location?.placeName || item.location?.address) && (
                    <div className="mt-2.5 pl-[42px] sm:pl-[46px]">
                      <LocationCard location={item.location} showHeading compact />
                    </div>
                  )}
                </div>
              );
            })}
            {fixedExpenses.length === 0 && (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-sm italic">
                {t("expenses.noFixedEmpty")}
              </div>
            )}
          </div>
        </div>
      )}

        {/* Right Column: Variable Expenses List (or Full-Width Explorer) */}
        <div className={isFullWidthMode ? "space-y-4 col-span-full" : "space-y-4"}>
          {isFullWidthMode && (
            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-xl flex items-center justify-between text-indigo-900 dark:text-indigo-200 text-xs">
              <span className="font-semibold">
                {t("expenses.fullWidthBanner")}
              </span>
              <button
                onClick={() => setIsFullWidthMode(false)}
                className="px-2.5 py-1 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 font-bold rounded-lg border border-indigo-200 dark:border-indigo-700 transition-colors shadow-xs"
              >
                {t("expenses.backToSplitView")}
              </button>
            </div>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-700 dark:text-slate-200">
                {t("expenses.additionalTitle")}
              </h3>
              <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full font-medium">
                {expenses.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="text-right">
                <span className="text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  €{totalVariable.toFixed(2)}
                </span>
                {totalPlannedVariable > 0 && (
                  <span className="block text-[10px] font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    {t("expenses.plannedBadge")}: €{totalPlannedVariable.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Smart Search, Filters & Sorting Toolbar */}
          <ExpenseFilterToolbar
            filters={expenseFilters}
            onChangeFilters={(newFilters) => {
              setExpenseFilters(newFilters);
              setCurrentPage(1);
            }}
            availableMonths={recordedMonthKeys}
            currentMonth={currentMonth}
            categories={categories}
            budgetCategories={budgetCategories}
            totalResultsCount={filteredExpenses.length}
            totalFilteredSum={totalFilteredSum}
            totalFilteredPlannedSum={totalFilteredPlannedSum}
            isFullWidthMode={isFullWidthMode}
            onToggleFullWidthMode={() => setIsFullWidthMode((prev) => !prev)}
          />

          {/* Expenses List */}
          <div className="space-y-3">
            {filteredExpenses.length === 0 ? (
              <div className="text-center py-10 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-2">
                <Search className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  {expenses.length === 0
                    ? t("expenses.noExpensesAdded")
                    : t("expenses.noFilteredExpenses")}
                </p>
                {(expenseFilters.searchTerm ||
                  expenseFilters.monthFilter !== "current" ||
                  expenseFilters.categoryId !== "all" ||
                  expenseFilters.budgetCategoryId !== "all" ||
                  expenseFilters.minAmount !== "" ||
                  expenseFilters.maxAmount !== "" ||
                  expenseFilters.includeFixed ||
                  expenseFilters.statusFilter !== "all") && (
                  <button
                    onClick={() => {
                      setExpenseFilters(DEFAULT_FILTERS);
                      setCurrentPage(1);
                    }}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 font-semibold underline"
                  >
                    {t("expenses.clearFiltersAndSearch")}
                  </button>
                )}
              </div>
            ) : (
              paginatedExpenses.map((expense) => {
                const isEditing = editingExpenseId === expense.id;

                if (isEditing) {
                  return (
                    <div
                      key={expense.id}
                      id={`expense-record-${expense.id}`}
                      className="p-4 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl border-l-4 border-indigo-500 border border-indigo-100 dark:border-indigo-900/60 space-y-3 animate-in fade-in duration-200"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300 uppercase tracking-wide truncate pr-2">
                          {t("expenses.editingExpenseHeader")}:{" "}
                          {translateCategoryName(
                            editExpenseCategory?.name || expense.categoryName,
                            language
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelEditExpense}
                          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 shrink-0"
                          title={t("common.cancel")}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                            {t("expenses.expenseCategoryField")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                          </label>
                          <button
                            ref={editExpenseCategoryBtnRef}
                            type="button"
                            onClick={() => setShowEditExpenseCategoryPicker(true)}
                            aria-invalid={Boolean(editExpenseErrors.category) || undefined}
                            className={`w-full flex items-center justify-between px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:border-indigo-400 dark:hover:border-indigo-500 transition-all text-left text-sm cursor-pointer ${
                              editExpenseErrors.category ? INVALID_FIELD_CLASSES : ""
                            }`}
                          >
                            {editExpenseCategory ? (
                              <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-medium min-w-0">
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${getCategoryBadgeClasses(editExpenseCategory.colorClass)}`}
                                >
                                  {editExpenseCategory.iconName &&
                                  ICON_MAP[editExpenseCategory.iconName] ? (
                                    React.createElement(
                                      ICON_MAP[editExpenseCategory.iconName],
                                      { className: "w-3 h-3 text-current" },
                                    )
                                  ) : (
                                    <span className="w-2 h-2 rounded-full bg-current" />
                                  )}
                                </span>
                                <span className="truncate">
                                  {translateCategoryName(editExpenseCategory.name, language)}
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">
                                {t("expenses.selectCategoryPlaceholder")}
                              </span>
                            )}
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          </button>
                          <FieldErrorText error={editExpenseErrors.category} />
                        </div>

                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                            {t("expenses.amountLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                          </label>
                          <input
                            ref={editExpenseAmountInputRef}
                            type="text"
                            inputMode="decimal"
                            value={editExpenseAmount}
                            onChange={(e) => {
                              setEditExpenseAmount(sanitizeDecimalInput(e.target.value));
                              setEditExpenseAmountLocked(true);
                              setEditExpenseErrors((prev) => clearFieldError(prev, "amount"));
                            }}
                            aria-invalid={Boolean(editExpenseErrors.amount) || undefined}
                            className={`w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-indigo-500 font-semibold tabular-nums ${
                              editExpenseErrors.amount ? INVALID_FIELD_CLASSES : ""
                            }`}
                            placeholder={t("expenses.amountPlaceholderShort")}
                          />
                          <FieldErrorText error={editExpenseErrors.amount} />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                            {t("expenses.merchantLabel")}
                          </label>
                          <input
                            type="text"
                            value={editExpenseMerchantName}
                            onChange={(e) => setEditExpenseMerchantName(e.target.value)}
                            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                            placeholder={t("expenses.merchantPlaceholder")}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                            {t("expenses.noteOptionalLabel")}
                          </label>
                          <input
                            type="text"
                            value={editExpenseNote}
                            onChange={(e) => setEditExpenseNote(e.target.value)}
                            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                            placeholder={t("expenses.additionalNotePlaceholder")}
                          />
                        </div>
                      </div>

                      <ReceiptItemsEditor
                        mode="manualExpense"
                        items={editExpenseItems}
                        onChangeItems={(nextItems) =>
                          handleEditExpenseItemsChange(nextItems)
                        }
                        currency={editExpenseCurrency || "€"}
                        showSyncAmountAction={
                          editExpenseAmountLocked &&
                          hasNonAdjustmentItems(editExpenseItems) &&
                          Math.abs(
                            (parseDecimalInput(editExpenseAmount) || 0) -
                              getReceiptItemsSum(editExpenseItems)
                          ) > 0.01
                        }
                        onRequestSyncAmount={(itemsSum) => {
                          setEditExpenseAmount(itemsSum.toFixed(2));
                          setEditExpenseAmountLocked(false);
                          setEditExpenseErrors((prev) =>
                            clearFieldError(prev, "amount")
                          );
                        }}
                      />

                      {/* Expected Date & Independent Budget Category Selector in Edit Expense */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1">
                            {!editExpenseCompleted
                              ? t("expenses.expectedDateLabel")
                              : t("expenses.dateLabel")} <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                          </label>
                          <input
                            ref={editExpenseDateInputRef}
                            type="date"
                            value={editExpenseDate}
                            onChange={(e) => {
                              setEditExpenseDate(e.target.value);
                              setEditExpenseErrors((prev) => clearFieldError(prev, "date"));
                            }}
                            aria-invalid={Boolean(editExpenseErrors.date) || undefined}
                            className={`w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-indigo-500 ${
                              editExpenseErrors.date ? INVALID_FIELD_CLASSES : ""
                            }`}
                          />
                          <FieldErrorText error={editExpenseErrors.date} />
                        </div>
                        <div>
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block mb-1 flex items-center gap-1.5">
                            <Target className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                            {t("expenses.budgetCategoryLabel")}
                          </label>
                          <select
                            value={editExpenseBudgetCategoryId}
                            onChange={(e) => setEditExpenseBudgetCategoryId(e.target.value)}
                            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[40px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-md text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="">{t("expenses.budgetCategoryAuto")}</option>
                            <option value="none">{t("expenses.budgetNoneOpt")}</option>
                            {budgetCategories.map((b) => (
                              <option key={b.id} value={b.id}>
                                {t("expenses.budgetLimitOpt", {
                                  name: translateBudgetName(b.categoryName, language),
                                  limit: b.monthlyLimit.toFixed(0),
                                })}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <RecurrenceCompletionRows
                        repeat={editExpenseRepeat}
                        onRepeatChange={setEditExpenseRepeat}
                        schedule={editExpenseSchedule}
                        onScheduleChange={setEditExpenseSchedule}
                        anchorDate={editExpenseDate}
                        completed={editExpenseCompleted}
                        onCompletedChange={setEditExpenseCompleted}
                        completedHint={
                          editExpenseIsGenerated
                            ? t("expenses.generatedAutoRecord")
                            : undefined
                        }
                      />

                      <LocationPickerField
                        value={editExpenseLocation}
                        onChange={setEditExpenseLocation}
                        compact
                      />

                      <FormValidationAlert
                        message={getFormSummaryError(
                          editExpenseErrors,
                          t("common.validation.completeRequiredFields")
                        )}
                      />

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleCancelEditExpense}
                          className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          {t("common.cancel")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditExpense(expense.id)}
                          className="px-3.5 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-indigo-600 rounded-md hover:bg-indigo-700 transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {t("common.save")}
                        </button>
                      </div>
                    </div>
                  );
                }

                // Parse receipt details (merchant name, structured items, legacy notes)
                const parsedReceipt = parseExpenseNote(
                  expense.note,
                  expense.merchantName,
                  expense.receiptItems
                );
                const hasReceiptItems = parsedReceipt.items && parsedReceipt.items.length > 0;
                const isExpanded =
                  expandedExpenseIds.has(expense.id) || parsedReceipt.items.length <= 2;

                const isPlanned = isPlannedExpense(expense);
                const expenseBudgetLabel = resolveDisplayBudgetName(expense);
                const localizedExpenseBudgetLabel = expenseBudgetLabel
                  ? translateBudgetName(expenseBudgetLabel, language)
                  : "";
                const hasRepeatFrequency =
                  (expense.repeat && expense.repeat !== "never") || expense.isRecurring;

                const isHighlighted = highlightedRecordId === expense.id;

                return (
                  <div
                    key={expense.id}
                    id={`expense-record-${expense.id}`}
                    className={`group rounded-xl shadow-xs border transition-all p-3 sm:p-4 space-y-2 ${
                      isHighlighted
                        ? "bg-indigo-50/40 dark:bg-indigo-950/25 border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-500 shadow-md"
                        : isPlanned
                        ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-300/80 dark:border-amber-800/70 hover:shadow-md"
                        : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:shadow-md dark:hover:bg-slate-800/70"
                    }`}
                  >
                    {/* Top Row: Category Icon & Badges (Left) + Amount & Actions (Right) */}
                    <div className="flex items-start justify-between gap-2.5">
                      {/* Left: Category Icon + Category Name + Clean Metadata */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${getCategoryBadgeClasses(expense.categoryColor)}`}
                        >
                          {(() => {
                            const expIcon = resolveCategoryDisplayIcon(
                              expense.categoryIcon,
                              expense.categoryName
                            );
                            return expIcon && ICON_MAP[expIcon] ? (
                              React.createElement(ICON_MAP[expIcon], {
                                className: "w-4 h-4 sm:w-5 sm:h-5 text-current",
                              })
                            ) : (
                              <div className="w-2.5 h-2.5 rounded-full bg-current" />
                            );
                          })()}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          {/* Category Name & Constrained Status/Budget Info */}
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <p className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate max-w-full">
                              {translateCategoryName(expense.categoryName, language)}
                            </p>

                            {/* Planned Status Indicator */}
                            {isPlanned && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 shrink-0">
                                <Clock className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                                {t("expenses.plannedBadge")}
                              </span>
                            )}

                            {/* Budget Category Badge (Strictly Constrained with Ellipsis) */}
                            {localizedExpenseBudgetLabel && (
                              <span
                                className="inline-flex items-center gap-1 min-w-0 max-w-[165px] sm:max-w-[225px] text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800"
                                title={t("expenses.budgetTooltipPrefix", {
                                  name: localizedExpenseBudgetLabel,
                                })}
                              >
                                <Target className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="truncate">{localizedExpenseBudgetLabel}</span>
                              </span>
                            )}

                            {/* Source Month Badge if from another month */}
                            {expense.sourceMonth &&
                              expense.sourceMonth !== currentMonth && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 shrink-0">
                                  <Calendar className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400" />
                                  {formatLocalizedMonthYear(expense.sourceMonth, language)}
                                </span>
                              )}

                            {/* Repeat indicator (no duplicate "Повтарящ се" + "Месечно") */}
                            {hasRepeatFrequency ? (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap shrink-0"
                                title={t("expenses.recurringBadge")}
                              >
                                <Repeat className="w-3 h-3 shrink-0" />
                                {expense.repeat && expense.repeat !== "never"
                                  ? formatRepeatLabel(expense.repeat, expense)
                                  : t("expenses.periodicLabel").replace(/:$/, "")}
                              </span>
                            ) : expense.isFixedItem ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                                {t("expenses.recurringBadge")}
                              </span>
                            ) : null}
                          </div>

                          {/* Date */}
                          {(() => {
                            const dateKey = resolveRecordDateKey(
                              expense,
                              expense.sourceMonth || currentMonth
                            );
                            const formatted = formatLocalizedDate(parseLocalDateKey(dateKey), language);
                            if (isPlanned && onOpenCalendar) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => onOpenCalendar(dateKey)}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer tabular-nums"
                                  title={t("expenses.openInCalendarTooltip")}
                                >
                                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                                  <span>{t("expenses.expectedDateLabel")}: {formatted}</span>
                                </button>
                              );
                            }
                            return (
                              <div className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-400">
                                <Calendar className="w-3.5 h-3.5 shrink-0" />
                                <span className="tabular-nums">{formatted}</span>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Right: Amount & Actions */}
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <span
                          className={`font-extrabold mr-1 text-base sm:text-lg tabular-nums ${
                            isPlanned
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-slate-900 dark:text-white"
                          }`}
                        >
                          €{expense.amount.toFixed(2)}
                        </span>
                        <CompletionSwitch
                          checked={!isPlanned}
                          onChange={(val) => handleToggleExpenseCompletion(expense, val)}
                          ariaLabel={t("expenses.markCompletedAria", {
                            name: translateCategoryName(expense.categoryName, language),
                          })}
                          size="sm"
                        />
                        <button
                          onClick={() => handleStartEditExpense(expense)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          title={t("common.edit")}
                          aria-label={t("common.edit")}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setPendingDeleteExpenseItem(expense)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-slate-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          title={t("common.delete")}
                          aria-label={t("common.delete")}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Merchant Name Section (Prominently displayed) */}
                    {parsedReceipt.merchantName && (
                      <div className="pl-0 sm:pl-13">
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-100 dark:border-slate-800/80 max-w-full">
                          <Store className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="truncate uppercase tracking-wide">
                            {parsedReceipt.merchantName}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Manual User Note (Highest priority: always shown above receipt items) */}
                    {parsedReceipt.plainNote && (
                      <div className="pl-0 sm:pl-13">
                        <div className="p-3 bg-amber-50/65 dark:bg-amber-950/25 rounded-xl border border-amber-200/80 dark:border-amber-800/60 space-y-1">
                          <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            {t("expenses.noteLabel")}
                          </span>
                          <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line break-words leading-relaxed">
                            {parsedReceipt.plainNote}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Receipt Items (Structured, Collapsible Details, Vertical list) */}
                    {hasReceiptItems && (
                      <div className="pl-0 sm:pl-13">
                        <div className="p-3 bg-slate-50/80 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-indigo-500" />
                              {t("expenses.itemsHeaderCount", { count: parsedReceipt.items.length })}
                            </span>
                            {parsedReceipt.items.length > 2 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandExpense(expense.id)}
                                className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold inline-flex items-center gap-1 text-xs py-0.5 px-1.5 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
                              >
                                {isExpanded ? (
                                  <>
                                    <span>{t("common.hideDetails")}</span>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </>
                                ) : (
                                  <>
                                    <span>{t("common.showDetails")}</span>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          {isExpanded ? (
                            <ul className="space-y-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 text-xs">
                              {parsedReceipt.items.map((item, idx) => {
                                const curSym = parsedReceipt.currencySymbol || "€";
                                const fmtItemPrice = (val: number) =>
                                  formatSignedCurrency(val, curSym);
                                const netPrice = item.finalPrice ?? item.price;
                                const isNegDiscount = isDiscountReceiptItem(item);
                                const isTip = isTipReceiptItem(item);
                                const hasDisc =
                                  Boolean(item.discount && item.discount > 0 && item.originalPrice !== undefined);
                                return (
                                  <li
                                    key={idx}
                                    className="flex items-start justify-between gap-3 text-slate-700 dark:text-slate-300 py-0.5"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="block break-words leading-tight">
                                        {isNegDiscount ? (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">
                                            <span aria-hidden="true">🏷</span>
                                            <span>
                                              {item.quantity && item.quantity > 1
                                                ? `${item.quantity} x ${cleanReceiptDiscountLabel(item.name)}`
                                                : cleanReceiptDiscountLabel(item.name)}
                                            </span>
                                          </span>
                                        ) : isTip ? (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-semibold">
                                            <span aria-hidden="true">💰</span>
                                            <span>
                                              {language === "bg"
                                                ? item.name
                                                : t("expenses.tipLabel").replace(/:$/, "")}
                                            </span>
                                          </span>
                                        ) : (
                                          <>
                                            • {item.quantity && item.quantity >= 1 ? `${item.quantity} x ` : ""}
                                            {item.name}
                                          </>
                                        )}
                                      </span>
                                      {hasDisc && item.originalPrice !== undefined && item.discount !== undefined && (
                                        <div className="mt-0.5 pl-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                                          <span className="text-slate-400 dark:text-slate-500 line-through">
                                            {fmtItemPrice(item.originalPrice)}
                                          </span>
                                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                            -{fmtItemPrice(item.discount)}{" "}
                                            {item.discountLabel
                                              ? cleanReceiptDiscountLabel(item.discountLabel)
                                              : t("ocr.discountWord")}
                                          </span>
                                          <span className="text-slate-600 dark:text-slate-300 font-medium">
                                            {t("ocr.finalItemPrice", { price: fmtItemPrice(netPrice) })}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                    <div className="text-right shrink-0 font-mono tabular-nums">
                                      {hasDisc && item.originalPrice !== undefined && (
                                        <span className="block text-[10px] text-slate-400 dark:text-slate-500 line-through leading-none mb-0.5">
                                          {fmtItemPrice(item.originalPrice)}
                                        </span>
                                      )}
                                      <span
                                        className={`font-semibold ${
                                          isNegDiscount
                                            ? "text-emerald-700 dark:text-emerald-400"
                                            : "text-slate-900 dark:text-slate-100"
                                        }`}
                                      >
                                        {item.isPriceUnset ? "—" : fmtItemPrice(netPrice)}
                                      </span>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <div className="text-xs text-slate-500 dark:text-slate-400 italic flex flex-wrap items-center gap-1.5">
                              {isDiscountReceiptItem(parsedReceipt.items[0]) ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold not-italic">
                                    <span aria-hidden="true">🏷</span>
                                    <span>
                                      {cleanReceiptDiscountLabel(parsedReceipt.items[0].name)}
                                    </span>
                                  </span>
                                  {!parsedReceipt.items[0].isPriceUnset && (
                                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 not-italic">
                                      {formatSignedCurrency(
                                        parsedReceipt.items[0].finalPrice ??
                                          parsedReceipt.items[0].price,
                                        parsedReceipt.currencySymbol || "€"
                                      )}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span>
                                  {isTipReceiptItem(parsedReceipt.items[0]) ? "💰 " : "• "}
                                  {parsedReceipt.items[0].quantity &&
                                  parsedReceipt.items[0].quantity >= 1 &&
                                  !isTipReceiptItem(parsedReceipt.items[0])
                                    ? `${parsedReceipt.items[0].quantity} x `
                                    : ""}
                                  {isTipReceiptItem(parsedReceipt.items[0])
                                    ? language === "bg"
                                      ? parsedReceipt.items[0].name
                                      : t("expenses.tipLabel").replace(/:$/, "")
                                    : parsedReceipt.items[0].name}
                                  {!parsedReceipt.items[0].isPriceUnset
                                    ? ` (${formatSignedCurrency(
                                        parsedReceipt.items[0].finalPrice ?? parsedReceipt.items[0].price,
                                        parsedReceipt.currencySymbol || "€"
                                      )})`
                                    : ""}
                                </span>
                              )}{" "}
                              <span>
                                {t("expenses.collapsedItemsMore", { count: parsedReceipt.items.length - 1 })}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Attached Location Section */}
                    {(expense.location?.placeName || expense.location?.address) && (
                      <div className="pl-0 sm:pl-13">
                        <LocationCard location={expense.location} showHeading compact />
                      </div>
                    )}

                    {/* Quick Action: Add Expense Products to Home Inventory */}
                    <div className="pl-0 sm:pl-13 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (!canUse("addFromExpense") && !isEntitlementLoading && !entitlementError) {
                            setIsInventoryPremiumDialogOpen(true);
                            return;
                          }
                          setInventoryTargetExpense(expense);
                        }}
                        className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50/90 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {!canUse("addFromExpense") && !isEntitlementLoading && !entitlementError && (
                          <Lock className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                        )}
                        <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{t("inventory.addFromExpenseBtn")}</span>
                      </button>

                      {inventoryAddedFeedback?.expenseId === expense.id && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("inventory.addedFromExpenseBanner", {
                              count: inventoryAddedFeedback.count,
                            })}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Pagination Controls for Large Datasets */}
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {t("expenses.paginationShowing", {
                    start: (safePage - 1) * PAGE_SIZE + 1,
                    end: Math.min(safePage * PAGE_SIZE, filteredExpenses.length),
                    total: filteredExpenses.length,
                  })}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title={t("expenses.prevPage")}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold px-2 text-slate-700 dark:text-slate-200">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title={t("expenses.nextPage")}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Add Expense Products to Home Inventory Modal */}
      <AddFromExpenseToInventoryModal
        expense={inventoryTargetExpense}
        onClose={() => setInventoryTargetExpense(null)}
        onOpenSubscriptionUsage={onOpenSubscriptionUsage}
        onAdded={(count) => {
          if (inventoryTargetExpense && count > 0) {
            setInventoryAddedFeedback({
              expenseId: inventoryTargetExpense.id,
              count,
            });
            window.setTimeout(() => {
              setInventoryAddedFeedback((cur) =>
                cur?.expenseId === inventoryTargetExpense.id ? null : cur
              );
            }, 4000);
          }
        }}
      />

      <PremiumFeatureDialog
        isOpen={isInventoryPremiumDialogOpen}
        variant="inventory"
        onClose={() => setIsInventoryPremiumDialogOpen(false)}
        onUpgradeToPremium={onOpenSubscriptionUsage}
      />

      {/* Delete Confirmation Modals */}
      <ConfirmDeleteDialog
        isOpen={Boolean(pendingDeleteFixed)}
        detailLabel={
          pendingDeleteFixed
            ? `${translateCategoryName(pendingDeleteFixed.categoryName, language)} (€${pendingDeleteFixed.amount.toFixed(2)})`
            : undefined
        }
        onCancel={() => setPendingDeleteFixed(null)}
        onConfirm={() => {
          if (pendingDeleteFixed) {
            handleDeleteFixedExpense(pendingDeleteFixed.id);
            setPendingDeleteFixed(null);
          }
        }}
      />

      <ConfirmDeleteDialog
        isOpen={Boolean(pendingDeleteExpenseItem)}
        detailLabel={
          pendingDeleteExpenseItem
            ? `${pendingDeleteExpenseItem.merchantName || translateCategoryName(pendingDeleteExpenseItem.categoryName, language)} (€${pendingDeleteExpenseItem.amount.toFixed(2)})`
            : undefined
        }
        onCancel={() => setPendingDeleteExpenseItem(null)}
        onConfirm={() => {
          if (pendingDeleteExpenseItem) {
            handleDeleteExpenseItem(pendingDeleteExpenseItem);
            setPendingDeleteExpenseItem(null);
          }
        }}
      />

      {/* Scan Receipt Modal */}
      <ScanReceiptModal
        isOpen={isScanModalOpen}
        onClose={() => {
          setIsScanModalOpen(false);
          setScanModalInitialEngine("default");
        }}
        categories={categories}
        currentMonth={currentMonth}
        initialScanEngine={scanModalInitialEngine}
        onExpenseCreated={handleExpenseFromReceipt}
        onOpenSubscriptionUsage={() => {
          setIsScanModalOpen(false);
          setScanModalInitialEngine("default");
          onOpenSubscriptionUsage?.();
        }}
      />

      <TrialUpgradeDialog
        isOpen={isOcrTrialDialogOpen}
        onClose={() => setIsOcrTrialDialogOpen(false)}
        onTrialStarted={() => {
          setIsOcrTrialDialogOpen(false);
          setScanModalInitialEngine("default");
          setIsScanModalOpen(true);
        }}
        onOpenSubscriptionUsage={onOpenSubscriptionUsage}
      />

      {ocrGateNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
          onClick={() => setOcrGateNotice(null)}
        >
          <div
            className="max-w-md w-full modal-panel-safe animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <FeatureGateNotice
              check={ocrGateNotice}
              onScanWithoutAi={
                ocrGateNotice.reason === "limit_reached" &&
                ocrGateNotice.denialCode !== "global_daily_limit_reached" &&
                ocrGateNotice.denialCode !== "global_monthly_limit_reached"
                  ? () => {
                      setOcrGateNotice(null);
                      setScanModalInitialEngine("local");
                      setIsScanModalOpen(true);
                    }
                  : undefined
              }
              onOpenSubscriptionUsage={
                onOpenSubscriptionUsage
                  ? () => {
                      setOcrGateNotice(null);
                      onOpenSubscriptionUsage();
                    }
                  : undefined
              }
              onRetry={() => {
                setOcrGateNotice(null);
                void handleRequestOpenScanModal();
              }}
              onDismiss={() => setOcrGateNotice(null)}
            />
          </div>
        </div>
      )}

      {/* Shopping Checklist Modal */}
      <ShoppingChecklistModal
        isOpen={isChecklistModalOpen}
        onClose={() => setIsChecklistModalOpen(false)}
        onConvertToExpense={handleConvertChecklistToExpense}
      />

      {/* Category Pickers Modals */}
      {showCategoryPicker && (
        <CategoryPicker
          categories={categories}
          onSelect={handleSelectCategory}
          onClose={() => setShowCategoryPicker(false)}
          onAddNewCategory={handleAddNewCategory}
          onCategoriesChanged={handleCategoriesChanged}
        />
      )}

      {showFixedCategoryPicker && (
        <CategoryPicker
          categories={categories}
          onSelect={handleSelectFixedCategory}
          onClose={() => setShowFixedCategoryPicker(false)}
          onAddNewCategory={(newCat) => {
            handleCategoriesChanged(loadStoredCategories());
            handleSelectFixedCategory(newCat);
          }}
          onCategoriesChanged={handleCategoriesChanged}
        />
      )}

      {showEditExpenseCategoryPicker && (
        <CategoryPicker
          categories={categories}
          onSelect={(cat) => {
            setEditExpenseCategory(cat);
            setEditExpenseErrors((prev) => clearFieldError(prev, "category"));
            setShowEditExpenseCategoryPicker(false);
          }}
          onClose={() => setShowEditExpenseCategoryPicker(false)}
          onAddNewCategory={(newCat) => {
            handleCategoriesChanged(loadStoredCategories());
            setEditExpenseCategory(newCat);
            setEditExpenseErrors((prev) => clearFieldError(prev, "category"));
            setShowEditExpenseCategoryPicker(false);
          }}
          onCategoriesChanged={handleCategoriesChanged}
        />
      )}

      {showEditFixedCategoryPicker && (
        <CategoryPicker
          categories={categories}
          onSelect={(cat) => {
            setEditFixedCategory(cat);
            setEditFixedErrors((prev) => clearFieldError(prev, "category"));
            setShowEditFixedCategoryPicker(false);
          }}
          onClose={() => setShowEditFixedCategoryPicker(false)}
          onAddNewCategory={(newCat) => {
            handleCategoriesChanged(loadStoredCategories());
            setEditFixedCategory(newCat);
            setEditFixedErrors((prev) => clearFieldError(prev, "category"));
            setShowEditFixedCategoryPicker(false);
          }}
          onCategoriesChanged={handleCategoriesChanged}
        />
      )}
    </div>
  );
};
