import React from "react";
import { AlertCircle } from "lucide-react";

interface FieldErrorTextProps {
  error?: string | null;
  id?: string;
}

export const FieldErrorText: React.FC<FieldErrorTextProps> = ({ error, id }) => {
  if (!error) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 flex items-start gap-1.5 leading-snug animate-in fade-in duration-150"
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span>{error}</span>
    </p>
  );
};

interface FormValidationAlertProps {
  message?: string | null;
  className?: string;
}

export const FormValidationAlert: React.FC<FormValidationAlertProps> = ({
  message,
  className = "",
}) => {
  if (!message) return null;
  return (
    <div
      role="alert"
      aria-live="polite"
      className={`px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2.5 animate-in fade-in duration-150 ${className}`}
    >
      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
      <span className="leading-snug">{message}</span>
    </div>
  );
};
