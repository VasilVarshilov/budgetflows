import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Zap,
  Calendar,
  CalendarDays,
  LayoutDashboard,
  PieChart,
  PiggyBank,
  FolderArchive,
  Loader2,
  Target,
  Sparkles,
  ChevronRight,
  X,
  SlidersHorizontal,
  Banknote,
  Package,
  Settings,
} from "lucide-react";

// Components
import { DashboardTab } from "@/components/dashboard/DashboardTab";
import { ElectricityTab } from "@/components/electricity/ElectricityTab";
import { MonthlyExpensesTab } from "@/components/monthly/MonthlyExpensesTab";
import { IncomeTab } from "@/components/income/IncomeTab";
import { CalendarTab } from "@/components/calendar/CalendarTab";
import { MonthlyReportsTab } from "@/components/reports/MonthlyReportsTab";
import { SavingsTab } from "@/components/savings/SavingsTab";
import { BackupRestoreSection } from "@/components/backup/BackupRestoreSection";
import { BudgetManagementTab } from "@/components/budgets/BudgetManagementTab";
import { AiAnalysisTab } from "@/components/analysis/AiAnalysisTab";
import { HomeInventoryTab, type InventoryQuickFilter } from "@/components/inventory/HomeInventoryTab";
import { SubscriptionUsageSection, type SettingsSubTab } from "@/components/subscription/SubscriptionUsageSection";
import { LegalDocumentModal } from "@/components/legal/LegalDocumentModal";
import { PrivacyUpdateBanner } from "@/components/legal/PrivacyUpdateBanner";
import type { LegalDocKind } from "@/components/legal/legalTypes";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { ThemeProvider } from "@/utils/themeContext";
import { SupabaseAuthProvider, useSupabaseAuth, POST_REAUTH_TAB_KEY } from "@/utils/supabaseAuthContext";
import { CloudSyncProvider, useCloudSync } from "@/utils/cloudSyncContext";
import { SubscriptionProvider, useSubscription } from "@/utils/subscriptionContext";
import { DriveRestoreModal } from "@/components/backup/DriveRestoreModal";
import { AuthModal, PasswordRecoveryModal } from "@/components/auth/AuthModal";
import { WelcomeAuthScreen } from "@/components/auth/WelcomeAuthScreen";
import { TermsAcceptanceGate } from "@/components/auth/TermsAcceptanceGate";
import { ProfileModal } from "@/components/auth/ProfileModal";
import { CURRENT_TERMS_VERSION } from "@/components/legal/legalTypes";
import {
  PremiumFeatureDialog,
  type PremiumGateVariant,
} from "@/components/subscription/PremiumFeatureDialog";
import {
  BrandHeaderLockup,
  BrandSplashLockup,
  BrandTagline,
  APP_NAME,
  APP_PRODUCTION_URL,
  APP_TAGLINE,
} from "@/components/brand/BrandLogo";
import { AboutModal } from "@/components/brand/AboutModal";
import { SupportModal } from "@/components/brand/SupportModal";
import { Cloud, CloudAlert, CloudOff, Coffee, Crown, DownloadCloud, FlaskConical, Info, Lock, LogOut, Share2, ShieldCheck, UploadCloud, AlertTriangle, UserCheck } from "lucide-react";
import { AdminPortalTab } from "@/components/admin/AdminPortalTab";
import { getOrCreateDeviceId } from "@/storage/supabase/SupabaseCloudLayer";
import { sendDeviceHeartbeat } from "@/utils/adminApi";
import {
  I18nProvider,
  useI18n,
  formatLocalizedMonthYear,
  formatLocalizedDateTime,
} from "@/i18n";

// Utils & Types
import { getCurrentMonthBulgarian } from "@/utils/formatting";
import { createEmptyMonthlyRecord, loadRecurringIncomes, saveRecurringIncomes } from "@/utils/incomeStorage";
import { CalendarEvent, dateKeyToStableIso } from "@/utils/calendarEngine";
import {
  userStorage,
  STORAGE_BASE_MONTHLY,
  STORAGE_BASE_SAVINGS,
  STORAGE_BASE_EXPENSES_MONTH,
  STORAGE_BASE_INCOME_MONTH,
} from "@/utils/userStorage";
import {
  resolveStoredTabMonth,
  saveSelectedTabMonth,
} from "@/utils/tabMonthStorage";
import { toggleRecordCompletion } from "@/utils/expenseStatus";
import { upsertElectricityRecordFromExpense } from "@/utils/electricityStorage";
import {
  applyIncomeToSavingsTransfer,
  IncomeToSavingsTransferInput,
  loadSavingsGoals,
  SAVINGS_GOALS_UPDATED_EVENT,
  saveSavingsGoals,
} from "@/utils/savingsGoalsStorage";
import {
  HOME_INVENTORY_UPDATED_EVENT,
  loadHomeInventory,
  reconcileExpirationMovements,
} from "@/utils/homeInventoryStorage";
import { ensureNewUserDefaults } from "@/utils/newUserDefaults";
import { ensureAndSyncSubscription } from "@/utils/subscriptionStorage";
import { resetPageScrollToTop, smoothScrollToTop } from "@/utils/scrollUtils";
import {
  clearAllNotifications,
  createEmptyNotificationsState,
  deleteNotification,
  dismissNotification,
  dispatchManualBackupNotification,
  loadNotificationsStore,
  MANUAL_BACKUP_NOTIFICATION_EVENT,
  ManualBackupAction,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  reconcileAllNotifications,
  recordBackupSuccessNotification,
  saveNotificationsStore,
} from "@/utils/notificationsEngine";
import {
  filterOutNewlyInsertedRuleDuplicates,
  generateDueRecurringInstances,
  hasRuleOccurrenceInMonth,
  haveRuleDefinitionFieldsChanged,
  isRepeatingFrequency,
  isSubMonthlyFrequency,
  normalizeMonthlyDataConsistency,
  partitionExpensesByRepeat,
  normalizeIncomeByRepeat,
  parseMonthKeyToYearMonth,
  propagateRecurringTemplateToMonthlyData,
  propagateRuleUpdateAcrossMonthlyData,
} from "@/utils/recurrenceEngine";
import {
  AppNotification,
  ExpenseItem,
  IncomeItem,
  MonthlyRecord,
  NotificationsStoreState,
  NotificationTarget,
  OpenRecordTarget,
  RecurringIncomeTemplate,
} from "@/types";

type Tab = "dashboard" | "monthly" | "income" | "calendar" | "electricity" | "reports" | "savings" | "budgets" | "inventory" | "ai-analysis" | "backup" | "settings" | "admin";

interface NavTabConfig {
  id: Tab;
  labelKey: string;
  descriptionKey: string;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
  drawerActiveClass: string;
  drawerIconClass: string;
}

const NAV_TAB_CONFIGS: NavTabConfig[] = [
  {
    id: "dashboard",
    labelKey: "nav.dashboard",
    descriptionKey: "nav.descriptions.dashboard",
    icon: LayoutDashboard,
    accentColor: "text-indigo-600 dark:text-indigo-400",
    drawerActiveClass: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-900",
    drawerIconClass: "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300",
  },
  {
    id: "monthly",
    labelKey: "nav.monthly",
    descriptionKey: "nav.descriptions.monthly",
    icon: Calendar,
    accentColor: "text-blue-600 dark:text-blue-400",
    drawerActiveClass: "bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 font-bold border border-blue-200 dark:border-blue-900",
    drawerIconClass: "bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-300",
  },
  {
    id: "income",
    labelKey: "nav.income",
    descriptionKey: "nav.descriptions.income",
    icon: Banknote,
    accentColor: "text-emerald-600 dark:text-emerald-400",
    drawerActiveClass: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 font-bold border border-emerald-200 dark:border-emerald-900",
    drawerIconClass: "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300",
  },
  {
    id: "savings",
    labelKey: "nav.savings",
    descriptionKey: "nav.descriptions.savings",
    icon: PiggyBank,
    accentColor: "text-emerald-600 dark:text-emerald-400",
    drawerActiveClass: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 font-bold border border-emerald-200 dark:border-emerald-900",
    drawerIconClass: "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300",
  },
  {
    id: "calendar",
    labelKey: "nav.calendar",
    descriptionKey: "nav.descriptions.calendar",
    icon: CalendarDays,
    accentColor: "text-indigo-600 dark:text-indigo-400",
    drawerActiveClass: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-900",
    drawerIconClass: "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300",
  },
  {
    id: "budgets",
    labelKey: "nav.budgets",
    descriptionKey: "nav.descriptions.budgets",
    icon: Target,
    accentColor: "text-rose-600 dark:text-rose-400",
    drawerActiveClass: "bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-bold border border-rose-200 dark:border-rose-900",
    drawerIconClass: "bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300",
  },
  {
    id: "reports",
    labelKey: "nav.reports",
    descriptionKey: "nav.descriptions.reports",
    icon: PieChart,
    accentColor: "text-purple-600 dark:text-purple-400",
    drawerActiveClass: "bg-purple-50 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 font-bold border border-purple-200 dark:border-purple-900",
    drawerIconClass: "bg-purple-100 dark:bg-purple-900/60 text-purple-600 dark:text-purple-300",
  },
  {
    id: "electricity",
    labelKey: "nav.electricity",
    descriptionKey: "nav.descriptions.electricity",
    icon: Zap,
    accentColor: "text-amber-500 dark:text-amber-400",
    drawerActiveClass: "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-900",
    drawerIconClass: "bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300",
  },
  {
    id: "ai-analysis",
    labelKey: "nav.aiAnalysis",
    descriptionKey: "nav.descriptions.aiAnalysis",
    icon: Sparkles,
    accentColor: "text-amber-500 dark:text-amber-400",
    drawerActiveClass: "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-900",
    drawerIconClass: "bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300",
  },
  {
    id: "inventory",
    labelKey: "nav.inventory",
    descriptionKey: "nav.descriptions.inventory",
    icon: Package,
    accentColor: "text-teal-600 dark:text-teal-400",
    drawerActiveClass: "bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 font-bold border border-teal-200 dark:border-teal-900",
    drawerIconClass: "bg-teal-100 dark:bg-teal-900/60 text-teal-600 dark:text-teal-300",
  },
  {
    id: "backup",
    labelKey: "nav.backup",
    descriptionKey: "nav.descriptions.backup",
    icon: FolderArchive,
    accentColor: "text-slate-600 dark:text-slate-300",
    drawerActiveClass: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-900",
    drawerIconClass: "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300",
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    descriptionKey: "nav.descriptions.settings",
    icon: Settings,
    accentColor: "text-indigo-600 dark:text-indigo-400",
    drawerActiveClass: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-900",
    drawerIconClass: "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300",
  },
];

const ADMIN_NAV_TAB_CONFIG: NavTabConfig = {
  id: "admin",
  labelKey: "nav.admin",
  descriptionKey: "nav.descriptions.admin",
  icon: ShieldCheck,
  accentColor: "text-indigo-600 dark:text-indigo-400",
  drawerActiveClass: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-900",
  drawerIconClass: "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300",
};

const MOBILE_PRIMARY_TABS = NAV_TAB_CONFIGS.slice(0, 5);
const MOBILE_MORE_TABS = NAV_TAB_CONFIGS.slice(5);

const readStoredTabMonth = (baseKey: string, specificUid?: string): string => {
  return resolveStoredTabMonth(baseKey, specificUid).monthKey;
};

const AppContent: React.FC = () => {
  const { language, t } = useI18n();
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [calendarInitialDate, setCalendarInitialDate] = useState<string | null>(null);
  const [pendingRecordTarget, setPendingRecordTarget] = useState<OpenRecordTarget | null>(null);
  const [pendingInventoryFilter, setPendingInventoryFilter] = useState<{
    filter: InventoryQuickFilter;
    categoryId?: string;
    nonce: number;
  } | null>(null);
  const [defaultCurrentMonth] = useState(() => getCurrentMonthBulgarian());
  const [expensesSelectedMonth, setExpensesSelectedMonthState] = useState(() =>
    readStoredTabMonth(STORAGE_BASE_EXPENSES_MONTH)
  );
  const [incomeSelectedMonth, setIncomeSelectedMonthState] = useState(() =>
    readStoredTabMonth(STORAGE_BASE_INCOME_MONTH)
  );
  const updateExpensesSelectedMonth = useCallback((nextMonth: string) => {
    setExpensesSelectedMonthState(nextMonth);
    saveSelectedTabMonth(STORAGE_BASE_EXPENSES_MONTH, nextMonth);
  }, []);
  const updateIncomeSelectedMonth = useCallback((nextMonth: string) => {
    setIncomeSelectedMonthState(nextMonth);
    saveSelectedTabMonth(STORAGE_BASE_INCOME_MONTH, nextMonth);
  }, []);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isGlobalRestoreModalOpen, setIsGlobalRestoreModalOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [legalModalDoc, setLegalModalDoc] = useState<LegalDocKind | null>(() => {
    if (typeof window === "undefined") return null;
    const param = new URLSearchParams(window.location.search).get("legal");
    return param === "privacy" || param === "terms" ? param : null;
  });
  const [settingsSection, setSettingsSection] = useState<SettingsSubTab>("subscription");
  const [shareCopied, setShareCopied] = useState(false);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const mainContentRef = useRef<HTMLElement | null>(null);
  const pendingRecordTargetRef = useRef<OpenRecordTarget | null>(null);
  pendingRecordTargetRef.current = pendingRecordTarget;
  const activeTabRef = useRef<Tab>(activeTab);
  activeTabRef.current = activeTab;

  const handleCloseLegalModal = useCallback(() => {
    setLegalModalDoc(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("legal")) {
        url.searchParams.delete("legal");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
    }
  }, []);

  useEffect(() => {
    const handleOpenLegalEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ doc?: LegalDocKind }>).detail;
      if (detail?.doc === "privacy" || detail?.doc === "terms") {
        setLegalModalDoc(detail.doc);
      }
    };
    window.addEventListener("budgetflows:open-legal", handleOpenLegalEvent);
    return () => {
      window.removeEventListener("budgetflows:open-legal", handleOpenLegalEvent);
    };
  }, []);

  // Ensure initial branding splash remains visible for at least 2.4s while app initializes in parallel
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMinSplashElapsed(true);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, []);

  // Lock background document scrolling cleanly while Mobile "More" drawer is open
  // so iOS Safari / Android Chrome never chain scroll or bounce back upward
  useLayoutEffect(() => {
    if (!isMobileMoreOpen || typeof window === "undefined") return;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;
    const tabWhenOpened = activeTabRef.current;
    const bodyStyle = document.body.style;
    const htmlStyle = document.documentElement.style;
    const prevBodyPosition = bodyStyle.position;
    const prevBodyTop = bodyStyle.top;
    const prevBodyLeft = bodyStyle.left;
    const prevBodyRight = bodyStyle.right;
    const prevBodyWidth = bodyStyle.width;
    const prevBodyOverflow = bodyStyle.overflow;
    const prevBodyOverscroll = bodyStyle.overscrollBehavior;
    const prevHtmlOverscroll = htmlStyle.overscrollBehavior;

    bodyStyle.position = "fixed";
    bodyStyle.top = `-${savedScrollY}px`;
    bodyStyle.left = "0";
    bodyStyle.right = "0";
    bodyStyle.width = "100%";
    bodyStyle.overflow = "hidden";
    bodyStyle.overscrollBehavior = "none";
    htmlStyle.overscrollBehavior = "none";

    return () => {
      bodyStyle.position = prevBodyPosition;
      bodyStyle.top = prevBodyTop;
      bodyStyle.left = prevBodyLeft;
      bodyStyle.right = prevBodyRight;
      bodyStyle.width = prevBodyWidth;
      bodyStyle.overflow = prevBodyOverflow;
      bodyStyle.overscrollBehavior = prevBodyOverscroll;
      htmlStyle.overscrollBehavior = prevHtmlOverscroll;
      if (tabWhenOpened === activeTabRef.current && savedScrollY > 0) {
        window.scrollTo({ top: savedScrollY, left: 0, behavior: "auto" });
      }
    };
  }, [isMobileMoreOpen]);

  // Reset scroll to the top whenever switching tabs so each tab behaves like a separate screen
  useLayoutEffect(() => {
    resetPageScrollToTop(mainContentRef.current);

    if (pendingRecordTargetRef.current) {
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      if (!pendingRecordTargetRef.current) {
        resetPageScrollToTop(mainContentRef.current);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTab]);

  const [dashboardResetRevision, setDashboardResetRevision] = useState(0);
  const {
    canUseHomeInventory,
    canUseGoogleDriveRestore,
    isEntitlementLoading,
    entitlementError,
  } = useSubscription();
  const [premiumGateVariant, setPremiumGateVariant] =
    useState<PremiumGateVariant | null>(null);
  const hasInventoryAccess = canUseHomeInventory();
  const showInventoryLock =
    !hasInventoryAccess && !isEntitlementLoading && !entitlementError;

  const openPremiumInventoryGate = useCallback(() => {
    setIsMobileMoreOpen(false);
    if (showInventoryLock) {
      setPremiumGateVariant("inventory");
    } else {
      setActiveTab("inventory");
    }
  }, [showInventoryLock]);

  const handleSelectTab = useCallback(
    (tabId: Tab) => {
      setIsMobileMoreOpen(false);
      if (tabId === "inventory" && showInventoryLock) {
        setPremiumGateVariant("inventory");
        return;
      }
      if (tabId === activeTab) {
        smoothScrollToTop(190, mainContentRef.current);
        return;
      }
      setActiveTab(tabId);
    },
    [activeTab, showInventoryLock]
  );

  const [monthlyData, setMonthlyData] = useState<
    Record<string, MonthlyRecord>
  >({});
  const [globalSavings, setGlobalSavings] = useState<IncomeItem[]>([]);
  const [notificationsStore, setNotificationsStore] = useState<NotificationsStoreState>(() =>
    createEmptyNotificationsState()
  );

  const [isResolvingConflict, setIsResolvingConflict] = useState(false);

  const {
    triggerAutoSync,
    supabaseSyncStatus,
    supabaseLastSyncTime,
    user,
    storedProfile,
    activeUid,
    authMethod: cloudAuthMethod,
    isSupabaseCloudActive,
    isGoogleDriveBackupEntitled,
    isAuthLoading,
    isSwitchingAccount,
    isOnline,
    pendingRestoreOffer,
    syncConflict,
    dismissRestoreOffer,
    dismissSyncConflict,
    resolveConflictUseLocal,
    resolveConflictRestoreCloud,
  } = useCloudSync();

  const {
    isLoading: isSupabaseLoading,
    isProfileLoading: isSupabaseProfileLoading,
    profileError: supabaseProfileError,
    user: supabaseUser,
    session: supabaseSession,
    profile: supabaseProfile,
    deletionStatus,
    isDeletionLocked,
    isAdmin: isAdminUser,
    freeCommunityMode,
    isSimulationActive,
    simulatedPlan,
    exitPlanSimulation,
    refreshAccountState,
    logoutSupabase,
  } = useSupabaseAuth();
  const visibleDesktopTabs = isAdminUser
    ? [...NAV_TAB_CONFIGS, ADMIN_NAV_TAB_CONFIG]
    : NAV_TAB_CONFIGS;
  const visibleMobileMoreTabs = isAdminUser
    ? [...MOBILE_MORE_TABS, ADMIN_NAV_TAB_CONFIG]
    : MOBILE_MORE_TABS;

  const lastHeartbeatUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!supabaseSession?.access_token || !supabaseUser?.id) return;
    if (lastHeartbeatUserRef.current === supabaseUser.id) return;
    lastHeartbeatUserRef.current = supabaseUser.id;
    const deviceId = getOrCreateDeviceId();
    void sendDeviceHeartbeat(supabaseUser.id, deviceId);
  }, [supabaseSession?.access_token, supabaseUser?.id]);

  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopTabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const activeButton = desktopTabRefs.current[activeTab];
    const navEl = desktopNavRef.current;
    if (!activeButton || !navEl) return;
    if (navEl.scrollWidth <= navEl.clientWidth) return;
    activeButton.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    });
  }, [activeTab, visibleDesktopTabs.length]);

  useEffect(() => {
    if (activeTab === "admin" && !isAdminUser) {
      setActiveTab("dashboard");
    }
  }, [activeTab, isAdminUser]);

  useEffect(() => {
    if (!supabaseUser || typeof window === "undefined") return;
    try {
      const pendingTarget = window.sessionStorage.getItem(POST_REAUTH_TAB_KEY);
      if (pendingTarget === "settings:account") {
        window.sessionStorage.removeItem(POST_REAUTH_TAB_KEY);
        setSettingsSection("account");
        setActiveTab("settings");
      }
    } catch {
      // Ignore storage access errors
    }
  }, [supabaseUser]);

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [userMenuCoords, setUserMenuCoords] = useState<{
    top: number;
    left?: number;
    right?: number;
    width?: number;
  } | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isLoggingOutMenu, setIsLoggingOutMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);
  const userMenuPanelRef = useRef<HTMLDivElement>(null);

  const updateUserMenuPosition = useCallback(() => {
    if (typeof window === "undefined" || !userMenuButtonRef.current) return;
    const rect = userMenuButtonRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportMargin = 12;
    const top = Math.max(8, Math.round(rect.bottom + 8));

    if (viewportWidth < 640) {
      setUserMenuCoords({
        top,
        left: viewportMargin,
        right: viewportMargin,
      });
      return;
    }

    const preferredWidth = Math.min(256, Math.max(200, viewportWidth - viewportMargin * 2));
    const desiredRight = Math.round(viewportWidth - rect.right);
    const maxRight = Math.max(viewportMargin, viewportWidth - preferredWidth - viewportMargin);
    const right = Math.min(Math.max(viewportMargin, desiredRight), maxRight);

    setUserMenuCoords({
      top,
      right,
      width: preferredWidth,
    });
  }, []);

  useLayoutEffect(() => {
    if (!userMenuOpen) return;
    updateUserMenuPosition();
    window.addEventListener("resize", updateUserMenuPosition);
    window.addEventListener("scroll", updateUserMenuPosition, { passive: true, capture: true });
    return () => {
      window.removeEventListener("resize", updateUserMenuPosition);
      window.removeEventListener("scroll", updateUserMenuPosition, { capture: true });
    };
  }, [userMenuOpen, updateUserMenuPosition]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target;
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];
      const insideTrigger =
        userMenuRef.current !== null &&
        (path.includes(userMenuRef.current) ||
          (target instanceof Node && userMenuRef.current.contains(target)));
      const insidePanel =
        userMenuPanelRef.current !== null &&
        (path.includes(userMenuPanelRef.current) ||
          (target instanceof Node && userMenuPanelRef.current.contains(target)));
      if (!insideTrigger && !insidePanel) {
        setUserMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setUserMenuOpen(false);
        userMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [userMenuOpen]);

  const monthlyDataRef = useRef<Record<string, MonthlyRecord>>({});
  monthlyDataRef.current = monthlyData;

  const globalSavingsRef = useRef<IncomeItem[]>([]);
  globalSavingsRef.current = globalSavings;

  const notificationsStoreRef = useRef<NotificationsStoreState>(notificationsStore);
  notificationsStoreRef.current = notificationsStore;

  const displayUser = user || storedProfile;

  // Save helpers strictly scoped to the current activeUid (never capturing stale guest UID)
  const saveMonthlyToStorage = useCallback(
    (updated: Record<string, MonthlyRecord>, explicitUid?: string) => {
      const targetUid = explicitUid || userStorage.getActiveUid();
      userStorage.setJSON(STORAGE_BASE_MONTHLY, updated, targetUid);
      userStorage.markLocalModified(targetUid);
    },
    []
  );

  // Reload isolated data for the active user account
  const loadAccountWorkspaceData = useCallback((targetUid: string) => {
    ensureNewUserDefaults(targetUid);
    ensureAndSyncSubscription(targetUid);
    setExpensesSelectedMonthState(
      readStoredTabMonth(STORAGE_BASE_EXPENSES_MONTH, targetUid)
    );
    setIncomeSelectedMonthState(
      readStoredTabMonth(STORAGE_BASE_INCOME_MONTH, targetUid)
    );
    const storedMonthly = userStorage.getJSON<Record<string, MonthlyRecord>>(
      STORAGE_BASE_MONTHLY,
      {},
      targetUid
    );
    const storedSavings = userStorage.getJSON<IncomeItem[]>(
      STORAGE_BASE_SAVINGS,
      [],
      targetUid
    );
    const rawMonthly =
      storedMonthly && typeof storedMonthly === "object" ? storedMonthly : {};
    const { updatedMonthlyData: migratedMonthly, migratedCount } =
      normalizeMonthlyDataConsistency(rawMonthly);
    let templateSyncedData = migratedMonthly;
    let templateSyncCount = 0;
    const storedTemplates = loadRecurringIncomes();
    for (const tpl of storedTemplates) {
      if (!tpl?.active) continue;
      const syncRes = propagateRecurringTemplateToMonthlyData(templateSyncedData, tpl);
      if (syncRes.updatedCount > 0) {
        templateSyncedData = syncRes.updatedMonthlyData;
        templateSyncCount += syncRes.updatedCount;
      }
    }
    const { updatedMonthlyData: normalizedMonthly, generatedCount } =
      generateDueRecurringInstances(templateSyncedData);
    if (migratedCount > 0 || templateSyncCount > 0 || generatedCount > 0) {
      userStorage.setJSON(STORAGE_BASE_MONTHLY, normalizedMonthly, targetUid);
    }

    // Load and reconcile account-isolated notifications (actionable due/overdue & milestones)
    const nextNotifState = loadNotificationsStore(targetUid);
    const reconciled = reconcileAllNotifications(nextNotifState, {
      monthlyData: normalizedMonthly,
      goals: loadSavingsGoals(targetUid),
      inventoryItems: loadHomeInventory(targetUid),
    });
    if (reconciled.changed) {
      saveNotificationsStore(reconciled.nextState, targetUid);
    }
    notificationsStoreRef.current = reconciled.nextState;
    setNotificationsStore(reconciled.nextState);

    monthlyDataRef.current = normalizedMonthly;
    setMonthlyData(normalizedMonthly);
    const nextSavings = Array.isArray(storedSavings) ? storedSavings : [];
    globalSavingsRef.current = nextSavings;
    setGlobalSavings(nextSavings);
    setWorkspaceRevision((prev) => prev + 1);
  }, []);

  // Load isolated storage whenever auth resolves and a user is signed in; purge all data on logout
  useEffect(() => {
    if (isSupabaseLoading || isAuthLoading || isSwitchingAccount || !supabaseUser) {
      // Clear active in-memory view during account transitions or logged-out state
      monthlyDataRef.current = {};
      setMonthlyData({});
      globalSavingsRef.current = [];
      setGlobalSavings([]);
      const emptyNotifs = createEmptyNotificationsState();
      notificationsStoreRef.current = emptyNotifs;
      setNotificationsStore(emptyNotifs);
      if (!supabaseUser && !isSupabaseLoading && !isAuthLoading) {
        setPendingRecordTarget(null);
        setPendingInventoryFilter(null);
        setCalendarInitialDate(null);
        setIsMobileMoreOpen(false);
        setIsGlobalRestoreModalOpen(false);
        setUserMenuOpen(false);
        setIsProfileModalOpen(false);
        setSettingsSection("subscription");
        setActiveTab("dashboard");
      }
      return;
    }
    loadAccountWorkspaceData(activeUid);
  }, [activeUid, isSupabaseLoading, isAuthLoading, isSwitchingAccount, supabaseUser, loadAccountWorkspaceData]);

  // Immediately clear active in-memory account state when logout or account deletion dispatches.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleLoggedOut = () => {
      monthlyDataRef.current = {};
      setMonthlyData({});
      globalSavingsRef.current = [];
      setGlobalSavings([]);
      const emptyNotifs = createEmptyNotificationsState();
      notificationsStoreRef.current = emptyNotifs;
      setNotificationsStore(emptyNotifs);
      setWorkspaceRevision((prev) => prev + 1);
    };
    window.addEventListener("budgetflows:supabase-logged-out", handleLoggedOut);
    return () => {
      window.removeEventListener("budgetflows:supabase-logged-out", handleLoggedOut);
    };
  }, []);

  // Automatically roll over Expenses & Income month selection if a new calendar month begins
  // while the app was left open/backgrounded, without disturbing manual selections within the active month.
  useEffect(() => {
    if (isSupabaseLoading || isAuthLoading || isSwitchingAccount || !supabaseUser) return;
    const applyRolloverIfNeeded = () => {
      const targetUid = userStorage.getActiveUid();
      const expensesResolution = resolveStoredTabMonth(STORAGE_BASE_EXPENSES_MONTH, targetUid);
      if (expensesResolution.rolledOver) {
        setExpensesSelectedMonthState(expensesResolution.monthKey);
      }
      const incomeResolution = resolveStoredTabMonth(STORAGE_BASE_INCOME_MONTH, targetUid);
      if (incomeResolution.rolledOver) {
        setIncomeSelectedMonthState(incomeResolution.monthKey);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        applyRolloverIfNeeded();
      }
    };

    window.addEventListener("focus", applyRolloverIfNeeded);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const intervalId = window.setInterval(applyRolloverIfNeeded, 60_000);

    return () => {
      window.removeEventListener("focus", applyRolloverIfNeeded);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [activeUid, isSupabaseLoading, isAuthLoading, isSwitchingAccount, supabaseUser]);

  // Automatically normalize, materialize due recurring Expenses & Incomes, and sync notifications
  // Strictly independent of UI-selected month navigation (`currentMonth`): uses actual current date/time only.
  useEffect(() => {
    if (isSupabaseLoading || isAuthLoading || isSwitchingAccount || !supabaseUser) return;
    const { updatedMonthlyData: migratedMonthly, migratedCount } =
      normalizeMonthlyDataConsistency(monthlyDataRef.current);
    const { updatedMonthlyData, generatedCount } =
      generateDueRecurringInstances(migratedMonthly);
    const targetUid = userStorage.getActiveUid();

    if (migratedCount > 0 || generatedCount > 0) {
      monthlyDataRef.current = updatedMonthlyData;
      saveMonthlyToStorage(updatedMonthlyData, targetUid);
      setMonthlyData(updatedMonthlyData);
      triggerAutoSync();
    }

    // Reconcile actionable transaction & milestone notifications whenever monthlyData updates
    const recAll = reconcileAllNotifications(notificationsStoreRef.current, {
      monthlyData: updatedMonthlyData,
      goals: loadSavingsGoals(targetUid),
      inventoryItems: loadHomeInventory(targetUid),
    });
    if (recAll.changed) {
      notificationsStoreRef.current = recAll.nextState;
      saveNotificationsStore(recAll.nextState, targetUid);
      setNotificationsStore(recAll.nextState);
    }
  }, [
    monthlyData,
    isSupabaseLoading,
    isAuthLoading,
    isSwitchingAccount,
    supabaseUser,
    saveMonthlyToStorage,
    triggerAutoSync,
  ]);

  // Reconcile recurring generation + notifications when Savings Goals change, window regains focus, or date rolls over
  useEffect(() => {
    if (isSupabaseLoading || isAuthLoading || isSwitchingAccount || !supabaseUser) return;
    const syncGoalAndTimeNotifications = () => {
      const uid = userStorage.getActiveUid();
      const { updatedMonthlyData: migratedMonthly, migratedCount } =
        normalizeMonthlyDataConsistency(monthlyDataRef.current);
      const { updatedMonthlyData, generatedCount } =
        generateDueRecurringInstances(migratedMonthly);

      if (migratedCount > 0 || generatedCount > 0) {
        monthlyDataRef.current = updatedMonthlyData;
        saveMonthlyToStorage(updatedMonthlyData, uid);
        setMonthlyData(updatedMonthlyData);
        triggerAutoSync();
      }

      const invItems = loadHomeInventory(uid);
      const expMovRes = reconcileExpirationMovements(invItems, new Date(), uid);
      if (expMovRes.addedCount > 0) {
        triggerAutoSync();
      }

      const res = reconcileAllNotifications(notificationsStoreRef.current, {
        monthlyData: updatedMonthlyData,
        goals: loadSavingsGoals(uid),
        inventoryItems: invItems,
      });
      if (res.changed) {
        notificationsStoreRef.current = res.nextState;
        saveNotificationsStore(res.nextState, uid);
        setNotificationsStore(res.nextState);
      }
    };
    window.addEventListener(SAVINGS_GOALS_UPDATED_EVENT, syncGoalAndTimeNotifications);
    window.addEventListener(HOME_INVENTORY_UPDATED_EVENT, syncGoalAndTimeNotifications);
    window.addEventListener("focus", syncGoalAndTimeNotifications);
    const timer = window.setInterval(syncGoalAndTimeNotifications, 60_000);
    return () => {
      window.removeEventListener(SAVINGS_GOALS_UPDATED_EVENT, syncGoalAndTimeNotifications);
      window.removeEventListener(HOME_INVENTORY_UPDATED_EVENT, syncGoalAndTimeNotifications);
      window.removeEventListener("focus", syncGoalAndTimeNotifications);
      window.clearInterval(timer);
    };
  }, [activeUid, isSupabaseLoading, isAuthLoading, isSwitchingAccount, supabaseUser, saveMonthlyToStorage, triggerAutoSync]);

  // Emit backup/restore notification ONLY when triggered manually by the user (never for auto background sync)
  useEffect(() => {
    if (isSupabaseLoading || isAuthLoading || isSwitchingAccount || !supabaseUser) return;
    const handleManualBackupEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: ManualBackupAction; timestamp?: string }>)?.detail;
      const action: ManualBackupAction =
        detail?.action === "manual_restore" ? "manual_restore" : "manual_backup";
      const timestamp = detail?.timestamp || new Date().toISOString();
      const uid = userStorage.getActiveUid();
      const res = recordBackupSuccessNotification(
        notificationsStoreRef.current,
        timestamp,
        action
      );
      if (res.changed) {
        notificationsStoreRef.current = res.nextState;
        saveNotificationsStore(res.nextState, uid, { markDirty: true });
        setNotificationsStore(res.nextState);
      }
    };
    window.addEventListener(MANUAL_BACKUP_NOTIFICATION_EVENT, handleManualBackupEvent);
    return () => {
      window.removeEventListener(MANUAL_BACKUP_NOTIFICATION_EVENT, handleManualBackupEvent);
    };
  }, [activeUid, isSupabaseLoading, isAuthLoading, isSwitchingAccount, supabaseUser]);

  const saveSavingsToStorage = useCallback(
    (updated: IncomeItem[], explicitUid?: string) => {
      const targetUid = explicitUid || userStorage.getActiveUid();
      userStorage.setJSON(STORAGE_BASE_SAVINGS, updated, targetUid);
      userStorage.markLocalModified(targetUid);
    },
    []
  );

  // Add Electricity to Expenses (supports both 2-meter EM1+EM2 and 1-meter single bill)
  const handleAddElectricityToExpenses = useCallback(
    (em1Amount: number, em2Amount?: number) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const monthKey = getCurrentMonthBulgarian();
      const existing = prev[monthKey] || {
        month: monthKey,
        tab: "expenses",
        meta: { generated_at: new Date().toISOString() },
        inputs: {
          old_t1: 0,
          new_t1: 0,
          old_t2: 0,
          new_t2: 0,
          day_price_with_vat: 0,
          night_price_with_vat: 0,
          invoice_total: 0,
        },
        results: {
          cons_t1_kwh: 0,
          cons_t2_kwh: 0,
          total_cons_em1_kwh: 0,
          cost_em1_eur: 0,
          em2_remainder_eur: 0,
        },
      };

      const existingExpenses = existing.expenses?.additional_expenses || [];

      // Remove any existing electricity calculator expenses to avoid duplicates
      const filteredExpenses = existingExpenses.filter(
        (e) => !e.categoryName.startsWith("Сметка Ток")
      );

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const newElectricityItems: ExpenseItem[] = [];

      if (typeof em2Amount === "number") {
        // Two-meter mode: preserve exact EM1 + EM2 expenses
        const em1Expense: ExpenseItem = {
          id: `electricity_em1_${nowMs}`,
          categoryId: "electricity",
          categoryName: "Сметка Ток - Електромер 1",
          categoryIcon: "Zap",
          categoryColor: "bg-yellow-100 text-yellow-600",
          amount: em1Amount,
          note: "",
          date: nowIso,
          createdAt: nowIso,
          timestamp: nowMs,
          completed: true,
          status: "completed",
          repeat: "never",
          completedAt: nowIso,
        };

        const em2Ms = nowMs + 1;
        const em2Iso = new Date(em2Ms).toISOString();
        const em2Expense: ExpenseItem = {
          id: `electricity_em2_${em2Ms}`,
          categoryId: "electricity",
          categoryName: "Сметка Ток - Електромер 2",
          categoryIcon: "Zap",
          categoryColor: "bg-yellow-100 text-yellow-600",
          amount: em2Amount,
          note: "",
          date: em2Iso,
          createdAt: em2Iso,
          timestamp: em2Ms,
          completed: true,
          status: "completed",
          repeat: "never",
          completedAt: em2Iso,
        };

        newElectricityItems.push(em1Expense, em2Expense);
      } else {
        // Single-meter mode: add single electricity bill expense
        const singleExpense: ExpenseItem = {
          id: `electricity_em1_${nowMs}`,
          categoryId: "electricity",
          categoryName: "Сметка Ток",
          categoryIcon: "Zap",
          categoryColor: "bg-yellow-100 text-yellow-600",
          amount: em1Amount,
          note: "",
          date: nowIso,
          createdAt: nowIso,
          timestamp: nowMs,
          completed: true,
          status: "completed",
          repeat: "never",
          completedAt: nowIso,
        };

        newElectricityItems.push(singleExpense);
      }

      const updated: MonthlyRecord = {
        ...existing,
        expenses: {
          saved_em2_eur: existing.expenses?.saved_em2_eur || 0,
          // Keep existing fixed expenses
          fixed_expenses: existing.expenses?.fixed_expenses || [],
          additional_expenses: [...filteredExpenses, ...newElectricityItems],
        },
      };

      const newData = { ...prev, [monthKey]: updated };
      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      triggerAutoSync();
    },
    [activeUid, saveMonthlyToStorage, triggerAutoSync]
  );

  // Add manual electricity bill entry to Monthly Expenses as well as Electricity History
  const handleAddManualElectricityExpense = useCallback(
    (entry: {
      amount: number;
      month: string;
      year: string;
      note?: string;
      expenseId: string;
      createdAt: string;
      timestamp: number;
    }) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const monthKey = `${entry.month} ${entry.year}`;
      const existing = prev[monthKey] || createEmptyMonthlyRecord(monthKey);
      const existingExpenses = existing.expenses?.additional_expenses || [];

      const newExpense: ExpenseItem = {
        id: entry.expenseId,
        categoryId: "electricity",
        categoryName: "Ток",
        categoryIcon: "Zap",
        categoryColor: "bg-yellow-100 text-yellow-600",
        amount: entry.amount,
        note: entry.note,
        date: entry.createdAt,
        createdAt: entry.createdAt,
        timestamp: entry.timestamp,
        sourceMonth: monthKey,
        completed: true,
        status: "completed",
        repeat: "never",
        completedAt: entry.createdAt,
      };

      const updated: MonthlyRecord = {
        ...existing,
        expenses: {
          saved_em2_eur: existing.expenses?.saved_em2_eur || 0,
          fixed_expenses: existing.expenses?.fixed_expenses || [],
          additional_expenses: [...existingExpenses, newExpense],
        },
      };

      const newData = { ...prev, [monthKey]: updated };
      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      triggerAutoSync();
    },
    [activeUid, saveMonthlyToStorage, triggerAutoSync]
  );

  // Monthly Expenses Save
  const handleSaveExpenses = useCallback(
    (expensesData: any, targetMonth?: string) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const monthKey =
        targetMonth || expensesSelectedMonth || getCurrentMonthBulgarian();

      const existing = prev[monthKey] || {
        month: monthKey,
        tab: "expenses",
        meta: { generated_at: new Date().toISOString() },
        inputs: {
          old_t1: 0,
          new_t1: 0,
          old_t2: 0,
          new_t2: 0,
          day_price_with_vat: 0,
          night_price_with_vat: 0,
          invoice_total: 0,
        },
        results: {
          cons_t1_kwh: 0,
          cons_t2_kwh: 0,
          total_cons_em1_kwh: 0,
          cost_em1_eur: 0,
          em2_remainder_eur: 0,
        },
      };

      let normalizedExpensesData = expensesData;
      if (
        expensesData &&
        (Array.isArray(expensesData.fixed_expenses) ||
          Array.isArray(expensesData.additional_expenses))
      ) {
        const partitioned = partitionExpensesByRepeat(
          Array.isArray(expensesData.fixed_expenses)
            ? expensesData.fixed_expenses
            : [],
          Array.isArray(expensesData.additional_expenses)
            ? expensesData.additional_expenses
            : [],
          undefined,
          undefined,
          monthKey
        );
        normalizedExpensesData = {
          ...expensesData,
          fixed_expenses: filterOutNewlyInsertedRuleDuplicates(
            partitioned.fixedExpenses,
            existing.expenses?.fixed_expenses,
            monthKey
          ),
          additional_expenses: filterOutNewlyInsertedRuleDuplicates(
            partitioned.additionalExpenses,
            existing.expenses?.additional_expenses,
            monthKey
          ),
        };
      }

      const updated: MonthlyRecord = {
        ...existing,
        expenses: normalizedExpensesData,
        incomes: existing.incomes || [],
      };

      let newData: Record<string, MonthlyRecord> = { ...prev, [monthKey]: updated };

      // Single-Source-of-Truth Propagation: if any repeating expense rule was edited,
      // propagate updated Name/Category, Amount, Note, Location, Budget & Schedule to all
      // future UNCOMPLETED occurrences while leaving past COMPLETED occurrences untouched.
      if (Array.isArray(normalizedExpensesData?.fixed_expenses)) {
        const prevLookup = new Map<string, { item: ExpenseItem; month: string }>();
        [
          ...(existing.expenses?.fixed_expenses || []),
          ...(existing.expenses?.additional_expenses || []),
        ].forEach((it) => {
          if (it?.id) prevLookup.set(it.id, { item: it, month: monthKey });
        });

        for (const item of normalizedExpensesData.fixed_expenses) {
          if (!item?.id || !isRepeatingFrequency(item.repeat)) continue;
          let foundPrev = prevLookup.get(item.id);
          if (!foundPrev) {
            for (const [mK, mRec] of Object.entries(prev)) {
              if (!mRec?.expenses) continue;
              const hit =
                (mRec.expenses.fixed_expenses || []).find((i) => i.id === item.id) ||
                (mRec.expenses.additional_expenses || []).find((i) => i.id === item.id);
              if (hit) {
                foundPrev = { item: hit, month: mK };
                break;
              }
            }
          }
          if (
            foundPrev &&
            haveRuleDefinitionFieldsChanged(foundPrev.item, item, foundPrev.month, monthKey)
          ) {
            const propRes = propagateRuleUpdateAcrossMonthlyData(newData, {
              editedItem: item,
              editedMonthKey: monthKey,
              kind: "expense",
              prevItem: foundPrev.item,
            });
            if (propRes.updatedCount > 0 || propRes.updatedMonthlyData !== newData) {
              newData = propRes.updatedMonthlyData;
            }
          }
        }
      }

      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      triggerAutoSync();
    },
    [expensesSelectedMonth, activeUid, saveMonthlyToStorage, triggerAutoSync]
  );

  // Toggle completion status (Изпълнено: true <-> false) for Expenses or Incomes from Dashboard
  const handleToggleRecordCompletion = useCallback(
    (
      monthKey: string,
      kind: "fixed" | "additional" | "income",
      recordId: string,
      nextCompleted?: boolean
    ) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const existing = prev[monthKey];
      if (!existing) return;

      if (kind === "income") {
        if (!Array.isArray(existing.incomes)) return;
        let changedIncome = false;
        const updatedIncomes = existing.incomes.map((inc) => {
          if (inc.id === recordId) {
            changedIncome = true;
            return toggleRecordCompletion(inc, nextCompleted);
          }
          return inc;
        });
        if (!changedIncome) return;

        const updated: MonthlyRecord = {
          ...existing,
          incomes: updatedIncomes,
        };
        const newData = { ...prev, [monthKey]: updated };
        monthlyDataRef.current = newData;
        saveMonthlyToStorage(newData, targetUid);
        setMonthlyData(newData);
        triggerAutoSync();
        return;
      }

      if (!existing.expenses) return;

      let toggledExpense: ExpenseItem | null = null;

      const updatedFixed =
        kind === "fixed" && Array.isArray(existing.expenses.fixed_expenses)
          ? existing.expenses.fixed_expenses.map((item) => {
              if (item.id === recordId) {
                toggledExpense = toggleRecordCompletion(item, nextCompleted);
                return toggledExpense;
              }
              return item;
            })
          : existing.expenses.fixed_expenses;

      const updatedAdditional =
        kind === "additional" && Array.isArray(existing.expenses.additional_expenses)
          ? existing.expenses.additional_expenses.map((item) => {
              if (item.id === recordId) {
                toggledExpense = toggleRecordCompletion(item, nextCompleted);
                return toggledExpense;
              }
              return item;
            })
          : existing.expenses.additional_expenses;

      if (!toggledExpense) return;

      const updated: MonthlyRecord = {
        ...existing,
        expenses: {
          ...existing.expenses,
          fixed_expenses: updatedFixed,
          additional_expenses: updatedAdditional,
        },
      };

      const newData = { ...prev, [monthKey]: updated };
      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      upsertElectricityRecordFromExpense(toggledExpense, monthKey);
      triggerAutoSync();
    },
    [saveMonthlyToStorage, triggerAutoSync]
  );

  const handleOpenCalendar = useCallback((dateKey?: string) => {
    setCalendarInitialDate(dateKey || null);
    setActiveTab("calendar");
  }, []);

  const handleOpenInventoryFilter = useCallback(
    (filter: InventoryQuickFilter, categoryId?: string) => {
      setIsMobileMoreOpen(false);
      if (!hasInventoryAccess) {
        openPremiumInventoryGate();
        return;
      }
      setPendingInventoryFilter({
        filter,
        ...(categoryId ? { categoryId } : {}),
        nonce: Date.now(),
      });
      setActiveTab("inventory");
    },
    [hasInventoryAccess, openPremiumInventoryGate]
  );

  const handleOpenRecordFromCalendar = useCallback((ev: CalendarEvent) => {
    if (ev.recordListType === "template") {
      setPendingRecordTarget({
        kind: "income",
        monthKey: ev.monthKey,
        recordId: ev.sourceId,
        recordListType: "template",
        templateId: ev.templateId,
        isProjected: ev.isProjected,
        nonce: Date.now(),
      });
      setActiveTab("income");
      return;
    }

    let targetMonthKey = ev.isProjected
      ? ev.sourceMonthKey || ev.monthKey
      : ev.monthKey;

    if (ev.isProjected && !ev.sourceMonthKey) {
      for (const [mKey, rec] of Object.entries(monthlyDataRef.current)) {
        if (!rec) continue;
        if (ev.kind === "expense") {
          const foundInFixed = (rec.expenses?.fixed_expenses || []).some(
            (i) => i.id === ev.sourceId
          );
          const foundInAdd = (rec.expenses?.additional_expenses || []).some(
            (i) => i.id === ev.sourceId
          );
          if (foundInFixed || foundInAdd) {
            targetMonthKey = mKey;
            break;
          }
        } else {
          const foundInInc = (rec.incomes || []).some(
            (i) => i.id === ev.sourceId
          );
          if (foundInInc) {
            targetMonthKey = mKey;
            break;
          }
        }
      }
    }

    if (ev.kind === "expense") {
      updateExpensesSelectedMonth(targetMonthKey);
    } else {
      updateIncomeSelectedMonth(targetMonthKey);
    }
    setPendingRecordTarget({
      kind: ev.kind,
      monthKey: targetMonthKey,
      recordId: ev.sourceId,
      recordListType: ev.recordListType,
      templateId: ev.templateId,
      isProjected: ev.isProjected,
      nonce: Date.now(),
    });
    setActiveTab(ev.kind === "expense" ? "monthly" : "income");
  }, [updateExpensesSelectedMonth, updateIncomeSelectedMonth]);

  const handleOpenDashboardRecord = useCallback(
    (target: {
      kind: "fixed" | "additional" | "income" | "savings";
      monthKey: string;
      id: string;
      mode?: "edit" | "details";
    }) => {
      if (target.kind === "savings") {
        setPendingRecordTarget({
          kind: "savings",
          monthKey: target.monthKey || defaultCurrentMonth,
          recordId: target.id,
          recordListType: "savings",
          mode: target.mode || "details",
          nonce: Date.now(),
        });
        setActiveTab("savings");
        return;
      }
      if (target.kind === "income") {
        updateIncomeSelectedMonth(target.monthKey);
      } else {
        updateExpensesSelectedMonth(target.monthKey);
      }
      setPendingRecordTarget({
        kind: target.kind === "income" ? "income" : "expense",
        monthKey: target.monthKey,
        recordId: target.id,
        recordListType: target.kind,
        mode: target.mode,
        nonce: Date.now(),
      });
      setActiveTab(target.kind === "income" ? "income" : "monthly");
    },
    [defaultCurrentMonth, updateExpensesSelectedMonth, updateIncomeSelectedMonth]
  );

  // Notification Center Actions
  const updateAndSaveNotifications = useCallback(
    (updater: (prev: NotificationsStoreState) => NotificationsStoreState) => {
      const uid = userStorage.getActiveUid();
      const next = updater(notificationsStoreRef.current);
      notificationsStoreRef.current = next;
      saveNotificationsStore(next, uid, { markDirty: true });
      setNotificationsStore(next);
    },
    []
  );

  const handleMarkNotificationRead = useCallback(
    (id: string) => updateAndSaveNotifications((prev) => markNotificationAsRead(prev, id)),
    [updateAndSaveNotifications]
  );

  const handleMarkAllNotificationsRead = useCallback(
    () => updateAndSaveNotifications((prev) => markAllNotificationsAsRead(prev)),
    [updateAndSaveNotifications]
  );

  const handleDismissNotification = useCallback(
    (id: string) => updateAndSaveNotifications((prev) => dismissNotification(prev, id)),
    [updateAndSaveNotifications]
  );

  const handleDeleteNotification = useCallback(
    (id: string) => updateAndSaveNotifications((prev) => deleteNotification(prev, id)),
    [updateAndSaveNotifications]
  );

  const handleClearAllNotifications = useCallback(
    () => updateAndSaveNotifications((prev) => clearAllNotifications(prev)),
    [updateAndSaveNotifications]
  );

  const handleOpenNotificationTarget = useCallback(
    (target: NotificationTarget, notification: AppNotification) => {
      if (target.kind === "savings") {
        setActiveTab("savings");
        return;
      }
      if (target.kind === "inventory") {
        if (!hasInventoryAccess) {
          openPremiumInventoryGate();
          return;
        }
        setActiveTab("inventory");
        return;
      }
      if (target.kind === "backup") {
        setActiveTab("backup");
        return;
      }
      if (target.kind === "calendar") {
        handleOpenCalendar(target.dateKey || notification.dueDateKey);
        return;
      }
      if (target.monthKey && target.recordId) {
        const kind =
          target.recordListType || (target.kind === "income" ? "income" : "additional");
        handleOpenDashboardRecord({
          kind,
          monthKey: target.monthKey,
          id: target.recordId,
        });
        return;
      }
      if (target.dateKey || notification.dueDateKey) {
        handleOpenCalendar(target.dateKey || notification.dueDateKey);
      }
    },
    [handleOpenCalendar, handleOpenDashboardRecord]
  );

  const handleMaterializeProjectedEvent = useCallback(
    (ev: CalendarEvent) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const monthKey = ev.monthKey;
      const existing = prev[monthKey] || createEmptyMonthlyRecord(monthKey);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const stableIso = dateKeyToStableIso(ev.dateKey);

      const ruleId = ev.recurrenceSourceId || ev.templateId || ev.sourceId;
      const evMonthInfo = parseMonthKeyToYearMonth(monthKey);
      const isSubMonthly = isSubMonthlyFrequency(ev.repeat);

      if (ev.kind === "income") {
        const existingIncomes = existing.incomes || [];
        const alreadyMaterialized =
          ruleId &&
          (isSubMonthly
            ? existingIncomes.some(
                (item) =>
                  (item.recurrenceSourceId === ruleId ||
                    item.recurringTemplateId === ruleId ||
                    item.id === ruleId) &&
                  (item.expectedDate === ev.dateKey ||
                    item.recurrenceOccurrenceKey === (ev.recurrenceOccurrenceKey || ev.dateKey))
              )
            : evMonthInfo
            ? hasRuleOccurrenceInMonth(
                existingIncomes,
                ruleId,
                evMonthInfo.year,
                evMonthInfo.monthIndex,
                monthKey
              )
            : false);

        if (!alreadyMaterialized) {
          const newIncome: IncomeItem = {
            id: `inc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
            categoryId: ev.categoryId,
            categoryName: ev.categoryName,
            categoryIcon: ev.categoryIcon,
            categoryColor: ev.categoryColor,
            amount: ev.amount,
            note: ev.note,
            ...(ev.location ? { location: ev.location } : {}),
            date: stableIso,
            expectedDate: ev.dateKey,
            createdAt: nowIso,
            timestamp: nowMs,
            type: "income",
            repeat: ev.repeat !== "never" ? ev.repeat : "monthly",
            ...(typeof ev.recurrenceDayOfMonth === "number"
              ? { recurrenceDayOfMonth: ev.recurrenceDayOfMonth }
              : {}),
            ...(typeof ev.recurrenceMonthOfYear === "number"
              ? { recurrenceMonthOfYear: ev.recurrenceMonthOfYear }
              : {}),
            ...(typeof ev.recurrenceDayOfWeek === "number"
              ? { recurrenceDayOfWeek: ev.recurrenceDayOfWeek }
              : {}),
            isRecurring: true,
            isFixedItem: true,
            recurringTemplateId: ev.templateId,
            recurrenceSourceId: ev.recurrenceSourceId || ev.sourceId,
            recurrenceOccurrenceKey: ev.recurrenceOccurrenceKey || ev.dateKey,
            completed: true,
            status: "completed",
            completedAt: nowIso,
          };

          const updated: MonthlyRecord = {
            ...existing,
            incomes: [...existingIncomes, newIncome],
          };
          const newData = { ...prev, [monthKey]: updated };
          monthlyDataRef.current = newData;
          saveMonthlyToStorage(newData, targetUid);
          setMonthlyData(newData);
        }

        if (ev.templateId && ev.recurrenceOccurrenceKey) {
          const templates = loadRecurringIncomes();
          const nextTemplates = templates.map((t) =>
            t.id === ev.templateId
              ? {
                  ...t,
                  handledOccurrences: {
                    ...(t.handledOccurrences || {}),
                    [ev.recurrenceOccurrenceKey!]: "confirmed" as const,
                  },
                }
              : t
          );
          saveRecurringIncomes(nextTemplates);
        }

        triggerAutoSync();
        return;
      }

      const existingExpenses = existing.expenses || {
        saved_em2_eur: 0,
        fixed_expenses: [],
        additional_expenses: [],
      };
      const existingFixed = existingExpenses.fixed_expenses || [];
      const alreadyMaterializedExpense =
        ruleId &&
        (isSubMonthly
          ? existingFixed.some(
              (item) =>
                (item.recurrenceSourceId === ruleId || item.id === ruleId) &&
                (item.expectedDate === ev.dateKey ||
                  item.recurrenceOccurrenceKey === (ev.recurrenceOccurrenceKey || ev.dateKey))
            )
          : evMonthInfo
          ? hasRuleOccurrenceInMonth(
              existingFixed,
              ruleId,
              evMonthInfo.year,
              evMonthInfo.monthIndex,
              monthKey
            )
          : false);

      if (alreadyMaterializedExpense) {
        return;
      }

      const newExpense: ExpenseItem = {
        id: `fix_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        categoryId: ev.categoryId,
        categoryName: ev.categoryName,
        categoryIcon: ev.categoryIcon,
        categoryColor: ev.categoryColor,
        merchantName: ev.merchantName,
        amount: ev.amount,
        note: ev.note,
        ...(ev.location ? { location: ev.location } : {}),
        date: stableIso,
        expectedDate: ev.dateKey,
        createdAt: nowIso,
        timestamp: nowMs,
        sourceMonth: monthKey,
        repeat: ev.repeat !== "never" ? ev.repeat : "monthly",
        ...(typeof ev.recurrenceDayOfMonth === "number"
          ? { recurrenceDayOfMonth: ev.recurrenceDayOfMonth }
          : {}),
        ...(typeof ev.recurrenceMonthOfYear === "number"
          ? { recurrenceMonthOfYear: ev.recurrenceMonthOfYear }
          : {}),
        ...(typeof ev.recurrenceDayOfWeek === "number"
          ? { recurrenceDayOfWeek: ev.recurrenceDayOfWeek }
          : {}),
        isRecurring: true,
        isFixedItem: true,
        recurrenceSourceId: ev.recurrenceSourceId || ev.sourceId,
        recurrenceOccurrenceKey: ev.recurrenceOccurrenceKey || ev.dateKey,
        completed: true,
        status: "completed",
        completedAt: nowIso,
      };

      const updated: MonthlyRecord = {
        ...existing,
        expenses: {
          ...existingExpenses,
          fixed_expenses: [...existingFixed, newExpense],
        },
      };
      const newData = { ...prev, [monthKey]: updated };
      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      upsertElectricityRecordFromExpense(newExpense, monthKey);
      triggerAutoSync();
    },
    [saveMonthlyToStorage, triggerAutoSync]
  );

  // Monthly Incomes Save (for any monthKey)
  const handleSaveIncomesForMonth = useCallback(
    (targetMonthKey: string, incomes: IncomeItem[]) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const monthKey =
        targetMonthKey || incomeSelectedMonth || getCurrentMonthBulgarian();
      const existing = prev[monthKey] || createEmptyMonthlyRecord(monthKey);

      const normalizedIncomes = Array.isArray(incomes)
        ? filterOutNewlyInsertedRuleDuplicates(
            incomes.map((inc) =>
              normalizeIncomeByRepeat(inc, undefined, undefined, monthKey).item
            ),
            existing.incomes,
            monthKey
          )
        : [];

      const updated: MonthlyRecord = {
        ...existing,
        incomes: normalizedIncomes,
      };

      let newData: Record<string, MonthlyRecord> = { ...prev, [monthKey]: updated };

      // Single-Source-of-Truth Propagation for repeating Income rules:
      const prevIncLookup = new Map<string, { item: IncomeItem; month: string }>();
      (existing.incomes || []).forEach((it) => {
        if (it?.id) prevIncLookup.set(it.id, { item: it, month: monthKey });
      });

      for (const inc of normalizedIncomes) {
        if (!inc?.id || !isRepeatingFrequency(inc.repeat)) continue;
        let foundPrev = prevIncLookup.get(inc.id);
        if (!foundPrev) {
          for (const [mK, mRec] of Object.entries(prev)) {
            if (!mRec || !Array.isArray(mRec.incomes)) continue;
            const hit = mRec.incomes.find((i) => i.id === inc.id);
            if (hit) {
              foundPrev = { item: hit, month: mK };
              break;
            }
          }
        }
        if (
          foundPrev &&
          haveRuleDefinitionFieldsChanged(foundPrev.item, inc, foundPrev.month, monthKey)
        ) {
          const propRes = propagateRuleUpdateAcrossMonthlyData(newData, {
            editedItem: inc,
            editedMonthKey: monthKey,
            kind: "income",
            prevItem: foundPrev.item,
          });
          if (propRes.updatedCount > 0 || propRes.updatedMonthlyData !== newData) {
            newData = propRes.updatedMonthlyData;
          }
        }
      }

      monthlyDataRef.current = newData;
      saveMonthlyToStorage(newData, targetUid);
      setMonthlyData(newData);
      triggerAutoSync();
    },
    [incomeSelectedMonth, activeUid, saveMonthlyToStorage, triggerAutoSync]
  );

  // Propagate RecurringIncomeTemplate edits to all linked future uncompleted incomes
  const handlePropagateRecurringTemplate = useCallback(
    (template: RecurringIncomeTemplate) => {
      const targetUid = userStorage.getActiveUid();
      const prev = monthlyDataRef.current;
      const res = propagateRecurringTemplateToMonthlyData(prev, template);
      if (res.updatedCount > 0 && res.updatedMonthlyData !== prev) {
        monthlyDataRef.current = res.updatedMonthlyData;
        saveMonthlyToStorage(res.updatedMonthlyData, targetUid);
        setMonthlyData(res.updatedMonthlyData);
        triggerAutoSync();
      }
    },
    [saveMonthlyToStorage, triggerAutoSync]
  );

  // Global Savings Save
  const handleUpdateGlobalSavings = useCallback(
    (newSavings: IncomeItem[]) => {
      const targetUid = userStorage.getActiveUid();
      globalSavingsRef.current = newSavings;
      saveSavingsToStorage(newSavings, targetUid);
      setGlobalSavings(newSavings);
      triggerAutoSync();
    },
    [activeUid, saveSavingsToStorage, triggerAutoSync]
  );

  // Automated Income -> Savings Transfer (+ optional Goal/Jar allocation)
  const handleAllocateIncomeToSavings = useCallback(
    (payload: IncomeToSavingsTransferInput) => {
      const targetUid = userStorage.getActiveUid();
      const currentSavings = globalSavingsRef.current;
      const currentGoals = loadSavingsGoals(targetUid);
      const result = applyIncomeToSavingsTransfer(
        currentSavings,
        currentGoals,
        monthlyDataRef.current,
        payload
      );
      if (!result.savingTx) return;
      globalSavingsRef.current = result.nextSavings;
      saveSavingsToStorage(result.nextSavings, targetUid);
      setGlobalSavings(result.nextSavings);
      if (result.goalsUpdated) {
        saveSavingsGoals(result.nextGoals, targetUid);
      }
      triggerAutoSync();
    },
    [saveSavingsToStorage, triggerAutoSync]
  );

  // Restore / reload all state after backup import or local clear
  const handleDataRestored = useCallback(() => {
    loadAccountWorkspaceData(userStorage.getActiveUid());
  }, [loadAccountWorkspaceData]);

  // Header Logo / App Name "Home" action: navigate to Dashboard, open first card, refresh data, reset state
  const handleHeaderHomeClick = useCallback(() => {
    setIsMobileMoreOpen(false);
    setIsAboutOpen(false);
    setIsSupportOpen(false);
    loadAccountWorkspaceData(userStorage.getActiveUid());
    setActiveTab("dashboard");
    setDashboardResetRevision((prev) => prev + 1);
    smoothScrollToTop(190, mainContentRef.current);
  }, [loadAccountWorkspaceData]);

  // Listen for data-restored & account-changed events
  useEffect(() => {
    window.addEventListener("homebudget:data-restored", handleDataRestored);
    return () => {
      window.removeEventListener("homebudget:data-restored", handleDataRestored);
    };
  }, [handleDataRestored]);

  const expensesMonthRecord = monthlyData[expensesSelectedMonth];
  const headerDisplayMonth =
    activeTab === "monthly"
      ? expensesSelectedMonth
      : activeTab === "income"
      ? incomeSelectedMonth
      : defaultCurrentMonth;

  const handleLogout = useCallback(async () => {
    setUserMenuOpen(false);
    setIsProfileModalOpen(false);
    setIsMobileMoreOpen(false);
    setIsGlobalRestoreModalOpen(false);
    setPendingRecordTarget(null);
    setPendingInventoryFilter(null);
    setCalendarInitialDate(null);
    setSettingsSection("subscription");
    setActiveTab("dashboard");
    monthlyDataRef.current = {};
    setMonthlyData({});
    globalSavingsRef.current = [];
    setGlobalSavings([]);
    const emptyNotifs = createEmptyNotificationsState();
    notificationsStoreRef.current = emptyNotifs;
    setNotificationsStore(emptyNotifs);
    setWorkspaceRevision((prev) => prev + 1);
    await logoutSupabase();
  }, [logoutSupabase]);

  const handleShareApp = async () => {
    const shareUrl = APP_PRODUCTION_URL;
    const tagline = APP_TAGLINE;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: APP_NAME,
          text: `${APP_NAME} — ${tagline}`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Dismissed or fallback to clipboard
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && shareUrl) {
        await navigator.clipboard.writeText(`${APP_NAME} — ${tagline}\n${shareUrl}`);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 3000);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  };

  if (!minSplashElapsed || isSupabaseLoading || isAuthLoading || isSwitchingAccount) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-6 transition-colors relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(99,102,241,0.12),transparent_60%)] dark:bg-[radial-gradient(circle_at_50%_40%,rgba(99,102,241,0.18),transparent_60%)]"
        />
        <BrandSplashLockup
          statusMessage={
            <div className="flex items-center gap-2 pt-1 text-slate-500 dark:text-slate-400 font-medium text-xs">
              <Loader2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />
              <span>
                {isSwitchingAccount
                  ? t("header.switchingProfile")
                  : t("header.loadingFinances")}
              </span>
            </div>
          }
        />
      </div>
    );
  }

  // Strict Authentication Gate: do not render protected financial screens until authenticated
  if (!supabaseUser) {
    return (
      <>
        <WelcomeAuthScreen
          onOpenAbout={() => setIsAboutOpen(true)}
          onOpenSupport={() => setIsSupportOpen(true)}
          onOpenLegal={setLegalModalDoc}
          onShare={handleShareApp}
          shareCopied={shareCopied}
        />
        <AboutModal
          isOpen={isAboutOpen}
          onClose={() => setIsAboutOpen(false)}
          onOpenSupport={() => {
            setIsAboutOpen(false);
            setIsSupportOpen(true);
          }}
          onOpenLegal={(doc) => {
            setIsAboutOpen(false);
            setLegalModalDoc(doc);
          }}
        />
        <SupportModal
          isOpen={isSupportOpen}
          onClose={() => setIsSupportOpen(false)}
        />
        <AuthModal />
        <PasswordRecoveryModal />
        <LegalDocumentModal
          doc={legalModalDoc}
          onClose={handleCloseLegalModal}
          onSwitchDoc={setLegalModalDoc}
        />
      </>
    );
  }

  // Wait for authoritative profile / deletion lock state before unlocking financial workspace
  if (isSupabaseProfileLoading && !supabaseProfile && !supabaseProfileError && !isDeletionLocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-6 transition-colors relative overflow-hidden">
        <BrandSplashLockup
          statusMessage={
            <div className="flex items-center gap-2 pt-1 text-slate-500 dark:text-slate-400 font-medium text-xs">
              <Loader2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />
              <span>{t("header.loadingFinances")}</span>
            </div>
          }
        />
      </div>
    );
  }

  // Mandatory Deletion-Lock & Terms Acceptance Gate: blocks Google OAuth first login, outdated terms, and locked accounts
  if (
    isDeletionLocked ||
    !supabaseProfile ||
    supabaseProfile.terms_version !== CURRENT_TERMS_VERSION
  ) {
    return (
      <>
        <TermsAcceptanceGate
          mode={isDeletionLocked ? "deletion_locked" : "terms_required"}
          deletionStatus={deletionStatus}
          acceptedVersion={supabaseProfile?.terms_version ?? null}
          profileError={supabaseProfileError}
          onOpenLegal={setLegalModalDoc}
          onRetryProfile={refreshAccountState}
          onSignOut={handleLogout}
        />
        <PasswordRecoveryModal />
        <LegalDocumentModal
          doc={legalModalDoc}
          onClose={handleCloseLegalModal}
          onSwitchDoc={setLegalModalDoc}
        />
      </>
    );
  }

  const accountDisplayName =
    supabaseProfile?.display_name ||
    supabaseUser.user_metadata?.display_name ||
    supabaseUser.user_metadata?.full_name ||
    displayUser?.displayName ||
    supabaseProfile?.email ||
    supabaseUser.email ||
    "User";
  const accountEmail = supabaseProfile?.email || supabaseUser.email || "";
  const accountInitial =
    (accountDisplayName || accountEmail || "U").trim().charAt(0).toUpperCase() || "U";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      <header className="bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-50 shadow-xs backdrop-blur-md transition-colors">
        <div className="max-w-7xl mx-auto header-safe-x">
          {/* Row 1: Brand Logo, Active Month & Controls */}
          <div className="flex justify-between items-center h-14 sm:h-15 gap-1.5 sm:gap-2 border-b border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={handleHeaderHomeClick}
                aria-label={`${APP_NAME} — ${t("nav.dashboard")}`}
                title={t("nav.dashboard")}
                className="inline-flex items-center text-left rounded-xl py-1 pr-1 -ml-1 pl-1 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70 shrink-0"
              >
                <BrandHeaderLockup />
              </button>
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900/50 whitespace-nowrap shrink-0">
                {formatLocalizedMonthYear(headerDisplayMonth, language)}
              </span>
            </div>

            <div className="flex items-center gap-0.5 min-[360px]:gap-1 sm:gap-1.5 shrink-0">
              {/* Compact Account Icon Entry Point (Avatar or Initial) */}
              <div ref={userMenuRef} className="relative shrink-0">
                <button
                  ref={userMenuButtonRef}
                  type="button"
                  onClick={() => {
                    if (!userMenuOpen) {
                      updateUserMenuPosition();
                    }
                    setUserMenuOpen((prev) => !prev);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  aria-label={t("auth.accountIconAria")}
                  title={accountDisplayName}
                  className={`h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer shrink-0 overflow-hidden ${
                    userMenuOpen
                      ? "ring-2 ring-indigo-500/70 border-indigo-400 dark:border-indigo-500"
                      : "border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600"
                  } ${
                    displayUser?.photoURL
                      ? "bg-slate-100 dark:bg-slate-800"
                      : "bg-indigo-600 text-white"
                  }`}
                >
                  {displayUser?.photoURL ? (
                    <img
                      src={displayUser.photoURL}
                      alt={accountDisplayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs sm:text-sm font-extrabold leading-none select-none">
                      {accountInitial}
                    </span>
                  )}
                </button>

                {userMenuOpen &&
                  typeof document !== "undefined" &&
                  createPortal(
                    <div
                      ref={userMenuPanelRef}
                      role="menu"
                      aria-label={t("auth.accountIconAria")}
                      style={
                        userMenuCoords
                          ? {
                              top: `${userMenuCoords.top}px`,
                              left:
                                userMenuCoords.left !== undefined
                                  ? `${userMenuCoords.left}px`
                                  : undefined,
                              right:
                                userMenuCoords.right !== undefined
                                  ? `${userMenuCoords.right}px`
                                  : undefined,
                              width:
                                userMenuCoords.width !== undefined
                                  ? `${userMenuCoords.width}px`
                                  : undefined,
                              maxHeight: `calc(100dvh - ${userMenuCoords.top + 12}px)`,
                            }
                          : { visibility: "hidden" }
                      }
                      className="fixed rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl py-2 z-[70] overflow-y-auto overscroll-contain max-w-[calc(100vw-24px)]"
                    >
                    {/* Account Identity Summary */}
                    <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                      {displayUser?.photoURL ? (
                        <img
                          src={displayUser.photoURL}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                          {accountInitial}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {accountDisplayName}
                        </div>
                        {accountEmail && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {accountEmail}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Account Menu Actions: Profile, Subscription, Logout */}
                    <div className="py-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setIsProfileModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{t("auth.profileMenu")}</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSettingsSection("subscription");
                          handleSelectTab("settings");
                          setUserMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                      >
                        {freeCommunityMode && !isSimulationActive ? (
                          <Settings className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Crown className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        )}
                        <span className="truncate">
                          {freeCommunityMode && !isSimulationActive
                            ? t("nav.settings")
                            : t("auth.subscriptionMenu")}
                        </span>
                      </button>

                      {isAdminUser && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            handleSelectTab("admin");
                            setUserMenuOpen(false);
                          }}
                          className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate">{t("nav.admin")}</span>
                        </button>
                      )}
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-1">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isLoggingOutMenu}
                        onClick={async () => {
                          setIsLoggingOutMenu(true);
                          try {
                            await handleLogout();
                          } finally {
                            setIsLoggingOutMenu(false);
                          }
                        }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isLoggingOutMenu ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <LogOut className="w-4 h-4 shrink-0" />
                        )}
                        <span>{t("auth.logoutBtn")}</span>
                      </button>
                    </div>
                    </div>,
                    document.body
                  )}
              </div>

              {/* Compact Supabase Cloud Storage & Multi-Device Sync Indicator */}
              {(isSupabaseCloudActive ||
                cloudAuthMethod === "email" ||
                cloudAuthMethod === "google") &&
              supabaseUser ? (() => {
                const isCloudOffline = !isOnline || supabaseSyncStatus === "offline";
                const isCloudSyncing = !isCloudOffline && supabaseSyncStatus === "syncing";
                const isCloudError = !isCloudOffline && supabaseSyncStatus === "error";
                const cloudTooltip = isCloudOffline
                  ? t("header.cloudOfflineShort")
                  : isCloudSyncing
                  ? t("header.cloudSyncingShort")
                  : isCloudError
                  ? t("header.cloudError")
                  : supabaseLastSyncTime
                  ? `${t("header.cloudActiveTooltip")} (${new Date(supabaseLastSyncTime).toLocaleTimeString()})`
                  : t("header.cloudActiveTooltip");

                const cloudSurfaceClass = isCloudOffline
                  ? "border-amber-200/90 dark:border-amber-800/70 bg-amber-50/90 hover:bg-amber-100/80 dark:bg-amber-950/35 dark:hover:bg-amber-950/55 text-amber-700 dark:text-amber-300"
                  : isCloudSyncing
                  ? "border-sky-200/90 dark:border-sky-800/70 bg-sky-50/90 hover:bg-sky-100/80 dark:bg-sky-950/35 dark:hover:bg-sky-950/55 text-sky-700 dark:text-sky-300"
                  : isCloudError
                  ? "border-rose-200/90 dark:border-rose-800/70 bg-rose-50/90 hover:bg-rose-100/80 dark:bg-rose-950/35 dark:hover:bg-rose-950/55 text-rose-700 dark:text-rose-300"
                  : "border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200";

                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("backup")}
                    aria-label={cloudTooltip}
                    title={cloudTooltip}
                    className={`h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 sm:h-9 sm:w-auto inline-flex items-center justify-center gap-1.5 sm:px-2.5 rounded-xl border text-xs font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70 ${cloudSurfaceClass}`}
                  >
                    {isCloudOffline ? (
                      <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : isCloudError ? (
                      <CloudAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : isCloudSyncing ? (
                      <Cloud className="w-4 h-4 animate-pulse shrink-0" aria-hidden="true" />
                    ) : (
                      <Cloud
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="hidden lg:inline text-[11px] font-semibold">
                      {t("header.cloudShort")}
                    </span>
                  </button>
                );
              })() : null}

              <ThemeToggle />
              <LanguageSwitcher />

              <NotificationCenter
                store={notificationsStore}
                onMarkAsRead={handleMarkNotificationRead}
                onMarkAllAsRead={handleMarkAllNotificationsRead}
                onDismiss={handleDismissNotification}
                onDelete={handleDeleteNotification}
                onClearAll={handleClearAllNotifications}
                onOpenTarget={handleOpenNotificationTarget}
                onOpenCalendarDate={(dateKey) => handleOpenCalendar(dateKey)}
                onCompleteTransaction={(monthKey, kind, recordId) =>
                  handleToggleRecordCompletion(monthKey, kind, recordId, true)
                }
              />
            </div>
          </div>

          {/* Row 2: Desktop Navigation (Hidden on mobile < md, visible on desktop >= md) */}
          <div className="py-2 hidden md:block max-w-full overflow-x-clip">
            <nav
              ref={desktopNavRef}
              aria-label={t("nav.desktopNavAria")}
              className="flex items-center justify-start gap-0.5 lg:gap-1 p-1 max-w-full bg-slate-100/90 dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xs overflow-x-auto overscroll-x-contain scroll-px-2 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] dark:[scrollbar-color:#475569_transparent]"
            >
              {visibleDesktopTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const label = t(tab.labelKey);
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      desktopTabRefs.current[tab.id] = el;
                    }}
                    type="button"
                    onClick={() => handleSelectTab(tab.id)}
                    onFocus={(e) => {
                      e.currentTarget.scrollIntoView({
                        behavior: "smooth",
                        block: "nearest",
                        inline: "nearest",
                      });
                    }}
                    className={`flex-1 min-w-fit shrink-0 flex items-center justify-center gap-1 lg:gap-1.5 py-2 px-2 lg:px-2.5 rounded-lg text-[11px] xl:text-xs font-medium transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${
                      isActive
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold shadow-xs border border-slate-200/80 dark:border-slate-700/80"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/50 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 ${
                        isActive ? tab.accentColor : "text-slate-500 dark:text-slate-400"
                      }`}
                    />
                    <span className="whitespace-nowrap">{label}</span>
                    {tab.id === "inventory" && showInventoryLock && (
                      <Lock
                        className="w-3 h-3 text-purple-500 dark:text-purple-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      {isAdminUser && isSimulationActive && simulatedPlan && (
        <div
          role="status"
          className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/80 px-3 sm:px-6 lg:px-8 py-2.5"
        >
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-start sm:items-center gap-2 text-amber-900 dark:text-amber-100 min-w-0">
              <FlaskConical className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <span className="font-bold mr-1.5">
                  {t("subscription.simulationBannerTitle")}
                </span>
                <span className="opacity-90">
                  {t("subscription.simulationBannerDesc", { plan: simulatedPlan })}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={exitPlanSimulation}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors self-start sm:self-center"
            >
              {t("subscription.exitSimulationBtn")}
            </button>
          </div>
        </div>
      )}

      <PrivacyUpdateBanner
        userId={activeUid}
        onOpenPrivacy={() => setLegalModalDoc("privacy")}
      />

      {/* Main Content (keyed by activeUid + workspaceRevision so switching accounts cleanly remounts all local tab state) */}
      <main
        ref={mainContentRef}
        key={`${activeUid}-${workspaceRevision}`}
        className="flex-1 max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 w-full pb-28 md:pb-8"
      >
        {activeTab === "dashboard" && (
          <DashboardTab
            monthlyData={monthlyData}
            globalSavings={globalSavings}
            onNavigateTab={handleSelectTab}
            onOpenInventory={handleOpenInventoryFilter}
            onOpenCalendar={handleOpenCalendar}
            onOpenRecord={handleOpenDashboardRecord}
            onTriggerSync={triggerAutoSync}
            onToggleRecordCompletion={handleToggleRecordCompletion}
            onOpenSubscriptionUsage={() => handleSelectTab("settings")}
            resetRevision={dashboardResetRevision}
          />
        )}

        {activeTab === "monthly" && (
          <MonthlyExpensesTab
            currentMonth={expensesSelectedMonth}
            initialData={expensesMonthRecord}
            onSaveExpenses={handleSaveExpenses}
            allMonthlyData={monthlyData}
            onMonthChange={updateExpensesSelectedMonth}
            onOpenCalendar={handleOpenCalendar}
            pendingRecordTarget={pendingRecordTarget}
            onConsumeRecordTarget={() => setPendingRecordTarget(null)}
            onOpenSubscriptionUsage={() => handleSelectTab("settings")}
          />
        )}

        {activeTab === "income" && (
          <IncomeTab
            currentMonth={incomeSelectedMonth}
            allMonthlyData={monthlyData}
            onMonthChange={updateIncomeSelectedMonth}
            onSaveIncomesForMonth={handleSaveIncomesForMonth}
            onPropagateRecurringTemplate={handlePropagateRecurringTemplate}
            onAllocateIncomeToSavings={handleAllocateIncomeToSavings}
            onTriggerSync={triggerAutoSync}
            onOpenCalendar={handleOpenCalendar}
            pendingRecordTarget={pendingRecordTarget}
            onConsumeRecordTarget={() => setPendingRecordTarget(null)}
          />
        )}

        {activeTab === "calendar" && (
          <CalendarTab
            monthlyData={monthlyData}
            initialDateKey={calendarInitialDate}
            onConsumeInitialDate={() => setCalendarInitialDate(null)}
            onToggleRecordCompletion={({ monthKey, recordType, id, nextCompleted }) =>
              handleToggleRecordCompletion(monthKey, recordType, id, nextCompleted)
            }
            onMaterializeProjectedEvent={handleMaterializeProjectedEvent}
            onOpenEvent={handleOpenRecordFromCalendar}
            onNavigateTab={handleSelectTab}
          />
        )}

        {activeTab === "electricity" && (
          <ElectricityTab
            onAddToExpenses={handleAddElectricityToExpenses}
            monthlyData={monthlyData}
            onAddManualElectricityExpense={handleAddManualElectricityExpense}
          />
        )}

        {activeTab === "savings" && (
          <SavingsTab
            onUpdateSavings={handleUpdateGlobalSavings}
            savingsData={globalSavings}
            allMonthlyData={monthlyData}
            onTriggerSync={triggerAutoSync}
            pendingRecordTarget={pendingRecordTarget}
            onConsumeRecordTarget={() => setPendingRecordTarget(null)}
          />
        )}

        {activeTab === "reports" && (
          <MonthlyReportsTab
            monthlyData={monthlyData}
            globalSavings={globalSavings}
          />
        )}

        {activeTab === "budgets" && (
          <BudgetManagementTab
            monthlyData={monthlyData}
            onNavigateTab={handleSelectTab}
          />
        )}

        {activeTab === "inventory" && (
          <HomeInventoryTab
            onInventoryChanged={triggerAutoSync}
            actor={displayUser?.email || displayUser?.displayName || undefined}
            pendingQuickFilter={pendingInventoryFilter}
            onConsumePendingFilter={() => setPendingInventoryFilter(null)}
            onOpenSubscriptionUsage={() => handleSelectTab("settings")}
          />
        )}

        {activeTab === "ai-analysis" && (
          <AiAnalysisTab
            monthlyData={monthlyData}
            globalSavings={globalSavings}
            currentMonth={defaultCurrentMonth}
            onNavigateTab={handleSelectTab}
            onOpenRecord={handleOpenDashboardRecord}
            onOpenSubscriptionUsage={() => handleSelectTab("settings")}
          />
        )}

        {activeTab === "backup" && (
          <BackupRestoreSection
            onDataRestored={handleDataRestored}
            onOpenSubscriptionUsage={() => handleSelectTab("settings")}
          />
        )}

        {activeTab === "settings" && (
          <SubscriptionUsageSection
            initialSection={settingsSection}
            onSectionChange={setSettingsSection}
            onOpenLegal={setLegalModalDoc}
          />
        )}

        {activeTab === "admin" && isAdminUser && <AdminPortalTab />}
      </main>

      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 mt-auto transition-colors mb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:mb-0">
        <div className="max-w-6xl mx-auto px-4 py-5 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {APP_NAME} © {new Date().getFullYear()}
            </span>
            <span aria-hidden="true">·</span>
            <BrandTagline />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 sm:gap-x-5 text-[11px] min-[390px]:text-xs max-w-full">
            <button
              type="button"
              onClick={() => setIsAboutOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>{t("header.aboutApp")}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSupportOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300 hover:text-amber-700 dark:hover:text-amber-200 font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Coffee className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>{t("brand.supportMenu")}</span>
            </button>
            <button
              type="button"
              onClick={handleShareApp}
              className="shrink-0 inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{shareCopied ? t("header.copiedShort") : t("brand.share")}</span>
            </button>
          </div>
        </div>
      </footer>

      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
        onOpenSupport={() => {
          setIsAboutOpen(false);
          setIsSupportOpen(true);
        }}
        onOpenLegal={(doc) => {
          setIsAboutOpen(false);
          setLegalModalDoc(doc);
        }}
      />
      <SupportModal
        isOpen={isSupportOpen}
        onClose={() => setIsSupportOpen(false)}
      />

      {/* Mobile "More" Drawer / Sheet (md:hidden) */}
      {isMobileMoreOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex flex-col justify-end sheet-backdrop-safe overscroll-none"
          role="dialog"
          aria-modal="true"
        >
          {/* Backdrop */}
          <div
            onClick={() => setIsMobileMoreOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs touch-none animate-in fade-in duration-150"
            aria-hidden="true"
          />

          {/* Drawer Content (avoid lingering transform on scroll container parent for iOS WebKit scroll stability) */}
          <div className="relative w-full bg-white dark:bg-slate-900 rounded-t-3xl border-t border-slate-200 dark:border-slate-800 sheet-panel-safe flex flex-col overflow-hidden shadow-2xl z-10 animate-in fade-in duration-150">
            <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0 touch-none">
              <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                    {t("header.moreTitle")}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {t("header.moreSubtitle")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMoreOpen(false)}
                  className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  aria-label={t("header.closeMenuAria")}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] overflow-y-auto overflow-x-hidden flex-1 min-h-0 overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch]">
              <div className="space-y-2">
                {visibleMobileMoreTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectTab(tab.id)}
                      className={`w-full min-h-[52px] flex items-center justify-between gap-2 p-3.5 rounded-2xl transition-all cursor-pointer ${
                        isActive
                          ? tab.drawerActiveClass
                          : "hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tab.drawerIconClass}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="text-left min-w-0 flex-1">
                          <span className="text-sm font-bold flex items-center gap-1.5 truncate">
                            <span className="truncate">{t(tab.labelKey)}</span>
                            {tab.id === "inventory" && showInventoryLock && (
                              <Lock
                                className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 block truncate">
                            {t(tab.descriptionKey)}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label={t("header.moreTitle")}
                className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 min-[390px]:gap-x-5 text-[11px] min-[390px]:text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    setIsAboutOpen(true);
                  }}
                  className="min-h-[44px] shrink-0 px-1 inline-flex items-center justify-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white active:opacity-75 font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                  <span>{t("header.aboutApp")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    setIsSupportOpen(true);
                  }}
                  className="min-h-[44px] shrink-0 px-1 inline-flex items-center justify-center gap-1.5 text-amber-600 dark:text-amber-300 hover:text-amber-700 dark:hover:text-amber-200 active:opacity-75 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Coffee className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
                  <span>{t("brand.supportMenu")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    handleShareApp();
                  }}
                  className="min-h-[44px] shrink-0 px-1 inline-flex items-center justify-center gap-1.5 text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 active:opacity-75 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span>
                    {shareCopied ? t("header.copiedShort") : t("brand.share")}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (md:hidden) */}
      <nav
        aria-label={t("header.mobileNavBarAria")}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe shadow-lg"
      >
        <div className="grid grid-cols-6 items-center h-16 px-1">
          {MOBILE_PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center transition-all cursor-pointer ${
                  isActive
                    ? `${tab.accentColor} font-bold scale-105`
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span className="text-[10px] tracking-tight truncate max-w-full px-0.5">
                  {t(tab.labelKey)}
                </span>
              </button>
            );
          })}

          {/* 6. More */}
          <button
            type="button"
            onClick={() => setIsMobileMoreOpen((prev) => !prev)}
            className={`min-h-[48px] flex flex-col items-center justify-center transition-all cursor-pointer ${
              visibleMobileMoreTabs.some((tab) => tab.id === activeTab) || isMobileMoreOpen
                ? "text-indigo-600 dark:text-indigo-400 font-bold scale-105"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <SlidersHorizontal className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">{t("nav.more")}</span>
          </button>
        </div>
      </nav>

      {/* Google Drive Backup Restore & Conflict Resolution Modal (Premium & Admin Unrestricted only) */}
      {isGoogleDriveBackupEntitled &&
        canUseGoogleDriveRestore() &&
        syncConflict &&
        syncConflict.uid === activeUid &&
        !isGlobalRestoreModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in">
            <div
              role="dialog"
              aria-modal="true"
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full modal-panel-safe sm:max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95"
            >
              <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 shrink-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`p-2.5 sm:p-3 rounded-xl shrink-0 ${
                      syncConflict.reason === "fresh_device"
                        ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    {syncConflict.reason === "fresh_device" ? (
                      <DownloadCloud className="w-5 h-5 sm:w-6 sm:h-6" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                      {syncConflict.reason === "fresh_device"
                        ? t("backup.conflictModal.freshTitle")
                        : syncConflict.reason === "cloud_newer"
                        ? t("backup.conflictModal.cloudNewerTitle")
                        : t("backup.conflictModal.divergedTitle")}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {user?.email || t("backup.conflictModal.yourAccountFallback")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={dismissSyncConflict}
                  aria-label={t("common.close")}
                  className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {syncConflict.reason === "fresh_device"
                    ? t("backup.conflictModal.freshBody")
                    : t("backup.conflictModal.divergedBody")}
                </p>

                {/* Version Comparison Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {t("backup.conflictModal.localVersionTitle")}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                      {syncConflict.localUpdatedAt
                        ? formatLocalizedDateTime(syncConflict.localUpdatedAt, language)
                        : t("backup.conflictModal.noRecordedChange")}
                    </div>
                    <div className="mt-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {t("backup.conflictModal.countsLine", {
                        expenses: syncConflict.localSummary.expensesCount,
                        incomes: syncConflict.localSummary.incomeCount,
                      })}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 min-w-0">
                    <div className="font-bold text-emerald-900 dark:text-emerald-200">
                      {t("backup.conflictModal.cloudVersionTitle")}
                    </div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400 mt-0.5 break-words">
                      {syncConflict.cloudUpdatedAt
                        ? formatLocalizedDateTime(syncConflict.cloudUpdatedAt, language)
                        : t("backup.conflictModal.availableArchive")}
                    </div>
                    {syncConflict.cloudBackup && (
                      <div className="mt-1.5 text-[11px] font-medium text-emerald-900 dark:text-emerald-200">
                        {t("backup.conflictModal.countsLine", {
                          expenses: syncConflict.cloudBackup.summary.expensesCount,
                          incomes: syncConflict.cloudBackup.summary.incomeCount,
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row flex-wrap items-center justify-end gap-2 shrink-0">
                {syncConflict.reason !== "fresh_device" && (
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={async () => {
                      setIsResolvingConflict(true);
                      try {
                        const res = await resolveConflictUseLocal();
                        if (res?.success) {
                          dispatchManualBackupNotification("manual_backup");
                        }
                      } finally {
                        setIsResolvingConflict(false);
                      }
                    }}
                    className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isResolvingConflict ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <UploadCloud className="w-4 h-4 shrink-0" />
                    )}
                    <span>{t("backup.useLocalBtn")}</span>
                  </button>
                )}

                {syncConflict.cloudBackup && (
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={() => {
                      const res = resolveConflictRestoreCloud("merge");
                      if (res?.success) {
                        dispatchManualBackupNotification("manual_restore");
                      }
                    }}
                    className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    <DownloadCloud className="w-4 h-4 shrink-0" />
                    <span>
                      {syncConflict.reason === "fresh_device"
                        ? t("backup.conflictModal.restoreFromDrive")
                        : t("backup.restoreMergeBtn")}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsGlobalRestoreModalOpen(true)}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                >
                  {t("backup.conflictModal.moreOptions")}
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Fallback Auto-Detected Google Drive Backup Restore Offer (Premium & Admin Unrestricted only) */}
      {isGoogleDriveBackupEntitled &&
        canUseGoogleDriveRestore() &&
        !syncConflict &&
        pendingRestoreOffer &&
        pendingRestoreOffer.uid === activeUid &&
        !isGlobalRestoreModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in">
            <div
              role="dialog"
              aria-modal="true"
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full modal-panel-safe sm:max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95"
            >
              <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 shrink-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="p-2.5 sm:p-3 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 rounded-xl shrink-0">
                    <DownloadCloud className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                      {t("backup.conflictModal.freshTitle")}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {user?.email || t("backup.conflictModal.yourAccountFallback")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={dismissRestoreOffer}
                  aria-label={t("common.close")}
                  className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t("backup.conflictModal.restoreOfferBody", {
                    datePart: pendingRestoreOffer.fileInfo.modifiedTime
                      ? `${t("backup.conflictModal.ofDatePrefix")}${formatLocalizedDateTime(
                          pendingRestoreOffer.fileInfo.modifiedTime,
                          language
                        )}`
                      : "",
                  })}
                </p>
              </div>

              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col-reverse sm:flex-row flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={dismissRestoreOffer}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  {t("backup.conflictModal.laterBtn")}
                </button>
                <button
                  type="button"
                  onClick={() => setIsGlobalRestoreModalOpen(true)}
                  className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer"
                >
                  <DownloadCloud className="w-4 h-4 shrink-0" />
                  <span>{t("backup.conflictModal.restoreFromDrive")}</span>
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Global Drive Restore Modal (for fresh-device login flow) */}
      <DriveRestoreModal
        isOpen={isGlobalRestoreModalOpen}
        onClose={() => setIsGlobalRestoreModalOpen(false)}
        onSuccess={() => {
          setIsGlobalRestoreModalOpen(false);
          handleDataRestored();
        }}
      />

      {/* Dedicated Account Profile Modal */}
      <ProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        onOpenSubscription={() => {
          setSettingsSection("subscription");
          handleSelectTab("settings");
        }}
        onOpenAccount={() => {
          setSettingsSection("account");
          handleSelectTab("settings");
        }}
        onLogout={handleLogout}
      />

      {/* Premium Feature Gate Dialog (Home Inventory / Archive Restore) */}
      <PremiumFeatureDialog
        isOpen={premiumGateVariant !== null}
        variant={premiumGateVariant ?? "inventory"}
        onClose={() => setPremiumGateVariant(null)}
        onUpgradeToPremium={() => {
          setSettingsSection("subscription");
          handleSelectTab("settings");
        }}
      />

      {/* Supabase Account Auth, Password Recovery & Legal Modals */}
      <AuthModal />
      <PasswordRecoveryModal />
      <LegalDocumentModal
        doc={legalModalDoc}
        onClose={handleCloseLegalModal}
        onSwitchDoc={setLegalModalDoc}
      />
    </div>
  );
};

const App: React.FC = () => {
  return (
    <I18nProvider>
      <ThemeProvider>
        <SupabaseAuthProvider>
          <CloudSyncProvider>
            <SubscriptionProvider>
              <AppContent />
            </SubscriptionProvider>
          </CloudSyncProvider>
        </SupabaseAuthProvider>
      </ThemeProvider>
    </I18nProvider>
  );
};

export default App;
