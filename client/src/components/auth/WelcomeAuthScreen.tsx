import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Cloud,
  FileText,
  Info,
  Coffee,
  Loader2,
  LogIn,
  RefreshCw,
  ScanLine,
  Share2,
  Shield,
  Sparkles,
  TrendingUp,
  User,
  UserPlus,
} from "lucide-react";
import type { LegalDocKind } from "@/components/legal/legalTypes";
import { useI18n } from "@/i18n";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { getSupabaseClientAsync } from "@/utils/supabaseClient";
import { loadAppRuntimeConfig } from "@/utils/supabaseProfileService";
import {
  APP_NAME,
  BrandHeaderLockup,
  BrandMark,
  BrandTagline,
} from "@/components/brand/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";

const GoogleLogoIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

interface WelcomeAuthScreenProps {
  onOpenAbout: () => void;
  onOpenSupport: () => void;
  onOpenLegal: (doc: LegalDocKind) => void;
  onShare: () => void;
  shareCopied: boolean;
}

export const WelcomeAuthScreen: React.FC<WelcomeAuthScreenProps> = ({
  onOpenAbout,
  onOpenSupport,
  onOpenLegal,
  onShare,
  shareCopied,
}) => {
  const { t } = useI18n();
  const { isConfigured, loginWithGoogle, openAuthModal } = useSupabaseAuth();

  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [isFreeCommunityMode, setIsFreeCommunityMode] = useState<boolean>(true);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    (async () => {
      try {
        const client = await getSupabaseClientAsync();
        if (!client || !active) return;
        const { config } = await loadAppRuntimeConfig(client);
        if (active && config.runtimeConfigAvailable) {
          setIsFreeCommunityMode(config.freeCommunityMode);
        }
      } catch {
        // Keep safe default Community Edition badge until config explicitly indicates commercial mode
      }
    })();
    return () => {
      active = false;
    };
  }, [isConfigured]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [accountMenuOpen]);

  const handleGoogleContinue = async () => {
    setErrorMessage(null);
    setAccountMenuOpen(false);
    setGoogleLoading(true);
    try {
      const res = await loginWithGoogle();
      if (!res.success) {
        setErrorMessage(res.error || t("auth.genericError"));
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const includedFeatures = [
    {
      icon: ScanLine,
      label: t("auth.welcomeFeatureOcr"),
      color: "text-sky-600 dark:text-sky-400",
    },
    {
      icon: Sparkles,
      label: t("auth.welcomeFeatureAiChat"),
      color: "text-indigo-600 dark:text-indigo-400",
    },
    {
      icon: TrendingUp,
      label: t("auth.welcomeFeatureAiInsights"),
      color: "text-amber-600 dark:text-amber-400",
    },
    {
      icon: Cloud,
      label: t("auth.welcomeFeatureCloudBackup"),
      color: "text-emerald-600 dark:text-emerald-400",
    },
    {
      icon: RefreshCw,
      label: t("auth.welcomeFeatureDeviceSync"),
      color: "text-purple-600 dark:text-purple-400",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200 relative overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(circle_at_50%_0%,rgba(79,70,229,0.12),transparent_68%)] dark:bg-[radial-gradient(circle_at_50%_0%,rgba(99,102,241,0.18),transparent_68%)]"
      />

      {/* Minimal Viewport-Safe Top Bar */}
      <header className="bg-white/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-5xl mx-auto header-safe-x">
          <div className="flex items-center justify-between h-14 sm:h-15 gap-2">
            <div className="flex items-center min-w-0 shrink">
              <BrandHeaderLockup />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Account Icon Entry Point (Logged Out) */}
              <div ref={accountMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  aria-label={t("auth.accountIconAria")}
                  title={t("auth.accountIconAria")}
                  className={`h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                    accountMenuOpen
                      ? "bg-indigo-50 dark:bg-indigo-950/70 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300"
                      : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  <User className="w-4 h-4" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label={t("auth.accountIconAria")}
                    className="fixed left-3 right-3 top-[58px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!isConfigured || googleLoading}
                      onClick={handleGoogleContinue}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <GoogleLogoIcon className="w-4 h-4 shrink-0" />
                      <span>{t("auth.continueWithGoogle")}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        openAuthModal("login");
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                    >
                      <LogIn className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>{t("auth.loginBtn")}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        openAuthModal("register");
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{t("auth.createAccountAction")}</span>
                    </button>
                  </div>
                )}
              </div>

              <ThemeToggle />
              <LanguageSwitcher />
            </div>
          </div>
        </div>
      </header>

      {/* Main Welcome Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-3.5 sm:px-6 py-6 sm:py-12">
        <div className="w-full max-w-md bg-white dark:bg-[#16181d] rounded-3xl border border-slate-200/90 dark:border-slate-800/90 shadow-lg p-5 sm:p-8 space-y-6 animate-in fade-in duration-200">
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center space-y-3">
            <BrandMark size={64} />
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-white">
                Budget Force{" "}
                <span className="text-sky-600 dark:text-sky-400">365</span>
              </h1>
              <div className="text-xs sm:text-sm">
                <BrandTagline />
              </div>
            </div>

            {isFreeCommunityMode ? (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("auth.welcomeCommunityBadge")}</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-200 text-xs font-extrabold">
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{t("auth.welcomeTrialBadge")}</span>
              </div>
            )}
          </div>

          {/* Included Features List */}
          <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t("auth.welcomeIncludedHeading")}
            </p>
            <ul className="space-y-2">
              {includedFeatures.map((feat) => {
                const FeatIcon = feat.icon;
                return (
                  <li
                    key={feat.label}
                    className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </span>
                    <FeatIcon className={`w-4 h-4 shrink-0 ${feat.color}`} />
                    <span>{feat.label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {!isConfigured && (
            <div
              role="alert"
              className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-3 text-xs text-amber-800 dark:text-amber-200"
            >
              {t("auth.notConfiguredNotice")}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3 text-xs font-medium text-rose-700 dark:text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          {/* Primary Actions */}
          <div className="space-y-3">
            <button
              type="button"
              disabled={!isConfigured || googleLoading}
              onClick={handleGoogleContinue}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 font-bold text-sm shadow-xs transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {googleLoading ? (
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
              ) : (
                <GoogleLogoIcon className="w-5 h-5 shrink-0" />
              )}
              <span>{t("auth.continueWithGoogle")}</span>
            </button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="shrink-0 mx-3 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t("auth.orDivider")}
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!isConfigured || googleLoading}
                onClick={() => openAuthModal("register")}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>{t("auth.createAccountAction")}</span>
              </button>

              <button
                type="button"
                disabled={!isConfigured || googleLoading}
                onClick={() => openAuthModal("login")}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>{t("auth.loginBtn")}</span>
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-center text-slate-500 dark:text-slate-400 pt-1">
              {t("legal.welcomeNotice")}{" "}
              <button
                type="button"
                onClick={() => onOpenLegal("terms")}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t("legal.termsOfService")}
              </button>{" "}
              &{" "}
              <button
                type="button"
                onClick={() => onOpenLegal("privacy")}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t("legal.privacyPolicy")}
              </button>
              .
            </p>
          </div>
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 bg-white/90 dark:bg-slate-900/90 border-t border-slate-200/80 dark:border-slate-800/80 py-4 px-4">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {APP_NAME} © {new Date().getFullYear()}
            </span>
            <span aria-hidden="true">·</span>
            <BrandTagline />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] min-[390px]:text-xs">
            <button
              type="button"
              onClick={onOpenAbout}
              className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>{t("header.aboutApp")}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSupport}
              className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300 hover:text-amber-700 dark:hover:text-amber-200 font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Coffee className="w-3.5 h-3.5 shrink-0" />
              <span>{t("brand.supportMenu")}</span>
            </button>
            <button
              type="button"
              onClick={onShare}
              className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>{shareCopied ? t("header.copiedShort") : t("brand.share")}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal("privacy")}
              className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>{t("legal.privacyPolicy")}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal("terms")}
              className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>{t("legal.termsOfService")}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
