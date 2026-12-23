import React, { useEffect, useState } from "react";
import { Shield, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { PRIVACY_POLICY_LAST_UPDATED_DATE } from "./legalTypes";

interface PrivacyUpdateBannerProps {
  userId: string;
  onOpenPrivacy: () => void;
}

function getDismissKey(userId: string): string {
  const safeUid = (userId || "guest").trim() || "guest";
  return `budgetflows_user_${safeUid}_PrivacyNoticeDismissed_${PRIVACY_POLICY_LAST_UPDATED_DATE}`;
}

function isDismissedInStorage(userId: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(getDismissKey(userId)) === "1";
  } catch {
    return false;
  }
}

export const PrivacyUpdateBanner: React.FC<PrivacyUpdateBannerProps> = ({
  userId,
  onOpenPrivacy,
}) => {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState<boolean>(() => isDismissedInStorage(userId));

  useEffect(() => {
    setDismissed(isDismissedInStorage(userId));
  }, [userId]);

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(getDismissKey(userId), "1");
    } catch {
      // Ignore storage quota or restricted mode failures; keep dismissed for current session.
    }
  };

  return (
    <div
      role="region"
      aria-label={t("legal.privacyUpdateBannerTitle")}
      className="bg-emerald-50/90 dark:bg-emerald-950/35 border-b border-emerald-200/80 dark:border-emerald-900/60 transition-colors"
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            <Shield size={15} aria-hidden="true" />
          </div>
          <div className="min-w-0 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            <span className="font-bold text-emerald-900 dark:text-emerald-200">
              {t("legal.privacyUpdateBannerTitle")}
            </span>{" "}
            <span className="text-slate-700 dark:text-slate-300">
              {t("legal.privacyUpdateBannerBody")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            {t("legal.privacyUpdateBannerAction")}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t("legal.privacyUpdateBannerDismissAria")}
            className="min-h-[32px] min-w-[32px] p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-emerald-100/80 dark:text-slate-300 dark:hover:text-white dark:hover:bg-emerald-900/60 inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
