import type { RefObject } from "react";
import { parseDecimalInput } from "./formatting";

export type FormFieldErrors<K extends string = string> = Partial<Record<K, string>>;

export const INVALID_FIELD_CLASSES =
  "!border-rose-500 dark:!border-rose-500 ring-2 ring-rose-500/20 dark:ring-rose-500/30 !bg-rose-50/40 dark:!bg-rose-950/20 focus:!ring-rose-500 dark:focus:!ring-rose-400";

export interface AmountValidationMessages {
  required: string;
  invalid: string;
}

export function validatePositiveAmountField(
  raw: string,
  messages: AmountValidationMessages
): { valid: boolean; value: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: NaN, error: messages.required };
  }
  const parsed = parseDecimalInput(trimmed);
  if (isNaN(parsed) || parsed <= 0) {
    return { valid: false, value: NaN, error: messages.invalid };
  }
  return { valid: true, value: parsed };
}

export function validateNonNegativeAmountField(
  raw: string,
  messages: AmountValidationMessages
): { valid: boolean; value: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: NaN, error: messages.required };
  }
  const parsed = parseDecimalInput(trimmed);
  if (isNaN(parsed) || parsed < 0) {
    return { valid: false, value: NaN, error: messages.invalid };
  }
  return { valid: true, value: parsed };
}

export function getFormSummaryError<K extends string>(
  errors: FormFieldErrors<K>,
  completeAllMessage: string
): string | null {
  const activeMessages = Object.values(errors).filter(
    (msg): msg is string => typeof msg === "string" && msg.trim().length > 0
  );
  if (activeMessages.length === 0) return null;
  if (activeMessages.length === 1) return activeMessages[0];
  return completeAllMessage;
}

export function clearFieldError<K extends string>(
  prev: FormFieldErrors<K>,
  field: K
): FormFieldErrors<K> {
  if (!prev[field]) return prev;
  const next = { ...prev };
  delete next[field];
  return next;
}

export function focusFirstInvalidElement<K extends string>(
  orderedKeys: readonly K[],
  errors: FormFieldErrors<K>,
  refs: Partial<Record<K, RefObject<HTMLElement | null>>>
): void {
  for (const key of orderedKeys) {
    if (!errors[key]) continue;
    const el = refs[key]?.current;
    if (!el) continue;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    requestAnimationFrame(() => {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    });
    return;
  }
}
