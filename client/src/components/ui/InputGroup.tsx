import React, { useId, useRef } from 'react';
import { sanitizeDecimalInput } from '@/utils/formatting';
import { INVALID_FIELD_CLASSES } from '@/utils/formValidation';
import { FieldErrorText } from '@/components/common/FormValidationFeedback';

interface InputGroupProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  step?: string;
  placeholder?: string;
  icon?: React.ReactNode;
  inputMode?: "decimal" | "numeric" | "text" | "email" | "search" | "tel" | "url" | "none";
  error?: string | null;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  requiredIndicator?: boolean;
}

export const InputGroup: React.FC<InputGroupProps> = ({ 
  label, 
  value, 
  onChange, 
  type = "number", 
  step = "any",
  placeholder = "0.00",
  icon,
  inputMode,
  error,
  inputRef: externalRef,
  requiredIndicator = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const errorId = `${generatedId}-error`;
  const isDecimalMode = type === "number" || inputMode === "decimal";
  const resolvedType = isDecimalMode ? "text" : type;
  const resolvedInputMode = inputMode || (type === "number" ? "decimal" : undefined);

  const assignRefs = (el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (externalRef && "current" in externalRef) {
      (externalRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!isDecimalMode) {
      onChange(raw);
      return;
    }

    const selectionPos = e.target.selectionStart;
    const sanitized = sanitizeDecimalInput(raw);
    onChange(sanitized);

    if (selectionPos !== null && raw !== sanitized) {
      const lengthDiff = raw.length - sanitized.length;
      const nextPos = Math.max(0, selectionPos - lengthDiff);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el && document.activeElement === el) {
          try {
            el.setSelectionRange(nextPos, nextPos);
          } catch {
            // ignore on unsupported input types
          }
        }
      });
    }
  };

  return (
    <div className="flex flex-col gap-1.5 w-full">
      <label
        htmlFor={generatedId}
        className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
      >
        {icon}
        <span>{label}</span>
        {requiredIndicator && <span className="text-rose-500 font-bold" aria-hidden="true">*</span>}
      </label>
      <input
        id={generatedId}
        ref={assignRefs}
        type={resolvedType}
        step={isDecimalMode ? undefined : step}
        inputMode={resolvedInputMode}
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        className={`w-full min-h-[44px] px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:focus:ring-indigo-400 focus:border-transparent transition-all shadow-2xs text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-400 ${
          error ? INVALID_FIELD_CLASSES : ""
        }`}
      />
      <FieldErrorText error={error} id={errorId} />
    </div>
  );
};

