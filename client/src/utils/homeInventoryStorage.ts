import type { HomeInventoryItem, InventoryUnit } from "@/types";
import { STORAGE_BASE_HOME_INVENTORY, userStorage } from "./userStorage";

export const HOME_INVENTORY_UPDATED_EVENT = "homebudget:home-inventory-updated";

export const INVENTORY_UNITS: InventoryUnit[] = [
  "pcs",
  "pack",
  "box",
  "bottle",
  "kg",
  "g",
  "l",
  "ml",
];

export type InventoryExpirationStatus =
  | "none"
  | "ok"
  | "expiring_soon"
  | "expired";

export interface InventoryExpirationInfo {
  status: InventoryExpirationStatus;
  daysRemaining: number | null;
  normalizedDateKey: string | null;
}

const VALID_UNIT_SET = new Set<string>(INVENTORY_UNITS);

export function normalizeInventoryUnit(raw: unknown): InventoryUnit {
  if (typeof raw !== "string") return "pcs";
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return "pcs";
  if (VALID_UNIT_SET.has(cleaned)) return cleaned as InventoryUnit;
  return cleaned;
}

export function normalizeInventoryQuantity(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return 1;
  return Math.round(n * 1000) / 1000;
}

/**
 * Normalizes YYYY-MM-DD (or ISO string starting with YYYY-MM-DD) into canonical YYYY-MM-DD.
 * Returns undefined if empty or invalid.
 */
export function normalizeExpirationDateKey(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const probe = new Date(y, m - 1, d, 12, 0, 0);
    if (
      probe.getFullYear() === y &&
      probe.getMonth() === m - 1 &&
      probe.getDate() === d
    ) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return undefined;
  }

  const dmyMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const probe = new Date(y, m - 1, d, 12, 0, 0);
    if (
      probe.getFullYear() === y &&
      probe.getMonth() === m - 1 &&
      probe.getDate() === d
    ) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return undefined;
}

export function getTodayInventoryDateKey(referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const d = String(referenceDate.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function diffCalendarDays(fromDateKey: string, toDateKey: string): number {
  const [fy, fm, fd] = fromDateKey.split("-").map(Number);
  const [ty, tm, td] = toDateKey.split("-").map(Number);
  const utcFrom = Date.UTC(fy, fm - 1, fd);
  const utcTo = Date.UTC(ty, tm - 1, td);
  return Math.round((utcTo - utcFrom) / 86_400_000);
}

/**
 * Evaluates expiration status of an inventory item against referenceDate:
 * - No valid date -> 'none'
 * - daysRemaining <= 0 (expiration reached or passed) -> 'expired' (Red + Notification)
 * - 1 <= daysRemaining <= 3 (<= 3 days before expiration) -> 'expiring_soon' (Yellow + Notification)
 * - daysRemaining > 3 -> 'ok'
 */
export function getInventoryExpirationInfo(
  expirationDate?: string,
  referenceDate: Date = new Date()
): InventoryExpirationInfo {
  const normalizedDateKey = normalizeExpirationDateKey(expirationDate);
  if (!normalizedDateKey) {
    return { status: "none", daysRemaining: null, normalizedDateKey: null };
  }
  const todayKey = getTodayInventoryDateKey(referenceDate);
  const daysRemaining = diffCalendarDays(todayKey, normalizedDateKey);
  if (daysRemaining <= 0) {
    return { status: "expired", daysRemaining, normalizedDateKey };
  }
  if (daysRemaining <= 3) {
    return { status: "expiring_soon", daysRemaining, normalizedDateKey };
  }
  return { status: "ok", daysRemaining, normalizedDateKey };
}

function makeInventoryId(prefix = "inv"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function emitInventoryUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_UPDATED_EVENT));
  }
}

export function normalizeHomeInventoryItem(raw: unknown): HomeInventoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name) return null;

  const nowIso = new Date().toISOString();
  const expDate = normalizeExpirationDateKey(obj.expirationDate);
  const notes = typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim() : undefined;
  const sourceExpenseId =
    typeof obj.sourceExpenseId === "string" && obj.sourceExpenseId.trim()
      ? obj.sourceExpenseId.trim()
      : undefined;
  const sourceMerchant =
    typeof obj.sourceMerchant === "string" && obj.sourceMerchant.trim()
      ? obj.sourceMerchant.trim()
      : undefined;

  return {
    id:
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim()
        : makeInventoryId("inv"),
    name,
    quantity: normalizeInventoryQuantity(obj.quantity),
    unit: normalizeInventoryUnit(obj.unit),
    ...(expDate ? { expirationDate: expDate } : {}),
    ...(notes ? { notes } : {}),
    ...(sourceExpenseId ? { sourceExpenseId } : {}),
    ...(sourceMerchant ? { sourceMerchant } : {}),
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt
        : nowIso,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt.trim()
        ? obj.updatedAt
        : nowIso,
  };
}

export function loadHomeInventory(specificUid?: string): HomeInventoryItem[] {
  const raw = userStorage.getJSON<unknown[]>(
    STORAGE_BASE_HOME_INVENTORY,
    [],
    specificUid
  );
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => normalizeHomeInventoryItem(entry))
    .filter((entry): entry is HomeInventoryItem => entry !== null);
}

export function saveHomeInventory(
  items: HomeInventoryItem[],
  specificUid?: string
): HomeInventoryItem[] {
  const normalized = (Array.isArray(items) ? items : [])
    .map((entry) => normalizeHomeInventoryItem(entry))
    .filter((entry): entry is HomeInventoryItem => entry !== null);

  const targetUid = specificUid || userStorage.getActiveUid();
  userStorage.setJSON(STORAGE_BASE_HOME_INVENTORY, normalized, targetUid);
  userStorage.markLocalModified(targetUid);
  emitInventoryUpdated();
  return normalized;
}

export interface CreateHomeInventoryInput {
  name: string;
  quantity?: number;
  unit?: InventoryUnit;
  expirationDate?: string;
  notes?: string;
  sourceExpenseId?: string;
  sourceMerchant?: string;
}

export function addHomeInventoryItem(
  input: CreateHomeInventoryInput,
  specificUid?: string
): { items: HomeInventoryItem[]; createdItem: HomeInventoryItem | null } {
  const trimmedName = (input.name || "").trim();
  if (!trimmedName) {
    return { items: loadHomeInventory(specificUid), createdItem: null };
  }
  const nowIso = new Date().toISOString();
  const expDate = normalizeExpirationDateKey(input.expirationDate);
  const notes = input.notes?.trim() || undefined;
  const createdItem: HomeInventoryItem = {
    id: makeInventoryId("inv"),
    name: trimmedName,
    quantity: normalizeInventoryQuantity(input.quantity ?? 1),
    unit: normalizeInventoryUnit(input.unit ?? "pcs"),
    ...(expDate ? { expirationDate: expDate } : {}),
    ...(notes ? { notes } : {}),
    ...(input.sourceExpenseId ? { sourceExpenseId: input.sourceExpenseId } : {}),
    ...(input.sourceMerchant ? { sourceMerchant: input.sourceMerchant } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const existing = loadHomeInventory(specificUid);
  const next = saveHomeInventory([createdItem, ...existing], specificUid);
  return { items: next, createdItem };
}

export function addMultipleHomeInventoryItems(
  inputs: CreateHomeInventoryInput[],
  specificUid?: string
): { items: HomeInventoryItem[]; addedCount: number } {
  const nowIso = new Date().toISOString();
  const toCreate: HomeInventoryItem[] = [];
  for (const input of inputs) {
    const trimmedName = (input.name || "").trim();
    if (!trimmedName) continue;
    const expDate = normalizeExpirationDateKey(input.expirationDate);
    const notes = input.notes?.trim() || undefined;
    toCreate.push({
      id: makeInventoryId("inv"),
      name: trimmedName,
      quantity: normalizeInventoryQuantity(input.quantity ?? 1),
      unit: normalizeInventoryUnit(input.unit ?? "pcs"),
      ...(expDate ? { expirationDate: expDate } : {}),
      ...(notes ? { notes } : {}),
      ...(input.sourceExpenseId ? { sourceExpenseId: input.sourceExpenseId } : {}),
      ...(input.sourceMerchant ? { sourceMerchant: input.sourceMerchant } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (toCreate.length === 0) {
    return { items: loadHomeInventory(specificUid), addedCount: 0 };
  }
  const existing = loadHomeInventory(specificUid);
  const next = saveHomeInventory([...toCreate, ...existing], specificUid);
  return { items: next, addedCount: toCreate.length };
}

export function updateHomeInventoryItem(
  itemId: string,
  patch: Partial<
    Pick<HomeInventoryItem, "name" | "quantity" | "unit" | "expirationDate" | "notes">
  >,
  specificUid?: string
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const nowIso = new Date().toISOString();
  const updated = existing.map((item) => {
    if (item.id !== itemId) return item;
    const nextName =
      patch.name !== undefined ? patch.name.trim() || item.name : item.name;
    const nextQty =
      patch.quantity !== undefined
        ? normalizeInventoryQuantity(patch.quantity)
        : item.quantity;
    const nextUnit =
      patch.unit !== undefined ? normalizeInventoryUnit(patch.unit) : item.unit;
    const nextExp =
      patch.expirationDate !== undefined
        ? normalizeExpirationDateKey(patch.expirationDate)
        : item.expirationDate;
    const nextNotes =
      patch.notes !== undefined
        ? patch.notes.trim() || undefined
        : item.notes;

    const result: HomeInventoryItem = {
      id: item.id,
      name: nextName,
      quantity: nextQty,
      unit: nextUnit,
      ...(nextExp ? { expirationDate: nextExp } : {}),
      ...(nextNotes ? { notes: nextNotes } : {}),
      ...(item.sourceExpenseId ? { sourceExpenseId: item.sourceExpenseId } : {}),
      ...(item.sourceMerchant ? { sourceMerchant: item.sourceMerchant } : {}),
      createdAt: item.createdAt,
      updatedAt: nowIso,
    };
    return result;
  });
  return saveHomeInventory(updated, specificUid);
}

export function adjustHomeInventoryQuantity(
  itemId: string,
  delta: number,
  specificUid?: string
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const nowIso = new Date().toISOString();
  const updated = existing.map((item) => {
    if (item.id !== itemId) return item;
    const stepBase = Math.max(0, item.quantity + delta);
    const rounded = Math.round(stepBase * 1000) / 1000;
    return {
      ...item,
      quantity: rounded,
      updatedAt: nowIso,
    };
  });
  return saveHomeInventory(updated, specificUid);
}

export function deleteHomeInventoryItem(
  itemId: string,
  specificUid?: string
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const next = existing.filter((item) => item.id !== itemId);
  return saveHomeInventory(next, specificUid);
}
