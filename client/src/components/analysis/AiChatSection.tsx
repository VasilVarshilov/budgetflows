import React, { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  ArrowUp,
  ArrowUpRight,
  MoreHorizontal,
  Trash2,
  BarChart3,
  ListFilter,
  GitCompareArrows,
  Receipt,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Copy,
  Check,
  AlertTriangle,
} from "lucide-react";
import { MonthlyRecord, IncomeItem } from "@/types";
import {
  answerFinancialChatQuestion,
  AiChatResponse,
  AiChatMatchedExpense,
} from "@/utils/aiChatEngine";
import {
  MONTHS_BG,
  getPreviousMonthAndYear,
  calculateMonthExpenses,
} from "@/utils/comparisonStorage";
import { isCompletedExpense } from "@/utils/expenseStatus";
import { getCategoryColor, prepareCategoryChartData } from "@/utils/colors";
import { useI18n } from "@/i18n";
import {
  RESOURCES,
  formatLocalizedMonthYear,
  getIntlLocale,
  t as translateKey,
  translateCategoryName,
} from "@/i18n/helpers";
import type { SupportedLanguage } from "@/i18n/types";
import { AiChatTransactionDetailsModal } from "./AiChatTransactionDetailsModal";
import { FeatureGateNotice } from "@/components/subscription/FeatureGateNotice";
import { PremiumFeatureDialog } from "@/components/subscription/PremiumFeatureDialog";
import { TrialUpgradeDialog } from "@/components/subscription/TrialUpgradeDialog";
import { useSubscription } from "@/utils/subscriptionContext";
import type { AiFeatureCategory, FeatureAccessCheckResult } from "@/types/subscription";

export interface AiChatOpenRecordTarget {
  kind: "fixed" | "additional" | "income" | "savings";
  monthKey: string;
  id: string;
  mode?: "edit" | "details";
}

interface AiChatSectionProps {
  monthlyData: Record<string, MonthlyRecord>;
  globalSavings: IncomeItem[];
  currentMonth?: string;
  onOpenRecord?: (target: AiChatOpenRecordTarget) => void;
  externalPromptRequest?: { text: string; nonce: number } | null;
  onConsumeExternalPrompt?: () => void;
  onOpenSubscriptionUsage?: () => void;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  questionAsked?: string;
  title?: string;
  heroValue?: string;
  heroSubtitle?: string;
  foundIn?: string[];
  response?: AiChatResponse;
}

interface MessageUiState {
  showDetails: boolean;
  showChart: boolean;
  showAllRecords: boolean;
}

function fmtEur(n: number): string {
  return `€${n.toFixed(2)}`;
}

function getAllExpensesFromRecord(record: MonthlyRecord | undefined): AiChatMatchedExpense[] {
  if (!record?.expenses) return [];
  const items: AiChatMatchedExpense[] = [];

  if (Array.isArray(record.expenses.fixed_expenses)) {
    record.expenses.fixed_expenses.forEach((exp, idx) => {
      if (!isCompletedExpense(exp)) return;
      items.push({
        id: exp.id || `fix_${idx}`,
        monthKey: "",
        date: exp.date || "",
        merchantOrCategory: exp.merchantName || exp.categoryName,
        categoryName: exp.categoryName,
        expenseAmount: Number(exp.amount) || 0,
        matchedAmount: Number(exp.amount) || 0,
        matchedKind: "fixed",
        matchedSnippet: exp.note || undefined,
      });
    });
  }

  if (Array.isArray(record.expenses.additional_expenses)) {
    record.expenses.additional_expenses.forEach((exp, idx) => {
      if (!isCompletedExpense(exp)) return;
      items.push({
        id: exp.id || `var_${idx}`,
        monthKey: "",
        date: exp.date || "",
        merchantOrCategory: exp.merchantName || exp.categoryName,
        categoryName: exp.categoryName,
        expenseAmount: Number(exp.amount) || 0,
        matchedAmount: Number(exp.amount) || 0,
        matchedKind: exp.merchantName ? "merchant" : "category",
        matchedSnippet: exp.note || undefined,
      });
    });
  }

  return items.sort((a, b) => b.matchedAmount - a.matchedAmount);
}

function resolveActiveMonthKey(
  monthlyData: Record<string, MonthlyRecord>,
  currentMonth?: string
): string {
  if (currentMonth && monthlyData[currentMonth]) return currentMonth;
  if (currentMonth) return currentMonth;
  const keys = Object.keys(monthlyData || {});
  if (keys.length === 0) {
    const now = new Date();
    return `${MONTHS_BG[now.getMonth()]} ${now.getFullYear()}`;
  }
  return keys[keys.length - 1];
}

function resolveUnderlyingTransactionTarget(
  item: AiChatMatchedExpense,
  monthlyData: Record<string, MonthlyRecord>,
  globalSavings: IncomeItem[]
): AiChatOpenRecordTarget | null {
  if (!item?.id) return null;

  if (item.matchedKind === "saving") {
    const match = (globalSavings || []).find((s) => s.id === item.id);
    if (match) {
      return {
        kind: "savings",
        monthKey: item.monthKey || "",
        id: match.id,
        mode: "details",
      };
    }
    return null;
  }

  if (item.matchedKind === "income") {
    if (item.monthKey && monthlyData[item.monthKey]) {
      const inc = (monthlyData[item.monthKey].incomes || []).find((i) => i.id === item.id);
      if (inc) {
        return { kind: "income", monthKey: item.monthKey, id: inc.id, mode: "details" };
      }
    }
    for (const [mKey, rec] of Object.entries(monthlyData || {})) {
      if ((rec?.incomes || []).some((i) => i.id === item.id)) {
        return { kind: "income", monthKey: mKey, id: item.id, mode: "details" };
      }
    }
    return null;
  }

  if (
    item.matchedKind === "item" ||
    item.matchedKind === "note" ||
    item.matchedKind === "merchant" ||
    item.matchedKind === "category" ||
    item.matchedKind === "fixed"
  ) {
    if (item.monthKey && monthlyData[item.monthKey]) {
      const exp = monthlyData[item.monthKey].expenses;
      if ((exp?.fixed_expenses || []).some((e) => e.id === item.id)) {
        return { kind: "fixed", monthKey: item.monthKey, id: item.id, mode: "details" };
      }
      if ((exp?.additional_expenses || []).some((e) => e.id === item.id)) {
        return { kind: "additional", monthKey: item.monthKey, id: item.id, mode: "details" };
      }
    }

    for (const [mKey, rec] of Object.entries(monthlyData || {})) {
      const exp = rec?.expenses;
      if (!exp) continue;
      if ((exp.fixed_expenses || []).some((e) => e.id === item.id)) {
        return { kind: "fixed", monthKey: mKey, id: item.id, mode: "details" };
      }
      if ((exp.additional_expenses || []).some((e) => e.id === item.id)) {
        return { kind: "additional", monthKey: mKey, id: item.id, mode: "details" };
      }
    }
  }

  return null;
}

function deriveResponsePresentation(
  question: string,
  res: AiChatResponse,
  language: SupportedLanguage
): {
  title: string;
  heroValue?: string;
  heroSubtitle?: string;
  foundIn: string[];
} {
  const qLower = question.toLowerCase();
  const tr = (key: string, params?: Record<string, string | number>) =>
    translateKey(key, params, language);

  let title = tr("ai.chat.titles.default");
  if (
    /monthly\s+(?:financial\s+)?review|месечен\s+(?:финансов\s+)?преглед|revisi[oó]n\s+(?:financiera\s+)?mensual/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.monthlyReview");
  } else if (
    /emergency\s*fund|fondo\s+de\s+emergencia|авариен\s*фонд|аварийния\s*фонд|авариен\s*резерв/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.emergencyFund");
  } else if (/unallocated|sin\s+asignar|неразпределен|free\s*savings/.test(qLower)) {
    title = tr("ai.chat.titles.unallocated");
  } else if (
    /savings\s*goals?|jars?|metas?\s+de\s+ahorro|huchas?|цел[иа]?\s*(?:за\s+)?спестяван|касичк|saved\s+for|спестил\s+за/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.savingsGoals");
  } else if (
    /(?:(?:expect(?:ing|ed)?|upcoming|planned|pending|future|scheduled)\s+(?:\w+\s+){0,2}(?:income|incomes|salary|earnings)|(?:income|incomes|salary|earnings)\s+(?:am\s+i\s+|is\s+|are\s+|will\s+be\s+)?(?:expect(?:ing|ed)?|upcoming|planned|pending|scheduled|coming)|ingresos?\s+(?:esperados?|próximos?|programados?|pendientes?)|se\s+esperan.*ingresos?|(?:очакван|предстоящ|планиран|бъдещ)[аио]?\s+(?:\w+\s+){0,2}(?:приход|доход|заплат)|(?:приход|доход|заплат)[аите]*\s+(?:\w+\s+){0,2}(?:очаквам|се\s+очаква|предсто|планиран))/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.expectedIncome");
  } else if (
    /(?:next\s*week|próxima\s*semana|proxima\s*semana|следващата\s*седмица|next\s*month|próximo\s*mes|proximo\s*mes|следващия\s*месец|coming\s*(?:payments?|expenses?)|pagos?\s+vencen|предстоят)/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.upcomingCalendar");
  } else if (
    /(?:колко\s+ще\s+похарча|\bще\s+похарча\b|колко\s+се\s+очаква|очаквани\s+разходи|предвидени\s+разходи|expected\s+(?:to\s+)?spend|projected\s+spend|gastos?\s+esperados?)/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.expectedExpenses");
  } else if (
    /(?:планиран|предстоящ|предстои\s+да\s+плат|planned\s+(?:expense|payment)|upcoming\s+(?:expense|payment)|pending\s+(?:expense|payment)|próximos?\s+gastos?|proximos?\s+gastos?|(?:expenses?|payments?|разходи|плащания)\s+(?:are\s+)?(?:upcoming|planned|pending))/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.upcomingExpenses");
  } else if (/цигар|cigaret|tobacco|tabaco|iqos|heets|vape|тютюн/.test(qLower)) {
    title = tr("ai.chat.titles.cigarettes");
  } else if (/ток|електро|electric|kwh|luz/.test(qLower)) {
    title = tr("ai.chat.titles.electricity");
  } else if (/спест|save|saved|savings|ahorr/.test(qLower)) {
    title = tr("ai.chat.titles.savings");
  } else if (/увелич|increas|aument|more\s+than\s+last|спрямо\s+минал/.test(qLower)) {
    title = tr("ai.chat.titles.categoryIncrease");
  } else if (/най-бързо|раст|fastest|growing|mayor\s+crecimiento/.test(qLower)) {
    title = tr("ai.chat.titles.fastestGrowing");
  } else if (
    /(?:\bincome\b|\bearn|\bsalary\b|ingreso|salario|приход|доход|заплат)/.test(qLower) &&
    /(?:fixed|recurr|regular|fijo|периодич|повтарящ|фиксиран|постоян)/.test(qLower)
  ) {
    title = tr("ai.chat.titles.recurringIncome");
  } else if (
    /(?:\bincome\b|\bearn|\bsalary\b|ingreso|salario|приход|доход|заплат)/.test(qLower) &&
    /(?:additional|variable|extra|bonus|one-time|adicional|puntual|допълнител|променлив|извънред|еднократ)/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.additionalIncome");
  } else if (
    /(?:additional|variable|extra|one-time|adicional|puntual|допълнител|променлив)/.test(
      qLower
    ) &&
    /(?:разход|expense|gasto)/.test(qLower)
  ) {
    title = tr("ai.chat.titles.additionalExpenses");
  } else if (/повтарящ|периодич|фиксиран|recurr|subscription|suscripc/.test(qLower)) {
    title = tr("ai.chat.titles.recurringExpenses");
  } else if (/среден|средно|средния|average|avg|promedio|medio/.test(qLower)) {
    title = tr("ai.chat.titles.avgMonthly");
  } else if (
    /коя\s+категория|категория.*най-много|which\s+category|highest\s+category|qu[eé]\s+categor[ií]a|categor[ií]a.*cuesta\s+m[aá]s/.test(
      qLower
    )
  ) {
    title = tr("ai.chat.titles.topCategory");
  } else if (/най-голям|най-голем|largest|biggest|highest|mayores\s+gastos/.test(qLower)) {
    title = tr("ai.chat.titles.largestExpenses");
  } else if (/бюджет|лимит|budget|limit|presupuesto|l[ií]mite/.test(qLower)) {
    title = tr("ai.chat.titles.budgetExecution");
  } else if (/приход|заплат|доход|income|salary|ingreso|salario/.test(qLower)) {
    title = tr("ai.chat.titles.income");
  } else if (/lidl|лидл/i.test(qLower)) {
    title = tr("ai.chat.titles.lidl");
  } else if (/kaufland|кауфланд/i.test(qLower)) {
    title = tr("ai.chat.titles.kaufland");
  } else if (/billa|билла|била/i.test(qLower)) {
    title = tr("ai.chat.titles.billa");
  } else if (/кафе|coffee|caf[eé]|starbucks/i.test(qLower)) {
    title = tr("ai.chat.titles.coffee");
  } else if (/горив|бензин|дизел|fuel|combustible|gasolina|omv|shell|lukoil/i.test(qLower)) {
    title = tr("ai.chat.titles.fuel");
  } else {
    const quotedTopic = res.answer.match(/„([^„“”"]+)["“”]|"([^"]+)"/);
    const extracted = quotedTopic?.[1] || quotedTopic?.[2];
    if (extracted && extracted.length < 40) {
      title = tr("ai.chat.titles.expensesTopic", { topic: extracted });
    }
  }

  if (title === tr("ai.chat.titles.default") && res.matchedScope?.label) {
    title = res.matchedScope.label;
  }

  let heroValue: string | undefined;
  if (
    typeof res.totalMatchedAmount === "number" &&
    (res.totalMatchedAmount !== 0 ||
      res.matchedExpenses.length > 0 ||
      Boolean(res.matchedScope))
  ) {
    if (/увелич|increas|aument/.test(qLower) && res.totalMatchedAmount > 0) {
      heroValue = `+${fmtEur(res.totalMatchedAmount)}`;
    } else {
      heroValue = fmtEur(res.totalMatchedAmount);
    }
  }

  const uniqueSources: string[] = [];
  const seen = new Set<string>();
  for (const m of res.matchedExpenses) {
    const rawLabel = (m.merchantOrCategory || m.categoryName || "").trim();
    const label = rawLabel ? translateCategoryName(rawLabel, language) : "";
    if (label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      uniqueSources.push(label);
    }
    if (uniqueSources.length >= 6) break;
  }

  let heroSubtitle: string | undefined;
  if (res.matchedExpenses.length > 0 && /спест|save|ahorr/.test(qLower)) {
    heroSubtitle = `${res.matchedExpenses.length} ${
      res.matchedExpenses.length === 1
        ? tr("ai.chat.txSingular")
        : tr("ai.chat.txPlural")
    }`;
  } else if (res.matchedExpenses.length > 0) {
    heroSubtitle = `${res.matchedExpenses.length} ${
      res.matchedExpenses.length === 1
        ? tr("common.entriesSingular")
        : tr("common.entriesPlural")
    }`;
  } else if (res.matchedScope) {
    heroSubtitle = `${res.matchedScope.count} ${
      res.matchedScope.count === 1
        ? tr("common.entriesSingular")
        : tr("common.entriesPlural")
    }`;
  }

  return {
    title,
    heroValue,
    heroSubtitle,
    foundIn: uniqueSources,
  };
}

/**
 * Normalizes plural/category phrasings in the UI dispatcher so suggested prompt
 * chips always map cleanly without modifying aiChatEngine or aiAnalysisEngine.
 */
function runChatQuerySafely(
  rawQuestion: string,
  monthlyData: Record<string, MonthlyRecord>,
  globalSavings: IncomeItem[],
  language: SupportedLanguage,
  currentMonth?: string
): {
  response: AiChatResponse;
  titleOverride?: string;
} {
  const qLower = rawQuestion.toLowerCase();
  const tr = (key: string, params?: Record<string, string | number>) =>
    translateKey(key, params, language);

  // 1. Plural "най-големите" -> canonical "най-голям" so INTENT 6 triggers identically
  const normalizedForEngine = rawQuestion
    .replace(/най-голем(?:и|ите)?/gi, "най-голям")
    .replace(/най-висок(?:и|ите)?/gi, "най-висок")
    .replace(/най-скъп(?:и|ите)?/gi, "най-скъп");

  const engineResult = answerFinancialChatQuestion(
    normalizedForEngine,
    monthlyData,
    globalSavings,
    currentMonth,
    language
  );

  // 2. Category-ranking prompt support when user asks "Коя категория ми струва най-много?"
  if (
    engineResult.matchedExpenses.length === 0 &&
    /(?:коя\s+категория|категория.*най-много|най-скъпа\s+категория|which\s+category|highest\s+category|most\s+expensive\s+category|qu[eé]\s+categor[ií]a|categor[ií]a.*cuesta\s+m[aá]s)/i.test(
      qLower
    )
  ) {
    const activeKey = resolveActiveMonthKey(monthlyData, currentMonth);
    const hasAllKeyword = /(?:всички|общо|цялата|all\s*time|all\s*months|todos\s+los\s+meses)/i.test(qLower);
    const targetEntries = hasAllKeyword
      ? Object.entries(monthlyData || {})
      : monthlyData[activeKey]
      ? [[activeKey, monthlyData[activeKey]] as [string, MonthlyRecord]]
      : Object.entries(monthlyData || {}).slice(-1);

    const byCat: Record<string, number> = {};
    let grandTotal = 0;

    targetEntries.forEach(([, rec]) => {
      const items = getAllExpensesFromRecord(rec);
      items.forEach((it) => {
        const cat = it.categoryName || "Други";
        byCat[cat] = (byCat[cat] || 0) + it.matchedAmount;
        grandTotal += it.matchedAmount;
      });
    });

    const ranked = Object.entries(byCat)
      .map(([cat, sum]) => ({ cat, sum }))
      .filter((x) => x.sum > 0)
      .sort((a, b) => b.sum - a.sum);

    if (ranked.length > 0) {
      const top = ranked[0];
      const topDisplay = translateCategoryName(top.cat, language);
      const share = grandTotal > 0 ? (top.sum / grandTotal) * 100 : 0;
      const periodLabel = hasAllKeyword
        ? tr("ai.chat.allMonthsCount", { count: targetEntries.length })
        : formatLocalizedMonthYear(targetEntries[0]?.[0] || activeKey, language);

      return {
        titleOverride: tr("ai.chat.catRankTitle"),
        response: {
          answer: tr("ai.chat.catRankAnswer", {
            category: topDisplay,
            amount: fmtEur(top.sum),
            share: share.toFixed(1),
          }),
          calculation: ranked
            .slice(0, 4)
            .map((r) => `${translateCategoryName(r.cat, language)}: ${fmtEur(r.sum)}`)
            .join(" · "),
          timeRangeLabel: periodLabel,
          matchedExpenses: ranked.map((r, idx) => ({
            id: `cat_rank_${idx}_${r.cat}`,
            monthKey: periodLabel,
            date: grandTotal > 0 ? `${((r.sum / grandTotal) * 100).toFixed(1)}%` : "0%",
            merchantOrCategory: translateCategoryName(r.cat, language),
            categoryName: tr("ai.chat.catRankCategoryLabel"),
            expenseAmount: parseFloat(r.sum.toFixed(2)),
            matchedAmount: parseFloat(r.sum.toFixed(2)),
            matchedKind: "category",
            matchedSnippet:
              grandTotal > 0
                ? tr("ai.chat.catRankSnippet", {
                    pct: ((r.sum / grandTotal) * 100).toFixed(1),
                    total: fmtEur(grandTotal),
                  })
                : undefined,
          })),
          totalMatchedAmount: parseFloat(top.sum.toFixed(2)),
        },
      };
    }
  }

  return { response: engineResult };
}

export const AiChatSection: React.FC<AiChatSectionProps> = ({
  monthlyData,
  globalSavings,
  currentMonth,
  onOpenRecord,
  externalPromptRequest,
  onConsumeExternalPrompt,
  onOpenSubscriptionUsage,
}) => {
  const { t, language } = useI18n();
  const {
    snapshot,
    canUse,
    checkAi,
    consumeAiAuthoritative,
    refundAi,
    isEntitlementLoading,
    entitlementError,
  } = useSubscription();
  const [isSubmittingAi, setIsSubmittingAi] = useState(false);
  const inFlightAiRef = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [uiStates, setUiStates] = useState<Record<string, MessageUiState>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [inspectingTarget, setInspectingTarget] =
    useState<AiChatOpenRecordTarget | null>(null);
  const [aiGateNotice, setAiGateNotice] = useState<FeatureAccessCheckResult | null>(null);
  const [isTrialDialogOpen, setIsTrialDialogOpen] = useState(false);
  const [isInventoryPremiumDialogOpen, setIsInventoryPremiumDialogOpen] = useState(false);
  const [pendingMonthlyReviewOnTrial, setPendingMonthlyReviewOnTrial] = useState(false);

  const isChatPlanBlocked =
    !canUse("aiChat") && !isEntitlementLoading && !entitlementError;
  const currentChatAccess = checkAi("ai_chat");
  const currentReviewAccess = checkAi("monthly_review");
  const isAiStopped = Boolean(
    snapshot.aiEmergencyStop ||
      currentChatAccess.reason === "service_unavailable" ||
      currentReviewAccess.reason === "service_unavailable"
  );

  const sectionRef = useRef<HTMLElement>(null);
  const lastExternalNonceRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Scroll chat container smoothly to bottom whenever a message is added
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el && messages.length > 0) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages.length]);

  // Close optional chat menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen]);

  // Auto-resize textarea up to ~128px
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 128)}px`;
  }, [input]);

  const copyToClipboard = async (text: string): Promise<boolean> => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand fallback inside restricted iframes/contexts
      }
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const getScopeLabelKey = (kind: NonNullable<AiChatResponse["matchedScope"]>["kind"]) => {
    switch (kind) {
      case "incomeCategory":
        return "ai.chat.matchedIncomeCategoryLabel";
      case "budget":
        return "ai.chat.matchedBudgetLabel";
      case "goal":
        return "ai.chat.matchedGoalLabel";
      case "type":
        return "ai.chat.matchedTypeLabel";
      default:
        return "ai.chat.matchedCategoryLabel";
    }
  };

  const buildCopyableResponseText = (msg: ChatMessage): string => {
    const res = msg.response;
    const lines: string[] = [];
    if (msg.title) lines.push(msg.title);
    lines.push(res?.answer || msg.text);
    if (res?.matchedScope) {
      lines.push(`${t(getScopeLabelKey(res.matchedScope.kind))} ${res.matchedScope.label}`);
      lines.push(`${t("ai.chat.recordsFoundLabel")} ${res.matchedScope.count}`);
    }
    if (res?.timeRangeLabel) {
      lines.push(`${t("ai.chat.periodLabel")} ${res.timeRangeLabel}`);
    }
    if (res?.calculation && res.calculation !== "—") {
      lines.push(`${t("ai.chat.detailedSummary")}: ${res.calculation}`);
    }
    return lines.filter(Boolean).join("\n");
  };

  const handleCopyResponse = async (msg: ChatMessage) => {
    const textToCopy = buildCopyableResponseText(msg);
    if (!textToCopy) return;
    const copied = await copyToClipboard(textToCopy);
    if (!copied) return;
    setCopiedMsgId(msg.id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMsgId((cur) => (cur === msg.id ? null : cur));
    }, 2000);
  };

  const toggleUiFlag = (msgId: string, key: keyof MessageUiState) => {
    setUiStates((prev) => {
      const cur = prev[msgId] || {
        showDetails: false,
        showChart: false,
        showAllRecords: false,
      };
      return {
        ...prev,
        [msgId]: {
          ...cur,
          [key]: !cur[key],
        },
      };
    });
  };

  const appendConversationTurn = (
    displayQuestion: string,
    response: AiChatResponse,
    titleOverride?: string
  ) => {
    const nowTime = new Date().toLocaleTimeString(getIntlLocale(language), {
      hour: "2-digit",
      minute: "2-digit",
    });

    const presentation = deriveResponsePresentation(
      displayQuestion,
      response,
      language
    );
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const userMsg: ChatMessage = {
      id: `u_${uid}`,
      role: "user",
      text: displayQuestion,
      timestamp: nowTime,
    };

    const assistantMsg: ChatMessage = {
      id: `a_${uid}`,
      role: "assistant",
      text: response.answer,
      timestamp: nowTime,
      questionAsked: displayQuestion,
      title: titleOverride || presentation.title,
      heroValue: presentation.heroValue,
      heroSubtitle: presentation.heroSubtitle,
      foundIn: presentation.foundIn,
      response,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
  };

  const executeChatPrompt = async (
    rawText: string,
    feature: AiFeatureCategory = "ai_chat",
    clearInputOnRun = false
  ) => {
    const q = rawText.trim();
    if (!q || inFlightAiRef.current) return;

    const access = checkAi(feature);
    if (!access.allowed) {
      if (access.reason === "plan_restricted") {
        setAiGateNotice(null);
        if (feature === "inventory_ai") {
          setPendingMonthlyReviewOnTrial(false);
          setIsInventoryPremiumDialogOpen(true);
          return;
        }
        setPendingMonthlyReviewOnTrial(feature === "monthly_review");
        setIsTrialDialogOpen(true);
        return;
      }
      setAiGateNotice(access);
      return;
    }

    inFlightAiRef.current = true;
    setIsSubmittingAi(true);
    let reservedRequestId: string | undefined;
    try {
      const consumed = await consumeAiAuthoritative(feature, {
        source: "ai_chat_section",
      });
      if (!consumed.allowed || !consumed.consumed) {
        setAiGateNotice(consumed);
        return;
      }
      reservedRequestId = consumed.requestId;
      setAiGateNotice(null);
      const { response, titleOverride } = runChatQuerySafely(
        q,
        monthlyData,
        globalSavings,
        language,
        currentMonth
      );

      appendConversationTurn(q, response, titleOverride);

      if (clearInputOnRun) {
        setInput("");
        if (textareaRef.current) {
          textareaRef.current.style.height = "auto";
        }
      }
    } catch (err) {
      if (reservedRequestId) {
        await refundAi(reservedRequestId, feature, "execution_failed");
      }
      console.warn("[AiChatSection] Execution failed:", err);
    } finally {
      inFlightAiRef.current = false;
      setIsSubmittingAi(false);
    }
  };

  const handleSubmitChat = (
    overrideText?: string,
    feature: AiFeatureCategory = "ai_chat"
  ) => {
    const q = (overrideText ?? input).trim();
    if (!q || inFlightAiRef.current) return;
    const resolvedFeature: AiFeatureCategory =
      feature === "ai_chat" &&
      /(?:склад|инвентар|inventory|pantry|stock|expir|запаси|provisions|vorrat|scorte|estoque)/i.test(
        q
      )
        ? "inventory_ai"
        : feature;
    void executeChatPrompt(q, resolvedFeature, !overrideText);
  };

  useEffect(() => {
    if (!externalPromptRequest) return;
    if (lastExternalNonceRef.current === externalPromptRequest.nonce) return;
    lastExternalNonceRef.current = externalPromptRequest.nonce;

    const q = externalPromptRequest.text.trim();
    if (q) {
      void executeChatPrompt(q, "monthly_review", false);
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    onConsumeExternalPrompt?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPromptRequest?.nonce]);

  const handleCompareWithLastMonth = async (sourceMsg: ChatMessage) => {
    if (inFlightAiRef.current) return;
    const access = checkAi("ai_chat");
    if (!access.allowed) {
      setAiGateNotice(access);
      return;
    }

    const baseQuestion = sourceMsg.questionAsked || "";
    const activeKey = resolveActiveMonthKey(monthlyData, currentMonth);
    const parts = activeKey.trim().split(/\s+/);
    const activeM = parts[0] || MONTHS_BG[new Date().getMonth()];
    const activeY = parseInt(parts[1] || String(new Date().getFullYear()), 10);
    const prev = getPreviousMonthAndYear(activeM, activeY);
    const prevKey = `${prev.prevMonth} ${prev.prevYear}`;
    const activeLabel = formatLocalizedMonthYear(activeKey, language);
    const prevLabel = formatLocalizedMonthYear(prevKey, language);

    const qLower = baseQuestion.toLowerCase();
    const isSpecificSubject =
      /(?:цигар|cigaret|tabac|lidl|kaufland|billa|кафе|coffee|caf[eé]|горив|fuel|combustible|ток|electric|luz)/i.test(
        qLower
      );

    if (isSpecificSubject) {
      inFlightAiRef.current = true;
      setIsSubmittingAi(true);
      let reservedRequestId: string | undefined;
      try {
        const consumed = await consumeAiAuthoritative("ai_chat", {
          source: "ai_chat_compare",
        });
        if (!consumed.allowed || !consumed.consumed) {
          setAiGateNotice(consumed);
          return;
        }
        reservedRequestId = consumed.requestId;
        setAiGateNotice(null);
      // Query the exact same subject in current vs previous month cleanly
      const cleanedSubject = baseQuestion
        .replace(
          /(?:този\s+месец|миналия\s+месец|тази\s+година|миналата\s+година|последните\s+\d+\s+месеца?|this\s+month|last\s+month|este\s+mes|el\s+mes\s+pasado|mes\s+pasado|през\s+[а-яa-z]+|\?)/gi,
          ""
        )
        .trim();

      const curRes = answerFinancialChatQuestion(
        `${cleanedSubject} ${language === "bg" ? "този месец" : language === "es" ? "este mes" : "this month"}`,
        monthlyData,
        globalSavings,
        activeKey,
        language
      );
      const prevRes = answerFinancialChatQuestion(
        `${cleanedSubject} ${language === "bg" ? "миналия месец" : language === "es" ? "mes pasado" : "last month"}`,
        monthlyData,
        globalSavings,
        activeKey,
        language
      );

      const curVal = curRes.totalMatchedAmount || 0;
      const prevVal = prevRes.totalMatchedAmount || 0;
      const diff = curVal - prevVal;
      const pct =
        prevVal > 0 ? (diff / prevVal) * 100 : curVal > 0 ? 100 : 0;
      const sign = diff > 0 ? "+" : "";

      const summary =
        diff === 0
          ? t("ai.chat.compareNoChange", {
              prev: prevLabel,
              curVal: fmtEur(curVal),
            })
          : diff > 0
          ? t("ai.chat.compareHigher", {
              cur: activeLabel,
              curVal: fmtEur(curVal),
              diff: fmtEur(diff),
              pct: pct.toFixed(0),
              prev: prevLabel,
              prevVal: fmtEur(prevVal),
            })
          : t("ai.chat.compareLower", {
              cur: activeLabel,
              curVal: fmtEur(curVal),
              diff: fmtEur(Math.abs(diff)),
              pct: pct.toFixed(0),
              prev: prevLabel,
              prevVal: fmtEur(prevVal),
            });

      const comparisonResponse: AiChatResponse = {
        answer: summary,
        calculation: `${prevLabel}: ${fmtEur(prevVal)} → ${activeLabel}: ${fmtEur(curVal)} (${sign}${fmtEur(diff)})`,
        timeRangeLabel: `${prevLabel} → ${activeLabel}`,
        matchedExpenses: [
          {
            id: `cmp_cur_${Date.now()}`,
            monthKey: activeLabel,
            date: activeLabel,
            merchantOrCategory: activeLabel,
            categoryName: t("ai.chat.compareCurPeriodLabel"),
            expenseAmount: curVal,
            matchedAmount: curVal,
            matchedKind: "category",
            matchedSnippet: t("ai.chat.compareRecordsCount", {
              count: curRes.matchedExpenses.length,
            }),
          },
          {
            id: `cmp_prev_${Date.now()}`,
            monthKey: prevLabel,
            date: prevLabel,
            merchantOrCategory: prevLabel,
            categoryName: t("ai.chat.comparePrevPeriodLabel"),
            expenseAmount: prevVal,
            matchedAmount: prevVal,
            matchedKind: "category",
            matchedSnippet: t("ai.chat.compareRecordsCount", {
              count: prevRes.matchedExpenses.length,
            }),
          },
        ],
        totalMatchedAmount: parseFloat(Math.abs(diff).toFixed(2)),
      };

      const titlePrefix = sourceMsg.title
        ? t("ai.chat.compareTitleSuffix", { title: sourceMsg.title })
        : t("ai.chat.compareTitleDefault");
        appendConversationTurn(
          t("ai.chat.compareSamePrompt", {
            subject: sourceMsg.title || baseQuestion,
          }),
          comparisonResponse,
          titlePrefix
        );
        return;
      } catch (err) {
        if (reservedRequestId) {
          await refundAi(reservedRequestId, "ai_chat", "execution_failed");
        }
        console.warn("[AiChatSection] Compare failed:", err);
        return;
      } finally {
        inFlightAiRef.current = false;
        setIsSubmittingAi(false);
      }
    }

    // Otherwise run the full MoM category comparison
    handleSubmitChat(
      language === "bg"
        ? "Кои категории се увеличиха спрямо миналия месец?"
        : language === "es"
        ? "¿Qué categorías aumentaron respecto al mes pasado?"
        : "Which categories increased compared to last month?"
    );
  };

  const buildChartRows = (res: AiChatResponse) => {
    if (res.isZeroMatch || res.matchedExpenses.length === 0) {
      return [];
    }

    const grouped: Record<string, { value: number; categoryName: string }> = {};
    const distinctLabels = new Set(
      res.matchedExpenses.map((m) => m.merchantOrCategory || m.categoryName)
    );
    const groupByMonth = distinctLabels.size === 1 && res.matchedExpenses.length >= 2;

    res.matchedExpenses.forEach((m) => {
      const key = groupByMonth
        ? m.monthKey || m.date || m.merchantOrCategory
        : m.merchantOrCategory || m.categoryName;
      if (!grouped[key]) {
        grouped[key] = { value: 0, categoryName: m.categoryName || key };
      }
      grouped[key].value += Math.abs(m.matchedAmount);
    });

    const rawRows = Object.entries(grouped)
      .map(([label, info]) => ({
        label: groupByMonth
          ? formatLocalizedMonthYear(label, language)
          : translateCategoryName(label, language),
        value: parseFloat(info.value.toFixed(2)),
        color: getCategoryColor(info.categoryName),
      }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);

    const total = rawRows.reduce((s, r) => s + r.value, 0);
    return rawRows.slice(0, 8).map((r) => ({
      ...r,
      percentage: total > 0 ? parseFloat(((r.value / total) * 100).toFixed(1)) : 0,
    }));
  };

  const buildRecordsList = (res: AiChatResponse) => {
    if (res.matchedExpenses.length > 0) {
      return {
        label: t("ai.chat.allRecordsCount", {
          count: res.matchedExpenses.length,
        }),
        rows: res.matchedExpenses,
      };
    }
    return {
      label: t("ai.chat.allRecordsCount", { count: 0 }),
      rows: [],
    };
  };

  const activePeriodTotal = (() => {
    const activeKey = resolveActiveMonthKey(monthlyData, currentMonth);
    return calculateMonthExpenses(monthlyData[activeKey]);
  })();

  return (
    <section
      ref={sectionRef}
      id="ai-chat-section"
      aria-label={t("ai.chat.sectionAria")}
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col overflow-hidden transition-colors"
    >
      {/* Clean Minimal Top Bar */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base truncate">
              {t("ai.chat.welcomeTitle")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {currentMonth
                ? t("ai.chat.activePeriod", {
                    period: formatLocalizedMonthYear(currentMonth, language),
                  })
                : t("ai.chat.defaultSubtitle")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={
              isSubmittingAi ||
              isAiStopped ||
              currentReviewAccess.reason === "limit_reached" ||
              currentReviewAccess.reason === "service_unavailable"
            }
            onClick={() => {
              if (isAiStopped) return;
              if (currentReviewAccess.reason === "plan_restricted") {
                setPendingMonthlyReviewOnTrial(true);
                setIsTrialDialogOpen(true);
                return;
              }
              handleSubmitChat(t("ai.monthlyReviewPrompt"), "monthly_review");
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{t("ai.monthlyReviewBtn")}</span>
          </button>

          {/* Unobtrusive Chat Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={t("ai.chat.chatOptionsAria")}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 z-30"
            >
              <button
                type="button"
                role="menuitem"
                disabled={messages.length === 0}
                onClick={() => {
                  setMessages([]);
                  setUiStates({});
                  setMenuOpen(false);
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>{t("ai.chat.newConversation")}</span>
              </button>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Main Conversation Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-[340px] max-h-[580px] overflow-y-auto px-4 sm:px-6 py-5"
      >
        {isChatPlanBlocked ? (
          <FeatureGateNotice
            check={currentChatAccess}
            onOpenSubscriptionUsage={onOpenSubscriptionUsage}
          />
        ) : messages.length === 0 ? (
          /* Friendly Empty State */
          <div className="py-4 sm:py-8 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
              <Sparkles className="w-6 h-6" />
            </div>

            <h4 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
              {t("ai.chat.emptyTitle")}
            </h4>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mt-2 leading-relaxed">
              {t("ai.chat.emptySubtitle")}
            </p>

            {!currentChatAccess.allowed && (
              <div className="w-full max-w-2xl mt-5 text-left">
                {isAiStopped ? (
                  <div
                    role="status"
                    className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 p-3.5 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-100 leading-relaxed">
                      {t("adminEmergencyControls.serviceUnavailableUserMessage")}
                    </p>
                  </div>
                ) : (
                  <FeatureGateNotice
                    check={currentChatAccess}
                    compact
                    onOpenSubscriptionUsage={onOpenSubscriptionUsage}
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-2xl mt-7 text-left">
              {RESOURCES[language].ai.chat.suggestedQuestions.map((suggestion: string) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={!currentChatAccess.allowed || isAiStopped}
                  onClick={() => handleSubmitChat(suggestion)}
                  className="min-h-[44px] px-4 py-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 text-xs sm:text-sm font-medium flex items-center justify-between gap-2.5 transition-all cursor-pointer group"
                >
                  <span className="leading-snug">{suggestion}</span>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Continuous Multi-Turn Chat Thread */
          <div className="space-y-6 max-w-3xl mx-auto">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex flex-col items-end">
                    <div className="max-w-[88%] sm:max-w-[75%] bg-indigo-600 text-white px-4 py-2.5 rounded-2xl rounded-br-sm text-sm font-medium leading-relaxed shadow-xs">
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
                      {msg.timestamp}
                    </span>
                  </div>
                );
              }

              const res = msg.response;
              const state = uiStates[msg.id] || {
                showDetails: false,
                showChart: false,
                showAllRecords: false,
              };
              const chartRows = res ? buildChartRows(res) : [];
              const chartMax = chartRows.reduce((m, r) => Math.max(m, r.value), 0);
              const recordsBundle = res ? buildRecordsList(res) : { label: "", rows: [] };

              return (
                <div key={msg.id} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 rounded-2xl rounded-tl-sm p-3.5 sm:p-5 space-y-4 overflow-hidden min-w-0">
                      {/* Answer Heading + Highlighted Total */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                          <h4 className="text-sm font-semibold text-slate-600 dark:text-slate-300 break-words min-w-0">
                            {msg.title || t("ai.chat.fallbackTitle")}
                          </h4>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                            {msg.timestamp}
                          </span>
                        </div>

                        {msg.heroValue && (
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-1.5 min-w-0">
                            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums break-all">
                              {msg.heroValue}
                            </span>
                            {msg.heroSubtitle && (
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 break-words">
                                {msg.heroSubtitle}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed mt-2 break-words whitespace-pre-line">
                          {res?.answer || msg.text}
                        </p>
                      </div>

                      {/* Matched Scope, Found In & Clean Period Metadata */}
                      {((msg.foundIn && msg.foundIn.length > 0) ||
                        res?.timeRangeLabel ||
                        res?.matchedScope) && (
                        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs min-w-0">
                          {res?.matchedScope && (
                            <div className="min-w-0 space-y-1">
                              <div>
                                <span className="block text-slate-500 dark:text-slate-400 font-medium">
                                  {t(getScopeLabelKey(res.matchedScope.kind))}
                                </span>
                                <span className="text-slate-800 dark:text-slate-100 font-semibold break-words block">
                                  {res.matchedScope.label}
                                </span>
                              </div>
                              <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                                <span className="text-slate-500 dark:text-slate-400">
                                  {t("ai.chat.recordsFoundLabel")}{" "}
                                </span>
                                <strong className="text-slate-800 dark:text-slate-100">
                                  {res.matchedScope.count}
                                </strong>
                              </div>
                            </div>
                          )}

                          {!res?.matchedScope && msg.foundIn && msg.foundIn.length > 0 && (
                            <div className="min-w-0">
                              <span className="block text-slate-500 dark:text-slate-400 font-medium mb-1">
                                {t("ai.chat.foundInLabel")}
                              </span>
                              <ul className="space-y-0.5 text-slate-800 dark:text-slate-100 font-medium">
                                {msg.foundIn.map((source) => (
                                  <li key={source} className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-indigo-500 dark:text-indigo-400 shrink-0" aria-hidden="true">
                                      •
                                    </span>
                                    <span className="truncate">{source}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {res?.timeRangeLabel && (
                            <div className="min-w-0">
                              <span className="block text-slate-500 dark:text-slate-400 font-medium mb-1">
                                {t("ai.chat.periodLabel")}
                              </span>
                              <span className="text-slate-800 dark:text-slate-100 font-semibold break-words block">
                                {res.timeRangeLabel}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Expandable Details Breakdown */}
                      {state.showDetails && res && (
                        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2 text-xs min-w-0">
                          <span className="block font-semibold text-slate-700 dark:text-slate-200">
                            {t("ai.chat.detailedSummary")}
                          </span>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums break-words">
                            {res.calculation}
                          </p>
                          {res.matchedExpenses.length > 0 && (
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
                              <span>
                                {t("ai.chat.totalFound")}{" "}
                                <strong className="text-slate-800 dark:text-slate-200">{res.matchedExpenses.length}</strong>
                              </span>
                              {typeof res.totalMatchedAmount === "number" && res.matchedExpenses.length > 1 && (
                                <span>
                                  {t("ai.chat.avgPerRecord")}{" "}
                                  <strong className="text-slate-800 dark:text-slate-200">
                                    {fmtEur(res.totalMatchedAmount / res.matchedExpenses.length)}
                                  </strong>
                                </span>
                              )}
                              {activePeriodTotal > 0 && typeof res.totalMatchedAmount === "number" && (
                                <span>
                                  {t("ai.chat.shareOfMonthly")}{" "}
                                  <strong className="text-slate-800 dark:text-slate-200">
                                    {Math.min(100, (res.totalMatchedAmount / activePeriodTotal) * 100).toFixed(1)}%
                                  </strong>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Expandable Inline Chart */}
                      {state.showChart && chartRows.length > 0 && (
                        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {t("ai.chat.valueDistribution")}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                              {chartRows.length}{" "}
                              {chartRows.length === 1
                                ? t("ai.chat.elementSingular")
                                : t("ai.chat.elementPlural")}
                            </span>
                          </div>
                          <div className="space-y-2">
                            {chartRows.map((row) => {
                              const pctWidth = chartMax > 0 ? Math.max(4, (row.value / chartMax) * 100) : 0;
                              return (
                                <div key={row.label} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs gap-2">
                                    <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium truncate">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: row.color }}
                                      />
                                      <span className="truncate">{row.label}</span>
                                    </span>
                                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                                      <span className="text-slate-500 dark:text-slate-400 font-medium mr-2">
                                        {row.percentage.toFixed(1)}%
                                      </span>
                                      {fmtEur(row.value)}
                                    </span>
                                  </div>
                                  <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-700/70 overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{ width: `${pctWidth}%`, backgroundColor: row.color }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Expandable Complete Records List */}
                      {state.showAllRecords && res && (
                        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2">
                          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {recordsBundle.label}
                          </span>
                          {recordsBundle.rows.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {res.isZeroMatch || res.matchedScope
                                ? t("ai.chat.noMatchingRecords")
                                : t("ai.chat.noExpensesPeriod")}
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60 bg-white dark:bg-slate-900/90 rounded-xl border border-slate-200/80 dark:border-slate-700/70 max-h-72 overflow-y-auto">
                              {recordsBundle.rows.map((item, idx) => {
                                const recordTarget = resolveUnderlyingTransactionTarget(
                                  item,
                                  monthlyData,
                                  globalSavings
                                );

                                return (
                                  <div
                                    key={`${item.id}_${idx}`}
                                    onClick={
                                      recordTarget
                                        ? () => setInspectingTarget(recordTarget)
                                        : undefined
                                    }
                                    className={`px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs ${
                                      recordTarget
                                        ? "cursor-pointer hover:bg-indigo-50/60 dark:hover:bg-indigo-950/35 transition-colors group"
                                        : ""
                                    }`}
                                    title={recordTarget ? t("ai.clickForDetailsHint") : undefined}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                                        {translateCategoryName(item.merchantOrCategory, language)}
                                        <span className="font-normal text-slate-500 dark:text-slate-400">
                                          {" "}· {translateCategoryName(item.categoryName, language)}
                                          {item.date
                                            ? ` · ${formatLocalizedMonthYear(item.date, language)}`
                                            : ""}
                                        </span>
                                      </div>
                                      {item.matchedSnippet && (
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                                          {item.matchedSnippet}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-2.5 shrink-0">
                                      <div className="text-right tabular-nums">
                                        <span className="font-bold text-slate-900 dark:text-white">
                                          {fmtEur(item.matchedAmount)}
                                        </span>
                                        {item.matchedKind === "item" &&
                                          Math.abs(item.expenseAmount - item.matchedAmount) >
                                            0.01 && (
                                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                                              {t("ai.chat.receiptTotalTag", {
                                                amount: fmtEur(item.expenseAmount),
                                              })}
                                            </span>
                                          )}
                                      </div>
                                      {recordTarget && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setInspectingTarget(recordTarget);
                                          }}
                                          aria-label={`${t("common.details")}: ${translateCategoryName(
                                            item.merchantOrCategory,
                                            language
                                          )}`}
                                          className="min-h-[30px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer shrink-0"
                                        >
                                          <span>{t("common.details")}</span>
                                          <ChevronRight className="w-3 h-3 shrink-0" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Quick Follow-Up Actions */}
                      <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleUiFlag(msg.id, "showDetails")}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer border ${
                            state.showDetails
                              ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                              : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <ListFilter className="w-3.5 h-3.5" />
                          <span>{t("ai.chat.showDetails")}</span>
                          {state.showDetails ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isSubmittingAi || !currentChatAccess.allowed || isAiStopped}
                          onClick={() => handleCompareWithLastMonth(msg)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <GitCompareArrows className="w-3.5 h-3.5" />
                          <span>{t("ai.chat.compareLastMonth")}</span>
                        </button>

                        {chartRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleUiFlag(msg.id, "showChart")}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer border ${
                              state.showChart
                                ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            <span>{t("ai.chat.showChart")}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleUiFlag(msg.id, "showAllRecords")}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer border ${
                            state.showAllRecords
                              ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                              : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{t("ai.chat.showAllRecords")}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyResponse(msg)}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer border ${
                            copiedMsgId === msg.id
                              ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                              : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedMsgId === msg.id ? t("ai.chat.copiedBtn") : t("ai.chat.copyBtn")}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Sticky Prompt Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmitChat();
        }}
        className="p-3 sm:p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
      >
        {isAiStopped ? (
          <div className="max-w-3xl mx-auto">
            <div
              role="status"
              className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs font-medium text-amber-900 dark:text-amber-100 leading-relaxed">
                {t("adminEmergencyControls.serviceUnavailableUserMessage")}
              </p>
            </div>
          </div>
        ) : (
          (aiGateNotice || (!isChatPlanBlocked && !currentChatAccess.allowed)) && (
            <div className="max-w-3xl mx-auto">
              <FeatureGateNotice
                check={aiGateNotice || currentChatAccess}
                compact
                onOpenSubscriptionUsage={onOpenSubscriptionUsage}
                onDismiss={aiGateNotice ? () => setAiGateNotice(null) : undefined}
              />
            </div>
          )
        )}
        <div className="max-w-3xl mx-auto">
          <div
            onClick={() => {
              if (isChatPlanBlocked && !isAiStopped) {
                setPendingMonthlyReviewOnTrial(false);
                setIsTrialDialogOpen(true);
              }
            }}
            className="flex items-end gap-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus-within:border-indigo-500 dark:focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/15 rounded-2xl p-1.5 sm:p-2 transition-all"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              disabled={!currentChatAccess.allowed || isAiStopped || isSubmittingAi}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSubmitChat();
                }
              }}
              placeholder={
                isChatPlanBlocked
                  ? t("subscription.errors.aiRequiresPlus")
                  : isAiStopped || currentChatAccess.reason === "service_unavailable"
                  ? t("adminEmergencyControls.serviceUnavailableUserMessage")
                  : !currentChatAccess.allowed
                  ? t("ai.credits.noCreditsRemainingErr")
                  : t("ai.chat.inputPlaceholder")
              }
              aria-label={t("ai.chat.inputPlaceholder")}
              className="flex-1 resize-none bg-transparent px-2.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 focus:outline-none max-h-32 leading-relaxed disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <button
              type="submit"
              disabled={
                isSubmittingAi ||
                isAiStopped ||
                (!isChatPlanBlocked && (!input.trim() || !currentChatAccess.allowed))
              }
              onClick={(e) => {
                if (isChatPlanBlocked && !isAiStopped) {
                  e.preventDefault();
                  setPendingMonthlyReviewOnTrial(false);
                  setIsTrialDialogOpen(true);
                }
              }}
              aria-label={t("ai.chat.sendAria")}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
          </div>
          <div className="hidden sm:flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 mt-1.5 px-2">
            <span>{t("ai.chat.enterHint")}</span>
            {snapshot.aiEmergencyStop ? (
              <span className="font-semibold text-rose-600 dark:text-rose-400">
                {t("adminEmergencyControls.serviceUnavailableUserMessage")}
              </span>
            ) : snapshot.isAdminUnrestricted ? (
              <span className="tabular-nums font-medium text-violet-600 dark:text-violet-400">
                {t("subscription.aiRequestsLabel")}: {t("subscription.unlimitedAccess")}
              </span>
            ) : snapshot.freeCommunityMode && !snapshot.isSimulated ? (
              <span
                className={`tabular-nums font-medium ${
                  (snapshot.communityAiAvailableCredits ?? 0) > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {t("ai.credits.availableLabel")}:{" "}
                {snapshot.communityAiAvailableCredits ?? 0} /{" "}
                {snapshot.communityAiEarnedCredits ?? 0}
              </span>
            ) : snapshot.aiLimit > 0 && Number.isFinite(snapshot.aiLimit) && (
              <span className="tabular-nums">
                {t("subscription.aiRequestsLabel")}: {snapshot.record.ai_requests_used} / {snapshot.aiLimit}
              </span>
            )}
          </div>
        </div>
      </form>

      {/* Trial Opt-In Dialog */}
      <TrialUpgradeDialog
        isOpen={isTrialDialogOpen}
        onClose={() => {
          setIsTrialDialogOpen(false);
          setPendingMonthlyReviewOnTrial(false);
        }}
        onTrialStarted={() => {
          setIsTrialDialogOpen(false);
          if (pendingMonthlyReviewOnTrial) {
            setPendingMonthlyReviewOnTrial(false);
            handleSubmitChat(t("ai.monthlyReviewPrompt"), "monthly_review");
          }
        }}
        onOpenSubscriptionUsage={onOpenSubscriptionUsage}
      />

      {/* Premium Feature Gate Dialog for Inventory AI */}
      <PremiumFeatureDialog
        isOpen={isInventoryPremiumDialogOpen}
        variant="inventory"
        onClose={() => setIsInventoryPremiumDialogOpen(false)}
        onUpgradeToPremium={onOpenSubscriptionUsage}
      />

      {/* In-Place Transaction Details Overlay (preserves exact AI Chat position & context) */}
      <AiChatTransactionDetailsModal
        target={inspectingTarget}
        monthlyData={monthlyData}
        globalSavings={globalSavings}
        onClose={() => setInspectingTarget(null)}
        onEdit={onOpenRecord}
      />
    </section>
  );
};
