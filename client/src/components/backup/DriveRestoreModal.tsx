import React, { useState, useEffect } from "react";
import {
  X,
  Cloud,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
  FileCheck,
  DollarSign,
  Layers,
  PiggyBank,
  Zap,
  Calendar,
  Sliders,
  ShieldCheck,
  AlertOctagon,
} from "lucide-react";
import { useCloudSync } from "@/utils/cloudSyncContext";
import { BackupData } from "@/types";
import { DriveFileInfo } from "@/utils/googleDriveBackup";
import { gatherApplicationData } from "@/utils/backupRestore";
import { dispatchManualBackupNotification } from "@/utils/notificationsEngine";
import { useI18n } from "@/i18n";
import { getIntlLocale } from "@/i18n/helpers";
import { useSubscription } from "@/utils/subscriptionContext";

interface DriveRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const DriveRestoreModal: React.FC<DriveRestoreModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { t, language } = useI18n();
  const { checkGoogleDrive } = useSubscription();
  const {
    user,
    localUpdatedAt,
    downloadAndParseCloudBackup,
    restoreCloudBackup,
  } = useCloudSync();

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupData | null>(null);
  const [fileInfo, setFileInfo] = useState<DriveFileInfo | null>(null);

  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [confirmReplaceChecked, setConfirmReplaceChecked] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  // Current snapshot of local data for comparison
  const [currentSnapshot, setCurrentSnapshot] = useState<BackupData | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const access = checkGoogleDrive("restore");
    if (!access.allowed) {
      setIsLoading(false);
      setBackup(null);
      setFileInfo(null);
      setError(
        access.reason === "entitlement_loading"
          ? t("subscription.loadingEntitlementDesc")
          : access.reason === "entitlement_error"
          ? access.error || t("subscription.errorEntitlementDesc")
          : t("subscription.errors.googleDriveRequiresPremium")
      );
      return;
    }

    setCurrentSnapshot(
      gatherApplicationData(user ? { uid: user.uid, email: user.email } : undefined)
    );
    setIsLoading(true);
    setError(null);
    setBackup(null);
    setFileInfo(null);
    setConfirmReplaceChecked(false);

    downloadAndParseCloudBackup()
      .then((res) => {
        if (res.error) {
          setError(res.error);
        } else if (res.backup && res.fileInfo) {
          setBackup(res.backup);
          setFileInfo(res.fileInfo);
        } else {
          setError(t("backup.driveRestoreModal.noValidBackupErr"));
        }
      })
      .catch((err) => {
        setError(err?.message || t("backup.driveRestoreModal.downloadErr"));
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [isOpen, checkGoogleDrive, downloadAndParseCloudBackup]);

  if (!isOpen) return null;

  const handleConfirmRestore = () => {
    if (!backup) return;
    if (!checkGoogleDrive("restore").allowed) {
      setError(t("subscription.errors.googleDriveRequiresPremium"));
      return;
    }
    if (importMode === "replace" && !confirmReplaceChecked) return;

    setIsRestoring(true);
    try {
      const res = restoreCloudBackup(backup, importMode, fileInfo?.modifiedTime);
      if (res.success) {
        dispatchManualBackupNotification("manual_restore");
        onSuccess();
        onClose();
      } else {
        setError(res.message);
      }
    } catch (e: any) {
      setError(e?.message || t("backup.driveRestoreModal.applyErr"));
    } finally {
      setIsRestoring(false);
    }
  };

  const formatIsoDate = (isoStr?: string) => {
    if (!isoStr) return t("backup.noInfo");
    try {
      const d = new Date(isoStr);
      return d.toLocaleString(getIntlLocale(language), {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return isoStr;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop-safe bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full modal-panel-safe sm:max-h-[92dvh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 rounded-xl shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-bold text-slate-900 dark:text-white text-base sm:text-lg truncate">
                {t("backup.driveRestoreModal.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                {t("backup.driveRestoreModal.profileLabel")}{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {user?.email || t("backup.driveRestoreModal.currentGoogleProfile")}
                </strong>{" "}
                · Google Drive <code>appDataFolder</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={t("common.close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden space-y-5 flex-1 min-h-0">
          {isLoading && (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin" />
              <p className="text-sm font-medium">
                {t("backup.driveRestoreModal.searchingDownloading")}
              </p>
            </div>
          )}

          {error && !isLoading && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-start gap-3">
              <AlertOctagon className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 text-sm font-medium">{error}</div>
            </div>
          )}

          {!isLoading && backup && fileInfo && (
            <>
              {/* Backup Found Metadata Card */}
              <div className="bg-emerald-50/70 dark:bg-emerald-950/30 p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/80 space-y-2">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs uppercase tracking-wider">
                  <FileCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{t("backup.driveRestoreModal.backupFoundBadge")}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                  <div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                      {t("backup.driveRestoreModal.cloudVersionLabel")}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {formatIsoDate(fileInfo.modifiedTime || backup.dataUpdatedAt || backup.exportDate)}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                      {t("backup.driveRestoreModal.localVersionLabel")}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {formatIsoDate(localUpdatedAt || undefined)}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                      {t("backup.driveRestoreModal.fileSizeLabel")}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {fileInfo.size || t("backup.jsonFileFallback")}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                      {t("backup.driveRestoreModal.schemaVersionLabel")}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      v{backup.version || "1.0"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Records Comparison Breakdown */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                  {t("backup.driveRestoreModal.comparisonHeading")}
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto text-xs">
                  <table className="w-full text-left divide-y divide-slate-200 dark:divide-slate-800">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">{t("backup.previewModal.colModule")}</th>
                        <th className="py-2.5 px-3 text-center">{t("backup.driveRestoreModal.colLocal")}</th>
                        <th className="py-2.5 px-3 text-center">{t("backup.driveRestoreModal.colDrive")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">
                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{t("backup.driveRestoreModal.rowIncome")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {currentSnapshot?.summary.incomeCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400">
                          {backup.summary.incomeCount}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>{t("backup.driveRestoreModal.rowExpenses")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {currentSnapshot?.summary.expensesCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-rose-600 dark:text-rose-400">
                          {backup.summary.expensesCount}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <PiggyBank className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                          <span>{t("backup.driveRestoreModal.rowSavings")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {currentSnapshot?.summary.savingsCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-cyan-600 dark:text-cyan-400">
                          {backup.summary.savingsCount}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          <span>{t("backup.driveRestoreModal.rowElectricity")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {currentSnapshot?.summary.electricityCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-amber-600 dark:text-amber-400">
                          {backup.summary.electricityCount}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{t("backup.previewModal.rowMonths")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {currentSnapshot?.summary.monthsCovered.length ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-indigo-600 dark:text-indigo-400">
                          {backup.summary.monthsCovered.length}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3 font-medium flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                          <span>{t("backup.previewModal.rowCategoriesBudgets")}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400">
                          {(currentSnapshot?.summary.categoriesCount ?? 0) +
                            (currentSnapshot?.summary.budgetsCount ?? 0)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-purple-600 dark:text-purple-400">
                          {backup.summary.categoriesCount + backup.summary.budgetsCount}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Restore Options: Merge vs Replace */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("backup.driveRestoreModal.chooseMethodHeading")}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Merge */}
                  <label
                    onClick={() => setImportMode("merge")}
                    className={`cursor-pointer p-4 rounded-xl border-2 flex flex-col justify-between transition-all ${
                      importMode === "merge"
                        ? "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 shadow-xs"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="driveImportMode"
                          value="merge"
                          checked={importMode === "merge"}
                          onChange={() => setImportMode("merge")}
                          className="text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {t("backup.driveRestoreModal.mergeTitle")}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full">
                        {t("backup.previewModal.recommendedBadge")}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
                      {t("backup.driveRestoreModal.mergeDesc")}
                    </p>
                  </label>

                  {/* Replace */}
                  <label
                    onClick={() => setImportMode("replace")}
                    className={`cursor-pointer p-4 rounded-xl border-2 flex flex-col justify-between transition-all ${
                      importMode === "replace"
                        ? "border-rose-600 bg-rose-50/40 dark:bg-rose-950/30 shadow-xs"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="driveImportMode"
                          value="replace"
                          checked={importMode === "replace"}
                          onChange={() => setImportMode("replace")}
                          className="text-rose-600 focus:ring-rose-500"
                        />
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {t("backup.driveRestoreModal.replaceTitle")}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 px-2 py-0.5 rounded-full">
                        {t("backup.previewModal.overwriteBadge")}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
                      {t("backup.driveRestoreModal.replaceDesc")}
                    </p>
                  </label>
                </div>
              </div>

              {/* Warning on Replace */}
              {importMode === "replace" && (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border-2 border-red-200 dark:border-red-900/50 text-red-900 dark:text-red-200 space-y-3 animate-in fade-in">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold text-sm">
                        {t("backup.driveRestoreModal.warningTitle")}
                      </div>
                      <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">
                        {t("backup.driveRestoreModal.warningDesc")}
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs font-semibold text-red-900 dark:text-red-200 bg-white/70 dark:bg-slate-900/80 p-2.5 rounded-lg border border-red-200 dark:border-red-900/50 cursor-pointer hover:bg-white dark:hover:bg-slate-900 transition-colors">
                    <input
                      type="checkbox"
                      checked={confirmReplaceChecked}
                      onChange={(e) => setConfirmReplaceChecked(e.target.checked)}
                      className="rounded text-red-600 focus:ring-red-500 w-4 h-4 cursor-pointer"
                    />
                    <span>{t("backup.driveRestoreModal.confirmCheckbox")}</span>
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isRestoring}
            className="px-4 py-2.5 text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white text-sm font-semibold rounded-xl hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t("common.cancel")}
          </button>

          {!isLoading && backup && (
            <button
              type="button"
              onClick={handleConfirmRestore}
              disabled={
                isRestoring ||
                (importMode === "replace" && !confirmReplaceChecked)
              }
              className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm shadow-xs transition-all cursor-pointer ${
                importMode === "replace"
                  ? confirmReplaceChecked
                    ? "bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/30"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed shadow-none"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/30"
              }`}
            >
              {isRestoring ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("backup.driveRestoreModal.applyingBtn")}</span>
                </>
              ) : importMode === "replace" ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>{t("backup.driveRestoreModal.confirmReplaceBtn")}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>{t("backup.driveRestoreModal.confirmMergeBtn")}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
