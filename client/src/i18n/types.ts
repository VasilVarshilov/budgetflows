export type SupportedLanguage = "bg" | "en" | "es" | "de" | "fr" | "it" | "pt";

export const DEFAULT_LANGUAGE: SupportedLanguage = "en";
export const LANGUAGE_STORAGE_KEY = "HomeBudget_Language";

export interface LanguageOption {
  code: SupportedLanguage;
  flag: string;
  nativeName: string;
  englishName: string;
  locale: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: "bg",
    flag: "🇧🇬",
    nativeName: "Български",
    englishName: "Bulgarian",
    locale: "bg-BG",
  },
  {
    code: "en",
    flag: "🇬🇧",
    nativeName: "English",
    englishName: "English",
    locale: "en-US",
  },
  {
    code: "es",
    flag: "🇪🇸",
    nativeName: "Español",
    englishName: "Spanish",
    locale: "es-ES",
  },
  {
    code: "de",
    flag: "🇩🇪",
    nativeName: "Deutsch",
    englishName: "German",
    locale: "de-DE",
  },
  {
    code: "fr",
    flag: "🇫🇷",
    nativeName: "Français",
    englishName: "French",
    locale: "fr-FR",
  },
  {
    code: "it",
    flag: "🇮🇹",
    nativeName: "Italiano",
    englishName: "Italian",
    locale: "it-IT",
  },
  {
    code: "pt",
    flag: "🇵🇹",
    nativeName: "Português",
    englishName: "Portuguese",
    locale: "pt-PT",
  },
];

export type TranslationShape<T> = {
  readonly [K in keyof T]: T[K] extends readonly string[]
    ? readonly string[]
    : T[K] extends string
    ? string
    : TranslationShape<T[K]>;
};
