import { ExpenseCategory, CategoriesStore, BudgetConfig, MonthlyRecord } from "@/types";
import {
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
  CarTaxiFront,
  ShoppingBag,
  CircleHelp,
  CreditCard,
  Phone,
  Wifi,
  Home,
  RefreshCw,
  Repeat,
  Shield,
  Coffee,
  Dumbbell,
  BookOpen,
  Gamepad2,
  Music,
  Baby,
  Stethoscope,
  Laptop,
  Smartphone,
  Flame,
  Tv,
  Landmark,
  Receipt,
  PiggyBank,
  TrendingUp,
  ShoppingCart,
  Wrench,
  Hammer,
  Flower2,
  Plane,
  Camera,
  Luggage,
  Smile,
  Tag,
  Briefcase,
  Users,
  Train,
  Palette,
  Bike,
  Clapperboard,
  Sparkle,
  Wallet,
  Clock,
  Layers,
  RotateCcw,
  Package,
} from "lucide-react";
import {
  userStorage,
  STORAGE_BASE_CATEGORIES,
  STORAGE_BASE_BUDGETS,
  STORAGE_BASE_MONTHLY,
  STORAGE_BASE_INVENTORY_CATEGORIES,
  STORAGE_BASE_HOME_INVENTORY,
} from "./userStorage";

export const STORAGE_KEY_CATEGORIES = "HomeBudget_Categories";

// Comprehensive Icon Map for components
export const AVAILABLE_ICONS_MAP: Record<string, React.ElementType> = {
  // Essentials & Utilities
  Droplets,
  Zap,
  Flame,
  Home,
  Wifi,
  Phone,
  Smartphone,
  Tv,
  Laptop,
  CreditCard,
  Landmark,
  Receipt,
  PiggyBank,
  TrendingUp,
  Wallet,
  Shield,
  RefreshCw,
  Repeat,
  RotateCcw,

  // Food & Dining
  Utensils,
  UtensilsCrossed,
  Coffee,
  ShoppingCart,
  ShoppingBag,

  // Transport & Travel
  Fuel,
  Car,
  Bus,
  Train,
  Plane,
  Bike,
  CarTaxiFront,
  Luggage,

  // Health & Personal Care
  Heart,
  Pill,
  Stethoscope,
  Scissors,
  Sparkles,
  Sparkle,

  // Lifestyle & Entertainment
  Dumbbell,
  Film,
  Clapperboard,
  Music,
  Gamepad2,
  BookOpen,
  Camera,
  Palette,

  // Family, Pets & Home
  Baby,
  PawPrint,
  Shirt,
  Gift,
  GraduationCap,
  Wrench,
  Hammer,
  Flower2,

  // General & Business
  Tag,
  Briefcase,
  Users,
  Smile,
  Clock,
  Layers,
  Package,
  CircleHelp,
};

// Available Color Themes
export interface ColorOption {
  id: string;
  label: string;
  colorClass: string;
  previewBg: string;
}

export const COLOR_OPTIONS: ColorOption[] = [
  { id: "blue", label: "Синьо", colorClass: "bg-blue-100 text-blue-600", previewBg: "bg-blue-500" },
  { id: "indigo", label: "Индиго", colorClass: "bg-indigo-100 text-indigo-600", previewBg: "bg-indigo-500" },
  { id: "purple", label: "Лилаво", colorClass: "bg-purple-100 text-purple-600", previewBg: "bg-purple-500" },
  { id: "fuchsia", label: "Фуксия", colorClass: "bg-fuchsia-100 text-fuchsia-600", previewBg: "bg-fuchsia-500" },
  { id: "pink", label: "Розово", colorClass: "bg-pink-100 text-pink-500", previewBg: "bg-pink-500" },
  { id: "rose", label: "Рубин", colorClass: "bg-rose-100 text-rose-600", previewBg: "bg-rose-500" },
  { id: "red", label: "Червено", colorClass: "bg-red-100 text-red-600", previewBg: "bg-red-500" },
  { id: "orange", label: "Оранжево", colorClass: "bg-orange-100 text-orange-600", previewBg: "bg-orange-500" },
  { id: "amber", label: "Кехлибар", colorClass: "bg-amber-100 text-amber-600", previewBg: "bg-amber-500" },
  { id: "yellow", label: "Жълто", colorClass: "bg-yellow-100 text-yellow-600", previewBg: "bg-yellow-500" },
  { id: "emerald", label: "Изумруд", colorClass: "bg-emerald-100 text-emerald-600", previewBg: "bg-emerald-500" },
  { id: "teal", label: "Тюркоаз", colorClass: "bg-teal-100 text-teal-600", previewBg: "bg-teal-500" },
  { id: "cyan", label: "Циан", colorClass: "bg-cyan-100 text-cyan-600", previewBg: "bg-cyan-500" },
  { id: "sky", label: "Небесно", colorClass: "bg-sky-100 text-sky-600", previewBg: "bg-sky-500" },
  { id: "slate", label: "Сиво", colorClass: "bg-slate-100 text-slate-600", previewBg: "bg-slate-500" },
  { id: "zinc", label: "Тъмно сиво", colorClass: "bg-zinc-100 text-zinc-700", previewBg: "bg-zinc-600" },
];

const DARK_CATEGORY_BADGE_MAP: Record<string, string> = {
  blue: "dark:bg-blue-950/90 dark:text-blue-300 dark:ring-1 dark:ring-blue-800/70",
  indigo: "dark:bg-indigo-950/90 dark:text-indigo-300 dark:ring-1 dark:ring-indigo-800/70",
  purple: "dark:bg-purple-950/90 dark:text-purple-300 dark:ring-1 dark:ring-purple-800/70",
  fuchsia: "dark:bg-fuchsia-950/90 dark:text-fuchsia-300 dark:ring-1 dark:ring-fuchsia-800/70",
  pink: "dark:bg-pink-950/90 dark:text-pink-300 dark:ring-1 dark:ring-pink-800/70",
  rose: "dark:bg-rose-950/90 dark:text-rose-300 dark:ring-1 dark:ring-rose-800/70",
  red: "dark:bg-red-950/90 dark:text-red-300 dark:ring-1 dark:ring-red-800/70",
  orange: "dark:bg-orange-950/90 dark:text-orange-300 dark:ring-1 dark:ring-orange-800/70",
  amber: "dark:bg-amber-950/90 dark:text-amber-300 dark:ring-1 dark:ring-amber-800/70",
  yellow: "dark:bg-yellow-950/90 dark:text-yellow-300 dark:ring-1 dark:ring-yellow-800/70",
  emerald: "dark:bg-emerald-950/90 dark:text-emerald-300 dark:ring-1 dark:ring-emerald-800/70",
  teal: "dark:bg-teal-950/90 dark:text-teal-300 dark:ring-1 dark:ring-teal-800/70",
  cyan: "dark:bg-cyan-950/90 dark:text-cyan-300 dark:ring-1 dark:ring-cyan-800/70",
  sky: "dark:bg-sky-950/90 dark:text-sky-300 dark:ring-1 dark:ring-sky-800/70",
  slate: "dark:bg-slate-800 dark:text-slate-200 dark:ring-1 dark:ring-slate-600/80",
  zinc: "dark:bg-zinc-800 dark:text-zinc-200 dark:ring-1 dark:ring-zinc-600/80",
};

export function getCategoryBadgeClasses(colorClass?: string): string {
  if (!colorClass) {
    return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:ring-1 dark:ring-slate-600/80";
  }
  if (colorClass.includes("dark:")) {
    return colorClass;
  }
  for (const [hue, darkClasses] of Object.entries(DARK_CATEGORY_BADGE_MAP)) {
    if (colorClass.includes(`bg-${hue}-`) || colorClass.includes(`text-${hue}-`)) {
      return `${colorClass} ${darkClasses}`;
    }
  }
  return `${colorClass} dark:bg-slate-800 dark:text-slate-200 dark:ring-1 dark:ring-slate-600/80`;
}

// Predefined Initial Categories
export const DEFAULT_CATEGORIES: ExpenseCategory[] = [
  { id: "water", name: "Вода", iconName: "Droplets", colorClass: "bg-blue-100 text-blue-500" },
  { id: "electricity", name: "Ток", iconName: "Zap", colorClass: "bg-yellow-100 text-yellow-600" },
  { id: "fuel", name: "Гориво", iconName: "Fuel", colorClass: "bg-red-100 text-red-500" },
  { id: "car", name: "Кола", iconName: "Car", colorClass: "bg-zinc-100 text-zinc-600" },
  { id: "food", name: "Храна", iconName: "Utensils", colorClass: "bg-orange-100 text-orange-500" },
  { id: "hair", name: "Фризьор", iconName: "Scissors", colorClass: "bg-purple-100 text-purple-500" },
  { id: "restaurant", name: "Ресторант", iconName: "UtensilsCrossed", colorClass: "bg-yellow-100 text-yellow-600" },
  { id: "cinema", name: "Кино", iconName: "Film", colorClass: "bg-indigo-100 text-indigo-500" },
  { id: "pharmacy", name: "Аптека", iconName: "Pill", colorClass: "bg-emerald-100 text-emerald-600" },
  { id: "pets", name: "Домашни любимци", iconName: "PawPrint", colorClass: "bg-amber-100 text-amber-600" },
  { id: "cleaning", name: "Почистване", iconName: "Sparkles", colorClass: "bg-cyan-100 text-cyan-500" },
  { id: "clothes", name: "Дрехи", iconName: "Shirt", colorClass: "bg-pink-100 text-pink-500" },
  { id: "cosmetics", name: "Козметика", iconName: "Heart", colorClass: "bg-rose-100 text-rose-500" },
  { id: "gifts", name: "Подаръци", iconName: "Gift", colorClass: "bg-fuchsia-100 text-fuchsia-500" },
  { id: "education", name: "Образование", iconName: "GraduationCap", colorClass: "bg-blue-100 text-blue-500" },
  { id: "health", name: "Здраве", iconName: "Heart", colorClass: "bg-red-50 text-red-600" },
  { id: "transport", name: "Транспорт", iconName: "Bus", colorClass: "bg-slate-100 text-slate-600" },
  { id: "taxi", name: "Такси и услуги", iconName: "Receipt", colorClass: "bg-yellow-50 text-yellow-600" },
  { id: "other", name: "Други", iconName: "ShoppingBag", colorClass: "bg-emerald-100 text-emerald-500" },
];

// Predefined Income Categories
export const DEFAULT_INCOME_CATEGORIES: ExpenseCategory[] = [
  { id: "salary", name: "Заплата", iconName: "Briefcase", colorClass: "bg-emerald-100 text-emerald-600" },
  { id: "bonus", name: "Бонус", iconName: "Sparkles", colorClass: "bg-amber-100 text-amber-600" },
  { id: "freelance", name: "Фрийланс", iconName: "Laptop", colorClass: "bg-blue-100 text-blue-600" },
  { id: "dividends", name: "Дивиденти", iconName: "TrendingUp", colorClass: "bg-purple-100 text-purple-600" },
  { id: "rental", name: "Наем", iconName: "Home", colorClass: "bg-teal-100 text-teal-600" },
  { id: "interest", name: "Лихви", iconName: "Landmark", colorClass: "bg-indigo-100 text-indigo-600" },
  { id: "gift", name: "Подарък", iconName: "Gift", colorClass: "bg-pink-100 text-pink-500" },
  { id: "refund", name: "Възстановяване", iconName: "RotateCcw", colorClass: "bg-cyan-100 text-cyan-600" },
  { id: "other_income", name: "Други", iconName: "Wallet", colorClass: "bg-slate-100 text-slate-600" },
];

// Predefined Home Inventory Categories (Warehouse)
export const DEFAULT_INVENTORY_CATEGORIES: ExpenseCategory[] = [
  { id: "inv_food", name: "Храна", iconName: "Utensils", colorClass: "bg-orange-100 text-orange-500" },
  { id: "inv_beverages", name: "Напитки", iconName: "Droplets", colorClass: "bg-sky-100 text-sky-600" },
  { id: "inv_coffee", name: "Кафе", iconName: "Coffee", colorClass: "bg-amber-100 text-amber-800" },
  { id: "inv_cleaning", name: "Почистващи препарати", iconName: "Sparkles", colorClass: "bg-cyan-100 text-cyan-500" },
  { id: "inv_bathroom", name: "Консумативи за баня", iconName: "Sparkle", colorClass: "bg-teal-100 text-teal-600" },
  { id: "inv_medicines", name: "Лекарства", iconName: "Pill", colorClass: "bg-emerald-100 text-emerald-600" },
  { id: "inv_pets", name: "За домашни любимци", iconName: "PawPrint", colorClass: "bg-amber-100 text-amber-600" },
  { id: "inv_baby", name: "Бебешки продукти", iconName: "Baby", colorClass: "bg-pink-100 text-pink-500" },
  { id: "inv_electronics", name: "Електроника", iconName: "Laptop", colorClass: "bg-blue-100 text-blue-600" },
  { id: "inv_other", name: "Други", iconName: "Package", colorClass: "bg-slate-100 text-slate-600" },
];

/**
 * Smart AI Icon and Color Matcher
 * Uses semantic matching rules across Bulgarian and English keywords
 * to automatically assign the best matching Lucide icon and complementary color.
 */
export function getAiSuggestedIconAndColor(categoryName: string): {
  iconName: string;
  colorClass: string;
  keywordMatched?: string;
} {
  const norm = categoryName.trim().toLowerCase();

  // Keyword rules table
  const rules: { keywords: string[]; iconName: string; colorClass: string }[] = [
    // Sports & Fitness
    {
      keywords: ["спорт", "фитнес", "тренировк", "зала", "гимнастик", "йога", "gym", "fitness", "sport", "workout", "бягане", "плуване"],
      iconName: "Dumbbell",
      colorClass: "bg-amber-100 text-amber-700",
    },
    // Coffee & Drinks
    {
      keywords: ["кафе", "чай", "бар", "напитки", "кръчма", "коктейл", "coffee", "tea", "starbucks", "закуска"],
      iconName: "Coffee",
      colorClass: "bg-amber-100 text-amber-800",
    },
    // Restaurants & Food Delivery
    {
      keywords: ["ресторант", "пица", "бургер", "дюнер", "суши", "glovo", "takeaway", "вечеря", "обяд", "заведение", "скара", "сладкарниц", "ресторанти"],
      iconName: "UtensilsCrossed",
      colorClass: "bg-orange-100 text-orange-600",
    },
    // Groceries & Food Market
    {
      keywords: ["храна", "пазаруване", "супермаркет", "магазин", "лидл", "lidl", "kaufland", "billa", "фантастико", "плодове", "зеленчуци", "месо", "хляб", "бакалия", "groceries", "market"],
      iconName: "ShoppingCart",
      colorClass: "bg-emerald-100 text-emerald-600",
    },
    // Fuel & Gas
    {
      keywords: ["гориво", "бензин", "нафта", "газ", "дизел", "зареждане", "fuel", "petrol", "shell", "omv", "lukoil"],
      iconName: "Fuel",
      colorClass: "bg-red-100 text-red-600",
    },
    // Car & Auto Service
    {
      keywords: ["кола", "авто", "сервиз", "гуми", "паркинг", "винетка", "гражданска", "автомивка", "масло", "гараж", "car", "auto", "паркиране"],
      iconName: "Car",
      colorClass: "bg-zinc-100 text-zinc-700",
    },
    // Administrative, Bank, Government & Service Fees (must match before ride-sharing "taxi")
    {
      keywords: [
        "такси и услуги",
        "банкови такси",
        "държавни такси",
        "общински такси",
        "административ",
        "такса",
        "данък",
        "данъци",
        "нотариус",
        "комисион",
      ],
      iconName: "Receipt",
      colorClass: "bg-yellow-50 text-yellow-600",
    },
    // Taxi & Ride Share
    {
      keywords: ["такси", "taxi", "uber", "bolt", "spark", "yellow", "ок супертранс"],
      iconName: "CarTaxiFront",
      colorClass: "bg-yellow-100 text-yellow-700",
    },
    // Travel & Vacation & Drones
    {
      keywords: ["дрон", "дронове", "drone", "drones"],
      iconName: "Plane",
      colorClass: "bg-sky-100 text-sky-600",
    },
    {
      keywords: ["пътуван", "екскурзи", "почивк", "ваканци", "хотел", "самолет", "билет", "летище", "курорт", "море", "планина", "travel", "flight", "trip"],
      iconName: "Plane",
      colorClass: "bg-sky-100 text-sky-600",
    },
    // Public Transport
    {
      keywords: ["транспорт", "метро", "автобус", "трамвай", "тролей", "влак", "бдж", "bus", "train", "карти градски"],
      iconName: "Bus",
      colorClass: "bg-slate-100 text-slate-700",
    },
    // Bicycle & Micro-mobility
    {
      keywords: ["колело", "велосипед", "тротинетка", "байк", "bike", "bicycle"],
      iconName: "Bike",
      colorClass: "bg-teal-100 text-teal-600",
    },
    // Gaming & Board Games
    {
      keywords: ["настолни", "игри", "гейминг", "steam", "playstation", "xbox", "nintendo", "game", "gaming", "board"],
      iconName: "Gamepad2",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Collectibles & Hobbies
    {
      keywords: ["колекционер", "колекция", "хоби", "collect", "hobby"],
      iconName: "Layers",
      colorClass: "bg-indigo-100 text-indigo-600",
    },
    // Cinema, Movies & Streaming
    {
      keywords: ["кино", "филм", "netflix", "hbo", "cinema", "movie", "театър", "спектакъл"],
      iconName: "Film",
      colorClass: "bg-indigo-100 text-indigo-600",
    },
    // Entertainment & Leisure
    {
      keywords: ["забавления", "развлечения", "увеселения", "entertainment", "leisure", "fun"],
      iconName: "Sparkles",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Music & Concerts
    {
      keywords: ["музика", "spotify", "apple music", "концерт", "фестивал", "music", "песен"],
      iconName: "Music",
      colorClass: "bg-pink-100 text-pink-600",
    },
    // Books & Education
    {
      keywords: ["книга", "книги", "четене", "книжарница", "учебник", "курс", "курсове", "образование", "училище", "университет", "уроци", "обучение", "book", "education", "study"],
      iconName: "BookOpen",
      colorClass: "bg-blue-100 text-blue-600",
    },
    // Health, Doctors & Dentist
    {
      keywords: ["здраве", "лекар", "болница", "зъболекар", "преглед", "изследвания", "клиника", "стоматолог", "терапия", "health", "doctor", "dentist"],
      iconName: "Stethoscope",
      colorClass: "bg-rose-100 text-rose-600",
    },
    // Pharmacy & Medicine
    {
      keywords: ["аптека", "лекарств", "хапчет", "витамин", "медикамент", "pharmacy", "medicine", "pill"],
      iconName: "Pill",
      colorClass: "bg-emerald-100 text-emerald-600",
    },
    // Hair, Beauty & Barber
    {
      keywords: ["фризьор", "бръснар", "коса", "подстригване", "салон", "hair", "barber", "прическа"],
      iconName: "Scissors",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Cosmetics & Spa
    {
      keywords: ["козметика", "грим", "парфюм", "спа", "маникюр", "педикюр", "масаж", "beauty", "cosmetics", "грижа"],
      iconName: "Sparkles",
      colorClass: "bg-rose-100 text-rose-500",
    },
    // Clothes & Fashion
    {
      keywords: ["дрехи", "обувки", "мода", "яке", "палто", "дънки", "риза", "маратонки", "clothes", "fashion", "shopping"],
      iconName: "Shirt",
      colorClass: "bg-pink-100 text-pink-600",
    },
    // Pets & Animals
    {
      keywords: ["домашни любимци", "куче", "котка", "ветеринар", "зоомагазин", "гранули", "папагал", "pet", "pets", "dog", "cat"],
      iconName: "PawPrint",
      colorClass: "bg-amber-100 text-amber-700",
    },
    // Baby & Kids
    {
      keywords: ["бебе", "дете", "деца", "детска", "памперси", "детски", "играчки", "ясла", "baby", "kid", "kids"],
      iconName: "Baby",
      colorClass: "bg-sky-100 text-sky-500",
    },
    // Gifts & Celebrations
    {
      keywords: ["подарък", "подаръци", "рожден ден", "имен ден", "празник", "сватба", "юбилей", "gift", "presents"],
      iconName: "Gift",
      colorClass: "bg-fuchsia-100 text-fuchsia-600",
    },
    // Home, Rent & Property
    {
      keywords: ["дом", "наем", "квартира", "жилище", "имот", "вход", "домоуправител", "обзавеждане", "мебели", "ikea", "home", "rent"],
      iconName: "Home",
      colorClass: "bg-emerald-100 text-emerald-700",
    },
    // Utilities: Water
    {
      keywords: ["вода", "вик", "софийска вода", "water"],
      iconName: "Droplets",
      colorClass: "bg-blue-100 text-blue-500",
    },
    // Utilities: Electricity
    {
      keywords: ["ток", "електро", "електрохолд", "енерго", "evn", "electricity"],
      iconName: "Zap",
      colorClass: "bg-yellow-100 text-yellow-600",
    },
    // Utilities: Heating & Gas
    {
      keywords: ["парно", "топлофикация", "отопление", "газоподаване", "дърва", "пелети", "heating"],
      iconName: "Flame",
      colorClass: "bg-red-100 text-red-500",
    },
    // Internet & TV
    {
      keywords: ["интернет", "тв", "телевизия", "нет", "кабелна", "цифрова", "wifi", "internet", "a1 net", "vivacom net"],
      iconName: "Wifi",
      colorClass: "bg-cyan-100 text-cyan-600",
    },
    // Mobile Phone
    {
      keywords: ["телефон", "мобилен", "а1", "yettel", "йеттел", "vivacom", "виваком", "план", "phone", "mobile"],
      iconName: "Phone",
      colorClass: "bg-indigo-100 text-indigo-600",
    },
    // Banking & Loans
    {
      keywords: ["кредит", "заем", "вноска", "банка", "лихва", "ипотека", "лизинг", "дск", "fibank", "unicredit", "банкова такса", "bank", "loan", "credit"],
      iconName: "CreditCard",
      colorClass: "bg-blue-100 text-blue-700",
    },
    // Insurance
    {
      keywords: ["застраховка", "каско", "гражданска", "булинс", "дзи", "армеец", "алианц", "живот", "insurance"],
      iconName: "Shield",
      colorClass: "bg-red-100 text-red-600",
    },
    // Utilities & General Bills
    {
      keywords: ["сметки", "битови", "комунални", "сметка", "bills", "utilities"],
      iconName: "Receipt",
      colorClass: "bg-indigo-100 text-indigo-600",
    },
    // Taxes & Government
    {
      keywords: ["данък", "данъци", "нап", "такса смет", "нотариус", "държавна такса", "мито", "tax", "taxes"],
      iconName: "Receipt",
      colorClass: "bg-slate-100 text-slate-700",
    },
    // Subscriptions & Recurring
    {
      keywords: ["абонамент", "месечен абонамент", "подновяване", "членство", "subscription", "recurring"],
      iconName: "RefreshCw",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Repairs & Tools
    {
      keywords: ["ремонт", "майстор", "инструменти", "боя", "строител", "железария", "практикер", "бриколаж", "bauhaus", "bricolage", "repair", "tools"],
      iconName: "Wrench",
      colorClass: "bg-amber-100 text-amber-700",
    },
    // Garden & Plants
    {
      keywords: ["градина", "цветя", "растения", "разсад", "тераса", "garden", "flowers"],
      iconName: "Flower2",
      colorClass: "bg-emerald-100 text-emerald-600",
    },
    // Electronics & Tech
    {
      keywords: ["техника", "компютър", "лаптоп", "монитор", "слушалки", "електроника", "технополис", "техномаркет", "laptop", "pc", "gadgets"],
      iconName: "Laptop",
      colorClass: "bg-blue-100 text-blue-600",
    },
    // Photography & Art
    {
      keywords: ["снимки", "фотография", "камера", "фото", "изкуство", "photo", "camera", "art"],
      iconName: "Camera",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Savings & Investments
    {
      keywords: ["спестяване", "спестявания", "инвестиции", "акции", "фонд", "крипто", "bitcoin", "savings", "invest"],
      iconName: "PiggyBank",
      colorClass: "bg-emerald-100 text-emerald-600",
    },
    // Income: Salary & Wages
    {
      keywords: ["заплата", "възнаграждение", "аванс", "пенсия", "стипендия", "salary", "wage", "payroll", "pension"],
      iconName: "Briefcase",
      colorClass: "bg-emerald-100 text-emerald-600",
    },
    // Income: Bonus & Awards
    {
      keywords: ["бонус", "премия", "награда", "13-та", "bonus", "reward"],
      iconName: "Sparkles",
      colorClass: "bg-amber-100 text-amber-600",
    },
    // Income: Freelance & Consulting
    {
      keywords: ["фрийланс", "хонорар", "проект", "консултация", "услуга", "freelance", "consulting"],
      iconName: "Laptop",
      colorClass: "bg-blue-100 text-blue-600",
    },
    // Income: Dividends & Capital Gains
    {
      keywords: ["дивидент", "дивиденти", "доходност", "печалба", "etf", "dividend", "dividends"],
      iconName: "TrendingUp",
      colorClass: "bg-purple-100 text-purple-600",
    },
    // Income: Interest
    {
      keywords: ["лихва", "лихви", "депозит", "облигации", "interest", "yield"],
      iconName: "Landmark",
      colorClass: "bg-indigo-100 text-indigo-600",
    },
    // Income: Refund & Cashback
    {
      keywords: ["възстановяване", "рефунд", "кешбек", "връщане", "данъчно облекчение", "refund", "cashback"],
      iconName: "RotateCcw",
      colorClass: "bg-cyan-100 text-cyan-600",
    },
  ];

  // Try matching rule keywords
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      if (norm.includes(kw)) {
        return {
          iconName: rule.iconName,
          colorClass: rule.colorClass,
          keywordMatched: kw,
        };
      }
    }
  }

  // Fallback: deterministic smart hash based on characters
  const fallbackIcons = ["Tag", "Sparkles", "ShoppingBag", "Layers", "Smile", "Clock", "Briefcase"];
  const fallbackColors = [
    "bg-indigo-100 text-indigo-600",
    "bg-blue-100 text-blue-600",
    "bg-emerald-100 text-emerald-600",
    "bg-amber-100 text-amber-600",
    "bg-purple-100 text-purple-600",
    "bg-rose-100 text-rose-600",
    "bg-cyan-100 text-cyan-600",
  ];

  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = (hash << 5) - hash + norm.charCodeAt(i);
    hash |= 0;
  }
  const pos = Math.abs(hash);
  const iconName = fallbackIcons[pos % fallbackIcons.length];
  const colorClass = fallbackColors[pos % fallbackColors.length];

  return { iconName, colorClass };
}

/**
 * Normalizes legacy category icon assignments for display without altering historical data records.
 */
export function resolveCategoryDisplayIcon(
  iconName?: string,
  categoryName?: string
): string | undefined {
  if (
    iconName === "CarTaxiFront" &&
    categoryName &&
    categoryName.trim().toLowerCase() === "такси и услуги"
  ) {
    return "Receipt";
  }
  return iconName;
}

/**
 * Loads categories from account-isolated userStorage. If none exist, returns default categories.
 * Automatically preserves any existing custom categories or modifications.
 */
export function loadStoredCategories(): ExpenseCategory[] {
  try {
    const raw = userStorage.getItem(STORAGE_BASE_CATEGORIES);
    if (!raw) {
      return DEFAULT_CATEGORIES;
    }

    const parsed = JSON.parse(raw);
    let loadedList: ExpenseCategory[] = [];

    // Support both CategoriesStore format { expenseCategories: [...] } and plain array [...]
    if (Array.isArray(parsed)) {
      loadedList = parsed;
    } else if (parsed && Array.isArray(parsed.expenseCategories)) {
      loadedList = parsed.expenseCategories;
    }

    if (loadedList.length === 0) {
      return DEFAULT_CATEGORIES;
    }

    // Ensure all predefined default categories exist and migrate legacy "Такси и услуги" icon
    const existingIds = new Set(loadedList.map((c) => c.id));
    const merged = loadedList.map((c) => {
      if (
        c.iconName === "CarTaxiFront" &&
        (c.id === "taxi" || c.name?.trim().toLowerCase() === "такси и услуги")
      ) {
        return { ...c, iconName: "Receipt" };
      }
      return c;
    });

    for (const def of DEFAULT_CATEGORIES) {
      if (!existingIds.has(def.id)) {
        merged.push(def);
        existingIds.add(def.id);
      }
    }

    return merged;
  } catch (err) {
    console.warn("Failed loading categories from storage:", err);
    return DEFAULT_CATEGORIES;
  }
}

/**
 * Saves categories to account-isolated userStorage in a format fully compatible with Backup & Restore.
 */
export function saveStoredCategories(categories: ExpenseCategory[]): void {
  try {
    // Read existing store if available to preserve incomeCategories
    let existingIncomeCategories: ExpenseCategory[] = [];
    try {
      const raw = userStorage.getItem(STORAGE_BASE_CATEGORIES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.incomeCategories)) {
          existingIncomeCategories = parsed.incomeCategories;
        }
      }
    } catch {
      // ignore
    }

    const store: CategoriesStore = {
      expenseCategories: categories,
      incomeCategories: existingIncomeCategories,
    };

    userStorage.setItem(STORAGE_BASE_CATEGORIES, JSON.stringify(store));
    userStorage.markLocalModified();
  } catch (err) {
    console.error("Failed saving categories to storage:", err);
  }
}

function dispatchCategoryBudgetEvents(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("homebudget:categories-updated"));
    window.dispatchEvent(new CustomEvent("homebudget:budgets-updated"));
  } catch {
    // ignore in non-DOM environments
  }
}

function syncLinkedBudgetsOnCategoryRename(
  categoryId: string,
  oldName: string,
  newName: string
): void {
  try {
    const rawBudgets = userStorage.getItem(STORAGE_BASE_BUDGETS);
    if (!rawBudgets) return;
    const parsed = JSON.parse(rawBudgets);
    if (!Array.isArray(parsed)) return;

    const oldNorm = oldName.trim().toLowerCase();
    const updatedBudgetIds = new Set<string>();
    let budgetsChanged = false;

    const updatedBudgets: BudgetConfig[] = parsed.map((b: BudgetConfig) => {
      if (!b || b.id === "total_monthly" || b.categoryName === "__TOTAL_MONTHLY__") {
        return b;
      }
      const bNorm = (b.categoryName || "").trim().toLowerCase();
      const hasMulti = Array.isArray(b.categoryIds);
      const isLinkedInArray = hasMulti && b.categoryIds!.includes(categoryId);
      const isLinkedById = b.categoryId === categoryId || isLinkedInArray;
      const isUnlinkedByOldName = !b.categoryId && (!hasMulti || b.categoryIds!.length === 0) && bNorm === oldNorm;

      if (isLinkedById || isUnlinkedByOldName) {
        const isSingleLinked = !hasMulti || b.categoryIds!.length <= 1;
        // Only update the budget's display name if it is single-linked and matched the old category name;
        // custom budget names and multi-category budget names remain preserved.
        const shouldRenameBudget = isSingleLinked && bNorm === oldNorm;
        if (shouldRenameBudget) {
          updatedBudgetIds.add(b.id);
        }
        if ((shouldRenameBudget && b.categoryName !== newName) || (!hasMulti && b.categoryId !== categoryId)) {
          budgetsChanged = true;
          return {
            ...b,
            categoryId: hasMulti ? (b.categoryIds!.length === 1 ? b.categoryIds![0] : undefined) : categoryId,
            categoryName: shouldRenameBudget ? newName : b.categoryName,
          };
        }
      }
      return b;
    });

    if (budgetsChanged) {
      userStorage.setItem(STORAGE_BASE_BUDGETS, JSON.stringify(updatedBudgets));
    }

    // Keep cached budgetCategoryName synchronized on linked expenses
    if (updatedBudgetIds.size > 0) {
      const rawMonthly = userStorage.getItem(STORAGE_BASE_MONTHLY);
      if (rawMonthly) {
        const monthlyMap = JSON.parse(rawMonthly) as Record<string, MonthlyRecord>;
        let monthlyChanged = false;

        Object.values(monthlyMap).forEach((rec) => {
          if (!rec?.expenses) return;
          if (Array.isArray(rec.expenses.fixed_expenses)) {
            rec.expenses.fixed_expenses = rec.expenses.fixed_expenses.map((item) => {
              if (item.budgetCategoryId && updatedBudgetIds.has(item.budgetCategoryId) && item.budgetCategoryName !== newName) {
                monthlyChanged = true;
                return { ...item, budgetCategoryName: newName };
              }
              return item;
            });
          }
          if (Array.isArray(rec.expenses.additional_expenses)) {
            rec.expenses.additional_expenses = rec.expenses.additional_expenses.map((item) => {
              if (item.budgetCategoryId && updatedBudgetIds.has(item.budgetCategoryId) && item.budgetCategoryName !== newName) {
                monthlyChanged = true;
                return { ...item, budgetCategoryName: newName };
              }
              return item;
            });
          }
        });

        if (monthlyChanged) {
          userStorage.setItem(STORAGE_BASE_MONTHLY, JSON.stringify(monthlyMap));
        }
      }
    }
  } catch (err) {
    console.warn("Failed syncing budgets after category rename:", err);
  }
}

function detachDeletedCategoryFromBudgets(categoryId: string): void {
  try {
    const rawBudgets = userStorage.getItem(STORAGE_BASE_BUDGETS);
    if (!rawBudgets) return;
    const parsed = JSON.parse(rawBudgets);
    if (!Array.isArray(parsed)) return;

    let changed = false;
    const updatedBudgets: BudgetConfig[] = parsed.map((b: BudgetConfig) => {
      if (!b) return b;
      const hadSingle = b.categoryId === categoryId;
      const hadInArray = Array.isArray(b.categoryIds) && b.categoryIds.includes(categoryId);
      if (hadSingle || hadInArray) {
        changed = true;
        const { categoryId: _removed, ...rest } = b;
        if (Array.isArray(b.categoryIds)) {
          const nextIds = b.categoryIds.filter((cid) => cid !== categoryId);
          return {
            ...rest,
            categoryIds: nextIds,
            ...(nextIds.length === 1 ? { categoryId: nextIds[0] } : {}),
          };
        }
        return rest;
      }
      return b;
    });

    if (changed) {
      userStorage.setItem(STORAGE_BASE_BUDGETS, JSON.stringify(updatedBudgets));
    }
  } catch (err) {
    console.warn("Failed detaching deleted category from budgets:", err);
  }
}

/**
 * Add a new category (creates unique id, uses smart AI defaults if not provided)
 */
export function addCategoryToStorage(category: Partial<ExpenseCategory> & { name: string }): ExpenseCategory[] {
  const current = loadStoredCategories();
  const trimmedName = category.name.trim();
  if (!trimmedName) return current;

  const existing = current.find(
    (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase()
  );
  if (existing) {
    return current;
  }

  // AI-suggest icon and color if not provided
  const aiSuggestion = getAiSuggestedIconAndColor(trimmedName);

  const newCategory: ExpenseCategory = {
    id: category.id || `cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: trimmedName,
    iconName: category.iconName || aiSuggestion.iconName,
    colorClass: category.colorClass || aiSuggestion.colorClass,
    isCustom: true,
  };

  const updated = [...current, newCategory];
  saveStoredCategories(updated);
  dispatchCategoryBudgetEvents();
  return updated;
}

/**
 * Update an existing category by ID and automatically propagate renames to linked budgets
 */
export function updateCategoryInStorage(
  categoryId: string,
  updates: Partial<Pick<ExpenseCategory, "name" | "iconName" | "colorClass">>
): ExpenseCategory[] {
  const current = loadStoredCategories();
  const previousCat = current.find((cat) => cat.id === categoryId);
  const newName = updates.name ? updates.name.trim() : previousCat?.name;

  const updated = current.map((cat) => {
    if (cat.id === categoryId) {
      return {
        ...cat,
        ...updates,
        name: newName || cat.name,
      };
    }
    return cat;
  });

  saveStoredCategories(updated);

  if (previousCat && newName && previousCat.name.trim() !== newName) {
    syncLinkedBudgetsOnCategoryRename(categoryId, previousCat.name, newName);
  }

  dispatchCategoryBudgetEvents();
  return updated;
}

/**
 * Delete a category by ID from storage and detach stale categoryId from linked budgets
 */
export function deleteCategoryFromStorage(categoryId: string): ExpenseCategory[] {
  const current = loadStoredCategories();
  const updated = current.filter((cat) => cat.id !== categoryId);
  saveStoredCategories(updated);
  detachDeletedCategoryFromBudgets(categoryId);
  dispatchCategoryBudgetEvents();
  return updated;
}

/**
 * Loads income categories from account-isolated userStorage. Returns DEFAULT_INCOME_CATEGORIES if empty.
 */
export function loadStoredIncomeCategories(): ExpenseCategory[] {
  try {
    const raw = userStorage.getItem(STORAGE_BASE_CATEGORIES);
    if (!raw) {
      return DEFAULT_INCOME_CATEGORIES;
    }

    const parsed = JSON.parse(raw);
    let loadedList: ExpenseCategory[] = [];

    if (parsed && Array.isArray(parsed.incomeCategories)) {
      loadedList = parsed.incomeCategories;
    }

    if (loadedList.length === 0) {
      return DEFAULT_INCOME_CATEGORIES;
    }

    const existingIds = new Set(loadedList.map((c) => c.id));
    const merged = [...loadedList];

    for (const def of DEFAULT_INCOME_CATEGORIES) {
      if (!existingIds.has(def.id)) {
        merged.push(def);
        existingIds.add(def.id);
      }
    }

    return merged;
  } catch (err) {
    console.warn("Failed loading income categories from storage:", err);
    return DEFAULT_INCOME_CATEGORIES;
  }
}

/**
 * Saves income categories to account-isolated userStorage while preserving existing expenseCategories.
 */
export function saveStoredIncomeCategories(incomeCategories: ExpenseCategory[]): void {
  try {
    let existingExpenseCategories: ExpenseCategory[] = DEFAULT_CATEGORIES;
    try {
      const raw = userStorage.getItem(STORAGE_BASE_CATEGORIES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          existingExpenseCategories = parsed;
        } else if (parsed && Array.isArray(parsed.expenseCategories)) {
          existingExpenseCategories = parsed.expenseCategories;
        }
      }
    } catch {
      // ignore
    }

    const store: CategoriesStore = {
      expenseCategories: existingExpenseCategories,
      incomeCategories,
    };

    userStorage.setItem(STORAGE_BASE_CATEGORIES, JSON.stringify(store));
    userStorage.markLocalModified();
  } catch (err) {
    console.error("Failed saving income categories to storage:", err);
  }
}

export function addIncomeCategoryToStorage(
  category: Partial<ExpenseCategory> & { name: string }
): ExpenseCategory[] {
  const current = loadStoredIncomeCategories();
  const trimmedName = category.name.trim();
  if (!trimmedName) return current;

  const existing = current.find(
    (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase()
  );
  if (existing) {
    return current;
  }

  const aiSuggestion = getAiSuggestedIconAndColor(trimmedName);

  const newCategory: ExpenseCategory = {
    id:
      category.id ||
      `inc_cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: trimmedName,
    iconName: category.iconName || aiSuggestion.iconName,
    colorClass: category.colorClass || aiSuggestion.colorClass,
    isCustom: true,
  };

  const updated = [...current, newCategory];
  saveStoredIncomeCategories(updated);
  dispatchCategoryBudgetEvents();
  return updated;
}

export function updateIncomeCategoryInStorage(
  categoryId: string,
  updates: Partial<Pick<ExpenseCategory, "name" | "iconName" | "colorClass">>
): ExpenseCategory[] {
  const current = loadStoredIncomeCategories();
  const updated = current.map((cat) => {
    if (cat.id === categoryId) {
      return {
        ...cat,
        ...updates,
        name: updates.name ? updates.name.trim() : cat.name,
      };
    }
    return cat;
  });

  saveStoredIncomeCategories(updated);
  dispatchCategoryBudgetEvents();
  return updated;
}

export function deleteIncomeCategoryFromStorage(categoryId: string): ExpenseCategory[] {
  const current = loadStoredIncomeCategories();
  const updated = current.filter((cat) => cat.id !== categoryId);
  saveStoredIncomeCategories(updated);
  dispatchCategoryBudgetEvents();
  return updated;
}

export const HOME_INVENTORY_CATEGORIES_UPDATED_EVENT =
  "homebudget:inventory-categories-updated";

function dispatchInventoryCategoryEvents(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_CATEGORIES_UPDATED_EVENT));
    window.dispatchEvent(new CustomEvent("homebudget:home-inventory-updated"));
  } catch {
    // ignore in non-DOM environments
  }
}

export function loadStoredInventoryCategories(
  specificUid?: string
): ExpenseCategory[] {
  try {
    const raw = userStorage.getItem(STORAGE_BASE_INVENTORY_CATEGORIES, specificUid);
    if (!raw) {
      return DEFAULT_INVENTORY_CATEGORIES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return DEFAULT_INVENTORY_CATEGORIES;
  } catch (err) {
    console.warn("Failed loading inventory categories from storage:", err);
    return DEFAULT_INVENTORY_CATEGORIES;
  }
}

export function saveStoredInventoryCategories(
  categories: ExpenseCategory[],
  specificUid?: string
): void {
  try {
    const targetUid = specificUid || userStorage.getActiveUid();
    userStorage.setItem(
      STORAGE_BASE_INVENTORY_CATEGORIES,
      JSON.stringify(categories),
      targetUid
    );
    userStorage.markLocalModified(targetUid);
  } catch (err) {
    console.error("Failed saving inventory categories to storage:", err);
  }
}

function syncInventoryItemsOnCategoryChange(
  categoryId: string,
  action: "rename" | "delete",
  newName?: string,
  specificUid?: string
): void {
  try {
    const targetUid = specificUid || userStorage.getActiveUid();
    const raw = userStorage.getItem(STORAGE_BASE_HOME_INVENTORY, targetUid);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;

    let changed = false;
    const updated = parsed.map((item: any) => {
      if (!item || item.categoryId !== categoryId) return item;
      changed = true;
      if (action === "rename" && newName) {
        return {
          ...item,
          categoryName: newName,
          updatedAt: new Date().toISOString(),
        };
      }
      const { categoryId: _removedId, categoryName: _removedName, ...rest } = item;
      return {
        ...rest,
        updatedAt: new Date().toISOString(),
      };
    });

    if (changed) {
      userStorage.setItem(
        STORAGE_BASE_HOME_INVENTORY,
        JSON.stringify(updated),
        targetUid
      );
      userStorage.markLocalModified(targetUid);
    }
  } catch (err) {
    console.warn("Failed syncing inventory items after category change:", err);
  }
}

export function addInventoryCategoryToStorage(
  category: Partial<ExpenseCategory> & { name: string },
  specificUid?: string
): ExpenseCategory[] {
  const current = loadStoredInventoryCategories(specificUid);
  const trimmedName = category.name.trim();
  if (!trimmedName) return current;

  const existing = current.find(
    (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase()
  );
  if (existing) {
    return current;
  }

  const aiSuggestion = getAiSuggestedIconAndColor(trimmedName);

  const newCategory: ExpenseCategory = {
    id:
      category.id ||
      `inv_cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: trimmedName,
    iconName: category.iconName || aiSuggestion.iconName,
    colorClass: category.colorClass || aiSuggestion.colorClass,
    isCustom: true,
  };

  const updated = [...current, newCategory];
  saveStoredInventoryCategories(updated, specificUid);
  dispatchInventoryCategoryEvents();
  return updated;
}

export function updateInventoryCategoryInStorage(
  categoryId: string,
  updates: Partial<Pick<ExpenseCategory, "name" | "iconName" | "colorClass">>,
  specificUid?: string
): ExpenseCategory[] {
  const current = loadStoredInventoryCategories(specificUid);
  const previousCat = current.find((cat) => cat.id === categoryId);
  const newName = updates.name ? updates.name.trim() : previousCat?.name;

  const updated = current.map((cat) => {
    if (cat.id === categoryId) {
      return {
        ...cat,
        ...updates,
        name: newName || cat.name,
      };
    }
    return cat;
  });

  saveStoredInventoryCategories(updated, specificUid);

  if (previousCat && newName && previousCat.name.trim() !== newName) {
    syncInventoryItemsOnCategoryChange(categoryId, "rename", newName, specificUid);
  }

  dispatchInventoryCategoryEvents();
  return updated;
}

export function deleteInventoryCategoryFromStorage(
  categoryId: string,
  specificUid?: string
): ExpenseCategory[] {
  const current = loadStoredInventoryCategories(specificUid);
  const updated = current.filter((cat) => cat.id !== categoryId);
  saveStoredInventoryCategories(updated, specificUid);
  syncInventoryItemsOnCategoryChange(categoryId, "delete", undefined, specificUid);
  dispatchInventoryCategoryEvents();
  return updated;
}

export function suggestInventoryCategoryForName(
  productName: string,
  availableCategories?: ExpenseCategory[]
): ExpenseCategory | undefined {
  const cats = availableCategories || loadStoredInventoryCategories();
  if (cats.length === 0) return undefined;
  const q = (productName || "").trim().toLowerCase();
  if (!q) return cats.find((c) => c.id === "inv_other") || cats[0];

  const rules: { targetId: string; keywords: string[] }[] = [
    {
      targetId: "inv_coffee",
      keywords: ["кафе", "coffee", "espresso", "nescafe", "lavazza", "jacobs", "капсули", "capsules"],
    },
    {
      targetId: "inv_beverages",
      keywords: ["вода", "сок", "бира", "вино", "кола", "чай", "напитк", "water", "juice", "soda", "beer", "tea", "beverage"],
    },
    {
      targetId: "inv_medicines",
      keywords: ["ибупрофен", "аспирин", "парацетамол", "витамин", "лекар", "сироп", "хапче", "нурофен", "аналгин", "medicine", "pill", "tablet", "vitamin", "ibuprofen"],
    },
    {
      targetId: "inv_cleaning",
      keywords: ["препарат", "прах", "веро", "белина", "омекотител", "гел за пране", "почиств", "капсули за съд", "detergent", "bleach", "cleaner", "soap", "dish", "ariel", "persil", "domestos"],
    },
    {
      targetId: "inv_bathroom",
      keywords: ["тоалетна хартия", "шампоан", "душ гел", "паста за зъби", "четка за зъби", "сапун", "салфетки", "баня", "toilet paper", "shampoo", "toothpaste", "bathroom", "tissue"],
    },
    {
      targetId: "inv_pets",
      keywords: ["куче", "котка", "гранули", "пауч", "котешк", "кучешк", "pet", "dog", "cat", "kibble"],
    },
    {
      targetId: "inv_baby",
      keywords: ["памперс", "пелен", "бебе", "пюре", "адаптирано мляко", "diaper", "baby", "wipes", "formula"],
    },
    {
      targetId: "inv_electronics",
      keywords: ["батери", "кабел", "зарядн", "крушк", "usb", "hdmi", "електрон", "battery", "cable", "charger", "bulb", "electronics"],
    },
    {
      targetId: "inv_food",
      keywords: ["мляко", "хляб", "сирене", "кашкавал", "яйца", "ориз", "брашно", "месо", "масло", "захар", "олио", "плод", "зеленч", "milk", "bread", "cheese", "eggs", "rice", "meat", "pasta", "food"],
    },
  ];

  for (const rule of rules) {
    if (rule.keywords.some((kw) => q.includes(kw))) {
      const matched = cats.find((c) => c.id === rule.targetId);
      if (matched) return matched;
    }
  }

  return cats.find((c) => c.id === "inv_other") || cats[0];
}
