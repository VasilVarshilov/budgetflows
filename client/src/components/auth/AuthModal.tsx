import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { useSupabaseAuth } from "@/utils/supabaseAuthContext";
import { CURRENT_TERMS_VERSION, type LegalDocKind } from "@/components/legal/legalTypes";

function openLegalDocument(doc: LegalDocKind) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("budgetflows:open-legal", { detail: { doc } }));
  }
}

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

interface AuthPanelProps {
  initialMode?: "login" | "register" | "forgot";
  embedded?: boolean;
  onSuccess?: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  initialMode = "login",
  embedded = false,
  onSuccess,
}) => {
  const { t } = useI18n();
  const {
    isConfigured,
    registerWithEmail,
    loginWithEmail,
    loginWithGoogle,
    sendForgotPasswordEmail,
  } = useSupabaseAuth();

  const [mode, setMode] = useState<"login" | "register" | "forgot">(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setTermsAccepted(false);
    setErrorMessage(null);
    setInfoMessage(null);
  }, [initialMode]);

  const switchMode = (nextMode: "login" | "register" | "forgot") => {
    setMode(nextMode);
    setConfirmPassword("");
    setShowConfirmPassword(false);
    setShowPassword(false);
    if (nextMode === "register") {
      setTermsAccepted(false);
    }
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setGoogleSubmitting(true);
    try {
      const res = await loginWithGoogle();
      if (!res.success) {
        setErrorMessage(res.error || t("auth.genericError"));
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || googleSubmitting) return;
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage(t("auth.emailRequired"));
      return;
    }

    if (mode === "forgot") {
      setSubmitting(true);
      try {
        const res = await sendForgotPasswordEmail(trimmedEmail);
        if (!res.success) {
          setErrorMessage(res.error || t("auth.genericError"));
        } else {
          setInfoMessage(t("auth.resetEmailSent"));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === "register" && !displayName.trim()) {
      setErrorMessage(t("auth.displayNameRequired"));
      return;
    }

    if (password.length < 6) {
      setErrorMessage(t("auth.passwordMinLength"));
      return;
    }

    if (mode === "register" && password !== confirmPassword) {
      setErrorMessage(t("auth.registerPasswordsDoNotMatch"));
      return;
    }

    if (mode === "register" && !termsAccepted) {
      setErrorMessage(t("auth.termsConsentRequired"));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "register") {
        const res = await registerWithEmail({
          displayName: displayName.trim(),
          email: trimmedEmail,
          password,
          termsAccepted,
          termsVersion: CURRENT_TERMS_VERSION,
        });
        if (!res.success) {
          setErrorMessage(res.error || t("auth.genericError"));
        } else {
          setPassword("");
          setConfirmPassword("");
          setShowPassword(false);
          setShowConfirmPassword(false);
          if (res.needsEmailConfirmation) {
            setTermsAccepted(false);
            setInfoMessage(t("auth.confirmEmailSent"));
          } else {
            onSuccess?.();
          }
        }
      } else {
        const res = await loginWithEmail({
          email: trimmedEmail,
          password,
        });
        if (!res.success) {
          setErrorMessage(res.error || t("auth.genericError"));
        } else {
          onSuccess?.();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const scrollInputIntoView = (el: HTMLElement | null) => {
    if (!el || typeof window === "undefined") return;
    window.setTimeout(() => {
      try {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch {
        // ignore unsupported scroll options
      }
    }, 180);
  };

  return (
    <div className="space-y-4">
      {!isConfigured && (
        <div
          role="alert"
          className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-3 text-xs text-amber-800 dark:text-amber-200"
        >
          {t("auth.notConfiguredNotice")}
        </div>
      )}

      {/* Primary Google OAuth CTA */}
      {mode !== "forgot" && (
        <>
          <button
            type="button"
            disabled={!isConfigured || googleSubmitting || submitting}
            onClick={handleGoogleLogin}
            className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 font-bold text-sm shadow-xs transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {googleSubmitting ? (
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
            ) : (
              <GoogleLogoIcon className="w-5 h-5 shrink-0" />
            )}
            <span>{t("auth.continueWithGoogle")}</span>
          </button>

          {/* Horizontal Divider */}
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="shrink-0 mx-3 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t("auth.orDivider")}
            </span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>
        </>
      )}

      {/* Login / Register Segmented Tabs */}
      {mode !== "forgot" && (
        <div
          role="tablist"
          aria-label={t("auth.authModeAria")}
          className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchMode("login")}
            className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              mode === "login"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {t("auth.loginTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchMode("register")}
            className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              mode === "register"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {t("auth.registerTab")}
          </button>
        </div>
      )}

      {mode === "forgot" && (
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {t("auth.forgotTitle")}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("auth.forgotDesc")}
          </p>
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

      {infoMessage && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 p-3 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>{infoMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        {mode === "register" && (
          <div className="space-y-1.5">
            <label
              htmlFor={embedded ? "auth-emb-display-name" : "auth-modal-display-name"}
              className="block text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              {t("auth.displayNameLabel")}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={embedded ? "auth-emb-display-name" : "auth-modal-display-name"}
                type="text"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onFocus={(e) => scrollInputIntoView(e.currentTarget)}
                placeholder={t("auth.displayNamePlaceholder")}
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/70 scroll-my-20"
              />
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor={embedded ? "auth-emb-email" : "auth-modal-email"}
            className="block text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            {t("auth.emailLabel")}
          </label>
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={embedded ? "auth-emb-email" : "auth-modal-email"}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onFocus={(e) => scrollInputIntoView(e.currentTarget)}
              placeholder="name@example.com"
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/70 scroll-my-20"
            />
          </div>
        </div>

        {mode !== "forgot" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={embedded ? "auth-emb-password" : "auth-modal-password"}
                className="block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t("auth.passwordLabel")}
              </label>
              {mode === "login" && (
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {t("auth.forgotPasswordLink")}
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={embedded ? "auth-emb-password" : "auth-modal-password"}
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setPassword(nextVal);
                  if (
                    errorMessage === t("auth.registerPasswordsDoNotMatch") &&
                    nextVal === confirmPassword
                  ) {
                    setErrorMessage(null);
                  }
                }}
                onFocus={(e) => scrollInputIntoView(e.currentTarget)}
                placeholder="••••••••"
                className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/70 scroll-my-20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                aria-pressed={showPassword}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        {mode === "register" && (() => {
          const hasLiveMismatch =
            confirmPassword.length > 0 && password !== confirmPassword;
          const hasSubmittedMismatch =
            errorMessage === t("auth.registerPasswordsDoNotMatch");
          const confirmInputId = embedded
            ? "auth-emb-confirm-password"
            : "auth-modal-confirm-password";
          const confirmErrorId = embedded
            ? "auth-emb-confirm-password-error"
            : "auth-modal-confirm-password-error";

          return (
            <div className="space-y-1.5">
              <label
                htmlFor={confirmInputId}
                className="block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t("auth.registerConfirmPasswordLabel")}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={confirmInputId}
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  aria-invalid={hasLiveMismatch || hasSubmittedMismatch}
                  aria-describedby={hasLiveMismatch ? confirmErrorId : undefined}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setConfirmPassword(nextVal);
                    if (
                      errorMessage === t("auth.registerPasswordsDoNotMatch") &&
                      password === nextVal
                    ) {
                      setErrorMessage(null);
                    }
                  }}
                  onFocus={(e) => scrollInputIntoView(e.currentTarget)}
                  placeholder="••••••••"
                  className={`w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 scroll-my-20 ${
                    hasLiveMismatch || hasSubmittedMismatch
                      ? "border-rose-400 dark:border-rose-500 focus:ring-rose-500/50"
                      : "border-slate-200 dark:border-slate-700 focus:ring-indigo-500/70"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? t("auth.hideConfirmPassword")
                      : t("auth.showConfirmPassword")
                  }
                  aria-pressed={showConfirmPassword}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {hasLiveMismatch && (
                <p
                  id={confirmErrorId}
                  role="alert"
                  className="text-xs font-medium text-rose-600 dark:text-rose-400 break-words"
                >
                  {t("auth.registerPasswordsDoNotMatch")}
                </p>
              )}
            </div>
          );
        })()}

        {mode === "register" && (
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => {
                setTermsAccepted(e.target.checked);
                if (e.target.checked && errorMessage === t("auth.termsConsentRequired")) {
                  setErrorMessage(null);
                }
              }}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
            />
            <span className="leading-relaxed">
              {t("auth.termsConsentPrefix")}{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openLegalDocument("terms");
                }}
                className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t("legal.termsOfService")}
              </button>{" "}
              {t("auth.termsAndPrivacyMiddle")}{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openLegalDocument("privacy");
                }}
                className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t("legal.privacyPolicy")}
              </button>
              .
            </span>
          </label>
        )}

        <button
          type="submit"
          disabled={!isConfigured || submitting || googleSubmitting}
          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
          <span>
            {mode === "register"
              ? t("auth.createAccountBtn")
              : mode === "forgot"
              ? t("auth.sendResetLinkBtn")
              : t("auth.loginBtn")}
          </span>
        </button>

        {mode === "forgot" && (
          <button
            type="button"
            onClick={() => switchMode("login")}
            className="w-full min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t("auth.backToLoginBtn")}
          </button>
        )}
      </form>
    </div>
  );
};

export const AuthModal: React.FC = () => {
  const { t } = useI18n();
  const { isAuthModalOpen, authModalInitialTab, closeAuthModal } = useSupabaseAuth();

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAuthModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 h-dvh sm:h-auto flex items-stretch sm:items-center justify-center sm:p-4 bg-white dark:bg-slate-950 sm:bg-slate-900/65 sm:dark:bg-black/75 sm:backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={t("auth.modalTitle")}
      onClick={closeAuthModal}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-md bg-white dark:bg-slate-950 sm:dark:bg-slate-900 rounded-none sm:rounded-3xl sm:shadow-2xl sm:border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in fade-in sm:zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Top Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:pt-5 sm:pb-4 border-b border-slate-100 dark:border-slate-800 shrink-0 pt-safe bg-white dark:bg-slate-950 sm:dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-100 dark:border-indigo-900/70 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                {t("auth.modalTitle")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("auth.modalSubtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label={t("common.close")}
            className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Full-Height Keyboard-Safe Scroll Area */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-5 pb-32 sm:p-6">
          <div className="max-w-md mx-auto">
            <AuthPanel initialMode={authModalInitialTab} onSuccess={closeAuthModal} />
          </div>
        </div>
      </div>
    </div>
  );
};

export const PasswordRecoveryModal: React.FC = () => {
  const { t } = useI18n();
  const {
    isPasswordRecoveryOpen,
    closePasswordRecoveryModal,
    updateRecoveredPassword,
  } = useSupabaseAuth();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isPasswordRecoveryOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (newPassword.length < 6) {
      setErrorMessage(t("auth.passwordMinLength"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage(t("auth.passwordsDoNotMatch"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await updateRecoveredPassword(newPassword);
      if (!res.success) {
        setErrorMessage(res.error || t("auth.genericError"));
      } else {
        setNewPassword("");
        setConfirmPassword("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 h-dvh sm:h-auto flex items-stretch sm:items-center justify-center sm:p-4 bg-white dark:bg-slate-950 sm:bg-slate-900/65 sm:dark:bg-black/75 sm:backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={t("auth.recoveryModalTitle")}
    >
      <div className="w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-md bg-white dark:bg-slate-950 sm:dark:bg-slate-900 rounded-none sm:rounded-3xl sm:shadow-2xl sm:border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:pt-5 sm:pb-4 border-b border-slate-100 dark:border-slate-800 shrink-0 pt-safe">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                {t("auth.recoveryModalTitle")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t("auth.recoveryModalDesc")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePasswordRecoveryModal}
            aria-label={t("common.close")}
            className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-5 pb-32 sm:p-6 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3 text-xs font-medium text-rose-700 dark:text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="recovery-new-password"
                className="block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t("auth.newPasswordLabel")}
              </label>
              <input
                id="recovery-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/70 scroll-my-20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="recovery-confirm-password"
                className="block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t("auth.confirmPasswordLabel")}
              </label>
              <input
                id="recovery-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/70 scroll-my-20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t("auth.updatePasswordBtn")}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
