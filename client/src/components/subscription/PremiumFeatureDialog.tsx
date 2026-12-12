import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, Crown, FolderArchive, HardDrive, Package, X } from "lucide-react";
import { useI18n } from "@/i18n";

export type PremiumGateVariant = "inventory" | "archive_import" | "google_drive";

interface PremiumFeatureDialogProps {
  isOpen: boolean;
  variant: PremiumGateVariant;
  onClose: () => void;
  onUpgradeToPremium?: () => void;
}

export const PremiumFeatureDialog: React.FC<PremiumFeatureDialogProps> = ({
  isOpen,
  variant,
  onClose,
  onUpgradeToPremium,
}) => {
  const { t } = useI18n();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const isArchive = variant === "archive_import";
  const isGoogleDrive = variant === "google_drive";

  const title = isArchive
    ? t("subscription.premiumArchiveGate.title")
    : isGoogleDrive
    ? t("subscription.premiumGoogleDriveGate.title")
    : t("subscription.premiumInventoryGate.title");

  const subtitle = isArchive
    ? t("subscription.premiumArchiveGate.subtitle")
    : isGoogleDrive
    ? t("subscription.premiumGoogleDriveGate.subtitle")
    : t("subscription.premiumInventoryGate.subtitle");

  const items = isArchive
    ? [
        t("subscription.premiumArchiveGate.itemRestoreBackups"),
        t("subscription.premiumArchiveGate.itemMigrateAccounts"),
        t("subscription.premiumArchiveGate.itemRecoverArchived"),
      ]
    : isGoogleDrive
    ? [
        t("subscription.premiumGoogleDriveGate.itemGoogleDriveBackup"),
        t("subscription.premiumGoogleDriveGate.itemGoogleDriveRestore"),
        t("subscription.premiumGoogleDriveGate.itemBackupRecovery"),
        t("subscription.premiumGoogleDriveGate.itemExtraProtection"),
      ]
    : [
        t("subscription.premiumInventoryGate.itemHomeInventory"),
        t("subscription.premiumInventoryGate.itemInventoryTracking"),
        t("subscription.premiumInventoryGate.itemInventoryInsights"),
        t("subscription.premiumInventoryGate.itemInventoryAi"),
        t("subscription.premiumInventoryGate.itemInventoryAnalytics"),
        t("subscription.premiumInventoryGate.itemAddFromExpenses"),
      ];

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-w-md w-full modal-panel-safe bg-white dark:bg-[#16181d] rounded-3xl border border-purple-200/80 dark:border-purple-900/60 shadow-2xl p-5 sm:p-6 space-y-5 animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200/80 dark:border-purple-800/70 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
              {isArchive ? (
                <FolderArchive className="w-5 h-5" />
              ) : isGoogleDrive ? (
                <HardDrive className="w-5 h-5" />
              ) : (
                <Package className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                <Crown className="w-3 h-3 shrink-0" />
                <span>{t("subscription.plans.PREMIUM.name")}</span>
              </span>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                {title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
            {subtitle}
          </p>
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item}
                className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                <span className="w-5 h-5 rounded-full bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onUpgradeToPremium?.();
            }}
            className="min-h-[46px] flex-1 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Crown className="w-4 h-4 shrink-0" />
            <span>{t("subscription.upgradeToPremiumBtn")}</span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {t("subscription.trialPrompt.notNowBtn")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
