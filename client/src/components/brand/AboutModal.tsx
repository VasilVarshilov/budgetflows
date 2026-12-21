import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  CheckSquare,
  Cloud,
  Coffee,
  Copy,
  FileBarChart2,
  FileText,
  HardDrive,
  Layers,
  LineChart,
  Mail,
  MessageSquare,
  Package,
  PackagePlus,
  PiggyBank,
  ScanLine,
  Share2,
  Shield,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Target,
  Wallet,
  X,
} from "lucide-react";
import {
  APP_NAME,
  APP_PRODUCTION_URL,
  APP_TAGLINE,
  BrandMark,
  BrandTagline,
} from "./BrandLogo";
import type { LegalDocKind } from "@/components/legal/legalTypes";
import {
  APP_FEATURES_CONFIG,
  type AppFeatureCategoryId,
  type AppFeatureIconId,
} from "@/config/appFeatures";
import { useI18n } from "@/i18n";

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSupport?: () => void;
  onOpenLegal?: (doc: LegalDocKind) => void;
}

const FEATURE_CATEGORIES_ORDER: readonly AppFeatureCategoryId[] = [
  "planning",
  "ai",
  "inventory",
  "sync",
  "alerts",
];

const FEATURE_ICON_MAP: Record<AppFeatureIconId, React.ComponentType<{ className?: string }>> = {
  wallet: Wallet,
  target: Target,
  piggyBank: PiggyBank,
  shieldAlert: ShieldAlert,
  calendar: CalendarDays,
  barChart: BarChart3,
  scanLine: ScanLine,
  messageSquare: MessageSquare,
  sparkles: Sparkles,
  fileBarChart: FileBarChart2,
  package: Package,
  lineChart: LineChart,
  packagePlus: PackagePlus,
  checkSquare: CheckSquare,
  hardDrive: HardDrive,
  arrowUpDown: ArrowUpDown,
  cloud: Cloud,
  smartphone: Smartphone,
  bell: Bell,
};

export const AboutModal: React.FC<AboutModalProps> = ({
  isOpen,
  onClose,
  onOpenSupport,
  onOpenLegal,
}) => {
  const [shareCopied, setShareCopied] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    if (!isOpen) {
      setShowFeatures(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const tagline = APP_TAGLINE;
  const feedbackEmail = t("brand.feedbackEmail");

  const handleClose = () => {
    setShowFeatures(false);
    onClose();
  };

  const handleCopyEmail = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && feedbackEmail) {
        await navigator.clipboard.writeText(feedbackEmail);
        setEmailCopied(true);
        setTimeout(() => setEmailCopied(false), 2500);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleShareApp = async () => {
    const shareUrl = APP_PRODUCTION_URL;
    const shareData = {
      title: APP_NAME,
      text: `${APP_NAME} — ${tagline}`,
      url: shareUrl,
    };

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch {
      // User dismissed native share or fallback to clipboard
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={
        showFeatures
          ? t("brand.aboutFeaturesBtn")
          : t("brand.aboutAria", { appName: APP_NAME })
      }
      onClick={handleClose}
    >
      <div
        className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 ${
          showFeatures ? "max-w-xl" : "max-w-md"
        } w-full modal-panel-safe sm:max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {showFeatures && (
              <button
                type="button"
                onClick={() => setShowFeatures(false)}
                aria-label={t("brand.aboutFeaturesBackBtn")}
                className="min-h-[36px] min-w-[36px] shrink-0 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h3 className="text-sm font-bold text-slate-900 dark:text-white min-w-0 flex-1 truncate">
              {showFeatures ? t("brand.aboutFeaturesBtn") : t("brand.aboutTitle")}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t("common.close")}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {showFeatures ? (
          <>
            <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden flex-1 min-h-0 space-y-5 text-left">
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t("brand.featuresList.subtitle")}
              </p>

              {FEATURE_CATEGORIES_ORDER.map((category) => {
                const items = APP_FEATURES_CONFIG.filter(
                  (feature) => feature.category === category
                );
                if (items.length === 0) return null;
                return (
                  <section key={category} className="space-y-2.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400 px-0.5">
                      {t(`brand.featuresList.categories.${category}`)}
                    </h4>
                    <div className="grid grid-cols-1 gap-2">
                      {items.map((feature) => {
                        const IconComponent = FEATURE_ICON_MAP[feature.icon];
                        return (
                          <div
                            key={feature.id}
                            className="rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3 flex items-start gap-3"
                          >
                            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-100 dark:border-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                              <IconComponent className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                                {t(feature.titleKey)}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {t(feature.descriptionKey)}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0 bg-slate-50/60 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowFeatures(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{t("brand.aboutFeaturesBackBtn")}</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                {t("common.close")}
              </button>
            </div>
          </>
        ) : (
          <div className="p-4 sm:p-6 text-center space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-h-0 min-w-0">
            <div className="flex justify-center">
              <BrandMark size={84} detail="full" />
            </div>

            <div className="space-y-1">
              <h4 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Budget Force <span className="text-sky-600 dark:text-sky-400">365</span>
              </h4>
              <p className="text-sm">
                <BrandTagline />
              </p>
            </div>

            {/* Description */}
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>{t("brand.aboutDescription")}</p>
            </div>

            {/* Main App Features Button */}
            <button
              type="button"
              onClick={() => setShowFeatures(true)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-950/80 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>{t("brand.aboutFeaturesBtn")}</span>
            </button>

            {/* Bug Reports & Feature Requests */}
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-4 text-left space-y-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <Mail className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>{t("brand.feedbackTitle")}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t("brand.feedbackLine1")}
                </p>
              </div>

              {/* Compact copyable single-line email card */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/90 px-3 py-2">
                <span className="text-[11px] sm:text-xs font-mono font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap overflow-x-auto select-all min-w-0">
                  {feedbackEmail}
                </span>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  aria-label={t("brand.copyEmailAria")}
                  title={t("brand.copyEmailAria")}
                  className="inline-flex items-center gap-1 shrink-0 min-h-[28px] px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {emailCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {t("brand.emailCopied")}
                      </span>
                    </>
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>
              </div>

              {/* Clear Send Email CTA */}
              <a
                href={`mailto:${feedbackEmail}`}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Mail className="w-4 h-4 shrink-0" />
                <span>{t("brand.sendEmailBtn")}</span>
              </a>
            </div>

            {/* Two Primary Actions: [ Подкрепи ме ] [ Сподели ] */}
            <div className="pt-1 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                {onOpenSupport && (
                  <button
                    type="button"
                    onClick={onOpenSupport}
                    className="min-h-[44px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 dark:bg-amber-400 dark:hover:bg-amber-300 text-slate-950 text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <Coffee className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t("brand.supportMenu")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleShareApp}
                  className={`${
                    onOpenSupport ? "" : "col-span-2"
                  } min-h-[44px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-bold shadow-xs transition-colors cursor-pointer`}
                >
                  {shareCopied ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t("brand.linkCopied")}</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t("brand.share")}</span>
                    </>
                  )}
                </button>
              </div>

              {onOpenLegal && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onOpenLegal("privacy");
                    }}
                    className="min-h-[40px] min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{t("legal.privacyPolicy")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onOpenLegal("terms");
                    }}
                    className="min-h-[40px] min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="truncate">{t("legal.termsOfService")}</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleClose}
                className="w-full min-h-[40px] inline-flex items-center justify-center px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                {t("common.close")}
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              © 2026 Vasil Varshilov.
              <br />
              {t("brand.copyrightAllRightsReserved")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
