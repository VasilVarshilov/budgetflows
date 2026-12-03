import { MonthlyRecord, IncomeItem, ExpenseItem, ExpenseStatus, ReceiptItemDetail, RepeatFrequency } from "@/types";
import { parseExpenseNote } from "./expenseFormatter";
import { loadBudgets, calculateAllBudgetsStatus } from "./budgetStorage";
import { loadStoredCategories, loadStoredIncomeCategories } from "./categoryStorage";
import { getStoredElectricityHistory } from "./electricityStorage";
import { getExpenseStatus, isRecordCompleted } from "./expenseStatus";
import { isRepeatingFrequency, normalizeRepeatValue } from "./recurrenceEngine";
import {
  computeSavingsAllocationSummary,
  getGoalProgressPercent,
  loadSavingsGoals,
} from "./savingsGoalsStorage";
import { getCalendarEventsForRange, parseLocalDateKey } from "./calendarEngine";
import {
  MONTHS_BG,
  getPreviousMonthAndYear,
  calculateMonthExpenses,
  calculateMonthIncome,
  calculateMonthSavings,
  calculateMonthElectricity,
} from "./comparisonStorage";
import {
  formatLocalizedMonthYear,
  getCurrentLanguage,
  getIntlLocale,
  translateBudgetName,
  translateCategoryName,
  translateGoalName,
} from "@/i18n/helpers";
import type { SupportedLanguage } from "@/i18n/types";

export interface AiChatMatchedExpense {
  id: string;
  monthKey: string;
  date: string;
  merchantOrCategory: string;
  categoryName: string;
  expenseAmount: number;
  matchedAmount: number;
  matchedKind:
    | "item"
    | "note"
    | "merchant"
    | "category"
    | "fixed"
    | "saving"
    | "income"
    | "electricity";
  matchedSnippet?: string;
}

export interface AiChatMatchedScope {
  kind: "category" | "incomeCategory" | "goal" | "budget" | "type";
  label: string;
  count: number;
  total?: number;
}

export interface AiChatResponse {
  answer: string;
  calculation: string;
  timeRangeLabel: string;
  matchedExpenses: AiChatMatchedExpense[];
  totalMatchedAmount?: number;
  followUpSuggestions?: string[];
  matchedScope?: AiChatMatchedScope;
  isZeroMatch?: boolean;
}

interface MonthEntry {
  key: string;
  month: string;
  year: number;
  monthIndex: number;
  record: MonthlyRecord;
}

interface IndexedExpense {
  id: string;
  monthKey: string;
  month: string;
  year: number;
  monthIndex: number;
  date: string;
  isFixed: boolean;
  isRecurring: boolean;
  status: ExpenseStatus;
  categoryId: string;
  categoryName: string;
  merchantName: string;
  note: string;
  amount: number;
  parsedItems: ReceiptItemDetail[];
  unpricedNoteLines: string[];
  rawSearchText: string;
}

interface IndexedIncome {
  id: string;
  monthKey: string;
  month: string;
  year: number;
  monthIndex: number;
  date: string;
  completed: boolean;
  isFixed: boolean;
  isRecurring: boolean;
  repeat: RepeatFrequency;
  categoryId: string;
  categoryName: string;
  note: string;
  amount: number;
}

interface SynonymGroup {
  id: string;
  labelBg: string;
  labelEn: string;
  terms: string[];
}

const SYNONYM_GROUPS: SynonymGroup[] = [
  {
    id: "cigarettes",
    labelBg: "цигари / тютюневи изделия",
    labelEn: "cigarettes / tobacco",
    terms: [
      "цигар",
      "сигар",
      "cigaret",
      "cigar",
      "tobacco",
      "тютюн",
      "iqos",
      "икос",
      "heets",
      "хийтс",
      "terea",
      "тереа",
      "vape",
      "вейп",
      "glo",
      "гло",
      "marlboro",
      "марлборо",
      "karelia",
      "карелия",
      "parliament",
      "парламент",
      "dunhill",
      "дънхил",
      "kent",
      "кент",
      "winston",
      "уинстън",
      "sobranie",
      "собрание",
      "davidoff",
      "давидоф",
      "rothmans",
      "ротманс",
      "camel",
      "lucky strike",
      "victory",
      "виктори",
      "никотин",
      "nicotine",
    ],
  },
  {
    id: "coffee",
    labelBg: "кафе и кафе напитки",
    labelEn: "coffee",
    terms: [
      "кафе",
      "coffee",
      "espresso",
      "еспресо",
      "cappuccino",
      "капучино",
      "latte",
      "лате",
      "nescafe",
      "нескафе",
      "lavazza",
      "лаваца",
      "jacobs",
      "якобс",
      "illy",
      "starbucks",
      "costa",
      "macchiato",
      "макиато",
      "americano",
      "американо",
      "кафене",
      "café",
    ],
  },
  {
    id: "fuel",
    labelBg: "гориво",
    labelEn: "fuel",
    terms: [
      "горив",
      "fuel",
      "бензин",
      "дизел",
      "газ",
      "petrol",
      "diesel",
      "gasoline",
      "lpg",
      "cng",
      "shell",
      "шел",
      "omv",
      "омв",
      "lukoil",
      "лукойл",
      "eko",
      "еко",
      "rompetrol",
      "ромпетрол",
      "gazprom",
      "газпром",
      "бензиностанц",
      "зареждане",
    ],
  },
  {
    id: "food",
    labelBg: "храна и хранителни стоки",
    labelEn: "food / groceries",
    terms: [
      "храна",
      "хранител",
      "food",
      "grocer",
      "супермаркет",
      "supermarket",
    ],
  },
  {
    id: "alcohol",
    labelBg: "алкохол / напитки",
    labelEn: "alcohol / beer / wine",
    terms: [
      "алкохол",
      "alcohol",
      "бира",
      "beer",
      "вино",
      "wine",
      "уиски",
      "whisky",
      "whiskey",
      "водка",
      "vodka",
      "ракия",
      "rakia",
    ],
  },
  {
    id: "restaurant",
    labelBg: "ресторанти и заведения",
    labelEn: "restaurants / dining",
    terms: [
      "ресторант",
      "restaurant",
      "dining",
      "обяд",
      "вечеря",
      "lunch",
      "dinner",
      "pizza",
      "пица",
      "happy",
      "хепи",
      "kfc",
      "mcdonald",
      "макдоналдс",
      "дюнер",
      "бургер",
      "burger",
    ],
  },
  {
    id: "pharmacy",
    labelBg: "аптека и лекарства",
    labelEn: "pharmacy / medicine",
    terms: [
      "аптека",
      "pharmacy",
      "лекарств",
      "медикамент",
      "medicine",
      "хапчет",
      "витамин",
      "sopharmacy",
      "софармаси",
      "subra",
      "субра",
      "remedium",
      "ремедиум",
    ],
  },
  {
    id: "electricity",
    labelBg: "ток / електроенергия",
    labelEn: "electricity",
    terms: [
      "ток",
      "електроенерг",
      "електро",
      "electric",
      "evn",
      "евн",
      "energo",
      "енерго",
      "kwh",
      "квт",
    ],
  },
  {
    id: "lidl",
    labelBg: "Lidl",
    labelEn: "Lidl",
    terms: ["lidl", "лидл", "лидъл"],
  },
  {
    id: "kaufland",
    labelBg: "Kaufland",
    labelEn: "Kaufland",
    terms: ["kaufland", "кауфланд"],
  },
  {
    id: "billa",
    labelBg: "Billa",
    labelEn: "Billa",
    terms: ["billa", "билла", "била"],
  },
  {
    id: "fantastico",
    labelBg: "Fantastico",
    labelEn: "Fantastico",
    terms: ["fantastico", "фантастико"],
  },
];

const MONTHS_EN_TO_IDX: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const MONTHS_BG_LOWER_TO_IDX: Record<string, number> = {
  януари: 0,
  яну: 0,
  февруари: 1,
  фев: 1,
  март: 2,
  мар: 2,
  април: 3,
  апр: 3,
  май: 4,
  юни: 5,
  юли: 6,
  август: 7,
  авг: 7,
  септември: 8,
  сеп: 8,
  октомври: 9,
  окт: 9,
  ноември: 10,
  ное: 10,
  декември: 11,
  дек: 11,
};

const MONTHS_ES_TO_IDX: Record<string, number> = {
  enero: 0,
  ene: 0,
  febrero: 1,
  feb: 1,
  marzo: 2,
  mar: 2,
  abril: 3,
  abr: 3,
  mayo: 4,
  junio: 5,
  jun: 5,
  julio: 6,
  jul: 6,
  agosto: 7,
  ago: 7,
  septiembre: 8,
  setiembre: 8,
  sep: 8,
  octubre: 9,
  oct: 9,
  noviembre: 10,
  nov: 10,
  diciembre: 11,
  dic: 11,
};

const STOP_WORDS = new Set([
  // English question/filler words
  "how",
  "much",
  "many",
  "did",
  "do",
  "does",
  "was",
  "were",
  "is",
  "are",
  "have",
  "has",
  "i",
  "me",
  "my",
  "money",
  "spent",
  "spend",
  "spending",
  "pay",
  "paid",
  "cost",
  "on",
  "in",
  "at",
  "for",
  "from",
  "to",
  "of",
  "the",
  "a",
  "an",
  "about",
  "what",
  "which",
  "when",
  "where",
  "show",
  "tell",
  "find",
  "total",
  "this",
  "last",
  "current",
  "selected",
  "month",
  "months",
  "year",
  "years",
  "all",
  "time",
  "compared",
  "compare",
  "during",
  "past",
  "with",
  "and",
  "or",
  "category",
  "categories",
  "cat",
  "only",
  "strictly",
  "just",
  "transactions",
  "transaction",
  "entries",
  "entry",
  "records",
  "record",
  "expenses",
  "expense",
  "items",
  "item",
  "assigned",
  "matching",
  "match",
  "list",
  "filter",
  "by",
  "under",
  "named",
  "called",
  "type",
  "report",
  "summary",
  "please",
  "give",
  "income",
  "incomes",
  "earn",
  "earned",
  "earnings",
  "receive",
  "received",
  "receiving",
  "get",
  "got",
  "overall",
  "any",
  "some",
  // Bulgarian question/filler words
  "колко",
  "каква",
  "какъв",
  "какво",
  "какви",
  "кои",
  "кой",
  "коя",
  "кое",
  "пари",
  "похарчих",
  "похарчил",
  "похарчила",
  "похарчи",
  "похарча",
  "харча",
  "похарчено",
  "похарчени",
  "платих",
  "платил",
  "платила",
  "платя",
  "съм",
  "ще",
  "струва",
  "за",
  "в",
  "във",
  "на",
  "от",
  "до",
  "с",
  "със",
  "по",
  "през",
  "този",
  "тази",
  "тези",
  "миналия",
  "миналата",
  "предходния",
  "текущия",
  "избрания",
  "месец",
  "месеца",
  "месеци",
  "година",
  "годината",
  "общо",
  "общия",
  "общата",
  "общите",
  "всички",
  "спрямо",
  "има",
  "имам",
  "имах",
  "имаме",
  "ми",
  "моите",
  "моят",
  "моя",
  "мое",
  "си",
  "са",
  "е",
  "ли",
  "се",
  "покажи",
  "намери",
  "кажи",
  "дай",
  "разход",
  "разходи",
  "разходите",
  "сума",
  "цената",
  "категория",
  "категорията",
  "категории",
  "категориите",
  "само",
  "единствено",
  "трансакции",
  "трансакция",
  "транзакции",
  "транзакция",
  "запис",
  "записи",
  "записите",
  "присвоен",
  "присвоени",
  "свързани",
  "филтрирай",
  "списък",
  "данни",
  "моля",
  "типа",
  "тип",
  "вид",
  "приход",
  "приходи",
  "приходите",
  "доход",
  "доходи",
  "доходите",
  "получих",
  "получил",
  "получила",
  "получавам",
  "получени",
  // Month words
  ...Object.keys(MONTHS_EN_TO_IDX),
  ...Object.keys(MONTHS_BG_LOWER_TO_IDX),
  ...Object.keys(MONTHS_ES_TO_IDX),
  // Spanish question/filler words
  "cuánto",
  "cuanto",
  "qué",
  "que",
  "cuál",
  "cual",
  "gasté",
  "gaste",
  "gasto",
  "gastos",
  "ingreso",
  "ingresos",
  "ahorro",
  "ahorros",
  "este",
  "esta",
  "mes",
  "meses",
  "año",
  "años",
  "pasado",
  "último",
  "ultimo",
  "últimos",
  "ultimos",
  "próxima",
  "proxima",
  "próximo",
  "proximo",
  "próximos",
  "proximos",
  "semana",
  "todos",
  "todas",
  "mostrar",
  "tengo",
  "de",
  "del",
  "en",
  "el",
  "la",
  "los",
  "las",
  "por",
  "para",
  "mi",
  "mis",
  "se",
  "me",
  "con",
  "sin",
  "categoría",
  "categoria",
  "categorías",
  "categorias",
  "solo",
  "solamente",
  "únicamente",
  "unicamente",
  "transacciones",
  "transacción",
  "transaccion",
  "registros",
  "registro",
  "entradas",
  "entrada",
  "asignados",
  "asignadas",
  "tipo",
  "lista",
  "por",
  "favor",
]);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?!¡¿.,;:"'()[\]{}«»„“]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isEnglishQuery(question: string, preferredLang?: SupportedLanguage): boolean {
  const latCount = (question.match(/[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/g) || []).length;
  const cyrCount = (question.match(/[а-яА-Я]/g) || []).length;
  if (latCount !== cyrCount) return latCount > cyrCount;
  return (preferredLang ?? getCurrentLanguage()) !== "bg";
}

function parseMonthEntries(monthlyData: Record<string, MonthlyRecord>): MonthEntry[] {
  const entries: MonthEntry[] = [];
  Object.entries(monthlyData || {}).forEach(([key, record]) => {
    const parts = key.trim().split(/\s+/);
    if (parts.length < 2) return;
    const month = parts[0];
    const year = parseInt(parts[1], 10);
    const monthIndex = MONTHS_BG.indexOf(month);
    if (isNaN(year) || monthIndex === -1 || !record) return;
    entries.push({ key, month, year, monthIndex, record });
  });
  entries.sort((a, b) => (a.year !== b.year ? a.year - b.year : a.monthIndex - b.monthIndex));
  return entries;
}

function parseSelectedMonthFallback(
  selectedMonth: string | undefined,
  entries: MonthEntry[]
): { month: string; year: number; monthIndex: number; key: string } {
  if (selectedMonth) {
    const parts = selectedMonth.trim().split(/\s+/);
    const m = parts[0];
    const y = parseInt(parts[1], 10);
    const idx = MONTHS_BG.indexOf(m);
    if (!isNaN(y) && idx !== -1) {
      return { month: m, year: y, monthIndex: idx, key: `${m} ${y}` };
    }
  }
  const now = new Date();
  const curIdx = now.getMonth();
  const curMonth = MONTHS_BG[curIdx];
  const curYear = now.getFullYear();
  const curKey = `${curMonth} ${curYear}`;
  if (entries.some((e) => e.key === curKey) || entries.length === 0) {
    return { month: curMonth, year: curYear, monthIndex: curIdx, key: curKey };
  }
  const latest = entries[entries.length - 1];
  return {
    month: latest.month,
    year: latest.year,
    monthIndex: latest.monthIndex,
    key: latest.key,
  };
}

function buildIndexedExpenses(entries: MonthEntry[]): IndexedExpense[] {
  const result: IndexedExpense[] = [];

  const pushItem = (
    entry: MonthEntry,
    item: ExpenseItem,
    isFixed: boolean,
    idxFallback: number
  ) => {
    const parsed = parseExpenseNote(item.note, item.merchantName, item.receiptItems);
    const noteText = (item.note || "").trim();
    const merchant = (parsed.merchantName || item.merchantName || "").trim();

    // Extract unpriced lines from multi-line notes (e.g. "Lidl €42\nBread\nWater\nCigarettes")
    const unpricedNoteLines: string[] = [];
    if (noteText) {
      noteText.split(/\r?\n/).forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        const alreadyPriced = /\d+[.,]\d{2}/.test(line);
        if (!alreadyPriced) {
          unpricedNoteLines.push(line);
        }
      });
    }

    const itemsSearchParts = parsed.items.map((it) => it.name);
    const rawSearchText = [
      item.categoryName,
      merchant,
      noteText,
      ...itemsSearchParts,
    ]
      .filter(Boolean)
      .join(" | ");

    result.push({
      id: item.id || `${entry.key}_${isFixed ? "fix" : "var"}_${idxFallback}`,
      monthKey: entry.key,
      month: entry.month,
      year: entry.year,
      monthIndex: entry.monthIndex,
      date: item.date || `${entry.year}-${String(entry.monthIndex + 1).padStart(2, "0")}-01`,
      isFixed: isFixed || isRepeatingFrequency(item.repeat),
      isRecurring: isRepeatingFrequency(item.repeat) || isFixed,
      status: getExpenseStatus(item),
      categoryId: item.categoryId || "",
      categoryName: item.categoryName || "Други",
      merchantName: merchant,
      note: noteText,
      amount: Number(item.amount) || 0,
      parsedItems: parsed.items.map((it) => ({
        ...it,
        price: Number(it.finalPrice ?? it.price) || 0,
      })),
      unpricedNoteLines,
      rawSearchText,
    });
  };

  entries.forEach((entry) => {
    const exp = entry.record.expenses;
    if (!exp) return;

    if (Array.isArray(exp.fixed_expenses)) {
      exp.fixed_expenses.forEach((item, idx) => pushItem(entry, item, true, idx));
    } else if (exp.fixed_expenses) {
      const leg = exp.fixed_expenses as any;
      if (leg.credit_eur > 0) {
        pushItem(
          entry,
          {
            id: `${entry.key}_leg_credit`,
            categoryId: "credit",
            categoryName: "Кредит",
            categoryIcon: "CreditCard",
            categoryColor: "",
            amount: Number(leg.credit_eur),
            date: `${entry.year}-${String(entry.monthIndex + 1).padStart(2, "0")}-01`,
            isRecurring: true,
          },
          true,
          0
        );
      }
      if (leg.phone_eur > 0) {
        pushItem(
          entry,
          {
            id: `${entry.key}_leg_phone`,
            categoryId: "phone",
            categoryName: "Телефон",
            categoryIcon: "Smartphone",
            categoryColor: "",
            amount: Number(leg.phone_eur),
            date: `${entry.year}-${String(entry.monthIndex + 1).padStart(2, "0")}-01`,
            isRecurring: true,
          },
          true,
          1
        );
      }
      if (leg.internet_eur > 0) {
        pushItem(
          entry,
          {
            id: `${entry.key}_leg_net`,
            categoryId: "internet",
            categoryName: "Интернет",
            categoryIcon: "Wifi",
            categoryColor: "",
            amount: Number(leg.internet_eur),
            date: `${entry.year}-${String(entry.monthIndex + 1).padStart(2, "0")}-01`,
            isRecurring: true,
          },
          true,
          2
        );
      }
    }

    if (Array.isArray(exp.additional_expenses)) {
      exp.additional_expenses.forEach((item, idx) => pushItem(entry, item, false, idx));
    }
  });

  return result;
}

function buildIndexedIncomes(entries: MonthEntry[]): IndexedIncome[] {
  const result: IndexedIncome[] = [];
  const seen = new Set<string>();

  entries.forEach((entry) => {
    const incomes = entry.record.incomes;
    if (!Array.isArray(incomes)) return;
    incomes.forEach((inc, idx) => {
      if (!inc || inc.type === "expense") return;
      const id = inc.id || `${entry.key}_inc_${idx}`;
      if (seen.has(id)) return;
      seen.add(id);
      const repeat = normalizeRepeatValue(inc.repeat);
      const isFixed = isRepeatingFrequency(repeat);
      result.push({
        id,
        monthKey: entry.key,
        month: entry.month,
        year: entry.year,
        monthIndex: entry.monthIndex,
        date: inc.date || `${entry.year}-${String(entry.monthIndex + 1).padStart(2, "0")}-01`,
        completed: isRecordCompleted(inc),
        isFixed,
        isRecurring: isFixed,
        repeat,
        categoryId: inc.categoryId || "",
        categoryName: inc.categoryName || "Приход",
        note: (inc.note || "").trim(),
        amount: Number(inc.amount) || 0,
      });
    });
  });

  return result;
}

interface ResolvedTimeRange {
  kind: "single_month" | "last_n_months" | "year" | "all_months";
  label: string;
  entries: MonthEntry[];
  targetMonth?: { month: string; year: number; monthIndex: number; key: string };
  lastNCount?: number;
}

function parseQueryTimeRange(
  question: string,
  entries: MonthEntry[],
  activeMonth: { month: string; year: number; monthIndex: number; key: string },
  defaultToAll: boolean,
  en = false,
  preferredLang?: SupportedLanguage
): ResolvedTimeRange {
  const norm = normalizeText(question);
  const tokens = norm.split(" ");
  const lang: SupportedLanguage = !en ? "bg" : preferredLang === "es" ? "es" : "en";

  // Explicit year check (e.g. 2025, 2026)
  const yearMatch = norm.match(/\b(20\d{2})\b/);
  const explicitYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

  // 1. "last N months" / "последните N месеца" / "últimos N meses"
  const lastNMatch =
    norm.match(/(?:last|past)\s+(\d{1,2})\s+months?/) ||
    norm.match(/(?:ultimos|últimos|pasados)\s+(\d{1,2})\s+mes(?:es)?/) ||
    norm.match(/(?:последните|миналите)\s+(\d{1,2})\s+(?:месец|месеца|месеци)/);
  if (lastNMatch) {
    const n = Math.max(1, Math.min(36, parseInt(lastNMatch[1], 10)));
    const anchor = activeMonth;
    const anchorAbs = anchor.year * 12 + anchor.monthIndex;
    const minAbs = anchorAbs - (n - 1);
    const matchingEntries = entries.filter((e) => {
      const abs = e.year * 12 + e.monthIndex;
      return abs >= minAbs && abs <= anchorAbs;
    });
    const startYear = Math.floor(minAbs / 12);
    const startIdx = ((minAbs % 12) + 12) % 12;
    const startLabel = formatLocalizedMonthYear(`${MONTHS_BG[startIdx]} ${startYear}`, lang);
    const anchorLabel = formatLocalizedMonthYear(`${anchor.month} ${anchor.year}`, lang);
    return {
      kind: "last_n_months",
      label:
        lang === "es"
          ? `Últimos ${n} meses (${startLabel} – ${anchorLabel})`
          : en
          ? `Last ${n} months (${startLabel} – ${anchorLabel})`
          : `Последните ${n} месеца (${startLabel} – ${anchorLabel})`,
      entries: matchingEntries,
      lastNCount: n,
    };
  }

  // 2. "all time" / "all months" / "всички месеци" / "todos los meses"
  if (
    /\b(?:all\s*time|all\s*months|overall|ever|total\s*history|todos\s+los\s+meses|todo\s+el\s+tiempo|всички\s*месеци|от\s*началото|цялата\s*история)\b/.test(
      norm
    )
  ) {
    return {
      kind: "all_months",
      label:
        lang === "es"
          ? `Todos los meses (${entries.length})`
          : en
          ? `All months (${entries.length})`
          : `Всички месеци (${entries.length})`,
      entries,
    };
  }

  // 3. Specific month name (EN, BG or ES)
  let detectedMonthIdx: number | undefined;
  for (const t of tokens) {
    if (t in MONTHS_EN_TO_IDX) {
      detectedMonthIdx = MONTHS_EN_TO_IDX[t];
      break;
    }
    if (t in MONTHS_BG_LOWER_TO_IDX) {
      detectedMonthIdx = MONTHS_BG_LOWER_TO_IDX[t];
      break;
    }
    if (t in MONTHS_ES_TO_IDX) {
      detectedMonthIdx = MONTHS_ES_TO_IDX[t];
      break;
    }
  }
  if (detectedMonthIdx !== undefined) {
    const mName = MONTHS_BG[detectedMonthIdx];
    let targetYear = explicitYear ?? activeMonth.year;
    if (!explicitYear) {
      const matchingYears = entries
        .filter((e) => e.monthIndex === detectedMonthIdx)
        .sort((a, b) => b.year - a.year);
      if (
        !entries.some((e) => e.monthIndex === detectedMonthIdx && e.year === targetYear) &&
        matchingYears.length > 0
      ) {
        targetYear = matchingYears[0].year;
      }
    }
    const key = `${mName} ${targetYear}`;
    return {
      kind: "single_month",
      label: formatLocalizedMonthYear(key, lang),
      entries: entries.filter((e) => e.key === key),
      targetMonth: { month: mName, year: targetYear, monthIndex: detectedMonthIdx, key },
    };
  }

  // 4. "last month" / "previous month" / "миналия месец" / "mes pasado"
  const isComparedToLastMonth =
    /(?:compar|more\s+than|vs|спрямо|от\s+миналия|frente\s+al|respecto\s+al)/.test(norm);
  if (
    !isComparedToLastMonth &&
    /(?:\b(?:last|previous)\s+month\b|\bmes\s+pasado\b|\bmes\s+anterior\b|миналия\s+месец|предходния\s+месец)/.test(
      norm
    )
  ) {
    const prev = getPreviousMonthAndYear(activeMonth.month, activeMonth.year);
    const key = `${prev.prevMonth} ${prev.prevYear}`;
    return {
      kind: "single_month",
      label: formatLocalizedMonthYear(key, lang),
      entries: entries.filter((e) => e.key === key),
      targetMonth: {
        month: prev.prevMonth,
        year: prev.prevYear,
        monthIndex: MONTHS_BG.indexOf(prev.prevMonth),
        key,
      },
    };
  }

  // 5. "this month" / "current month" / "selected month" / "este mes" / "този месец"
  if (
    /(?:\b(?:this|current|selected)\s+month\b|\beste\s+mes\b|\bmes\s+actual\b|този\s+месец|текущия\s+месец|настоящия\s+месец|избрания\s+месец)/.test(
      norm
    )
  ) {
    return {
      kind: "single_month",
      label: formatLocalizedMonthYear(activeMonth.key, lang),
      entries: entries.filter((e) => e.key === activeMonth.key),
      targetMonth: activeMonth,
    };
  }

  // 6. "this year" / "last year" / explicit year
  if (/(?:\bthis\s+year\b|\beste\s+a[nñ]o\b|тази\s+година|текущата\s+година)/.test(norm)) {
    const y = new Date().getFullYear();
    const yearEntries = entries.filter((e) => e.year === y);
    return {
      kind: "year",
      label: en ? `${y}` : `${y} г.`,
      entries: yearEntries,
    };
  }
  if (/(?:\blast\s+year\b|\ba[nñ]o\s+pasado\b|миналата\s+година)/.test(norm)) {
    const y = new Date().getFullYear() - 1;
    const yearEntries = entries.filter((e) => e.year === y);
    return {
      kind: "year",
      label: en ? `${y}` : `${y} г.`,
      entries: yearEntries,
    };
  }
  if (explicitYear) {
    const yearEntries = entries.filter((e) => e.year === explicitYear);
    return {
      kind: "year",
      label: en ? `${explicitYear}` : `${explicitYear} г.`,
      entries: yearEntries,
    };
  }

  // 7. Default fallback
  if (defaultToAll) {
    return {
      kind: "all_months",
      label:
        entries.length > 0
          ? lang === "es"
            ? `Todos los meses (${entries.length})`
            : en
            ? `All months (${entries.length})`
            : `Всички месеци (${entries.length})`
          : formatLocalizedMonthYear(activeMonth.key, lang),
      entries,
    };
  }
  return {
    kind: "single_month",
    label: formatLocalizedMonthYear(activeMonth.key, lang),
    entries: entries.filter((e) => e.key === activeMonth.key),
    targetMonth: activeMonth,
  };
}

function extractSearchTermsFromQuestion(question: string, en = false): {
  terms: string[];
  matchedGroups: SynonymGroup[];
  displayTopic: string;
} {
  const norm = normalizeText(question);
  const rawTokens = norm.split(" ").filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const matchedGroups: SynonymGroup[] = [];
  const expandedTerms = new Set<string>();

  for (const group of SYNONYM_GROUPS) {
    const hit =
      group.terms.some((term) => norm.includes(term)) ||
      rawTokens.some((tok) =>
        group.terms.some((term) => tok.includes(term) || term.includes(tok))
      );
    if (hit) {
      matchedGroups.push(group);
      group.terms.forEach((t) => expandedTerms.add(t));
    }
  }

  rawTokens.forEach((tok) => {
    expandedTerms.add(tok);
    // Light plural/stem helper for English & Bulgarian suffixes
    if (tok.length > 4 && tok.endsWith("s")) {
      expandedTerms.add(tok.slice(0, -1));
    }
    if (tok.length > 5 && (tok.endsWith("ове") || tok.endsWith("еве"))) {
      expandedTerms.add(tok.slice(0, -3));
    } else if (tok.length > 4 && (tok.endsWith("ов") || tok.endsWith("ев"))) {
      expandedTerms.add(tok.slice(0, -2));
    } else if (tok.length > 4 && tok.endsWith("и")) {
      expandedTerms.add(tok.slice(0, -1));
    }
  });

  const displayTopic =
    matchedGroups.length > 0
      ? matchedGroups.map((g) => (en ? g.labelEn : g.labelBg)).join(", ")
      : rawTokens.join(" ");

  return {
    terms: Array.from(expandedTerms),
    matchedGroups,
    displayTopic: displayTopic || question.trim(),
  };
}

function extractRawUnmatchedTokens(
  question: string,
  extraStopWords: Set<string>
): string[] {
  const norm = normalizeText(question);
  return norm
    .split(" ")
    .filter(
      (tok) =>
        tok.length >= 2 &&
        !STOP_WORDS.has(tok) &&
        !extraStopWords.has(tok) &&
        !/^\d+$/.test(tok)
    );
}

function textMatchesAnyTerm(text: string, terms: string[]): boolean {
  const lower = text.toLowerCase();
  return terms.some((term) => {
    if (!term) return false;
    if (term.length <= 3) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?:^|[^а-яА-Яa-zA-Z0-9])${escaped}`, "i");
      return re.test(lower);
    }
    return lower.includes(term);
  });
}

function fmtEur(n: number): string {
  return `€${n.toFixed(2)}`;
}

function formatDateShort(iso: string, en = false, langOverride?: SupportedLanguage): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const locLang: SupportedLanguage = langOverride ?? (en ? "en" : "bg");
  return d.toLocaleDateString(getIntlLocale(locLang));
}

function buildSuggestions(en: boolean, langOverride?: SupportedLanguage): string[] {
  if (langOverride === "es") {
    return [
      "¿Qué pagos vencen la próxima semana?",
      "¿Qué ingresos se esperan este mes?",
      "Mostrar próximos gastos recurrentes.",
      "¿Cuánto ahorro sin asignar tengo?",
      "¿Qué porcentaje de mi fondo de emergencia está completo?",
      "¿Qué categoría me cuesta más?",
    ];
  }
  return en
    ? [
        "What payments are coming next week?",
        "What income is expected this month?",
        "Show upcoming recurring expenses.",
        "How much unallocated savings do I have?",
        "What percentage of my Emergency Fund goal is completed?",
        "How much have I spent this month?",
      ]
    : [
        "Какви плащания предстоят следващата седмица?",
        "Какви приходи се очакват този месец?",
        "Покажи предстоящите повтарящи се разходи.",
        "Колко неразпределени спестявания имам?",
        "Колко процента от аварийния фонд е изпълнен?",
        "Колко съм похарчил този месец?",
      ];
}

interface CategoryLookupEntry {
  rawName: string;
  candidates: string[];
}

function buildCategoryLookup(
  rawNames: string[],
  isIncome = false
): CategoryLookupEntry[] {
  const uniqueNames = Array.from(
    new Set(rawNames.map((n) => n.trim()).filter(Boolean))
  );

  return uniqueNames.map((rawName) => {
    const candSet = new Set<string>([
      normalizeText(rawName),
      normalizeText(translateCategoryName(rawName, "bg")),
      normalizeText(translateCategoryName(rawName, "en")),
      normalizeText(translateCategoryName(rawName, "es")),
    ]);

    if (isIncome) {
      const joined = Array.from(candSet).join(" ");
      if (/\b(?:заплата|salary|salario|sueldo)\b/.test(joined)) {
        ["заплата", "заплати", "salary", "salaries", "salario", "sueldo", "wage", "wages", "paycheck"].forEach((w) =>
          candSet.add(w)
        );
      }
      if (/\b(?:фрийланс|freelance)\b/.test(joined)) {
        ["фрийланс", "freelance", "хонорар"].forEach((w) => candSet.add(w));
      }
      if (/\b(?:бонус|bonus|bono)\b/.test(joined)) {
        ["бонус", "бонуси", "bonus", "bonuses", "bono"].forEach((w) => candSet.add(w));
      }
      if (/\b(?:наем|rent|alquiler)\b/.test(joined)) {
        ["наем", "rent", "alquiler"].forEach((w) => candSet.add(w));
      }
      if (/\b(?:дивидент|dividend)\b/.test(joined)) {
        ["дивидент", "дивиденти", "dividend", "dividends", "dividendos"].forEach((w) =>
          candSet.add(w)
        );
      }
      if (/\b(?:подарък|gift|regalo)\b/.test(joined)) {
        ["подарък", "подаръци", "gift", "gifts", "regalo"].forEach((w) => candSet.add(w));
      }
    }

    const candidates = Array.from(candSet)
      .filter((c) => c.length >= 2)
      .sort((a, b) => b.length - a.length);

    return { rawName, candidates };
  });
}

function findMatchedCategoryName(
  normQuery: string,
  lookup: CategoryLookupEntry[],
  ignoreGenericTypeWords = false
): string | undefined {
  const GENERIC_TYPE_WORDS = new Set([
    "приход",
    "приходи",
    "приходите",
    "доход",
    "доходи",
    "доходите",
    "income",
    "incomes",
    "ingreso",
    "ingresos",
    "разход",
    "разходи",
    "разходите",
    "expense",
    "expenses",
    "gasto",
    "gastos",
    "спестяване",
    "спестявания",
    "saving",
    "savings",
    "ahorro",
    "ahorros",
  ]);
  const flatPairs: Array<{ rawName: string; candidate: string }> = [];
  lookup.forEach((entry) => {
    entry.candidates.forEach((candidate) => {
      if (ignoreGenericTypeWords && GENERIC_TYPE_WORDS.has(candidate)) {
        return;
      }
      flatPairs.push({ rawName: entry.rawName, candidate });
    });
  });
  flatPairs.sort((a, b) => b.candidate.length - a.candidate.length);

  for (const pair of flatPairs) {
    const escaped = pair.candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exactRe = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, "i");
    if (exactRe.test(normQuery)) {
      return pair.rawName;
    }
  }

  for (const pair of flatPairs) {
    if (pair.candidate.length < 4) continue;
    const escaped = pair.candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const inflectedRe = new RegExp(
      `(?:^|\\s)${escaped}(?:та|то|те|а|ът|и|s|es)?(?:$|\\s)`,
      "i"
    );
    if (inflectedRe.test(normQuery)) {
      return pair.rawName;
    }
  }

  return undefined;
}

function computeCategorySimilarity(queryNorm: string, candidateNorm: string): number {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 1;
  if (candidateNorm.includes(queryNorm) || queryNorm.includes(candidateNorm)) {
    const minLen = Math.min(queryNorm.length, candidateNorm.length);
    const maxLen = Math.max(queryNorm.length, candidateNorm.length);
    return 0.65 + 0.3 * (minLen / maxLen);
  }
  const qWords = queryNorm.split(/\s+/).filter((w) => w.length >= 2);
  const cWords = candidateNorm.split(/\s+/).filter((w) => w.length >= 2);
  let wordOverlap = 0;
  for (const qw of qWords) {
    for (const cw of cWords) {
      if (qw === cw) {
        wordOverlap = Math.max(wordOverlap, 0.85);
      } else if (
        qw.length >= 3 &&
        cw.length >= 3 &&
        (cw.startsWith(qw) || qw.startsWith(cw))
      ) {
        wordOverlap = Math.max(wordOverlap, 0.65);
      }
    }
  }
  const bigrams = (s: string) => {
    const res: string[] = [];
    const clean = s.replace(/\s+/g, "");
    for (let i = 0; i < clean.length - 1; i++) {
      res.push(clean.slice(i, i + 2));
    }
    return res;
  };
  const b1 = bigrams(queryNorm);
  const b2 = bigrams(candidateNorm);
  if (b1.length === 0 || b2.length === 0) return wordOverlap;
  const counts = new Map<string, number>();
  for (const bg of b1) counts.set(bg, (counts.get(bg) || 0) + 1);
  let shared = 0;
  for (const bg of b2) {
    const c = counts.get(bg) || 0;
    if (c > 0) {
      shared++;
      counts.set(bg, c - 1);
    }
  }
  const dice = (2 * shared) / (b1.length + b2.length);
  return Math.max(wordOverlap, dice);
}

function findSimilarCategoryNames(
  queryRaw: string,
  candidateRawNames: string[],
  lang: SupportedLanguage,
  maxSuggestions = 3
): string[] {
  const qNorm = normalizeText(queryRaw);
  if (!qNorm) return [];
  const seen = new Set<string>();
  const scored: Array<{ label: string; score: number }> = [];

  for (const raw of candidateRawNames) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const display = translateCategoryName(trimmed, lang);
    const displayNorm = normalizeText(display);
    if (!displayNorm || seen.has(displayNorm) || displayNorm === qNorm) continue;
    seen.add(displayNorm);

    const bestScore = Math.max(
      computeCategorySimilarity(qNorm, normalizeText(trimmed)),
      computeCategorySimilarity(qNorm, displayNorm)
    );
    if (bestScore >= 0.28) {
      scored.push({ label: display, score: bestScore });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSuggestions)
    .map((s) => s.label);
}

function categoryRawNamesMatch(a: string, b: string): boolean {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const langs: SupportedLanguage[] = ["bg", "en", "es"];
  const formsA = new Set([na, ...langs.map((l) => normalizeText(translateCategoryName(a, l)))]);
  const formsB = new Set([nb, ...langs.map((l) => normalizeText(translateCategoryName(b, l)))]);
  return Array.from(formsA).some((fa) => fa.length > 0 && formsB.has(fa));
}

function extractExplicitCategoryPhrase(trimmedQuestion: string): string | undefined {
  const match = trimmedQuestion.match(
    /(?:категорията|категория|category|categor[ií]a)\s*(?:[:=-]\s*)?(?:„([^“”"]+)["“”]|"([^"]+)"|'([^']+)'|([^\n?!.,;]+?)(?=\s+(?:in|during|only|this|last|next|all|през|само|този|тази|минал|миналата|предход|текущ|избран|всички|en|durante|solo|este|esta|pasado|ultimo|último|todos)\b|\s+(?:for|from|за|от)\s+(?:this|last|next|all|този|тази|минал|миналата|предход|всички|este|pasado|ultimo|último)\b|[?!.,;]|$))/i
  );
  if (!match) return undefined;
  let raw = (match[1] || match[2] || match[3] || match[4] || "").trim();
  if (!match[1] && !match[2] && !match[3]) {
    raw = raw.replace(/^(?:of|named|called|на)\s+/i, "").trim();
  }
  return raw.length >= 2 ? raw : undefined;
}

export function answerFinancialChatQuestion(
  question: string,
  monthlyData: Record<string, MonthlyRecord>,
  globalSavings: IncomeItem[],
  selectedMonth?: string,
  preferredLang?: SupportedLanguage
): AiChatResponse {
  const trimmed = question.trim();
  const en = isEnglishQuery(trimmed, preferredLang);
  const lang: SupportedLanguage = !en ? "bg" : preferredLang === "es" ? "es" : "en";
  const tr = (bgText: string, enText: string, esText: string) =>
    lang === "bg" ? bgText : lang === "es" ? esText : enText;
  const tCat = (name: string) => translateCategoryName(name, lang);
  const norm = normalizeText(trimmed);

  const entries = parseMonthEntries(monthlyData);
  const activeMonth = parseSelectedMonthFallback(selectedMonth, entries);
  const allExpenses = buildIndexedExpenses(entries);
  const completedExpenses = allExpenses.filter((e) => e.status === "completed");
  const plannedExpenses = allExpenses.filter((e) => e.status === "planned");
  const allIncomes = buildIndexedIncomes(entries);
  const completedIncomes = allIncomes.filter((i) => i.completed);
  const upcomingIncomes = allIncomes.filter((i) => !i.completed);
  const storedCategories = loadStoredCategories();
  const storedIncomeCategories = loadStoredIncomeCategories();
  const { totalMonthlyBudget, categoryBudgets } = loadBudgets();
  const electricityHistory = getStoredElectricityHistory();

  if (!trimmed) {
    return {
      answer: tr(
        "Моля, въведете въпрос за вашите разходи, касови бележки, спестявания, бюджети или приходи.",
        "Please enter a question about your expenses, receipts, savings, budgets, or income.",
        "Por favor, introduce una pregunta sobre tus gastos, recibos, ahorros, presupuestos o ingresos."
      ),
      calculation: "—",
      timeRangeLabel: formatLocalizedMonthYear(activeMonth.key, lang),
      matchedExpenses: [],
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // Structured type & entity detection (strictly prevents type bleed)
  const mentionsExpenseExplicitly =
    /(?:\bexpenses?\b|\bspending\b|\bspent\b|\bspend\b|\bpaid\b|\bpurchases?\b|\bcosts?\b|\bgastos?\b|\bgast[eéa]\b|разход|похарч|платих|плащан)/.test(
      norm
    );
  const mentionsIncomeKeyword =
    /(?:\bincomes?\b|\bincome\b|\bearn(?:ed|ings)?\b|\bsalary\b|\bsalaries\b|\bpaycheck\b|\bwages?\b|\bingresos?\b|\bsalario|\bsueldo|приход|доход|заплат)/.test(
      norm
    );
  const mentionsSalaryOnlyHint =
    /(?:\bsalary\b|\bsalaries\b|\bpaycheck\b|\bwages?\b|\bsalario|\bsueldo|заплат)/.test(norm);
  const wantsExpenseOnly = mentionsExpenseExplicitly && !mentionsIncomeKeyword;
  const wantsIncomeOnly = mentionsIncomeKeyword && !mentionsExpenseExplicitly;

  const expenseCategoryLookup = buildCategoryLookup([
    ...storedCategories.map((c) => c.name),
    ...allExpenses.map((e) => e.categoryName),
    ...categoryBudgets.map((b) => b.categoryName),
  ]);
  const incomeCategoryLookup = buildCategoryLookup(
    [
      ...storedIncomeCategories.map((c) => c.name),
      ...allIncomes.map((i) => i.categoryName),
    ],
    true
  );

  const explicitCategoryPhrase = extractExplicitCategoryPhrase(trimmed);
  const explicitCatNorm = explicitCategoryPhrase ? normalizeText(explicitCategoryPhrase) : "";

  const matchedExpenseCategory = explicitCatNorm
    ? !wantsIncomeOnly
      ? findMatchedCategoryName(explicitCatNorm, expenseCategoryLookup)
      : undefined
    : !wantsIncomeOnly
    ? findMatchedCategoryName(norm, expenseCategoryLookup, true)
    : undefined;

  const matchedIncomeCategory = explicitCatNorm
    ? !wantsExpenseOnly
      ? findMatchedCategoryName(explicitCatNorm, incomeCategoryLookup)
      : undefined
    : !wantsExpenseOnly
    ? findMatchedCategoryName(norm, incomeCategoryLookup, true)
    : undefined;

  // ------------------------------------------------------------------
  // INTENT 00_MONTHLY_REVIEW: Automated Monthly Financial Review
  // ------------------------------------------------------------------
  const isMonthlyReviewQuery =
    /(?:monthly\s+(?:financial\s+)?review|month\s+review|generate\s+my\s+monthly|месечен\s+(?:финансов\s+)?преглед|месечен\s+отчет|генерирай.*месечен|revisi[oó]n\s+(?:financiera\s+)?mensual|resumen\s+mensual)/.test(
      norm
    );

  if (isMonthlyReviewQuery) {
    // Resolve target month: if user named a specific month, honor it; otherwise prefer activeMonth or latest populated month
    const resolvedRange = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    let targetMonthInfo = resolvedRange.targetMonth || activeMonth;
    if (
      !monthlyData[targetMonthInfo.key] ||
      (calculateMonthExpenses(monthlyData[targetMonthInfo.key]) === 0 &&
        calculateMonthIncome(targetMonthInfo.month, targetMonthInfo.year, monthlyData[targetMonthInfo.key]) === 0)
    ) {
      const latestWithData = entries
        .slice()
        .sort((a, b) => b.year * 12 + b.monthIndex - (a.year * 12 + a.monthIndex))
        .find(
          (e) =>
            calculateMonthExpenses(e.record) > 0 ||
            calculateMonthIncome(e.month, e.year, e.record) > 0
        );
      if (latestWithData) {
        targetMonthInfo = {
          month: latestWithData.month,
          year: latestWithData.year,
          monthIndex: latestWithData.monthIndex,
          key: latestWithData.key,
        };
      }
    }

    const curRecord = monthlyData[targetMonthInfo.key];
    const prevMeta = getPreviousMonthAndYear(targetMonthInfo.month, targetMonthInfo.year);
    const prevKey = `${prevMeta.prevMonth} ${prevMeta.prevYear}`;
    const prevRecord = monthlyData[prevKey];
    const curLabel = formatLocalizedMonthYear(targetMonthInfo.key, lang);
    const prevLabel = formatLocalizedMonthYear(prevKey, lang);

    const curIncome = calculateMonthIncome(
      targetMonthInfo.month,
      targetMonthInfo.year,
      curRecord
    );
    const curExpenses = calculateMonthExpenses(curRecord);
    const curSavingsDeposits = calculateMonthSavings(
      targetMonthInfo.month,
      targetMonthInfo.year,
      globalSavings
    );
    const netCashflow = parseFloat((curIncome - curExpenses).toFixed(2));
    const displaySavedAmount =
      curSavingsDeposits > 0 ? curSavingsDeposits : Math.max(0, netCashflow);

    // Budget compliance for target month
    const budgetStatuses =
      categoryBudgets.length > 0 && curRecord
        ? calculateAllBudgetsStatus(curRecord, totalMonthlyBudget, categoryBudgets).categoryStatuses
        : [];
    const withinBudgetCount = budgetStatuses.filter((b) => !b.isExceeded).length;
    const exceededBudgets = budgetStatuses.filter((b) => b.isExceeded);

    // Category MoM spending changes
    const curCatTotals = new Map<string, number>();
    completedExpenses
      .filter((e) => e.monthKey === targetMonthInfo.key)
      .forEach((e) => {
        const key = e.categoryName;
        curCatTotals.set(key, (curCatTotals.get(key) || 0) + e.amount);
      });

    const prevCatTotals = new Map<string, number>();
    completedExpenses
      .filter((e) => e.monthKey === prevKey)
      .forEach((e) => {
        const key = e.categoryName;
        prevCatTotals.set(key, (prevCatTotals.get(key) || 0) + e.amount);
      });

    let topSpike: { name: string; pct: number; curAmt: number; prevAmt: number } | null = null;
    for (const [catName, curAmt] of Array.from(curCatTotals.entries())) {
      const prevAmt = prevCatTotals.get(catName) || 0;
      if (prevAmt > 0) {
        const pct = ((curAmt - prevAmt) / prevAmt) * 100;
        if (pct >= 5 && curAmt - prevAmt >= 5) {
          if (!topSpike || pct > topSpike.pct) {
            topSpike = { name: catName, pct, curAmt, prevAmt };
          }
        }
      }
    }

    // Energy / Electricity cost comparison
    const curElec = calculateMonthElectricity(
      targetMonthInfo.month,
      targetMonthInfo.year,
      curRecord
    );
    const prevElec = calculateMonthElectricity(
      prevMeta.prevMonth,
      prevMeta.prevYear,
      prevRecord
    );

    // Best savings goal progress
    const reviewGoals = loadSavingsGoals();
    const goalSummary = computeSavingsAllocationSummary(
      globalSavings,
      reviewGoals,
      monthlyData
    );
    const activeReviewGoals = goalSummary.activeGoals.filter(
      (g) => !g.archived && g.targetAmount > 0
    );
    const bestGoal = activeReviewGoals
      .slice()
      .sort((a, b) => {
        if (b.allocatedAmount !== a.allocatedAmount) {
          return b.allocatedAmount - a.allocatedAmount;
        }
        return getGoalProgressPercent(b) - getGoalProgressPercent(a);
      })[0];

    const lines: string[] = [];
    // 1. Savings status line
    if (displaySavedAmount > 0) {
      lines.push(
        tr(
          `✅ Спестени ${fmtEur(displaySavedAmount)} (${curLabel})`,
          `✅ Saved ${fmtEur(displaySavedAmount)} (${curLabel})`,
          `✅ Ahorrados ${fmtEur(displaySavedAmount)} (${curLabel})`
        )
      );
    } else if (curIncome > 0 || curExpenses > 0) {
      lines.push(
        netCashflow >= 0
          ? tr(
              `✅ Положителен баланс: +${fmtEur(netCashflow)}`,
              `✅ Positive net balance: +${fmtEur(netCashflow)}`,
              `✅ Balance neto positivo: +${fmtEur(netCashflow)}`
            )
          : tr(
              `⚠ Дефицит за периода: -${fmtEur(Math.abs(netCashflow))}`,
              `⚠ Monthly deficit: -${fmtEur(Math.abs(netCashflow))}`,
              `⚠ Déficit mensual: -${fmtEur(Math.abs(netCashflow))}`
            )
      );
    }

    // 2. Budgets status line
    if (budgetStatuses.length > 0) {
      if (exceededBudgets.length === 0) {
        lines.push(
          tr(
            `✅ В рамките на ${withinBudgetCount} ${withinBudgetCount === 1 ? "бюджет" : "бюджета"}`,
            `✅ Stayed within ${withinBudgetCount} ${withinBudgetCount === 1 ? "budget" : "budgets"}`,
            `✅ Dentro de ${withinBudgetCount} ${withinBudgetCount === 1 ? "presupuesto" : "presupuestos"}`
          )
        );
      } else {
        const exceededNames = exceededBudgets
          .slice(0, 2)
          .map((b) => translateBudgetName(b.budget.categoryName, lang))
          .join(", ");
        lines.push(
          tr(
            `✅ В рамките на ${withinBudgetCount} бюджета · ⚠ Надвишени (${exceededBudgets.length}): ${exceededNames}`,
            `✅ Stayed within ${withinBudgetCount} budgets · ⚠ Exceeded (${exceededBudgets.length}): ${exceededNames}`,
            `✅ Dentro de ${withinBudgetCount} presupuestos · ⚠ Superados (${exceededBudgets.length}): ${exceededNames}`
          )
        );
      }
    }

    // 3. Category spike line
    if (topSpike) {
      const catDisp = tCat((topSpike as { name: string }).name);
      const pctRound = Math.round((topSpike as { pct: number }).pct);
      lines.push(
        tr(
          `⚠ Разходите за ${catDisp} са се увеличили с ${pctRound}% спрямо ${prevLabel}`,
          `⚠ ${catDisp} spending increased ${pctRound}% vs ${prevLabel}`,
          `⚠ El gasto en ${catDisp} subió un ${pctRound}% frente a ${prevLabel}`
        )
      );
    } else if (curExpenses > 0 && curCatTotals.size > 0) {
      const topCatEntry = Array.from(curCatTotals.entries()).sort((a, b) => b[1] - a[1])[0];
      lines.push(
        tr(
          `📊 Водеща категория: ${tCat(topCatEntry[0])} (${fmtEur(topCatEntry[1])})`,
          `📊 Top category: ${tCat(topCatEntry[0])} (${fmtEur(topCatEntry[1])})`,
          `📊 Categoría principal: ${tCat(topCatEntry[0])} (${fmtEur(topCatEntry[1])})`
        )
      );
    }

    // 4. Energy / Electricity MoM line
    if (curElec > 0 && prevElec > 0) {
      const elecDiffPct = Math.round(((curElec - prevElec) / prevElec) * 100);
      if (elecDiffPct > 0) {
        lines.push(
          tr(
            `⚠ Разходите за електроенергия са се увеличили с ${elecDiffPct}% (${fmtEur(curElec)})`,
            `⚠ Energy costs increased ${elecDiffPct}% (${fmtEur(curElec)})`,
            `⚠ El coste de energía subió un ${elecDiffPct}% (${fmtEur(curElec)})`
          )
        );
      } else if (elecDiffPct < 0) {
        lines.push(
          tr(
            `✅ Разходите за електроенергия са намалели с ${Math.abs(elecDiffPct)}% (${fmtEur(curElec)})`,
            `✅ Energy costs decreased ${Math.abs(elecDiffPct)}% (${fmtEur(curElec)})`,
            `✅ El coste de energía bajó un ${Math.abs(elecDiffPct)}% (${fmtEur(curElec)})`
          )
        );
      } else {
        lines.push(
          tr(
            `⚡ Електроенергия: ${fmtEur(curElec)} (без промяна спрямо ${prevLabel})`,
            `⚡ Energy costs: ${fmtEur(curElec)} (unchanged vs ${prevLabel})`,
            `⚡ Coste de energía: ${fmtEur(curElec)} (sin cambios frente a ${prevLabel})`
          )
        );
      }
    } else if (curElec > 0) {
      lines.push(
        tr(
          `⚡ Електроенергия за периода: ${fmtEur(curElec)}`,
          `⚡ Energy costs this month: ${fmtEur(curElec)}`,
          `⚡ Coste de energía este mes: ${fmtEur(curElec)}`
        )
      );
    }

    // 5. Best goal progress line
    if (bestGoal) {
      const goalTitle = translateGoalName(bestGoal.name, bestGoal.isEmergencyFund, lang);
      const goalPct = Math.round(getGoalProgressPercent(bestGoal));
      lines.push(
        tr(
          `⭐ Най-добър напредък: ${goalTitle} (${fmtEur(bestGoal.allocatedAmount)} / ${fmtEur(bestGoal.targetAmount)} · ${goalPct}%)`,
          `⭐ Best progress: ${goalTitle} (${fmtEur(bestGoal.allocatedAmount)} / ${fmtEur(bestGoal.targetAmount)} · ${goalPct}%)`,
          `⭐ Mejor progreso: ${goalTitle} (${fmtEur(bestGoal.allocatedAmount)} / ${fmtEur(bestGoal.targetAmount)} · ${goalPct}%)`
        )
      );
    }

    if (lines.length === 0) {
      lines.push(
        tr(
          `Все още няма достатъчно приходи или разходи за ${curLabel}. Добавете трансакции, за да видите пълен месечен преглед.`,
          `No completed income or expense records found for ${curLabel} yet. Add transactions to see your monthly review.`,
          `Aún no hay ingresos o gastos registrados para ${curLabel}. Añade transacciones para ver tu revisión mensual.`
        )
      );
    }

    const monthMatchedExpenses: AiChatMatchedExpense[] = completedExpenses
      .filter((e) => e.monthKey === targetMonthInfo.key)
      .slice()
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10)
      .map((e) => ({
        id: e.id,
        monthKey: e.monthKey,
        date: formatDateShort(e.date, en, lang),
        merchantOrCategory: e.merchantName || tCat(e.categoryName),
        categoryName: tCat(e.categoryName),
        expenseAmount: e.amount,
        matchedAmount: e.amount,
        matchedKind: e.isFixed ? "fixed" : "category",
        matchedSnippet: e.note ? e.note.split("\n").slice(0, 2).join(", ") : undefined,
      }));

    return {
      answer: lines.join("\n"),
      calculation: tr(
        `Приходи: ${fmtEur(curIncome)} · Разходи: ${fmtEur(curExpenses)} · Спестявания: ${fmtEur(displaySavedAmount)} · Бюджети в норма: ${withinBudgetCount}/${budgetStatuses.length}`,
        `Income: ${fmtEur(curIncome)} · Expenses: ${fmtEur(curExpenses)} · Saved: ${fmtEur(displaySavedAmount)} · Budgets on track: ${withinBudgetCount}/${budgetStatuses.length}`,
        `Ingresos: ${fmtEur(curIncome)} · Gastos: ${fmtEur(curExpenses)} · Ahorro: ${fmtEur(displaySavedAmount)} · Presupuestos en regla: ${withinBudgetCount}/${budgetStatuses.length}`
      ),
      timeRangeLabel: curLabel,
      matchedExpenses: monthMatchedExpenses,
      totalMatchedAmount: parseFloat(curExpenses.toFixed(2)),
      matchedScope: {
        kind: "type",
        label: tr("Месечен преглед", "Monthly Review", "Revisión mensual"),
        count: monthMatchedExpenses.length,
        total: parseFloat(curExpenses.toFixed(2)),
      },
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 00A: Savings Goals ("Jars"), Emergency Fund & Unallocated Savings
  // ------------------------------------------------------------------
  const savingsGoals = loadSavingsGoals();
  const activeGoals = savingsGoals.filter((g) => !g.archived);
  const normalizedGoalLookup = activeGoals.map((g) => ({
    goal: g,
    names: Array.from(
      new Set([
        normalizeText(g.name),
        normalizeText(translateGoalName(g.name, g.isEmergencyFund, "bg")),
        normalizeText(translateGoalName(g.name, g.isEmergencyFund, "en")),
        normalizeText(translateGoalName(g.name, g.isEmergencyFund, "es")),
      ])
    ).filter((n) => n.length >= 3),
  }));
  const matchedGoalByName = normalizedGoalLookup.find(({ names }) =>
    names.some((nm) => {
      const escaped = nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, "i").test(norm);
    })
  )?.goal;

  const isEmergencyFundQuery =
    /(?:emergency\s*fund|fondo\s+de\s+emergencia|авариен\s*фонд|аварийния\s*фонд|авариен\s*резерв|буфер|months?\s+(?:does|can|will).*cover|месеца\s+покрива)/.test(
      norm
    );
  const isUnallocatedSavingsQuery =
    /(?:unallocated|free\s*savings|sin\s+asignar|неразпределен|свободн[иа]\s+спестявани)/.test(
      norm
    );
  const isGoalsGenericQuery =
    /(?:savings\s*goals?|jars?|metas?\s+de\s+ahorro|huchas?|цел[иа]?\s*(?:за\s+)?спестяван|касичк)/.test(
      norm
    );

  if (
    !wantsExpenseOnly &&
    !wantsIncomeOnly &&
    !explicitCategoryPhrase &&
    (isEmergencyFundQuery ||
      isUnallocatedSavingsQuery ||
      isGoalsGenericQuery ||
      Boolean(matchedGoalByName))
  ) {
    const summary = computeSavingsAllocationSummary(globalSavings, savingsGoals, monthlyData);
    const goalMatchedEntries = (goalList = activeGoals): AiChatMatchedExpense[] =>
      goalList.map((g) => {
        const pct = getGoalProgressPercent(g);
        const goalDisplay = translateGoalName(g.name, g.isEmergencyFund, lang);
        return {
          id: g.id,
          monthKey: tr("Цели за спестяване", "Savings goals", "Metas de ahorro"),
          date: formatDateShort(g.updatedAt, en, lang),
          merchantOrCategory: goalDisplay,
          categoryName: g.isEmergencyFund
            ? translateGoalName("Авариен фонд", true, lang)
            : tr("Спестовна цел", "Savings goal", "Meta de ahorro"),
          expenseAmount: g.targetAmount,
          matchedAmount: g.allocatedAmount,
          matchedKind: "saving",
          matchedSnippet: `${tr("Цел", "Target", "Objetivo")}: ${fmtEur(g.targetAmount)} · ${pct.toFixed(1)}%${
            g.description ? ` · ${g.description}` : ""
          }`,
        };
      });

    if (isEmergencyFundQuery && (!matchedGoalByName || matchedGoalByName.isEmergencyFund)) {
      const ef = summary.emergencyFundGoal;
      if (!ef) {
        return {
          answer: tr(
            `Все още нямате създаден активен „Авариен фонд“. Имате ${fmtEur(summary.unallocatedSavings)} неразпределени спестявания (ср. месечни разходи: ${fmtEur(summary.averageMonthlyExpenses)}).`,
            `You do not have an active Emergency Fund goal yet. You have ${fmtEur(summary.unallocatedSavings)} in unallocated savings (Average Monthly Expenses: ${fmtEur(summary.averageMonthlyExpenses)}).`,
            `Todavía no tienes un Fondo de emergencia activo. Tienes ${fmtEur(summary.unallocatedSavings)} en ahorros sin asignar (gasto mensual medio: ${fmtEur(summary.averageMonthlyExpenses)}).`
          ),
          calculation: tr(
            `Авариен фонд: €0.00 | Ср. месечни разходи: ${fmtEur(summary.averageMonthlyExpenses)}`,
            `Emergency Fund: €0.00 | Avg. monthly expenses: ${fmtEur(summary.averageMonthlyExpenses)}`,
            `Fondo de emergencia: €0.00 | Gasto mensual medio: ${fmtEur(summary.averageMonthlyExpenses)}`
          ),
          timeRangeLabel: tr("Спестовни цели", "Savings goals", "Metas de ahorro"),
          matchedExpenses: [],
          totalMatchedAmount: 0,
          followUpSuggestions: buildSuggestions(en, lang),
        };
      }

      const pct = getGoalProgressPercent(ef);
      const efDisplay = translateGoalName(ef.name, ef.isEmergencyFund, lang);
      const coverageStr =
        summary.emergencyCoverageMonths !== null
          ? tr(
              `${summary.emergencyCoverageMonths.toFixed(1)} месеца разходи`,
              `${summary.emergencyCoverageMonths.toFixed(1)} months of expenses`,
              `${summary.emergencyCoverageMonths.toFixed(1)} meses de gastos`
            )
          : tr(
              "няма записани изпълнени разходи",
              "N/A (no completed expenses recorded)",
              "N/D (sin gastos completados registrados)"
            );

      return {
        answer: tr(
          `Вашият „${efDisplay}“ е изпълнен на ${pct.toFixed(1)}% (${fmtEur(ef.allocatedAmount)} от цел ${fmtEur(ef.targetAmount)}). Покрива ${coverageStr} (при средни месечни разходи ${fmtEur(summary.averageMonthlyExpenses)}).`,
          `Your Emergency Fund ("${efDisplay}") is ${pct.toFixed(1)}% completed (${fmtEur(ef.allocatedAmount)} of ${fmtEur(ef.targetAmount)}). It currently covers ${coverageStr} (avg. monthly expenses: ${fmtEur(summary.averageMonthlyExpenses)}).`,
          `Tu Fondo de emergencia ("${efDisplay}") está completado al ${pct.toFixed(1)}% (${fmtEur(ef.allocatedAmount)} de ${fmtEur(ef.targetAmount)}). Actualmente cubre ${coverageStr} (gasto mensual medio: ${fmtEur(summary.averageMonthlyExpenses)}).`
        ),
        calculation: tr(
          `${fmtEur(ef.allocatedAmount)} ÷ ${fmtEur(ef.targetAmount)} = ${pct.toFixed(1)}% | Покритие: ${coverageStr}`,
          `${fmtEur(ef.allocatedAmount)} ÷ ${fmtEur(ef.targetAmount)} = ${pct.toFixed(1)}% | Coverage: ${coverageStr}`,
          `${fmtEur(ef.allocatedAmount)} ÷ ${fmtEur(ef.targetAmount)} = ${pct.toFixed(1)}% | Cobertura: ${coverageStr}`
        ),
        timeRangeLabel: efDisplay,
        matchedExpenses: goalMatchedEntries([ef]),
        totalMatchedAmount: ef.allocatedAmount,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    if (isUnallocatedSavingsQuery) {
      return {
        answer: tr(
          `Имате ${fmtEur(summary.unallocatedSavings)} неразпределени спестявания от общо ${fmtEur(summary.totalSavings)} (${fmtEur(summary.totalAllocated)} разпределени в ${activeGoals.length} цели).`,
          `You have ${fmtEur(summary.unallocatedSavings)} in unallocated savings out of ${fmtEur(summary.totalSavings)} total savings (${fmtEur(summary.totalAllocated)} allocated across ${activeGoals.length} goals).`,
          `Tienes ${fmtEur(summary.unallocatedSavings)} en ahorros sin asignar de un total de ${fmtEur(summary.totalSavings)} (${fmtEur(summary.totalAllocated)} asignados en ${activeGoals.length} metas).`
        ),
        calculation: tr(
          `Общо ${fmtEur(summary.totalSavings)} - Разпределени ${fmtEur(summary.totalAllocated)} = Неразпределени ${fmtEur(summary.unallocatedSavings)}`,
          `Total ${fmtEur(summary.totalSavings)} − Allocated ${fmtEur(summary.totalAllocated)} = Unallocated ${fmtEur(summary.unallocatedSavings)}`,
          `Total ${fmtEur(summary.totalSavings)} − Asignado ${fmtEur(summary.totalAllocated)} = Sin asignar ${fmtEur(summary.unallocatedSavings)}`
        ),
        timeRangeLabel: tr("Спестявания и цели", "Savings & goals", "Ahorros y metas"),
        matchedExpenses: goalMatchedEntries(),
        totalMatchedAmount: summary.unallocatedSavings,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    if (matchedGoalByName) {
      const pct = getGoalProgressPercent(matchedGoalByName);
      const remaining = Math.max(
        0,
        matchedGoalByName.targetAmount - matchedGoalByName.allocatedAmount
      );
      const goalDisplay = translateGoalName(
        matchedGoalByName.name,
        matchedGoalByName.isEmergencyFund,
        lang
      );
      return {
        answer: tr(
          `Заделили сте ${fmtEur(matchedGoalByName.allocatedAmount)} за „${goalDisplay}“ от цел ${fmtEur(matchedGoalByName.targetAmount)} (${pct.toFixed(1)}% изпълнение, остават ${fmtEur(remaining)}).`,
          `You have saved ${fmtEur(matchedGoalByName.allocatedAmount)} for "${goalDisplay}" out of a ${fmtEur(matchedGoalByName.targetAmount)} target (${pct.toFixed(1)}% completed, ${fmtEur(remaining)} remaining).`,
          `Has ahorrado ${fmtEur(matchedGoalByName.allocatedAmount)} para "${goalDisplay}" de un objetivo de ${fmtEur(matchedGoalByName.targetAmount)} (${pct.toFixed(1)}% completado, faltan ${fmtEur(remaining)}).`
        ),
        calculation: `${fmtEur(matchedGoalByName.allocatedAmount)} / ${fmtEur(matchedGoalByName.targetAmount)} = ${pct.toFixed(1)}% (${tr("остават", "remaining", "restante")} ${fmtEur(remaining)})`,
        timeRangeLabel: `${tr("Цел", "Goal", "Meta")}: ${goalDisplay}`,
        matchedExpenses: goalMatchedEntries([matchedGoalByName]),
        totalMatchedAmount: matchedGoalByName.allocatedAmount,
        matchedScope: {
          kind: "goal",
          label: goalDisplay,
          count: 1,
          total: matchedGoalByName.allocatedAmount,
        },
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    return {
      answer:
        activeGoals.length > 0
          ? tr(
              `В ${activeGoals.length} активни цели сте разпределили ${fmtEur(summary.totalAllocated)} от общо ${fmtEur(summary.totalSavings)} спестявания (неразпределени: ${fmtEur(summary.unallocatedSavings)}).`,
              `Across ${activeGoals.length} savings goals you have allocated ${fmtEur(summary.totalAllocated)} out of ${fmtEur(summary.totalSavings)} total savings (${fmtEur(summary.unallocatedSavings)} unallocated).`,
              `En ${activeGoals.length} metas de ahorro has asignado ${fmtEur(summary.totalAllocated)} de un total de ${fmtEur(summary.totalSavings)} en ahorros (${fmtEur(summary.unallocatedSavings)} sin asignar).`
            )
          : tr(
              `Имате ${fmtEur(summary.totalSavings)} общи спестявания и все още нямате активни цели за спестяване.`,
              `You have ${fmtEur(summary.totalSavings)} in savings and no active savings goals yet.`,
              `Tienes ${fmtEur(summary.totalSavings)} en ahorros y aún no tienes metas de ahorro activas.`
            ),
      calculation: tr(
        `Общо ${fmtEur(summary.totalSavings)} | Разпределени ${fmtEur(summary.totalAllocated)} | Неразпределени ${fmtEur(summary.unallocatedSavings)}`,
        `Total ${fmtEur(summary.totalSavings)} | Allocated ${fmtEur(summary.totalAllocated)} | Unallocated ${fmtEur(summary.unallocatedSavings)}`,
        `Total ${fmtEur(summary.totalSavings)} | Asignado ${fmtEur(summary.totalAllocated)} | Sin asignar ${fmtEur(summary.unallocatedSavings)}`
      ),
      timeRangeLabel: tr("Цели за спестяване", "Savings goals", "Metas de ahorro"),
      matchedExpenses: goalMatchedEntries(),
      totalMatchedAmount: summary.totalAllocated,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 00B: Calendar & Future Scheduled Payments / Expected Income
  // ------------------------------------------------------------------
  const isNextWeekFutureQuery =
    /(?:next\s*week|coming\s*week|within\s*7\s*days|próxima\s*semana|proxima\s*semana|следващата\s*седмица|през\s*следващата\s*седмица|идната\s*седмица|тази\s*седмица)/.test(
      norm
    );
  const isNextMonthFutureQuery =
    /(?:next\s*month|coming\s*month|próximo\s*mes|proximo\s*mes|следващия\s*месец|идния\s*месец)/.test(
      norm
    );
  const isUpcomingRecurringQuery =
    /(?:upcoming|planned|scheduled|próximos|proximos|предстоящ|планиран|очакван)/.test(norm) &&
    /(?:recurring|repeating|recurr|povtar|повтарящ|периодич|абонамент)/.test(norm);
  const isComingPaymentsQuery =
    /(?:what\s+(?:payments?|bills?|expenses?)\s+(?:are\s+)?(?:coming|due|scheduled)|qu[eé]\s+(?:pagos?|gastos?|facturas?)\s+(?:vencen|vienen)|какви\s+(?:плащания|разходи|сметки)\s+(?:предсто|идват|имам)|какво\s+предстои\s+да\s+плат)/.test(
      norm
    );
  const isExpectedIncomeThisMonthCalendarQuery =
    /(?:(?:expect(?:ing|ed)?|upcoming|planned|pending|future|scheduled)\s+(?:\w+\s+){0,2}(?:income|incomes|salary|earnings)|(?:income|incomes|salary|earnings)\s+(?:am\s+i\s+|is\s+|are\s+|will\s+be\s+)?(?:expect(?:ing|ed)?|upcoming|planned|pending|scheduled|coming)|(?:ingresos?|salarios?)\s+(?:esperados?|próximos?|proximos?|programados?)|se\s+esperan.*ingresos?|(?:очакван|предстоящ|планиран|бъдещ)[аио]?\s+(?:\w+\s+){0,2}(?:приход|доход|заплат)|(?:приход|доход|заплат)[аите]*\s+(?:\w+\s+){0,2}(?:очаквам|се\s+очаква|предсто|планиран))/.test(
      norm
    );

  if (
    isNextWeekFutureQuery ||
    isNextMonthFutureQuery ||
    isUpcomingRecurringQuery ||
    isComingPaymentsQuery ||
    isExpectedIncomeThisMonthCalendarQuery
  ) {
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0, 0);
    let rangeStart = todayStart;
    let rangeEnd = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + 30, 12, 0, 0, 0);
    let windowLabel = tr("Следващите 30 дни", "Next 30 days", "Próximos 30 días");

    if (isNextWeekFutureQuery) {
      rangeStart = todayStart;
      rangeEnd = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + 7, 12, 0, 0, 0);
      windowLabel = tr(
        `Следващата седмица (${formatDateShort(rangeStart.toISOString(), en, lang)} – ${formatDateShort(rangeEnd.toISOString(), en, lang)})`,
        `Next 7 days (${formatDateShort(rangeStart.toISOString(), en, lang)} – ${formatDateShort(rangeEnd.toISOString(), en, lang)})`,
        `Próximos 7 días (${formatDateShort(rangeStart.toISOString(), en, lang)} – ${formatDateShort(rangeEnd.toISOString(), en, lang)})`
      );
    } else if (isNextMonthFutureQuery) {
      rangeStart = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 1, 12, 0, 0, 0);
      rangeEnd = new Date(todayStart.getFullYear(), todayStart.getMonth() + 2, 0, 12, 0, 0, 0);
      windowLabel = formatLocalizedMonthYear(`${MONTHS_BG[rangeStart.getMonth()]} ${rangeStart.getFullYear()}`, lang);
    } else if (
      /(?:this\s*month|este\s*mes|този\s*месец|текущ)/.test(norm) ||
      isExpectedIncomeThisMonthCalendarQuery
    ) {
      // Check if an explicit historical month/last-N range was asked; if not, inspect current month (or activeMonth)
      const explicitPastMonth =
        /(?:last|past|previous|pasado|anterior|минал|предход)/.test(norm) ||
        Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
        Object.keys(MONTHS_ES_TO_IDX).some((m) => norm.includes(m)) ||
        Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m));
      if (!explicitPastMonth) {
        rangeStart = new Date(activeMonth.year, activeMonth.monthIndex, 1, 12, 0, 0, 0);
        rangeEnd = new Date(activeMonth.year, activeMonth.monthIndex + 1, 0, 12, 0, 0, 0);
        windowLabel = formatLocalizedMonthYear(activeMonth.key, lang);
      }
    } else if (isUpcomingRecurringQuery) {
      rangeStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1, 12, 0, 0, 0);
      rangeEnd = new Date(todayStart.getFullYear(), todayStart.getMonth() + 2, 0, 12, 0, 0, 0);
      windowLabel = tr(
        "Предстоящи повтарящи се (текущ и следващ месец)",
        "Upcoming recurring schedule (next 60 days)",
        "Próximos gastos recurrentes (próximos 60 días)"
      );
    }

    const calendarEvents = getCalendarEventsForRange(monthlyData, rangeStart, rangeEnd);

    const wantsIncome =
      isExpectedIncomeThisMonthCalendarQuery ||
      /(?:\bincome\b|\bsalary\b|\bearnings\b|ingreso|salario|приход|доход|заплат)/.test(norm);
    const wantsExpensesOnly = !wantsIncome;

    const matchingCalendarEvents = calendarEvents.filter((ev) => {
      if (!ev.isUpcoming) return false;
      if (wantsIncome && ev.kind !== "income") return false;
      if (wantsExpensesOnly && ev.kind !== "expense") return false;
      if (isUpcomingRecurringQuery && !ev.isRecurring) return false;
      return true;
    });

    const totalCalAmount = matchingCalendarEvents.reduce((s, ev) => s + ev.amount, 0);

    return {
      answer:
        matchingCalendarEvents.length > 0
          ? wantsIncome
            ? tr(
                `Очаквани приходи за ${windowLabel}: ${fmtEur(totalCalAmount)} от ${matchingCalendarEvents.length} ${matchingCalendarEvents.length === 1 ? "запис" : "записа"} (${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${tCat(e.categoryName)} ${fmtEur(e.amount)} (${parseLocalDateKey(e.dateKey).toLocaleDateString("bg-BG")})`)
                  .join(", ")}).`,
                `Expected income in ${windowLabel}: ${fmtEur(totalCalAmount)} across ${matchingCalendarEvents.length} scheduled/upcoming ${matchingCalendarEvents.length === 1 ? "entry" : "entries"} (${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${tCat(e.categoryName)} ${fmtEur(e.amount)} on ${parseLocalDateKey(e.dateKey).toLocaleDateString("en-GB")}`)
                  .join(", ")}).`,
                `Ingresos esperados en ${windowLabel}: ${fmtEur(totalCalAmount)} en ${matchingCalendarEvents.length} ${matchingCalendarEvents.length === 1 ? "registro programado" : "registros programados"} (${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${tCat(e.categoryName)} ${fmtEur(e.amount)} (${parseLocalDateKey(e.dateKey).toLocaleDateString("es-ES")})`)
                  .join(", ")}).`
              )
            : tr(
                `Имате ${matchingCalendarEvents.length} предстоящи ${isUpcomingRecurringQuery ? "повтарящи се " : ""}${matchingCalendarEvents.length === 1 ? "плащане" : "плащания"} за ${windowLabel} на обща стойност ${fmtEur(totalCalAmount)}: ${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${e.merchantName || tCat(e.categoryName)} ${fmtEur(e.amount)} (${parseLocalDateKey(e.dateKey).toLocaleDateString("bg-BG")})`)
                  .join(", ")}.`,
                `You have ${matchingCalendarEvents.length} upcoming ${isUpcomingRecurringQuery ? "recurring " : ""}${matchingCalendarEvents.length === 1 ? "payment" : "payments"} in ${windowLabel} totaling ${fmtEur(totalCalAmount)}: ${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${e.merchantName || tCat(e.categoryName)} ${fmtEur(e.amount)} on ${parseLocalDateKey(e.dateKey).toLocaleDateString("en-GB")}`)
                  .join(", ")}.`,
                `Tienes ${matchingCalendarEvents.length} ${matchingCalendarEvents.length === 1 ? "pago próximo" : "pagos próximos"}${isUpcomingRecurringQuery ? " recurrentes" : ""} en ${windowLabel} por un total de ${fmtEur(totalCalAmount)}: ${matchingCalendarEvents
                  .slice(0, 5)
                  .map((e) => `${e.merchantName || tCat(e.categoryName)} ${fmtEur(e.amount)} (${parseLocalDateKey(e.dateKey).toLocaleDateString("es-ES")})`)
                  .join(", ")}.`
              )
          : wantsIncome
          ? tr(
              `Няма очаквани приходи за ${windowLabel}.`,
              `No upcoming or scheduled income found for ${windowLabel}.`,
              `No hay ingresos próximos ni programados para ${windowLabel}.`
            )
          : tr(
              `Няма предстоящи${isUpcomingRecurringQuery ? " повтарящи се" : ""} плащания за ${windowLabel}.`,
              `No upcoming${isUpcomingRecurringQuery ? " recurring" : ""} payments scheduled for ${windowLabel}.`,
              `No hay pagos próximos${isUpcomingRecurringQuery ? " recurrentes" : ""} programados para ${windowLabel}.`
            ),
      calculation:
        matchingCalendarEvents.length > 0
          ? matchingCalendarEvents
              .slice(0, 6)
              .map((e) => `${e.merchantName || tCat(e.categoryName)}: ${fmtEur(e.amount)}`)
              .join(" + ") + ` = ${fmtEur(totalCalAmount)}`
          : tr(
              "0 предстоящи записа = €0.00",
              "0 upcoming entries = €0.00",
              "0 registros próximos = €0.00"
            ),
      timeRangeLabel: windowLabel,
      matchedExpenses: matchingCalendarEvents.map((ev) => ({
        id: ev.id,
        monthKey: ev.monthKey,
        date: parseLocalDateKey(ev.dateKey).toLocaleDateString(getIntlLocale(lang)),
        merchantOrCategory: ev.merchantName || tCat(ev.categoryName),
        categoryName:
          ev.kind === "income"
            ? tr("Очакван приход", "Expected income", "Ingreso esperado")
            : tCat(ev.categoryName),
        expenseAmount: ev.amount,
        matchedAmount: ev.amount,
        matchedKind:
          ev.kind === "income" ? "income" : ev.isRecurring ? "fixed" : "category",
        matchedSnippet: `${
          ev.isProjected
            ? tr("По график", "Scheduled", "Programado")
            : tr("Предстоящ", "Upcoming", "Próximo")
        }${ev.note ? ` · ${ev.note}` : ""}`,
      })),
      totalMatchedAmount: parseFloat(totalCalAmount.toFixed(2)),
      isZeroMatch: matchingCalendarEvents.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 0A: Upcoming / Expected Income (completed = false incomes)
  // ------------------------------------------------------------------
  const isExpectedIncomeQuery =
    /(?:(?:expect(?:ing|ed)?|upcoming|planned|pending|future)\s+(?:\w+\s+){0,2}(?:income|incomes|salary|earnings)|(?:income|incomes|salary|earnings)\s+(?:am\s+i\s+)?(?:expect(?:ing|ed)?|upcoming|planned|pending)|(?:ingresos?|salarios?)\s+(?:esperados?|pr[oó]ximos?|pendientes?|programados?)|(?:очакван|предстоящ|планиран|бъдещ)[аио]?\s+(?:\w+\s+){0,2}(?:приход|доход|заплат)|(?:приход|доход|заплат)[аите]*\s+(?:\w+\s+){0,2}(?:очаквам|предсто|планиран))/.test(
      norm
    );

  if (isExpectedIncomeQuery) {
    const hasExplicitRange =
      /(?:last|past|this|year|month|all|selected|este|pasado|mes|a[nñ]o|todos|ultimos|últimos|последн|този|минал|предход|текущ|избран|годин|всички)/.test(
        norm
      ) ||
      Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_ES_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m)) ||
      /\b20\d{2}\b/.test(norm);

    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const scopedKeys = new Set(range.entries.map((e) => e.key));
    let scopedUpcoming = upcomingIncomes.filter((inc) =>
      range.kind === "all_months"
        ? true
        : scopedKeys.size > 0
        ? scopedKeys.has(inc.monthKey)
        : inc.monthKey === range.targetMonth?.key
    );
    let effectiveLabel = range.label;

    if (!hasExplicitRange && scopedUpcoming.length === 0 && upcomingIncomes.length > 0) {
      scopedUpcoming = upcomingIncomes;
      effectiveLabel =
        entries.length > 0
          ? en
            ? `All months (${entries.length})`
            : `Всички месеци (${entries.length})`
          : range.label;
    }

    const expectedSum = scopedUpcoming.reduce((s, inc) => s + inc.amount, 0);

    return {
      answer:
        scopedUpcoming.length > 0
          ? en
            ? `You are expecting ${scopedUpcoming.length} upcoming ${scopedUpcoming.length === 1 ? "income" : "incomes"} in ${effectiveLabel} totaling ${fmtEur(expectedSum)}: ${scopedUpcoming
                .slice(0, 5)
                .map((i) => `${tCat(i.categoryName)} (${fmtEur(i.amount)})`)
                .join(", ")}.`
            : `Очаквате ${scopedUpcoming.length} ${scopedUpcoming.length === 1 ? "предстоящ приход" : "предстоящи прихода"} за ${effectiveLabel} на обща стойност ${fmtEur(expectedSum)}: ${scopedUpcoming
                .slice(0, 5)
                .map((i) => `${tCat(i.categoryName)} (${fmtEur(i.amount)})`)
                .join(", ")}.`
          : en
          ? `You have no upcoming or expected income in ${effectiveLabel}.`
          : `Нямате очаквани или предстоящи приходи за ${effectiveLabel}.`,
      calculation:
        scopedUpcoming.length > 0
          ? scopedUpcoming
              .slice(0, 6)
              .map((i) => `${tCat(i.categoryName)}: ${fmtEur(i.amount)}`)
              .join(" + ") + ` = ${fmtEur(expectedSum)}`
          : en
          ? "0 expected incomes = €0.00"
          : "0 очаквани прихода = €0.00",
      timeRangeLabel: effectiveLabel,
      matchedExpenses: scopedUpcoming.map((inc) => ({
        id: inc.id,
        monthKey: inc.monthKey,
        date: formatDateShort(inc.date, en, lang),
        merchantOrCategory: tCat(inc.categoryName),
        categoryName: en ? "Expected income" : "Очакван приход",
        expenseAmount: inc.amount,
        matchedAmount: inc.amount,
        matchedKind: "income",
        matchedSnippet: inc.note
          ? `${en ? "Upcoming" : "Предстоящ"} · ${inc.note}`
          : en
          ? "Upcoming income"
          : "Предстоящ приход",
      })),
      totalMatchedAmount: parseFloat(expectedSum.toFixed(2)),
      isZeroMatch: scopedUpcoming.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 0B: Upcoming / Planned Expenses & Expected Spending
  // ------------------------------------------------------------------
  const isExpectedSpendQuery =
    /(?:колко\s+ще\s+похарча|\bще\s+похарча\b|колко\s+се\s+очаква|очаквани\s+разходи|предвидени\s+разходи|how\s+much\s+(?:will|am\s+i\s+(?:going|expected)\s+to)\s+spend|expected\s+(?:to\s+)?spend|projected\s+spend|cu[aá]nto\s+voy\s+a\s+gastar|gastos?\s+esperados?)/.test(
      norm
    );

  const isPlannedOnlyQuery =
    !isExpectedSpendQuery &&
    /(?:планиран|предстоящ|предстои\s+да\s+плат|очаква\s+се\s+да\s+плат|planned\s+(?:expense|payment)|upcoming\s+(?:expense|payment)|pending\s+(?:expense|payment)|scheduled\s+(?:expense|payment)|what\s+(?:payments|expenses)\s+(?:are|do\s+i\s+have)\s+(?:planned|pending|upcoming)|(?:expenses?|payments?|разходи|плащания)\s+(?:are\s+)?(?:upcoming|planned|pending)|how\s+much\s+(?:is\s+)?(?:planned|pending|upcoming)|(?:gastos?|pagos?)\s+(?:pr[oó]ximos?|pendientes?|programados?|planificados?)|pr[oó]ximos?\s+(?:gastos?|pagos?))/.test(
      norm
    );

  if (isExpectedSpendQuery) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const scopedKeys = new Set(range.entries.map((e) => e.key));
    const inScope = (e: IndexedExpense) =>
      range.kind === "all_months"
        ? true
        : scopedKeys.size > 0
        ? scopedKeys.has(e.monthKey)
        : e.monthKey === range.targetMonth?.key;

    const scopedCompleted = completedExpenses.filter(inScope);
    const scopedPlanned = plannedExpenses.filter(inScope);

    const completedSum = scopedCompleted.reduce((s, e) => s + e.amount, 0);
    const plannedSum = scopedPlanned.reduce((s, e) => s + e.amount, 0);
    const expectedTotal = completedSum + plannedSum;

    const matched: AiChatMatchedExpense[] = [
      ...scopedPlanned.map((e) => ({
        id: e.id,
        monthKey: e.monthKey,
        date: formatDateShort(e.date, en, lang),
        merchantOrCategory: e.merchantName || tCat(e.categoryName),
        categoryName: tCat(e.categoryName),
        expenseAmount: e.amount,
        matchedAmount: e.amount,
        matchedKind: (e.isFixed ? "fixed" : "category") as AiChatMatchedExpense["matchedKind"],
        matchedSnippet: `${en ? "Upcoming" : "Предстоящ"}${e.note ? ` · ${e.note}` : ""}`,
      })),
      ...scopedCompleted
        .slice()
        .sort((a, b) => b.amount - a.amount)
        .map((e) => ({
          id: e.id,
          monthKey: e.monthKey,
          date: formatDateShort(e.date, en, lang),
          merchantOrCategory: e.merchantName || tCat(e.categoryName),
          categoryName: tCat(e.categoryName),
          expenseAmount: e.amount,
          matchedAmount: e.amount,
          matchedKind: (e.isFixed ? "fixed" : "category") as AiChatMatchedExpense["matchedKind"],
          matchedSnippet: `${en ? "Completed" : "Изпълнен"}${e.note ? ` · ${e.note}` : ""}`,
        })),
    ];

    return {
      answer: en
        ? `Expected total spending for ${range.label}: ${fmtEur(expectedTotal)} (Completed: ${fmtEur(completedSum)} + Upcoming: ${fmtEur(plannedSum)} across ${scopedPlanned.length} upcoming items).`
        : `Очаквани общи разходи за ${range.label}: ${fmtEur(expectedTotal)} — Изпълнени ${fmtEur(completedSum)} (${scopedCompleted.length} бр.) + Предстоящи ${fmtEur(plannedSum)} (${scopedPlanned.length} бр.).`,
      calculation: en
        ? `Completed expenses ${fmtEur(completedSum)} + Upcoming expenses ${fmtEur(plannedSum)} = Expected ${fmtEur(expectedTotal)}`
        : `Реализирани разходи ${fmtEur(completedSum)} + Предстоящи разходи ${fmtEur(plannedSum)} = Очаквани разходи ${fmtEur(expectedTotal)}`,
      timeRangeLabel: range.label,
      matchedExpenses: matched,
      totalMatchedAmount: parseFloat(expectedTotal.toFixed(2)),
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  if (isPlannedOnlyQuery) {
    const hasExplicitRange =
      /(?:last|past|this|year|month|all|selected|последн|този|минал|предход|текущ|избран|годин|всички)/.test(
        norm
      ) ||
      Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m)) ||
      /\b20\d{2}\b/.test(norm);

    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const scopedKeys = new Set(range.entries.map((e) => e.key));
    let scopedPlanned = plannedExpenses.filter((e) =>
      range.kind === "all_months"
        ? true
        : scopedKeys.size > 0
        ? scopedKeys.has(e.monthKey)
        : e.monthKey === range.targetMonth?.key
    );
    let effectiveLabel = range.label;

    if (!hasExplicitRange && scopedPlanned.length === 0 && plannedExpenses.length > 0) {
      scopedPlanned = plannedExpenses;
      effectiveLabel =
        entries.length > 0
          ? en
            ? `All months (${entries.length})`
            : `Всички месеци (${entries.length})`
          : range.label;
    }

    const plannedSum = scopedPlanned.reduce((s, e) => s + e.amount, 0);

    return {
      answer:
        scopedPlanned.length > 0
          ? en
            ? `You have ${scopedPlanned.length} upcoming ${scopedPlanned.length === 1 ? "expense" : "expenses"} in ${effectiveLabel} totaling ${fmtEur(plannedSum)}: ${scopedPlanned
                .slice(0, 5)
                .map((e) => `${tCat(e.categoryName)} (${fmtEur(e.amount)})`)
                .join(", ")}.`
            : `Имате ${scopedPlanned.length} ${scopedPlanned.length === 1 ? "предстоящ разход" : "предстоящи разхода"} за ${effectiveLabel} на обща стойност ${fmtEur(plannedSum)}: ${scopedPlanned
                .slice(0, 5)
                .map((e) => `${tCat(e.categoryName)} (${fmtEur(e.amount)})`)
                .join(", ")}.`
          : en
          ? `You have no upcoming expenses in ${effectiveLabel}.`
          : `Нямате предстоящи разходи за ${effectiveLabel}.`,
      calculation:
        scopedPlanned.length > 0
          ? scopedPlanned
              .slice(0, 6)
              .map((e) => `${tCat(e.categoryName)}: ${fmtEur(e.amount)}`)
              .join(" + ") + ` = ${fmtEur(plannedSum)}`
          : en
          ? "0 upcoming expenses = €0.00"
          : "0 предстоящи разхода = €0.00",
      timeRangeLabel: effectiveLabel,
      matchedExpenses: scopedPlanned.map((e) => ({
        id: e.id,
        monthKey: e.monthKey,
        date: formatDateShort(e.date, en, lang),
        merchantOrCategory: e.merchantName || tCat(e.categoryName),
        categoryName: tCat(e.categoryName),
        expenseAmount: e.amount,
        matchedAmount: e.amount,
        matchedKind: e.isFixed ? "fixed" : "category",
        matchedSnippet: e.note
          ? `${en ? "Upcoming" : "Предстоящ"} · ${e.note}`
          : en
          ? "Upcoming expense"
          : "Предстоящ разход",
      })),
      totalMatchedAmount: parseFloat(plannedSum.toFixed(2)),
      isZeroMatch: scopedPlanned.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 1: Savings over period / total savings balance & category filter
  // ------------------------------------------------------------------
  if (
    !wantsExpenseOnly &&
    !wantsIncomeOnly &&
    /(?:\bsave|\bsaved|\bsavings\b|\bahorro|\bahorros\b|\bahorrado|спест|спестяван|спестих|налични\s*средства)/.test(norm)
  ) {
    const savingsStopWords = new Set([
      "save",
      "saved",
      "savings",
      "balance",
      "net",
      "lifetime",
      "ahorro",
      "ahorros",
      "ahorrado",
      "saldo",
      "neto",
      "спести",
      "спестих",
      "спестяване",
      "спестявания",
      "спестяванията",
      "баланс",
      "нетен",
      "нетни",
      "общ",
      "налични",
      "средства",
      "вноска",
      "вноски",
      "теглене",
      "тегления",
    ]);
    const unmatchedSavingsTerms = !explicitCategoryPhrase
      ? extractRawUnmatchedTokens(trimmed, savingsStopWords)
      : [];

    if (explicitCategoryPhrase || unmatchedSavingsTerms.length > 0) {
      const targetSavingsLabel = explicitCategoryPhrase
        ? tCat(explicitCategoryPhrase)
        : unmatchedSavingsTerms.join(" ");
      const matchingSavings = explicitCategoryPhrase
        ? globalSavings.filter(
            (tx) =>
              categoryRawNamesMatch(tx.categoryName || "", explicitCategoryPhrase) ||
              (tx.note && textMatchesAnyTerm(tx.note, [explicitCatNorm]))
          )
        : globalSavings.filter(
            (tx) =>
              (tx.categoryName && textMatchesAnyTerm(tx.categoryName, unmatchedSavingsTerms)) ||
              (tx.categoryName &&
                textMatchesAnyTerm(tCat(tx.categoryName), unmatchedSavingsTerms)) ||
              (tx.note && textMatchesAnyTerm(tx.note, unmatchedSavingsTerms))
          );
      if (matchingSavings.length === 0) {
        const knownSavingsCats = Array.from(
          new Set([
            ...storedIncomeCategories.map((c) => c.name),
            ...globalSavings.map((s) => s.categoryName).filter(Boolean),
          ])
        );
        const similar = findSimilarCategoryNames(targetSavingsLabel, knownSavingsCats, lang);
        const similarHint =
          similar.length > 0
            ? tr(
                `\n\nПодобни категории: ${similar.join(", ")}`,
                `\n\nSimilar categories: ${similar.join(", ")}`,
                `\n\nCategorías similares: ${similar.join(", ")}`
              )
            : "";
        return {
          answer: explicitCategoryPhrase
            ? tr(
                `Не намерих спестявания за категория:\n${targetSavingsLabel}${similarHint}`,
                `No savings found for category:\n${targetSavingsLabel}${similarHint}`,
                `No se encontraron ahorros para la categoría:\n${targetSavingsLabel}${similarHint}`
              )
            : tr(
                `Не намерих спестявания за:\n${targetSavingsLabel}${similarHint}`,
                `No savings found matching:\n${targetSavingsLabel}${similarHint}`,
                `No se encontraron ahorros para:\n${targetSavingsLabel}${similarHint}`
              ),
          calculation: tr(
            `Проверени ${globalSavings.length} трансакции в „Спестявания“ · 0 съвпадения за „${targetSavingsLabel}“ = €0.00`,
            `Checked ${globalSavings.length} savings transactions · 0 matches for "${targetSavingsLabel}" = €0.00`,
            `Comprobadas ${globalSavings.length} transacciones de ahorro · 0 coincidencias para "${targetSavingsLabel}" = €0.00`
          ),
          timeRangeLabel: tr("Спестявания", "Savings", "Ahorros"),
          matchedExpenses: [],
          totalMatchedAmount: 0,
          matchedScope: {
            kind: "category",
            label: targetSavingsLabel,
            count: 0,
            total: 0,
          },
          isZeroMatch: true,
          followUpSuggestions: buildSuggestions(en, lang),
        };
      }
      const matchedSum = parseFloat(
        matchingSavings
          .reduce(
            (s, tx) => s + (tx.type === "expense" ? -Number(tx.amount) : Number(tx.amount)),
            0
          )
          .toFixed(2)
      );
      return {
        answer: tr(
          `Спестявания за „${targetSavingsLabel}“: ${fmtEur(matchedSum)} (${matchingSavings.length} ${matchingSavings.length === 1 ? "трансакция" : "трансакции"}).`,
          `Savings for "${targetSavingsLabel}": ${fmtEur(matchedSum)} (${matchingSavings.length} ${matchingSavings.length === 1 ? "transaction" : "transactions"}).`,
          `Ahorros para "${targetSavingsLabel}": ${fmtEur(matchedSum)} (${matchingSavings.length} ${matchingSavings.length === 1 ? "transacción" : "transacciones"}).`
        ),
        calculation: `${matchingSavings.length} ${tr("трансакции", "transactions", "transacciones")} = ${fmtEur(matchedSum)}`,
        timeRangeLabel: tr("Спестявания", "Savings", "Ahorros"),
        matchedExpenses: matchingSavings.map((tx) => ({
          id: tx.id,
          monthKey: tr("Спестявания", "Savings", "Ahorros"),
          date: formatDateShort(tx.date, en, lang),
          merchantOrCategory: tCat(tx.categoryName || targetSavingsLabel),
          categoryName:
            tx.type === "expense"
              ? tr("Теглене", "Withdrawal", "Retiro")
              : tr("Вноска", "Deposit", "Depósito"),
          expenseAmount: Number(tx.amount) || 0,
          matchedAmount:
            tx.type === "expense" ? -Number(tx.amount) : Number(tx.amount),
          matchedKind: "saving",
          matchedSnippet: tx.note || undefined,
        })),
        totalMatchedAmount: matchedSum,
        matchedScope: {
          kind: "category",
          label: targetSavingsLabel,
          count: matchingSavings.length,
          total: matchedSum,
        },
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }
    const hasExplicitRange =
      /(?:last|past|this|year|month|all|este|pasado|mes|a[nñ]o|todos|ultimos|últimos|последн|този|минал|годин|всички)/.test(norm) ||
      Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_ES_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m));
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, !hasExplicitRange, en, lang);

    const lifetimeNet = globalSavings.reduce(
      (s, tx) => s + (tx.type === "expense" ? -Number(tx.amount) : Number(tx.amount)),
      0
    );

    let filteredTx = globalSavings;
    if (range.kind === "single_month" && range.targetMonth) {
      const { year, monthIndex } = range.targetMonth;
      filteredTx = globalSavings.filter((tx) => {
        const d = new Date(tx.date);
        return !isNaN(d.getTime()) && d.getFullYear() === year && d.getMonth() === monthIndex;
      });
    } else if (range.kind === "last_n_months" && range.lastNCount) {
      const anchor = activeMonth;
      const anchorAbs = anchor.year * 12 + anchor.monthIndex;
      const minAbs = anchorAbs - (range.lastNCount - 1);
      filteredTx = globalSavings.filter((tx) => {
        const d = new Date(tx.date);
        if (isNaN(d.getTime())) return false;
        const abs = d.getFullYear() * 12 + d.getMonth();
        return abs >= minAbs && abs <= anchorAbs;
      });
    } else if (range.kind === "year") {
      const yMatch = range.label.match(/\d{4}/);
      const y = yMatch ? parseInt(yMatch[0], 10) : activeMonth.year;
      filteredTx = globalSavings.filter((tx) => {
        const d = new Date(tx.date);
        return !isNaN(d.getTime()) && d.getFullYear() === y;
      });
    }

    const deposits = filteredTx
      .filter((t) => t.type !== "expense")
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const withdrawals = filteredTx
      .filter((t) => t.type === "expense")
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const netInRange = deposits - withdrawals;

    // Also calculate cashflow surplus (Income - Expenses) across the entries in range
    const periodIncome = range.entries.reduce(
      (s, e) => s + calculateMonthIncome(e.month, e.year, e.record),
      0
    );
    const periodExp = range.entries.reduce((s, e) => s + calculateMonthExpenses(e.record), 0);

    const matched: AiChatMatchedExpense[] = filteredTx.slice(0, 12).map((tx) => ({
      id: tx.id,
      monthKey: range.label,
      date: formatDateShort(tx.date, en, lang),
      merchantOrCategory: tCat(tx.categoryName || "Спестяване"),
      categoryName:
        tx.type === "expense"
          ? en
            ? "Withdrawal"
            : "Теглене"
          : en
          ? "Deposit"
          : "Вноска",
      expenseAmount: Number(tx.amount) || 0,
      matchedAmount: tx.type === "expense" ? -Number(tx.amount) : Number(tx.amount),
      matchedKind: "saving",
      matchedSnippet: tx.note || undefined,
    }));

    return {
      answer: en
        ? `Net savings recorded in ${range.label}: ${fmtEur(netInRange)} (${filteredTx.length} transactions). Total lifetime savings balance: ${fmtEur(lifetimeNet)}.`
        : `Нетни спестявания за ${range.label}: ${fmtEur(netInRange)} (${filteredTx.length} трансакции). Общ баланс в „Спестявания“: ${fmtEur(lifetimeNet)}.`,
      calculation: en
        ? `${fmtEur(deposits)} (deposits) − ${fmtEur(withdrawals)} (withdrawals) = ${fmtEur(netInRange)} | Net cashflow (Income ${fmtEur(periodIncome)} − Expenses ${fmtEur(periodExp)} = ${fmtEur(periodIncome - periodExp)})`
        : `${fmtEur(deposits)} (вноски) − ${fmtEur(withdrawals)} (тегления) = ${fmtEur(netInRange)} | Нетен паричен поток (Приходи ${fmtEur(periodIncome)} − Разходи ${fmtEur(periodExp)} = ${fmtEur(periodIncome - periodExp)})`,
      timeRangeLabel: range.label,
      matchedExpenses: matched,
      totalMatchedAmount: parseFloat(netInRange.toFixed(2)),
      isZeroMatch: filteredTx.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 2: Categories increased compared to last month
  // ------------------------------------------------------------------
  if (
    /(?:increas|more\s+than\s+last|grew\s+compared|увелич|нарасн|повече\s+от\s+минал|спрямо\s+минал)/.test(
      norm
    )
  ) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const target = range.targetMonth || activeMonth;
    const prev = getPreviousMonthAndYear(target.month, target.year);
    const prevKey = `${prev.prevMonth} ${prev.prevYear}`;
    const targetLabel = formatLocalizedMonthYear(target.key, lang);
    const prevLabel = formatLocalizedMonthYear(prevKey, lang);

    const curItems = completedExpenses.filter((e) => e.monthKey === target.key);
    const prevItems = completedExpenses.filter((e) => e.monthKey === prevKey);

    const curByCat: Record<string, number> = {};
    const prevByCat: Record<string, number> = {};
    curItems.forEach((e) => {
      curByCat[e.categoryName] = (curByCat[e.categoryName] || 0) + e.amount;
    });
    prevItems.forEach((e) => {
      prevByCat[e.categoryName] = (prevByCat[e.categoryName] || 0) + e.amount;
    });

    const allCats = new Set([...Object.keys(curByCat), ...Object.keys(prevByCat)]);
    const increased = Array.from(allCats)
      .map((cat) => {
        const curVal = curByCat[cat] || 0;
        const prevVal = prevByCat[cat] || 0;
        const diff = curVal - prevVal;
        const pct = prevVal > 0 ? (diff / prevVal) * 100 : curVal > 0 ? 100 : 0;
        return { cat, displayCat: tCat(cat), curVal, prevVal, diff, pct };
      })
      .filter((x) => x.diff > 0.01)
      .sort((a, b) => b.diff - a.diff);

    const matched: AiChatMatchedExpense[] = increased.map((row, idx) => ({
      id: `inc_${idx}_${row.cat}`,
      monthKey: target.key,
      date: targetLabel,
      merchantOrCategory: row.displayCat,
      categoryName: `${fmtEur(row.prevVal)} → ${fmtEur(row.curVal)}`,
      expenseAmount: row.curVal,
      matchedAmount: parseFloat(row.diff.toFixed(2)),
      matchedKind: "category",
      matchedSnippet: `+${fmtEur(row.diff)} (${row.prevVal > 0 ? `+${row.pct.toFixed(0)}%` : en ? "new category" : "нова категория"})`,
    }));

    return {
      answer:
        increased.length > 0
          ? en
            ? `${increased.length} ${increased.length === 1 ? "category" : "categories"} increased in ${targetLabel} compared to ${prevLabel}: ${increased
                .slice(0, 4)
                .map((x) => `${x.displayCat} (+${fmtEur(x.diff)})`)
                .join(", ")}.`
            : `${increased.length} категории са с по-висок разход през ${targetLabel} спрямо ${prevLabel}: ${increased
                .slice(0, 4)
                .map((x) => `${x.displayCat} (+${fmtEur(x.diff)})`)
                .join(", ")}.`
          : en
          ? `No categories increased in ${targetLabel} compared to ${prevLabel}.`
          : `Няма категории с увеличение през ${targetLabel} спрямо ${prevLabel}.`,
      calculation:
        increased.length > 0
          ? increased
              .slice(0, 5)
              .map(
                (x) =>
                  `${x.displayCat}: ${fmtEur(x.curVal)} − ${fmtEur(x.prevVal)} = +${fmtEur(x.diff)} (${x.prevVal > 0 ? `+${x.pct.toFixed(0)}%` : en ? "new" : "нов"})`
              )
              .join(" · ")
          : en
          ? `Compared ${curItems.length} entries (${targetLabel}) vs ${prevItems.length} entries (${prevLabel})`
          : `Сравнени ${curItems.length} записа (${targetLabel}) спрямо ${prevItems.length} записа (${prevLabel})`,
      timeRangeLabel: `${prevLabel} → ${targetLabel}`,
      matchedExpenses: matched,
      totalMatchedAmount: parseFloat(
        increased.reduce((s, r) => s + r.diff, 0).toFixed(2)
      ),
      isZeroMatch: increased.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 3: Which expenses / categories are growing the fastest?
  // ------------------------------------------------------------------
  if (/(?:fastest|grow|growing|раст|най-бързо|поскъп)/.test(norm)) {
    const activeEntries = entries.filter((e) => calculateMonthExpenses(e.record) > 0);
    if (activeEntries.length < 2) {
      return {
        answer: en
          ? `At least 2 months with expense data are needed to measure spending growth (currently ${activeEntries.length} month recorded).`
          : `Необходими са данни за поне 2 месеца, за да се изчисли темпът на растеж на разходите (текущо: ${activeEntries.length} месец).`,
        calculation: en
          ? `Active months: ${activeEntries.map((e) => formatLocalizedMonthYear(e.key, lang)).join(", ") || "none"}`
          : `Налични активни месеци: ${activeEntries.map((e) => e.key).join(", ") || "няма"}`,
        timeRangeLabel: en ? `All months (${entries.length})` : `Всички месеци (${entries.length})`,
        matchedExpenses: [],
        isZeroMatch: true,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const latestEntry = activeEntries[activeEntries.length - 1];
    const latestLabel = formatLocalizedMonthYear(latestEntry.key, lang);
    const firstLabel = formatLocalizedMonthYear(activeEntries[0].key, lang);
    const baselineEntries = activeEntries.slice(0, -1);
    const catStats: Record<string, { prevSum: number; prevMonths: number; latest: number }> = {};

    baselineEntries.forEach((entry) => {
      const items = completedExpenses.filter((e) => e.monthKey === entry.key);
      const perMonth: Record<string, number> = {};
      items.forEach((it) => {
        perMonth[it.categoryName] = (perMonth[it.categoryName] || 0) + it.amount;
      });
      Object.entries(perMonth).forEach(([cat, val]) => {
        if (!catStats[cat]) catStats[cat] = { prevSum: 0, prevMonths: 0, latest: 0 };
        catStats[cat].prevSum += val;
        catStats[cat].prevMonths += 1;
      });
    });

    completedExpenses
      .filter((e) => e.monthKey === latestEntry.key)
      .forEach((it) => {
        if (!catStats[it.categoryName]) {
          catStats[it.categoryName] = { prevSum: 0, prevMonths: 0, latest: 0 };
        }
        catStats[it.categoryName].latest += it.amount;
      });

    const growthRows = Object.entries(catStats)
      .map(([cat, st]) => {
        const avgPrev = st.prevMonths > 0 ? st.prevSum / st.prevMonths : 0;
        const diff = st.latest - avgPrev;
        const pct = avgPrev > 0 ? (diff / avgPrev) * 100 : st.latest > 0 ? 100 : 0;
        return { cat, displayCat: tCat(cat), avgPrev, latest: st.latest, diff, pct };
      })
      .filter((r) => r.diff > 0.01)
      .sort((a, b) => b.pct - a.pct || b.diff - a.diff);

    return {
      answer:
        growthRows.length > 0
          ? en
            ? `Fastest growing expense category in ${latestLabel}: ${growthRows[0].displayCat} (+${growthRows[0].pct.toFixed(0)}%, +${fmtEur(growthRows[0].diff)} vs prior monthly average).`
            : `Най-бързо растяща категория през ${latestLabel}: „${growthRows[0].displayCat}“ (+${growthRows[0].pct.toFixed(0)}%, +${fmtEur(growthRows[0].diff)} спрямо средното за предходните месеци).`
          : en
          ? `No expense categories showed upward growth in ${latestLabel} compared to previous months.`
          : `Няма категории с ръст през ${latestLabel} спрямо предходните месеци.`,
      calculation: growthRows
        .slice(0, 4)
        .map(
          (r) =>
            `${r.displayCat}: ${en ? "avg" : "ср."} ${fmtEur(r.avgPrev)} → ${fmtEur(r.latest)} (+${fmtEur(r.diff)} / +${r.pct.toFixed(0)}%)`
        )
        .join(" · "),
      timeRangeLabel: en
        ? `${firstLabel} – ${latestLabel} (${activeEntries.length} months)`
        : `${firstLabel} – ${latestLabel} (${activeEntries.length} месеца)`,
      matchedExpenses: growthRows.slice(0, 8).map((r, i) => ({
        id: `grow_${i}_${r.cat}`,
        monthKey: latestEntry.key,
        date: latestLabel,
        merchantOrCategory: r.displayCat,
        categoryName: `${en ? "Avg" : "Ср."} ${fmtEur(r.avgPrev)} → ${fmtEur(r.latest)}`,
        expenseAmount: r.latest,
        matchedAmount: parseFloat(r.diff.toFixed(2)),
        matchedKind: "category",
        matchedSnippet: `+${r.pct.toFixed(0)}% (+${fmtEur(r.diff)})`,
      })),
      isZeroMatch: growthRows.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 4: Fixed/Recurring & Additional Expenses (guarded against income queries)
  // ------------------------------------------------------------------
  const asksAdditionalExpenses =
    !mentionsIncomeKeyword &&
    /(?:(?:additional|variable|extra|one-time)\s+(?:\S+\s+){0,2}expense|gastos?\s+(?:adicionales?|variables?|extra|puntuales?)|(?:допълнител|променлив)[а-я]*\s+(?:\S+\s+){0,2}разход)/.test(
      norm
    );
  const asksFixedOrRecurringExpenses =
    !mentionsIncomeKeyword &&
    /(?:recurr|subscription|suscripcion|(?:fixed|regular)\s+(?:\S+\s+){0,2}expense|gastos?\s+(?:recurrentes?|fijos?)|периодич|повтарящ|фиксиран|абонамент)/.test(
      norm
    );

  if (asksAdditionalExpenses || asksFixedOrRecurringExpenses) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const targetEntries = range.entries.length > 0 ? range.entries : entries;
    const scopedKeys = new Set(targetEntries.map((te) => te.key));

    const typeStopWords = new Set([
      "recurring",
      "fixed",
      "regular",
      "subscription",
      "subscriptions",
      "additional",
      "variable",
      "extra",
      "one-time",
      "one",
      "recurrente",
      "recurrentes",
      "fijo",
      "fijos",
      "adicional",
      "adicionales",
      "variables",
      "puntual",
      "puntuales",
      "повтарящ",
      "повтарящи",
      "повтарящите",
      "периодичен",
      "периодични",
      "периодичните",
      "фиксиран",
      "фиксирани",
      "фиксираните",
      "абонамент",
      "абонаменти",
      "абонаментите",
      "допълнителен",
      "допълнителни",
      "допълнителните",
      "променлив",
      "променливи",
      "променливите",
    ]);
    const extraSearchTerms = extractSearchTermsFromQuestion(trimmed, en).terms.filter(
      (t) => !typeStopWords.has(t) && !/^\d+$/.test(t)
    );
    const targetCatForTypeQuery =
      matchedExpenseCategory ||
      (explicitCategoryPhrase && !wantsIncomeOnly ? explicitCategoryPhrase : undefined);

    const filterExpenseTypeItems = (list: IndexedExpense[]) => {
      if (targetCatForTypeQuery) {
        return list.filter((e) => categoryRawNamesMatch(e.categoryName, targetCatForTypeQuery));
      }
      if (extraSearchTerms.length > 0) {
        return list.filter(
          (e) =>
            (e.merchantName && textMatchesAnyTerm(e.merchantName, extraSearchTerms)) ||
            textMatchesAnyTerm(e.categoryName, extraSearchTerms) ||
            textMatchesAnyTerm(tCat(e.categoryName), extraSearchTerms) ||
            (e.note && textMatchesAnyTerm(e.note, extraSearchTerms)) ||
            e.parsedItems.some((it) => textMatchesAnyTerm(it.name, extraSearchTerms))
        );
      }
      return list;
    };

    if (asksAdditionalExpenses && !asksFixedOrRecurringExpenses) {
      const additionalInRange = filterExpenseTypeItems(
        completedExpenses.filter((e) => scopedKeys.has(e.monthKey) && !e.isFixed)
      );
      const totalAdd = additionalInRange.reduce((s, e) => s + e.amount, 0);
      const knownExpCats = Array.from(
        new Set([...storedCategories.map((c) => c.name), ...allExpenses.map((e) => e.categoryName)])
      );
      const similar =
        additionalInRange.length === 0 && targetCatForTypeQuery
          ? findSimilarCategoryNames(tCat(targetCatForTypeQuery), knownExpCats, lang)
          : [];
      const similarHint =
        similar.length > 0
          ? tr(
              `\n\nПодобни категории: ${similar.join(", ")}`,
              `\n\nSimilar categories: ${similar.join(", ")}`,
              `\n\nCategorías similares: ${similar.join(", ")}`
            )
          : "";
      return {
        answer:
          additionalInRange.length > 0
            ? tr(
                `Открити са ${additionalInRange.length} допълнителни разхода за ${range.label} на обща стойност ${fmtEur(totalAdd)}.`,
                `Found ${additionalInRange.length} additional (one-time) expenses in ${range.label} totaling ${fmtEur(totalAdd)}.`,
                `Se encontraron ${additionalInRange.length} gastos adicionales en ${range.label} por un total de ${fmtEur(totalAdd)}.`
              )
            : targetCatForTypeQuery
            ? tr(
                `Не намерих допълнителни разходи за категория:\n${tCat(targetCatForTypeQuery)}${similarHint}`,
                `No additional expenses found for category:\n${tCat(targetCatForTypeQuery)}${similarHint}`,
                `No se encontraron gastos adicionales para la categoría:\n${tCat(targetCatForTypeQuery)}${similarHint}`
              )
            : tr(
                `Няма записани допълнителни разходи за ${range.label}.`,
                `No additional expenses recorded in ${range.label}.`,
                `No hay gastos adicionales registrados en ${range.label}.`
              ),
        calculation:
          additionalInRange.length > 0
            ? additionalInRange
                .slice(0, 8)
                .map((e) => `${tCat(e.categoryName)}: ${fmtEur(e.amount)}`)
                .join(" + ") + ` = ${fmtEur(totalAdd)}`
            : tr("0 записа", "0 entries", "0 registros"),
        timeRangeLabel: range.label,
        matchedExpenses: additionalInRange.map((e) => ({
          id: e.id,
          monthKey: e.monthKey,
          date: formatDateShort(e.date, en, lang),
          merchantOrCategory: e.merchantName || tCat(e.categoryName),
          categoryName: tCat(e.categoryName),
          expenseAmount: e.amount,
          matchedAmount: e.amount,
          matchedKind: e.merchantName ? "merchant" : "category",
          matchedSnippet: e.note || tr("Допълнителен разход", "Additional expense", "Gasto adicional"),
        })),
        totalMatchedAmount: parseFloat(totalAdd.toFixed(2)),
        matchedScope: {
          kind: targetCatForTypeQuery ? "category" : "type",
          label: targetCatForTypeQuery
            ? tCat(targetCatForTypeQuery)
            : tr("Допълнителни разходи", "Additional Expenses", "Gastos adicionales"),
          count: additionalInRange.length,
          total: parseFloat(totalAdd.toFixed(2)),
        },
        isZeroMatch: additionalInRange.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const recurringInRange = filterExpenseTypeItems(
      completedExpenses.filter((e) => scopedKeys.has(e.monthKey) && (e.isFixed || e.isRecurring))
    );

    const totalRec = recurringInRange.reduce((s, e) => s + e.amount, 0);
    const knownExpCats = Array.from(
      new Set([...storedCategories.map((c) => c.name), ...allExpenses.map((e) => e.categoryName)])
    );
    const similar =
      recurringInRange.length === 0 && targetCatForTypeQuery
        ? findSimilarCategoryNames(tCat(targetCatForTypeQuery), knownExpCats, lang)
        : [];
    const similarHint =
      similar.length > 0
        ? tr(
            `\n\nПодобни категории: ${similar.join(", ")}`,
            `\n\nSimilar categories: ${similar.join(", ")}`,
            `\n\nCategorías similares: ${similar.join(", ")}`
          )
        : "";
    return {
      answer:
        recurringInRange.length > 0
          ? tr(
              `Открити са ${recurringInRange.length} повтарящи се разхода за ${range.label} на обща стойност ${fmtEur(totalRec)}.`,
              `Found ${recurringInRange.length} recurring expenses in ${range.label} totaling ${fmtEur(totalRec)}.`,
              `Se encontraron ${recurringInRange.length} gastos recurrentes en ${range.label} por un total de ${fmtEur(totalRec)}.`
            )
          : targetCatForTypeQuery
          ? tr(
              `Не намерих повтарящи се разходи за категория:\n${tCat(targetCatForTypeQuery)}${similarHint}`,
              `No recurring expenses found for category:\n${tCat(targetCatForTypeQuery)}${similarHint}`,
              `No se encontraron gastos recurrentes para la categoría:\n${tCat(targetCatForTypeQuery)}${similarHint}`
            )
          : tr(
              `Няма записани повтарящи се разходи за ${range.label}.`,
              `No recurring expenses recorded in ${range.label}.`,
              `No hay gastos recurrentes registrados en ${range.label}.`
            ),
      calculation:
        recurringInRange.length > 0
          ? recurringInRange
              .slice(0, 8)
              .map((e) => `${tCat(e.categoryName)}: ${fmtEur(e.amount)}`)
              .join(" + ") + ` = ${fmtEur(totalRec)}`
          : tr("0 записа", "0 entries", "0 registros"),
      timeRangeLabel: range.label,
      matchedExpenses: recurringInRange.map((e) => ({
        id: e.id,
        monthKey: e.monthKey,
        date: formatDateShort(e.date, en, lang),
        merchantOrCategory: e.merchantName || tCat(e.categoryName),
        categoryName: tCat(e.categoryName),
        expenseAmount: e.amount,
        matchedAmount: e.amount,
        matchedKind: "fixed",
        matchedSnippet: e.note || tr("Повтарящ се разход", "Recurring expense", "Gasto recurrente"),
      })),
      totalMatchedAmount: parseFloat(totalRec.toFixed(2)),
      matchedScope: {
        kind: targetCatForTypeQuery ? "category" : "type",
        label: targetCatForTypeQuery
          ? tCat(targetCatForTypeQuery)
          : tr("Повтарящи се разходи", "Recurring Expenses", "Gastos recurrentes"),
        count: recurringInRange.length,
        total: parseFloat(totalRec.toFixed(2)),
      },
      isZeroMatch: recurringInRange.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 5: Average monthly spending
  // ------------------------------------------------------------------
  if (/(?:average|avg|mean|promedio|media|среден|средно\s*месеч|средния\s*разход)/.test(norm)) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, true, en, lang);
    const activeInRange = range.entries.filter((e) => calculateMonthExpenses(e.record) > 0);
    const calcSet = activeInRange.length > 0 ? activeInRange : range.entries;

    const perMonthTotals = calcSet.map((e) => ({
      key: e.key,
      displayKey: formatLocalizedMonthYear(e.key, lang),
      total: calculateMonthExpenses(e.record),
    }));
    const grandTotal = perMonthTotals.reduce((s, m) => s + m.total, 0);
    const avg = calcSet.length > 0 ? grandTotal / calcSet.length : 0;

    return {
      answer:
        calcSet.length > 0
          ? en
            ? `Your average monthly spending is ${fmtEur(avg)} across ${calcSet.length} active ${calcSet.length === 1 ? "month" : "months"} (total ${fmtEur(grandTotal)}).`
            : `Средният ви месечен разход е ${fmtEur(avg)} за ${calcSet.length} ${calcSet.length === 1 ? "активен месец" : "активни месеца"} (общо ${fmtEur(grandTotal)}).`
          : en
          ? "No monthly expense records found yet."
          : "Все още няма въведени месечни разходи.",
      calculation:
        calcSet.length > 0
          ? en
            ? `${fmtEur(grandTotal)} ÷ ${calcSet.length} mo. = ${fmtEur(avg)}/mo.`
            : `${fmtEur(grandTotal)} ÷ ${calcSet.length} мес. = ${fmtEur(avg)}/мес.`
          : "0.00 ÷ 0 = €0.00",
      timeRangeLabel: range.label,
      matchedExpenses: perMonthTotals.map((m, idx) => ({
        id: `avg_${idx}_${m.key}`,
        monthKey: m.key,
        date: m.displayKey,
        merchantOrCategory: m.displayKey,
        categoryName: en ? "Monthly spending" : "Месечен разход",
        expenseAmount: m.total,
        matchedAmount: m.total,
        matchedKind: "category",
      })),
      totalMatchedAmount: parseFloat(avg.toFixed(2)),
      isZeroMatch: calcSet.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 6: Largest / Biggest expense
  // ------------------------------------------------------------------
  if (/(?:largest|biggest|highest|most\s+expensive|max\s+expense|mayor\s+gasto|gasto\s+m[aá]s\s+(?:alto|grande|caro)|най-голям|най-висок|най-скъп)/.test(norm)) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const scopedKeys = new Set(range.entries.map((e) => e.key));
    const targetLargestCat =
      matchedExpenseCategory ||
      (explicitCategoryPhrase && !wantsIncomeOnly ? explicitCategoryPhrase : undefined);
    const scopedExpenses = completedExpenses
      .filter((e) => {
        const inMonth =
          scopedKeys.size > 0
            ? scopedKeys.has(e.monthKey)
            : e.monthKey === range.targetMonth?.key;
        if (!inMonth) return false;
        if (targetLargestCat) {
          return categoryRawNamesMatch(e.categoryName, targetLargestCat);
        }
        return true;
      })
      .sort((a, b) => b.amount - a.amount);

    if (scopedExpenses.length === 0) {
      const catDisplay = targetLargestCat ? tCat(targetLargestCat) : "";
      return {
        answer: targetLargestCat
          ? tr(
              `Не намерих разходи за категория:\n${catDisplay}`,
              `No expenses found for category:\n${catDisplay}`,
              `No se encontraron gastos para la categoría:\n${catDisplay}`
            )
          : tr(
              `Няма записани разходи за ${range.label}.`,
              `No expenses recorded in ${range.label}.`,
              `No hay gastos registrados en ${range.label}.`
            ),
        calculation: tr("0 разхода", "0 expenses", "0 gastos"),
        timeRangeLabel: range.label,
        matchedExpenses: [],
        totalMatchedAmount: 0,
        isZeroMatch: true,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const top = scopedExpenses[0];
    return {
      answer: en
        ? `Your largest expense in ${range.label} was ${fmtEur(top.amount)} (${top.merchantName || tCat(top.categoryName)}, ${formatDateShort(top.date, en, lang)}).`
        : `Най-големият ви разход за ${range.label} е ${fmtEur(top.amount)} (${top.merchantName ? `${top.merchantName} · ` : ""}${tCat(top.categoryName)}, ${formatDateShort(top.date, en, lang)}).`,
      calculation: en
        ? `Max of ${scopedExpenses.length} expenses: ${fmtEur(top.amount)} (${tCat(top.categoryName)}${top.merchantName ? ` — ${top.merchantName}` : ""})`
        : `Максимум от ${scopedExpenses.length} разхода: ${fmtEur(top.amount)} (${tCat(top.categoryName)}${top.merchantName ? ` — ${top.merchantName}` : ""})`,
      timeRangeLabel: range.label,
      matchedExpenses: scopedExpenses.slice(0, 5).map((e) => ({
        id: e.id,
        monthKey: e.monthKey,
        date: formatDateShort(e.date, en, lang),
        merchantOrCategory: e.merchantName || tCat(e.categoryName),
        categoryName: tCat(e.categoryName),
        expenseAmount: e.amount,
        matchedAmount: e.amount,
        matchedKind: e.merchantName ? "merchant" : "category",
        matchedSnippet: e.note ? e.note.split("\n").slice(0, 3).join(", ") : undefined,
      })),
      totalMatchedAmount: top.amount,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 7: Budget utilization & limits (supports specific category budget filtering)
  // ------------------------------------------------------------------
  if (
    !wantsIncomeOnly &&
    /(?:budget|limit|utilization|overspent|presupuesto|l[ií]mite|excedido|бюджет|лимит|усвояван|надвиш)/.test(
      norm
    )
  ) {
    const range = parseQueryTimeRange(trimmed, entries, activeMonth, false, en, lang);
    const target = range.targetMonth || activeMonth;
    const targetLabel = formatLocalizedMonthYear(target.key, lang);
    const record = monthlyData[target.key];
    const status = calculateAllBudgetsStatus(record, totalMonthlyBudget, categoryBudgets);

    const budgetLookup = buildCategoryLookup(
      status.categoryStatuses.map((cs) => cs.budget.categoryName)
    );
    const matchedBudgetCatName = explicitCatNorm
      ? findMatchedCategoryName(explicitCatNorm, budgetLookup)
      : findMatchedCategoryName(norm, budgetLookup, true);
    const matchedCatStatus = matchedBudgetCatName
      ? status.categoryStatuses.find((cs) =>
          categoryRawNamesMatch(cs.budget.categoryName, matchedBudgetCatName)
        )
      : undefined;

    if (matchedCatStatus) {
      const budgetDisplay = translateBudgetName(matchedCatStatus.budget.categoryName, lang);
      const matchingCatExpenses = completedExpenses.filter(
        (e) =>
          e.monthKey === target.key &&
          categoryRawNamesMatch(e.categoryName, matchedCatStatus.budget.categoryName)
      );
      const remainingText = matchedCatStatus.isExceeded
        ? tr(
            `надвишен с ${fmtEur(matchedCatStatus.overspentAmount)}`,
            `exceeded by ${fmtEur(matchedCatStatus.overspentAmount)}`,
            `excedido en ${fmtEur(matchedCatStatus.overspentAmount)}`
          )
        : tr(
            `остават ${fmtEur(matchedCatStatus.remaining)}`,
            `${fmtEur(matchedCatStatus.remaining)} remaining`,
            `restan ${fmtEur(matchedCatStatus.remaining)}`
          );

      return {
        answer: tr(
          `Бюджет „${budgetDisplay}“ за ${targetLabel}: изразходвани ${fmtEur(matchedCatStatus.spent)} от лимит ${fmtEur(matchedCatStatus.limit)} (${matchedCatStatus.percentage.toFixed(1)}%, ${remainingText}). Намерени записи: ${matchingCatExpenses.length}.`,
          `Budget "${budgetDisplay}" for ${targetLabel}: ${fmtEur(matchedCatStatus.spent)} spent of ${fmtEur(matchedCatStatus.limit)} limit (${matchedCatStatus.percentage.toFixed(1)}%, ${remainingText}). Records found: ${matchingCatExpenses.length}.`,
          `Presupuesto "${budgetDisplay}" para ${targetLabel}: ${fmtEur(matchedCatStatus.spent)} gastado de un límite de ${fmtEur(matchedCatStatus.limit)} (${matchedCatStatus.percentage.toFixed(1)}%, ${remainingText}). Registros encontrados: ${matchingCatExpenses.length}.`
        ),
        calculation: `${fmtEur(matchedCatStatus.spent)} / ${fmtEur(matchedCatStatus.limit)} = ${matchedCatStatus.percentage.toFixed(1)}% · ${remainingText}`,
        timeRangeLabel: targetLabel,
        matchedExpenses: matchingCatExpenses.map((e) => ({
          id: e.id,
          monthKey: e.monthKey,
          date: formatDateShort(e.date, en, lang),
          merchantOrCategory: e.merchantName || tCat(e.categoryName),
          categoryName: budgetDisplay,
          expenseAmount: e.amount,
          matchedAmount: e.amount,
          matchedKind: e.isFixed ? "fixed" : "category",
          matchedSnippet: e.note || undefined,
        })),
        totalMatchedAmount: parseFloat(matchedCatStatus.spent.toFixed(2)),
        matchedScope: {
          kind: "budget",
          label: budgetDisplay,
          count: matchingCatExpenses.length,
          total: parseFloat(matchedCatStatus.spent.toFixed(2)),
        },
        isZeroMatch: matchingCatExpenses.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const budgetStopWords = new Set([
      "budget",
      "budgets",
      "limit",
      "limits",
      "utilization",
      "overspent",
      "presupuesto",
      "presupuestos",
      "limite",
      "límite",
      "excedido",
      "бюджет",
      "бюджети",
      "бюджета",
      "лимит",
      "лимити",
      "лимита",
      "усвояване",
      "надвишен",
      "надвишени",
      "monthly",
      "месечен",
      "месечния",
      "mensual",
      "status",
      "статус",
      "estado",
      "execution",
      "изпълнение",
      "изпълнението",
      "усвояването",
      "ejecucion",
      "ejecución",
    ]);
    const unmatchedBudgetTerms = extractRawUnmatchedTokens(trimmed, budgetStopWords);
    const requestedBudgetLabel = explicitCategoryPhrase
      ? tCat(explicitCategoryPhrase)
      : unmatchedBudgetTerms.join(" ");

    if (explicitCategoryPhrase || unmatchedBudgetTerms.length > 0) {
      const budgetNames = status.categoryStatuses.map((cs) => cs.budget.categoryName);
      const similar = findSimilarCategoryNames(requestedBudgetLabel, budgetNames, lang);
      const similarHint =
        similar.length > 0
          ? tr(
              `\n\nПодобни категории: ${similar.join(", ")}`,
              `\n\nSimilar categories: ${similar.join(", ")}`,
              `\n\nCategorías similares: ${similar.join(", ")}`
            )
          : "";
      return {
        answer: tr(
          `Не намерих бюджет за категория:\n${requestedBudgetLabel}${similarHint}`,
          `No budget found for category:\n${requestedBudgetLabel}${similarHint}`,
          `No se encontró presupuesto para la categoría:\n${requestedBudgetLabel}${similarHint}`
        ),
        calculation: tr(
          `Проверени ${status.categoryStatuses.length} категорийни бюджета · 0 съвпадения за „${requestedBudgetLabel}“`,
          `Checked ${status.categoryStatuses.length} category budgets · 0 matches for "${requestedBudgetLabel}"`,
          `Comprobados ${status.categoryStatuses.length} presupuestos · 0 coincidencias para "${requestedBudgetLabel}"`
        ),
        timeRangeLabel: targetLabel,
        matchedExpenses: [],
        totalMatchedAmount: 0,
        matchedScope: {
          kind: "budget",
          label: requestedBudgetLabel,
          count: 0,
          total: 0,
        },
        isZeroMatch: true,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const exceeded = status.categoryStatuses.filter((c) => c.isExceeded);
    return {
      answer: tr(
        `Усвояване на бюджета за ${targetLabel}: ${fmtEur(status.totalSpent)} от ${fmtEur(status.totalMonthlyLimit)} (${status.totalPercentage.toFixed(1)}%). ${exceeded.length > 0 ? `Надвишени категории: ${exceeded.map((e) => translateBudgetName(e.budget.categoryName, lang)).join(", ")}.` : "Всички категорийни бюджети са в рамките на лимита."}`,
        `Budget utilization for ${targetLabel}: ${fmtEur(status.totalSpent)} of ${fmtEur(status.totalMonthlyLimit)} (${status.totalPercentage.toFixed(1)}%). ${exceeded.length > 0 ? `Exceeded: ${exceeded.map((e) => translateBudgetName(e.budget.categoryName, lang)).join(", ")}.` : "All category budgets are within limits."}`,
        `Uso del presupuesto para ${targetLabel}: ${fmtEur(status.totalSpent)} de ${fmtEur(status.totalMonthlyLimit)} (${status.totalPercentage.toFixed(1)}%). ${exceeded.length > 0 ? `Excedidos: ${exceeded.map((e) => translateBudgetName(e.budget.categoryName, lang)).join(", ")}.` : "Todos los presupuestos por categoría están dentro del límite."}`
      ),
      calculation: `${fmtEur(status.totalSpent)} / ${fmtEur(status.totalMonthlyLimit)} = ${status.totalPercentage.toFixed(1)}% · ${tr("Остатък", "Remaining", "Restante")}: ${fmtEur(status.totalRemaining)}`,
      timeRangeLabel: targetLabel,
      matchedExpenses: status.categoryStatuses.map((cs) => ({
        id: cs.budget.id,
        monthKey: target.key,
        date: `${cs.percentage.toFixed(0)}%`,
        merchantOrCategory: translateBudgetName(cs.budget.categoryName, lang),
        categoryName: `${tr("Лимит", "Limit", "Límite")} ${fmtEur(cs.limit)}`,
        expenseAmount: cs.spent,
        matchedAmount: cs.spent,
        matchedKind: "category",
        matchedSnippet: cs.isExceeded
          ? tr(
              `Надвишен с ${fmtEur(cs.overspentAmount)}`,
              `Exceeded by ${fmtEur(cs.overspentAmount)}`,
              `Excedido en ${fmtEur(cs.overspentAmount)}`
            )
          : tr(
              `Остават ${fmtEur(cs.remaining)}`,
              `Remaining ${fmtEur(cs.remaining)}`,
              `Restan ${fmtEur(cs.remaining)}`
            ),
      })),
      totalMatchedAmount: status.totalSpent,
      matchedScope: {
        kind: "budget",
        label: tr("Общ бюджет", "Monthly Budget", "Presupuesto mensual"),
        count: status.categoryStatuses.length,
        total: status.totalSpent,
      },
      isZeroMatch: status.categoryStatuses.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 8: Income queries (Completed / Realized incomes with strict Income Category filtering)
  // ------------------------------------------------------------------
  if (
    mentionsIncomeKeyword ||
    (!wantsExpenseOnly && Boolean(matchedIncomeCategory) && !matchedExpenseCategory)
  ) {
    const hasExplicitIncomeRange =
      /(?:last|past|this|year|month|all|selected|este|pasado|mes|a[nñ]o|todos|ultimos|últimos|последн|този|минал|предход|текущ|избран|годин|всички)/.test(
        norm
      ) ||
      Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_ES_TO_IDX).some((m) => norm.includes(m)) ||
      Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m)) ||
      /\b20\d{2}\b/.test(norm);

    const range = parseQueryTimeRange(
      trimmed,
      entries,
      activeMonth,
      !hasExplicitIncomeRange &&
        (Boolean(matchedIncomeCategory) ||
          Boolean(explicitCategoryPhrase) ||
          mentionsSalaryOnlyHint),
      en,
      lang
    );
    const scopedKeys = new Set(range.entries.map((e) => e.key));
    const inScopeCompleted = completedIncomes.filter((inc) =>
      range.kind === "all_months" ? true : scopedKeys.has(inc.monthKey)
    );
    const inScopeUpcoming = upcomingIncomes.filter((inc) =>
      range.kind === "all_months" ? true : scopedKeys.has(inc.monthKey)
    );

    const wantsFixedIncome =
      /(?:fixed|recurr|regular|fijo|recurrente|периодич|повтарящ|фиксиран|постоян)/.test(norm);
    const wantsAdditionalIncome =
      /(?:additional|variable|extra|bonus|one-time|adicional|puntual|допълнител|променлив|извънред|еднократ)/.test(
        norm
      );

    // Check if user requested a specific income category (e.g. "Salary", "Заплата", "Freelance", or custom/nonexistent category)
    const salaryCategoryMatch =
      matchedIncomeCategory ||
      (!explicitCategoryPhrase && mentionsSalaryOnlyHint
        ? incomeCategoryLookup.find((c) =>
            c.candidates.some((cand) =>
              /\b(?:заплата|salary|salario|sueldo)\b/.test(cand)
            )
          )?.rawName || tr("Заплата", "Salary", "Salario")
        : undefined);

    const targetIncomeCat =
      explicitCategoryPhrase && !wantsExpenseOnly
        ? matchedIncomeCategory || explicitCategoryPhrase
        : matchedIncomeCategory || salaryCategoryMatch;

    const incomeModifierStopWords = new Set([
      "recurring",
      "fixed",
      "regular",
      "additional",
      "variable",
      "extra",
      "one-time",
      "one",
      "received",
      "completed",
      "made",
      "get",
      "got",
      "net",
      "gross",
      "per",
      "each",
      "every",
      "average",
      "avg",
      "mean",
      "повтарящ",
      "повтарящи",
      "повтарящите",
      "периодичен",
      "периодични",
      "периодичните",
      "фиксиран",
      "фиксирани",
      "фиксираните",
      "постоянен",
      "постоянни",
      "постоянните",
      "допълнителен",
      "допълнителни",
      "допълнителните",
      "променлив",
      "променливи",
      "извънреден",
      "извънредни",
      "еднократен",
      "еднократни",
      "реализиран",
      "реализирани",
      "реализираните",
      "получил",
      "получих",
      "получени",
      "изкарах",
      "изкарал",
      "среден",
      "средни",
      "средно",
      "нето",
      "бруто",
      "fijo",
      "fijos",
      "recurrente",
      "recurrentes",
      "adicional",
      "adicionales",
      "puntual",
      "puntuales",
      "recibido",
      "recibidos",
      "ganado",
      "promedio",
      "medio",
      "neto",
      "bruto",
    ]);

    const unmatchedIncomeTerms =
      !targetIncomeCat && !mentionsSalaryOnlyHint
        ? extractRawUnmatchedTokens(trimmed, incomeModifierStopWords)
        : [];

    if (targetIncomeCat) {
      let filteredCompleted = inScopeCompleted.filter((inc) =>
        categoryRawNamesMatch(inc.categoryName, targetIncomeCat)
      );
      let filteredUpcoming = inScopeUpcoming.filter((inc) =>
        categoryRawNamesMatch(inc.categoryName, targetIncomeCat)
      );

      // Optional narrowing if combined with recurring/additional filter
      if (wantsFixedIncome && !wantsAdditionalIncome) {
        filteredCompleted = filteredCompleted.filter((inc) => inc.isFixed);
        filteredUpcoming = filteredUpcoming.filter((inc) => inc.isFixed);
      } else if (wantsAdditionalIncome && !wantsFixedIncome) {
        filteredCompleted = filteredCompleted.filter((inc) => !inc.isFixed);
        filteredUpcoming = filteredUpcoming.filter((inc) => !inc.isFixed);
      }

      const catDisplay = tCat(targetIncomeCat);
      const filteredSum = parseFloat(
        filteredCompleted.reduce((s, inc) => s + inc.amount, 0).toFixed(2)
      );

      const matchedEntries: AiChatMatchedExpense[] = filteredCompleted.map((inc) => ({
        id: inc.id,
        monthKey: inc.monthKey,
        date: formatDateShort(inc.date, en, lang),
        merchantOrCategory: tCat(inc.categoryName || targetIncomeCat),
        categoryName: catDisplay,
        expenseAmount: inc.amount,
        matchedAmount: inc.amount,
        matchedKind: "income",
        matchedSnippet:
          inc.note ||
          (inc.isFixed
            ? tr("Повтарящ се приход", "Recurring income", "Ingreso recurrente")
            : tr("Приход", "Income", "Ingreso")),
      }));

      const knownIncomeCats = Array.from(
        new Set([
          ...storedIncomeCategories.map((c) => c.name),
          ...allIncomes.map((i) => i.categoryName),
        ])
      );
      const similar =
        filteredCompleted.length === 0
          ? findSimilarCategoryNames(catDisplay, knownIncomeCats, lang)
          : [];
      const similarHint =
        similar.length > 0
          ? tr(
              `\n\nПодобни категории: ${similar.join(", ")}`,
              `\n\nSimilar categories: ${similar.join(", ")}`,
              `\n\nCategorías similares: ${similar.join(", ")}`
            )
          : "";

      return {
        answer:
          filteredCompleted.length > 0
            ? tr(
                `Приходи в категория „${catDisplay}“ за ${range.label}: ${fmtEur(filteredSum)} (${filteredCompleted.length} ${filteredCompleted.length === 1 ? "запис" : "записа"}).`,
                `Matched income category "${catDisplay}" for ${range.label}: ${filteredCompleted.length} ${filteredCompleted.length === 1 ? "record" : "records"} found, total ${fmtEur(filteredSum)}.`,
                `Categoría de ingresos "${catDisplay}" en ${range.label}: ${filteredCompleted.length} ${filteredCompleted.length === 1 ? "registro encontrado" : "registros encontrados"}, total ${fmtEur(filteredSum)}.`
              )
            : tr(
                `Не намерих приходи за категория:\n${catDisplay}${similarHint}`,
                `No income found for category:\n${catDisplay}${similarHint}`,
                `No se encontraron ingresos para la categoría:\n${catDisplay}${similarHint}`
              ),
        calculation:
          filteredCompleted.length > 0
            ? filteredCompleted
                .slice(0, 6)
                .map((i) => `${tCat(i.categoryName)} (${formatDateShort(i.date, en, lang)}): ${fmtEur(i.amount)}`)
                .join(" + ") + ` = ${fmtEur(filteredSum)}`
            : tr(
                `Проверени ${inScopeCompleted.length} прихода · 0 съвпадения за „${catDisplay}“ = €0.00`,
                `Checked ${inScopeCompleted.length} income records · 0 matches for "${catDisplay}" = €0.00`,
                `Comprobados ${inScopeCompleted.length} ingresos · 0 coincidencias para "${catDisplay}" = €0.00`
              ),
        timeRangeLabel: range.label,
        matchedExpenses: matchedEntries,
        totalMatchedAmount: filteredSum,
        matchedScope: {
          kind: "incomeCategory",
          label: catDisplay,
          count: filteredCompleted.length,
          total: filteredSum,
        },
        isZeroMatch: filteredCompleted.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    if (unmatchedIncomeTerms.length > 0) {
      let filteredByTerms = inScopeCompleted.filter(
        (inc) =>
          textMatchesAnyTerm(inc.categoryName, unmatchedIncomeTerms) ||
          textMatchesAnyTerm(tCat(inc.categoryName), unmatchedIncomeTerms) ||
          (inc.note && textMatchesAnyTerm(inc.note, unmatchedIncomeTerms))
      );
      if (wantsFixedIncome && !wantsAdditionalIncome) {
        filteredByTerms = filteredByTerms.filter((inc) => inc.isFixed);
      } else if (wantsAdditionalIncome && !wantsFixedIncome) {
        filteredByTerms = filteredByTerms.filter((inc) => !inc.isFixed);
      }

      const topicLabel = unmatchedIncomeTerms.join(" ");
      const termSum = parseFloat(
        filteredByTerms.reduce((s, inc) => s + inc.amount, 0).toFixed(2)
      );
      const knownIncomeCats = Array.from(
        new Set([
          ...storedIncomeCategories.map((c) => c.name),
          ...allIncomes.map((i) => i.categoryName),
        ])
      );
      const similar =
        filteredByTerms.length === 0
          ? findSimilarCategoryNames(topicLabel, knownIncomeCats, lang)
          : [];
      const similarHint =
        similar.length > 0
          ? tr(
              `\n\nПодобни категории: ${similar.join(", ")}`,
              `\n\nSimilar categories: ${similar.join(", ")}`,
              `\n\nCategorías similares: ${similar.join(", ")}`
            )
          : "";

      return {
        answer:
          filteredByTerms.length > 0
            ? tr(
                `Приходи за „${topicLabel}“ през ${range.label}: ${fmtEur(termSum)} (${filteredByTerms.length} ${filteredByTerms.length === 1 ? "запис" : "записа"}).`,
                `Matched income for "${topicLabel}" in ${range.label}: ${filteredByTerms.length} ${filteredByTerms.length === 1 ? "record" : "records"}, total ${fmtEur(termSum)}.`,
                `Ingresos para "${topicLabel}" en ${range.label}: ${filteredByTerms.length} ${filteredByTerms.length === 1 ? "registro" : "registros"}, total ${fmtEur(termSum)}.`
              )
            : tr(
                `Не намерих приходи за:\n${topicLabel}${similarHint}`,
                `No income found matching:\n${topicLabel}${similarHint}`,
                `No se encontraron ingresos para:\n${topicLabel}${similarHint}`
              ),
        calculation:
          filteredByTerms.length > 0
            ? filteredByTerms
                .slice(0, 6)
                .map((i) => `${tCat(i.categoryName)}: ${fmtEur(i.amount)}`)
                .join(" + ") + ` = ${fmtEur(termSum)}`
            : tr(
                `Проверени ${inScopeCompleted.length} прихода · 0 съвпадения за „${topicLabel}“ = €0.00`,
                `Checked ${inScopeCompleted.length} income records · 0 matches for "${topicLabel}" = €0.00`,
                `Comprobados ${inScopeCompleted.length} ingresos · 0 coincidencias para "${topicLabel}" = €0.00`
              ),
        timeRangeLabel: range.label,
        matchedExpenses: filteredByTerms.map((inc) => ({
          id: inc.id,
          monthKey: inc.monthKey,
          date: formatDateShort(inc.date, en, lang),
          merchantOrCategory: tCat(inc.categoryName || "Приход"),
          categoryName: tCat(inc.categoryName || "Приход"),
          expenseAmount: inc.amount,
          matchedAmount: inc.amount,
          matchedKind: "income",
          matchedSnippet: inc.note || undefined,
        })),
        totalMatchedAmount: termSum,
        matchedScope: {
          kind: "incomeCategory",
          label: topicLabel,
          count: filteredByTerms.length,
          total: termSum,
        },
        isZeroMatch: filteredByTerms.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    if (wantsFixedIncome && !wantsAdditionalIncome) {
      const fixedIncomes = inScopeCompleted.filter((inc) => inc.isFixed);
      const upcomingFixed = inScopeUpcoming.filter((inc) => inc.isFixed);
      const fixedSum = fixedIncomes.reduce((s, inc) => s + inc.amount, 0);
      const upcomingFixedSum = upcomingFixed.reduce((s, inc) => s + inc.amount, 0);

      const matchedFixed: AiChatMatchedExpense[] = fixedIncomes.map((inc) => ({
        id: inc.id,
        monthKey: inc.monthKey,
        date: formatDateShort(inc.date, en, lang),
        merchantOrCategory: tCat(inc.categoryName || "Приход"),
        categoryName: tr("Повтарящ се приход", "Recurring income", "Ingreso recurrente"),
        expenseAmount: inc.amount,
        matchedAmount: inc.amount,
        matchedKind: "income",
        matchedSnippet: inc.note || tr("Повтарящ се приход", "Recurring income", "Ingreso recurrente"),
      }));

      const upcomingSuffix =
        upcomingFixed.length > 0
          ? tr(
              ` Очакват се и ${upcomingFixed.length} предстоящи повтарящи се (${fmtEur(upcomingFixedSum)}).`,
              ` Plus ${upcomingFixed.length} upcoming recurring (${fmtEur(upcomingFixedSum)}).`,
              ` Además hay ${upcomingFixed.length} recurrentes próximos (${fmtEur(upcomingFixedSum)}).`
            )
          : "";

      return {
        answer:
          fixedIncomes.length > 0
            ? tr(
                `Повтарящи се приходи за ${range.label}: ${fmtEur(fixedSum)} (${fixedIncomes.length} реализирани записа).${upcomingSuffix}`,
                `Recurring income in ${range.label}: ${fmtEur(fixedSum)} across ${fixedIncomes.length} completed entries.${upcomingSuffix}`,
                `Ingresos recurrentes en ${range.label}: ${fmtEur(fixedSum)} en ${fixedIncomes.length} registros realizados.${upcomingSuffix}`
              )
            : tr(
                `Няма реализирани повтарящи се приходи за ${range.label}.${upcomingSuffix}`,
                `No completed recurring income recorded in ${range.label}.${upcomingSuffix}`,
                `No hay ingresos recurrentes realizados en ${range.label}.${upcomingSuffix}`
              ),
        calculation:
          fixedIncomes.length > 0
            ? fixedIncomes
                .slice(0, 6)
                .map((i) => `${tCat(i.categoryName)}: ${fmtEur(i.amount)}`)
                .join(" + ") + ` = ${fmtEur(fixedSum)}`
            : tr(
                "0 повтарящи се прихода = €0.00",
                "0 recurring incomes = €0.00",
                "0 ingresos recurrentes = €0.00"
              ),
        timeRangeLabel: range.label,
        matchedExpenses: matchedFixed,
        totalMatchedAmount: parseFloat(fixedSum.toFixed(2)),
        matchedScope: {
          kind: "type",
          label: tr("Повтарящи се приходи", "Recurring Income", "Ingresos recurrentes"),
          count: fixedIncomes.length,
          total: parseFloat(fixedSum.toFixed(2)),
        },
        isZeroMatch: fixedIncomes.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    if (wantsAdditionalIncome && !wantsFixedIncome) {
      const additionalIncomes = inScopeCompleted.filter((inc) => !inc.isFixed);
      const additionalSum = additionalIncomes.reduce((s, inc) => s + inc.amount, 0);

      const matchedAdditional: AiChatMatchedExpense[] = additionalIncomes.map((inc) => ({
        id: inc.id,
        monthKey: inc.monthKey,
        date: formatDateShort(inc.date, en, lang),
        merchantOrCategory: tCat(inc.categoryName || "Приход"),
        categoryName: tr("Допълнителен приход", "Additional income", "Ingreso adicional"),
        expenseAmount: inc.amount,
        matchedAmount: inc.amount,
        matchedKind: "income",
        matchedSnippet: inc.note || tr("Еднократен приход", "One-time income", "Ingreso puntual"),
      }));

      return {
        answer:
          additionalIncomes.length > 0
            ? tr(
                `Допълнителни приходи за ${range.label}: ${fmtEur(additionalSum)} (${additionalIncomes.length} реализирани записа).`,
                `Additional (one-time) income in ${range.label}: ${fmtEur(additionalSum)} across ${additionalIncomes.length} completed entries.`,
                `Ingresos adicionales en ${range.label}: ${fmtEur(additionalSum)} en ${additionalIncomes.length} registros realizados.`
              )
            : tr(
                `Няма реализирани допълнителни приходи за ${range.label}.`,
                `No completed additional income recorded in ${range.label}.`,
                `No hay ingresos adicionales realizados en ${range.label}.`
              ),
        calculation:
          additionalIncomes.length > 0
            ? additionalIncomes
                .slice(0, 6)
                .map((i) => `${tCat(i.categoryName)}: ${fmtEur(i.amount)}`)
                .join(" + ") + ` = ${fmtEur(additionalSum)}`
            : tr(
                "0 допълнителни прихода = €0.00",
                "0 additional incomes = €0.00",
                "0 ingresos adicionales = €0.00"
              ),
        timeRangeLabel: range.label,
        matchedExpenses: matchedAdditional,
        totalMatchedAmount: parseFloat(additionalSum.toFixed(2)),
        matchedScope: {
          kind: "type",
          label: tr("Допълнителни приходи", "Additional Income", "Ingresos adicionales"),
          count: additionalIncomes.length,
          total: parseFloat(additionalSum.toFixed(2)),
        },
        isZeroMatch: additionalIncomes.length === 0,
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }

    const totalInc = inScopeCompleted.reduce((s, inc) => s + inc.amount, 0);
    const fixedIncSum = inScopeCompleted
      .filter((inc) => inc.isFixed)
      .reduce((s, inc) => s + inc.amount, 0);
    const additionalIncSum = inScopeCompleted
      .filter((inc) => !inc.isFixed)
      .reduce((s, inc) => s + inc.amount, 0);

    const matchedIncomes: AiChatMatchedExpense[] = inScopeCompleted.map((inc) => ({
      id: inc.id,
      monthKey: inc.monthKey,
      date: formatDateShort(inc.date, en, lang),
      merchantOrCategory: tCat(inc.categoryName || "Приход"),
      categoryName: inc.isFixed
        ? tr("Повтарящ се приход", "Recurring income", "Ingreso recurrente")
        : tr("Допълнителен приход", "Additional income", "Ingreso adicional"),
      expenseAmount: inc.amount,
      matchedAmount: inc.amount,
      matchedKind: "income",
      matchedSnippet:
        inc.note ||
        (inc.isFixed
          ? tr("Повтарящ се", "Recurring", "Recurrente")
          : tr("Допълнителен", "Additional", "Adicional")),
    }));

    return {
      answer: tr(
        `Общи реализирани приходи за ${range.label}: ${fmtEur(totalInc)} (${matchedIncomes.length} записа) — Повтарящи се: ${fmtEur(fixedIncSum)} · Допълнителни: ${fmtEur(additionalIncSum)}.`,
        `Total completed income in ${range.label}: ${fmtEur(totalInc)} across ${matchedIncomes.length} entries (Recurring: ${fmtEur(fixedIncSum)}, Additional: ${fmtEur(additionalIncSum)}).`,
        `Ingresos realizados totales en ${range.label}: ${fmtEur(totalInc)} en ${matchedIncomes.length} registros (Recurrentes: ${fmtEur(fixedIncSum)}, Adicionales: ${fmtEur(additionalIncSum)}).`
      ),
      calculation:
        matchedIncomes.length > 0
          ? tr(
              `Повтарящи се ${fmtEur(fixedIncSum)} + Допълнителни ${fmtEur(additionalIncSum)} = ${fmtEur(totalInc)}`,
              `Recurring ${fmtEur(fixedIncSum)} + Additional ${fmtEur(additionalIncSum)} = ${fmtEur(totalInc)}`,
              `Recurrentes ${fmtEur(fixedIncSum)} + Adicionales ${fmtEur(additionalIncSum)} = ${fmtEur(totalInc)}`
            )
          : "0.00",
      timeRangeLabel: range.label,
      matchedExpenses: matchedIncomes,
      totalMatchedAmount: parseFloat(totalInc.toFixed(2)),
      matchedScope: {
        kind: "type",
        label: tr("Всички приходи", "All Income", "Todos los ingresos"),
        count: matchedIncomes.length,
        total: parseFloat(totalInc.toFixed(2)),
      },
      isZeroMatch: matchedIncomes.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // ------------------------------------------------------------------
  // INTENT 9: Deep Search across Expenses, Categories, Merchants, Notes, Receipt Items, Electricity
  // ------------------------------------------------------------------
  const hasExplicitRange =
    /(?:last|past|this|year|month|all|selected|este|pasado|mes|a[nñ]o|todos|ultimos|últimos|последн|този|минал|предход|текущ|избран|годин|всички)/.test(
      norm
    ) ||
    Object.keys(MONTHS_EN_TO_IDX).some((m) => norm.includes(m)) ||
    Object.keys(MONTHS_ES_TO_IDX).some((m) => norm.includes(m)) ||
    Object.keys(MONTHS_BG_LOWER_TO_IDX).some((m) => norm.includes(m)) ||
    /\b20\d{2}\b/.test(norm);

  const range = parseQueryTimeRange(trimmed, entries, activeMonth, !hasExplicitRange, en, lang);
  const scopedKeys = new Set(range.entries.map((e) => e.key));
  const scopedExpenses =
    range.kind === "all_months"
      ? completedExpenses
      : completedExpenses.filter((e) => scopedKeys.has(e.monthKey));

  const { terms, matchedGroups, displayTopic } = extractSearchTermsFromQuestion(trimmed, en);

  // Special Electricity check if user asks specifically about electricity/power
  if (matchedGroups.some((g) => g.id === "electricity") && electricityHistory.length > 0 && !explicitCategoryPhrase) {
    const scopedElec = range.entries.map((e) => ({
      key: e.key,
      displayKey: formatLocalizedMonthYear(e.key, lang),
      cost: calculateMonthElectricity(e.month, e.year, e.record),
    }));
    const elecTotal = scopedElec.reduce((s, x) => s + x.cost, 0);
    if (elecTotal > 0) {
      return {
        answer: tr(
          `Разходи за електроенергия за ${range.label}: ${fmtEur(elecTotal)}.`,
          `Electricity cost in ${range.label}: ${fmtEur(elecTotal)}.`,
          `Coste de electricidad en ${range.label}: ${fmtEur(elecTotal)}.`
        ),
        calculation: scopedElec.map((x) => `${x.displayKey}: ${fmtEur(x.cost)}`).join(" + ") + ` = ${fmtEur(elecTotal)}`,
        timeRangeLabel: range.label,
        matchedExpenses: scopedElec
          .filter((x) => x.cost > 0)
          .map((x, idx) => ({
            id: `elec_${idx}_${x.key}`,
            monthKey: x.key,
            date: x.displayKey,
            merchantOrCategory: tr("Сметка ТОК", "Electricity Bill", "Factura eléctrica"),
            categoryName: tr("Електроенергия", "Electricity", "Electricidad"),
            expenseAmount: x.cost,
            matchedAmount: x.cost,
            matchedKind: "electricity",
          })),
        totalMatchedAmount: parseFloat(elecTotal.toFixed(2)),
        matchedScope: {
          kind: "category",
          label: tr("Електроенергия", "Electricity", "Electricidad"),
          count: scopedElec.filter((x) => x.cost > 0).length,
          total: parseFloat(elecTotal.toFixed(2)),
        },
        followUpSuggestions: buildSuggestions(en, lang),
      };
    }
  }

  // Exact Expense Category scoping:
  // If user asked about a specific Expense Category (either recognized exact category OR explicit "category <X>" with expense intent),
  // strictly match ONLY expenses in that exact category — NEVER broaden to notes/items in other categories or fall back to income!
  const targetExpenseCat =
    matchedExpenseCategory ||
    (explicitCategoryPhrase && !wantsIncomeOnly ? explicitCategoryPhrase : undefined);

  if (targetExpenseCat && (matchedGroups.length === 0 || Boolean(explicitCategoryPhrase) || matchedExpenseCategory)) {
    const exactCatMatches = scopedExpenses.filter((exp) =>
      categoryRawNamesMatch(exp.categoryName, targetExpenseCat)
    );
    const catTotal = parseFloat(
      exactCatMatches.reduce((s, e) => s + e.amount, 0).toFixed(2)
    );
    const catDisplay = tCat(targetExpenseCat);

    const matchedCatList: AiChatMatchedExpense[] = exactCatMatches.map((exp) => ({
      id: exp.id,
      monthKey: exp.monthKey,
      date: formatDateShort(exp.date, en, lang),
      merchantOrCategory: exp.merchantName || tCat(exp.categoryName),
      categoryName: tCat(exp.categoryName),
      expenseAmount: exp.amount,
      matchedAmount: exp.amount,
      matchedKind: "category",
      matchedSnippet:
        exp.parsedItems.length > 0
          ? `${exp.parsedItems.length} ${tr("артикула", "items", "artículos")}`
          : exp.note || undefined,
    }));

    const knownExpCats = Array.from(
      new Set([
        ...storedCategories.map((c) => c.name),
        ...allExpenses.map((e) => e.categoryName),
      ])
    );
    const similar =
      exactCatMatches.length === 0
        ? findSimilarCategoryNames(catDisplay, knownExpCats, lang)
        : [];
    const similarHint =
      similar.length > 0
        ? tr(
            `\n\nПодобни категории: ${similar.join(", ")}`,
            `\n\nSimilar categories: ${similar.join(", ")}`,
            `\n\nCategorías similares: ${similar.join(", ")}`
          )
        : "";

    return {
      answer:
        exactCatMatches.length > 0
          ? tr(
              `Разходи в категория „${catDisplay}“ за ${range.label}: ${fmtEur(catTotal)} (${exactCatMatches.length} ${exactCatMatches.length === 1 ? "запис" : "записа"}).`,
              `Matched category "${catDisplay}" for ${range.label}: ${exactCatMatches.length} ${exactCatMatches.length === 1 ? "expense" : "expenses"} found, total ${fmtEur(catTotal)}.`,
              `Categoría "${catDisplay}" en ${range.label}: ${exactCatMatches.length} ${exactCatMatches.length === 1 ? "gasto encontrado" : "gastos encontrados"}, total ${fmtEur(catTotal)}.`
            )
          : tr(
              `Не намерих разходи за категория:\n${catDisplay}${similarHint}`,
              `No expenses found for category:\n${catDisplay}${similarHint}`,
              `No se encontraron gastos para la categoría:\n${catDisplay}${similarHint}`
            ),
      calculation:
        exactCatMatches.length > 0
          ? exactCatMatches
              .slice(0, 6)
              .map((e) => `${e.merchantName || tCat(e.categoryName)} (${formatDateShort(e.date, en, lang)}): ${fmtEur(e.amount)}`)
              .join(" + ") + ` = ${fmtEur(catTotal)}`
          : tr(
              `Проверени ${scopedExpenses.length} разхода · 0 записа в категория „${catDisplay}“ = €0.00`,
              `Checked ${scopedExpenses.length} expenses · 0 entries in category "${catDisplay}" = €0.00`,
              `Comprobados ${scopedExpenses.length} gastos · 0 registros en la categoría "${catDisplay}" = €0.00`
            ),
      timeRangeLabel: range.label,
      matchedExpenses: matchedCatList,
      totalMatchedAmount: catTotal,
      matchedScope: {
        kind: "category",
        label: catDisplay,
        count: exactCatMatches.length,
        total: catTotal,
      },
      isZeroMatch: exactCatMatches.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // If no meaningful search terms (e.g. "total spending this month" / "колко похарчих общо")
  if (terms.length === 0) {
    const totalExp = scopedExpenses.reduce((s, e) => s + e.amount, 0);
    const totalInc = range.entries.reduce(
      (s, e) => s + calculateMonthIncome(e.month, e.year, e.record),
      0
    );
    return {
      answer: tr(
        `Общи разходи за ${range.label}: ${fmtEur(totalExp)} (${scopedExpenses.length} записа). Приходи: ${fmtEur(totalInc)}.`,
        `Total spending in ${range.label}: ${fmtEur(totalExp)} (${scopedExpenses.length} expenses). Income: ${fmtEur(totalInc)}.`,
        `Gasto total en ${range.label}: ${fmtEur(totalExp)} (${scopedExpenses.length} gastos). Ingresos: ${fmtEur(totalInc)}.`
      ),
      calculation: tr(
        `Разходи (${scopedExpenses.length} записа) = ${fmtEur(totalExp)} | Нетен баланс = ${fmtEur(totalInc - totalExp)}`,
        `Expenses (${scopedExpenses.length} entries) = ${fmtEur(totalExp)} | Net balance = ${fmtEur(totalInc - totalExp)}`,
        `Gastos (${scopedExpenses.length} registros) = ${fmtEur(totalExp)} | Balance neto = ${fmtEur(totalInc - totalExp)}`
      ),
      timeRangeLabel: range.label,
      matchedExpenses: scopedExpenses
        .slice()
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8)
        .map((e) => ({
          id: e.id,
          monthKey: e.monthKey,
          date: formatDateShort(e.date, en, lang),
          merchantOrCategory: e.merchantName || tCat(e.categoryName),
          categoryName: tCat(e.categoryName),
          expenseAmount: e.amount,
          matchedAmount: e.amount,
          matchedKind: e.isFixed ? "fixed" : "category",
          matchedSnippet: e.note ? e.note.split("\n").slice(0, 2).join(", ") : undefined,
        })),
      totalMatchedAmount: parseFloat(totalExp.toFixed(2)),
      matchedScope: {
        kind: "type",
        label: tr("Всички разходи", "All Expenses", "Todos los gastos"),
        count: scopedExpenses.length,
        total: parseFloat(totalExp.toFixed(2)),
      },
      isZeroMatch: scopedExpenses.length === 0,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  // Deep Match across category, merchant, priced receiptItems (using finalPrice), and unpriced note lines
  const matchedList: AiChatMatchedExpense[] = [];
  let itemizedSum = 0;
  let merchantOrCatSum = 0;
  let unitemizedNoteSum = 0;
  const calculationParts: string[] = [];

  for (const exp of scopedExpenses) {
    const merchantMatch = Boolean(exp.merchantName && textMatchesAnyTerm(exp.merchantName, terms));
    const categoryMatch =
      textMatchesAnyTerm(exp.categoryName, terms) ||
      textMatchesAnyTerm(tCat(exp.categoryName), terms);

    // Check itemized receipt lines first (using finalPrice ?? price after discount!)
    const matchedReceiptItems = exp.parsedItems.filter((it) =>
      textMatchesAnyTerm(it.name, terms)
    );

    // If user asked directly for a merchant (e.g. "Lidl") or category (e.g. "Fuel"), sum full expense once
    if (merchantMatch || categoryMatch) {
      merchantOrCatSum += exp.amount;
      calculationParts.push(`${exp.merchantName || tCat(exp.categoryName)} (${fmtEur(exp.amount)})`);
      matchedList.push({
        id: exp.id,
        monthKey: exp.monthKey,
        date: formatDateShort(exp.date, en, lang),
        merchantOrCategory: exp.merchantName || tCat(exp.categoryName),
        categoryName: tCat(exp.categoryName),
        expenseAmount: exp.amount,
        matchedAmount: exp.amount,
        matchedKind: merchantMatch ? "merchant" : "category",
        matchedSnippet:
          exp.parsedItems.length > 0
            ? `${exp.parsedItems.length} ${tr("артикула", "items", "artículos")}`
            : exp.note || undefined,
      });
      continue;
    }

    if (matchedReceiptItems.length > 0) {
      const itemsSubtotal = matchedReceiptItems.reduce(
        (s, it) => s + (Number(it.finalPrice ?? it.price) || 0),
        0
      );
      itemizedSum += itemsSubtotal;
      const snippet = matchedReceiptItems
        .map((it) => {
          const p = it.finalPrice ?? it.price;
          const q = it.quantity && it.quantity >= 1 ? `${it.quantity} x ` : "";
          return `${q}${it.name} (${fmtEur(p)})`;
        })
        .join(", ");
      calculationParts.push(`${snippet} [${exp.merchantName || tCat(exp.categoryName)}]`);
      matchedList.push({
        id: exp.id,
        monthKey: exp.monthKey,
        date: formatDateShort(exp.date, en, lang),
        merchantOrCategory: exp.merchantName || tCat(exp.categoryName),
        categoryName: tCat(exp.categoryName),
        expenseAmount: exp.amount,
        matchedAmount: parseFloat(itemsSubtotal.toFixed(2)),
        matchedKind: "item",
        matchedSnippet: snippet,
      });
      continue;
    }

    // Check unpriced plain text lines in notes (e.g. "Lidl €42\nBread\nWater\nCigarettes")
    const matchedPlainLines = exp.unpricedNoteLines.filter((line) =>
      textMatchesAnyTerm(line, terms)
    );
    const noteWholeMatch =
      matchedPlainLines.length === 0 && exp.note && textMatchesAnyTerm(exp.note, terms);

    if (matchedPlainLines.length > 0 || noteWholeMatch) {
      unitemizedNoteSum += exp.amount;
      const snippetText =
        matchedPlainLines.length > 0 ? matchedPlainLines.join(", ") : exp.note;
      calculationParts.push(
        `${exp.merchantName || tCat(exp.categoryName)} (${fmtEur(exp.amount)} — ${tr("бележка", "note", "nota")}: „${snippetText}“)`
      );
      matchedList.push({
        id: exp.id,
        monthKey: exp.monthKey,
        date: formatDateShort(exp.date, en, lang),
        merchantOrCategory: exp.merchantName || tCat(exp.categoryName),
        categoryName: tCat(exp.categoryName),
        expenseAmount: exp.amount,
        matchedAmount: exp.amount,
        matchedKind: "note",
        matchedSnippet: snippetText,
      });
    }
  }

  const totalMatched = parseFloat(
    (itemizedSum + merchantOrCatSum + unitemizedNoteSum).toFixed(2)
  );

  if (matchedList.length === 0) {
    // Only check income records if the user did NOT explicitly ask for expenses or an expense category
    if (!wantsExpenseOnly && !explicitCategoryPhrase) {
      const scopedIncomeMatches = completedIncomes.filter(
        (inc) =>
          (scopedKeys.size > 0 ? scopedKeys.has(inc.monthKey) : true) &&
          (textMatchesAnyTerm(inc.categoryName, terms) ||
            textMatchesAnyTerm(tCat(inc.categoryName), terms) ||
            (inc.note && textMatchesAnyTerm(inc.note, terms)))
      );

      if (scopedIncomeMatches.length > 0) {
        const totalIncMatch = parseFloat(
          scopedIncomeMatches.reduce((s, inc) => s + inc.amount, 0).toFixed(2)
        );
        const calcStr =
          scopedIncomeMatches
            .slice(0, 6)
            .map((i) => `${tCat(i.categoryName)}: ${fmtEur(i.amount)}`)
            .join(" + ") + ` = ${fmtEur(totalIncMatch)}`;

        return {
          answer: tr(
            `Открити са ${scopedIncomeMatches.length} прихода за „${displayTopic}“ през ${range.label} на обща стойност ${fmtEur(totalIncMatch)}.`,
            `Found ${scopedIncomeMatches.length} income ${scopedIncomeMatches.length === 1 ? "entry" : "entries"} matching "${displayTopic}" in ${range.label} totaling ${fmtEur(totalIncMatch)}.`,
            `Se encontraron ${scopedIncomeMatches.length} ${scopedIncomeMatches.length === 1 ? "ingreso" : "ingresos"} para "${displayTopic}" en ${range.label} por un total de ${fmtEur(totalIncMatch)}.`
          ),
          calculation: calcStr,
          timeRangeLabel: range.label,
          matchedExpenses: scopedIncomeMatches.map((inc) => ({
            id: inc.id,
            monthKey: inc.monthKey,
            date: formatDateShort(inc.date, en, lang),
            merchantOrCategory: tCat(inc.categoryName),
            categoryName: tCat(inc.categoryName),
            expenseAmount: inc.amount,
            matchedAmount: inc.amount,
            matchedKind: "income",
            matchedSnippet: inc.note || undefined,
          })),
          totalMatchedAmount: totalIncMatch,
          matchedScope: {
            kind: "incomeCategory",
            label: displayTopic,
            count: scopedIncomeMatches.length,
            total: totalIncMatch,
          },
          followUpSuggestions: buildSuggestions(en, lang),
        };
      }
    }

    const knownCatMatch =
      storedCategories.find((c) => textMatchesAnyTerm(c.name, terms)) ||
      (!wantsExpenseOnly
        ? storedIncomeCategories.find((c) => textMatchesAnyTerm(c.name, terms))
        : undefined);
    const knownCatDisplay = knownCatMatch ? tCat(knownCatMatch.name) : displayTopic;
    const knownExpCats = Array.from(
      new Set([...storedCategories.map((c) => c.name), ...allExpenses.map((e) => e.categoryName)])
    );
    const similar = !knownCatMatch
      ? findSimilarCategoryNames(knownCatDisplay, knownExpCats, lang)
      : [];
    const similarHint =
      similar.length > 0
        ? tr(
            `\n\nПодобни категории: ${similar.join(", ")}`,
            `\n\nSimilar categories: ${similar.join(", ")}`,
            `\n\nCategorías similares: ${similar.join(", ")}`
          )
        : "";
    return {
      answer: tr(
        `Не бяха открити разходи, артикули от касови бележки или бележки за „${knownCatDisplay}“ през ${range.label} (0 записа, €0.00).${similarHint}`,
        `No expenses, receipt items, or notes matching "${knownCatDisplay}" were found in ${range.label} (0 records, €0.00).${similarHint}`,
        `No se encontraron gastos, artículos de recibos o notas para "${knownCatDisplay}" en ${range.label} (0 registros, €0.00).${similarHint}`
      ),
      calculation: tr(
        `Проверени ${scopedExpenses.length} разхода (категории, търговци, артикули и бележки)${knownCatMatch ? ` · Категория „${knownCatDisplay}“ има €0.00 за периода` : ""}.`,
        `Checked ${scopedExpenses.length} expenses (categories, merchants, items, and notes)${knownCatMatch ? ` · Category "${knownCatDisplay}" has €0.00 in this period` : ""}.`,
        `Comprobados ${scopedExpenses.length} gastos (categorías, comercios, artículos y notas)${knownCatMatch ? ` · La categoría "${knownCatDisplay}" tiene €0.00 en este período` : ""}.`
      ),
      timeRangeLabel: range.label,
      matchedExpenses: [],
      totalMatchedAmount: 0,
      matchedScope: {
        kind: "category",
        label: knownCatDisplay,
        count: 0,
        total: 0,
      },
      isZeroMatch: true,
      followUpSuggestions: buildSuggestions(en, lang),
    };
  }

  const hasMixedUnitemizedNote = unitemizedNoteSum > 0 && matchedList.some((m) => m.matchedKind === "note");
  let answerText = "";
  if (en) {
    answerText = hasMixedUnitemizedNote && itemizedSum === 0 && merchantOrCatSum === 0
      ? tr(
          "",
          `Found ${matchedList.length} ${matchedList.length === 1 ? "expense" : "expenses"} mentioning "${displayTopic}" in notes during ${range.label} (note total: ${fmtEur(totalMatched)}, since no per-item price was listed in the note).`,
          `Se encontraron ${matchedList.length} ${matchedList.length === 1 ? "gasto" : "gastos"} que mencionan "${displayTopic}" en notas durante ${range.label} (total de notas: ${fmtEur(totalMatched)}).`
        )
      : tr(
          "",
          `Total spent on "${displayTopic}" in ${range.label}: ${fmtEur(totalMatched)} across ${matchedList.length} ${matchedList.length === 1 ? "match" : "matches"}.`,
          `Total gastado en "${displayTopic}" en ${range.label}: ${fmtEur(totalMatched)} en ${matchedList.length} ${matchedList.length === 1 ? "coincidencia" : "coincidencias"}.`
        );
  } else {
    answerText = hasMixedUnitemizedNote && itemizedSum === 0 && merchantOrCatSum === 0
      ? `Открити са ${matchedList.length} разхода с „${displayTopic}“ в бележката за ${range.label} (обща стойност на бележките: ${fmtEur(totalMatched)}, тъй като в бележката няма единична цена на артикула).`
      : `Общо похарчено за „${displayTopic}“ за ${range.label}: ${fmtEur(totalMatched)} (${matchedList.length} ${matchedList.length === 1 ? "съвпадение" : "съвпадения"}).`;
  }

  const calcFormula =
    calculationParts.length <= 6
      ? `${calculationParts.join(" + ")} = ${fmtEur(totalMatched)}`
      : `${calculationParts.slice(0, 5).join(" + ")} + ${tr(`още ${calculationParts.length - 5}`, `${calculationParts.length - 5} more`, `${calculationParts.length - 5} más`)} = ${fmtEur(totalMatched)}`;

  return {
    answer: answerText,
    calculation: calcFormula,
    timeRangeLabel: range.label,
    matchedExpenses: matchedList,
    totalMatchedAmount: totalMatched,
    matchedScope: {
      kind: "category",
      label: displayTopic,
      count: matchedList.length,
      total: totalMatched,
    },
    followUpSuggestions: buildSuggestions(en, lang),
  };
}
