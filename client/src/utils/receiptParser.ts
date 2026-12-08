/**
 * Robust Receipt Text Parser (Bulgarian-First + Euro-First + English Backwards Compatible)
 * Performs deterministic local text extraction on OCR outputs without requiring Gemini.
 */

import { cleanReceiptDiscountLabel } from "@shared/receiptOcrGemini";

export interface ReceiptLocationCandidate {
  placeName?: string;
  address: string;
  tier: number;
  score: number;
  isCompanyHq?: boolean;
}

export interface ParsedReceiptData {
  merchantName: string;
  date: string;
  dateDetected: boolean;
  datePriority?: number;
  dateHasTimestamp?: boolean;
  dateIsFooter?: boolean;
  dateFallbackReason?: string;
  totalAmount: number;
  itemsTotal: number;
  totalDifference: number;
  totalDifferencePercent: number;
  totalMismatchWarning?: string;
  expectedItemsCount?: number;
  discountTotal?: number;
  subtotal?: number;
  tax?: number;
  currency: string;
  items: Array<{
    name: string;
    price: number;
    quantity: number;
    originalPrice?: number;
    discount?: number;
    finalPrice?: number;
    discountLabel?: string;
  }>;
  notesFormatted: string;
  confidence: "high" | "medium" | "low";
  matchedRule?: string;
  merchantRule?: string;
  dateRule?: string;
  detectedAddress?: string;
  detectedPlaceName?: string;
  addressTier?: number;
  addressRule?: string;
  locationCandidates?: ReceiptLocationCandidate[];
  warnings: string[];
}

interface KnownMerchantRule {
  canonical: string;
  categoryHint: string;
  patterns: RegExp[];
}

const KNOWN_BG_MERCHANTS: KnownMerchantRule[] = [
  {
    canonical: "Kaufland",
    categoryHint: "храна",
    patterns: [
      /kaufland/i,
      /кауфланд/i,
      /kauf[1l|]and/i,
      /kauf[1l|]4nd/i,
      /кауфла[ин][дл]/i,
      /кауфаанд/i,
    ],
  },
  {
    canonical: "Lidl",
    categoryHint: "храна",
    patterns: [
      /\blidl\b/i,
      /лидл/i,
      /лидъл/i,
      /дидл/i,
      /\bлида\b/i,
      /\bl1dl\b/i,
      /\bl[i1|!]d[l1|]\b/i,
      /л[иn1][дa][л1]/i,
    ],
  },
  {
    canonical: "Billa",
    categoryHint: "храна",
    patterns: [
      /\bbilla\b/i,
      /билла/i,
      /(?:^|[^а-яА-Яa-zA-Z])била(?:$|[^а-яА-Яa-zA-Z])/i,
      /\bb[1i|]ll[a4]\b/i,
      /\b8illa\b/i,
      /8илла/i,
      /б[иn]лл[аa]/i,
    ],
  },
  {
    canonical: "Fantastico",
    categoryHint: "храна",
    patterns: [
      /fantastico/i,
      /фантастико/i,
      /фантастико\s*груп/i,
      /вантастико/i,
      /фант[аa]стик[о0]/i,
    ],
  },
  {
    canonical: "T Market",
    categoryHint: "храна",
    patterns: [
      /\bt[\s-]*market\b/i,
      /т[\s-]*маркет/i,
      /т[\s-]*марке[тг]/i,
      /максима\s*българия/i,
      /maxima\s*bulgaria/i,
    ],
  },
  {
    canonical: "Metro",
    categoryHint: "храна",
    patterns: [
      /\bmetro\b/i,
      /метро\s*кеш/i,
      /м[еe]тр[о0]\s*к[еe]ш/i,
      /m[eе]t[pр][oо0]/i,
      /(?:^|[^а-яА-Яa-zA-Z])метро(?:$|[^а-яА-Яa-zA-Z])/i,
    ],
  },
  {
    canonical: "CBA",
    categoryHint: "храна",
    patterns: [/\bcba\b/i, /(?:^|[^а-яА-Яa-zA-Z])цба(?:$|[^а-яА-Яa-zA-Z])/i],
  },
  {
    canonical: "ProMarket",
    categoryHint: "храна",
    patterns: [/promarket/i, /промаркет/i],
  },
  {
    canonical: "DM",
    categoryHint: "козметика",
    patterns: [
      /\bdm\s*дрогери/i,
      /\bdm\s*българия/i,
      /\bdm\s*drogerie/i,
      /(?:^|[^а-яА-Яa-zA-Z])дм\s*българия/i,
      /^\s*dm\s*$/i,
      /^\s*дм\s*$/i,
    ],
  },
  {
    canonical: "Lilly",
    categoryHint: "козметика",
    patterns: [
      /lilly\s*drogerie/i,
      /\blilly\b/i,
      /лили\s*дрогери/i,
      /(?:^|[^а-яА-Яa-zA-Z])лили(?:$|[^а-яА-Яa-zA-Z])/i,
    ],
  },
  {
    canonical: "Sopharmacy",
    categoryHint: "аптека",
    patterns: [/sopharmacy/i, /софармаси/i, /софарма\s*трейдинг/i],
  },
  {
    canonical: "Subra",
    categoryHint: "аптека",
    patterns: [/\bsubra\b/i, /(?:^|[^а-яА-Яa-zA-Z])субра(?:$|[^а-яА-Яa-zA-Z])/i],
  },
  {
    canonical: "Remedium",
    categoryHint: "аптека",
    patterns: [/remedium/i, /ремедиум/i],
  },
  {
    canonical: "OMV",
    categoryHint: "гориво",
    patterns: [/\bomv\b/i, /(?:^|[^а-яА-Яa-zA-Z])омв(?:$|[^а-яА-Яa-zA-Z])/i, /\b0mv\b/i],
  },
  {
    canonical: "Shell",
    categoryHint: "гориво",
    patterns: [
      /\bshell\b/i,
      /(?:^|[^а-яА-Яa-zA-Z])шел(?:$|[^а-яА-Яa-zA-Z])/i,
      /шел\s*българия/i,
    ],
  },
  {
    canonical: "Lukoil",
    categoryHint: "гориво",
    patterns: [/lukoil/i, /лукойл/i, /лукойл[\s-]*българия/i],
  },
  {
    canonical: "Rompetrol",
    categoryHint: "гориво",
    patterns: [/rompetrol/i, /ромпетрол/i],
  },
  {
    canonical: "Eko",
    categoryHint: "гориво",
    patterns: [
      /\beko\b/i,
      /еко\s*българия/i,
      /(?:^|[^а-яА-Яa-zA-Z])еко(?:$|[^а-яА-Яa-zA-Z])/i,
    ],
  },
  {
    canonical: "Petrol",
    categoryHint: "гориво",
    patterns: [
      /\bpetrol\b/i,
      /(?:^|[^а-яА-Яa-zA-Z])петрол\s*ад(?:$|[^а-яА-Яa-zA-Z])/i,
    ],
  },
  {
    canonical: "Happy",
    categoryHint: "ресторант",
    patterns: [
      /happy\s*bar/i,
      /\bhappy\b/i,
      /хепи\s*бар/i,
      /(?:^|[^а-яА-Яa-zA-Z])хепи(?:$|[^а-яА-Яa-zA-Z])/i,
    ],
  },
  {
    canonical: "Raffy",
    categoryHint: "ресторант",
    patterns: [/\braffy\b/i, /(?:^|[^а-яА-Яa-zA-Z])рафи(?:$|[^а-яА-Яa-zA-Z])/i],
  },
  {
    canonical: "McDonald's",
    categoryHint: "ресторант",
    patterns: [/mcdonald/i, /макдоналдс/i],
  },
  {
    canonical: "KFC",
    categoryHint: "ресторант",
    patterns: [/\bkfc\b/i, /(?:^|[^а-яА-Яa-zA-Z])кфс(?:$|[^а-яА-Яa-zA-Z])/i, /самекс/i],
  },
  {
    canonical: "Burger King",
    categoryHint: "ресторант",
    patterns: [/burger\s*king/i, /бъргър\s*кинг/i],
  },
  {
    canonical: "Domino's",
    categoryHint: "ресторант",
    patterns: [/domino'?s/i, /доминос/i],
  },
  {
    canonical: "Cinema City",
    categoryHint: "кино",
    patterns: [/cinema\s*city/i, /синема\s*сити/i],
  },
  {
    canonical: "Kino Arena",
    categoryHint: "кино",
    patterns: [/kino\s*arena/i, /кино\s*арена/i],
  },
];

/**
 * Converts common Latin/Cyrillic OCR homoglyph mistakes into uppercase Cyrillic
 * strictly for keyword matching.
 */
export function toCyrillicMatchForm(text: string): string {
  const map: Record<string, string> = {
    A: "А",
    B: "В",
    C: "С",
    E: "Е",
    H: "Н",
    K: "К",
    M: "М",
    O: "О",
    P: "Р",
    T: "Т",
    X: "Х",
    Y: "У",
    N: "И",
    "0": "О",
    "3": "З",
    "8": "В",
  };
  return text
    .toUpperCase()
    .split("")
    .map((ch) => map[ch] || ch)
    .join("");
}

/**
 * Converts Cyrillic lookalike characters into uppercase Latin
 * for matching brand names like LIDL, BILLA, OMV, SHELL, KFC, HAPPY.
 */
export function toLatinMatchForm(text: string): string {
  const map: Record<string, string> = {
    А: "A",
    В: "B",
    Е: "E",
    К: "K",
    М: "M",
    Н: "H",
    О: "O",
    Р: "P",
    С: "C",
    Т: "T",
    У: "Y",
    Х: "X",
    И: "I",
    "0": "O",
    "1": "I",
    "8": "B",
    "|": "L",
  };
  return text
    .toUpperCase()
    .split("")
    .map((ch) => map[ch] || ch)
    .join("");
}

/**
 * Repairs OCR homoglyphs inside words that are clearly Bulgarian/Cyrillic
 * (contain at least one Cyrillic character), leaving pure English words (Coca Cola, Water) untouched.
 * Handles: О↔0, В↔B, С↔C, И↔N, 8↔В, 6↔Б, A↔А, E↔Е, K↔К, M↔М, H↔Н, P↔Р, T↔Т, X↔Х.
 */
export function repairCyrillicWordTokens(
  text: string,
  hasCyrillicContext: boolean = false
): string {
  const letterHomoglyphMap: Record<string, string> = {
    A: "А",
    a: "а",
    B: "В",
    C: "С",
    c: "с",
    E: "Е",
    e: "е",
    H: "Н",
    K: "К",
    k: "к",
    M: "М",
    O: "О",
    o: "о",
    P: "Р",
    p: "р",
    T: "Т",
    X: "Х",
    x: "х",
    N: "И",
  };

  const unitOrCodeToken =
    /^\d+(?:[.,]\d+)?(?:г|гр|кг|мл|л|см|мм|бр|шт|g|gr|kg|ml|l|pcs)\.?$/i;
  const knownEnglishTokens = new Set([
    "LIDL", "BILLA", "KAUFLAND", "FANTASTICO", "MARKET", "METRO", "COLA", "COCA",
    "PEPSI", "FANTA", "SPRITE", "MILKA", "OREO", "DANONE", "NESTLE", "ACTIMEL",
    "ACTIVIA", "NUTELLA", "PRINGLES", "HEINEKEN", "TUBORG", "RED", "BULL",
    "WATER", "CHIPS", "ZERO", "LIGHT", "MAX", "MINI", "CLASSIC", "EXTRA", "XXL",
    "XL", "PLUS", "BIO", "FIT", "PRO", "VIP", "FRESH", "ORIGINAL", "CREAM", "CHEESE",
    "MILK", "BREAD", "EUR", "BGN", "USD", "GBP", "VISA", "MASTERCARD", "POS",
  ]);
  const lineHasCyrillic = hasCyrillicContext || /[а-яА-Я]{2,}/.test(text);

  return text
    .split(/(\s+)/)
    .map((token) => {
      if (!token || /^\s+$/.test(token)) return token;
      if (unitOrCodeToken.test(token)) return token; // Measurements like 500г, 1.5л untouched
      if (/^АИ\d+$/i.test(token)) return token; // Fuel grade АИ95 untouched
      if (/^\d+-[а-яА-Яa-zA-Z]{1,4}[.,;:]*$/i.test(token)) return token; // Ordinals like 6-ти, 3-ти untouched

      const hasCyrChar = /[а-яА-Я]/.test(token);
      const upperStrip = token.replace(/[^A-Za-zА-Яа-я]/g, "").toUpperCase();
      // Allow repairing ALL-CAPS homoglyph BG words (e.g. COK, TOCT, CNPEHE) when the line has Cyrillic context
      const isHomoglyphBgCandidate =
        lineHasCyrillic &&
        !hasCyrChar &&
        !knownEnglishTokens.has(upperStrip) &&
        upperStrip.length >= 2 &&
        /^[ABCEHKMOPTXN]{2,}$/.test(upperStrip) &&
        upperStrip === token.replace(/[^A-Za-z]/g, "");

      if (!hasCyrChar && !isHomoglyphBgCandidate) return token;

      let repaired = token
        .split("")
        .map((ch) => letterHomoglyphMap[ch] || ch)
        .join("");

      // Repair 0->О, 8->В, 6->Б, 3->З, 4->Ч when embedded inside an alphabetic Cyrillic word
      if (/^[а-яА-Я08634-]+$/.test(repaired) && /[а-яА-Я]{2,}/.test(repaired)) {
        const isAllLower = repaired === repaired.toLowerCase();
        repaired = repaired
          .replace(/0/g, isAllLower ? "о" : "О")
          .replace(/8/g, isAllLower ? "в" : "В")
          .replace(/6/g, isAllLower ? "б" : "Б")
          .replace(/(?<=[а-яА-Я])3|3(?=[а-яА-Я]{2,})/g, isAllLower ? "з" : "З")
          .replace(/(?<=[а-яА-Я])4|4(?=[а-яА-Я]{2,})/g, isAllLower ? "ч" : "Ч");
      }

      return repaired;
    })
    .join("");
}

/**
 * Normalizes raw OCR text before parsing:
 * - Fixes Unicode spaces, OCR broken decimal separators ("4 . 80" -> "4.80")
 * - Fixes glued OCR tax group digits ("1.296" -> "1.29 Б", "2.458" -> "2.45 В")
 * - Fixes missing decimal dots when trailing currency/VAT glyph confirms price ("1 49 Б" -> "1.49 Б")
 * - Fixes О/O -> 0 inside monetary/decimal patterns & years ("€4.8O" -> "€4.80", "14.11.2O26" -> "14.11.2026")
 * - Normalizes EUR / € / лв. / бр. / × variants
 */
export function normalizeBulgarianOcrText(rawText: string): string {
  if (!rawText) return "";
  return (
    rawText
      .replace(/\u00A0/g, " ")
      .replace(/[“”„‟]/g, '"')
      .replace(/[‘’`]/g, "'")
      .replace(/[−–—\u2212\u2012]/g, "-")
      // Normalize spaced EUR / BGN tokens
      .replace(/\bE\s*U\s*R\b/gi, "EUR")
      // Normalize missing leading zero on negative monetary values (e.g. "-.24" -> "-0.24", "- .24" -> "- 0.24")
      .replace(/(^|[\s:=($€£])(-\s*)[.,](\d{2})(?=$|\s|[^\d])/g, "$1$20.$3")
      // Fix semicolon / middle-dot decimal typos in prices (e.g. "3;49" -> "3.49", "3·49" -> "3.49")
      .replace(/(^|[\s€$£-])(\d{1,5})[;·•](\d{2})(?=$|\s|[^\d])/g, "$1$2.$3")
      // Fix OCR spaces on either/both sides of decimal separators in prices (e.g. "4 . 80", "-0 . 24", "4 .80")
      // and 3-decimal quantities before multiplication/units (e.g. "4 . 000 x 0.15" -> "4.000 x 0.15")
      // while protecting calendar dates like "14. 11. 2026" via negative lookbehind/lookahead
      .replace(
        /(^|[^\d./-])(-?\d{1,5})\s*([.,])\s*(\d{2})(?!\s*[./-]\s*\d)(?=$|\s|[^\d])/g,
        "$1$2$3$4"
      )
      .replace(/(\d{1,3})\s*([.,])\s*(\d{3})(?=\s*(?:[xхХX*×@]|бр\.?|кг\.?|kg))/gi, "$1$2$3")
      // Fix missing decimal dot when trailing Bulgarian VAT letter or currency explicitly marks a price: "1 49 Б" or "400Г 1 49 Б" -> "400Г 1.49 Б"
      .replace(
        /(^|.*\s)(\d{1,3})\s(\d{2})(?=\s+(?:€|EUR|лв\.?|BGN|[АБВГA-D*])(?:\s|$|[.,|]))/gim,
        "$1$2.$3"
      )
      // Fix OCR letter О/O inside 4-digit years like "2O26" or "2О26" -> "2026"
      .replace(/(^|[^\dа-яА-Яa-zA-Z])2[ОO]([1-3])([ОO\d])(?=$|[^\d])/g, (_m, pre, d3, d4) => {
        const f4 = d4 === "О" || d4 === "O" ? "0" : d4;
        return `${pre}20${d3}${f4}`;
      })
      // Fix OCR letter О/O inside decimal numbers like "€4.8O", "O.50", "12,3О", "5,O0", "4.00O", "3.OOO"
      .replace(/(^|[\s€$£:/xхХX*×@-])(\d*)[ОO]([.,])([ОO\d]{1,3})(?=$|\s|[^\d])/g, (_m, pre, dInt, sep, dec) => {
        const cleanDec = dec.replace(/[ОO]/g, "0");
        return `${pre}${dInt}0${sep}${cleanDec}`;
      })
      .replace(/(^|[\s€$£:/xхХX*×@-])(\d+[.,])([ОO\d]{2,3})(?=$|\s|[^\d])/g, (_m, pre, p1, dec) => {
        const cleanDec = dec.replace(/[ОO]/g, "0");
        return `${pre}${p1}${cleanDec}`;
      })
      // Fix apostrophe decimal typo in prices ("3'49" -> "3.49") and colon decimal typo before currency/tax/end
      .replace(/(^|[\s€$£-])(\d{1,4})'(\d{2})(?=$|\s|[^\d])/g, "$1$2.$3")
      .replace(
        /(^|\s)(\d{1,4}):(\d{2})(?=\s*(?:€|EUR|лв\.?|BGN|[АБВГA-DSR685*])(?:\s|$|[.,|])|\s*$)/gim,
        "$1$2.$3"
      )
      // Fix glued VAT group letter misread as trailing digit at end of priced item line: "1.296" -> "1.29 Б", "2.458" -> "2.45 В"
      // Guarded against weights/volumes/unit rates (followed by кг/kg/x/*)
      .replace(
        /(\s\d{1,4}[.,]\d{2})([568])(?=\s*[.,|*\-)]*\s*$)/gm,
        (_m, pricePart, taxDigit) => `${pricePart} ${taxDigit === "8" ? "В" : "Б"}`
      )
      // Separate glued currency/tax glyph after decimal price: "1.29Б" -> "1.29 Б", "4.80EUR" -> "4.80 EUR"
      .replace(/(\d+[.,]\d{2})([АБВГДЕабвгдеA-DSR€$£]|EUR|BGN|лв\.?)/gi, "$1 $2")
      // Normalize Bulgarian currency OCR variants: "лв .", "лB.", "л8." after digits
      .replace(/(\d)\s*л\s*[вB8]\s*\.?/gi, "$1 лв.")
      .replace(/(^|\s)л\s*в\s*\.?(?=\s|$)/gi, "$1лв.")
      // Normalize Cyrillic/symbol multiplication & Bulgarian unit бр.
      .replace(/(\d)\s*б\s*р\s*\./gi, "$1 бр.")
  );
}

// Clean and normalize price string to a valid float
export function parsePrice(val: string): number | null {
  if (!val) return null;
  if (/%/.test(val)) return null;

  let clean = val
    .replace(/[$€£]/g, "")
    .replace(/лв\.?|лева|лев|BGN|EUR|ЕВРО|USD|GBP|[:=]/gi, "")
    .replace(/(?<=\d)[ОO]|[ОO](?=[\d.,])/g, "0")
    .trim();

  clean = clean.replace(/[^\d.,-]+$/, "").trim();
  if (!clean) return null;

  // Format: 1.234,56 (European)
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(clean)) {
    clean = clean.replace(/\./g, "").replace(",", ".");
  }
  // Format: 1,234.56 (US/UK)
  else if (/^\d{1,3}(,\d{3})*\.\d{1,2}$/.test(clean)) {
    clean = clean.replace(/,/g, "");
  }
  // Single comma decimal: 4,80 -> 4.80
  else if (/^\d+,\d{1,2}$/.test(clean)) {
    clean = clean.replace(",", ".");
  }

  const num = parseFloat(clean);
  return isNaN(num) || !isFinite(num) ? null : num;
}

// Clean text lines from OCR
function cleanLines(rawText: string): string[] {
  const normalized = normalizeBulgarianOcrText(rawText);
  return normalized
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);
}

/**
 * Checks whether a header line is metadata (VAT/EIK/Fiscal/Address/Receipt label)
 * rather than a merchant/store/restaurant name.
 */
function isNonMerchantMetadataLine(line: string): boolean {
  const cyr = toCyrillicMatchForm(line);
  const lat = toLatinMatchForm(line);

  const rejectPatterns: RegExp[] = [
    /^(FISCAL\s*RECEIPT|RECEIPT|TAX\s*INVOICE|INVOICE|SALES\s*RECEIPT|CUSTOMER\s*RECEIPT)/i,
    /(ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|СЛУЖЕБЕН\s*БОН|КАСОВА\s*БЕЛЕЖКА|КАСОВ\s*БОН|ФАКТУРА|ОРИГИНАЛ|ДУБЛИКАТ)/,
    /^(WELCOME|THANK\s*YOU|ДОБРЕ\s*ДОШЛИ|БЛАГОДАРИМ|МЕРСИ|ПРИЯТЕН\s*ДЕН)/,
    /\bBG\s*\d{8,11}\b/i,
    /(ЕИК|EIK|БУЛСТАТ|BULSTAT|ИН\s*ПО\s*ДДС|ДДС\s*№|ДДС\s*N|VAT\s*№|VAT\s*NO|ИН:|ИД\.?\s*№)/,
    /(?:^|\s)(ФУ|ФП|ЗД|ДТ|УНП|НРА|ТД)(?:$|[\s:№N#\-\d])/,
    /(КАСА\s*№?|КАСИЕР|ОПЕРАТОР|БОН\s*№|ЧЕК\s*№|ПОС\s*ТЕРМИНАЛ|ТЕРМИНАЛ\s*№|ОБ\.?\s*№|МАГАЗИН\s*№|ОБ\.?\s*МЯСТО)/,
    /(?:^|\s)(ГР\.|С\.|УЛ\.|БУЛ\.|Ж\.К\.|КВ\.|ПЛ\.|БЛ\.|ВХ\.|ЕТ\.|АП\.|ОБЛ\.|ОБЩ\.|П\.К\.)(?:\s|$)/,
    /(?:^|[^а-яА-Яa-zA-Z])(TEL|PHONE|ТЕЛ|ФАКС|FAX|EMAIL|E-MAIL|WWW\.|HTTP|HTTPS)(?:$|[^а-яА-Яa-zA-Z])/i,
    /^\s*(?:ДАТА|DATE|ЧАС|TIME)\s*[:=]/i,
    /\d{1,2}\s*[./,-]\s*\d{1,2}\s*[./,-]\s*(?:20\d{2}|\d{2})(?:\s|$)/,
    /^\d+[\s\-/.:]*$/,
    /\d+[.,]\d{2}\s*(?:[АБВГA-D8]|ЛВ\.?|BGN|EUR|€)?\s*$/i,
  ];

  return (
    rejectPatterns.some((re) => re.test(line)) ||
    rejectPatterns.some((re) => re.test(cyr)) ||
    rejectPatterns.some((re) => re.test(lat))
  );
}

/**
 * Checks if a parsed product name is actually a stray EIK/VAT/address/fiscal header line
 * (never blocks legitimate product weights like "400 гр." or "500 г").
 */
function isStrayFiscalOrAddressName(name: string): boolean {
  const cyr = toCyrillicMatchForm(name);
  return (
    /\bBG\s*\d{8,11}\b/i.test(name) ||
    /(ЕИК|EIK|БУЛСТАТ|BULSTAT|ИН\s*ПО\s*ДДС|ДДС\s*№|УНП|ФИСКАЛЕН\s*БОН|КАСОВА\s*БЕЛЕЖКА)/.test(cyr) ||
    /(?:^|\s)(?:УЛ[.,]|БУЛ[.,]|Ж\.К[.,]|ТЕЛ:|WWW\.|HTTP)/.test(cyr)
  );
}

/**
 * Checks whether a line in the receipt header/body is store metadata (VAT/EIK/Fiscal/Address/Receipt label)
 * Safe for use in extractItems(): NEVER treats priced item lines or product weight strings ("500 ГР.") as metadata.
 */
function isReceiptHeaderLineForItems(line: string, preferredCurrency: string = "€"): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  // Never discard a line that clearly has a trailing item price (e.g. "С. МЛЯКО 1.80 Б", "ПЛ. СИРЕНЕ 2.50 Б")
  if (extractTrailingItemPrice(trimmed, preferredCurrency)) {
    return false;
  }

  const cyr = toCyrillicMatchForm(trimmed);
  const lat = toLatinMatchForm(trimmed);

  const headerPatterns: RegExp[] = [
    /^(?:FISCAL\s*RECEIPT|RECEIPT|TAX\s*INVOICE|INVOICE|SALES\s*RECEIPT|CUSTOMER\s*RECEIPT)(?:$|[^a-zA-Z])/i,
    /(ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|СЛУЖЕБЕН\s*БОН|КАСОВА\s*БЕЛЕЖКА|КАСОВ\s*БОН|ФАКТУРА|ОРИГИНАЛ|ДУБЛИКАТ)/,
    /^(?:WELCOME|THANK\s*YOU|ДОБРЕ\s*ДОШЛИ|БЛАГОДАРИМ|МЕРСИ|ПРИЯТЕН\s*ДЕН)/,
    /\bBG\s*\d{8,11}\b/i,
    /(ЕИК|EIK|БУЛСТАТ|BULSTAT|ИН\s*ПО\s*ДДС|ДДС\s*№|ДДС\s*N|VAT\s*№|VAT\s*NO|ИН:|ИД\.?\s*№)/,
    /(?:^|[^а-яА-Яa-zA-Z])(?:ЕООД|ООД|ЕАД|GMBH|LLC|LTD)(?:$|[^а-яА-Яa-zA-Z])/i,
    /(?:^|\s)(?:ФУ|ФП|ЗД|ДТ|УНП|НРА|ТД)(?:$|[\s:№N#\-\d])/,
    /(КАСА\s*№?|КАСИЕР|ОПЕРАТОР|БОН\s*№|ЧЕК\s*№|ПОС\s*ТЕРМИНАЛ|ТЕРМИНАЛ\s*№|ОБ\.?\s*№|МАГАЗИН\s*№|ОБ\.?\s*МЯСТО)/,
    /^\s*(?:ГР[.,]|УЛ[.,]|БУЛ[.,]|Ж\.К[.,]|ОБЛ[.,]|ОБЩ[.,])(?:\s|$)/,
    /^\s*[уy][лnп][.,]\s*[а-яА-Яa-zA-Z]/i,
    /^\s*(?:С\.|КВ\.|ПЛ\.)\s+(?:[А-Я][а-я]{2,}|[^а-яА-Я]*\d)/,
    /(?:^|\s)(?:УЛ[.,]|БУЛ[.,]|Ж\.К[.,]|П\.К[.,])(?:\s|$)/,
    /(?:^|[^а-яА-Яa-zA-Z])(?:TEL|PHONE|ТЕЛ\.?\s*[:№]|ТЕЛ\.?\s*(?:\+?\d[\d\s\-()]{4,})|ТЕЛЕФОН|ФАКС|FAX|EMAIL|E-MAIL|WWW\.|HTTP|HTTPS)(?:$|[^а-яА-Яa-zA-Z])/i,
    /^\s*(?:ДАТА|DATE|ЧАС|TIME)(?:\s*[:=]|\s+\d)/i,
    /(?:^|\s)\d{1,2}\s*[./,-]\s*\d{1,2}\s*[./,-]\s*(?:20\d{2}|\d{2})(?:\s|$)/,
    /^\d{1,2}:\d{2}(?::\d{2})?(?:\s|$)/,
    /^\d+[\s\-/.:]*$/,
  ];

  return (
    headerPatterns.some((re) => re.test(trimmed)) ||
    headerPatterns.some((re) => re.test(cyr)) ||
    headerPatterns.some((re) => re.test(lat))
  );
}

// Clean legal entity suffixes and decorative chars from store name
function cleanMerchantName(raw: string): string {
  return raw
    .replace(/[#*=_~•|]/g, " ")
    .replace(/[„“"«»]/g, "")
    .replace(
      /(?:^|[^а-яА-Яa-zA-Z])(ЕООД|ООД|ЕАД|АД|ЕТ|СД|КД|LTD|LLC|GMBH|INC)\.?(?=$|[^а-яА-Яa-zA-Z])/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .replace(/^[-:.,\s]+|[-:.,\s]+$/g, "")
    .trim();
}

// Extract Merchant Name from receipt header lines (Bulgarian-first)
export function extractMerchant(lines: string[]): {
  merchantName: string;
  matchedRule: string;
} {
  const searchSlice = lines.slice(0, Math.min(lines.length, 20));
  for (const line of searchSlice) {
    const cyr = toCyrillicMatchForm(line);
    const lat = toLatinMatchForm(line);
    for (const rule of KNOWN_BG_MERCHANTS) {
      if (
        rule.patterns.some((p) => p.test(line) || p.test(cyr) || p.test(lat))
      ) {
        return {
          merchantName: rule.canonical,
          matchedRule: `Known brand match: ${rule.canonical} ("${line}")`,
        };
      }
    }
  }

  // Fallback check on footer lines if logo at top was purely graphic
  if (lines.length > 20) {
    const footerSlice = lines.slice(Math.max(20, lines.length - 12));
    for (const line of footerSlice) {
      const cyr = toCyrillicMatchForm(line);
      const lat = toLatinMatchForm(line);
      for (const rule of KNOWN_BG_MERCHANTS) {
        if (
          rule.patterns.some((p) => p.test(line) || p.test(cyr) || p.test(lat))
        ) {
          return {
            merchantName: rule.canonical,
            matchedRule: `Known brand match in footer: ${rule.canonical} ("${line}")`,
          };
        }
      }
    }
  }

  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const rawLine = lines[i].trim();
    if (rawLine.length < 2) continue;
    if (isNonMerchantMetadataLine(rawLine)) continue;

    const cleaned = cleanMerchantName(repairCyrillicWordTokens(rawLine, true));
    const letterCount = (cleaned.match(/[a-zA-Zа-яА-Я]/g) || []).length;
    if (cleaned.length >= 2 && letterCount >= 2 && !/^\d+$/.test(cleaned)) {
      return {
        merchantName: cleaned,
        matchedRule: `Header line #${i + 1}: "${rawLine}"`,
      };
    }
  }

  return {
    merchantName: "Касова бележка",
    matchedRule: "Default fallback",
  };
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2018 || year > 2035) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function normalizeDateCandidateLine(line: string): string {
  // Replace Cyrillic/Latin OCR lookalikes (O->0, б->6, З->3, l/I/|->1) inside date segments (year first so subsequent month/day lookaheads match 20xx)
  return line
    .replace(/2[ОO]([1-3])([ОOбЗ\d])/g, (_m, d3, d4) => {
      const f4 = d4 === "О" || d4 === "O" ? "0" : d4 === "б" ? "6" : d4 === "З" ? "3" : d4;
      return `20${d3}${f4}`;
    })
    .replace(/20([1-3])[б]/g, "20$16")
    .replace(/20([1-3])[З]/g, "20$13")
    .replace(/(?:^|(?<=[^\dA-Za-zА-Яа-я]))([0-3]?)[З](?=\s*[-/.,:]\s*[01ОOlI|\d]{1,2}\s*[-/.,:]\s*(?:20[1-3]\d|1[89]|[23]\d))/g, "$13")
    .replace(/([0-3OО]?)[ОO](?=\d?\s*[-/.,:]\s*[01ОOlI|\d]{1,2}\s*[-/.,:]\s*(?:20[1-3]\d|1[89]|[23]\d))/g, "$10")
    .replace(/(\d{1,2}\s*[-/.,:]\s*)([01OО]?)[ОO](?=\d?\s*[-/.,:]\s*(?:20[1-3]\d|1[89]|[23]\d))/g, "$1$20")
    .replace(/([01]?)[ОO](?=\s*[-/.,:]\s*20[1-3]\d)/g, "$10")
    .replace(/(?:^|[^\dA-Za-zА-Яа-я])(\d?[lI|]|[lI|]\d?)(?=\s*[-/.,:]\s*[01lI|\d]{1,2}\s*[-/.,:]\s*20[1-3]\d)/g, (m) =>
      m.replace(/[lI|]/g, "1")
    )
    .replace(/(\d{1,2}\s*[-/.,:]\s*)(\d?[lI|]|[lI|]\d?)(?=\s*[-/.,:]\s*20[1-3]\d)/g, (_m, pre, mm) =>
      `${pre}${mm.replace(/[lI|]/g, "1")}`
    )
    .replace(/(\d{1,2}\s*[-/.,]\s*\d{1,2}\s*[-/.,]\s*\d{2,4})\s*г\.?/gi, "$1");
}

const BG_EN_MONTH_MAP: Array<{ pattern: RegExp; month: number }> = [
  { pattern: /^(?:ян|яну|януари|jan|january)\.?$/i, month: 1 },
  { pattern: /^(?:фев|февр|февруари|feb|february)\.?$/i, month: 2 },
  { pattern: /^(?:мар|март|mar|march)\.?$/i, month: 3 },
  { pattern: /^(?:апр|април|apr|april)\.?$/i, month: 4 },
  { pattern: /^(?:май|may)\.?$/i, month: 5 },
  { pattern: /^(?:юн|юни|jun|june)\.?$/i, month: 6 },
  { pattern: /^(?:юл|юли|jul|july)\.?$/i, month: 7 },
  { pattern: /^(?:авг|август|aug|august)\.?$/i, month: 8 },
  { pattern: /^(?:сеп|септ|септември|sep|sept|september)\.?$/i, month: 9 },
  { pattern: /^(?:окт|октомври|oct|october)\.?$/i, month: 10 },
  { pattern: /^(?:ное|ноем|ноември|nov|november)\.?$/i, month: 11 },
  { pattern: /^(?:дек|декември|dec|december)\.?$/i, month: 12 },
];

// Extract Transaction Date (YYYY-MM-DD), prioritizing:
// 1. Fiscal receipt date near footer (complete full detected date over partial/header/misread fragments)
// 2. Transaction timestamp (e.g. DD-MM-YYYY HH:MM:SS)
// 3. Other document dates
export function extractDate(lines: string[]): {
  date: string;
  dateDetected: boolean;
  matchedRule: string;
  priority?: number;
  hasTimestamp?: boolean;
  hasSeconds?: boolean;
  isFooter?: boolean;
  fallbackReason?: string;
} {
  interface DateCandidate {
    iso: string;
    priority: number;
    score: number;
    lineIndex: number;
    hasTimestamp: boolean;
    hasSeconds: boolean;
    isFooter: boolean;
    rule: string;
  }
  const candidates: DateCandidate[] = [];

  // Identify footer boundary (lower portion of receipt or at/after the last total/payment row)
  let lastTotalIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const cyrLine = toCyrillicMatchForm(lines[i]);
    if (
      /^(?:ОБЩО|ОБЩА\s+СУМА|КРАЙНА\s+СУМА|ЗА\s+ПЛАЩАНЕ|СУМА\s+ЗА\s+ПЛАЩАНЕ|В\s+БРОЙ|КАРТА|ПЛАТЕНО|TOTAL|GRAND\s+TOTAL)\b/.test(
        cyrLine
      )
    ) {
      lastTotalIdx = i;
    }
  }
  const proportionalFooterStart = lines.length >= 6 ? Math.floor(lines.length * 0.55) : lines.length;
  const footerStartIdx =
    lines.length >= 6
      ? lastTotalIdx >= 0
        ? Math.min(proportionalFooterStart, lastTotalIdx)
        : proportionalFooterStart
      : lines.length;

  const isEmbeddedInsideId = (text: string, matchStart: number, matchEnd: number): boolean => {
    const beforeSlice = text.slice(0, matchStart);
    const afterSlice = text.slice(matchEnd);
    return /\d[-/]$/.test(beforeSlice) || /^[-/]\d/.test(afterSlice);
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = normalizeDateCandidateLine(rawLine);
    const cyr = toCyrillicMatchForm(rawLine);
    const prevCyr = i > 0 ? toCyrillicMatchForm(lines[i - 1]) : "";
    const nextCyr = i + 1 < lines.length ? toCyrillicMatchForm(lines[i + 1]) : "";
    const isInFooter = lines.length >= 6 && i >= footerStartIdx;

    const hasDateLabel = /(ДАТА|DATE|ДЕН|ЧАС)/.test(cyr) || /\b(?:ДАТА|DATE)\s*[:=]?\s*$/.test(prevCyr);
    const hasTimeWithSeconds = /(?:^|[^\d:]|\d{4})([01]?\d|2[0-3])[:.]([0-5]\d)[:.]([0-5]\d)(?!\d)/.test(line);
    const hasTime =
      hasTimeWithSeconds || /(?:^|[^\d:]|\d{4})([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/.test(line);
    const isPromoOrExpiryLine = /(ВАЖИ|ПРОМО|КАМПАНИЯ|СРОК|ГОД\.\s*ДО|\bEXP\b|ЛИСТОВКА|НАМАЛЕНИЕ)/.test(cyr);
    const isHardIdLine = /(ЕИК|БУЛСТАТ|BG\d|СТОРНО|IBAN)/.test(cyr) && !hasDateLabel;
    const isNonTimeFiscalIdLine =
      /(УНП|(?:^|\s)(?:ФУ|ФП)(?:$|[\s:№N#\-\d])|БОН\s*№|КАСА)/.test(cyr) &&
      !hasTime &&
      !hasDateLabel;
    const hasFiscalFooterContext =
      !isPromoOrExpiryLine &&
      !isHardIdLine &&
      (/(ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|КАСОВА\s*БЕЛЕЖКА|КАСОВ\s*БОН|БЛАГОДАРИМ|THANK\s*YOU|НРА|NRA|БОН\s*№|КАСА|УНП)/.test(
        cyr
      ) ||
        /(ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|БЛАГОДАРИМ|THANK\s*YOU)/.test(`${prevCyr} ${nextCyr}`));

    const computePriorityAndScore = (
      baseScore: number,
      isFullYear: boolean,
      embeddedId: boolean
    ): { priority: number; score: number } => {
      const cleanDoc = !isPromoOrExpiryLine && !isHardIdLine && !embeddedId;
      let priority = 0;
      if (
        isFullYear &&
        cleanDoc &&
        ((isInFooter && (hasTime || hasFiscalFooterContext)) || (hasTimeWithSeconds && isInFooter))
      ) {
        priority = 3; // 1. Fiscal receipt date near footer (complete full date)
      } else if (cleanDoc && ((isFullYear && hasTime) || (hasTimeWithSeconds && isFullYear))) {
        priority = 2; // 2. Transaction timestamp
      } else if (isFullYear && cleanDoc && !isNonTimeFiscalIdLine) {
        priority = 1; // 3. Other valid complete document dates
      }

      const score =
        baseScore +
        (isInFooter && cleanDoc ? 25 : 0) +
        (hasFiscalFooterContext ? 20 : 0) +
        (hasDateLabel ? 25 : 0) +
        (hasTimeWithSeconds ? 35 : hasTime ? 20 : 0) +
        (isPromoOrExpiryLine ? -40 : 0) +
        (isHardIdLine || isNonTimeFiscalIdLine ? -45 : 0) +
        (embeddedId ? -60 : 0);

      return { priority, score };
    };

    // 1. DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY or DD.MM:YYYY (also when glued to HH:MM)
    const dmyRegex =
      /(?:^|[^\d])([0-3]?\d)\s*[-/.,:]\s*([01]?\d)\s*[-/.,:]\s*(20[1-3]\d)(?=[^\d]|$|\d{2}:\d{2})/g;
    let dmyFull: RegExpExecArray | null;
    while ((dmyFull = dmyRegex.exec(line)) !== null) {
      let day = parseInt(dmyFull[1], 10);
      let month = parseInt(dmyFull[2], 10);
      const year = parseInt(dmyFull[3], 10);

      if (month > 12 && day <= 12 && line.includes("/")) {
        const tmp = day;
        day = month;
        month = tmp;
      }

      if (isValidCalendarDate(year, month, day)) {
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const digitsStart = dmyFull.index + dmyFull[0].indexOf(dmyFull[1]);
        const digitsEnd = dmyFull.index + dmyFull[0].length;
        const embeddedId = !hasTime && isEmbeddedInsideId(line, digitsStart, digitsEnd);
        const { priority, score } = computePriorityAndScore(90, true, embeddedId);
        candidates.push({
          iso,
          priority,
          score,
          lineIndex: i,
          hasTimestamp: hasTime,
          hasSeconds: hasTimeWithSeconds,
          isFooter: isInFooter,
          rule: `DD.MM.YYYY in "${rawLine}" (p=${priority}, footer=${isInFooter}, time=${hasTimeWithSeconds ? "HMS" : hasTime ? "HM" : "no"})`,
        });
      }
    }

    // 1b. Space-separated DD MM YYYY when explicit DATE/ДАТА label or HH:MM:SS timestamp is present
    if (hasDateLabel || hasTimeWithSeconds) {
      const spacedDmy = line.match(/(?:^|[^\d])([0-3]?\d)\s+([01]?\d)\s+(20[1-3]\d)(?=[^\d]|$)/);
      if (spacedDmy) {
        const day = parseInt(spacedDmy[1], 10);
        const month = parseInt(spacedDmy[2], 10);
        const year = parseInt(spacedDmy[3], 10);
        if (isValidCalendarDate(year, month, day)) {
          const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const { priority, score } = computePriorityAndScore(88, true, false);
          candidates.push({
            iso,
            priority,
            score,
            lineIndex: i,
            hasTimestamp: hasTime,
            hasSeconds: hasTimeWithSeconds,
            isFooter: isInFooter,
            rule: `Spaced DD MM YYYY in "${rawLine}"`,
          });
        }
      }
    }

    // 1c. Named Bulgarian / English months: "14 ноември 2026" or "14 ноем. 2026 г."
    const namedMonthRegex = /(?:^|[^\d])([0-3]?\d)\s+([а-яА-Яa-zA-Z]{3,12}\.?)\s+(20[1-3]\d)(?=[^\d]|$)/g;
    let namedMatch: RegExpExecArray | null;
    while ((namedMatch = namedMonthRegex.exec(line)) !== null) {
      const day = parseInt(namedMatch[1], 10);
      const monthToken = namedMatch[2].trim();
      const year = parseInt(namedMatch[3], 10);
      const foundMonth = BG_EN_MONTH_MAP.find((m) => m.pattern.test(monthToken))?.month;
      if (foundMonth && isValidCalendarDate(year, foundMonth, day)) {
        const iso = `${year}-${String(foundMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const { priority, score } = computePriorityAndScore(92, true, false);
        candidates.push({
          iso,
          priority,
          score,
          lineIndex: i,
          hasTimestamp: hasTime,
          hasSeconds: hasTimeWithSeconds,
          isFooter: isInFooter,
          rule: `Named month in "${rawLine}"`,
        });
      }
    }

    // 2. YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
    const ymdRegex =
      /(?:^|[^\d])(20[1-3]\d)\s*[-/.]\s*([01]?\d)\s*[-/.]\s*([0-3]?\d)(?=[^\d]|$|\d{2}:\d{2})/g;
    let ymdFull: RegExpExecArray | null;
    while ((ymdFull = ymdRegex.exec(line)) !== null) {
      const year = parseInt(ymdFull[1], 10);
      const month = parseInt(ymdFull[2], 10);
      const day = parseInt(ymdFull[3], 10);
      if (isValidCalendarDate(year, month, day)) {
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const digitsStart = ymdFull.index + ymdFull[0].indexOf(ymdFull[1]);
        const digitsEnd = ymdFull.index + ymdFull[0].length;
        const embeddedId = !hasTime && isEmbeddedInsideId(line, digitsStart, digitsEnd);
        const { priority, score } = computePriorityAndScore(85, true, embeddedId);
        candidates.push({
          iso,
          priority,
          score,
          lineIndex: i,
          hasTimestamp: hasTime,
          hasSeconds: hasTimeWithSeconds,
          isFooter: isInFooter,
          rule: `YYYY-MM-DD in "${rawLine}"`,
        });
      }
    }

    // 3. DD.MM.YY or DD/MM/YY or DD-MM-YY (partial 2-digit year — always lower priority than full 4-digit dates)
    const dmyShortRegex =
      /(?:^|[^\d])([0-3]?\d)\s*[-/.]\s*([01]?\d)\s*[-/.]\s*(2[0-9]|1[89])(?=[^\d]|$|\d{2}:\d{2})/g;
    let dmyShort: RegExpExecArray | null;
    while ((dmyShort = dmyShortRegex.exec(line)) !== null) {
      const day = parseInt(dmyShort[1], 10);
      const month = parseInt(dmyShort[2], 10);
      const year = 2000 + parseInt(dmyShort[3], 10);
      if (isValidCalendarDate(year, month, day)) {
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const digitsStart = dmyShort.index + dmyShort[0].indexOf(dmyShort[1]);
        const digitsEnd = dmyShort.index + dmyShort[0].length;
        const embeddedId = !hasTime && isEmbeddedInsideId(line, digitsStart, digitsEnd);
        const { priority, score } = computePriorityAndScore(55, false, embeddedId);
        candidates.push({
          iso,
          priority,
          score,
          lineIndex: i,
          hasTimestamp: hasTime,
          hasSeconds: hasTimeWithSeconds,
          isFooter: isInFooter,
          rule: `DD.MM.YY in "${rawLine}"`,
        });
      }
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (b.score !== a.score) return b.score - a.score;
      return b.lineIndex - a.lineIndex;
    });
    const best = candidates[0];
    return {
      date: best.iso,
      dateDetected: true,
      matchedRule: best.rule,
      priority: best.priority,
      hasTimestamp: best.hasTimestamp,
      hasSeconds: best.hasSeconds,
      isFooter: best.isFooter,
    };
  }

  const fallbackReason =
    lines.length === 0
      ? "OCR returned empty text"
      : "No valid calendar date pattern (DD.MM.YYYY / YYYY-MM-DD) found in OCR lines";

  return {
    date: new Date().toISOString().split("T")[0],
    dateDetected: false,
    matchedRule: "Today fallback",
    fallbackReason,
  };
}

// Extract Currency (EUR-first for Bulgaria; never outputs BGN/лв.)
export function extractCurrency(rawText: string): string {
  const normalized = normalizeBulgarianOcrText(rawText);
  const hasEur = /(?:€|\beur\b|евро)/i.test(normalized);
  const hasUsd = /(?:\$|\busd\b)/i.test(normalized);
  const hasGbp = /(?:£|\bgbp\b)/i.test(normalized);

  if (hasEur) return "€";
  if (hasUsd) return "$";
  if (hasGbp) return "£";

  return "€";
}

/**
 * Robust Total Amount Extraction Algorithm (Bulgarian + Euro-First)
 * Handles ОБЩО, ОБЩА СУМА, КРАЙНА СУМА, ЗА ПЛАЩАНЕ, СУМА, ТОТАЛ, TOTAL, GRAND TOTAL
 * and strictly ignores VAT (ДДС), discounts (ОТСТЪПКА), subtotals, and change (РЕСТО).
 */
export function extractTotal(lines: string[], preferredCurrency: string = "€"): {
  total: number;
  subtotal?: number;
  tax?: number;
  matchedLine?: string;
  confidence: "high" | "medium" | "low";
} {
  let foundSubtotal: number | undefined;
  let foundTax: number | undefined;

  const subtotalRegex =
    /(?:SUB\s*TOTAL|МЕЖДИННА\s*СУМА)\s*[:=]?\s*(?:EUR|BGN|[$€£])?\s*([\d,.]+)/i;
  const taxRegex =
    /(?:TAX|VAT|ДДС|ДАНЪК)\s*(?:\([^)]*\))?\s*(?:\d+[.,]?\d*\s*%)?\s*[:=]?\s*(?:EUR|BGN|[$€£])?\s*([\d,.]+)/i;

  for (const line of lines) {
    const cyr = toCyrillicMatchForm(line);
    if (!foundSubtotal) {
      const subMatch = cyr.match(subtotalRegex) || line.match(subtotalRegex);
      if (subMatch) {
        const val = parsePrice(subMatch[1]);
        if (val && val > 0) foundSubtotal = val;
      }
    }
    if (!foundTax) {
      const taxMatch = cyr.match(taxRegex) || line.match(taxRegex);
      if (taxMatch) {
        const val = parsePrice(taxMatch[1]);
        if (val && val > 0 && val < 50000) foundTax = val;
      }
    }
  }

  const totalKeywordRules: Array<{ regex: RegExp; basePriority: number; label: string }> = [
    {
      regex: /(?:ОБЩА\s*СУМА|КРАЙНА\s*СУМА|СУМА\s*ЗА\s*ПЛАЩАНЕ|ОБЩО\s*ЗА\s*ПЛАЩАНЕ|ДЪЛЖИМА\s*СУМА)/,
      basePriority: 105,
      label: "BG explicit final total",
    },
    {
      regex: /(?:GRAND\s*TOTAL|TOTAL\s*DUE|AMOUNT\s*DUE|BALANCE\s*DUE)/,
      basePriority: 100,
      label: "EN explicit final total",
    },
    {
      regex: /(?:^|\s)(?:ЗА\s*ПЛАЩАНЕ|ОБЩО\s*EUR|ОБЩО\s*ЕВРО|ОБЩО\s*ЛВ|ОБЩО\s*BGN)(?:$|[\s:=\d€])/,
      basePriority: 96,
      label: "BG ЗА ПЛАЩАНЕ / ОБЩО",
    },
    {
      regex: /(?:^|\s)ОБЩО(?:$|[\s:=€]|\s+\d|\s+EUR)/,
      basePriority: 94,
      label: "BG ОБЩО",
    },
    {
      regex: /(?:^|\s)(?:ВСИЧКО|ТОТАЛ)(?:$|[\s:=€\d])/,
      basePriority: 88,
      label: "BG ВСИЧКО / ТОТАЛ",
    },
    {
      regex: /(?:^|\s)СУМА(?:$|[\s:=€]|\s+\d|\s+EUR)/,
      basePriority: 84,
      label: "BG СУМА",
    },
    {
      regex: /\bTOTAL\b/,
      basePriority: 80,
      label: "EN TOTAL",
    },
  ];

  interface TotalCandidate {
    amount: number;
    priority: number;
    line: string;
    ruleLabel: string;
  }
  const candidates: TotalCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cyr = toCyrillicMatchForm(line);
    const lat = toLatinMatchForm(line);

    const isExcludedSummaryLine =
      /(?:SUB\s*TOTAL|МЕЖДИННА\s*СУМА|НЕТО|ОБЛАГАЕМ|ДАНЪЧНА\s*ОСНОВА|ДАНЪЧНА\s*ГРУПА)/.test(cyr) ||
      /(?:^|\s)(?:ДДС|ДАНЪК|VAT|TAX)(?:\s|$|:|=)/.test(cyr) ||
      /(?:ОТСТЪПКА|НАМАЛЕНИЕ|СПЕСТЕНИ|DISCOUNT|SAVED|РЕСТО|ВЪРНАТИ|CHANGE)/.test(cyr);

    if (isExcludedSummaryLine) continue;

    const isPaymentTenderLine =
      /(?:В\s*БРОЙ|БРОЙ|ПОС|ТЕРМИНАЛ|РЕСТО|CASH|CARD|VISA|MASTERCARD)/.test(cyr);

    for (const rule of totalKeywordRules) {
      if (rule.regex.test(cyr) || rule.regex.test(lat)) {
        const lineWithoutPct = line.replace(/\d+[.,]\d+\s*%/g, " ").replace(/\d+\s*%/g, " ");
        const tokenMatches =
          lineWithoutPct.match(
            /(?:EUR|BGN|[$€£])?\s*\d{1,6}[.,]\d{2}(?:\s*(?:лв\.?|BGN|EUR|€))?/gi
          ) || [];

        // On dual-currency lines (e.g. "ОБЩО 18.58 лв. / €9.50"), pick the preferred currency value
        const eurMatch = tokenMatches.find((m) => /(?:€|EUR)/i.test(m));
        const bgnMatch = tokenMatches.find((m) => /(?:лв|BGN)/i.test(m));
        let chosenRaw: string | undefined = tokenMatches[0];
        if (preferredCurrency === "€" && eurMatch) {
          chosenRaw = eurMatch;
        } else if (preferredCurrency === "лв." && bgnMatch) {
          chosenRaw = bgnMatch;
        } else if (
          preferredCurrency === "€" &&
          tokenMatches.length >= 2 &&
          !eurMatch
        ) {
          const m0 = tokenMatches[0];
          const m1 = tokenMatches[1];
          const pFirst = m0 ? parsePrice(m0) : null;
          const pSecond = m1 ? parsePrice(m1) : null;
          if (m0 && m1 && pFirst && pSecond && (Math.abs(pFirst / pSecond - 1.95583) < 0.04 || Math.abs(pSecond / pFirst - 1.95583) < 0.04)) {
            chosenRaw = pFirst < pSecond ? m0 : m1;
          }
        }

        // Currency alignment bonus/penalty when BGN and EUR totals appear on separate lines
        const lineHasEur = /(?:€|\bEUR\b|ЕВРО)/i.test(line) || /(?:€|\bEUR\b|ЕВРО)/i.test(cyr);
        const lineHasBgn = /(?:лв\.?|\bBGN\b)/i.test(line) || /(?:ЛВ|\bBGN\b)/i.test(cyr);
        let currencyPriorityDelta = 0;
        if (preferredCurrency === "€") {
          if (lineHasEur && !lineHasBgn) currencyPriorityDelta = 15;
          else if (lineHasBgn && !lineHasEur) currencyPriorityDelta = -15;
        } else if (preferredCurrency === "лв.") {
          if (lineHasBgn && !lineHasEur) currencyPriorityDelta = 15;
          else if (lineHasEur && !lineHasBgn) currencyPriorityDelta = -15;
        }

        if (chosenRaw) {
          const val = parsePrice(chosenRaw);
          if (val && val > 0) {
            candidates.push({
              amount: val,
              priority: rule.basePriority + currencyPriorityDelta + (isPaymentTenderLine ? -25 : 0),
              line,
              ruleLabel: rule.label,
            });
          }
        }

        // Handle wrapped total on next line: "ОБЩО" -> "€9.50"
        if (tokenMatches.length === 0 && i + 1 < lines.length) {
          const nextLine = lines[i + 1];
          const nextClean = nextLine.replace(/\d+[.,]?\d*\s*%/g, " ");
          const nextMatch = nextClean.match(
            /(?:EUR|BGN|[$€£])?\s*(\d{1,6}[.,]\d{2})(?:\s*(?:лв\.?|BGN|EUR|€))?/i
          );
          if (nextMatch) {
            const val = parsePrice(nextMatch[1]);
            if (val && val > 0) {
              candidates.push({
                amount: val,
                priority: rule.basePriority + currencyPriorityDelta - 5,
                line: `${line} ${nextLine}`,
                ruleLabel: `${rule.label} (next line)`,
              });
            }
          }
        }
        break;
      }
    }
  }

  if (candidates.length > 0) {
    if (foundSubtotal && foundSubtotal > 0) {
      candidates.forEach((c) => {
        if (c.amount < foundSubtotal * 0.8) {
          c.priority -= 80;
        } else if (Math.abs(c.amount - (foundSubtotal + (foundTax || 0))) < 0.05) {
          c.priority += 40;
        }
      });
    }

    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.amount - a.amount;
    });

    const best = candidates[0];
    if (best.priority > 0) {
      return {
        total: best.amount,
        subtotal: foundSubtotal,
        tax: foundTax,
        matchedLine: best.line,
        confidence: best.priority >= 80 ? "high" : "medium",
      };
    }
  }

  if (foundSubtotal && foundTax) {
    const expectedTotal = parseFloat((foundSubtotal + foundTax).toFixed(2));
    if (expectedTotal > 0) {
      return {
        total: expectedTotal,
        subtotal: foundSubtotal,
        tax: foundTax,
        matchedLine: `SUBTOTAL (${foundSubtotal}) + TAX (${foundTax}) = ${expectedTotal}`,
        confidence: "high",
      };
    }
  }

  for (const line of lines) {
    const cyr = toCyrillicMatchForm(line);
    if (/(?:^|\s)(?:ПЛАТЕНО|КАРТА|ПЛАЩАНЕ\s*С\s*КАРТА)(?:$|[\s:=\d])/.test(cyr)) {
      const m = line.match(/(\d{1,6}[.,]\d{2})/);
      const val = m ? parsePrice(m[1]) : null;
      if (val && val > 0) {
        return {
          total: val,
          subtotal: foundSubtotal,
          tax: foundTax,
          matchedLine: `Payment fallback: ${line}`,
          confidence: "medium",
        };
      }
    }
  }

  const bottomLines = lines.slice(Math.floor(lines.length * 0.4));
  let fallbackMax = 0;
  let fallbackLine = "";

  for (const line of bottomLines) {
    const cyr = toCyrillicMatchForm(line);
    if (/\d{1,2}[./,-]\d{1,2}[./,-]\d{2,4}/.test(line)) continue;
    if (/(ДДС|VAT|TAX|РЕСТО|CHANGE|ОТСТЪПКА|DISCOUNT|ЕИК|УНП)/.test(cyr)) continue;
    const matches = line.match(/(\d{1,5}[.,]\d{2})(?=$|\s|[^\d])/g) || [];
    for (const m of matches) {
      const val = parsePrice(m);
      if (val && val > fallbackMax && val < 100000) {
        fallbackMax = val;
        fallbackLine = line;
      }
    }
  }

  if (fallbackMax > 0) {
    return {
      total: fallbackMax,
      subtotal: foundSubtotal,
      tax: foundTax,
      matchedLine: fallbackLine,
      confidence: "low",
    };
  }

  return {
    total: 0,
    confidence: "low",
  };
}

/**
 * Checks if a line marks the end of the item list (Subtotal / Total / VAT / Payment section)
 * so item parsing continues until that boundary and stops cleanly there.
 */
function isTotalsOrPaymentBoundaryLine(line: string): boolean {
  const cyr = toCyrillicMatchForm(line);
  const lat = toLatinMatchForm(line);

  // Loyalty card lines printed mid-receipt (e.g. "КАРТА БИЛЛА 1234", "КАРТА КЛИЕНТ") must NOT break item scanning
  if (/(?:КАРТА\s*(?:БИЛЛА|БИЛА|КЛИЕНТ|КЛУБ|LIDL|KAUFLAND|ФАНТАСТИКО|METRO|МЕТРО|ЛОЯЛ|БОНУС)|BILLA\s*CARD|KAUFLAND\s*CARD|LIDL\s*PLUS)/i.test(cyr)) {
    return false;
  }

  const endOrPriceOrColon =
    "(?:$|\\s*[:=€$£]|\\s+(?:EUR|ЕВРО|ЛВ\\.?|BGN|€|\\$|£)?\\s*\\d{1,6}[.,]\\d{2}(?:\\s|$|€|EUR|лв|BGN|[АБВГA-D*]))";

  const boundaryPatterns: RegExp[] = [
    new RegExp(`^\\s*(?:МЕЖДИННА\\s*СУМА|ОБЩА\\s*СУМА|КРАЙНА\\s*СУМА|СУМА\\s*ЗА\\s*ПЛАЩАНЕ|ОБЩО\\s*ЗА\\s*ПЛАЩАНЕ|ДЪЛЖИМА\\s*СУМА|ЗА\\s*ПЛАЩАНЕ)(?:\\s+(?:EUR|ЕВРО|ЛВ\\.?|BGN))?${endOrPriceOrColon}`, "i"),
    new RegExp(`^\\s*(?:ОБЩО|ВСИЧКО|ТОТАЛ)(?:\\s+(?:EUR|ЕВРО|ЛВ\\.?|BGN|СУМА|АРТИКУЛ[АИ]?))?${endOrPriceOrColon}`, "i"),
    new RegExp(`^\\s*(?:СУМА)(?:\\s+(?:EUR|ЕВРО|ЛВ\\.?|BGN))?${endOrPriceOrColon}`, "i"),
    new RegExp(`^\\s*(?:SUB\\s*TOTAL|SUBTOTAL|GRAND\\s*TOTAL|TOTAL\\s*DUE|AMOUNT\\s*DUE|BALANCE\\s*DUE|TOTAL)(?:\\s+(?:EUR|USD|GBP|BGN))?${endOrPriceOrColon}`, "i"),
    /^\s*(?:ДДС|ДАНЪЧНА\s*(?:ГРУПА|ОСНОВА)|ОБЛАГАЕМА|ДАНЪК|VAT|TAX)(?:\s+\d+(?:[.,]\d+)?\s*%)?(?:$|\s*[:=(%]|\s+\d+[.,]\d{2})/i,
    /^\s*(?:ГРУПА\s*[АБВГA-D]|ДАН\.\s*ГРУПА)(?=$|[^а-яА-Яa-zA-Z0-9])/,
    new RegExp(`^\\s*(?:В\\s*БРОЙ|БАНКОВА\\s*КАРТА|ДЕБИТНА\\s*КАРТА|КРЕДИТНА\\s*КАРТА|ПЛАЩАНЕ\\s*С\\s*КАРТА|ПЛАТЕНО|ПЛАЩАНЕ|ПОС\\s*ТЕРМИНАЛ|ТЕРМИНАЛ|РЕСТО|ВЪРНАТИ|ОДОБРЕНИЕ|CASH|CHANGE|PAID|VISA|MASTERCARD|AMEX)${endOrPriceOrColon}`, "i"),
    /^\s*(?:КАРТА|CARD)\s*(?:$|[:=]|(?:EUR|BGN|€)?\s*\d+[.,]\d{2})/i,
    /^\s*\d+\s*(?:АРТИКУЛА|АРТИКУЛИ|АРТИКУЛ|ПРОДУКТА|ITEMS?\s*SOLD|ITEMS?)(?=$|[\s:])/i,
    /^\s*(?:БР\.?\s*АРТИКУЛИ|БРОЙ\s*АРТИКУЛИ|ОБЩО\s*АРТИКУЛИ|ITEMS\s*COUNT)(?=$|[^а-яА-Яa-zA-Z0-9])/i,
  ];

  return (
    boundaryPatterns.some((re) => re.test(line)) ||
    boundaryPatterns.some((re) => re.test(cyr)) ||
    boundaryPatterns.some((re) => re.test(lat))
  );
}

/**
 * Checks if a line is a receipt summary, payment, VAT, discount, or fiscal header/footer line.
 */
function isNonItemSummaryOrMetaLine(line: string): boolean {
  if (isTotalsOrPaymentBoundaryLine(line) || isReceiptFooterDiscountSummary(line)) return true;

  const cyr = toCyrillicMatchForm(line);
  const lat = toLatinMatchForm(line);

  const rejectPatterns = [
    /(?:^|\s)(?:SUBTOTAL|SUB\s*TOTAL|GRAND\s*TOTAL|BALANCE\s*DUE|CASH|CHANGE|VISA|MASTERCARD|AMEX)(?:$|\s*[:=€$£]|\s+\d+[.,]\d{2})/i,
    /(?:^|\s)(?:МЕЖДИННА\s*СУМА|ОБЩА\s*СУМА|КРАЙНА\s*СУМА|ЗА\s*ПЛАЩАНЕ|ДЪЛЖИМА\s*СУМА)(?:$|\s*[:=€]|\s+\d+[.,]\d{2})/,
    /(?:^|\s)(?:ДДС|ДАНЪЧНА\s*ГРУПА|ДАНЪЧНА\s*ОСНОВА|ОБЛАГАЕМА|ГРУПА\s*[АБВГA-D]|VAT|TAX)(?:\s+\d+(?:[.,]\d+)?\s*%)?(?:$|\s*[:=%]|\s+\d+[.,]\d{2})/i,
    /(?:^|\s)(?:В\s*БРОЙ|ПЛАТЕНО|ПЛАЩАНЕ|ПОС\s*ТЕРМИНАЛ|ТЕРМИНАЛ|РЕСТО|ВЪРНАТИ|ОДОБРЕНИЕ|ОДОБРЕНА)(?:$|\s*[:=€]|\s+\d+[.,]\d{2})/,
    /(?:^|\s)(?:ОТСТЪПКА|ОТСТЪПКИ|ОТСТ\.|НАМАЛЕНИЕ|СПЕСТЕНИ|LIDL\s*PLUS\s*(?:ОТСТЪПКА|СПЕСТ)|КАУФЛАНД\s*КАРТ|BILLA\s*CARD|ЛОЯЛН[АИ]\s*КАРТ[АИ]|КЛУБН[АИ]\s*КАРТ[АИ]|КАРТА\s*(?:КЛИЕНТ|БИЛЛА|БИЛА|ЛИДЛ|LIDL|KAUFLAND|ФАНТАСТИКО|METRO|МЕТРО|ЛОЯЛ|БОНУС)|НАТРУПАНИ\s*ТОЧКИ|БОНУС\s*ТОЧКИ|ТОЧКИ\s*[:=\d]|DISCOUNT|SAVED|LOYALTY\s*CARD|CLUB\s*CARD)(?:$|[\s:=\-\d.%])/i,
    /(?:^|\s)(?:ЕИК|БУЛСТАТ|ДДС\s*№|ИН\s*ПО\s*ДДС|ФУ|ФП|УНП|КАСИЕР|ОПЕРАТОР|БОН\s*№)(?:$|[\s:№N#\-\d])/,
    /(?:^|\s)(?:ТЕЛ\.?\s*[:№]|ТЕЛ\.?\s*(?:\+?\d[\d\s\-()]{4,})|ТЕЛЕФОН|ФАКС|WWW\.|HTTP|БЛАГОДАРИМ|МЕРСИ|ДОБРЕ\s*ДОШЛИ|ФИСКАЛЕН\s*БОН|СЛУЖЕБЕН\s*БОН)(?:$|[\s:!.])/i,
    /\b(?:AID|AUTH|PAN|RRN|STAN|TID|MID)\b/i,
    /^(?:ДАТА|DATE|ЧАС|TIME)(?=\s|:|=).*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/i,
    /^\d{1,2}[./,-]\d{1,2}[./,-]\d{2,4}/,
    /^\d{1,2}:\d{2}(?::\d{2})?/,
  ];

  return (
    rejectPatterns.some((re) => re.test(line)) ||
    rejectPatterns.some((re) => re.test(cyr)) ||
    rejectPatterns.some((re) => re.test(lat))
  );
}

/**
 * Checks whether a text line inside the items section is purely a separator or metadata
 * rather than a wrapped continuation line of a product name.
 */
function isSeparatorOrHeaderNoise(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[-=*_.~#|+\\/]{2,}$/.test(trimmed)) return true;
  const cyr = toCyrillicMatchForm(trimmed);
  if (
    /^(?:КАСОВ\s*БОН|ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|ЕИК|БУЛСТАТ|ИН\s*ПО\s*ДДС|ДДС\s*№|УНП|ФУ|ФП|КАСА|КАСИЕР|ОПЕРАТОР|БОН\s*№|АРТИКУЛ|СТОКА|НАИМЕНОВАНИЕ|ЦЕНА|К-ВО|КОЛИЧЕСТВО)(?=$|[^а-яА-Яa-zA-Z0-9])/.test(
      cyr
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts explicit expected item count if printed on the receipt (e.g. "17 АРТИКУЛА", "ITEMS SOLD: 17").
 */
export function extractExpectedItemsCount(lines: string[]): number | undefined {
  for (const line of lines) {
    const cleanUpper = repairCyrillicWordTokens(line).toUpperCase();
    const m1 =
      cleanUpper.match(
        /(?:^|\s)(\d{1,3})\s*(?:АРТИКУЛА|АРТИКУЛИ|АРТИКУЛ|ПРОДУКТА)(?=$|[^а-яА-Яa-zA-Z0-9])/
      ) ||
      cleanUpper.match(
        /(?:^|\s)(\d{1,3})\s*(?:ITEMS?\s*(?:SOLD)?|ARTICLES?)(?=$|[^a-zA-Z0-9])/i
      );
    if (m1) {
      const n = parseInt(m1[1], 10);
      if (n >= 1 && n <= 300) return n;
    }
    const m2 =
      cleanUpper.match(
        /(?:БР\.?\s*АРТИКУЛИ|БРОЙ\s*АРТИКУЛИ|ОБЩО\s*АРТИКУЛИ|АРТИКУЛИ|ПОЗИЦИИ)\s*[:=]?\s*(\d{1,3})(?=$|[^\d])/
      ) ||
      cleanUpper.match(/(?:ITEM\s*COUNT|ITEMS\s*COUNT|ITEMS)\s*[:=]\s*(\d{1,3})(?=$|[^\d])/i);
    if (m2) {
      const n = parseInt(m2[1], 10);
      if (n >= 1 && n <= 300) return n;
    }
  }
  return undefined;
}

/**
 * Formats ALL-CAPS item names into readable Sentence case and repairs Cyrillic OCR homoglyphs.
 */
function formatReadableItemName(rawName: string): string {
  const repaired = repairCyrillicWordTokens(rawName, true);
  const cleaned = repaired
    .replace(/^[•\-*]+\s*/, "")
    .replace(/^(?:\d{8,14}|0\d|\d{1,3}[.)]|\d{4,8})\s+(?=[а-яА-Яa-zA-Z0-9])/, "")
    .replace(/[.*_~=|:;\-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return cleaned;

  const letters = cleaned.replace(/[^а-яА-Яa-zA-Z]/g, "");
  const upperCount = (letters.match(/[А-ЯA-Z]/g) || []).length;
  const isMostlyUpper =
    letters.length > 0 && upperCount / letters.length >= 0.75;

  if (!isMostlyUpper) return cleaned;

  const lower = cleaned.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Extracts the trailing item price from a line, supporting dual-currency displays (EUR + BGN)
 * and OCR-noisy tax letters (А, Б, В, Г, A-D, 6, 8, 5, S, R, *, brackets).
 * Never treats percentages (e.g. "3.60%") as a price.
 */
function extractTrailingItemPrice(
  line: string,
  preferredCurrency: string = "€"
): { price: number; cleanPrefix: string } | null {
  // 1. Check dual-currency ending first: e.g. "ХЛЯБ БЯЛ  €1.20 / 2.35 лв." or "КАШК.КРАВЕ  6.83 Б  3.49 EUR"
  // Never uses * or x as separator between two prices so "2 x 1.00 1.96" is not confused with BGN/EUR
  const dualMatch = line.match(
    /((?:EUR|BGN|€|лв\.?)?\s*\d{1,5}[.,]\d{2}\s*(?:EUR|BGN|€|лв\.?)?)\s*(?:[*#]?\s*(?!(?:лв|бр|кг|гр|мл|шт|pcs|kg|gr|ml)(?:\s|$|\.))(?=[АБВГДЕабвгдеA-DSR685])[АБВГДЕабвгдеA-DSR685](?:[brбв685])?)?\s*(?:[/|=]|или|\s)\s*((?:EUR|BGN|€|лв\.?)?\s*\d{1,5}[.,]\d{2}\s*(?:EUR|BGN|€|лв\.?)?)\s*(?:[([]?\s*[*#]?\s*(?!(?:лв|бр|кг|гр|мл|шт|pcs|kg|gr|ml)(?:\s|$|\.|[)\]]))[АБВГДЕабвгдеA-DSR685](?:[brбв685])?\s*[)\]]?)?\s*[-.,|*_~/'"]*$/i
  );
  if (dualMatch && dualMatch.index !== undefined) {
    const beforeDual = line.slice(0, dualMatch.index).trimEnd();
    const precededByMultiply = /[xхХX*×@]\s*$/.test(beforeDual);
    const partA = dualMatch[1];
    const partB = dualMatch[2];
    const pA = parsePrice(partA);
    const pB = parsePrice(partB);
    const hasBothEurAndBgn =
      (/(?:€|EUR)/i.test(partA) && /(?:лв|BGN)/i.test(partB)) ||
      (/(?:лв|BGN)/i.test(partA) && /(?:€|EUR)/i.test(partB));
    const isBgnEurPair =
      !precededByMultiply &&
      pA &&
      pB &&
      (Math.abs(pB / pA - 1.95583) < 0.04 || Math.abs(pA / pB - 1.95583) < 0.04);

    if (pA && pB && (hasBothEurAndBgn || isBgnEurPair)) {
      let chosen = pB;
      if (preferredCurrency === "€") {
        if (/(?:€|EUR)/i.test(partA) && !/(?:€|EUR)/i.test(partB)) chosen = pA;
        else if (/(?:€|EUR)/i.test(partB) && !/(?:€|EUR)/i.test(partA)) chosen = pB;
        else if (isBgnEurPair) chosen = Math.min(pA, pB); // EUR is smaller than BGN
      } else if (preferredCurrency === "лв.") {
        if (/(?:лв|BGN)/i.test(partA) && !/(?:лв|BGN)/i.test(partB)) chosen = pA;
        else if (/(?:лв|BGN)/i.test(partB) && !/(?:лв|BGN)/i.test(partA)) chosen = pB;
        else if (isBgnEurPair) chosen = Math.max(pA, pB);
      }
      return {
        price: chosen,
        cleanPrefix: line.slice(0, dualMatch.index).trim(),
      };
    }
  }

  // 2. Standard single trailing price with optional currency & Bulgarian tax code (never matches %)
  // Tolerates 2-char Tesseract OCR tax-letter artifacts like "Bb", "Br", "B6", "Бб" after Lidl prices
  const singleMatch = line.match(
    /(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d{1,5}[.,]\d{2})(?!\s*%)\s*(?:лв\.?|BGN|EUR|USD|GBP|€|\$|£)?\s*(?:[([]?\s*[*#]?\s*(?!(?:лв|бр|кг|гр|мл|шт|pcs|kg|gr|ml)(?:\s|$|\.|[)\]]))[АБВГДЕабвгдеA-DSR685](?:[brбв685])?\s*[)\]]?)?\s*[-.,|*_~/'"]*$/i
  );
  if (singleMatch && singleMatch.index !== undefined) {
    // Reject if preceded by a minus sign (discount row handled separately),
    // EXCEPT dash-separated product prices like "ПИЛЕШКИ ХАПКИ - 5.60 Б"
    const beforeChar = singleMatch.index > 0 ? line[singleMatch.index - 1] : "";
    if (beforeChar === "-") {
      const beforeMinus = line.slice(0, singleMatch.index - 1);
      const digitStartOffset = singleMatch[0].indexOf(singleMatch[1]);
      const isSpacedDashAfterProduct =
        /\s$/.test(beforeMinus) &&
        digitStartOffset > 0 &&
        /^\s/.test(singleMatch[0]) &&
        /[а-яА-Яa-zA-Z]{2,}/.test(beforeMinus) &&
        !hasReceiptDiscountKeyword(line);
      if (!isSpacedDashAfterProduct) return null;
    }
    // Reject trailing minus right after the matched price digits (e.g. "1,02-" or "1,02 - Б")
    const afterDigits = line.slice(singleMatch.index + singleMatch[0].indexOf(singleMatch[1]) + singleMatch[1].length);
    if (/^\s*(?:€|EUR|лв\.?|BGN)?\s*-/.test(afterDigits)) return null;
    const price = parsePrice(singleMatch[1]);
    if (price && price > 0 && price < 50000) {
      return {
        price,
        cleanPrefix: line.slice(0, singleMatch.index).replace(/\s*-\s*$/, "").trim(),
      };
    }
  }

  return null;
}

/**
 * Checks if a line is a standalone promo header without a price (e.g. "#Lidl Plus промоция", "ПРОМОЦИЯ")
 * that precedes a per-item discount line such as "ОТСТЪПКИ 1,02-".
 */
function extractPromoHeaderLabel(line: string): string | null {
  if (/\d{1,5}[.,]\d{2}/.test(line)) return null;
  const trimmed = line.trim();
  const cyr = toCyrillicMatchForm(trimmed);
  const lat = toLatinMatchForm(trimmed);

  if (/#?\s*l[i1l]d[l1]\s*plu[s5]/i.test(trimmed) || /#?\s*lidl\s*plus/i.test(lat) || /лидл\s*плюс/i.test(cyr)) {
    return "Lidl Plus";
  }
  if (/kaufland\s*card|кауфланд\s*карт/i.test(lat) || /кауфланд\s*карт/i.test(cyr)) {
    return "Kaufland Card";
  }
  if (/billa\s*card|била\s*карт|билла\s*карт/i.test(lat) || /билл?а\s*карт/i.test(cyr)) {
    return "Billa Card";
  }
  if (/^[#*\s]*(?:ПРОМОЦИЯ|ПРОМО|НАМАЛЕНИЕ|ОТСТЪПКИ|ОТСТЪПКА|АКЦИЯ|PROMO|DISCOUNT)[!:\s]*$/i.test(cyr) ||
      /^[#*\s]*(?:PROMO|PROMOTION|DISCOUNT)[!:\s]*$/i.test(lat)) {
    return "Промоция";
  }
  return null;
}

/**
 * Checks whether a discount/savings line is a receipt footer summary
 * (e.g. "ВИЕ СПЕСТИХТЕ: 1.86", "ОБЩА ОТСТЪПКА 1.86") that must NOT be attached to the last item.
 */
function isReceiptFooterDiscountSummary(line: string): boolean {
  const cyr = toCyrillicMatchForm(line);
  const lat = toLatinMatchForm(line);
  return (
    /(?:ВИЕ\s*СПЕСТИХТЕ|СПЕСТИХТЕ\s*ОБЩО|ОБЩА\s*ОТСТЪПКА|ОБЩО\s*ОТСТЪПКИ|ОБЩО\s*СПЕСТЕНИ|СПЕСТЕНИ\s*ОБЩО|СПЕСТЕНО\s*(?:ОБЩО|С\s*LIDL)|ОБЩО\s*НАМАЛЕНИЕ)/.test(cyr) ||
    /(?:TOTAL\s*DISCOUNT|TOTAL\s*SAVINGS|TOTAL\s*SAVED|YOU\s*SAVED)/.test(lat)
  );
}

/**
 * Checks whether a line is a discount/rebate row and extracts its positive EUR/currency value.
 * Supports:
 * - Trailing minus (Lidl Bulgaria): "ОТСТЪПКИ 1,02-", "ОТСТЪПКИ 0,84-", "1,02- Б"
 * - Leading minus: "LIDL PLUS -1.50 Б", "ОТСТЪПКА -0.80", "-1.02 €"
 * - Explicit discount keyword + positive number: "ОТСТЪПКИ 1,02", "ОТСТЪПКА 0.50"
 * - Dual-currency discount lines (picks preferred currency).
 */
function normalizeDiscountOcrLine(line: string): string {
  return line
    .replace(/[−–—\u2212\u2012]/g, "-")
    .replace(/(^|[\s:=($€£])(-\s*)[.,](\d{2})(?=$|\s|[^\d])/g, "$1$20.$3")
    .replace(/(^|[^\d./-])(-?\d{1,5})\s*([.,])\s*(\d{2})(?!\s*[./-]\s*\d)(?=$|\s|[^\d])/g, "$1$2$3$4");
}

function extractDiscountAmount(line: string, preferredCurrency: string = "€"): number {
  const normLine = normalizeDiscountOcrLine(line);
  // Strip percentage tokens (e.g. "2.00%", "20%") so they are never misread as monetary amounts
  const noPctLine = normLine.replace(/\d+(?:[.,]\d+)?\s*%/g, " ");
  const cyr = toCyrillicMatchForm(noPctLine);
  const lat = toLatinMatchForm(noPctLine);

  // Dual-currency discount line (e.g. "ОТСТЪПКИ 2,00- лв / 1,02- EUR" or "-0.24 (0.47 лв.)")
  const dualDiscMatch = noPctLine.match(
    /(\(?\s*-?\s*(?:EUR|BGN|[$€£])?\s*-?\s*\d{1,4}[.,]\d{2}\s*-?\s*(?:EUR|BGN|€|лв\.?)?\s*\)?)\s*(?:[/|=]|или|\s)\s*(\(?\s*-?\s*(?:EUR|BGN|[$€£])?\s*-?\s*\d{1,4}[.,]\d{2}\s*-?\s*(?:EUR|BGN|€|лв\.?)?\s*\)?)\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[.\-*_|~'"\s]*$/i
  );
  const hasExplicitMinus =
    /(?:^\s*-\s*(?:[$€£]\s*)?\d{1,4}[.,]\d{2}|(?:^|[\s:=($€£])(?:[$€£]\s*-\s*|-\s*[$€£]\s*|-(?=\d)|[:=]\s*-\s*(?:[$€£]\s*)?)\d{1,4}[.,]\d{2}|\(\s*-\s*(?:[$€£]\s*)?\d{1,4}[.,]\d{2}|\d{1,4}[.,]\d{2}\s*-)/.test(
      noPctLine
    );
  const hasDiscountKeyword =
    /(?:ОТСТЪПК[АИ]?|ОТСТ\.|НАМАЛЕНИ[ЕЯ]|СПЕСТЕН[ИО]?|ПРОМО(?:ЦИЯ)?|ЛОЯЛН[АИ]|КЛУБН[АИ]|БОНУС|ВАУЧЕР|КУПОН|КОРЕКЦИЯ|LIDL\s*PLUS|КАУФЛАНД\s*КАРТ|BILLA\s*CARD|КАРТА\s*(?:КЛИЕНТ|ЛОЯЛ|БОНУС))/.test(cyr) ||
    /(?:DISCOUNT|SAVED|SAVINGS|PROMO(?:TION)?|LOYALTY|COUPON|VOUCHER|REBATE|REDUCTION|DEDUCTION|ADJUSTMENT|LIDL\s*PLUS|KAUFLAND\s*CARD|BILLA\s*CARD)/.test(lat);
  const hasAnyExplicitOrKeywordMinus =
    hasExplicitMinus ||
    (hasDiscountKeyword && /(?:^|[\s:=($€£])-\s*(?:[$€£]\s*)?\d{1,4}[.,]\d{2}/.test(noPctLine));

  if (dualDiscMatch && (hasAnyExplicitOrKeywordMinus || hasDiscountKeyword)) {
    const pA = parsePrice(dualDiscMatch[1].replace(/[-()]/g, ""));
    const pB = parsePrice(dualDiscMatch[2].replace(/[-()]/g, ""));
    if (pA && pB && (Math.abs(pA / pB - 1.95583) < 0.05 || Math.abs(pB / pA - 1.95583) < 0.05)) {
      if (preferredCurrency === "€") {
        if (/(?:€|EUR)/i.test(dualDiscMatch[1]) && !/(?:€|EUR)/i.test(dualDiscMatch[2])) return pA;
        if (/(?:€|EUR)/i.test(dualDiscMatch[2]) && !/(?:€|EUR)/i.test(dualDiscMatch[1])) return pB;
        return Math.min(pA, pB);
      }
      return Math.max(pA, pB);
    }
  }

  // Trailing minus (Lidl standard: "ОТСТЪПКИ 1,02-", "1,02- Б", "0.84 - EUR")
  const trailingMinusMatch = noPctLine.match(
    /(\d{1,4}[.,]\d{2})\s*-(?:\s*(?:€|EUR|лв\.?|BGN))?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[.*_|~'"\s]*$/i
  );
  if (trailingMinusMatch) {
    const val = parsePrice(trailingMinusMatch[1]);
    if (val && val > 0) return val;
  }

  // Leading minus ("-1.02", "- 0,84 €", "€-1.02", "-€0.24", "Отстъпка: -0.24 *")
  // Avoid false positives on product lines like "ПИЛЕШКИ ХАПКИ - 5.60 Б" when no discount keyword is present.
  const leadingMinusMatch = hasAnyExplicitOrKeywordMinus
    ? noPctLine.match(
        /(?:^|[\s:=($€£])(?:[$€£]\s*-\s*|-\s*(?:[$€£]\s*)?)(\d{1,4}[.,]\d{2})(?:\s*(?:€|EUR|лв\.?|BGN))?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[).*_|~'"\s]*$/i
      )
    : null;
  if (leadingMinusMatch) {
    const val = parsePrice(leadingMinusMatch[1]);
    if (val && val > 0) return val;
  }

  // Accounting parentheses when paired with discount keyword or standalone e.g. "(0.24)"
  const parenMatch = noPctLine.match(
    /^\s*(?:.*?(?:ОТСТЪПК|DISCOUNT|ПРОМО|PROMO|ЛОЯЛ|LOYALTY))?.*?\(\s*(?:EUR|BGN|[$€£])?\s*(\d{1,4}[.,]\d{2})\s*(?:€|EUR|лв\.?|BGN|\$|£)?\s*\)\s*[.*_|~'"\s]*$/i
  );
  if (parenMatch && (hasDiscountKeyword || /^\s*\(/.test(noPctLine))) {
    const val = parsePrice(parenMatch[1]);
    if (val && val > 0) return val;
  }

  // Fallback explicit negative anywhere on line (e.g. merged columns "МЕЖДИННА СУМА 16.77 Отстъпка -0.24")
  if (hasAnyExplicitOrKeywordMinus) {
    const negTokenMatch =
      noPctLine.match(/(?:^|[\s:=($€£])(?:[$€£]\s*-\s*|-\s*(?:[$€£]\s*)?)(\d{1,4}[.,]\d{2})(?=$|[\s€$£),.*_|~'"АБВГДЕабвгдеA-Z]|EUR|BGN|лв)/i) ||
      noPctLine.match(/(\d{1,4}[.,]\d{2})\s*-(?=$|[\s€$£),.*_|~'"АБВГДЕабвгдеA-Z]|EUR|BGN|лв)/i);
    if (negTokenMatch) {
      const val = parsePrice(negTokenMatch[1]);
      if (val && val > 0) return val;
    }
  }

  // Keyword discount line with positive number ("ОТСТЪПКИ 1,02", "LIDL PLUS 0.84")
  if (hasDiscountKeyword) {
    const posMatch = noPctLine.match(
      /(\d{1,4}[.,]\d{2})\s*(?:€|EUR|лв\.?|BGN)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[.*_|~'"\s]*$/i
    );
    if (posMatch) {
      const val = parsePrice(posMatch[1]);
      if (val && val > 0) return val;
    }
  }

  return 0;
}

export interface ExtractedReceiptItem {
  name: string;
  price: number;
  quantity: number;
  originalPrice?: number;
  discount?: number;
  finalPrice?: number;
  discountLabel?: string;
}

// Extract Item Lines from text (Bulgarian + English + EUR + multi-line + quantity + per-item discount preservation)
export function extractItems(
  lines: string[],
  _totalAmount: number,
  preferredCurrency: string = "€"
): {
  items: ExtractedReceiptItem[];
  discountTotal: number;
  unattachedDiscountTotal: number;
} {
  const items: ExtractedReceiptItem[] = [];
  let discountTotal = 0;
  let unattachedDiscountTotal = 0;

  // Quantity x UnitPrice (+ optional currency/unit rate + optional trailing line total)
  // e.g. "2 x 2.40   €4.80", "2 x 1.20 € = 2.40", "1.250 кг x 3.29 лв/кг  4.11 Б", "2 @ 1.20  2.40"
  const unitRateSuffix =
    "(?:\\s*(?:€|EUR|лв\\.?|BGN|USD|GBP)?(?:\\s*/\\s*1?\\s*(?:бр\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|мл\\.?|шт\\.?|оп\\.?|kg|g|l|ml|pcs))?)";
  const qtyCalculationWithTotalRegex = new RegExp(
    `^[*#•\\s]*(\\d+(?:[.,]\\d+)?)\\s*(?:бр\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|мл\\.?|шт\\.?|оп\\.?|kg|g|l|ml|pcs)?\\s*[xхХX*×@]\\s*(\\d+[.,]\\d{2,3})${unitRateSuffix}\\s*(?:=|\\s)\\s*(?:EUR|BGN|[$€£])?\\s*(\\d{1,5}[.,]\\d{2})\\s*(?:лв\\.?|BGN|EUR|USD|GBP|€|\\$|£)?\\s*(?:[([]?\\s*[*#]?\\s*[АБВГДЕабвгдеA-DSR685]\\s*[)\\]]?)?\\s*[-.,|*_~/]*\\s*$`,
    "i"
  );

  // Quantity x UnitPrice WITHOUT total on the same line (allows optional currency, unit rate, trailing VAT/margin OCR noise)
  const qtyCalculationOnlyRegex = new RegExp(
    `^[*#•|\\s]*\\(?\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:бр\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|мл\\.?|шт\\.?|оп\\.?|kg|g|l|ml|pcs)?\\s*[xхХX*×@]\\s*(?:EUR|BGN|USD|GBP|[$€£])?\\s*(\\d+[.,]\\d{2,3})${unitRateSuffix}\\s*\\)?\\s*=?\\s*(?:[([]?\\s*[*#]?\\s*[АБВГДЕабвгдеA-DSR685]\\s*[)\\]]?)?(?:\\s+[iIl!|•#;*])?\\s*[-.,|*_~/]*\\s*$`,
    "i"
  );

  const getQtyPriceMatchError = (
    expectedTotal: number,
    itemPrice: number,
    maxToleranceOverride?: number
  ): number | null => {
    if (!Number.isFinite(expectedTotal) || expectedTotal <= 0 || itemPrice <= 0) return null;
    const baseTol = Math.max(0.02, Math.min(0.05, itemPrice * 0.005));
    const tol = maxToleranceOverride !== undefined ? Math.max(baseTol, maxToleranceOverride) : baseTol;
    const directErr = Math.abs(expectedTotal - itemPrice);
    if (directErr <= tol) return directErr;
    const divErr = Math.abs(expectedTotal / 1.95583 - itemPrice);
    if (divErr <= tol) return divErr;
    const mulErr = Math.abs(expectedTotal * 1.95583 - itemPrice);
    if (mulErr <= tol) return mulErr;
    return null;
  };

  // Standalone price line (when OCR wrapped a price onto the line below the product name)
  const standalonePriceLineRegex =
    /^(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d{1,5}[.,]\d{2})\s*(?:лв\.?|BGN|EUR|USD|GBP|€|\$|£)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[-.,|*_~/]*\s*$/i;

  const consumedLineIndices = new Set<number>();
  const pendingLineQuantities = new Map<
    number,
    { qty: number; expectedTotal: number; isDiscreteCount: boolean; unitLabel?: string }
  >();
  const unmatchedQtyRows: Array<{
    qty: number;
    unitVal: number;
    expectedTotal: number;
    isDiscreteCount: boolean;
    unitLabel?: string;
    itemAnchorIdx: number;
  }> = [];
  let pendingNameBuffer: Array<{ index: number; text: string }> = [];
  let seenItemsStart = false;
  let pendingDiscountLabel: string | undefined;
  let lastItemEligibleForDiscount = false;

  const pushExtractedItem = (item: ExtractedReceiptItem, sourceLineIdx?: number) => {
    if (sourceLineIdx !== undefined && pendingLineQuantities.has(sourceLineIdx)) {
      const pq = pendingLineQuantities.get(sourceLineIdx)!;
      pendingLineQuantities.delete(sourceLineIdx);
      const checkOrig = item.originalPrice ?? item.price;
      const matchesPrice =
        getQtyPriceMatchError(pq.expectedTotal, checkOrig) !== null ||
        (item.originalPrice !== undefined && getQtyPriceMatchError(pq.expectedTotal, item.price) !== null);
      if (matchesPrice) {
        if (pq.isDiscreteCount && item.quantity === 1) {
          item.quantity = pq.qty;
        } else if (!pq.isDiscreteCount && pq.unitLabel && !item.name.includes(pq.unitLabel)) {
          item.name = `${item.name} (${pq.unitLabel})`;
        }
      }
    }
    items.push(item);
    seenItemsStart = true;
    lastItemEligibleForDiscount = true;
    pendingDiscountLabel = undefined;
  };

  const flushPendingName = (): string => {
    const joined = pendingNameBuffer.map((b) => b.text).join(" ").trim();
    pendingNameBuffer = [];
    return joined;
  };

  for (let i = 0; i < lines.length; i++) {
    if (consumedLineIndices.has(i)) continue;
    const line = lines[i];

    // Stop cleanly once we reach Subtotal / Total / VAT / Payment section
    if (isTotalsOrPaymentBoundaryLine(line)) {
      if (items.length > 0) {
        break;
      }
      pendingNameBuffer = [];
      pendingDiscountLabel = undefined;
      lastItemEligibleForDiscount = false;
      continue;
    }

    // Handle standalone promo header lines (e.g. "#Lidl Plus промоция", "ПРОМОЦИЯ")
    // without attaching when followed by a standalone percentage (e.g. "Отстъпка\n2.00%\n-0.24")
    const promoHeaderLabel = extractPromoHeaderLabel(line);
    if (promoHeaderLabel) {
      const nextRaw = i + 1 < lines.length ? lines[i + 1].trim() : "";
      const nextIsPctLine =
        /^\d+(?:[.,]\d+)?\s*%$/.test(nextRaw) ||
        (/\d+(?:[.,]\d+)?\s*%/.test(nextRaw) && !extractTrailingItemPrice(nextRaw, preferredCurrency));
      if (promoHeaderLabel === "Промоция" && nextIsPctLine) {
        pendingNameBuffer = [];
        lastItemEligibleForDiscount = false;
        pendingDiscountLabel = undefined;
        continue;
      }
      pendingDiscountLabel = promoHeaderLabel;
      pendingNameBuffer = [];
      continue;
    }

    // Track discount rows & attach per-item discounts directly to the preceding item
    const disc = extractDiscountAmount(line, preferredCurrency);
    if (disc > 0) {
      pendingNameBuffer = [];
      if (isReceiptFooterDiscountSummary(line)) {
        lastItemEligibleForDiscount = false;
        pendingDiscountLabel = undefined;
        continue;
      }

      // Percentage discount rows (e.g. "Отстъпка 2.00% -0.24") are receipt/subtotal discounts rather than Lidl per-item rebates
      const isReceiptPctDiscountLine = /\d+(?:[.,]\d+)?\s*%/.test(line);
      // Standalone unlabeled negative or generic "Промоция" immediately before totals/payment boundary is receipt-level
      const hasItemPromoKeyword =
        hasReceiptDiscountKeyword(line) ||
        Boolean(pendingDiscountLabel && pendingDiscountLabel !== "Промоция");
      let nextNonNoiseIdx = i + 1;
      while (
        nextNonNoiseIdx < lines.length &&
        isSeparatorOrHeaderNoise(lines[nextNonNoiseIdx])
      ) {
        nextNonNoiseIdx++;
      }
      const nextIsTotalBoundary =
        nextNonNoiseIdx >= lines.length ||
        isTotalsOrPaymentBoundaryLine(lines[nextNonNoiseIdx]);
      const isReceiptLevelFooterNegative =
        nextIsTotalBoundary &&
        (!hasReceiptDiscountKeyword(line) &&
          (!pendingDiscountLabel || pendingDiscountLabel === "Промоция"));

      discountTotal = parseFloat((discountTotal + disc).toFixed(2));
      if (
        !isReceiptPctDiscountLine &&
        !isReceiptLevelFooterNegative &&
        lastItemEligibleForDiscount &&
        items.length > 0 &&
        (hasItemPromoKeyword || !nextIsTotalBoundary)
      ) {
        const prevItem = items[items.length - 1];
        const origPrice = prevItem.originalPrice ?? prevItem.price;
        if (disc <= origPrice) {
          const nextDiscount = parseFloat(((prevItem.discount || 0) + disc).toFixed(2));
          const nextFinal = parseFloat(Math.max(0, origPrice - nextDiscount).toFixed(2));
          prevItem.originalPrice = parseFloat(origPrice.toFixed(2));
          prevItem.discount = nextDiscount;
          prevItem.finalPrice = nextFinal;
          prevItem.price = nextFinal;
          prevItem.discountLabel = cleanReceiptDiscountLabel(
            prevItem.discountLabel ||
              pendingDiscountLabel ||
              (/(?:lidl\s*plus|лидл\s*плюс)/i.test(toLatinMatchForm(line))
                ? "Lidl Plus"
                : "Отстъпка")
          );
          pendingDiscountLabel = undefined;
          consumedLineIndices.add(i);
          continue;
        }
      }
      unattachedDiscountTotal = parseFloat((unattachedDiscountTotal + disc).toFixed(2));
      lastItemEligibleForDiscount = false;
      pendingDiscountLabel = undefined;
      continue;
    }

    // Skip explicit header/footer noise and clear buffer
    if (isSeparatorOrHeaderNoise(line) || isNonItemSummaryOrMetaLine(line)) {
      pendingNameBuffer = [];
      lastItemEligibleForDiscount = false;
      pendingDiscountLabel = undefined;
      continue;
    }
    if (!seenItemsStart && isReceiptHeaderLineForItems(line, preferredCurrency)) {
      pendingNameBuffer = [];
      continue;
    }

    // Skip standalone barcode numbers (8-14 digits) without disturbing buffer
    if (/^\d{8,14}$/.test(line.trim())) {
      continue;
    }

    const isPurePackagingOrWeightContinuation = (candidate: string): boolean => {
      const cleaned = candidate.replace(/[.\-_=~*:\s]+$/, "").replace(/\s+/g, " ").trim();
      if (!cleaned || cleaned.length > 35) return false;
      if (
        isTotalsOrPaymentBoundaryLine(cleaned) ||
        isNonItemSummaryOrMetaLine(cleaned) ||
        isReceiptHeaderLineForItems(cleaned, preferredCurrency) ||
        extractTrailingItemPrice(cleaned, preferredCurrency) ||
        standalonePriceLineRegex.test(cleaned) ||
        qtyCalculationOnlyRegex.test(cleaned) ||
        qtyCalculationWithTotalRegex.test(cleaned) ||
        extractDiscountAmount(cleaned, preferredCurrency) > 0
      ) {
        return false;
      }
      const cyrCleaned = toCyrillicMatchForm(cleaned);
      const packAndMeasureRe =
        /^(?:[вВ]\s+)?(?:(?:кутия|кут\.|кут\s|опаковка|опак\.|опак\s|пакет|буркан|бутилка|бут\.|бут\s|кен|флакон|туба|тарелка|плик|торба|кашон|стик|box|pack|bottle|jar|can|tray|bag)\s*)*\d+(?:[.,]\d+)?\s*(?:гр\.?|г\.?|кг\.?|мл\.?|л\.?|см\.?|мм\.?|бр\.?|шт\.?|оп\.?|g|gr|kg|ml|l|pcs|cm|mm)(?:\s+(?:кутия|опаковка|пакет|буркан|бутилка|кен|тарелка|box|pack|bottle|can))?$/i;
      const standalonePackWordRe =
        /^(?:[вВ]\s+)?(?:кутия|опаковка|тарелка|буркан|бутилка)$/i;
      return packAndMeasureRe.test(cyrCleaned) || packAndMeasureRe.test(cleaned) || standalonePackWordRe.test(cyrCleaned);
    };

    // 0.5 Attach wrapped unpriced packaging/weight continuation line backward onto the preceding priced item
    //     e.g. "ПИЛЕШКИ ХАПКИ В СЛАД  5.60 Б" followed by unpriced "КУТИЯ 500ГР" or "250ГР"
    if (
      pendingNameBuffer.length === 0 &&
      items.length > 0 &&
      lastItemEligibleForDiscount &&
      isPurePackagingOrWeightContinuation(line)
    ) {
      let nextIdx = i + 1;
      while (
        nextIdx < lines.length &&
        (/^\d{8,14}$/.test(lines[nextIdx].trim()) || isSeparatorOrHeaderNoise(lines[nextIdx]))
      ) {
        nextIdx++;
      }
      const nextLine = nextIdx < lines.length ? lines[nextIdx] : "";
      const nextFollowsWithPriceForThisLine =
        Boolean(nextLine) &&
        (standalonePriceLineRegex.test(nextLine) || qtyCalculationWithTotalRegex.test(nextLine));
      if (!nextFollowsWithPriceForThisLine) {
        const prevItem = items[items.length - 1];
        const repairedCont = repairCyrillicWordTokens(line.replace(/[.\-_=~*:\s]+$/, "").trim(), true)
          .replace(/\s+/g, " ")
          .trim();
        const prevLetters = prevItem.name.replace(/[^а-яА-Яa-zA-Z]/g, "");
        const prevHasLower = /[а-яa-z]/.test(prevLetters.slice(1));
        const contFormatted = prevHasLower ? repairedCont.toLowerCase() : repairedCont;
        if (contFormatted && !prevItem.name.toLowerCase().endsWith(contFormatted.toLowerCase())) {
          prevItem.name = `${prevItem.name.trim()} ${contFormatted}`;
        }
        consumedLineIndices.add(i);
        continue;
      }
    }

    // 1. Two/Three-line Pattern A:
    //    Line(s) in buffer: "ПИЛЕШКО ФИЛЕ ОХЛАДЕНО" + "ТАРЕЛКА 650Г"
    //    Line i           : "2 x 2.40            €4.80" or "2 x 1.20 € = 2.40 Б"
    const qtyLineMatch = line.match(qtyCalculationWithTotalRegex);
    if (qtyLineMatch) {
      let candidateName = "";
      if (pendingNameBuffer.length > 0) {
        candidateName = flushPendingName();
      } else if (i > 0 && !consumedLineIndices.has(i - 1)) {
        const prevLine = lines[i - 1];
        if (
          /[а-яА-Яa-zA-Z]{2,}/.test(prevLine) &&
          !extractTrailingItemPrice(prevLine, preferredCurrency) &&
          !isNonItemSummaryOrMetaLine(prevLine) &&
          !isReceiptHeaderLineForItems(prevLine, preferredCurrency)
        ) {
          candidateName = prevLine;
          consumedLineIndices.add(i - 1);
        }
      }

      if (candidateName) {
        const rawQty = parseFloat(qtyLineMatch[1].replace(",", "."));
        const unitVal = parsePrice(qtyLineMatch[2]);
        const totalLinePrice = parsePrice(qtyLineMatch[3]);
        const isWeightOrVolume =
          /(?:^|[^а-яА-Яa-zA-Z])(?:кг|гр|г|л|мл|kg|g|l|ml)\.?(?=$|[^а-яА-Яa-zA-Z])/i.test(line);
        const isDiscreteCount =
          !isWeightOrVolume &&
          Number.isInteger(rawQty) &&
          rawQty >= 1 &&
          rawQty <= 999;

        const unitLabelMatch = line.match(
          /^[*#•\s]*(\d+(?:[.,]\d+)?\s*(?:кг|л|гр|мл|kg|l|g|ml))(?=$|[^а-яА-Яa-zA-Z])/i
        );

        const mathMatchesTotal =
          unitVal && totalLinePrice
            ? getQtyPriceMatchError(rawQty * unitVal, totalLinePrice) !== null
            : false;

        const displayName =
          unitLabelMatch && mathMatchesTotal
            ? `${formatReadableItemName(candidateName)} (${unitLabelMatch[1].trim()})`
            : formatReadableItemName(candidateName);

        if (
          totalLinePrice &&
          totalLinePrice > 0 &&
          displayName.length >= 2 &&
          !isStrayFiscalOrAddressName(displayName)
        ) {
          pushExtractedItem({
            name: displayName,
            price: totalLinePrice,
            quantity: isDiscreteCount && mathMatchesTotal ? rawQty : 1,
          });
          if (!mathMatchesTotal && unitVal && rawQty > 0) {
            unmatchedQtyRows.push({
              qty: rawQty,
              unitVal,
              expectedTotal: rawQty * unitVal,
              isDiscreteCount,
              unitLabel: unitLabelMatch ? unitLabelMatch[1].trim() : undefined,
              itemAnchorIdx: items.length - 1,
            });
          }
          consumedLineIndices.add(i);
          continue;
        }
      }
    }

    // 2. Standalone qty x unitPrice line ("4.000 x 0.15", "2 x 2.40", "4.000 x 0.15 Б", or unconsumed "4.000 x 0.15  0.60"):
    //    First compute expectedTotal = rawQty * unitVal, then search nearby products
    //    (previous parsed item(s) and upcoming item(s)) prioritizing exact mathematical price match
    //    over physical proximity. Never alter a product's quantity unless price matches.
    const qtyOnlyMatch = line.match(qtyCalculationOnlyRegex) || qtyLineMatch;
    if (qtyOnlyMatch) {
      const rawQty = parseFloat(qtyOnlyMatch[1].replace(",", "."));
      const unitVal = parsePrice(qtyOnlyMatch[2]);
      const isWeightOrVolume =
        /(?:^|[^а-яА-Яa-zA-Z])(?:кг|гр|г|л|мл|kg|g|l|ml)\.?(?=$|[^а-яА-Яa-zA-Z])/i.test(line);
      const isDiscreteCount =
        !isWeightOrVolume &&
        Number.isInteger(rawQty) &&
        rawQty >= 1 &&
        rawQty <= 999;

      if (unitVal && rawQty > 0) {
        const expectedTotal = rawQty * unitVal;

        // 2a. Evaluate recently preceding parsed item(s) within 1-3 positions regardless of pending buffer
        interface MatchedCandidate {
          kind: "prev" | "next";
          err: number;
          distance: number;
          prevItemIndex?: number;
          endIndex?: number;
          consumedExtraIndices?: number[];
          nextName?: string;
          nextPrice?: number;
        }
        const matchedCandidates: MatchedCandidate[] = [];

        if (items.length > 0) {
          for (let backOffset = 0; backOffset < 3 && items.length - 1 - backOffset >= 0; backOffset++) {
            const prevIdx = items.length - 1 - backOffset;
            const prevItem = items[prevIdx];
            if (prevItem.quantity === 1) {
              const prevCheckPrice = prevItem.originalPrice ?? prevItem.price;
              const err = getQtyPriceMatchError(expectedTotal, prevCheckPrice);
              if (err !== null) {
                matchedCandidates.push({
                  kind: "prev",
                  err,
                  distance: backOffset + 1,
                  prevItemIndex: prevIdx,
                });
              }
            }
          }
        }

        // 2b. Evaluate upcoming product(s) in lookahead lines (supports wrapped 2/3-line names & skipped promo headers)
        interface NextQtyCandidate {
          endIndex: number;
          consumedExtraIndices: number[];
          name: string;
          price: number;
          err: number | null;
        }
        const upcomingCandidates: NextQtyCandidate[] = [];
        let bufferedPrefixText = pendingNameBuffer.map((b) => b.text).join(" ").trim();
        let lookaheadIdx = i + 1;
        const maxLookahead = Math.min(lines.length, i + 10);

        while (lookaheadIdx < maxLookahead && upcomingCandidates.length < 3) {
          const candidateLine = lines[lookaheadIdx];
          if (
            /^\d{8,14}$/.test(candidateLine.trim()) ||
            isSeparatorOrHeaderNoise(candidateLine) ||
            extractPromoHeaderLabel(candidateLine)
          ) {
            lookaheadIdx++;
            continue;
          }
          if (
            isTotalsOrPaymentBoundaryLine(candidateLine) ||
            isNonItemSummaryOrMetaLine(candidateLine) ||
            extractDiscountAmount(candidateLine, preferredCurrency) > 0 ||
            qtyCalculationOnlyRegex.test(candidateLine) ||
            qtyCalculationWithTotalRegex.test(candidateLine)
          ) {
            break;
          }

          const nextPriceInfo = extractTrailingItemPrice(candidateLine, preferredCurrency);
          if (nextPriceInfo) {
            const nextHasOwnName = /[а-яА-Яa-zA-Z]{2,}/.test(nextPriceInfo.cleanPrefix);
            const includeBufferedPrefix =
              Boolean(bufferedPrefixText) && (!nextHasOwnName || upcomingCandidates.length === 0);
            const rawName = (
              includeBufferedPrefix
                ? `${bufferedPrefixText} ${nextPriceInfo.cleanPrefix}`
                : nextPriceInfo.cleanPrefix
            )
              .replace(/[.\-_=~*:\s]+$/, "")
              .trim();
            const name = formatReadableItemName(rawName);
            bufferedPrefixText = "";
            if (
              nextPriceInfo.price > 0 &&
              nextPriceInfo.price < 50000 &&
              name.length >= 2 &&
              /[а-яА-Яa-zA-Z]{2,}/.test(name) &&
              !isStrayFiscalOrAddressName(name)
            ) {
              upcomingCandidates.push({
                endIndex: lookaheadIdx,
                consumedExtraIndices: [],
                name,
                price: nextPriceInfo.price,
                err: getQtyPriceMatchError(expectedTotal, nextPriceInfo.price),
              });
            }
            lookaheadIdx++;
            continue;
          }

          // Handle 2-line (or 3-line) wrapped product name + price below standalone qty line
          if (
            /[а-яА-Яa-zA-Z]{2,}/.test(candidateLine) &&
            !isReceiptHeaderLineForItems(candidateLine, preferredCurrency) &&
            lookaheadIdx + 1 < lines.length
          ) {
            const followingLine = lines[lookaheadIdx + 1];
            if (
              !isTotalsOrPaymentBoundaryLine(followingLine) &&
              !isNonItemSummaryOrMetaLine(followingLine) &&
              !extractPromoHeaderLabel(followingLine) &&
              !qtyCalculationOnlyRegex.test(followingLine) &&
              !qtyCalculationWithTotalRegex.test(followingLine)
            ) {
              const followTrailing = extractTrailingItemPrice(followingLine, preferredCurrency);
              const followStandalone = followingLine.match(standalonePriceLineRegex);
              const followPrice = followTrailing
                ? followTrailing.price
                : followStandalone
                ? parsePrice(followStandalone[1])
                : null;
              const followPrefix = followTrailing ? followTrailing.cleanPrefix : "";
              if (followPrice && followPrice > 0 && followPrice < 50000) {
                const leadPrefix =
                  bufferedPrefixText && upcomingCandidates.length === 0 ? `${bufferedPrefixText} ` : "";
                const rawName = `${leadPrefix}${candidateLine}${followPrefix ? " " + followPrefix : ""}`
                  .replace(/[.\-_=~*:\s]+$/, "")
                  .trim();
                const name = formatReadableItemName(rawName);
                bufferedPrefixText = "";
                if (
                  name.length >= 2 &&
                  /[а-яА-Яa-zA-Z]{2,}/.test(name) &&
                  !isStrayFiscalOrAddressName(name)
                ) {
                  upcomingCandidates.push({
                    endIndex: lookaheadIdx + 1,
                    consumedExtraIndices: [lookaheadIdx],
                    name,
                    price: followPrice,
                    err: getQtyPriceMatchError(expectedTotal, followPrice),
                  });
                }
                lookaheadIdx += 2;
                continue;
              }

              // Check 3-line wrapped product name (line1 + line2 + standalone/trailing price on line3)
              if (
                lookaheadIdx + 2 < lines.length &&
                /[а-яА-Яa-zA-Z0-9]{1,}/.test(followingLine) &&
                extractDiscountAmount(followingLine, preferredCurrency) === 0
              ) {
                const thirdLine = lines[lookaheadIdx + 2];
                if (
                  !isTotalsOrPaymentBoundaryLine(thirdLine) &&
                  !isNonItemSummaryOrMetaLine(thirdLine) &&
                  !extractPromoHeaderLabel(thirdLine)
                ) {
                  const thirdTrailing = extractTrailingItemPrice(thirdLine, preferredCurrency);
                  const thirdStandalone = thirdLine.match(standalonePriceLineRegex);
                  const thirdPrice = thirdTrailing
                    ? thirdTrailing.price
                    : thirdStandalone
                    ? parsePrice(thirdStandalone[1])
                    : null;
                  const thirdPrefix = thirdTrailing ? thirdTrailing.cleanPrefix : "";
                  if (thirdPrice && thirdPrice > 0 && thirdPrice < 50000) {
                    const leadPrefix =
                      bufferedPrefixText && upcomingCandidates.length === 0 ? `${bufferedPrefixText} ` : "";
                    const rawName = `${leadPrefix}${candidateLine} ${followingLine}${thirdPrefix ? " " + thirdPrefix : ""}`
                      .replace(/[.\-_=~*:\s]+$/, "")
                      .trim();
                    const name = formatReadableItemName(rawName);
                    bufferedPrefixText = "";
                    if (
                      name.length >= 2 &&
                      /[а-яА-Яa-zA-Z]{2,}/.test(name) &&
                      !isStrayFiscalOrAddressName(name)
                    ) {
                      upcomingCandidates.push({
                        endIndex: lookaheadIdx + 2,
                        consumedExtraIndices: [lookaheadIdx, lookaheadIdx + 1],
                        name,
                        price: thirdPrice,
                        err: getQtyPriceMatchError(expectedTotal, thirdPrice),
                      });
                    }
                    lookaheadIdx += 3;
                    continue;
                  }
                }
              }
            }
          }
          break;
        }

        // Collect all upcoming candidates whose price matches expectedTotal so exact price matches beat proximity
        for (let uIdx = 0; uIdx < upcomingCandidates.length; uIdx++) {
          const uc = upcomingCandidates[uIdx];
          if (uc.err !== null) {
            matchedCandidates.push({
              kind: "next",
              err: uc.err,
              distance: uIdx + 1,
              endIndex: uc.endIndex,
              consumedExtraIndices: uc.consumedExtraIndices,
              nextName: uc.name,
              nextPrice: uc.price,
            });
          }
        }

        // Tier 2 fallback: when exact ±0.02 finds zero matches and qty >= 2, check ±0.012/unit OCR digit drift (e.g. 4.000 x 0.16 = 0.64 vs 0.60)
        // ONLY when the candidate is strongly unambiguous (no rival nearby item within ±0.20)
        if (matchedCandidates.length === 0 && isDiscreteCount && rawQty >= 2) {
          const ocrUnitDriftTol = Math.min(0.06, rawQty * 0.012);
          const tier2: MatchedCandidate[] = [];
          if (items.length > 0) {
            for (let backOffset = 0; backOffset < 2 && items.length - 1 - backOffset >= 0; backOffset++) {
              const prevIdx = items.length - 1 - backOffset;
              const prevItem = items[prevIdx];
              if (prevItem.quantity === 1) {
                const err = getQtyPriceMatchError(expectedTotal, prevItem.originalPrice ?? prevItem.price, ocrUnitDriftTol);
                if (err !== null) {
                  tier2.push({ kind: "prev", err, distance: backOffset + 1, prevItemIndex: prevIdx });
                }
              }
            }
          }
          for (let uIdx = 0; uIdx < Math.min(2, upcomingCandidates.length); uIdx++) {
            const uc = upcomingCandidates[uIdx];
            const err = getQtyPriceMatchError(expectedTotal, uc.price, ocrUnitDriftTol);
            if (err !== null) {
              tier2.push({
                kind: "next",
                err,
                distance: uIdx + 1,
                endIndex: uc.endIndex,
                consumedExtraIndices: uc.consumedExtraIndices,
                nextName: uc.name,
                nextPrice: uc.price,
              });
            }
          }
          if (tier2.length === 1) {
            matchedCandidates.push(tier2[0]);
          }
        }

        // Rank matched candidates: smallest price error ALWAYS beats physical proximity
        matchedCandidates.sort((a, b) => {
          const errDiff = a.err - b.err;
          if (Math.abs(errDiff) > 0.005) return errDiff;
          if (a.distance !== b.distance) return a.distance - b.distance;
          // Tie at equal distance & equal price error: check if immediate next item has its own trailing qty row
          if (a.kind !== b.kind) {
            const nextCand = a.kind === "next" ? a : b;
            let probeIdx = (nextCand.endIndex ?? i + 1) + 1;
            let skippedNoise = 0;
            while (
              probeIdx < lines.length &&
              skippedNoise < 2 &&
              (/^\d{8,14}$/.test(lines[probeIdx].trim()) ||
                isSeparatorOrHeaderNoise(lines[probeIdx]) ||
                extractPromoHeaderLabel(lines[probeIdx]) !== null)
            ) {
              probeIdx++;
              skippedNoise++;
            }
            const afterNextMatch =
              probeIdx < lines.length
                ? lines[probeIdx].match(qtyCalculationOnlyRegex) || lines[probeIdx].match(qtyCalculationWithTotalRegex)
                : null;
            if (afterNextMatch && nextCand.nextPrice) {
              const afterQty = parseFloat(afterNextMatch[1].replace(",", "."));
              const afterUnit = parsePrice(afterNextMatch[2]);
              if (afterUnit && afterQty > 0 && getQtyPriceMatchError(afterQty * afterUnit, nextCand.nextPrice) !== null) {
                return a.kind === "prev" ? -1 : 1;
              }
            }
            return a.kind === "next" ? -1 : 1;
          }
          return 0;
        });

        const winner = matchedCandidates[0];
        if (winner && winner.kind === "next" && winner.endIndex !== undefined && winner.nextName && winner.nextPrice !== undefined) {
          const unitLabelMatch = isWeightOrVolume
            ? line.match(/^[*#•\s]*\(?(\d+(?:[.,]\d+)?\s*(?:кг|л|гр|мл|kg|l|g|ml))(?=$|[^а-яА-Яa-zA-Z])/i)
            : null;
          const unitLabel = unitLabelMatch ? unitLabelMatch[1].trim() : undefined;

          if (winner.distance === 1) {
            flushPendingName();
            let displayName = winner.nextName;
            if (unitLabel && !displayName.includes(unitLabel)) {
              displayName = `${displayName} (${unitLabel})`;
            }
            pushExtractedItem({
              name: displayName,
              price: winner.nextPrice,
              quantity: isDiscreteCount ? rawQty : 1,
            });
            consumedLineIndices.add(i);
            for (const extraIdx of winner.consumedExtraIndices || []) {
              consumedLineIndices.add(extraIdx);
            }
            consumedLineIndices.add(winner.endIndex);
            continue;
          } else {
            pendingLineQuantities.set(winner.endIndex, {
              qty: rawQty,
              expectedTotal,
              isDiscreteCount,
              unitLabel,
            });
            consumedLineIndices.add(i);
            continue;
          }
        }

        if (winner && winner.kind === "prev" && winner.prevItemIndex !== undefined) {
          const targetPrev = items[winner.prevItemIndex];
          if (isDiscreteCount && targetPrev.quantity === 1) {
            targetPrev.quantity = rawQty;
          } else if (isWeightOrVolume) {
            const unitLabelMatch = line.match(
              /^[*#•\s]*\(?(\d+(?:[.,]\d+)?\s*(?:кг|л|гр|мл|kg|l|g|ml))(?=$|[^а-яА-Яa-zA-Z])/i
            );
            if (unitLabelMatch && !targetPrev.name.includes(unitLabelMatch[1].trim())) {
              targetPrev.name = `${targetPrev.name} (${unitLabelMatch[1].trim()})`;
            }
          }
          consumedLineIndices.add(i);
          continue;
        }

        // Handle "QTY x UNIT_PRICE TOTAL" printed ABOVE an unpriced product name line
        if (qtyLineMatch && !winner && upcomingCandidates.length === 0) {
          const totalLinePrice = parsePrice(qtyLineMatch[3]);
          if (totalLinePrice && totalLinePrice > 0 && totalLinePrice < 50000) {
            let probeIdx = i + 1;
            while (
              probeIdx < lines.length &&
              (/^\d{8,14}$/.test(lines[probeIdx].trim()) ||
                isSeparatorOrHeaderNoise(lines[probeIdx]))
            ) {
              probeIdx++;
            }
            if (probeIdx < lines.length) {
              const nextNameLine = lines[probeIdx];
              const nextIsBoundary =
                isTotalsOrPaymentBoundaryLine(nextNameLine) ||
                isNonItemSummaryOrMetaLine(nextNameLine) ||
                isReceiptHeaderLineForItems(nextNameLine, preferredCurrency) ||
                extractDiscountAmount(nextNameLine, preferredCurrency) > 0 ||
                qtyCalculationOnlyRegex.test(nextNameLine) ||
                qtyCalculationWithTotalRegex.test(nextNameLine) ||
                Boolean(extractTrailingItemPrice(nextNameLine, preferredCurrency)) ||
                standalonePriceLineRegex.test(nextNameLine);

              if (!nextIsBoundary && /[а-яА-Яa-zA-Z]{2,}/.test(nextNameLine)) {
                let afterNameIdx = probeIdx + 1;
                while (
                  afterNameIdx < lines.length &&
                  (/^\d{8,14}$/.test(lines[afterNameIdx].trim()) ||
                    isSeparatorOrHeaderNoise(lines[afterNameIdx]))
                ) {
                  afterNameIdx++;
                }
                const afterHasOwnPrice =
                  afterNameIdx < lines.length &&
                  standalonePriceLineRegex.test(lines[afterNameIdx]);

                if (!afterHasOwnPrice) {
                  let combinedNameSource = nextNameLine;
                  let consumedAfterIdx: number | null = null;
                  if (
                    afterNameIdx < lines.length &&
                    isPurePackagingOrWeightContinuation(lines[afterNameIdx])
                  ) {
                    let thirdIdx = afterNameIdx + 1;
                    while (
                      thirdIdx < lines.length &&
                      (/^\d{8,14}$/.test(lines[thirdIdx].trim()) ||
                        isSeparatorOrHeaderNoise(lines[thirdIdx]))
                    ) {
                      thirdIdx++;
                    }
                    const thirdHasPriceForAfter =
                      thirdIdx < lines.length &&
                      (standalonePriceLineRegex.test(lines[thirdIdx]) ||
                        qtyCalculationWithTotalRegex.test(lines[thirdIdx]));
                    if (!thirdHasPriceForAfter) {
                      combinedNameSource = `${nextNameLine} ${lines[afterNameIdx]}`;
                      consumedAfterIdx = afterNameIdx;
                    }
                  }

                  const unitLabelMatch = isWeightOrVolume
                    ? line.match(/^[*#•\s]*\(?(\d+(?:[.,]\d+)?\s*(?:кг|л|гр|мл|kg|l|g|ml))(?=$|[^а-яА-Яa-zA-Z])/i)
                    : null;
                  const mathMatchesTotal =
                    getQtyPriceMatchError(expectedTotal, totalLinePrice) !== null;
                  const formatted = formatReadableItemName(combinedNameSource);
                  const displayName =
                    unitLabelMatch && mathMatchesTotal
                      ? `${formatted} (${unitLabelMatch[1].trim()})`
                      : formatted;
                  if (displayName.length >= 2 && !isStrayFiscalOrAddressName(displayName)) {
                    flushPendingName();
                    pushExtractedItem({
                      name: displayName,
                      price: totalLinePrice,
                      quantity: isDiscreteCount && mathMatchesTotal ? rawQty : 1,
                    });
                    consumedLineIndices.add(i);
                    consumedLineIndices.add(probeIdx);
                    if (consumedAfterIdx !== null) {
                      consumedLineIndices.add(consumedAfterIdx);
                    }
                    continue;
                  }
                }
              }
            }
          }
        }

        // Price consistency did not match nearby candidates yet -> defer to post-extraction nearby pass without misassigning
        const deferredUnitLabelMatch = isWeightOrVolume
          ? line.match(/^[*#•\s]*\(?(\d+(?:[.,]\d+)?\s*(?:кг|л|гр|мл|kg|l|g|ml))(?=$|[^а-яА-Яa-zA-Z])/i)
          : null;
        unmatchedQtyRows.push({
          qty: rawQty,
          unitVal,
          expectedTotal,
          isDiscreteCount,
          unitLabel: deferredUnitLabelMatch ? deferredUnitLabelMatch[1].trim() : undefined,
          itemAnchorIdx: items.length,
        });
        consumedLineIndices.add(i);
        continue;
      }
    }

    // 3. Standalone price line wrapped onto line below product name (e.g. "ХЛЯБ БЯЛ" \n "1.29 Б")
    const standalonePriceMatch = line.match(standalonePriceLineRegex);
    if (standalonePriceMatch && pendingNameBuffer.length > 0) {
      const price = parsePrice(standalonePriceMatch[1]);
      const rawName = flushPendingName().replace(/[.\-_=~*:\s]+$/, "").trim();
      const parsedPrefix = rawName.match(
        /^(\d+)\s*(?:(?:бр\.?|шт\.?|оп\.?|pcs)\s*(?:[xхХX]\s+|[*×]\s*)?|(?:[xхХX]\s+|[*×]\s*))(.+)$/i
      );
      let quantity = 1;
      let cleanNameSource = rawName;
      if (parsedPrefix) {
        const qVal = parseInt(parsedPrefix[1], 10);
        const restAfterQty = parsedPrefix[2].trim();
        const unitPriceHead = restAfterQty.match(/^(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d+[.,]\d{2,3})(?:\s+(.*))?$/i);
        if (unitPriceHead && price) {
          const uVal = parsePrice(unitPriceHead[1]);
          if (uVal && getQtyPriceMatchError(qVal * uVal, price) !== null) {
            quantity = qVal;
          } else if (uVal && qVal > 0) {
            unmatchedQtyRows.push({
              qty: qVal,
              unitVal: uVal,
              expectedTotal: qVal * uVal,
              isDiscreteCount: Number.isInteger(qVal) && qVal >= 1 && qVal <= 999,
              itemAnchorIdx: items.length,
            });
          }
          cleanNameSource = (unitPriceHead[2] || "").trim();
        } else {
          quantity = qVal;
          cleanNameSource = restAfterQty;
        }
      }
      const name = formatReadableItemName(cleanNameSource);
      if (
        price &&
        price > 0 &&
        price < 50000 &&
        name.length >= 2 &&
        /[а-яА-Яa-zA-Z]{2,}/.test(name) &&
        !isStrayFiscalOrAddressName(name)
      ) {
        pushExtractedItem({
          name,
          price,
          quantity: quantity >= 1 && quantity <= 999 ? quantity : 1,
        }, i);
        consumedLineIndices.add(i);
        continue;
      }
    }

    // 4. Standard single-line (or multi-line wrapped + trailing price on final line)
    // Also handles qty calculation lines ending in dual currency or unit rate when buffered name exists
    const priceInfo = extractTrailingItemPrice(line, preferredCurrency);
    const hasLetters = /[а-яА-Яa-zA-Z]{2,}/.test(line);
    const pureQtyCalcRegex = new RegExp(
      `^[*#•\\s]*\\(?\\s*(\\d+(?:[.,]\\d+)?)\\s*(бр\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|мл\\.?|шт\\.?|оп\\.?|kg|g|l|ml|pcs)?\\s*[xхХX*×@]\\s*(?:EUR|BGN|USD|GBP|[$€£])?\\s*(\\d+[.,]\\d{2,3})${unitRateSuffix}\\s*\\)?\\s*=*\\s*$`,
      "i"
    );
    const standaloneQtyCalcPrefixMatch =
      priceInfo && priceInfo.cleanPrefix.match(pureQtyCalcRegex);

    if (priceInfo && (hasLetters || pendingNameBuffer.length > 0 || Boolean(standaloneQtyCalcPrefixMatch))) {
      const parseItemFromChunk = (
        rawChunkName: string,
        linePrice: number,
        includePendingBuffer: boolean
      ): { name: string; price: number; quantity: number } | null => {
        let rawName = rawChunkName.replace(/\s*=\s*$/, "").trim();
        let quantity = 1;
        const isWeightUnit = (unit?: string) =>
          Boolean(unit && /^(?:кг|гр|г|л|мл|kg|g|l|ml)\.?$/i.test(unit.trim()));

        const pureQtyCalcMatch = rawName.match(pureQtyCalcRegex);
        if (pureQtyCalcMatch && includePendingBuffer && pendingNameBuffer.length > 0) {
          const qVal = parseFloat(pureQtyCalcMatch[1].replace(",", "."));
          const uVal = parsePrice(pureQtyCalcMatch[3]);
          const mathOk = uVal ? getQtyPriceMatchError(qVal * uVal, linePrice) !== null : false;
          if (
            mathOk &&
            !isWeightUnit(pureQtyCalcMatch[2]) &&
            Number.isInteger(qVal) &&
            qVal >= 1 &&
            qVal <= 999
          ) {
            quantity = qVal;
          } else if (!mathOk && uVal && qVal > 0 && !isWeightUnit(pureQtyCalcMatch[2])) {
            unmatchedQtyRows.push({
              qty: qVal,
              unitVal: uVal,
              expectedTotal: qVal * uVal,
              isDiscreteCount: Number.isInteger(qVal) && qVal >= 1 && qVal <= 999,
              itemAnchorIdx: items.length,
            });
          }
          rawName = flushPendingName();
        } else {
          // 4a. Inline trailing "qty x unitPrice [=]": e.g. "Coca Cola 2 x 2.40", "САЛАМИ (2 x 1.20)", "Вода 2 бр. x 1.20 €/бр"
          const inlineQtyUnitRegex = new RegExp(
            `^(.+?)\\s+\\(?\\s*(\\d+(?:[.,]\\d+)?)\\s*(бр\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|мл\\.?|шт\\.?|оп\\.?|kg|g|l|ml|pcs)?\\s*[xхХX*×@]\\s*(?:EUR|BGN|USD|GBP|[$€£])?\\s*(\\d+[.,]\\d{2,3})${unitRateSuffix}\\s*\\)?\\s*=*\\s*$`,
            "i"
          );
          const inlineQtyUnitMatch = rawName.match(inlineQtyUnitRegex);
          if (inlineQtyUnitMatch) {
            rawName = inlineQtyUnitMatch[1].trim();
            const qVal = parseFloat(inlineQtyUnitMatch[2].replace(",", "."));
            const uVal = parsePrice(inlineQtyUnitMatch[4]);
            const mathOk = uVal ? getQtyPriceMatchError(qVal * uVal, linePrice) !== null : false;
            if (
              mathOk &&
              !isWeightUnit(inlineQtyUnitMatch[3]) &&
              Number.isInteger(qVal) &&
              qVal >= 1 &&
              qVal <= 999
            ) {
              quantity = qVal;
            } else if (!mathOk && uVal && qVal > 0 && !isWeightUnit(inlineQtyUnitMatch[3])) {
              unmatchedQtyRows.push({
                qty: qVal,
                unitVal: uVal,
                expectedTotal: qVal * uVal,
                isDiscreteCount: Number.isInteger(qVal) && qVal >= 1 && qVal <= 999,
                itemAnchorIdx: items.length,
              });
            }
          } else {
            // 4b. Space-separated tabular "qty/weight  unitPrice" verified mathematically:
            //     "ВОДА ДЕВИН  2  0.75" before 1.50 OR "ДОМАТИ  0.840 кг  4.99" before 4.19
            const spaceQtyUnitMatch = rawName.match(
              /^(.+?)\s+(\d{1,3}(?:[.,]\d{1,3})?)\s*(бр\.?|кг\.?|kg)?\s+(\d{1,4}[.,]\d{2,3})$/i
            );
            if (spaceQtyUnitMatch) {
              const qRaw = parseFloat(spaceQtyUnitMatch[2].replace(",", "."));
              const unitStr = (spaceQtyUnitMatch[3] || "").toLowerCase();
              const uVal = parsePrice(spaceQtyUnitMatch[4]);
              if (qRaw > 0 && uVal && Math.abs(qRaw * uVal - linePrice) <= Math.max(0.02, linePrice * 0.015)) {
                const isWeight = unitStr.includes("кг") || unitStr.includes("kg") || !Number.isInteger(qRaw);
                if (!isWeight && Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999) {
                  quantity = qRaw;
                  rawName = spaceQtyUnitMatch[1].trim();
                } else if (isWeight) {
                  rawName = `${spaceQtyUnitMatch[1].trim()} (${spaceQtyUnitMatch[2]} кг)`;
                }
              }
            }

            // 4c. Prefix quantity: "2 x Coca Cola", "2x Coca Cola", "2 х Вода", "2 бр. x Вода", "2 * Бира"
            // Never matches indexed lines like "01 ХЛЯБ" where "Х" starts a word, and never assigns if preceded by mismatched unitPrice
            const prefixQtyMatch = rawName.match(
              /^(\d+(?:[.,]\d+)?)\s*(?:(?:бр\.?|шт\.?|оп\.?|pcs)\s*(?:[xхХX]\s+|[*×]\s*)?|(?:[xхХX]\s+|[*×]\s*))(.+)$/i
            );
            if (prefixQtyMatch) {
              const qRaw = parseFloat(prefixQtyMatch[1].replace(",", "."));
              const restAfterQty = prefixQtyMatch[2].trim();
              const unitPriceHead = restAfterQty.match(/^(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d+[.,]\d{2,3})(?:\s+(.*))?$/i);
              if (unitPriceHead) {
                const uVal = parsePrice(unitPriceHead[1]);
                if (uVal && Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999 && getQtyPriceMatchError(qRaw * uVal, linePrice) !== null) {
                  quantity = qRaw;
                } else if (uVal && qRaw > 0) {
                  unmatchedQtyRows.push({
                    qty: qRaw,
                    unitVal: uVal,
                    expectedTotal: qRaw * uVal,
                    isDiscreteCount: Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999,
                    itemAnchorIdx: items.length,
                  });
                }
                rawName = (unitPriceHead[2] || "").trim();
              } else if (Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999) {
                quantity = qRaw;
                rawName = restAfterQty;
              }
            }
          }

          if (includePendingBuffer && pendingNameBuffer.length > 0) {
            const prefix = flushPendingName();
            const bufQtyMatch = prefix.match(
              /^(\d+(?:[.,]\d+)?)\s*(?:(?:бр\.?|шт\.?|оп\.?|pcs)\s*(?:[xхХX]\s+|[*×]\s*)?|(?:[xхХX]\s+|[*×]\s*))(.+)$/i
            );
            if (bufQtyMatch && quantity === 1) {
              const qRaw = parseFloat(bufQtyMatch[1].replace(",", "."));
              const restAfterQty = bufQtyMatch[2].trim();
              const unitPriceHead = restAfterQty.match(/^(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d+[.,]\d{2,3})(?:\s+(.*))?$/i);
              if (unitPriceHead) {
                const uVal = parsePrice(unitPriceHead[1]);
                if (uVal && Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999 && getQtyPriceMatchError(qRaw * uVal, linePrice) !== null) {
                  quantity = qRaw;
                } else if (uVal && qRaw > 0) {
                  unmatchedQtyRows.push({
                    qty: qRaw,
                    unitVal: uVal,
                    expectedTotal: qRaw * uVal,
                    isDiscreteCount: Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999,
                    itemAnchorIdx: items.length,
                  });
                }
                rawName = `${(unitPriceHead[2] || "").trim()} ${rawName}`.trim();
              } else if (Number.isInteger(qRaw) && qRaw >= 1 && qRaw <= 999) {
                quantity = qRaw;
                rawName = `${restAfterQty} ${rawName}`.trim();
              } else {
                rawName = `${prefix} ${rawName}`.trim();
              }
            } else {
              rawName = `${prefix} ${rawName}`.trim();
            }
          }
        }

        rawName = rawName.replace(/[.\-_=~*:\s]+$/, "").trim();
        const name = formatReadableItemName(rawName);

        if (
          name.length >= 2 &&
          /[а-яА-Яa-zA-Z]{2,}/.test(name) &&
          !isNonItemSummaryOrMetaLine(name) &&
          !isStrayFiscalOrAddressName(name) &&
          linePrice > 0 &&
          linePrice < 50000
        ) {
          return { name, price: linePrice, quantity };
        }
        return null;
      };

      // Check if OCR accidentally merged two items on one line (e.g. "ХЛЯБ БЯЛ 1.20 Б  МЛЯКО 2.10 Б")
      // Guard carefully against splitting Bulgarian decimal weights/fat% like "КАШК.КРАВЕ 0.40 КГ БДС 5.40 Б" or "ПР.МЛЯКО 3.60 % ВЕРЕЯ 1.59 Б"
      const earlierPriceMatch = priceInfo.cleanPrefix.match(
        /^(.+?[а-яА-Яa-zA-Z]{2,}.*?)\s+(\d{1,4}[.,]\d{2})\s*(?:€|EUR|лв\.?|BGN|[АБВГA-D68*])?\s+([а-яА-Яa-zA-Z%]{1,}.*)$/i
      );
      if (earlierPriceMatch) {
        const p1 = parsePrice(earlierPriceMatch[2]);
        const p2 = priceInfo.price;
        const looksLikeQtyOrUnit =
          /\d+\s*(?:[xхХX@]\s+\d+|[*×]\s*\d+|бр\.?|кг|л\.?|гр)/i.test(earlierPriceMatch[1]) ||
          /^(?:%|кг|гр|г|л|мл|шт|оп|бр|kg|g|l|ml|pcs)(?:$|\s|\.)/i.test(earlierPriceMatch[3].trim());
        const looksLikeDualCurrency =
          p1 && (Math.abs(p2 / p1 - 1.95583) < 0.04 || Math.abs(p1 / p2 - 1.95583) < 0.04);

        if (p1 && p1 > 0 && !looksLikeQtyOrUnit && !looksLikeDualCurrency) {
          const item1 = parseItemFromChunk(earlierPriceMatch[1], p1, true);
          const item2 = parseItemFromChunk(earlierPriceMatch[3], p2, false);
          if (item1 && item2) {
            pushExtractedItem(item1);
            pushExtractedItem(item2);
            consumedLineIndices.add(i);
            continue;
          }
        }
      }

      const parsedItem = parseItemFromChunk(priceInfo.cleanPrefix, priceInfo.price, true);
      if (parsedItem) {
        pushExtractedItem(parsedItem, i);
        consumedLineIndices.add(i);
      } else {
        pendingNameBuffer = [];
      }
      continue;
    }

    // 5. Unpriced text line -> potential multi-line wrapped product name!
    // Never buffer a standalone quantity x unitPrice calculation line into pendingNameBuffer
    const looksLikeStandaloneQtyCalc =
      qtyCalculationOnlyRegex.test(line) ||
      /^\s*[*#•]?\s*\d+(?:[.,]\d+)?\s*(?:бр\.?|шт\.?|оп\.?|pcs|кг\.?|kg)?\s*[xхХX*×@]\s*(?:EUR|BGN|USD|GBP|[$€£])?\s*\d+[.,]\d{2,3}/i.test(line);
    const hasUnitOrSuffixContinuation =
      pendingNameBuffer.length > 0 &&
      /\d+\s*[а-яА-Яa-zA-Z]\.?$/i.test(line.replace(/\s+/g, " ").trim());

    if (
      (hasLetters || hasUnitOrSuffixContinuation) &&
      !looksLikeStandaloneQtyCalc &&
      !isReceiptHeaderLineForItems(line, preferredCurrency) &&
      (seenItemsStart || !KNOWN_BG_MERCHANTS.some((m) => m.patterns.some((p) => p.test(line))))
    ) {
      pendingNameBuffer.push({ index: i, text: line });
      // Cap wrapped product name buffer (3 lines once inside items block, 2 before) so multi-line descriptions stay intact
      const maxBufLines = seenItemsStart ? 3 : 2;
      if (pendingNameBuffer.length > maxBufLines) {
        pendingNameBuffer.shift();
      }
    } else if (!looksLikeStandaloneQtyCalc) {
      pendingNameBuffer = [];
    }
  }

  // Post-extraction safety pass for any deferred standalone qty x unitPrice rows:
  // searches nearby items (within +-4 positions) and assigns ONLY when qty * unitPrice matches item total.
  if (unmatchedQtyRows.length > 0 && items.length > 0) {
    const claimedItemIndices = new Set<number>();
    for (const row of unmatchedQtyRows) {
      const candidates: Array<{ idx: number; err: number; dist: number }> = [];
      for (let idx = 0; idx < items.length; idx++) {
        if (claimedItemIndices.has(idx)) continue;
        const dist = Math.abs(idx - row.itemAnchorIdx);
        if (dist > 4) continue;
        const it = items[idx];
        if (row.isDiscreteCount && it.quantity !== 1) continue;
        const origErr = getQtyPriceMatchError(row.expectedTotal, it.originalPrice ?? it.price);
        const finalErr =
          origErr === null && it.originalPrice !== undefined
            ? getQtyPriceMatchError(row.expectedTotal, it.price)
            : null;
        const err = origErr !== null ? origErr : finalErr !== null ? finalErr + 0.006 : null;
        if (err !== null) {
          candidates.push({ idx, err, dist });
        }
      }
      if (candidates.length === 0 && row.isDiscreteCount && row.qty >= 2) {
        const ocrUnitDriftTol = Math.min(0.06, row.qty * 0.012);
        const tier2: Array<{ idx: number; err: number; dist: number }> = [];
        for (let idx = 0; idx < items.length; idx++) {
          if (claimedItemIndices.has(idx)) continue;
          const dist = Math.abs(idx - row.itemAnchorIdx);
          if (dist > 2) continue;
          const it = items[idx];
          if (it.quantity !== 1) continue;
          const err = getQtyPriceMatchError(row.expectedTotal, it.originalPrice ?? it.price, ocrUnitDriftTol);
          if (err !== null) tier2.push({ idx, err, dist });
        }
        if (tier2.length === 1) candidates.push(tier2[0]);
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const errDiff = a.err - b.err;
          if (Math.abs(errDiff) > 0.005) return errDiff;
          return a.dist - b.dist;
        });
        const best = candidates[0];
        if (row.isDiscreteCount) {
          items[best.idx].quantity = row.qty;
          claimedItemIndices.add(best.idx);
        } else if (row.unitLabel && !items[best.idx].name.includes(row.unitLabel)) {
          items[best.idx].name = `${items[best.idx].name} (${row.unitLabel})`;
          claimedItemIndices.add(best.idx);
        }
      }
    }
  }

  return { items, discountTotal, unattachedDiscountTotal };
}

/**
 * Validates extracted Items Total against Receipt Total.
 * Triggers "Possible missing receipt items." whenever discrepancy is too large (>5%)
 * or detected item count is lower than receipt's printed item count with a balance difference.
 */
export function validateReceiptTotals(
  items: Array<{ name: string; price: number; finalPrice?: number; quantity?: number }>,
  receiptTotal: number,
  expectedItemsCount?: number,
  unattachedDiscountTotal: number = 0,
  currency: string = "€"
): {
  itemsTotal: number;
  receiptTotal: number;
  difference: number;
  differencePercent: number;
  isMismatch: boolean;
  warningMessage?: string;
} {
  const itemsTotal = parseFloat(
    items.reduce((sum, it) => sum + (Number(it.finalPrice ?? it.price) || 0), 0).toFixed(2)
  );
  const cleanReceiptTotal =
    receiptTotal > 0 ? parseFloat(receiptTotal.toFixed(2)) : itemsTotal;

  const rawDifference = parseFloat(
    Math.abs(cleanReceiptTotal - itemsTotal).toFixed(2)
  );
  const netAfterDiscount = parseFloat(
    Math.max(0, itemsTotal - (unattachedDiscountTotal || 0)).toFixed(2)
  );
  const netDifference = parseFloat(
    Math.abs(cleanReceiptTotal - netAfterDiscount).toFixed(2)
  );
  const effectiveDifference =
    unattachedDiscountTotal > 0 ? Math.min(rawDifference, netDifference) : rawDifference;

  const differencePercent =
    cleanReceiptTotal > 0
      ? parseFloat(((effectiveDifference / cleanReceiptTotal) * 100).toFixed(1))
      : 0;

  const hasCountMismatch =
    typeof expectedItemsCount === "number" &&
    expectedItemsCount > 0 &&
    items.length < expectedItemsCount;

  const isMismatch =
    cleanReceiptTotal > 0 &&
    ((items.length > 0 && (differencePercent > 5 || (hasCountMismatch && effectiveDifference > 0.05))) ||
      (items.length === 0 && cleanReceiptTotal > 0));

  const fmtVal = (n: number) => `${currency === "лв." || currency === "BGN" ? "€" : currency || "€"}${n.toFixed(2)}`;

  let warningMessage: string | undefined;
  if (isMismatch) {
    warningMessage =
      expectedItemsCount && hasCountMismatch
        ? `Possible missing receipt items. (Разпознати ${items.length} от ${expectedItemsCount} артикула; разлика ${fmtVal(effectiveDifference)} / ${differencePercent.toFixed(1)}%)`
        : `Possible missing receipt items. (Сумата на артикулите ${fmtVal(itemsTotal)} се различава с ${differencePercent.toFixed(1)}% от общата сума ${fmtVal(cleanReceiptTotal)})`;
  }

  return {
    itemsTotal,
    receiptTotal: cleanReceiptTotal,
    difference: effectiveDifference,
    differencePercent,
    isMismatch,
    warningMessage,
  };
}

/**
 * Formats extracted receipt items into clean multi-line notes preserving quantity and discounts:
 * Example:
 * 2 x Coca Cola - €4.80
 * 1 x Снакс с фъстъци - €2.04 (ориг. €3.06, -€1.02 Lidl Plus)
 */
export function formatReceiptNotes(
  items: Array<{
    name: string;
    price: number;
    quantity?: number;
    originalPrice?: number;
    discount?: number;
    finalPrice?: number;
    discountLabel?: string;
  }>,
  currency: string = "€"
): string {
  if (!items || items.length === 0) return "";

  const sym = currency === "лв." || currency === "BGN" ? "€" : currency || "€";
  const fmt = (val: number) =>
    val < 0 ? `-${sym}${Math.abs(val).toFixed(2)}` : `${sym}${val.toFixed(2)}`;

  return items
    .map((it) => {
      const qty = it.quantity && it.quantity >= 1 ? it.quantity : 1;
      const netPrice = it.finalPrice ?? it.price;
      const displayName =
        netPrice < 0 ? cleanReceiptDiscountLabel(it.name) : it.name;
      const base = `${qty} x ${displayName} - ${fmt(netPrice)}`;
      if (it.discount && it.discount > 0 && it.originalPrice !== undefined) {
        const cleanedLabel = it.discountLabel
          ? cleanReceiptDiscountLabel(it.discountLabel)
          : "";
        const label = cleanedLabel ? ` ${cleanedLabel}` : "";
        return `${base} (ориг. ${fmt(it.originalPrice)}, -${fmt(it.discount)}${label})`;
      }
      return base;
    })
    .join("\n");
}

export interface ReceiptLevelDiscountCandidate {
  label: string;
  amount: number;
  lineIndex: number;
  isRecapSummary: boolean;
  isExplicitNegative: boolean;
  isPostSubtotalOrTotal: boolean;
  hasExplicitEurUnit?: boolean;
  hasExplicitBgnUnit?: boolean;
}

function hasReceiptDiscountKeyword(line: string): boolean {
  const cyr = toCyrillicMatchForm(line);
  const lat = toLatinMatchForm(line);
  return (
    /(?:^|[\s#*:\-(])(?:ОТСТЪПК[АИ]?|ОТСТ\.|НАМАЛЕНИ[ЕЯ]|СПЕСТЕН[ИО]?|ПРОМО(?:ЦИЯ)?|ЛОЯЛН[АИ](?:\s+(?:ОТСТЪПК[АИ]?|КАРТ[АИ]))?|КЛУБН[АИ](?:\s+(?:ОТСТЪПК[АИ]?|КАРТ[АИ]))?|КАРТОВ[АИ]\s+ОТСТЪПК[АИ]?|БОНУС|ВАУЧЕР|КУПОН|КОРЕКЦИЯ|АКЦИЯ|LIDL\s*PLUS|КАУФЛАНД\s*КАРТ|BILLA\s*CARD|КАРТА\s*(?:КЛИЕНТ|ЛОЯЛ|БОНУС))(?=$|[\s:.,\-0-9%])/i.test(
      cyr
    ) ||
    /(?:^|[\s#*:\-(])(?:DISCOUNT|LOYALTY(?:\s+(?:DISCOUNT|CARD))?|PROMO(?:TION)?|COUPON|VOUCHER|REBATE|REDUCTION|DEDUCTION|ADJUSTMENT|SAVED|SAVINGS|CLUB\s*(?:CARD|DISCOUNT)|MEMBER\s*DISCOUNT|LIDL\s*PLUS|KAUFLAND\s*CARD|BILLA\s*CARD)(?=$|[\s:.,\-0-9%])/i.test(
      lat
    )
  );
}

function isDisqualifiedDiscountCandidateLine(line: string): boolean {
  const normLine = normalizeDiscountOcrLine(line);
  const cyr = toCyrillicMatchForm(normLine);
  const lat = toLatinMatchForm(normLine);

  const hasExplicitMinus =
    /(?:^|[\s:=($€£])-\s*(?:[$€£]\s*)?\d{1,5}[.,]\d{2}|\d{1,5}[.,]\d{2}\s*-/.test(normLine);
  const hasDiscountKw = hasReceiptDiscountKeyword(normLine);

  // Payment, change, VAT, fiscal IDs, dates, barcodes, and qty calculations are never discounts
  if (
    /(?:^|\s)(?:ДДС|ДАНЪЧНА\s*(?:ГРУПА|ОСНОВА)|ОБЛАГАЕМА|ДАНЪК|НЕТО|ГРУПА\s*[АБВГA-D]|VAT|TAX)(?:$|\s*[:=(%]|\s+\d)/i.test(
      cyr
    ) ||
    /(?:^|\s)(?:РЕСТО|ВЪРНАТИ|В\s*БРОЙ|ПЛАТЕНО|ПЛАЩАНЕ|ПОС\s*ТЕРМИНАЛ|ТЕРМИНАЛ|ОДОБРЕНИЕ|ОДОБРЕНА|CHANGE|CASH|PAID|VISA|MASTERCARD|AMEX)(?:$|\s*[:=€$£]|\s+\d)/i.test(
      cyr
    ) ||
    /(?:^|\s)(?:РЕСТО|ВЪРНАТИ|CHANGE|CASH|PAID|VISA|MASTERCARD|AMEX)(?:$|\s*[:=€$£]|\s+\d)/i.test(
      lat
    )
  ) {
    if (!(hasDiscountKw && hasExplicitMinus)) {
      return true;
    }
  }

  if (
    /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(normLine) ||
    /\d+\s*(?:[xхХX*×@])\s*\d+[.,]\d{2}/.test(normLine) ||
    /^\d{8,14}$/.test(normLine.trim()) ||
    /(?:ЕИК|БУЛСТАТ|ИН\s*ПО\s*ДДС|УНП|ФУ|ФП)\b/i.test(cyr)
  ) {
    return true;
  }

  if (
    /(?:^|\s)(?:МЕЖДИННА\s*СУМА|ОБЩА\s*СУМА|КРАЙНА\s*СУМА|СУМА\s*ЗА\s*ПЛАЩАНЕ|ОБЩО\s*ЗА\s*ПЛАЩАНЕ|ДЪЛЖИМА\s*СУМА|ЗА\s*ПЛАЩАНЕ|ОБЩО|ВСИЧКО|ТОТАЛ|СУМА|SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|TOTAL\s*DUE|AMOUNT\s*DUE|BALANCE\s*DUE|TOTAL)(?:$|\s*[:=€$£]|\s+\d)/i.test(
      cyr
    ) ||
    /(?:^|\s)(?:SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|TOTAL\s*DUE|AMOUNT\s*DUE|BALANCE\s*DUE|TOTAL)(?:$|\s*[:=€$£]|\s+\d)/i.test(
      lat
    )
  ) {
    // Allow OCR-merged lines like "МЕЖДИННА СУМА 16.77 Отстъпка 2.00% -0.24"
    if (!(hasDiscountKw && hasExplicitMinus)) {
      return true;
    }
  }

  // Regular card tender payment lines (e.g. "БАНКОВА КАРТА 16.53") without discount/minus sign
  if (
    !hasExplicitMinus &&
    !hasDiscountKw &&
    /(?:КАРТА|CARD|BGN|EUR)\b/i.test(cyr)
  ) {
    return true;
  }

  return false;
}

function formatCleanDiscountLabel(rawLine: string): string {
  const repaired = repairCyrillicWordTokens(rawLine, true)
    .replace(/[−–—\u2212\u2012]/g, "-")
    .replace(/^[•\-*#]+\s*/, "")
    .trim();

  // Strip subtotal/total prefix if OCR merged two columns (e.g. "МЕЖДИННА СУМА 16.77 Отстъпка 2.00% -0.24")
  const withoutMergedTotalPrefix = repaired.replace(
    /^.*?\b(?:МЕЖДИННА\s*СУМА|ОБЩА\s*СУМА|КРАЙНА\s*СУМА|SUB\s*TOTAL|SUBTOTAL|TOTAL)\b[^а-яА-Яa-zA-Z]*(?:\d{1,5}[.,]\d{2}\s*(?:€|EUR|лв\.?|BGN)?)?\s*/i,
    ""
  );

  // Strip monetary values & currency markers while preserving percentage modifiers like "2%" or "2.00%"
  const withoutPrices = withoutMergedTotalPrefix
    .replace(
      /(?:\(?\s*[-+]?\s*(?:[$€£]|EUR|BGN|лв\.?)?\s*[-+]?\s*\d{1,5}[.,]\d{2}(?!\s*%)\s*[-]?\s*(?:€|EUR|лв\.?|BGN|\$|£)?(?:\s*[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*\)?)\s*(?:[/|=]|или)?/gi,
      " "
    )
    .replace(/[:=*_~|()[\]]+/g, " ")
    .replace(/(\d+)\.00\s*%/g, "$1%")
    .replace(/(\d+),00\s*%/g, "$1%")
    .replace(/\s+/g, " ")
    .replace(/[-]+$/g, "")
    .trim();

  return cleanReceiptDiscountLabel(withoutPrices);
}

function parseSingleOrDualMonetaryAmount(
  line: string,
  preferredCurrency: string = "€"
): {
  amount: number;
  isExplicitNegative: boolean;
  hasExplicitEurUnit: boolean;
  hasExplicitBgnUnit: boolean;
} | null {
  const normLine = normalizeDiscountOcrLine(line);
  const noPct = normLine.replace(/\d+(?:[.,]\d+)?\s*%/g, " ").trim();
  const isExplicitNegative =
    /(?:^|[\s:=($€£])-\s*(?:[$€£]|EUR|BGN)?\s*\d{1,5}[.,]\d{2}|\d{1,5}[.,]\d{2}\s*-|\(\s*(?:EUR|BGN|[$€£])?\s*\d{1,5}[.,]\d{2}(?:\s*(?:€|EUR|лв\.?|BGN|\$|£))?\s*\)/i.test(
      noPct
    );
  const hasExplicitBgnUnit =
    /(?:лв\.?|BGN)/i.test(noPct) || /(?:ЛВ\.?|BGN)/.test(toCyrillicMatchForm(noPct));
  const hasExplicitEurUnit = /(?:€|EUR)/i.test(noPct);

  // Dual-currency pair on same line (also allows optional parentheses around either amount e.g. "-0.24 (0.47 лв.)")
  const dualMatch = noPct.match(
    /(\(?\s*-?\s*(?:EUR|BGN|[$€£])?\s*-?\s*\d{1,5}[.,]\d{2}\s*-?\s*(?:EUR|BGN|€|лв\.?)?\s*\)?)\s*(?:[/|=]|или|\s)\s*(\(?\s*-?\s*(?:EUR|BGN|[$€£])?\s*-?\s*\d{1,5}[.,]\d{2}\s*-?\s*(?:EUR|BGN|€|лв\.?)?\s*\)?)/i
  );
  if (dualMatch) {
    const pA = parsePrice(dualMatch[1].replace(/[-()]/g, ""));
    const pB = parsePrice(dualMatch[2].replace(/[-()]/g, ""));
    if (
      pA &&
      pB &&
      (Math.abs(pA / pB - 1.95583) < 0.05 || Math.abs(pB / pA - 1.95583) < 0.05)
    ) {
      if (preferredCurrency === "€") {
        if (/(?:€|EUR)/i.test(dualMatch[1]) && !/(?:€|EUR)/i.test(dualMatch[2])) {
          return {
            amount: parseFloat(pA.toFixed(2)),
            isExplicitNegative,
            hasExplicitEurUnit: true,
            hasExplicitBgnUnit: false,
          };
        }
        if (/(?:€|EUR)/i.test(dualMatch[2]) && !/(?:€|EUR)/i.test(dualMatch[1])) {
          return {
            amount: parseFloat(pB.toFixed(2)),
            isExplicitNegative,
            hasExplicitEurUnit: true,
            hasExplicitBgnUnit: false,
          };
        }
        return {
          amount: parseFloat(Math.min(pA, pB).toFixed(2)),
          isExplicitNegative,
          hasExplicitEurUnit: true,
          hasExplicitBgnUnit: false,
        };
      }
      return {
        amount: parseFloat(Math.max(pA, pB).toFixed(2)),
        isExplicitNegative,
        hasExplicitEurUnit: false,
        hasExplicitBgnUnit: true,
      };
    }
  }

  // If line has an explicit negative token (e.g. merged row "МЕЖДИННА СУМА 16.77 Отстъпка -0.24" or "-0.24 *"), prefer the negative token
  if (isExplicitNegative) {
    const explicitNegMatch =
      noPct.match(
        /(?:^|[\s:=($€£])(?:[$€£]\s*-\s*|-\s*(?:[$€£]\s*)?)(\d{1,5}[.,]\d{2})(?:\s*(€|EUR|лв\.?|BGN|\$|£))?(?=$|[\s€$£),.*_|~'"АБВГДЕабвгдеA-Z])/i
      ) ||
      noPct.match(
        /(\d{1,5}[.,]\d{2})\s*-(?:\s*(€|EUR|лв\.?|BGN|\$|£))?(?=$|[\s€$£),.*_|~'"АБВГДЕабвгдеA-Z])/i
      ) ||
      noPct.match(
        /\(\s*(?:EUR|BGN|[$€£])?\s*(\d{1,5}[.,]\d{2})\s*(€|EUR|лв\.?|BGN|\$|£)?\s*\)/i
      );
    if (explicitNegMatch) {
      let negVal = parsePrice(explicitNegMatch[1]);
      if (negVal && negVal > 0 && negVal < 50000) {
        const unitToken = explicitNegMatch[2] || "";
        const tokHasBgn = /(?:лв\.?|BGN)/i.test(unitToken) || (hasExplicitBgnUnit && !hasExplicitEurUnit);
        const tokHasEur = /(?:€|EUR)/i.test(unitToken) || hasExplicitEurUnit;
        if (preferredCurrency === "€" && tokHasBgn && !tokHasEur) {
          negVal = parseFloat((negVal / 1.95583).toFixed(2));
        }
        return {
          amount: parseFloat(negVal.toFixed(2)),
          isExplicitNegative: true,
          hasExplicitEurUnit: Boolean(tokHasEur),
          hasExplicitBgnUnit: Boolean(tokHasBgn),
        };
      }
    }
  }

  const singleMatch = noPct.match(
    /(?:[$€£]\s*-\s*|-\s*(?:[$€£]\s*)?)?(\d{1,5}[.,]\d{2})\s*(?:-)?\s*(?:€|EUR|лв\.?|BGN|\$|£)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[).*_|~'"\s]*$/i
  );
  if (!singleMatch) return null;
  let val = parsePrice(singleMatch[1]);
  if (!val || val <= 0 || val >= 50000) return null;

  if (preferredCurrency === "€" && hasExplicitBgnUnit && !hasExplicitEurUnit) {
    val = parseFloat((val / 1.95583).toFixed(2));
  }

  return {
    amount: parseFloat(val.toFixed(2)),
    isExplicitNegative,
    hasExplicitEurUnit,
    hasExplicitBgnUnit,
  };
}

/**
 * Extracts generic receipt-level discount / loyalty / promotion / negative adjustment candidates
 * across both single-line and multi-line layouts (including subtotal-to-total sections).
 */
export function extractReceiptLevelDiscountCandidates(
  rawTextOrLines: string | string[],
  preferredCurrency: string = "€"
): ReceiptLevelDiscountCandidate[] {
  const lines = Array.isArray(rawTextOrLines) ? rawTextOrLines : cleanLines(rawTextOrLines);
  const candidates: ReceiptLevelDiscountCandidate[] = [];
  let seenSubtotalOrTotal = false;

  const isStandaloneMonetaryLine = (ln: string): boolean => {
    const norm = normalizeDiscountOcrLine(ln);
    return /^\s*(?:\(?\s*)?(?:[-]\s*)?(?:EUR|BGN|[$€£])?\s*(?:[-]\s*)?\d{1,5}[.,]\d{2}\s*(?:[-])?\s*(?:€|EUR|лв\.?|BGN|\$|£)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*\)?(?:\s*(?:[/|=]|или|\s)\s*\(?\s*(?:[-]\s*)?(?:EUR|BGN|[$€£])?\s*(?:[-]\s*)?\d{1,5}[.,]\d{2}\s*(?:[-])?\s*(?:€|EUR|лв\.?|BGN|\$|£)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*\)?)?\s*[.*_|~'"\s]*$/i.test(
      norm
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cyr = toCyrillicMatchForm(line);
    const lat = toLatinMatchForm(line);

    const isSubtotalOrTotalBoundary =
      isTotalsOrPaymentBoundaryLine(line) ||
      /(?:^|\s)(?:МЕЖДИННА\s*СУМА|ОБЩА\s*СУМА|КРАЙНА\s*СУМА|ОБЩО|СУМА|SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|TOTAL)(?:$|\s*[:=€$£]|\s+\d)/i.test(
        cyr
      ) ||
      /(?:^|\s)(?:SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|TOTAL)(?:$|\s*[:=€$£]|\s+\d)/i.test(lat);

    if (isSubtotalOrTotalBoundary) {
      seenSubtotalOrTotal = true;
    }

    if (isDisqualifiedDiscountCandidateLine(line)) {
      continue;
    }

    const isKeywordLine = hasReceiptDiscountKeyword(line);
    const isRecap = isReceiptFooterDiscountSummary(line);

    // 1. Single-line discount / explicit negative adjustment (e.g. "Отстъпка 2.00% -0.24", "-0.24 €", "ОТСТЪПКА 0.24-")
    const singleAmt = extractDiscountAmount(line, preferredCurrency);
    if (singleAmt > 0 && singleAmt < 50000) {
      const parsedMeta = parseSingleOrDualMonetaryAmount(line, preferredCurrency);
      const amount = parsedMeta ? parsedMeta.amount : singleAmt;
      const normForNeg = normalizeDiscountOcrLine(line);
      const isExplicitNegative =
        parsedMeta?.isExplicitNegative ??
        /(?:^|[\s:=($€£])-\s*(?:[$€£]|EUR|BGN)?\s*\d{1,5}[.,]\d{2}|\d{1,5}[.,]\d{2}\s*-/.test(
          normForNeg
        );

      if (isKeywordLine || isExplicitNegative) {
        let resolvedLabel = formatCleanDiscountLabel(line);
        // If standalone numeric negative line has no descriptive label (e.g. "-0.24"), check 1-2 preceding non-price context lines
        if (
          resolvedLabel === "Отстъпка" &&
          !isKeywordLine &&
          isStandaloneMonetaryLine(line) &&
          i > 0
        ) {
          for (let back = 1; back <= 2 && i - back >= 0; back++) {
            const prevLn = lines[i - back];
            if (isTotalsOrPaymentBoundaryLine(prevLn) || extractTrailingItemPrice(prevLn, preferredCurrency)) {
              break;
            }
            if (isSeparatorOrHeaderNoise(prevLn) || /^\d{8,14}$/.test(prevLn.trim())) {
              continue;
            }
            if (
              hasReceiptDiscountKeyword(prevLn) ||
              /(?:КАРТА|CARD|КЛИЕНТ|PROMO|БОНУС|ОТСТ)/i.test(toCyrillicMatchForm(prevLn)) ||
              /^\d+(?:[.,]\d+)?\s*%$/.test(prevLn.trim())
            ) {
              const contextCombined =
                back === 2 && hasReceiptDiscountKeyword(lines[i - 2])
                  ? `${lines[i - 2]} ${lines[i - 1]}`
                  : prevLn;
              const prevClean = formatCleanDiscountLabel(contextCombined);
              if (prevClean !== "Отстъпка") {
                resolvedLabel = prevClean;
              }
              break;
            }
          }
        }

        candidates.push({
          label: resolvedLabel,
          amount,
          lineIndex: i,
          isRecapSummary: isRecap,
          isExplicitNegative,
          isPostSubtotalOrTotal: seenSubtotalOrTotal,
          hasExplicitEurUnit: parsedMeta?.hasExplicitEurUnit,
          hasExplicitBgnUnit: parsedMeta?.hasExplicitBgnUnit,
        });
        continue;
      }
    }

    // 2. Multi-line discount header followed by standalone monetary value within 1-3 lines
    //    (e.g. "Отстъпка 2.00%" \n "-0.24" or "Отстъпка" \n "2.00%" \n "-0.24")
    if (isKeywordLine && singleAmt === 0 && i + 1 < lines.length) {
      let pctContext = "";
      for (let ahead = 1; ahead <= 3 && i + ahead < lines.length; ahead++) {
        const nextLine = lines[i + ahead];
        if (isDisqualifiedDiscountCandidateLine(nextLine) || extractTrailingItemPrice(nextLine, preferredCurrency)) {
          break;
        }
        if (/^\d+(?:[.,]\d+)?\s*%$/.test(nextLine.trim())) {
          pctContext = nextLine.trim();
          continue;
        }
        if (isSeparatorOrHeaderNoise(nextLine)) {
          continue;
        }
        if (isStandaloneMonetaryLine(nextLine)) {
          const nextMeta = parseSingleOrDualMonetaryAmount(nextLine, preferredCurrency);
          if (nextMeta && nextMeta.amount > 0) {
            const labelSource = pctContext ? `${line} ${pctContext}` : line;
            candidates.push({
              label: formatCleanDiscountLabel(labelSource),
              amount: nextMeta.amount,
              lineIndex: i + ahead,
              isRecapSummary: isRecap || isReceiptFooterDiscountSummary(nextLine),
              isExplicitNegative: nextMeta.isExplicitNegative,
              isPostSubtotalOrTotal: seenSubtotalOrTotal,
              hasExplicitEurUnit: nextMeta.hasExplicitEurUnit,
              hasExplicitBgnUnit: nextMeta.hasExplicitBgnUnit,
            });
            i = i + ahead;
            break;
          }
        }
        if (hasReceiptDiscountKeyword(nextLine)) {
          break;
        }
      }
    }
  }

  return candidates;
}

/**
 * Reconciles items total against receipt total by automatically appending generic receipt-level
 * negative discount items ONLY when:
 * 1) Items Total exceeds Receipt Total (> 0.01 difference),
 * 2) Extracted discount/loyalty/promo/negative adjustment row(s) match the remaining difference,
 * 3) Not already applied as per-item discounts or negative adjustment entries.
 */
export function reconcileReceiptLevelDiscounts<
  T extends {
    name: string;
    price: number;
    quantity?: number;
    originalPrice?: number;
    discount?: number;
    finalPrice?: number;
    discountLabel?: string;
  }
>(
  items: T[],
  receiptTotal: number,
  rawText: string,
  currency: string = "€"
): {
  items: T[];
  addedDiscounts: Array<{ name: string; amount: number }>;
  totalAddedDiscount: number;
} {
  if (
    !items ||
    items.length === 0 ||
    !Number.isFinite(receiptTotal) ||
    receiptTotal <= 0 ||
    !rawText ||
    !rawText.trim()
  ) {
    return { items, addedDiscounts: [], totalAddedDiscount: 0 };
  }

  const itemsTotal = parseFloat(
    items.reduce((sum, it) => sum + (Number(it.finalPrice ?? it.price) || 0), 0).toFixed(2)
  );
  const diff = parseFloat((itemsTotal - receiptTotal).toFixed(2));
  if (diff <= 0.015) {
    return { items, addedDiscounts: [], totalAddedDiscount: 0 };
  }

  const rawCandidates = extractReceiptLevelDiscountCandidates(rawText, currency);
  if (rawCandidates.length === 0) {
    return { items, addedDiscounts: [], totalAddedDiscount: 0 };
  }

  // Exclude candidates that already correspond to attached per-item discounts or existing negative items
  const attachedPool = items
    .map((it) => parseFloat((it.discount || 0).toFixed(2)))
    .filter((d) => d > 0);
  const totalAttachedAlready = parseFloat(
    attachedPool.reduce((s, v) => s + v, 0).toFixed(2)
  );
  const existingNegPool = items
    .filter((it) => Number(it.finalPrice ?? it.price) < 0)
    .map((it) => parseFloat(Math.abs(Number(it.finalPrice ?? it.price)).toFixed(2)));

  const remainingCandidates: ReceiptLevelDiscountCandidate[] = [];
  for (const cand of rawCandidates) {
    const existingNegIdx = existingNegPool.findIndex((v) => Math.abs(v - cand.amount) <= 0.01);
    if (existingNegIdx !== -1) {
      existingNegPool.splice(existingNegIdx, 1);
      continue;
    }
    if (!cand.isPostSubtotalOrTotal) {
      const attachedIdx = attachedPool.findIndex((v) => Math.abs(v - cand.amount) <= 0.01);
      if (attachedIdx !== -1) {
        attachedPool.splice(attachedIdx, 1);
        continue;
      }
    }
    remainingCandidates.push(cand);
  }

  if (remainingCandidates.length === 0) {
    return { items, addedDiscounts: [], totalAddedDiscount: 0 };
  }

  const nonRecap = remainingCandidates.filter((c) => !c.isRecapSummary);
  const recapOnly = remainingCandidates.filter(
    (c) =>
      c.isRecapSummary &&
      !(totalAttachedAlready > 0 && Math.abs(c.amount - totalAttachedAlready) <= 0.03)
  );

  let matched: Array<{ cand: ReceiptLevelDiscountCandidate; resolvedAmount: number }> = [];

  // 1. Single explicit non-recap discount matching (itemsTotal - receiptTotal) within ±0.03
  const singleMatches = nonRecap
    .map((c) => ({ cand: c, err: Math.abs(c.amount - diff), resolvedAmount: c.amount }))
    .filter((m) => m.err <= 0.03)
    .sort((a, b) => {
      if (Math.abs(a.err - b.err) > 0.005) return a.err - b.err;
      if (a.cand.isExplicitNegative !== b.cand.isExplicitNegative) {
        return a.cand.isExplicitNegative ? -1 : 1;
      }
      const aSpecific = a.cand.label !== "Отстъпка" ? 1 : 0;
      const bSpecific = b.cand.label !== "Отстъпка" ? 1 : 0;
      if (aSpecific !== bSpecific) return bSpecific - aSpecific;
      if (a.cand.isPostSubtotalOrTotal !== b.cand.isPostSubtotalOrTotal) {
        return a.cand.isPostSubtotalOrTotal ? -1 : 1;
      }
      return b.cand.lineIndex - a.cand.lineIndex;
    });

  if (singleMatches.length > 0) {
    matched = [{ cand: singleMatches[0].cand, resolvedAmount: singleMatches[0].resolvedAmount }];
  } else if (nonRecap.length >= 2) {
    // 2. Multiple receipt-level non-recap discounts (e.g. loyalty % + coupon) whose sum matches diff
    const capped = nonRecap.slice(0, 6);
    const totalNonRecap = parseFloat(capped.reduce((s, c) => s + c.amount, 0).toFixed(2));
    if (Math.abs(totalNonRecap - diff) <= 0.03 * capped.length) {
      matched = capped.map((c) => ({ cand: c, resolvedAmount: c.amount }));
    } else {
      for (let a = 0; a < capped.length && matched.length === 0; a++) {
        for (let b = a + 1; b < capped.length; b++) {
          if (Math.abs(capped[a].amount + capped[b].amount - diff) <= 0.03) {
            matched = [
              { cand: capped[a], resolvedAmount: capped[a].amount },
              { cand: capped[b], resolvedAmount: capped[b].amount },
            ];
            break;
          }
        }
      }
    }
  }

  // 2b. Secondary BGN-to-EUR reconciliation if OCR clipped "лв." / "BGN" off a dual-currency negative discount line
  if (matched.length === 0 && currency === "€") {
    const bgnConvertedMatches = nonRecap
      .filter((c) => !c.hasExplicitEurUnit && c.amount > diff * 1.5)
      .map((c) => {
        const eurAmt = parseFloat((c.amount / 1.95583).toFixed(2));
        return { cand: c, err: Math.abs(eurAmt - diff), resolvedAmount: eurAmt };
      })
      .filter((m) => m.err <= 0.03)
      .sort((a, b) => a.err - b.err);

    if (bgnConvertedMatches.length > 0) {
      matched = [
        {
          cand: bgnConvertedMatches[0].cand,
          resolvedAmount: bgnConvertedMatches[0].resolvedAmount,
        },
      ];
    }
  }

  // 3. Fallback: receipt only shows a recap/total-discount line matching the remaining diff
  if (matched.length === 0 && recapOnly.length > 0) {
    const recapMatch = recapOnly.find((c) => Math.abs(c.amount - diff) <= 0.03);
    if (recapMatch) {
      matched = [{ cand: recapMatch, resolvedAmount: recapMatch.amount }];
    }
  }

  if (matched.length === 0) {
    return { items, addedDiscounts: [], totalAddedDiscount: 0 };
  }

  const nextItems = [...items];
  const addedDiscounts: Array<{ name: string; amount: number }> = [];
  let totalAddedDiscount = 0;

  for (const m of matched) {
    const cleanVal = parseFloat(m.resolvedAmount.toFixed(2));
    const label = m.cand.label || "Отстъпка";
    nextItems.push({
      name: label,
      quantity: 1,
      price: parseFloat((-cleanVal).toFixed(2)),
    } as T);
    addedDiscounts.push({ name: label, amount: cleanVal });
    totalAddedDiscount = parseFloat((totalAddedDiscount + cleanVal).toFixed(2));
  }

  return {
    items: nextItems,
    addedDiscounts,
    totalAddedDiscount,
  };
}

/**
 * Known Bulgarian cities/towns for pairing standalone city lines (e.g. "Пловдив")
 * with adjacent street lines (e.g. "ул. Перущица 8") and validating city-only candidates.
 */
const KNOWN_BG_CITIES = new Set<string>([
  "софия", "sofia",
  "пловдив", "plovdiv",
  "варна", "varna",
  "бургас", "burgas", "bourgas",
  "русе", "ruse", "rousse",
  "стара загора", "stara zagora",
  "плевен", "pleven",
  "сливен", "sliven",
  "добрич", "dobrich",
  "шумен", "shumen",
  "перник", "pernik",
  "хасково", "haskovo",
  "ямбол", "yambol",
  "пазарджик", "pazardzhik",
  "благоевград", "blagoevgrad",
  "велико търново", "veliko tarnovo",
  "враца", "vratsa",
  "габрово", "gabrovo",
  "асеновград", "asenovgrad",
  "видин", "vidin",
  "казанлък", "kazanlak",
  "кюстендил", "kyustendil",
  "кърджали", "kardzhali",
  "монтана", "montana",
  "димитровград", "dimitrovgrad",
  "търговище", "targovishte",
  "ловеч", "lovech",
  "силистра", "silistra",
  "дупница", "dupnitsa",
  "свищов", "svishtov",
  "разград", "razgrad",
  "горна оряховица", "gorna oryahovitsa",
  "петрич", "petrich",
  "смолян", "smolyan",
  "сандански", "sandanski",
  "самоков", "samokov",
  "севлиево", "sevlievo",
  "лом", "lom",
  "карлово", "karlovo",
  "велинград", "velingrad",
  "нова загора", "nova zagora",
  "троян", "troyan",
  "айтос", "aytos",
  "ботевград", "botevgrad",
  "гоце делчев", "gotse delchev",
  "пещера", "peshtera",
  "харманли", "harmanli",
  "карнобат", "karnobat",
  "свиленград", "svilengrad",
  "панагюрище", "panagyurishte",
  "чирпан", "chirpan",
  "попово", "popovo",
  "раковски", "rakovski",
  "първомай", "parvomay",
  "несебър", "nesebar", "nessebar",
  "поморие", "pomorie",
  "созопол", "sozopol",
  "банско", "bansko",
  "козлодуй", "kozloduy",
  "радомир", "radomir",
  "балчик", "balchik",
  "каварна", "kavarna",
  "бяла слатина", "byala slatina",
  "червен бряг", "cherven bryag",
  "ихтиман", "ihtiman",
  "стамболийски", "stamboliyski",
  "костенец", "kostenets",
  "своге", "svoge",
  "елин пелин", "elin pelin",
  "костинброд", "kostinbrod",
  "божурище", "bozhurishte",
  "равно поле", "ravno pole",
  "слънчев бряг", "sunny beach",
  "златни пясъци", "golden sands",
]);

const ADDRESS_PREFIX_LOWER_MAP: Record<string, string> = {
  "гр.": "гр.",
  "гр": "гр.",
  "с.": "с.",
  "ул.": "ул.",
  "ул": "ул.",
  "бул.": "бул.",
  "бул": "бул.",
  "ж.к.": "ж.к.",
  "ж.к": "ж.к.",
  "жк.": "ж.к.",
  "жк": "ж.к.",
  "кв.": "кв.",
  "кв": "кв.",
  "пл.": "пл.",
  "пл": "пл.",
  "бл.": "бл.",
  "бл": "бл.",
  "вх.": "вх.",
  "вх": "вх.",
  "ет.": "ет.",
  "ет": "ет.",
  "ап.": "ап.",
  "ап": "ап.",
  "обл.": "обл.",
  "обл": "обл.",
  "общ.": "общ.",
  "общ": "общ.",
  "п.к.": "п.к.",
  "п.к": "п.к.",
  "шосе": "шосе",
  "местност": "местност",
};

const ADDRESS_LOWER_PREPOSITIONS = new Set([
  "и", "в", "на", "от", "до", "за", "по", "с", "при", "над", "под", "край",
]);

function normalizeAddressOcrPrefixes(raw: string): string {
  const preNormalized = /[а-яА-Я]/.test(raw)
    ? raw
        .replace(
          /(^|[\s,(])(?:N[°o.]?|No\.?)\s*(?=\d{1,4}\s*[а-яА-Яa-zA-Z]?(?:\s|$|[,;.)]))/gi,
          "$1№"
        )
        .replace(/№\s*(\d{1,4})\s+([а-яА-Яa-zA-Z])(?=$|[\s,;.)])/g, "№$1$2")
    : raw;
  const repaired = repairCyrillicWordTokens(preNormalized, /[а-яА-Я]/.test(preNormalized));
  const cyrSuffixRepaired = /[а-яА-Я]/.test(repaired)
    ? repaired.replace(/№(\d{1,4})([ABCEKMOPTXabcekmoptx])(?=$|[\s,;.)])/g, (_, num, ch) => {
        const suffixMap: Record<string, string> = {
          A: "А",
          a: "а",
          B: "В",
          b: "в",
          C: "С",
          c: "с",
          E: "Е",
          e: "е",
          K: "К",
          k: "к",
          M: "М",
          m: "м",
          O: "О",
          o: "о",
          P: "Р",
          p: "р",
          T: "Т",
          t: "т",
          X: "Х",
          x: "х",
        };
        return `№${num}${suffixMap[ch] || ch}`;
      })
    : repaired;
  const out = cyrSuffixRepaired
    .replace(/[#*_~|]+/g, " ")
    .replace(/\s+/g, " ")
    // Fix common Tesseract OCR mistakes in Bulgarian address prefixes (strictly guarded against random Latin noise)
    .replace(
      /(^|[\s,;:(])(?<!\d\s*)(?<!\d)гр(?:\s*[.,]\s*|\s+)(?=[А-Яа-яA-Za-z]{3,})/gi,
      "$1гр. "
    )
    .replace(
      /(^|[\s,;:(])(?<!\d\s*)(?<!\d)[гrт][рp](?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{3,})/gi,
      "$1гр. "
    )
    .replace(
      /(^|[\s,;:(])ул(?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{2,}|\d)/gi,
      "$1ул. "
    )
    .replace(
      /(^|[\s,;:(])[уy][лnп](?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{2,})/gi,
      "$1ул. "
    )
    .replace(
      /(^|[\s,;:(])бул(?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{2,}|\d)/gi,
      "$1бул. "
    )
    .replace(
      /(^|[\s,;:(])[б6][уy]л(?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{2,})/gi,
      "$1бул. "
    )
    .replace(
      /(^|[\s,;:(])ж\s*[.,]?\s*к(?:\s*[.,]\s*|\s+)(?=[А-Яа-я]{2,}|\d)/gi,
      "$1ж.к. "
    )
    .replace(/(^|[\s,;:(])кв\s*[.,]\s*(?=[А-Яа-яA-Za-z0-9]{2,})/gi, "$1кв. ")
    .replace(/(^|[\s,;:(])пл\s*[.,]\s*(?=[А-Яа-яA-Za-z0-9]{2,})/gi, "$1пл. ")
    .replace(/(^|[\s,;:(])бл\s*[.,]\s*(?=\d)/gi, "$1бл. ")
    .replace(/(^|[\s,;:(])с\s*[.,]\s*(?=[А-Яа-я]{3,})/gi, "$1с. ");

  return out.replace(/\s+/g, " ").trim();
}

const ADDRESS_INDICATOR_TOKENS = new Set([
  "гр.", "гр", "с.", "ул.", "ул", "улица", "бул.", "бул", "булевард",
  "ж.к.", "ж.к", "жк.", "жк", "кв.", "кв", "квартал", "пл.", "пл", "площад",
  "бл.", "бл", "блок", "вх.", "вх", "ет.", "ет", "ап.", "ап",
  "обл.", "обл", "общ.", "общ", "п.к.", "п.к", "шосе", "местност", "алея",
  "номер", "str.", "str", "st.", "st", "street", "blvd.", "blvd", "boulevard",
  "ave.", "ave", "avenue", "rd.", "rd", "road", "sq.", "lane", "dr.",
]);

const ADDRESS_ROMAN_NUMERALS = new Set([
  "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x",
]);

const ADDRESS_ALLOWED_SHORT_WORDS = new Set([
  "и", "в", "на", "от", "до", "за", "по", "с", "при", "над", "под", "край", "к", "у",
  "св", "пл", "тц", "бц", "дг", "оу", "су",
]);

/**
 * Checks that an address candidate contains at least one genuine Bulgarian/English address indicator
 * (e.g. гр., с., ул., бул., ж.к., кв., пл., шосе, местност, бл. <N>, номер <N>, №<N>, or English street keywords).
 */
export function hasValidAddressIndicator(text: string): boolean {
  const trimmed = (text || "").replace(/\s+/g, " ").trim();
  if (!trimmed) return false;
  // Reject product weights like "400 гр." / "500 г"
  if (/\d+(?:[.,]\d+)?\s*(?:гр|г|кг|мл|л)\.?(?:\s|$)/i.test(trimmed)) {
    return false;
  }

  // Settlement prefix must be followed by an actual >=3-letter settlement name (not digits or 1-2 char scrap)
  if (/(?:^|[\s,;:(])(?:гр\.|с\.)\s*["„“«»']?\s*(?![0-9])[А-Яа-яA-Za-z]{3,}/i.test(trimmed)) {
    return true;
  }
  // Street / boulevard / quarter / square / area prefix followed by >=2 letters or digit (supports quoted names like бул. "Кукленско шосе" 8Б)
  if (
    /(?:^|[\s,;:(])(?:ул\.|улица|бул\.|булевард|ж\.к\.|жк\.|кв\.|квартал|пл\.|площад|шосе|местност|алея)\s*["„“«»']?\s*(?=[А-Яа-яA-Za-z0-9]{2,}|\d)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (
    /(?:^|[\s,;:(])(?:ул|бул)\s+["„“«»']?\s*(?=[А-Яа-яA-Za-z]{3,}|\d)/i.test(trimmed)
  ) {
    return true;
  }
  // Block / street number indicators must attach to digits (so standalone "No" never passes as "номер")
  if (
    /(?:^|[\s,;:(])(?:бл\.|блок)\s*\d+/i.test(trimmed) ||
    /(?:^|[\s,;:(])(?:номер\s+\d+|№\s*\d+|N[°o.]\s*\d+)/i.test(trimmed)
  ) {
    return true;
  }
  // English street keywords / suffixes
  if (
    /\b\d{1,5}[a-zA-Z]?\s+[A-Za-z][A-Za-z\s.'-]{2,}\s+(?:St\.?|Str\.?|Street|Blvd\.?|Boulevard|Ave\.?|Avenue|Rd\.?|Road|Sq\.?|Lane|Dr\.?)\b/i.test(
      trimmed
    ) ||
    /(?:^|[\s,;:(])(?:str\.|blvd\.|boulevard|street|avenue|ave\.|road|rd\.)(?=\s|$|,)/i.test(
      trimmed
    ) ||
    /(?:^|[\s,;:(])st\.\s+[A-Za-z][A-Za-z\s.'-]{2,}\s+\d+[A-Za-z]?(?=\s|$|,)/i.test(
      trimmed
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Detects OCR garbage, random short-token soup, mixed-script corruption,
 * duplicate address prefixes, and non-address metadata lines.
 */
export function isCorruptedAddressText(text: string): boolean {
  const trimmed = (text || "").replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed.length < 5) return true;

  const allLetters = trimmed.match(/[а-яА-Яa-zA-Z]/g) || [];
  if (allLetters.length < 4) return true;

  // Reject ellipsis, stray unlabelled colons, or non-address OCR noise symbols
  if (
    /\.{2,}/.test(trimmed) ||
    /[|~^<>{}\[\]=@$%*]/.test(trimmed) ||
    /(?:^|\s):(?:\s|$)/.test(trimmed) ||
    (trimmed.match(/:/g) || []).length >= 1
  ) {
    return true;
  }

  // Reject legal/HQ/fiscal lines & product weights
  const cyr = toCyrillicMatchForm(trimmed);
  if (
    /(?:^|[^А-ЯA-Z])(?:ЕООД|ООД|ЕАД|КД|СД|EOOD|OOD|EAD|GMBH|LLC|LTD)(?:$|[^А-ЯA-Z])/i.test(cyr) ||
    /(?:ЕИК|EIK|БУЛСТАТ|BULSTAT|BG\s*\d{8,11}|СЕДАЛИЩЕ|ЮРИДИЧЕСКИ\s+АДРЕС|ДАНЪЧЕН\s+АДРЕС|ФИСКАЛЕН\s+БОН|КАСОВА\s+БЕЛЕЖКА)/i.test(
      cyr
    ) ||
    /\d+(?:[.,]\d+)?\s*(?:гр|г|кг|мл|л)\.?(?:\s|$)/i.test(trimmed)
  ) {
    return true;
  }

  // Reject repeated/duplicate identical address prefixes in the same string (e.g. "ж.к. ... ж.к.")
  const prefixCounts = new Map<string, number>();
  const prefixMatches =
    trimmed.match(
      /(?:^|[\s,;:(])(гр\.|с\.|ул\.|бул\.|ж\.к\.|жк\.|кв\.|пл\.)(?=\s|$)/gi
    ) || [];
  for (const rawPref of prefixMatches) {
    const key = rawPref
      .replace(/^[\s,;:(]+/, "")
      .toLowerCase()
      .replace("жк.", "ж.к.");
    const next = (prefixCounts.get(key) || 0) + 1;
    prefixCounts.set(key, next);
    if (next >= 2) return true;
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  let consecutiveShort = 0;
  let maxConsecutiveShort = 0;
  let consecutiveAnyShort = 0;
  let maxConsecutiveAnyShort = 0;
  let shortScrapCount = 0;
  let singleLetterScrapCount = 0;
  let contentAlphaCount = 0;
  let meaningfulWordsCount = 0;
  let strongWordsCount = 0;
  let shortLatinCount = 0;
  let shortCyrCount = 0;
  let hasCyrillicWord = false;
  let hasLatinWord = false;

  for (const tok of tokens) {
    const stripped = tok.replace(/^[,;()"'„“«»]+|[,;()"'„“«»]+$/g, "");
    if (!stripped) continue;

    // Check normalized address prefix tokens
    const strippedLower = stripped.toLowerCase();
    if (
      ADDRESS_INDICATOR_TOKENS.has(strippedLower) ||
      ADDRESS_INDICATOR_TOKENS.has(`${strippedLower}.`)
    ) {
      consecutiveShort = 0;
      consecutiveAnyShort = 0;
      continue;
    }

    // Pure numbers, №33, N8А/No8А, house numbers like 8А / 115А / 115A, ordinals like 3-ти / 6-ти
    if (
      /^(?:[№#]|N[°o.]?|No\.?)\s*\d+[а-яА-Яa-zA-Z]?$/i.test(stripped) ||
      /^\d+[а-яА-Яa-zA-Z]?(?:-[а-яА-Яa-zA-Z]{1,4})?$/.test(stripped) ||
      /^(?:№|N[°o.]?|No\.?)\s*\d*$/i.test(stripped)
    ) {
      consecutiveShort = 0;
      consecutiveAnyShort = 0;
      continue;
    }

    const alphaOnly = stripped.replace(/[^а-яА-Яa-zA-Z]/g, "");
    if (!alphaOnly) {
      // Isolated punctuation token (e.g. ":", "-", "/")
      if (stripped.length <= 2) {
        consecutiveAnyShort++;
        maxConsecutiveAnyShort = Math.max(maxConsecutiveAnyShort, consecutiveAnyShort);
      }
      continue;
    }

    const hasCyr = /[а-яА-Я]/.test(alphaOnly);
    const hasLat = /[a-zA-Z]/.test(alphaOnly);
    // Reject mixed Cyrillic+Latin inside a single word
    if (hasCyr && hasLat) {
      return true;
    }

    if (hasCyr) hasCyrillicWord = true;
    if (hasLat) hasLatinWord = true;

    const alphaLower = alphaOnly.toLowerCase();
    const isDottedInitial = /^[а-яА-Яa-zA-Z]{1,2}\.$/.test(stripped);
    const isAllowedPrepositionOrRoman =
      ADDRESS_LOWER_PREPOSITIONS.has(alphaLower) ||
      ADDRESS_ALLOWED_SHORT_WORDS.has(alphaLower) ||
      ADDRESS_ROMAN_NUMERALS.has(alphaLower);

    contentAlphaCount++;

    if (alphaOnly.length <= 2) {
      if (hasLat && !ADDRESS_ROMAN_NUMERALS.has(alphaLower)) shortLatinCount++;
      if (hasCyr && !ADDRESS_LOWER_PREPOSITIONS.has(alphaLower)) shortCyrCount++;

      if (isDottedInitial || isAllowedPrepositionOrRoman) {
        consecutiveShort = 0;
        consecutiveAnyShort++;
        maxConsecutiveAnyShort = Math.max(maxConsecutiveAnyShort, consecutiveAnyShort);
      } else {
        shortScrapCount++;
        if (alphaOnly.length === 1) singleLetterScrapCount++;
        consecutiveShort++;
        consecutiveAnyShort++;
        maxConsecutiveShort = Math.max(maxConsecutiveShort, consecutiveShort);
        maxConsecutiveAnyShort = Math.max(maxConsecutiveAnyShort, consecutiveAnyShort);
      }
      continue;
    }

    // Alphabetic token of length >= 3
    consecutiveShort = 0;
    consecutiveAnyShort = 0;

    const hasVowel = /[аеиоуъюяАЕИОУЪЮЯaeiouyAEIOUY]/.test(alphaOnly);
    if (hasVowel) {
      meaningfulWordsCount++;
      if (alphaOnly.length >= 4 || KNOWN_BG_CITIES.has(alphaLower)) {
        strongWordsCount++;
      }
    }
  }

  // Reject mixed-script short-token soup (e.g. Latin 1-2 char OCR noise mixed with Cyrillic)
  if (hasCyrillicWord && shortLatinCount >= 2) return true;
  if (hasLatinWord && shortCyrCount >= 2) return true;

  // Reject sequences of meaningless short abbreviations
  if (maxConsecutiveShort >= 3 || maxConsecutiveAnyShort >= 4) return true;
  if (singleLetterScrapCount >= 3) return true;

  // Reject lines dominated by short scrap tokens
  if (
    shortScrapCount >= 3 &&
    contentAlphaCount > 0 &&
    shortScrapCount / contentAlphaCount > 0.45
  ) {
    return true;
  }

  // Require at least one coherent address name word (or valid block+number with meaningful word)
  if (meaningfulWordsCount === 0) return true;
  if (strongWordsCount === 0 && shortScrapCount >= 2) return true;

  return false;
}

/**
 * Full strict validation gate for any extracted or AI-provided receipt location address.
 * Ensures at least one valid address indicator is present and rejects OCR garbage.
 */
export function isValidReceiptAddressCandidate(text?: string | null): boolean {
  if (!text || typeof text !== "string") return false;
  const normalized = normalizeAddressOcrPrefixes(text);
  if (!hasValidAddressIndicator(normalized)) return false;
  if (isCorruptedAddressText(normalized)) return false;
  return true;
}

function formatAddressCasing(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";

  const tokens = trimmed.split(" ");
  const contentLetters: string[] = [];
  const contentUpperLetters: string[] = [];
  for (const tok of tokens) {
    const match = tok.match(/^([^а-яА-Яa-zA-Z0-9]*)(.*?)([^а-яА-Яa-zA-Z0-9]*)$/);
    const core = match ? match[2] : tok;
    const tail = match ? match[3] : "";
    const coreLower = core.toLowerCase();
    const lookupKey =
      tail.startsWith(".") && ADDRESS_PREFIX_LOWER_MAP[`${coreLower}.`]
        ? `${coreLower}.`
        : coreLower;
    if (core && ADDRESS_PREFIX_LOWER_MAP[lookupKey]) continue;
    const letters = tok.match(/[а-яА-Яa-zA-Z]/g);
    const upper = tok.match(/[А-ЯA-Z]/g);
    if (letters) contentLetters.push(...letters);
    if (upper) contentUpperLetters.push(...upper);
  }
  const isMostlyUpper =
    contentLetters.length > 0 &&
    contentUpperLetters.length / contentLetters.length >= 0.72;
  return tokens
    .map((tok, idx) => {
      const match = tok.match(/^([^а-яА-Яa-zA-Z0-9]*)(.*?)([^а-яА-Яa-zA-Z0-9]*)$/);
      if (!match) return tok;
      const [, lead, core, tail] = match;
      if (!core) return tok;
      const coreLower = core.toLowerCase();
      const lookupKey =
        tail.startsWith(".") && ADDRESS_PREFIX_LOWER_MAP[`${coreLower}.`]
          ? `${coreLower}.`
          : coreLower;

      const mappedPrefix = ADDRESS_PREFIX_LOWER_MAP[lookupKey];
      if (mappedPrefix) {
        const adjustedTail = mappedPrefix.endsWith(".")
          ? tail.replace(/^\.+/, "")
          : tail;
        return `${lead}${mappedPrefix}${adjustedTail}`;
      }

      if (!isMostlyUpper) {
        return tok;
      }

      // Preserve ordinal hyphenated tokens like "3-ТИ" -> "3-ти" or "1-ВИ" -> "1-ви"
      if (/^\d+-[А-Я]+$/i.test(core)) {
        return `${lead}${coreLower}${tail}`;
      }

      // Preserve house numbers with uppercase letter suffix like "8А" -> "8А", "44А" -> "44А"
      if (/^\d+[А-ЯA-Z]$/i.test(core)) {
        return `${lead}${core.toUpperCase()}${tail}`;
      }

      if (idx > 0 && ADDRESS_LOWER_PREPOSITIONS.has(coreLower)) {
        return `${lead}${coreLower}${tail}`;
      }

      // Capitalize hyphenated parts cleanly (e.g. "СВЕТИ-ВЛАС" -> "Свети-Влас")
      const formattedCore = core
        .split("-")
        .map((part) =>
          part.length > 0
            ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
            : part
        )
        .join("-");

      return `${lead}${formattedCore}${tail}`;
    })
    .join(" ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

const GENERIC_STORE_TYPE_ONLY_RE =
  /^(?:Супермаркет|Хипермаркет|Минимаркет|Магазин|Обект|Филиал|Клон|Аптека|Ресторант|Бензиностанция|Supermarket|Hypermarket|Minimarket|Store|Shop|Branch|Outlet)$/i;

const LEADING_STORE_TYPE_PREFIX_RE =
  /^(?:ТЪРГОВСКИ\s+ОБЕКТ|ТЪРГ\.?\s*ОБЕКТ|Т\.?\s*О\.?|СУПЕРМАРКЕТ|ХИПЕРМАРКЕТ|МИНИМАРКЕТ|МАГАЗИН|ФИЛИАЛ|ОБЕКТ|КЛОН|БЕНЗИНОСТАНЦИЯ|АПТЕКА|РЕСТОРАНТ|SUPERMARKET|HYPERMARKET|MINIMARKET|STORE|SHOP|BRANCH|OUTLET)(?:\s*(?:№|N|#)\s*\d+)?(?:\s*[:\-–]+\s*|\s+)(.+)$/i;

function formatStorePlaceName(rawLine: string): string | undefined {
  let repaired = repairCyrillicWordTokens(rawLine, /[а-яА-Я]/.test(rawLine))
    .replace(/[#*_~|]+/g, " ")
    .replace(/[„“"«»]/g, "")
    .replace(
      /^(?:ТЪРГОВСКИ\s+ОБЕКТ|ТЪРГ\.?\s*ОБЕКТ|Т\.?\s*О\.?|АДРЕС\s+НА\s+(?:ОБЕКТ(?:А)?|МАГАЗИН(?:А)?|ТЪРГОВСКИ(?:Я)?\s+ОБЕКТ)|ОБЕКТ|ОБ\.?\s*(?:№|N|#)?\s*\d+|STORE|BRANCH|SHOP|OUTLET)\s*[:\-–]+\s*/i,
      ""
    )
    .replace(
      /\s+(?:ТЕЛ\.?|PHONE|TEL|FAX|ФАКС|ЕИК|EIK|БУЛСТАТ|BULSTAT|ДДС|ЗДДС|ИН\s+ПО\s+ДДС|BG\s*\d{8,11}|ФУ|ФП|УНП|КАСА|ДАТА|DATE|WWW\.|HTTP).*$/i,
      ""
    )
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "")
    .trim();

  if (!repaired || repaired.length < 2) return undefined;

  // If line begins directly with city/street address after stripping wrapper, it's an address line, not a store name
  if (
    hasStreetIndicator(repaired) &&
    /^(?:ул\.|улица|бул\.|булевард|ж\.к\.|жк\.|кв\.|пл\.|шосе|местност|гр\.|с\.)/i.test(repaired)
  ) {
    return undefined;
  }
  if (/^(?:гр\.|с\.)\s+/i.test(repaired)) {
    return undefined;
  }

  // If a store header line accidentally merged a trailing city/street on the same line
  // (e.g. "СУПЕРМАРКЕТ ТРИУМФ, гр. Пловдив"), isolate the store portion before the address indicator.
  const embeddedAddressIdx = repaired.search(
    /[,;:\-–\s]+(?:гр\.|с\.|ул\.|улица|бул\.|булевард|ж\.к\.|жк\.|кв\.|пл\.)\s+[А-Яа-яA-Za-z0-9]/i
  );
  if (embeddedAddressIdx > 0) {
    repaired = repaired.slice(0, embeddedAddressIdx).replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "").trim();
  }

  if (!repaired || repaired.length < 2) return undefined;
  const cyr = toCyrillicMatchForm(repaired);
  if (
    /(?:^|[^А-ЯA-Z])(?:ЕООД|ООД|ЕАД|АД|ЕТ|КД|СД|EOOD|OOD|EAD|AD|KD|LTD|LLC|GMBH)(?:$|[^А-ЯA-Z])/i.test(
      cyr
    ) ||
    /(?:ЕИК|EIK|БУЛСТАТ|BULSTAT|ДДС|VAT|BG\s*\d{8,11}|ФИСКАЛЕН\s+БОН|КАСОВА\s+БЕЛЕЖКА|КАСА\s*№|КАСИЕР|РАБ\.?\s*ВРЕМЕ)/i.test(
      cyr
    ) ||
    hasStreetIndicator(repaired) ||
    /^(?:гр\.|с\.)\s+/i.test(repaired)
  ) {
    return undefined;
  }

  // Reject pure generic object numbers with no descriptive name (e.g. "ОБ. № 12", "МАГАЗИН № 5")
  const withoutGenericCode = repaired
    .replace(/^(?:ОБЕКТ|ОБ\.?|МАГАЗИН|ФИЛИАЛ|КЛОН|STORE|BRANCH|SHOP|OUTLET)\s*(?:№|N|#|:)?\s*\d+$/i, "")
    .trim();
  if (!withoutGenericCode || !/[а-яА-Яa-zA-Z]{3,}/.test(withoutGenericCode)) {
    return undefined;
  }

  // Strip leading generic store-type prefix ("СУПЕРМАРКЕТ ТРИУМФ" -> "Триумф") when a distinct brand/store name follows
  let candidate = repaired;
  for (let pass = 0; pass < 2; pass++) {
    const prefixMatch = candidate.match(LEADING_STORE_TYPE_PREFIX_RE);
    if (!prefixMatch) break;
    const remainder = prefixMatch[1].replace(/^[\s,;:\-–"„“«»]+|[\s,;:\-–"„“«»]+$/g, "").trim();
    const remainderWithoutBranchNum = remainder
      .replace(/^(?:№|N|#)?\s*\d+\s*$/i, "")
      .trim();
    if (remainderWithoutBranchNum && /[а-яА-Яa-zA-Z]{3,}/.test(remainderWithoutBranchNum)) {
      candidate = remainder;
    } else {
      break;
    }
  }

  const finalCyr = toCyrillicMatchForm(candidate);
  if (
    /(?:^|[^А-ЯA-Z])(?:ЕООД|ООД|ЕАД|АД|ЕТ|КД|СД|EOOD|OOD|EAD|AD|KD|LTD|LLC|GMBH)(?:$|[^А-ЯA-Z])/i.test(
      finalCyr
    )
  ) {
    return undefined;
  }

  return formatAddressCasing(candidate);
}

function stripAddressLineWrapper(line: string): {
  cleaned: string;
  hasExplicitAddressLabel: boolean;
  hasBranchContext: boolean;
  hasStoreEntityKeyword: boolean;
  hasHqContext: boolean;
  hasCompanyHeaderContext: boolean;
  hasTaxIdContext: boolean;
  branchCityHint?: string;
  storeDisplayName?: string;
} {
  let working = normalizeAddressOcrPrefixes(line);
  const cyr = toCyrillicMatchForm(working);
  const cyrEntityNorm = cyr.replace(/0/g, "О");
  const lat = toLatinMatchForm(working);

  const isLegalAddressLabel =
    /(?:ЮРИДИЧЕСКИ|НА\s+УПРАВЛЕНИЕ|ДАНЪЧЕН|ПО\s+РЕГИСТРАЦИЯ|СЕДАЛИЩЕ(?:\s+И\s+АДРЕС)?|HEADQUARTERS|REGISTERED\s+OFFICE)\s*(?:АДРЕС)?/i.test(
      cyr
    ) ||
    /(?:HEADQUARTERS|REGISTERED\s+OFFICE|LEGAL\s+ADDRESS)/i.test(lat);

  const hasExplicitAddressLabel =
    !isLegalAddressLabel &&
    (/(?:^|\s)(?:АДРЕС(?:\s+НА\s+(?:ОБЕКТ(?:А)?|МАГАЗИН(?:А)?|ТЪРГОВСКИ(?:Я)?\s+ОБЕКТ))?|МЕСТОНАХОЖДЕНИЕ|ADDRESS|ADDR\.?)\s*[:\-–]?/i.test(
      working
    ) ||
      /(?:^|\s)(?:АДРЕС(?:\s+НА\s+(?:ОБЕКТ(?:А)?|МАГАЗИН(?:А)?|ТЪРГОВСКИ(?:Я)?\s+ОБЕКТ))?|МЕСТОНАХОЖДЕНИЕ)\s*[:\-–]?/.test(
        cyr
      ));

  const hasLegalEntityForm =
    /(?:^|[^А-ЯA-Z])(?:ЕООД|ООД|ЕАД|АД|КД|СД|И\s+КО(?:\s+КД)?|ЕНД\s+КО(?:\s+КД)?|EOOD|OOD|EAD|AD|KD|LTD|LLC|GMBH)(?:$|[^А-ЯA-Z])/i.test(
      cyrEntityNorm
    ) ||
    /(?:^|[^A-Z])(?:EOOD|OOD|EAD|KD|LTD|LLC|GMBH|& CO)(?:$|[^A-Z])/i.test(lat);

  const hasTaxIdContext =
    /(?:ЕИК|EIK|БУЛСТАТ|BULSTAT|ИН\s*ПО\s*ДДС|ЗДДС|ДДС\s*(?:№|N)|VAT\s*(?:№|NO)|BG\s*\d{8,11})/i.test(
      cyr
    ) ||
    /(?:EIK|BULSTAT|VAT|BG\s*\d{8,11})/i.test(lat);

  const hasCompanyHeaderContext =
    isLegalAddressLabel ||
    hasLegalEntityForm ||
    /(?:СЕДАЛИЩЕ|АДРЕС\s+НА\s+УПРАВЛЕНИЕ|ЮРИДИЧЕСКИ\s+АДРЕС|ДАНЪЧЕН\s+АДРЕС|ЦЕНТРАЛЕН\s+ОФИС|ЦЕНТРАЛА|УПРАВИТЕЛ|СЪДЕБНА\s+РЕГИСТРАЦИЯ)/i.test(
      cyr
    );

  const hasHqContext = hasCompanyHeaderContext || hasTaxIdContext;

  // Detect store/branch identifier lines (e.g. "СУПЕРМАРКЕТ ТРИУМФ", "МАГАЗИН", "ОБЕКТ", "ФИЛИАЛ", "STORE", "BRANCH", "SHOP")
  const hasExplicitBranchKeyword =
    /(?:^|\s)(?:ТЪРГОВСКИ\s+ОБЕКТ|ТЪРГ\.?\s*ОБЕКТ|Т\.?\s*О\.?(?:\s*(?:№|N|#|:)?\s*\d+)?|ОБЕКТ(?:\s*(?:№|N|#|:))?|ОБ\.?\s*(?:№|N|#)?\s*\d+|МАГАЗИН(?:\s*(?:№|N|#|:)?\s*\d*)?|ФИЛИАЛ(?:\s*(?:№|N|#|:)?\s*\d+)?|КЛОН(?:\s*(?:№|N|#|:)?\s*\d+)?|СУПЕРМАРКЕТ|ХИПЕРМАРКЕТ|МИНИМАРКЕТ|БЕНЗИНОСТАНЦИЯ|АПТЕКА|РЕСТОРАНТ|МЯСТО\s+НА\s+(?:ИЗВЪРШВАНЕ|ТЪРГОВИЯ|ДЕЙНОСТ)|АДРЕС\s+НА\s+(?:ОБЕКТ(?:А)?|МАГАЗИН(?:А)?)|BRANCH|STORE|SHOP|SUPERMARKET|HYPERMARKET|MINIMARKET|OUTLET)(?:$|[\s:;,\-–№#\d"'„“«»])/i.test(
      cyr
    ) ||
    /(?:^|\s)(?:BRANCH|STORE|SHOP|SUPERMARKET|HYPERMARKET|MINIMARKET|OUTLET)(?:$|[\s:;,\-–#\d"'„“«»])/i.test(
      lat
    );

  const hasStoreEntityKeyword =
    /(?:^|\s)(?:СУПЕРМАРКЕТ|ХИПЕРМАРКЕТ|МИНИМАРКЕТ|МАГАЗИН|ФИЛИАЛ|ОБЕКТ|ТЪРГОВСКИ\s+ОБЕКТ|ТЪРГ\.?\s*ОБЕКТ|Т\.?\s*О\.?|STORE|SHOP|SUPERMARKET|HYPERMARKET|MINIMARKET|BRANCH|OUTLET)(?:$|[\s:;,\-–№#\d"'„“«»])/i.test(
      cyr
    ) ||
    /(?:^|\s)(?:STORE|SHOP|SUPERMARKET|HYPERMARKET|MINIMARKET|BRANCH|OUTLET)(?:$|[\s:;,\-–#\d"'„“«»])/i.test(
      lat
    );

  const hasStoreBrandToken =
    /(?:LIDL|ЛИДЛ|KAUFLAND|КАУФЛАНД|BILLA|БИЛЛА|FANTASTICO|ФАНТАСТИКО|METRO|МЕТРО|T[\s-]*MARKET|Т[\s-]*МАРКЕТ|ТРИУМФ|TRIUMF|CBA|ЦБА|LILLY|ЛИЛИ|SOPHARMA|СОФАРМАСИ|OMV|SHELL|ШЕЛ|LUKOIL|ЛУКОЙЛ|EKO|ЕКО|HAPPY|ХЕПИ|LEXI|ЛЕКСИ|PEPCO|ПЕПКО|JUMBO|ДЖЪМБО|PRAKTIKER|ПРАКТИКЕР|TECHNOPOLIS|ТЕХНОПОЛИС|ZORA|ЗОРА)/i.test(
      working
    ) ||
    /(?:LIDL|KAUFLAND|BILLA|FANTASTICO|METRO|T[\s-]*MARKET|TRIUMF)/i.test(lat);

  let matchedBranchCity: string | undefined;
  const wordsAndPairs = working
    .replace(/[,:;()№#"'„“«».]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const toCityTitleCase = (rawCity: string) =>
    rawCity
      .split(/\s+/)
      .map((part) =>
        part
          .split("-")
          .map((seg) => (seg ? seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase() : seg))
          .join("-")
      )
      .join(" ");

  for (let w = 0; w < wordsAndPairs.length; w++) {
    const one = wordsAndPairs[w].toLowerCase();
    if (KNOWN_BG_CITIES.has(one)) {
      matchedBranchCity = toCityTitleCase(one);
      break;
    }
    if (w + 1 < wordsAndPairs.length) {
      const two = `${one} ${wordsAndPairs[w + 1].toLowerCase()}`;
      if (KNOWN_BG_CITIES.has(two)) {
        matchedBranchCity = toCityTitleCase(two);
        break;
      }
    }
  }

  const hasBranchCodeNumber = /\b\d{1,4}\b/.test(working);
  const isStoreBrandWithBranch =
    hasStoreBrandToken &&
    !hasHqContext &&
    (hasBranchCodeNumber || Boolean(matchedBranchCity) || hasExplicitBranchKeyword);

  const hasBranchContext =
    !isLegalAddressLabel &&
    !hasHqContext &&
    (hasExplicitBranchKeyword || isStoreBrandWithBranch || hasExplicitAddressLabel);

  const storeDisplayName =
    hasBranchContext && !hasHqContext
      ? formatStorePlaceName(line)
      : undefined;

  // Strip leading object/store/address label prefixes
  working = working
    .replace(
      /^(?:ЮРИДИЧЕСКИ\s+АДРЕС|АДРЕС\s+НА\s+УПРАВЛЕНИЕ|ДАНЪЧЕН\s+АДРЕС|СЕДАЛИЩЕ(?:\s+И\s+АДРЕС)?|АДРЕС(?:\s+НА\s+(?:ОБЕКТ(?:А)?|МАГАЗИН(?:А)?|ТЪРГОВСКИ(?:Я)?\s+ОБЕКТ))?|МЕСТОНАХОЖДЕНИЕ|ADDRESS|ADDR\.?)\s*[:\-–]?\s*/i,
      ""
    )
    .replace(
      /^(?:ТЪРГОВСКИ\s+ОБЕКТ|ТЪРГ\.?\s*ОБЕКТ|Т\.?\s*О\.?\s*(?:№|N|#|:)?\s*\d*|ОБЕКТ\s*(?:№|N|#|:)?\s*\d*|ОБ\.?\s*(?:№|N|#)?\s*\d+|МАГАЗИН\s*(?:№|N|#|:)?\s*\d*|ФИЛИАЛ\s*(?:№|N|#|:)?\s*\d*|КЛОН\s*(?:№|N|#|:)?\s*\d*|БЕНЗИНОСТАНЦИЯ\s*(?:№|N|#)?\s*\d*)\s*[:\-–,]?\s*/i,
      ""
    )
    .replace(
      /^(?:СУПЕРМАРКЕТ|ХИПЕРМАРКЕТ|МИНИМАРКЕТ|SUPERMARKET|HYPERMARKET|MINIMARKET|STORE|SHOP|BRANCH|OUTLET)\s*(?:№|N|#)?\s*\d*\s*[:\-–]+\s*/i,
      ""
    )
    .replace(
      /\s+(?:ТЕЛ\.?|PHONE|TEL|FAX|ФАКС|ЕИК|EIK|БУЛСТАТ|BULSTAT|ДДС|ЗДДС|ИН\s+ПО\s+ДДС|BG\s*\d{8,11}|ФУ|ФП|УНП|КАСА|ДАТА|DATE|WWW\.|HTTP).*$/i,
      ""
    )
    .replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "")
    .trim();

  // If a store header line also holds a physical address after it (e.g. "СУПЕРМАРКЕТ ТРИУМФ: гр. Пловдив" or "СУПЕРМАРКЕТ ТРИУМФ, гр. Пловдив, ул. Лев Толстой №8А"),
  // strip the store prefix so `cleaned` becomes the clean address portion.
  if (hasBranchContext && !hasHqContext) {
    const embeddedAddrMatch = working.match(
      /^[^,:\n]{2,}?(?:[,;:\-–]+\s*|\s+)(?=(?:\d{4}[\s,]+)?(?:гр\.|с\.|ул\.|улица|бул\.|булевард|ж\.к\.|жк\.|кв\.|пл\.)\s+[А-Яа-яA-Za-z0-9])/i
    );
    if (embeddedAddrMatch && !/^(?:\d{4}[\s,]+)?(?:гр\.|с\.|ул\.|бул\.|ж\.к\.|жк\.|кв\.|пл\.)/i.test(working)) {
      working = working.slice(embeddedAddrMatch[0].length).trim();
    }
  }

  return {
    cleaned: working,
    hasExplicitAddressLabel,
    hasBranchContext,
    hasStoreEntityKeyword,
    hasHqContext,
    hasCompanyHeaderContext,
    hasTaxIdContext,
    branchCityHint: hasBranchContext ? matchedBranchCity : undefined,
    storeDisplayName,
  };
}

function isDisqualifiedAddressLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3) return true;
  if (extractTrailingItemPrice(trimmed)) return true;

  const cyr = toCyrillicMatchForm(trimmed);
  const lat = toLatinMatchForm(trimmed);

  // Reject product weights like "400 гр." / "500 г"
  if (/\d+(?:[.,]\d+)?\s*(?:гр|г|кг|мл|л)\.?(?:\s|$)/i.test(trimmed)) {
    return true;
  }

  const rejectRes: RegExp[] = [
    /\bBG\s*\d{8,11}\b/i,
    /^(?:ЕИК|EIK|БУЛСТАТ|BULSTAT|ИН\s*ПО\s*ДДС|ДДС\s*№|ДДС\s*N|VAT\s*№|VAT\s*NO|ФУ|ФП|ЗД|ДТ|УНП|НРА)\b/i,
    /(?:ФИСКАЛЕН\s*БОН|СИСТЕМЕН\s*БОН|СЛУЖЕБЕН\s*БОН|КАСОВА\s*БЕЛЕЖКА|КАСОВ\s*БОН|ФАКТУРА|ОРИГИНАЛ|ДУБЛИКАТ)/,
    /^(?:WELCOME|THANK\s*YOU|ДОБРЕ\s*ДОШЛИ|БЛАГОДАРИМ|МЕРСИ|ПРИЯТЕН\s*ДЕН)/i,
    /(?:КАСА\s*№?|КАСИЕР|ОПЕРАТОР|БОН\s*№|ЧЕК\s*№|ПОС\s*ТЕРМИНАЛ|ТЕРМИНАЛ\s*№)/,
    /^(?:TEL|PHONE|ТЕЛ|ФАКС|FAX|EMAIL|E-MAIL|WWW\.|HTTP|HTTPS|ДАТА|DATE|ЧАС|TIME)\b/i,
    /^\d{1,2}[./-]\d{1,2}[./-](?:20\d{2}|\d{2})(?:\s|$)/,
    /^\d+[\s\-/.:№#]*$/,
    /[€$£]|(?:^|\s)(?:лв\.?|BGN|EUR)(?:\s|$)/i,
  ];

  if (
    rejectRes.some((re) => re.test(trimmed)) ||
    rejectRes.some((re) => re.test(cyr)) ||
    rejectRes.some((re) => re.test(lat))
  ) {
    return true;
  }

  if (isCorruptedAddressText(trimmed)) {
    return true;
  }

  return false;
}

const STREET_INDICATOR_RE =
  /(?:^|[\s,;:(])(?:ул\.|бул\.|ж\.к\.|жк\.|кв\.|пл\.|местност|шосе|улица|булевард|квартал|площад|ул\s+|бул\s+|str\.?|st\.?|blvd\.?|boulevard|street|ave\.?|avenue|rd\.?|road|zh\.k\.?|ul\.?|bul\.?|ulitsa|bulevard|shose|shosse|chaussee)(?:[\s"„“«»']|$)/i;

function hasStreetIndicator(line: string): boolean {
  if (STREET_INDICATOR_RE.test(line)) return true;
  if (/\b(?:бл\.|блок)\s*\d+/i.test(line)) return true;
  if (
    /\b\d{1,5}[a-zA-Z]?\s+[A-Za-z][A-Za-z\s.'-]{2,}\s+(?:St\.?|Str\.?|Street|Blvd\.?|Boulevard|Ave\.?|Avenue|Rd\.?|Road|Sq\.?|Lane|Dr\.?)\b/i.test(
      line
    )
  ) {
    return true;
  }
  return false;
}

interface ParsedCityLine {
  city: string;
  isVillage: boolean;
  hasExplicitPrefix: boolean;
}

function parseStandaloneCityLine(line: string): ParsedCityLine | null {
  if (!line || hasStreetIndicator(line)) return null;
  const cleaned = line
    .replace(/^(?:България|Bulgaria)\s*,?\s*/i, "")
    .replace(/,?\s*(?:България|Bulgaria)$/i, "")
    .replace(/^[\s,;.\-–]+|[\s,;.\-–]+$/g, "")
    .trim();
  if (!cleaned || /\d{5,}/.test(cleaned)) return null;

  // Match explicit "гр. <City>" or "с. <Village>" (optional 4-digit postal code before/after)
  const explicitMatch = cleaned.match(
    /^(?:\d{4}[\s,]+)?(гр\.|с\.)\s+([А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,}(?:\s+[А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,})?)(?:[\s,]+\d{4})?$/i
  );
  if (explicitMatch) {
    const prefix = explicitMatch[1].toLowerCase();
    const rawName = explicitMatch[2].trim();
    const formattedName = formatAddressCasing(rawName);
    const isVillage = prefix === "с.";
    // Guard against random 2-letter noise or fiscal words after гр.
    const wordLower = formattedName.toLowerCase();
    if (
      /^(?:бон|ддс|еик|сума|общо|каса|тест|брой|бр)$/i.test(wordLower) ||
      formattedName.length < 3 ||
      !/[аеиоуъюяАЕИОУЪЮЯaeiouyAEIOUY]/.test(formattedName)
    ) {
      return null;
    }
    return {
      city: isVillage ? `с. ${formattedName}` : formattedName,
      isVillage,
      hasExplicitPrefix: true,
    };
  }

  // Match standalone known Bulgarian city (optionally with 4-digit postcode)
  const strippedPost = cleaned.replace(/^\d{4}\s+|\s+\d{4}$/g, "").trim();
  const formattedKnown = formatAddressCasing(strippedPost);
  if (KNOWN_BG_CITIES.has(formattedKnown.toLowerCase())) {
    return {
      city: formattedKnown,
      isVillage: false,
      hasExplicitPrefix: false,
    };
  }

  return null;
}

function splitSingleLineAddress(line: string): {
  street?: string;
  city?: ParsedCityLine;
  cityFirst?: boolean;
} | null {
  // Pattern 1: "гр. Пловдив, бул. България 123" or "гр. Пловдив бул. България 123"
  const cityFirstMatch = line.match(
    /^(?:\d{4}\s+)?(гр\.|с\.)\s+([А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,}(?:\s+[А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,})?)\s*[,;]?\s+((?:ул\.|бул\.|ж\.к\.|жк\.|кв\.|пл\.|местност|шосе|str\.?|st\.?|blvd\.?|ave\.?).+)$/i
  );
  if (cityFirstMatch) {
    const prefix = cityFirstMatch[1].toLowerCase();
    const rawCity = formatAddressCasing(cityFirstMatch[2]);
    const street = formatAddressCasing(cityFirstMatch[3]);
    const isVillage = prefix === "с.";
    return {
      street,
      city: {
        city: isVillage ? `с. ${rawCity}` : rawCity,
        isVillage,
        hasExplicitPrefix: true,
      },
      cityFirst: true,
    };
  }

  // Pattern 2: "<street>, <city>" or "<city>, <street>" (comma-separated, checking lastComma then firstComma)
  const lastComma = line.lastIndexOf(",");
  if (lastComma > 3) {
    const left = line.slice(0, lastComma).trim();
    const right = line.slice(lastComma + 1).trim();
    const parsedRightCity = parseStandaloneCityLine(right);
    if (parsedRightCity && left.length >= 3 && hasStreetIndicator(left)) {
      return {
        street: formatAddressCasing(left),
        city: parsedRightCity,
        cityFirst: false,
      };
    }
    const parsedLeftCity = parseStandaloneCityLine(left);
    if (parsedLeftCity && hasStreetIndicator(right)) {
      return {
        street: formatAddressCasing(right),
        city: parsedLeftCity,
        cityFirst: true,
      };
    }
  }

  const firstComma = line.indexOf(",");
  if (firstComma > 2 && firstComma !== lastComma) {
    const left = line.slice(0, firstComma).trim();
    const right = line.slice(firstComma + 1).trim();
    const parsedLeftCity = parseStandaloneCityLine(left);
    if (parsedLeftCity && hasStreetIndicator(right)) {
      return {
        street: formatAddressCasing(right),
        city: parsedLeftCity,
        cityFirst: true,
      };
    }
  }

  // Pattern 3: "<street> гр. <City>" (no comma)
  const trailingExplicitCity = line.match(
    /^(.{4,}?)\s+(гр\.|с\.)\s+([А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,}(?:\s+[А-Яа-яA-Za-z][А-Яа-яA-Za-z\-]{2,})?)(?:\s+\d{4})?$/i
  );
  if (trailingExplicitCity && hasStreetIndicator(trailingExplicitCity[1])) {
    const prefix = trailingExplicitCity[2].toLowerCase();
    const rawCity = formatAddressCasing(trailingExplicitCity[3]);
    const isVillage = prefix === "с.";
    return {
      street: formatAddressCasing(trailingExplicitCity[1]),
      city: {
        city: isVillage ? `с. ${rawCity}` : rawCity,
        isVillage,
        hasExplicitPrefix: true,
      },
      cityFirst: false,
    };
  }

  return null;
}

/**
 * Extracts a reliable store/branch address from receipt header lines.
 * Combines split city + street lines (e.g. "гр. Пловдив" + "бул. Източен №33" -> "гр. Пловдив, бул. Източен №33"),
 * prioritizes actual store/branch location blocks ("Store Name -> Address") over company HQ/legal entity/VAT registration addresses,
 * and rejects OCR garbage / random short-token lines or product weights ("400 гр.").
 */
export function extractReceiptAddress(
  lines: string[],
  preferredCurrency: string = "€"
): {
  address?: string;
  placeName?: string;
  tier?: number;
  matchedRule?: string;
  candidates?: ReceiptLocationCandidate[];
} {
  if (!lines || lines.length === 0) return {};

  // Determine header boundary before genuine items/totals start (never cut off on fiscal/date/phone header lines)
  let headerEnd = Math.min(lines.length, 36);
  for (let i = 2; i < Math.min(lines.length, 36); i++) {
    const line = lines[i];
    const trailingPrice = extractTrailingItemPrice(line, preferredCurrency);
    if (
      trailingPrice &&
      trailingPrice.cleanPrefix.length >= 2 &&
      /[а-яА-Яa-zA-Z]{2,}/.test(trailingPrice.cleanPrefix) &&
      !isDisqualifiedAddressLine(line) &&
      !isReceiptHeaderLineForItems(line, preferredCurrency)
    ) {
      headerEnd = i;
      break;
    }
    const cyr = toCyrillicMatchForm(line);
    if (
      /^(?:ОБЩО|ОБЩА\s+СУМА|ЗА\s+ПЛАЩАНЕ|МЕЖДИННА\s+СУМА|В\s+БРОЙ|TOTAL|SUBTOTAL)\b/.test(
        cyr
      )
    ) {
      headerEnd = i;
      break;
    }
  }

  interface LineInfo {
    index: number;
    raw: string;
    cleaned: string;
    hasExplicitAddressLabel: boolean;
    hasBranchContext: boolean;
    hasStoreEntityKeyword: boolean;
    hasHqContext: boolean;
    hasCompanyHeaderContext: boolean;
    hasTaxIdContext: boolean;
    branchCityHint?: string;
    storeDisplayName?: string;
    disqualified: boolean;
    cityOnly: ParsedCityLine | null;
    isStreet: boolean;
    singleLineSplit: { street?: string; city?: ParsedCityLine; cityFirst?: boolean } | null;
  }

  const parsedHeader: LineInfo[] = [];
  for (let i = 0; i < headerEnd; i++) {
    const raw = lines[i];
    const {
      cleaned,
      hasExplicitAddressLabel,
      hasBranchContext,
      hasStoreEntityKeyword,
      hasHqContext,
      hasCompanyHeaderContext,
      hasTaxIdContext,
      branchCityHint,
      storeDisplayName,
    } = stripAddressLineWrapper(raw);
    const disqualified = !cleaned || isDisqualifiedAddressLine(cleaned);
    const singleLineSplit = !disqualified ? splitSingleLineAddress(cleaned) : null;
    const cityOnly =
      !disqualified && !singleLineSplit ? parseStandaloneCityLine(cleaned) : null;
    const isStreet =
      !disqualified &&
      !cityOnly &&
      (hasStreetIndicator(cleaned) ||
        (hasExplicitAddressLabel &&
          hasValidAddressIndicator(cleaned) &&
          !isCorruptedAddressText(cleaned)));

    parsedHeader.push({
      index: i,
      raw,
      cleaned,
      hasExplicitAddressLabel,
      hasBranchContext,
      hasStoreEntityKeyword,
      hasHqContext,
      hasCompanyHeaderContext,
      hasTaxIdContext,
      branchCityHint,
      storeDisplayName,
      disqualified,
      cityOnly,
      isStreet,
      singleLineSplit,
    });
  }

  // Locate company/tax section (ЕООД/ООД/ЕИК/ДДС) and first explicit Store Entity header
  const firstTaxIdIdx = parsedHeader.findIndex((p) => p.hasTaxIdContext);
  const firstHqIdx = parsedHeader.findIndex((p) => p.hasHqContext);
  const firstStoreEntityIdx = parsedHeader.findIndex(
    (p) => !p.hasHqContext && (p.hasStoreEntityKeyword || p.hasBranchContext || Boolean(p.storeDisplayName))
  );

  interface AddressCandidate {
    address: string;
    placeName?: string;
    candidatePlaceName?: string;
    tier: number;
    score: number;
    rule: string;
  }

  const candidates: AddressCandidate[] = [];
  const usedCityIndices = new Set<number>();

  const hasNearbyBranchContext = (idx: number): boolean => {
    for (let j = idx; j >= Math.max(0, idx - 6); j--) {
      if ((parsedHeader[j]?.hasHqContext || parsedHeader[j]?.hasTaxIdContext) && j < idx) {
        break;
      }
      if (
        j < idx &&
        (parsedHeader[j]?.singleLineSplit || parsedHeader[j]?.isStreet || parsedHeader[j]?.cityOnly)
      ) {
        // Allow city immediately above street within the same store block to inherit store entity above city
        if (parsedHeader[idx]?.isStreet && parsedHeader[j]?.cityOnly && j >= idx - 2) {
          continue;
        }
        break;
      }
      if (
        parsedHeader[j]?.hasStoreEntityKeyword ||
        parsedHeader[j]?.hasBranchContext ||
        parsedHeader[j]?.hasExplicitAddressLabel
      ) {
        return true;
      }
    }
    return false;
  };

  // Detect a clean Store/Merchant Name line immediately preceding the address block
  // (e.g. "СУПЕРМАРКЕТ \"ТРИУМФ\"" -> "гр. Пловдив" -> "ул. Лев Толстой №8А" -> "Триумф")
  const findNearbyStorePlaceName = (blockStartIdx: number): string | undefined => {
    const collectedNames: Array<{ idx: number; name: string; isGenericType: boolean }> = [];
    for (let j = blockStartIdx; j >= Math.max(0, blockStartIdx - 6); j--) {
      const prev = parsedHeader[j];
      if (!prev) continue;
      if (prev.hasHqContext || prev.hasTaxIdContext) break;
      if (j < blockStartIdx && (prev.cityOnly || prev.isStreet || prev.singleLineSplit)) break;

      // Skip purely decorative separator lines ("---", "***")
      if (/^[\s\-_=*~•.|]+$/.test(prev.raw)) continue;

      const candidateName =
        prev.storeDisplayName ||
        (j < blockStartIdx && !isNonMerchantMetadataLine(prev.raw)
          ? formatStorePlaceName(prev.raw)
          : undefined);

      if (candidateName) {
        const isGenericType = GENERIC_STORE_TYPE_ONLY_RE.test(candidateName);
        collectedNames.push({ idx: j, name: candidateName, isGenericType });
        if (!isGenericType) {
          return candidateName;
        }
      }
    }
    const nonGeneric = collectedNames.find((c) => !c.isGenericType);
    return nonGeneric?.name || collectedNames[0]?.name;
  };

  const getNearbyBranchCityHint = (idx: number): string | undefined => {
    for (let j = idx; j >= Math.max(0, idx - 6); j--) {
      if (parsedHeader[j]?.hasHqContext && j < idx) break;
      if (parsedHeader[j]?.branchCityHint) {
        return parsedHeader[j].branchCityHint;
      }
    }
    return undefined;
  };

  const hasNearbyHqContext = (idx: number): boolean => {
    if (parsedHeader[idx]?.hasHqContext) return true;
    // Check 1-4 lines above: stop at branch header, tax ID boundary (which sits under HQ), or any prior address
    for (let j = idx - 1; j >= Math.max(0, idx - 4); j--) {
      const p = parsedHeader[j];
      if (!p) continue;
      if ((p.hasStoreEntityKeyword || p.hasBranchContext || Boolean(p.storeDisplayName)) && !p.hasCompanyHeaderContext) break;
      if (p.singleLineSplit || p.isStreet || p.cityOnly) break;
      if (p.hasTaxIdContext && !p.hasCompanyHeaderContext) break;
      if (p.hasCompanyHeaderContext) return true;
    }
    // Check 1-3 lines below for tax/EIK/BG VAT section ONLY if no prior tax-ID or branch block preceded this address
    const precededByTaxOrBranch =
      (firstTaxIdIdx >= 0 && firstTaxIdIdx < idx) ||
      (firstStoreEntityIdx >= 0 && firstStoreEntityIdx < idx);
    if (!precededByTaxOrBranch) {
      for (let j = idx + 1; j <= Math.min(parsedHeader.length - 1, idx + 3); j++) {
        const p = parsedHeader[j];
        if (!p) continue;
        if ((p.hasStoreEntityKeyword || p.hasBranchContext) && !p.hasHqContext) break;
        if (p.singleLineSplit || p.isStreet || p.cityOnly) break;
        if (p.hasTaxIdContext) return true;
      }
    }
    return false;
  };

  const evaluateCandidate = (
    idx: number,
    hasStreet: boolean,
    hasCity: boolean,
    streetText: string,
    explicitLabel: boolean,
    addressPreview: string
  ): { tier: number; score: number; placeName?: string } => {
    const branchNear = hasNearbyBranchContext(idx);
    const placeNameCandidate = !parsedHeader[idx]?.hasHqContext
      ? findNearbyStorePlaceName(idx)
      : undefined;
    const isVillageAboveStoreEntity =
      firstStoreEntityIdx >= 0 &&
      idx < firstStoreEntityIdx &&
      !branchNear &&
      /^с\.\s+/i.test(addressPreview);
    const hqNear =
      parsedHeader[idx]?.hasHqContext ||
      isVillageAboveStoreEntity ||
      (!branchNear && hasNearbyHqContext(idx));
    const isBranch = branchNear || Boolean(placeNameCandidate);
    const isHq = hqNear && !branchNear && !placeNameCandidate;
    const placeName =
      isHq || !placeNameCandidate || GENERIC_STORE_TYPE_ONLY_RE.test(placeNameCandidate)
        ? undefined
        : placeNameCandidate;
    const isPostTaxOrPostHqStoreSection =
      !isHq &&
      ((firstTaxIdIdx >= 0 && idx > firstTaxIdIdx) ||
        (firstHqIdx >= 0 && idx > firstHqIdx + 1) ||
        (firstStoreEntityIdx >= 0 && idx >= firstStoreEntityIdx));
    const isDirectlyFollowingStoreEntity =
      !isHq &&
      firstStoreEntityIdx >= 0 &&
      idx >= firstStoreEntityIdx &&
      idx <= firstStoreEntityIdx + 6 &&
      isBranch;
    const isVillageLocalityRegistration =
      /^с\.\s+[^,]+,?\s+местност\b/i.test(addressPreview) && !isBranch;
    const isUrbanCityStreet = /^гр\.\s+[^,]+,\s*(?:ул\.|бул\.|ж\.к\.|кв\.|пл\.)/i.test(
      addressPreview
    );

    let score = 0;
    if (hasStreet) score += 40;
    if (hasStreet && /\d/.test(streetText)) score += 15;
    if (hasCity) score += 25;
    if (!hasStreet && hasCity) score = 20;
    if (explicitLabel) score += 15;
    if (branchNear) score += 60;
    if (isDirectlyFollowingStoreEntity) score += 35;
    if (placeName) score += 30;
    if (isPostTaxOrPostHqStoreSection) score += 25;
    if (isUrbanCityStreet) score += 10;
    if (isVillageLocalityRegistration) score -= 15;
    if (isHq) score -= 50;

    let tier = 1;
    if (isHq) {
      tier = 0;
    } else if (isBranch && hasStreet) {
      tier = 3;
    } else if (hasStreet || isBranch) {
      tier = 2;
    }

    return { tier, score, placeName };
  };

  const pushValidatedCandidate = (cand: AddressCandidate) => {
    if (!isValidReceiptAddressCandidate(cand.address)) return;
    candidates.push(cand);
  };

  // Pass 1: Single-line full addresses & multi-line street+city combinations
  for (let i = 0; i < parsedHeader.length; i++) {
    const cur = parsedHeader[i];
    if (cur.disqualified) continue;

    if (cur.singleLineSplit?.street && cur.singleLineSplit?.city) {
      const cityLabel =
        cur.singleLineSplit.city.hasExplicitPrefix && !cur.singleLineSplit.city.isVillage
          ? `гр. ${cur.singleLineSplit.city.city}`
          : cur.singleLineSplit.city.city;
      const addr = cur.singleLineSplit.cityFirst
        ? `${cityLabel}, ${cur.singleLineSplit.street}`
        : `${cur.singleLineSplit.street}, ${cityLabel}`;
      const evalRes = evaluateCandidate(
        i,
        true,
        true,
        cur.singleLineSplit.street,
        cur.hasExplicitAddressLabel,
        addr
      );
      pushValidatedCandidate({
        address: addr,
        placeName: evalRes.placeName,
        tier: evalRes.tier,
        score: evalRes.score,
        rule: `Single-line street+city at line #${i + 1}`,
      });
      continue;
    }

    if (cur.isStreet) {
      const formattedStreet = formatAddressCasing(cur.cleaned);
      // Look for adjacent city line (check previous 1-3 lines first, then next 1-3 lines)
      let pairedCity: ParsedCityLine | null = null;
      let pairedIdx = -1;

      if (i > 0 && parsedHeader[i - 1].cityOnly && !usedCityIndices.has(i - 1)) {
        pairedCity = parsedHeader[i - 1].cityOnly;
        pairedIdx = i - 1;
      } else if (
        i + 1 < parsedHeader.length &&
        parsedHeader[i + 1].cityOnly &&
        !usedCityIndices.has(i + 1)
      ) {
        pairedCity = parsedHeader[i + 1].cityOnly;
        pairedIdx = i + 1;
      } else if (
        i > 1 &&
        parsedHeader[i - 2].cityOnly &&
        !usedCityIndices.has(i - 2) &&
        !parsedHeader[i - 1].isStreet &&
        !parsedHeader[i - 1].hasHqContext
      ) {
        pairedCity = parsedHeader[i - 2].cityOnly;
        pairedIdx = i - 2;
      } else if (
        i + 2 < parsedHeader.length &&
        parsedHeader[i + 2].cityOnly &&
        !usedCityIndices.has(i + 2) &&
        !parsedHeader[i + 1].isStreet &&
        !parsedHeader[i + 1].hasHqContext
      ) {
        pairedCity = parsedHeader[i + 2].cityOnly;
        pairedIdx = i + 2;
      } else if (
        i > 2 &&
        parsedHeader[i - 3].cityOnly &&
        !usedCityIndices.has(i - 3) &&
        !parsedHeader[i - 1].isStreet &&
        !parsedHeader[i - 2].isStreet &&
        !parsedHeader[i - 1].hasHqContext &&
        !parsedHeader[i - 2].hasHqContext
      ) {
        pairedCity = parsedHeader[i - 3].cityOnly;
        pairedIdx = i - 3;
      } else if (
        i + 3 < parsedHeader.length &&
        parsedHeader[i + 3].cityOnly &&
        !usedCityIndices.has(i + 3) &&
        !parsedHeader[i + 1].isStreet &&
        !parsedHeader[i + 2].isStreet &&
        !parsedHeader[i + 1].hasHqContext &&
        !parsedHeader[i + 2].hasHqContext
      ) {
        pairedCity = parsedHeader[i + 3].cityOnly;
        pairedIdx = i + 3;
      }

      if (pairedCity && pairedIdx >= 0) {
        usedCityIndices.add(pairedIdx);
        const cityLabel =
          pairedCity.hasExplicitPrefix && !pairedCity.isVillage
            ? `гр. ${pairedCity.city}`
            : pairedCity.city;
        const addr =
          pairedIdx < i && pairedCity.hasExplicitPrefix
            ? `${cityLabel}, ${formattedStreet}`
            : `${formattedStreet}, ${cityLabel}`;
        const evalRes = evaluateCandidate(
          Math.min(i, pairedIdx),
          true,
          true,
          formattedStreet,
          cur.hasExplicitAddressLabel,
          addr
        );
        pushValidatedCandidate({
          address: addr,
          placeName: evalRes.placeName,
          tier: evalRes.tier,
          score: evalRes.score,
          rule: `Combined street line #${i + 1} + city line #${pairedIdx + 1}`,
        });
      } else {
        const branchCity = getNearbyBranchCityHint(i);
        const addr = branchCity ? `${formattedStreet}, ${branchCity}` : formattedStreet;
        const evalRes = evaluateCandidate(
          i,
          true,
          Boolean(branchCity),
          formattedStreet,
          cur.hasExplicitAddressLabel,
          addr
        );
        pushValidatedCandidate({
          address: addr,
          placeName: evalRes.placeName,
          tier: evalRes.tier,
          score: evalRes.score,
          rule: branchCity
            ? `Street line #${i + 1} + branch header city (${branchCity})`
            : `Street line #${i + 1}`,
        });
      }
    }
  }

  // Pass 2: Fallback city-only candidate ONLY when explicit "гр." / "с." was detected
  for (let i = 0; i < parsedHeader.length; i++) {
    const cur = parsedHeader[i];
    if (cur.disqualified || usedCityIndices.has(i) || !cur.cityOnly) continue;
    if (!cur.cityOnly.hasExplicitPrefix) continue;

    const label = cur.cityOnly.isVillage
      ? cur.cityOnly.city
      : `гр. ${cur.cityOnly.city}`;
    const evalRes = evaluateCandidate(i, false, true, "", cur.hasExplicitAddressLabel, label);
    pushValidatedCandidate({
      address: label,
      placeName: evalRes.placeName,
      tier: evalRes.tier,
      score: evalRes.score,
      rule: `Explicit city indicator at line #${i + 1}`,
    });
  }

  const findNearbyCompanyEntityLabel = (blockStartIdx: number): string | undefined => {
    for (let j = blockStartIdx; j >= Math.max(0, blockStartIdx - 3); j--) {
      const prev = parsedHeader[j];
      if (!prev) continue;
      if (j < blockStartIdx && (prev.cityOnly || prev.isStreet || prev.singleLineSplit)) break;
      if (!prev.hasCompanyHeaderContext) continue;
      const rawLine = repairCyrillicWordTokens(prev.raw, /[а-яА-Я]/.test(prev.raw))
        .replace(/[#*_~|]+/g, " ")
        .replace(/[„“"«»]/g, "")
        .replace(
          /^(?:ЮРИДИЧЕСКИ\s+АДРЕС|АДРЕС\s+НА\s+УПРАВЛЕНИЕ|СЕДАЛИЩЕ(?:\s+И\s+АДРЕС)?)\s*[:\-–]?\s*/i,
          ""
        )
        .replace(/\s+/g, " ")
        .trim();
      const cyrCheck = toCyrillicMatchForm(rawLine);
      if (
        rawLine &&
        !hasStreetIndicator(rawLine) &&
        !/^(?:гр\.|с\.)\s+/i.test(rawLine) &&
        /(?:ЕООД|ООД|ЕАД|АД|КД|СД|EOOD|OOD|EAD|AD|KD|LTD|LLC|GMBH)/i.test(cyrCheck)
      ) {
        // Format name nicely while keeping Bulgarian legal form uppercase ("МАРКОВЦИ ЕООД" -> "Марковци ЕООД")
        return rawLine
          .split(/\s+/)
          .map((tok) => {
            const upper = tok.toUpperCase();
            if (/^(?:ЕООД|ООД|ЕАД|АД|ЕТ|КД|СД|EOOD|OOD|EAD|AD|KD|LTD|LLC|GMBH)[.,]?$/.test(upper)) {
              return upper;
            }
            return formatAddressCasing(tok);
          })
          .join(" ");
      }
    }
    return undefined;
  };

  if (candidates.length === 0) return {};

  candidates.sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    return b.score - a.score;
  });
  const best = candidates[0];
  if (!best || (best.tier === 0 ? best.score < 15 : best.score < 20)) return {};

  if (!isValidReceiptAddressCandidate(best.address)) return {};

  // Deduplicate candidates while keeping distinct locations (e.g. Store address vs Company HQ address)
  const validCandidates = candidates.filter(
    (c) => (c.tier === 0 ? c.score >= 15 : c.score >= 20) && isValidReceiptAddressCandidate(c.address)
  );
  const dedupedCandidates: ReceiptLocationCandidate[] = [];
  const seenAddressKeys = new Set<string>();
  const streetFullAddressesLower = validCandidates
    .filter((c) => hasStreetIndicator(c.address))
    .map((c) => c.address.toLowerCase());

  for (const c of validCandidates) {
    const key = c.address.toLowerCase().replace(/\s+/g, " ").trim();
    if (seenAddressKeys.has(key)) continue;

    // Skip city-only candidate if a full street+city candidate already includes this city
    if (!hasStreetIndicator(c.address)) {
      const cityToken = key.replace(/^(?:гр\.|с\.)\s+/, "").trim();
      const coveredByFullAddress = streetFullAddressesLower.some(
        (full) => full.includes(key) || (cityToken.length >= 3 && full.includes(cityToken))
      );
      if (coveredByFullAddress) continue;
    }

    seenAddressKeys.add(key);
    let candidatePlaceName = c.placeName || c.candidatePlaceName;
    if (!candidatePlaceName && c.tier === 0) {
      // Find matching header index to label company/HQ candidate (e.g. "Марковци ЕООД")
      const addrTokens = key
        .replace(/[^а-яa-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      for (const p of parsedHeader) {
        const lineLower = p.cleaned.toLowerCase();
        if (addrTokens.length > 0 && addrTokens.some((tok) => lineLower.includes(tok))) {
          const companyLabel = findNearbyCompanyEntityLabel(p.index);
          if (companyLabel) {
            candidatePlaceName = companyLabel;
            break;
          }
        }
      }
    }

    dedupedCandidates.push({
      ...(candidatePlaceName ? { placeName: candidatePlaceName } : {}),
      address: c.address,
      tier: c.tier,
      score: c.score,
      ...(c.tier === 0 ? { isCompanyHq: true } : {}),
    });
  }

  return {
    address: best.address,
    ...(best.placeName ? { placeName: best.placeName } : {}),
    tier: best.tier,
    matchedRule: `${best.rule} (tier=${best.tier}, score=${best.score}${
      best.placeName ? `, store="${best.placeName}"` : ""
    })`,
    candidates: dedupedCandidates,
  };
}

export function extractReceiptAddressFromText(rawText: string): string | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  const lines = cleanLines(rawText);
  const currency = extractCurrency(rawText);
  return extractReceiptAddress(lines, currency).address;
}

export function extractReceiptLocationFromText(rawText: string): {
  address?: string;
  placeName?: string;
  tier?: number;
  candidates?: ReceiptLocationCandidate[];
} {
  if (!rawText || !rawText.trim()) return {};
  const lines = cleanLines(rawText);
  const currency = extractCurrency(rawText);
  const res = extractReceiptAddress(lines, currency);
  return {
    address: res.address,
    placeName: res.placeName,
    tier: res.tier,
    candidates: res.candidates,
  };
}

/**
 * Checks whether a candidate address matches a company/HQ registration address
 * (e.g. "с. Марково, местност Исака 44А" appearing right under ЕООД/ЕИК in the receipt text).
 */
export function isReceiptHqAddressCandidate(
  candidateAddress?: string | null,
  rawReceiptText?: string | null
): boolean {
  if (!candidateAddress || !candidateAddress.trim()) return false;
  const normCand = normalizeAddressOcrPrefixes(candidateAddress).toLowerCase();
  const isVillageLocality = /^с\.\s+[^,]+,?\s+местност\b/i.test(normCand);
  const isVillageCandidate = /^с\.\s+([а-яa-z\-]{3,})/i.test(normCand);

  if (rawReceiptText && rawReceiptText.trim()) {
    const lines = cleanLines(rawReceiptText).slice(0, 26);
    const candTokens = normCand
      .replace(/[^а-яa-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3);

    const parsedInfos = lines.map((l) => stripAddressLineWrapper(l));
    const firstStoreEntityIdx = parsedInfos.findIndex(
      (info) =>
        !info.hasHqContext &&
        (info.hasStoreEntityKeyword || info.hasBranchContext || Boolean(info.storeDisplayName))
    );

    const firstTaxIdIdx = parsedInfos.findIndex((info) => info.hasTaxIdContext);

    for (let i = 0; i < lines.length; i++) {
      const lineLower = normalizeAddressOcrPrefixes(lines[i]).toLowerCase();
      const matchedTokens = candTokens.filter(
        (tok) => lineLower.includes(tok) || (tok.length >= 5 && lineLower.includes(tok.slice(0, 5)))
      );
      if (matchedTokens.length >= Math.min(2, candTokens.length) && candTokens.length > 0) {
        const prevInfo = i > 0 ? parsedInfos[i - 1] : null;
        const curInfo = parsedInfos[i];
        const nextInfo = i + 1 < lines.length ? parsedInfos[i + 1] : null;
        let hasBranchHeaderDirectlyAbove = false;
        for (let b = i - 1; b >= Math.max(0, i - 4); b--) {
          const bInfo = parsedInfos[b];
          if (bInfo.hasHqContext || bInfo.hasTaxIdContext) break;
          if (!bInfo.hasCompanyHeaderContext && (bInfo.hasBranchContext || bInfo.hasStoreEntityKeyword || Boolean(bInfo.storeDisplayName))) {
            hasBranchHeaderDirectlyAbove = true;
            break;
          }
        }
        const taxBelowIsHq =
          Boolean(nextInfo?.hasTaxIdContext) &&
          !hasBranchHeaderDirectlyAbove &&
          !(firstTaxIdIdx >= 0 && firstTaxIdIdx < i) &&
          !(firstStoreEntityIdx >= 0 && firstStoreEntityIdx < i);

        if (
          curInfo.hasHqContext ||
          prevInfo?.hasCompanyHeaderContext ||
          taxBelowIsHq ||
          (isVillageCandidate && firstStoreEntityIdx >= 0 && i < firstStoreEntityIdx)
        ) {
          return true;
        }
      }
    }

    // Also treat any "с. <Village>" candidate as HQ when a distinct Store Entity ("СУПЕРМАРКЕТ", "МАГАЗИН", etc.)
    // or distinct urban store address ("гр. ...") is present in the receipt text.
    if (isVillageCandidate && firstStoreEntityIdx >= 0) {
      return true;
    }
  }

  return isVillageLocality;
}

/**
 * Checks whether raw receipt OCR text explicitly contains a store/branch entity keyword
 * (e.g. СУПЕРМАРКЕТ, МАГАЗИН, STORE, SHOP, ФИЛИАЛ, ОБЕКТ).
 */
export function hasReceiptStoreEntity(rawReceiptText?: string | null): boolean {
  if (!rawReceiptText || !rawReceiptText.trim()) return false;
  const lines = cleanLines(rawReceiptText).slice(0, 26);
  return lines.some((l) => {
    const info = stripAddressLineWrapper(l);
    return !info.hasHqContext && (info.hasStoreEntityKeyword || Boolean(info.storeDisplayName));
  });
}

/**
 * Recovers a store display name (e.g. "Триумф") from receipt OCR lines
 * near a known address (useful when Gemini supplies the clean street address directly).
 */
export function findStorePlaceNameNearAddress(
  rawReceiptText?: string | null,
  targetAddress?: string | null
): string | undefined {
  if (!rawReceiptText || !rawReceiptText.trim()) return undefined;
  const loc = extractReceiptLocationFromText(rawReceiptText);
  if (loc.placeName) return loc.placeName;

  const lines = cleanLines(rawReceiptText).slice(0, 26);
  if (targetAddress) {
    const cityMatch = targetAddress.match(/(?:гр\.|с\.)\s+([А-Яа-яA-Za-z\-]{3,})/i);
    const streetWordMatch = targetAddress.match(/(?:ул\.|бул\.|ж\.к\.|кв\.|пл\.)\s+([А-Яа-яA-Za-z\-]{3,})/i);
    const needles = [cityMatch?.[1]?.toLowerCase(), streetWordMatch?.[1]?.toLowerCase()].filter(
      Boolean
    ) as string[];
    if (needles.length > 0) {
      for (let i = 1; i < lines.length; i++) {
        const lineLower = normalizeAddressOcrPrefixes(lines[i]).toLowerCase();
        if (needles.some((n) => lineLower.includes(n))) {
          for (let j = i; j >= Math.max(0, i - 5); j--) {
            const info = stripAddressLineWrapper(lines[j]);
            if (info.hasHqContext || info.hasTaxIdContext) break;
            if (info.storeDisplayName && !GENERIC_STORE_TYPE_ONLY_RE.test(info.storeDisplayName)) {
              return info.storeDisplayName;
            }
            if (j < i && !isNonMerchantMetadataLine(lines[j])) {
              const formatted = formatStorePlaceName(lines[j]);
              if (formatted && !GENERIC_STORE_TYPE_ONLY_RE.test(formatted)) {
                return formatted;
              }
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const info = stripAddressLineWrapper(lines[i]);
    if (info.storeDisplayName && !info.hasHqContext && !GENERIC_STORE_TYPE_ONLY_RE.test(info.storeDisplayName)) {
      return info.storeDisplayName;
    }
  }
  return undefined;
}

/**
 * Validates and reconciles item quantities (e.g. from Gemini AI output) against
 * standalone "qty x unitPrice" lines in OCR text using price consistency:
 * prevents mis-associating a standalone "4.000 x 0.15" row with an unrelated item (€2.04)
 * when the next/nearby item (€0.60) mathematically matches 4 * 0.15 = 0.60.
 */
function translitBgToLatinForMatch(n: string): string {
  const map: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z",
    и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
    р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch",
    ш: "sh", щ: "sht", ъ: "a", ь: "", ю: "yu", я: "ya",
  };
  return n
    .toLowerCase()
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("");
}

function tokenizeItemNameForMatch(n: string): string[] {
  const repaired = repairCyrillicWordTokens(n, /[а-яА-Я]/.test(n));
  const cyrNorm = toCyrillicMatchForm(repaired);
  return translitBgToLatinForMatch(cyrNorm)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function hasReceiptItemNameOverlap(a: string, b: string): boolean {
  const tokA = tokenizeItemNameForMatch(a);
  const tokB = tokenizeItemNameForMatch(b);
  if (tokA.length === 0 || tokB.length === 0) return false;
  let matches = 0;
  for (const ta of tokA) {
    if (
      tokB.some(
        (tb) =>
          tb === ta ||
          tb.startsWith(ta) ||
          ta.startsWith(tb) ||
          (ta.length >= 4 && tb.length >= 4 && ta.slice(0, 3) === tb.slice(0, 3))
      )
    ) {
      matches++;
    }
  }
  return matches >= Math.min(tokA.length, tokB.length, 2) && matches / Math.min(tokA.length, tokB.length) >= 0.5;
}

export function reconcileReceiptItemQuantities<
  T extends {
    name: string;
    price: number;
    quantity?: number;
    unitPrice?: number;
    originalPrice?: number;
    finalPrice?: number;
  }
>(
  items: T[],
  rawOcrText: string,
  localItems: ExtractedReceiptItem[] = [],
  extraQtyLines: string[] = []
): T[] {
  if (!items || items.length === 0) return items;

  const lines = rawOcrText ? cleanLines(rawOcrText) : [];
  const standaloneQtyRegex =
    /^[*#•|\s]*\(?\s*(\d+(?:[.,]\d+)?)\s*(?:бр\.?|шт\.?|оп\.?|pcs)?\s*[xхХX*×@]\s*(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d+[.,]\d{2,3})(?:\s*(?:€|EUR|лв\.?|BGN|USD|GBP)?(?:\s*\/\s*1?\s*(?:бр\.?|шт\.?|оп\.?|pcs))?)?\s*\)?\s*(?:(?:=|\s)\s*(?:EUR|BGN|[$€£])?\s*\d+[.,]\d{2}\s*(?:лв\.?|BGN|EUR|USD|GBP|€|\$|£)?)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?(?:\s+[iIl!|•#;*])?\s*[-.,|*_~/]*\s*$/i;

  const standaloneQtyRows: Array<{
    qty: number;
    unitVal: number;
    expectedTotal: number;
    lineIndex?: number;
    approxFrac: number;
    wrongHintIdx?: number;
    used: boolean;
  }> = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (/(?:^|[^а-яА-Яa-zA-Z])(?:кг|гр|г|л|мл|kg|g|l|ml)\.?(?=$|[^а-яА-Яa-zA-Z])/i.test(line)) continue;
    const m = line.match(standaloneQtyRegex);
    if (!m) continue;
    const q = parseFloat(m[1].replace(",", "."));
    const u = parsePrice(m[2]);
    if (u && Number.isInteger(q) && q >= 2 && q <= 999) {
      standaloneQtyRows.push({
        qty: q,
        unitVal: u,
        expectedTotal: q * u,
        lineIndex: li,
        approxFrac: lines.length > 1 ? li / (lines.length - 1) : 0.5,
        used: false,
      });
    }
  }

  // Merge extra quantity calculation lines (e.g. detected directly by Gemini Vision from the receipt image)
  if (Array.isArray(extraQtyLines) && extraQtyLines.length > 0) {
    const ocrCounts = new Map<string, number>();
    for (const r of standaloneQtyRows) {
      const key = `${r.qty}|${r.unitVal.toFixed(3)}`;
      ocrCounts.set(key, (ocrCounts.get(key) || 0) + 1);
    }
    const extraSeenCounts = new Map<string, number>();
    for (let ei = 0; ei < extraQtyLines.length; ei++) {
      const normalizedExtra = normalizeBulgarianOcrText(extraQtyLines[ei] || "").trim();
      if (!normalizedExtra) continue;
      if (/(?:^|[^а-яА-Яa-zA-Z])(?:кг|гр|г|л|мл|kg|g|l|ml)\.?(?=$|[^а-яА-Яa-zA-Z])/i.test(normalizedExtra)) continue;
      const m = normalizedExtra.match(standaloneQtyRegex);
      if (!m) continue;
      const q = parseFloat(m[1].replace(",", "."));
      const u = parsePrice(m[2]);
      if (u && Number.isInteger(q) && q >= 2 && q <= 999) {
        const key = `${q}|${u.toFixed(3)}`;
        const seenExtra = (extraSeenCounts.get(key) || 0) + 1;
        extraSeenCounts.set(key, seenExtra);
        if (seenExtra > (ocrCounts.get(key) || 0)) {
          standaloneQtyRows.push({
            qty: q,
            unitVal: u,
            expectedTotal: q * u,
            approxFrac: extraQtyLines.length > 1 ? ei / (extraQtyLines.length - 1) : 0.5,
            used: false,
          });
        }
      }
    }
  }

  const getPriceError = (expected: number, actual: number, maxToleranceOverride?: number): number | null => {
    if (actual <= 0 || expected <= 0) return null;
    const baseTol = Math.max(0.02, Math.min(0.05, actual * 0.005));
    const tol = maxToleranceOverride !== undefined ? Math.max(baseTol, maxToleranceOverride) : baseTol;
    const direct = Math.abs(expected - actual);
    const div = Math.abs(expected / 1.95583 - actual);
    const mul = Math.abs(expected * 1.95583 - actual);
    const best = Math.min(direct, div, mul);
    return best <= tol ? best : null;
  };

  const getItemCandidatePriceError = (expected: number, it: T, maxToleranceOverride?: number): number | null => {
    const e1 = getPriceError(expected, it.originalPrice ?? it.price, maxToleranceOverride);
    const e2 =
      it.originalPrice !== undefined && it.price > 0 ? getPriceError(expected, it.price, maxToleranceOverride) : null;
    if (e1 === null) return e2;
    if (e2 === null) return e1;
    return Math.min(e1, e2);
  };

  const hasNameOverlap = hasReceiptItemNameOverlap;

  const detectedCurrency = rawOcrText ? extractCurrency(rawOcrText) : "€";
  const effectiveLocalItems: ExtractedReceiptItem[] =
    localItems.length > 0
      ? localItems
      : lines.length > 0
      ? extractItems(lines, 0, detectedCurrency).items
      : [];

  const result = items.map((it) => ({ ...it })) as Array<
    T & {
      discount?: number;
      discountLabel?: string;
    }
  >;

  const effPriceOf = (it: { finalPrice?: number; price: number }): number =>
    Number((it.finalPrice ?? it.price) || 0);

  const buildNameAlignedPairs = (
    targetItems: T[],
    sourceItems: ExtractedReceiptItem[]
  ): Array<{ rIdx: number; lIdx: number }> => {
    const pairs: Array<{ rIdx: number; lIdx: number }> = [];
    let searchStart = 0;
    for (let rIdx = 0; rIdx < targetItems.length; rIdx++) {
      for (let lIdx = searchStart; lIdx < sourceItems.length; lIdx++) {
        if (hasNameOverlap(targetItems[rIdx].name, sourceItems[lIdx].name)) {
          pairs.push({ rIdx, lIdx });
          searchStart = lIdx + 1;
          break;
        }
      }
    }
    // Fill 1-to-1 intermediate gaps ONLY between verified name-overlapping anchors (never equal-length blind matching)
    const filled: Array<{ rIdx: number; lIdx: number }> = [];
    for (let k = 0; k < pairs.length; k++) {
      filled.push(pairs[k]);
      if (k + 1 < pairs.length) {
        const rGap = pairs[k + 1].rIdx - pairs[k].rIdx;
        const lGap = pairs[k + 1].lIdx - pairs[k].lIdx;
        if (rGap > 1 && rGap === lGap && rGap <= 3) {
          for (let d = 1; d < rGap; d++) {
            filled.push({ rIdx: pairs[k].rIdx + d, lIdx: pairs[k].lIdx + d });
          }
        }
      }
    }
    return filled;
  };

  // Recover a direct line price from raw OCR text for an unpaired pivot item whose price was stolen by a shift
  const findDirectOcrPriceForItem = (itemName: string, minLineIdx: number, maxLineIdx: number): number | null => {
    if (lines.length === 0) return null;
    const start = Math.max(0, minLineIdx);
    const end = Math.min(lines.length - 1, maxLineIdx);
    const standalonePriceRe =
      /^(?:EUR|BGN|USD|GBP|[$€£])?\s*(\d{1,5}[.,]\d{2})\s*(?:лв\.?|BGN|EUR|USD|GBP|€|\$|£)?\s*(?:[([]?\s*[*#]?\s*[АБВГДЕабвгдеA-DSR685]\s*[)\]]?)?\s*[-.,|*_~/]*\s*$/i;
    for (let li = start; li <= end; li++) {
      const line = lines[li];
      if (!hasNameOverlap(itemName, line)) continue;
      const trailing = extractTrailingItemPrice(line, detectedCurrency);
      if (trailing && trailing.price > 0) return trailing.price;
      if (li + 1 <= end) {
        const nextM = lines[li + 1].match(standalonePriceRe);
        const wrappedPrice = nextM ? parsePrice(nextM[1]) : null;
        if (wrappedPrice && wrappedPrice > 0) return wrappedPrice;
      }
    }
    return null;
  };

  // Pre-Step A: Detect & repair price/quantity swaps OR off-by-one column shifts caused by AI grouping errors
  // (e.g. AI skipped a price like €1.68 on one row, attached "2.000 x 0.81 = €1.62" to it, and shifted subsequent prices up by 1).
  const registerWrongUnitRowAndClear = (targetIdx: number, preserveUnitRow: boolean) => {
    const target = result[targetIdx];
    if (preserveUnitRow && target.quantity && target.quantity > 1 && target.unitPrice && target.unitPrice > 0) {
      const expected = target.quantity * target.unitPrice;
      if (getItemCandidatePriceError(expected, target) !== null) {
        const alreadyHasRow = standaloneQtyRows.some(
          (row) => row.qty === target.quantity && Math.abs(row.expectedTotal - expected) <= 0.03
        );
        if (!alreadyHasRow) {
          standaloneQtyRows.push({
            qty: target.quantity,
            unitVal: target.unitPrice,
            expectedTotal: expected,
            approxFrac: result.length > 1 ? targetIdx / (result.length - 1) : 0.5,
            wrongHintIdx: targetIdx,
            used: false,
          });
        }
      }
    }
    target.quantity = 1;
    delete target.unitPrice;
  };

  const applyLocalItemPricesAndQty = (targetIdx: number, src: ExtractedReceiptItem) => {
    registerWrongUnitRowAndClear(targetIdx, true);
    const target = result[targetIdx];
    const targetEff = effPriceOf(src);
    target.price = targetEff;
    if (src.discount && src.discount > 0 && src.originalPrice !== undefined) {
      target.originalPrice = src.originalPrice;
      target.discount = src.discount;
      target.finalPrice = src.finalPrice ?? targetEff;
      if (src.discountLabel) target.discountLabel = src.discountLabel;
    } else {
      delete target.originalPrice;
      delete target.discount;
      delete target.finalPrice;
      delete target.discountLabel;
    }
    target.quantity = src.quantity && src.quantity >= 1 ? src.quantity : 1;
    delete target.unitPrice;
  };

  const pendingTailInsertions: Array<{ afterIdx: number; item: ExtractedReceiptItem }> = [];
  const confirmedByLocalQty = new Set<number>();

  if (effectiveLocalItems.length >= 2 && result.length >= 1) {
    const paired = buildNameAlignedPairs(result, effectiveLocalItems);

    const isLegitimateDiscountMatch = (rIdx: number, lIdx: number): boolean => {
      const gItem = result[rIdx];
      const lEff = effPriceOf(effectiveLocalItems[lIdx]);
      if (Math.abs(effPriceOf(gItem) - lEff) <= 0.02) return true;
      return Boolean(
        gItem.discount &&
          gItem.discount > 0 &&
          gItem.originalPrice !== undefined &&
          Math.abs(gItem.originalPrice - lEff) <= 0.03
      );
    };

    const isTailContinuationAlreadyMerged = (anchorIdx: number, tailName: string): boolean => {
      const tokTail = tokenizeItemNameForMatch(tailName);
      const nearby = result.slice(Math.max(0, anchorIdx - 1));
      return nearby.some((rIt) => {
        if (hasNameOverlap(rIt.name, tailName)) return true;
        const tokExisting = tokenizeItemNameForMatch(rIt.name);
        return (
          tokTail.length > 0 &&
          tokTail.every((tt) =>
            tokExisting.some((te) => te === tt || te.startsWith(tt) || tt.startsWith(te))
          )
        );
      });
    };

    for (let p = 0; p < paired.length; p++) {
      if (isLegitimateDiscountMatch(paired[p].rIdx, paired[p].lIdx)) {
        continue;
      }

      // 1) Check exact multiset swap/shift in small local window (size 2..5)
      let fixedByMultiset = false;
      for (let wLen = 2; wLen <= 5 && p + wLen <= paired.length; wLen++) {
        const win = paired.slice(p, p + wLen);
        const rWinPrices = win.map((w) => effPriceOf(result[w.rIdx])).sort((a, b) => a - b);
        const lWinPrices = win.map((w) => effPriceOf(effectiveLocalItems[w.lIdx])).sort((a, b) => a - b);
        if (rWinPrices.every((val, k) => Math.abs(val - lWinPrices[k]) <= 0.03)) {
          for (const w of win) {
            applyLocalItemPricesAndQty(w.rIdx, effectiveLocalItems[w.lIdx]);
            if ((effectiveLocalItems[w.lIdx].quantity || 1) > 1) {
              confirmedByLocalQty.add(w.rIdx);
            }
          }
          p += wLen - 1;
          fixedByMultiset = true;
          break;
        }
      }
      if (fixedByMultiset) continue;

      // 2) Check systematic +1 / +2 skipped-price shift across consecutive items
      let runEnd = p;
      while (runEnd + 1 < paired.length && !isLegitimateDiscountMatch(paired[runEnd + 1].rIdx, paired[runEnd + 1].lIdx)) {
        runEnd++;
      }

      const prevPairedRIdx = p > 0 ? paired[p - 1].rIdx : -1;
      const firstRunLocalEff = effPriceOf(effectiveLocalItems[paired[p].lIdx]);
      const hasUnpairedPivotStolenPrice =
        paired[p].rIdx - prevPairedRIdx > 1 &&
        result
          .slice(prevPairedRIdx + 1, paired[p].rIdx)
          .some((uIt) => Math.abs(effPriceOf(uIt) - firstRunLocalEff) <= 0.03);

      let repairedShift = false;
      if (runEnd > p || hasUnpairedPivotStolenPrice) {
        for (const shift of [1, 2]) {
          let shiftMatches = 0;
          for (let k = p; k <= runEnd; k++) {
            const targetLocalIdx = paired[k].lIdx + shift;
            if (
              targetLocalIdx >= 0 &&
              targetLocalIdx < effectiveLocalItems.length &&
              Math.abs(effPriceOf(result[paired[k].rIdx]) - effPriceOf(effectiveLocalItems[targetLocalIdx])) <= 0.03
            ) {
              shiftMatches++;
            }
          }
          const requiredShiftMatches = hasUnpairedPivotStolenPrice ? 1 : 2;
          if (shiftMatches >= requiredShiftMatches) {
            const lastLocalIdx = paired[runEnd].lIdx;
            const lastResultIdx = paired[runEnd].rIdx;
            const lastResultEff = effPriceOf(result[lastResultIdx]);
            let detectedEndShift = shift;
            for (const endS of [1, 2]) {
              if (
                lastLocalIdx + endS < effectiveLocalItems.length &&
                Math.abs(lastResultEff - effPriceOf(effectiveLocalItems[lastLocalIdx + endS])) <= 0.03
              ) {
                detectedEndShift = Math.max(detectedEndShift, endS);
              }
            }

            // Repair any unpaired pivot item(s) immediately before paired[p] whose stolen price/qty kicked off the shift
            if (paired[p].rIdx - prevPairedRIdx > 1) {
              let minOcrLine = 0;
              if (prevPairedRIdx >= 0 && lines.length > 0) {
                const prevOcrLi = lines.findIndex((ln) => hasNameOverlap(result[prevPairedRIdx].name, ln));
                if (prevOcrLi >= 0) minOcrLine = prevOcrLi + 1;
              }
              let maxOcrLine = lines.length - 1;
              if (lines.length > 0) {
                const runStartOcrLi = lines.findIndex(
                  (ln, idx) => idx >= minOcrLine && hasNameOverlap(result[paired[p].rIdx].name, ln)
                );
                if (runStartOcrLi >= 0) maxOcrLine = runStartOcrLi - 1;
              }
              for (let u = prevPairedRIdx + 1; u < paired[p].rIdx; u++) {
                registerWrongUnitRowAndClear(u, true);
                const recoveredOcrPrice = findDirectOcrPriceForItem(result[u].name, minOcrLine, maxOcrLine);
                if (recoveredOcrPrice !== null) {
                  result[u].price = recoveredOcrPrice;
                  delete result[u].originalPrice;
                  delete result[u].discount;
                  delete result[u].finalPrice;
                  delete result[u].discountLabel;
                }
              }
            }

            for (let k = p; k <= runEnd; k++) {
              applyLocalItemPricesAndQty(paired[k].rIdx, effectiveLocalItems[paired[k].lIdx]);
              if ((effectiveLocalItems[paired[k].lIdx].quantity || 1) > 1) {
                confirmedByLocalQty.add(paired[k].rIdx);
              }
            }
            // Recover any trailing local OCR item right after runEnd whose price was consumed by the upward shift
            for (let s = 1; s <= detectedEndShift && lastLocalIdx + s < effectiveLocalItems.length; s++) {
              const tailLocal = effectiveLocalItems[lastLocalIdx + s];
              if (!isTailContinuationAlreadyMerged(lastResultIdx, tailLocal.name)) {
                pendingTailInsertions.push({ afterIdx: lastResultIdx + (s - 1), item: tailLocal });
              }
            }
            p = runEnd;
            repairedShift = true;
            break;
          }
        }
      }

      // 3) Single-item trailing shift (e.g. last item in result stole price of dropped final local item)
      if (
        !repairedShift &&
        runEnd === p &&
        p === paired.length - 1 &&
        paired[p].rIdx + 1 === result.length &&
        paired[p].lIdx + 1 < effectiveLocalItems.length &&
        Math.abs(effPriceOf(result[paired[p].rIdx]) - effPriceOf(effectiveLocalItems[paired[p].lIdx + 1])) <= 0.03
      ) {
        applyLocalItemPricesAndQty(paired[p].rIdx, effectiveLocalItems[paired[p].lIdx]);
        if ((effectiveLocalItems[paired[p].lIdx].quantity || 1) > 1) {
          confirmedByLocalQty.add(paired[p].rIdx);
        }
        const tailLocal = effectiveLocalItems[paired[p].lIdx + 1];
        if (!isTailContinuationAlreadyMerged(paired[p].rIdx, tailLocal.name)) {
          pendingTailInsertions.push({ afterIdx: paired[p].rIdx, item: tailLocal });
        }
      }
    }

    // Apply any recovered dropped tail items (reverse index order so earlier indices stay valid)
    if (pendingTailInsertions.length > 0) {
      for (let k = pendingTailInsertions.length - 1; k >= 0; k--) {
        const ins = pendingTailInsertions[k];
        result.splice(ins.afterIdx + 1, 0, {
          name: ins.item.name.toUpperCase(),
          price: effPriceOf(ins.item),
          quantity: ins.item.quantity && ins.item.quantity >= 1 ? ins.item.quantity : 1,
          ...(ins.item.discount && ins.item.discount > 0 && ins.item.originalPrice !== undefined
            ? {
                originalPrice: ins.item.originalPrice,
                discount: ins.item.discount,
                finalPrice: ins.item.finalPrice ?? effPriceOf(ins.item),
                ...(ins.item.discountLabel ? { discountLabel: ins.item.discountLabel } : {}),
              }
            : {}),
        } as T & { discount?: number; discountLabel?: string });
        if ((ins.item.quantity || 1) > 1) {
          confirmedByLocalQty.add(ins.afterIdx + 1);
        }
      }
    }
  }

  // Step 0: Validate any item-level unitPrice reported by AI (e.g. AI attached "3.000 x 0.79" to a €4.99 item):
  // If quantity * unitPrice does NOT match item price, reset quantity=1 and register the calculation row for true product matching.
  for (let i = 0; i < result.length; i++) {
    const it = result[i];
    const q = it.quantity || 1;
    if (q > 1 && it.unitPrice && it.unitPrice > 0) {
      const expected = q * it.unitPrice;
      if (getItemCandidatePriceError(expected, it) === null) {
        const alreadyHasRow = standaloneQtyRows.some(
          (row) => row.qty === q && Math.abs(row.expectedTotal - expected) <= 0.03
        );
        if (!alreadyHasRow) {
          standaloneQtyRows.push({
            qty: q,
            unitVal: it.unitPrice,
            expectedTotal: expected,
            approxFrac: result.length > 1 ? i / (result.length - 1) : 0.5,
            wrongHintIdx: i,
            used: false,
          });
        }
        it.quantity = 1;
      }
    }
  }

  // Step 1: Transfer verified multi-quantities from name-aligned local OCR items to AI items
  // and reset ANY AI quantity that contradicts local OCR + standalone OCR qty*unitPrice math.
  const step1AlignedByResult = new Map<number, ExtractedReceiptItem>();
  if (effectiveLocalItems.length > 0) {
    for (const pair of buildNameAlignedPairs(result, effectiveLocalItems)) {
      step1AlignedByResult.set(pair.rIdx, effectiveLocalItems[pair.lIdx]);
    }
  }

  for (let i = 0; i < result.length; i++) {
    const gItem = result[i];
    const lItem = step1AlignedByResult.get(i);
    if (lItem) {
      const gEff = gItem.finalPrice ?? gItem.price;
      const lEff = lItem.finalPrice ?? lItem.price;
      if (Math.abs(gEff - lEff) <= 0.03) {
        if ((lItem.quantity || 1) > 1) {
          if ((gItem.quantity || 1) === 1) {
            const contradictsUnit =
              gItem.unitPrice &&
              gItem.unitPrice > 0 &&
              getItemCandidatePriceError(lItem.quantity * gItem.unitPrice, gItem) === null;
            if (!contradictsUnit) {
              gItem.quantity = lItem.quantity;
              confirmedByLocalQty.add(i);
            }
          } else if (gItem.quantity === lItem.quantity) {
            confirmedByLocalQty.add(i);
          }
        }
      }
    }

    // Never allow an unconfirmed qty > 1 that contradicts known standaloneQtyRows (regardless of array length equality)
    if ((gItem.quantity || 1) > 1 && !confirmedByLocalQty.has(i)) {
      const matchingRow = standaloneQtyRows.some(
        (row) => row.qty === gItem.quantity && getItemCandidatePriceError(row.expectedTotal, gItem) !== null
      );
      const contradictingRow = standaloneQtyRows.some(
        (row) => row.qty === gItem.quantity && getItemCandidatePriceError(row.expectedTotal, gItem) === null
      );
      if (!matchingRow && contradictingRow) {
        gItem.quantity = 1;
      }
    }
  }

  // Locate approximate OCR line indices for result items so Step 2 tie-breaks use true OCR position
  // rather than full-receipt line fraction (which is skewed by long headers/footers).
  const itemOcrLineIdx: number[] = new Array(result.length).fill(-1);
  if (lines.length > 0) {
    let cursor = 0;
    for (let rIdx = 0; rIdx < result.length; rIdx++) {
      for (let li = cursor; li < lines.length; li++) {
        if (hasNameOverlap(result[rIdx].name, lines[li])) {
          itemOcrLineIdx[rIdx] = li;
          cursor = li + 1;
          break;
        }
      }
    }
  }

  const estimateOcrTargetIndex = (lineIdx: number | undefined): number | null => {
    if (lineIdx === undefined) return null;
    const known = itemOcrLineIdx
      .map((ocrLi, rIdx) => ({ ocrLi, rIdx }))
      .filter((x) => x.ocrLi >= 0);
    if (known.length === 0) return null;
    let bestIdx = known[0].rIdx;
    let bestDist = Math.abs(known[0].ocrLi - lineIdx);
    for (const k of known) {
      const d = Math.abs(k.ocrLi - lineIdx);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = k.rIdx;
      }
    }
    return bestIdx;
  };

  // Step 2: Enforce price-consistency for every standalone qty x unitPrice row in OCR / Gemini,
  // prioritizing exact price match + confirmed local OCR / OCR position over stale unconfirmed guesses.
  const claimedIndices = new Set<number>();

  for (let rowIdx = 0; rowIdx < standaloneQtyRows.length; rowIdx++) {
    const row = standaloneQtyRows[rowIdx];

    // 2a. Reset any item holding row.qty whose price does NOT match row.expectedTotal (unless explained by another row)
    const wrongIndices: number[] = [];
    for (let i = 0; i < result.length; i++) {
      if ((result[i].quantity || 1) !== row.qty) continue;
      const matchesThisRow = getItemCandidatePriceError(row.expectedTotal, result[i]) !== null;
      const matchesAnotherRow = standaloneQtyRows.some(
        (other) =>
          other !== row &&
          other.qty === row.qty &&
          getItemCandidatePriceError(other.expectedTotal, result[i]) !== null
      );
      if (!matchesThisRow && !matchesAnotherRow) {
        wrongIndices.push(i);
      }
    }

    const candidates: Array<{
      idx: number;
      err: number;
      isIncumbent: boolean;
      isConfirmed: boolean;
    }> = [];
    for (let i = 0; i < result.length; i++) {
      if (claimedIndices.has(i)) continue;
      const itQty = result[i].quantity || 1;
      if (itQty !== 1 && itQty !== row.qty) continue;
      const err = getItemCandidatePriceError(row.expectedTotal, result[i]);
      if (err !== null) {
        candidates.push({
          idx: i,
          err,
          isIncumbent: itQty === row.qty,
          isConfirmed: confirmedByLocalQty.has(i),
        });
      }
    }

    for (const wrongIdx of wrongIndices) {
      // Safety rule: never keep quantity when quantity * unitPrice does not match item total
      result[wrongIdx].quantity = 1;
    }

    if (candidates.length > 0) {
      const anchorIdx =
        wrongIndices.length > 0
          ? wrongIndices[0]
          : row.wrongHintIdx !== undefined
          ? row.wrongHintIdx
          : -1;
      const ocrTargetIdx = estimateOcrTargetIndex(row.lineIndex);
      const targetPos =
        ocrTargetIdx !== null
          ? ocrTargetIdx
          : anchorIdx >= 0
          ? anchorIdx
          : Math.round(row.approxFrac * Math.max(0, result.length - 1));

      candidates.sort((a, b) => {
        const errDiff = a.err - b.err;
        if (Math.abs(errDiff) > 0.005) return errDiff;
        if (a.isConfirmed !== b.isConfirmed) return a.isConfirmed ? -1 : 1;
        const distA = Math.abs(a.idx - targetPos);
        const distB = Math.abs(b.idx - targetPos);
        if (distA !== distB) return distA - distB;
        if (a.isIncumbent !== b.isIncumbent) return a.isIncumbent ? -1 : 1;
        return a.idx - b.idx;
      });

      const chosen = candidates[0];
      if (chosen.isIncumbent || anchorIdx < 0 || Math.abs(chosen.idx - targetPos) <= 6 || chosen.err <= 0.01) {
        result[chosen.idx].quantity = row.qty;
        claimedIndices.add(chosen.idx);
        row.used = true;

        // If a closer/confirmed candidate replaced an unconfirmed duplicate incumbent, clear excess incumbents
        // only when no remaining unused qty row explains them
        const unusedMatchingRowsCount = standaloneQtyRows.filter(
          (other, oIdx) =>
            oIdx > rowIdx &&
            !other.used &&
            other.qty === row.qty &&
            Math.abs(other.expectedTotal - row.expectedTotal) <= 0.03
        ).length;
        const otherIncumbents = candidates.filter(
          (c) => c.idx !== chosen.idx && c.isIncumbent && !c.isConfirmed
        );
        if (otherIncumbents.length > unusedMatchingRowsCount) {
          for (const extra of otherIncumbents.slice(unusedMatchingRowsCount)) {
            result[extra.idx].quantity = 1;
          }
        }
      }
    }
  }

  return result;
}

/**
 * Main Deterministic Local Receipt Parser (Bulgarian-First + Euro-First)
 * Operates instantly on OCR text without requiring Gemini API calls.
 */
export function parseReceiptTextLocally(rawText: string): ParsedReceiptData {
  const lines = cleanLines(rawText);
  const merchantRes = extractMerchant(lines);
  const dateRes = extractDate(lines);
  const currency = extractCurrency(rawText);
  const addressRes = extractReceiptAddress(lines, currency);
  const totalResult = extractTotal(lines, currency);
  const expectedItemsCount = extractExpectedItemsCount(lines);
  const extracted = extractItems(lines, totalResult.total, currency);
  let items = extracted.items;
  let discountTotal = extracted.discountTotal;
  let unattachedDiscountTotal = extracted.unattachedDiscountTotal;

  let finalTotal = totalResult.total;
  let finalConfidence = totalResult.confidence;
  let finalRule = totalResult.matchedLine;

  // Reconcile 2025/2026 Bulgarian dual-display receipts where items were printed in BGN and footer shows EUR total (ratio ≈ 1.95583)
  if (currency === "€" && finalTotal > 0 && items.length >= 2) {
    const rawItemsSum = items.reduce((sum, item) => sum + (item.finalPrice ?? item.price), 0);
    const netRawSum = Math.max(0, rawItemsSum - unattachedDiscountTotal);
    const BGN_PER_EUR = 1.95583;
    const itemsAreBgnVsEurTotal =
      Math.abs(rawItemsSum / finalTotal - BGN_PER_EUR) < 0.04 ||
      (unattachedDiscountTotal > 0 && Math.abs(netRawSum / finalTotal - BGN_PER_EUR) < 0.04);

    if (itemsAreBgnVsEurTotal) {
      items = items.map((it) => {
        const nextPrice = parseFloat((it.price / BGN_PER_EUR).toFixed(2));
        if (it.discount && it.discount > 0 && it.originalPrice !== undefined) {
          const nextOrig = parseFloat((it.originalPrice / BGN_PER_EUR).toFixed(2));
          const nextDisc = parseFloat((it.discount / BGN_PER_EUR).toFixed(2));
          const nextFinal = parseFloat(Math.max(0, nextOrig - nextDisc).toFixed(2));
          return {
            ...it,
            originalPrice: nextOrig,
            discount: nextDisc,
            finalPrice: nextFinal,
            price: nextFinal,
          };
        }
        return {
          ...it,
          price: nextPrice,
        };
      });
      if (discountTotal > 0) {
        discountTotal = parseFloat((discountTotal / BGN_PER_EUR).toFixed(2));
      }
      if (unattachedDiscountTotal > 0) {
        unattachedDiscountTotal = parseFloat((unattachedDiscountTotal / BGN_PER_EUR).toFixed(2));
      }
      finalRule = `${finalRule || "EUR Total"} (reconciled BGN item lines ÷ 1.95583)`;
    } else if (
      Math.abs(finalTotal / rawItemsSum - BGN_PER_EUR) < 0.04 ||
      (unattachedDiscountTotal > 0 && netRawSum > 0 && Math.abs(finalTotal / netRawSum - BGN_PER_EUR) < 0.04)
    ) {
      finalTotal = parseFloat((finalTotal / BGN_PER_EUR).toFixed(2));
      finalRule = `${finalRule || "Total"} (converted BGN total ÷ 1.95583 to match EUR items)`;
    }
  }

  if (finalTotal <= 0 && items.length > 0) {
    finalTotal = parseFloat(
      items.reduce((sum, item) => sum + (item.finalPrice ?? item.price), 0).toFixed(2)
    );
    finalConfidence = "medium";
    finalRule = `Sum of ${items.length} extracted items`;
  }

  // Reconcile unattached / subtotal-level receipt discounts (e.g. "Отстъпка 2.00%\n-0.24") into explicit negative Discount item(s)
  const reconciledDiscounts = reconcileReceiptLevelDiscounts(
    items,
    finalTotal,
    rawText,
    currency
  );
  if (reconciledDiscounts.totalAddedDiscount > 0) {
    items = reconciledDiscounts.items;
    const itemizedAttachedDisc = items.reduce((s, it) => s + (it.discount || 0), 0);
    const itemizedNegativeDisc = items
      .filter((it) => (it.finalPrice ?? it.price) < 0)
      .reduce((s, it) => s + Math.abs(it.finalPrice ?? it.price), 0);
    discountTotal = Math.max(
      discountTotal,
      parseFloat((itemizedAttachedDisc + itemizedNegativeDisc).toFixed(2))
    );
    unattachedDiscountTotal = Math.max(
      0,
      parseFloat((unattachedDiscountTotal - reconciledDiscounts.totalAddedDiscount).toFixed(2))
    );
  }

  const validation = validateReceiptTotals(
    items,
    finalTotal,
    expectedItemsCount,
    unattachedDiscountTotal,
    currency
  );
  const notesFormatted = formatReceiptNotes(items, currency);

  const warnings: string[] = [];
  if (finalTotal <= 0) {
    warnings.push(
      "Не беше открита категорична обща сума. Моля, проверете полето за сума."
    );
  } else if (finalConfidence === "low") {
    warnings.push(
      `Сумата (${finalTotal.toFixed(2)} ${currency}) беше избрана автоматично. Моля, проверете дали съвпада.`
    );
  }
  if (validation.isMismatch && validation.warningMessage) {
    warnings.push(validation.warningMessage);
  }
  if (!dateRes.dateDetected && dateRes.fallbackReason) {
    warnings.push(
      "Датата от касовата бележка не беше разчетена — временно е зададена днешната дата."
    );
  }

  console.log("[Receipt Parser] Diagnostics:", {
    lineCount: lines.length,
    currency,
    detectedMerchant: merchantRes.merchantName,
    merchantRule: merchantRes.matchedRule,
    detectedAddress: addressRes.address || null,
    detectedPlaceName: addressRes.placeName || null,
    addressRule: addressRes.matchedRule || null,
    ocrDetectedDate: dateRes.dateDetected ? dateRes.date : null,
    finalDate: dateRes.date,
    dateRule: dateRes.matchedRule,
    dateFallbackReason: dateRes.fallbackReason || null,
    receiptTotal: finalTotal,
    itemsTotal: validation.itemsTotal,
    difference: validation.difference,
    differencePercent: `${validation.differencePercent}%`,
    discountTotal,
    detectedItemsCount: items.length,
    expectedItemsCount: expectedItemsCount ?? null,
    totalRule: finalRule,
    confidence: finalConfidence,
    detectedQuantities: items.map((it) => `${it.quantity} x ${it.name}`),
    detectedItems: items,
  });

  return {
    merchantName: merchantRes.merchantName,
    date: dateRes.date,
    dateDetected: dateRes.dateDetected,
    datePriority: dateRes.priority,
    dateHasTimestamp: dateRes.hasTimestamp,
    dateIsFooter: dateRes.isFooter,
    dateFallbackReason: dateRes.fallbackReason,
    totalAmount: finalTotal,
    itemsTotal: validation.itemsTotal,
    totalDifference: validation.difference,
    totalDifferencePercent: validation.differencePercent,
    totalMismatchWarning: validation.warningMessage,
    expectedItemsCount,
    discountTotal: discountTotal > 0 ? discountTotal : undefined,
    subtotal: totalResult.subtotal,
    tax: totalResult.tax,
    currency,
    items,
    notesFormatted,
    confidence: finalConfidence,
    matchedRule: finalRule,
    merchantRule: merchantRes.matchedRule,
    dateRule: dateRes.matchedRule,
    detectedAddress: addressRes.address,
    detectedPlaceName: addressRes.placeName,
    addressTier: addressRes.tier,
    addressRule: addressRes.matchedRule,
    locationCandidates: addressRes.candidates,
    warnings,
  };
}
