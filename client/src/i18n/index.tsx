import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  type SupportedLanguage,
} from "./types";
import {
  getCurrentLanguage,
  getIntlLocale,
  isSupportedLanguage,
  setStoredLanguage,
  t as translateKey,
  translateMonthName,
  formatLocalizedMonthYear,
  translateElectricityPeriodLabel,
  formatShortMonthIndex,
  formatFullMonthIndex,
  translateWeekday,
  getMonFirstWeekdaysShort,
  translateCategoryName,
  translateGoalName,
  translateBudgetName,
  translateColorLabel,
  localizeComparisonMetricName,
  getLocalizedMeterType,
  translateElectricityNote,
  formatLocalizedDate,
  formatLocalizedDateTime,
  localizeNotification,
  pluralizeUnit,
} from "./helpers";

export * from "./types";
export * from "./helpers";

interface I18nContextValue {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  locale: string;
  options: typeof LANGUAGE_OPTIONS;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18N_CONTEXT_SYMBOL = Symbol.for("budgetflows.I18nContext");
const i18nContextStore = globalThis as Record<
  symbol,
  React.Context<I18nContextValue | null> | undefined
>;

const I18nContext =
  i18nContextStore[I18N_CONTEXT_SYMBOL] ??
  (i18nContextStore[I18N_CONTEXT_SYMBOL] =
    createContext<I18nContextValue | null>(null));

import { PREFERENCES_HYDRATED_EVENT } from "@/utils/themeContext";
import { STORAGE_BASE_SETTINGS, userStorage } from "@/utils/userStorage";

function syncLanguageToAccountSettings(nextLang: SupportedLanguage): void {
  const uid = userStorage.getActiveUid();
  if (!uid || uid === "guest") return;
  try {
    const current = userStorage.getJSON<Record<string, unknown>>(
      STORAGE_BASE_SETTINGS,
      {},
      uid
    );
    if (current?.language === nextLang) return;
    userStorage.setJSON(
      STORAGE_BASE_SETTINGS,
      { ...current, language: nextLang },
      uid
    );
    userStorage.markLocalModified(uid);
  } catch {
    // ignore storage errors
  }
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [language, setLanguageState] = useState<SupportedLanguage>(() =>
    getCurrentLanguage()
  );

  useEffect(() => {
    setStoredLanguage(language);
  }, [language]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LANGUAGE_STORAGE_KEY && isSupportedLanguage(e.newValue)) {
        setLanguageState(e.newValue);
      }
    };
    const handleHydrated = (ev: Event) => {
      const nextLang = (ev as CustomEvent<{ language?: string }>)?.detail?.language;
      if (isSupportedLanguage(nextLang)) {
        setStoredLanguage(nextLang);
        setLanguageState(nextLang);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(PREFERENCES_HYDRATED_EVENT, handleHydrated);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(PREFERENCES_HYDRATED_EVENT, handleHydrated);
    };
  }, []);

  const setLanguage = useCallback((nextLang: SupportedLanguage) => {
    if (!isSupportedLanguage(nextLang)) return;
    setStoredLanguage(nextLang);
    setLanguageState(nextLang);
    syncLanguageToAccountSettings(nextLang);
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      translateKey(key, params, language),
    [language]
  );

  const locale = useMemo(() => getIntlLocale(language), [language]);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      locale,
      options: LANGUAGE_OPTIONS,
      t,
    }),
    [language, setLanguage, locale, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  const fallbackLang = DEFAULT_LANGUAGE;
  return {
    language: fallbackLang,
    setLanguage: setStoredLanguage,
    locale: getIntlLocale(fallbackLang),
    options: LANGUAGE_OPTIONS,
    t: (key: string, params?: Record<string, string | number>) =>
      translateKey(key, params, fallbackLang),
  };
}

export {
  translateMonthName,
  formatLocalizedMonthYear,
  translateElectricityPeriodLabel,
  formatShortMonthIndex,
  formatFullMonthIndex,
  translateWeekday,
  getMonFirstWeekdaysShort,
  translateCategoryName,
  translateGoalName,
  translateBudgetName,
  translateColorLabel,
  localizeComparisonMetricName,
  getLocalizedMeterType,
  translateElectricityNote,
  formatLocalizedDate,
  formatLocalizedDateTime,
  localizeNotification,
  pluralizeUnit,
};
