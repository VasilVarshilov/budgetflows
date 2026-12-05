import type {
  HomeInventoryItem,
  InventoryMovementRecord,
  InventoryMovementType,
  InventoryUnit,
} from "@/types";
import {
  STORAGE_BASE_HOME_INVENTORY,
  STORAGE_BASE_INVENTORY_MOVEMENTS,
  userStorage,
} from "./userStorage";

export const HOME_INVENTORY_UPDATED_EVENT = "homebudget:home-inventory-updated";
export const HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT =
  "homebudget:home-inventory-movements-updated";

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

export type InventoryStockStatus = "ok" | "low_stock";

export interface InventoryExpirationInfo {
  status: InventoryExpirationStatus;
  daysRemaining: number | null;
  normalizedDateKey: string | null;
}

export interface InventoryItemHealth {
  expiration: InventoryExpirationInfo;
  stockStatus: InventoryStockStatus;
  isLowStock: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isOk: boolean;
}

const VALID_UNIT_SET = new Set<string>(INVENTORY_UNITS);
const MAX_MOVEMENTS_HISTORY = 2000;

export function normalizeInventoryUnit(raw: unknown): InventoryUnit {
  if (typeof raw !== "string") return "pcs";
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return "pcs";
  if (VALID_UNIT_SET.has(cleaned)) return cleaned as InventoryUnit;
  return cleaned;
}

export function normalizeInventoryQuantity(raw: unknown): number {
  const n =
    typeof raw === "number"
      ? raw
      : Number(String(raw ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return 1;
  return Math.round(n * 1000) / 1000;
}

export function normalizePositiveQuantity(raw: unknown): number {
  const n =
    typeof raw === "number"
      ? raw
      : Number(String(raw ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1000) / 1000;
}

export function normalizeMinStockThreshold(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  const n =
    typeof raw === "number"
      ? raw
      : Number(String(raw).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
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

export function getTodayInventoryDateKey(
  referenceDate: Date = new Date()
): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const d = String(referenceDate.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatInventoryDateDmy(value: string | Date): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const d = String(value.getDate()).padStart(2, "0");
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const y = value.getFullYear();
    return `${d}.${m}.${y}`;
  }
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    return `${dateOnly[3]}.${dateOnly[2]}.${dateOnly[1]}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, "0");
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const y = parsed.getFullYear();
    return `${d}.${m}.${y}`;
  }
  return trimmed;
}

export function formatInventoryTimeHm(value: string | Date): string {
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return "00:00";
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function getMovementPreviousQuantity(
  mov: Pick<
    InventoryMovementRecord,
    "quantityBefore" | "quantityDelta" | "quantityAfter"
  >
): number {
  if (
    typeof mov.quantityBefore === "number" &&
    Number.isFinite(mov.quantityBefore) &&
    mov.quantityBefore >= 0
  ) {
    return Math.round(mov.quantityBefore * 1000) / 1000;
  }
  return Math.round(Math.max(0, mov.quantityAfter - mov.quantityDelta) * 1000) / 1000;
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

/**
 * Low stock logic:
 * - Current Stock < Minimum Stock (when minQuantity > 0) -> 'low_stock'
 * - Current Stock >= Minimum Stock -> 'ok'
 */
export function getInventoryStockStatus(
  quantity: number,
  minQuantity?: number
): InventoryStockStatus {
  const threshold = normalizeMinStockThreshold(minQuantity);
  if (threshold > 0 && quantity < threshold) {
    return "low_stock";
  }
  return "ok";
}

export function getInventoryItemHealth(
  item: HomeInventoryItem,
  referenceDate: Date = new Date()
): InventoryItemHealth {
  const expiration = getInventoryExpirationInfo(item.expirationDate, referenceDate);
  const stockStatus = getInventoryStockStatus(item.quantity, item.minQuantity);
  const isLowStock = stockStatus === "low_stock";
  const isExpired = expiration.status === "expired";
  const isExpiringSoon = expiration.status === "expiring_soon";
  const isOk = !isExpired && !isExpiringSoon && !isLowStock;

  return {
    expiration,
    stockStatus,
    isLowStock,
    isExpired,
    isExpiringSoon,
    isOk,
  };
}

function makeInventoryId(prefix = "inv"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function emitInventoryUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_UPDATED_EVENT));
  }
}

function emitInventoryMovementsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HOME_INVENTORY_MOVEMENTS_UPDATED_EVENT));
  }
}

export function normalizeHomeInventoryItem(
  raw: unknown
): HomeInventoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name) return null;

  const nowIso = new Date().toISOString();
  const categoryId =
    typeof obj.categoryId === "string" && obj.categoryId.trim()
      ? obj.categoryId.trim()
      : undefined;
  const categoryName =
    typeof obj.categoryName === "string" && obj.categoryName.trim()
      ? obj.categoryName.trim()
      : undefined;
  const minQuantity = normalizeMinStockThreshold(obj.minQuantity);
  const expDate = normalizeExpirationDateKey(obj.expirationDate);
  const notes =
    typeof obj.notes === "string" && obj.notes.trim()
      ? obj.notes.trim()
      : undefined;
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
    ...(categoryId ? { categoryId } : {}),
    ...(categoryName ? { categoryName } : {}),
    quantity: normalizeInventoryQuantity(obj.quantity),
    minQuantity,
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

export function normalizeInventoryMovement(
  raw: unknown
): InventoryMovementRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const itemName = typeof obj.itemName === "string" ? obj.itemName.trim() : "";
  const itemId = typeof obj.itemId === "string" ? obj.itemId.trim() : "";
  const actionRaw = typeof obj.action === "string" ? obj.action.trim() : "";
  const validActions: InventoryMovementType[] = [
    "receive",
    "remove",
    "expiration",
    "adjustment",
  ];
  const action: InventoryMovementType = validActions.includes(
    actionRaw as InventoryMovementType
  )
    ? (actionRaw as InventoryMovementType)
    : "adjustment";

  if (!itemName || !itemId) return null;

  const nowIso = new Date().toISOString();
  const dateStr =
    typeof obj.date === "string" && obj.date.trim() ? obj.date.trim() : nowIso;
  const dateKey =
    normalizeExpirationDateKey(obj.dateKey) ||
    normalizeExpirationDateKey(dateStr) ||
    getTodayInventoryDateKey();

  const quantityDeltaNum = Number(obj.quantityDelta);
  const quantityDelta = Number.isFinite(quantityDeltaNum)
    ? Math.round(quantityDeltaNum * 1000) / 1000
    : 0;

  const quantityAfterNum = Number(obj.quantityAfter);
  const quantityAfter =
    Number.isFinite(quantityAfterNum) && quantityAfterNum >= 0
      ? Math.round(quantityAfterNum * 1000) / 1000
      : 0;

  const rawBeforeNum = Number(obj.quantityBefore);
  const quantityBefore =
    obj.quantityBefore !== undefined &&
    obj.quantityBefore !== null &&
    Number.isFinite(rawBeforeNum) &&
    rawBeforeNum >= 0
      ? Math.round(rawBeforeNum * 1000) / 1000
      : Math.round(Math.max(0, quantityAfter - quantityDelta) * 1000) / 1000;

  return {
    id:
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim()
        : makeInventoryId("mov"),
    date: dateStr,
    dateKey,
    action,
    itemId,
    itemName,
    ...(typeof obj.categoryId === "string" && obj.categoryId.trim()
      ? { categoryId: obj.categoryId.trim() }
      : {}),
    ...(typeof obj.categoryName === "string" && obj.categoryName.trim()
      ? { categoryName: obj.categoryName.trim() }
      : {}),
    quantityBefore,
    quantityDelta,
    quantityAfter,
    unit: normalizeInventoryUnit(obj.unit),
    ...(typeof obj.notes === "string" && obj.notes.trim()
      ? { notes: obj.notes.trim() }
      : {}),
    ...(typeof obj.actor === "string" && obj.actor.trim()
      ? { actor: obj.actor.trim() }
      : {}),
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

export function loadInventoryMovements(
  specificUid?: string
): InventoryMovementRecord[] {
  const raw = userStorage.getJSON<unknown[]>(
    STORAGE_BASE_INVENTORY_MOVEMENTS,
    [],
    specificUid
  );
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => normalizeInventoryMovement(entry))
    .filter((entry): entry is InventoryMovementRecord => entry !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function saveInventoryMovements(
  movements: InventoryMovementRecord[],
  specificUid?: string
): InventoryMovementRecord[] {
  const normalized = (Array.isArray(movements) ? movements : [])
    .map((entry) => normalizeInventoryMovement(entry))
    .filter((entry): entry is InventoryMovementRecord => entry !== null)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_MOVEMENTS_HISTORY);

  const targetUid = specificUid || userStorage.getActiveUid();
  userStorage.setJSON(STORAGE_BASE_INVENTORY_MOVEMENTS, normalized, targetUid);
  userStorage.markLocalModified(targetUid);
  emitInventoryMovementsUpdated();
  return normalized;
}

function createMovementRecord(params: {
  action: InventoryMovementType;
  item: HomeInventoryItem;
  quantityBefore?: number;
  quantityDelta: number;
  quantityAfter: number;
  notes?: string;
  actor?: string;
  referenceDate?: Date;
  explicitDateKey?: string;
  explicitId?: string;
}): InventoryMovementRecord {
  const ref = params.referenceDate ? new Date(params.referenceDate) : new Date();
  const dateIso = ref.toISOString();
  const dateKey = params.explicitDateKey || getTodayInventoryDateKey(ref);
  const normalizedAfter = Math.round(Math.max(0, params.quantityAfter) * 1000) / 1000;
  const normalizedDelta = Math.round(params.quantityDelta * 1000) / 1000;
  const normalizedBefore =
    params.quantityBefore !== undefined && Number.isFinite(params.quantityBefore)
      ? Math.round(Math.max(0, params.quantityBefore) * 1000) / 1000
      : Math.round(Math.max(0, normalizedAfter - normalizedDelta) * 1000) / 1000;

  return {
    id: params.explicitId || makeInventoryId("mov"),
    date: dateIso,
    dateKey,
    action: params.action,
    itemId: params.item.id,
    itemName: params.item.name,
    ...(params.item.categoryId ? { categoryId: params.item.categoryId } : {}),
    ...(params.item.categoryName
      ? { categoryName: params.item.categoryName }
      : {}),
    quantityBefore: normalizedBefore,
    quantityDelta: normalizedDelta,
    quantityAfter: normalizedAfter,
    unit: params.item.unit,
    ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    ...(params.actor?.trim() ? { actor: params.actor.trim() } : {}),
  };
}

export function appendInventoryMovements(
  newMovements: InventoryMovementRecord[],
  specificUid?: string
): InventoryMovementRecord[] {
  if (!Array.isArray(newMovements) || newMovements.length === 0) {
    return loadInventoryMovements(specificUid);
  }
  const existing = loadInventoryMovements(specificUid);
  return saveInventoryMovements([...newMovements, ...existing], specificUid);
}

/**
 * Ensures one deduplicated "expiration" movement record is logged per (itemId, expirationDateKey)
 * whenever an inventory item reaches or passes its expiration date.
 */
export function reconcileExpirationMovements(
  itemsParam?: HomeInventoryItem[],
  referenceDate: Date = new Date(),
  specificUid?: string
): { movements: InventoryMovementRecord[]; addedCount: number } {
  const items = itemsParam ?? loadHomeInventory(specificUid);
  const existingMovements = loadInventoryMovements(specificUid);
  if (items.length === 0) {
    return { movements: existingMovements, addedCount: 0 };
  }

  const recordedKeys = new Set<string>();
  for (const mov of existingMovements) {
    if (mov.action === "expiration") {
      recordedKeys.add(`${mov.itemId}:${mov.dateKey}`);
    }
  }

  const toAdd: InventoryMovementRecord[] = [];
  for (const item of items) {
    const expInfo = getInventoryExpirationInfo(item.expirationDate, referenceDate);
    if (expInfo.status !== "expired" || !expInfo.normalizedDateKey) continue;
    const dedupeKey = `${item.id}:${expInfo.normalizedDateKey}`;
    if (recordedKeys.has(dedupeKey)) continue;
    recordedKeys.add(dedupeKey);

    toAdd.push(
      createMovementRecord({
        action: "expiration",
        item,
        quantityBefore: item.quantity,
        quantityDelta: 0,
        quantityAfter: item.quantity,
        explicitDateKey: expInfo.normalizedDateKey,
        notes: `Expired (${formatInventoryDateDmy(expInfo.normalizedDateKey)})`,
        referenceDate,
      })
    );
  }

  if (toAdd.length === 0) {
    return { movements: existingMovements, addedCount: 0 };
  }

  const updated = saveInventoryMovements(
    [...toAdd, ...existingMovements],
    specificUid
  );
  return { movements: updated, addedCount: toAdd.length };
}

export interface CreateHomeInventoryInput {
  name: string;
  categoryId?: string;
  categoryName?: string;
  quantity?: number;
  minQuantity?: number;
  unit?: InventoryUnit;
  expirationDate?: string;
  notes?: string;
  sourceExpenseId?: string;
  sourceMerchant?: string;
  actor?: string;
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
  const qty = normalizeInventoryQuantity(input.quantity ?? 1);
  const minQty = normalizeMinStockThreshold(input.minQuantity);

  const createdItem: HomeInventoryItem = {
    id: makeInventoryId("inv"),
    name: trimmedName,
    ...(input.categoryId ? { categoryId: input.categoryId } : {}),
    ...(input.categoryName ? { categoryName: input.categoryName.trim() } : {}),
    quantity: qty,
    minQuantity: minQty,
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

  if (qty > 0) {
    appendInventoryMovements(
      [
        createMovementRecord({
          action: "receive",
          item: createdItem,
          quantityBefore: 0,
          quantityDelta: qty,
          quantityAfter: qty,
          notes,
          actor: input.actor,
        }),
      ],
      specificUid
    );
  }

  return { items: next, createdItem };
}

export function addMultipleHomeInventoryItems(
  inputs: CreateHomeInventoryInput[],
  specificUid?: string
): { items: HomeInventoryItem[]; addedCount: number } {
  const nowIso = new Date().toISOString();
  const toCreate: HomeInventoryItem[] = [];
  const movementsToLog: InventoryMovementRecord[] = [];

  for (const input of inputs) {
    const trimmedName = (input.name || "").trim();
    if (!trimmedName) continue;
    const expDate = normalizeExpirationDateKey(input.expirationDate);
    const notes = input.notes?.trim() || undefined;
    const qty = normalizeInventoryQuantity(input.quantity ?? 1);
    const minQty = normalizeMinStockThreshold(input.minQuantity);

    const createdItem: HomeInventoryItem = {
      id: makeInventoryId("inv"),
      name: trimmedName,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.categoryName ? { categoryName: input.categoryName.trim() } : {}),
      quantity: qty,
      minQuantity: minQty,
      unit: normalizeInventoryUnit(input.unit ?? "pcs"),
      ...(expDate ? { expirationDate: expDate } : {}),
      ...(notes ? { notes } : {}),
      ...(input.sourceExpenseId ? { sourceExpenseId: input.sourceExpenseId } : {}),
      ...(input.sourceMerchant ? { sourceMerchant: input.sourceMerchant } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    toCreate.push(createdItem);

    if (qty > 0) {
      movementsToLog.push(
        createMovementRecord({
          action: "receive",
          item: createdItem,
          quantityBefore: 0,
          quantityDelta: qty,
          quantityAfter: qty,
          notes:
            notes ||
            (input.sourceMerchant ? `${input.sourceMerchant}` : undefined),
          actor: input.actor,
        })
      );
    }
  }

  if (toCreate.length === 0) {
    return { items: loadHomeInventory(specificUid), addedCount: 0 };
  }

  const existing = loadHomeInventory(specificUid);
  const next = saveHomeInventory([...toCreate, ...existing], specificUid);
  appendInventoryMovements(movementsToLog, specificUid);
  return { items: next, addedCount: toCreate.length };
}

export function updateHomeInventoryItem(
  itemId: string,
  patch: Partial<
    Pick<
      HomeInventoryItem,
      | "name"
      | "categoryId"
      | "categoryName"
      | "quantity"
      | "minQuantity"
      | "unit"
      | "expirationDate"
      | "notes"
    >
  >,
  specificUid?: string,
  options?: { actor?: string; adjustmentNote?: string }
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const nowIso = new Date().toISOString();
  const movementsToLog: InventoryMovementRecord[] = [];

  const updated = existing.map((item) => {
    if (item.id !== itemId) return item;
    const nextName =
      patch.name !== undefined ? patch.name.trim() || item.name : item.name;
    const nextCategoryId =
      patch.categoryId !== undefined
        ? patch.categoryId || undefined
        : item.categoryId;
    const nextCategoryName =
      patch.categoryName !== undefined
        ? patch.categoryName.trim() || undefined
        : item.categoryName;
    const nextQty =
      patch.quantity !== undefined
        ? normalizeInventoryQuantity(patch.quantity)
        : item.quantity;
    const nextMinQty =
      patch.minQuantity !== undefined
        ? normalizeMinStockThreshold(patch.minQuantity)
        : normalizeMinStockThreshold(item.minQuantity);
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
      ...(nextCategoryId ? { categoryId: nextCategoryId } : {}),
      ...(nextCategoryName ? { categoryName: nextCategoryName } : {}),
      quantity: nextQty,
      minQuantity: nextMinQty,
      unit: nextUnit,
      ...(nextExp ? { expirationDate: nextExp } : {}),
      ...(nextNotes ? { notes: nextNotes } : {}),
      ...(item.sourceExpenseId ? { sourceExpenseId: item.sourceExpenseId } : {}),
      ...(item.sourceMerchant ? { sourceMerchant: item.sourceMerchant } : {}),
      createdAt: item.createdAt,
      updatedAt: nowIso,
    };

    const delta = Math.round((nextQty - item.quantity) * 1000) / 1000;
    if (delta !== 0) {
      movementsToLog.push(
        createMovementRecord({
          action: "adjustment",
          item: result,
          quantityBefore: item.quantity,
          quantityDelta: delta,
          quantityAfter: nextQty,
          notes: options?.adjustmentNote,
          actor: options?.actor,
        })
      );
    }

    return result;
  });

  const saved = saveHomeInventory(updated, specificUid);
  if (movementsToLog.length > 0) {
    appendInventoryMovements(movementsToLog, specificUid);
  }
  return saved;
}

export function adjustHomeInventoryQuantity(
  itemId: string,
  delta: number,
  specificUid?: string,
  options?: { actor?: string; notes?: string }
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const nowIso = new Date().toISOString();
  const movementsToLog: InventoryMovementRecord[] = [];

  const updated = existing.map((item) => {
    if (item.id !== itemId) return item;
    const stepBase = Math.max(0, item.quantity + delta);
    const rounded = Math.round(stepBase * 1000) / 1000;
    const actualDelta = Math.round((rounded - item.quantity) * 1000) / 1000;
    const nextItem: HomeInventoryItem = {
      ...item,
      quantity: rounded,
      updatedAt: nowIso,
    };
    if (actualDelta !== 0) {
      movementsToLog.push(
        createMovementRecord({
          action: "adjustment",
          item: nextItem,
          quantityBefore: item.quantity,
          quantityDelta: actualDelta,
          quantityAfter: rounded,
          notes: options?.notes,
          actor: options?.actor,
        })
      );
    }
    return nextItem;
  });

  const saved = saveHomeInventory(updated, specificUid);
  if (movementsToLog.length > 0) {
    appendInventoryMovements(movementsToLog, specificUid);
  }
  return saved;
}

export function deleteHomeInventoryItem(
  itemId: string,
  specificUid?: string
): HomeInventoryItem[] {
  const existing = loadHomeInventory(specificUid);
  const next = existing.filter((item) => item.id !== itemId);
  return saveHomeInventory(next, specificUid);
}

// =========================================================================
// Warehouse Stock Workflows: Receive Stock & Remove Stock
// =========================================================================

export interface ReceiveStockEntryInput {
  mode: "existing" | "new";
  existingItemId?: string;
  name?: string;
  categoryId?: string;
  categoryName?: string;
  quantity: number;
  minQuantity?: number;
  unit?: InventoryUnit;
  expirationDate?: string;
  notes?: string;
}

export interface ReceiveStockResult {
  ok: boolean;
  errorCode?: "empty_entries" | "invalid_entry" | "item_not_found";
  errorIndex?: number;
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  receivedCount: number;
}

export function receiveInventoryStock(
  entries: ReceiveStockEntryInput[],
  options?: { actor?: string; referenceDate?: Date },
  specificUid?: string
): ReceiveStockResult {
  const currentItems = loadHomeInventory(specificUid);
  const currentMovements = loadInventoryMovements(specificUid);

  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      ok: false,
      errorCode: "empty_entries",
      items: currentItems,
      movements: currentMovements,
      receivedCount: 0,
    };
  }

  const refDate = options?.referenceDate
    ? new Date(options.referenceDate)
    : new Date();
  const nowIso = refDate.toISOString();

  // Working copy for atomic multi-row batch update
  const workingItems = currentItems.map((i) => ({ ...i }));
  const newMovements: InventoryMovementRecord[] = [];
  let receivedCount = 0;

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const delta = normalizePositiveQuantity(entry.quantity);
    if (delta <= 0) {
      return {
        ok: false,
        errorCode: "invalid_entry",
        errorIndex: idx,
        items: currentItems,
        movements: currentMovements,
        receivedCount: 0,
      };
    }

    const expDate = normalizeExpirationDateKey(entry.expirationDate);
    const notes = entry.notes?.trim() || undefined;

    if (entry.mode === "existing") {
      const targetIdx = workingItems.findIndex(
        (i) => i.id === entry.existingItemId
      );
      if (targetIdx === -1) {
        return {
          ok: false,
          errorCode: "item_not_found",
          errorIndex: idx,
          items: currentItems,
          movements: currentMovements,
          receivedCount: 0,
        };
      }

      const target = workingItems[targetIdx];
      const nextQty = Math.round((target.quantity + delta) * 1000) / 1000;
      const updatedItem: HomeInventoryItem = {
        ...target,
        quantity: nextQty,
        ...(expDate ? { expirationDate: expDate } : {}),
        ...(notes ? { notes: notes } : {}),
        updatedAt: nowIso,
      };
      workingItems[targetIdx] = updatedItem;

      newMovements.push(
        createMovementRecord({
          action: "receive",
          item: updatedItem,
          quantityBefore: target.quantity,
          quantityDelta: delta,
          quantityAfter: nextQty,
          notes,
          actor: options?.actor,
          referenceDate: refDate,
        })
      );
      receivedCount += 1;
    } else {
      const trimmedName = (entry.name || "").trim();
      if (!trimmedName) {
        return {
          ok: false,
          errorCode: "invalid_entry",
          errorIndex: idx,
          items: currentItems,
          movements: currentMovements,
          receivedCount: 0,
        };
      }

      const createdItem: HomeInventoryItem = {
        id: makeInventoryId("inv"),
        name: trimmedName,
        ...(entry.categoryId ? { categoryId: entry.categoryId } : {}),
        ...(entry.categoryName
          ? { categoryName: entry.categoryName.trim() }
          : {}),
        quantity: delta,
        minQuantity: normalizeMinStockThreshold(entry.minQuantity),
        unit: normalizeInventoryUnit(entry.unit ?? "pcs"),
        ...(expDate ? { expirationDate: expDate } : {}),
        ...(notes ? { notes } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      workingItems.unshift(createdItem);

      newMovements.push(
        createMovementRecord({
          action: "receive",
          item: createdItem,
          quantityBefore: 0,
          quantityDelta: delta,
          quantityAfter: delta,
          notes,
          actor: options?.actor,
          referenceDate: refDate,
        })
      );
      receivedCount += 1;
    }
  }

  const savedItems = saveHomeInventory(workingItems, specificUid);
  const savedMovements = saveInventoryMovements(
    [...newMovements.reverse(), ...currentMovements],
    specificUid
  );

  return {
    ok: true,
    items: savedItems,
    movements: savedMovements,
    receivedCount,
  };
}

export interface RemoveStockEntryInput {
  itemId: string;
  quantity: number;
  notes?: string;
}

export interface RemoveStockResult {
  ok: boolean;
  errorCode?:
    | "empty_entries"
    | "invalid_quantity"
    | "item_not_found"
    | "insufficient_stock";
  errorIndex?: number;
  itemName?: string;
  available?: number;
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  removedCount: number;
}

/**
 * Issues/removes stock from existing products while strictly preventing negative stock.
 */
export function removeInventoryStock(
  entries: RemoveStockEntryInput[],
  options?: { actor?: string; referenceDate?: Date },
  specificUid?: string
): RemoveStockResult {
  const currentItems = loadHomeInventory(specificUid);
  const currentMovements = loadInventoryMovements(specificUid);

  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      ok: false,
      errorCode: "empty_entries",
      items: currentItems,
      movements: currentMovements,
      removedCount: 0,
    };
  }

  const refDate = options?.referenceDate
    ? new Date(options.referenceDate)
    : new Date();
  const nowIso = refDate.toISOString();

  // Validate ALL entries atomically against live stock before applying mutations
  const workingItems = currentItems.map((i) => ({ ...i }));
  const newMovements: InventoryMovementRecord[] = [];
  let removedCount = 0;

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const targetIdx = workingItems.findIndex((i) => i.id === entry.itemId);
    if (targetIdx === -1) {
      return {
        ok: false,
        errorCode: "item_not_found",
        errorIndex: idx,
        items: currentItems,
        movements: currentMovements,
        removedCount: 0,
      };
    }

    const target = workingItems[targetIdx];
    const delta = normalizePositiveQuantity(entry.quantity);
    if (delta <= 0) {
      return {
        ok: false,
        errorCode: "invalid_quantity",
        errorIndex: idx,
        itemName: target.name,
        available: target.quantity,
        items: currentItems,
        movements: currentMovements,
        removedCount: 0,
      };
    }

    if (delta > target.quantity) {
      return {
        ok: false,
        errorCode: "insufficient_stock",
        errorIndex: idx,
        itemName: target.name,
        available: target.quantity,
        items: currentItems,
        movements: currentMovements,
        removedCount: 0,
      };
    }

    const nextQty = Math.round((target.quantity - delta) * 1000) / 1000;
    const updatedItem: HomeInventoryItem = {
      ...target,
      quantity: Math.max(0, nextQty),
      updatedAt: nowIso,
    };
    workingItems[targetIdx] = updatedItem;

    newMovements.push(
      createMovementRecord({
        action: "remove",
        item: updatedItem,
        quantityBefore: target.quantity,
        quantityDelta: -delta,
        quantityAfter: updatedItem.quantity,
        notes: entry.notes?.trim() || undefined,
        actor: options?.actor,
        referenceDate: refDate,
      })
    );
    removedCount += 1;
  }

  const savedItems = saveHomeInventory(workingItems, specificUid);
  const savedMovements = saveInventoryMovements(
    [...newMovements.reverse(), ...currentMovements],
    specificUid
  );

  return {
    ok: true,
    items: savedItems,
    movements: savedMovements,
    removedCount,
  };
}

// =========================================================================
// Expense Import Linking & Batch Management Helpers
// =========================================================================

export interface InventoryProductGroup {
  key: string;
  name: string;
  templateItem: HomeInventoryItem;
  batches: HomeInventoryItem[];
  totalQuantity: number;
}

export function normalizeProductMatchKey(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function stripPunctuationForMatch(value: string): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9а-яё\u00C0-\u024F\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function groupInventoryProducts(
  itemsParam?: HomeInventoryItem[]
): InventoryProductGroup[] {
  const items = itemsParam ?? loadHomeInventory();
  const buckets = new Map<string, HomeInventoryItem[]>();

  for (const item of items) {
    const key = normalizeProductMatchKey(item.name);
    if (!key) continue;
    const list = buckets.get(key);
    if (list) {
      list.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  const groups: InventoryProductGroup[] = [];
  for (const [key, groupItems] of Array.from(buckets.entries())) {
    const sortedBatches = [...groupItems].sort((a, b) => {
      const aExp = normalizeExpirationDateKey(a.expirationDate) || "";
      const bExp = normalizeExpirationDateKey(b.expirationDate) || "";
      if (aExp && bExp && aExp !== bExp) return aExp.localeCompare(bExp);
      if (aExp && !bExp) return -1;
      if (!aExp && bExp) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    const latestByUpdate = [...groupItems].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    )[0];
    const templateItem = latestByUpdate || sortedBatches[0];
    const totalQuantity =
      Math.round(
        groupItems.reduce((sum, item) => sum + (item.quantity || 0), 0) * 1000
      ) / 1000;

    groups.push({
      key,
      name: templateItem.name,
      templateItem,
      batches: sortedBatches,
      totalQuantity,
    });
  }

  return groups.sort((a, b) => a.name.localeCompare(b.name));
}

export function findMatchingInventoryProduct(
  expenseItemName: string,
  groups: InventoryProductGroup[]
): InventoryProductGroup | null {
  const exactKey = normalizeProductMatchKey(expenseItemName);
  if (!exactKey || groups.length === 0) return null;

  const exactMatch = groups.find((g) => g.key === exactKey);
  if (exactMatch) return exactMatch;

  const cleanInput = stripPunctuationForMatch(expenseItemName);
  if (!cleanInput) return null;

  const cleanExact = groups.find(
    (g) => stripPunctuationForMatch(g.name) === cleanInput
  );
  if (cleanExact) return cleanExact;

  const paddedInput = ` ${cleanInput} `;
  const unambiguousPartialMatches = groups.filter((g) => {
    const cleanGroup = stripPunctuationForMatch(g.name);
    if (!cleanGroup || Math.min(cleanGroup.length, cleanInput.length) < 4) {
      return false;
    }
    const paddedGroup = ` ${cleanGroup} `;
    return (
      paddedInput.includes(paddedGroup) || paddedGroup.includes(paddedInput)
    );
  });

  return unambiguousPartialMatches.length === 1
    ? unambiguousPartialMatches[0]
    : null;
}

export type ExpenseInventoryImportMode =
  | "existing_batch"
  | "new_batch"
  | "new_product";

export interface ExpenseImportInventoryEntry {
  mode: ExpenseInventoryImportMode;
  targetBatchId?: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  quantity: number;
  minQuantity?: number;
  unit: InventoryUnit;
  expirationDate?: string;
  notes?: string;
  sourceExpenseId?: string;
  sourceMerchant?: string;
}

export interface ExpenseImportLabels {
  sourceExpenseImport?: string;
  batchExpirationLabel?: string;
  newBatchCreatedLabel?: string;
  expirationLabel?: string;
  noExpiryLabel?: string;
}

export interface ExpenseImportInventoryResult {
  ok: boolean;
  errorCode?: "empty_entries" | "invalid_entry" | "batch_not_found";
  errorIndex?: number;
  items: HomeInventoryItem[];
  movements: InventoryMovementRecord[];
  importedCount: number;
  updatedBatchCount: number;
  createdBatchCount: number;
  createdProductCount: number;
}

function buildExpenseImportMovementNotes(
  mode: ExpenseInventoryImportMode,
  expDate: string | undefined,
  sourceMerchant: string | undefined,
  userNote: string | undefined,
  labels?: ExpenseImportLabels
): string {
  const sourceLabel = labels?.sourceExpenseImport || "Expense Import";
  const batchExpLabel = labels?.batchExpirationLabel || "Batch Expiration";
  const newBatchLabel = labels?.newBatchCreatedLabel || "New Batch Created";
  const expLabel = labels?.expirationLabel || "Expiration";
  const noExpiryLabel = labels?.noExpiryLabel || "No expiration";

  const sourcePart = sourceMerchant?.trim()
    ? `${sourceLabel} (${sourceMerchant.trim()})`
    : sourceLabel;
  const formattedExp = expDate ? formatInventoryDateDmy(expDate) : "";

  const parts: string[] = [sourcePart];
  if (mode === "existing_batch") {
    parts.push(`${batchExpLabel}: ${formattedExp || noExpiryLabel}`);
  } else if (mode === "new_batch") {
    parts.push(newBatchLabel);
    parts.push(`${expLabel}: ${formattedExp || noExpiryLabel}`);
  } else if (formattedExp) {
    parts.push(`${expLabel}: ${formattedExp}`);
  }

  if (userNote?.trim()) {
    parts.push(userNote.trim());
  }

  return parts.join(" · ");
}

export function importExpenseItemsToInventory(
  entries: ExpenseImportInventoryEntry[],
  options?: {
    actor?: string;
    referenceDate?: Date;
    labels?: ExpenseImportLabels;
  },
  specificUid?: string
): ExpenseImportInventoryResult {
  const currentItems = loadHomeInventory(specificUid);
  const currentMovements = loadInventoryMovements(specificUid);

  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      ok: false,
      errorCode: "empty_entries",
      items: currentItems,
      movements: currentMovements,
      importedCount: 0,
      updatedBatchCount: 0,
      createdBatchCount: 0,
      createdProductCount: 0,
    };
  }

  const refDate = options?.referenceDate
    ? new Date(options.referenceDate)
    : new Date();
  const nowIso = refDate.toISOString();

  const workingItems = currentItems.map((i) => ({ ...i }));
  const newMovements: InventoryMovementRecord[] = [];
  let updatedBatchCount = 0;
  let createdBatchCount = 0;
  let createdProductCount = 0;

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const delta = normalizePositiveQuantity(entry.quantity);
    if (delta <= 0) {
      return {
        ok: false,
        errorCode: "invalid_entry",
        errorIndex: idx,
        items: currentItems,
        movements: currentMovements,
        importedCount: 0,
        updatedBatchCount: 0,
        createdBatchCount: 0,
        createdProductCount: 0,
      };
    }

    const expDate = normalizeExpirationDateKey(entry.expirationDate);
    const userNote = entry.notes?.trim() || undefined;
    const sourceMerchant = entry.sourceMerchant?.trim() || undefined;
    const sourceExpenseId = entry.sourceExpenseId?.trim() || undefined;
    const movementNotes = buildExpenseImportMovementNotes(
      entry.mode,
      expDate,
      sourceMerchant,
      userNote,
      options?.labels
    );

    if (entry.mode === "existing_batch") {
      const targetIdx = workingItems.findIndex(
        (item) => item.id === entry.targetBatchId
      );
      if (targetIdx === -1) {
        return {
          ok: false,
          errorCode: "batch_not_found",
          errorIndex: idx,
          items: currentItems,
          movements: currentMovements,
          importedCount: 0,
          updatedBatchCount: 0,
          createdBatchCount: 0,
          createdProductCount: 0,
        };
      }

      const target = workingItems[targetIdx];
      const nextQty = Math.round((target.quantity + delta) * 1000) / 1000;
      const nextExp = expDate ?? target.expirationDate;
      const updatedItem: HomeInventoryItem = {
        ...target,
        quantity: nextQty,
        ...(nextExp ? { expirationDate: nextExp } : {}),
        ...(userNote ? { notes: userNote } : {}),
        ...(sourceExpenseId ? { sourceExpenseId } : {}),
        ...(sourceMerchant ? { sourceMerchant } : {}),
        updatedAt: nowIso,
      };
      workingItems[targetIdx] = updatedItem;

      newMovements.push(
        createMovementRecord({
          action: "receive",
          item: updatedItem,
          quantityBefore: target.quantity,
          quantityDelta: delta,
          quantityAfter: nextQty,
          notes: movementNotes,
          actor: options?.actor,
          referenceDate: refDate,
        })
      );
      updatedBatchCount += 1;
    } else {
      const trimmedName = (entry.name || "").trim();
      if (!trimmedName) {
        return {
          ok: false,
          errorCode: "invalid_entry",
          errorIndex: idx,
          items: currentItems,
          movements: currentMovements,
          importedCount: 0,
          updatedBatchCount: 0,
          createdBatchCount: 0,
          createdProductCount: 0,
        };
      }

      const createdItem: HomeInventoryItem = {
        id: makeInventoryId("inv"),
        name: trimmedName,
        ...(entry.categoryId ? { categoryId: entry.categoryId } : {}),
        ...(entry.categoryName
          ? { categoryName: entry.categoryName.trim() }
          : {}),
        quantity: delta,
        minQuantity: normalizeMinStockThreshold(entry.minQuantity),
        unit: normalizeInventoryUnit(entry.unit ?? "pcs"),
        ...(expDate ? { expirationDate: expDate } : {}),
        ...(userNote ? { notes: userNote } : {}),
        ...(sourceExpenseId ? { sourceExpenseId } : {}),
        ...(sourceMerchant ? { sourceMerchant } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      workingItems.unshift(createdItem);

      newMovements.push(
        createMovementRecord({
          action: "receive",
          item: createdItem,
          quantityBefore: 0,
          quantityDelta: delta,
          quantityAfter: delta,
          notes: movementNotes,
          actor: options?.actor,
          referenceDate: refDate,
        })
      );

      if (entry.mode === "new_batch") {
        createdBatchCount += 1;
      } else {
        createdProductCount += 1;
      }
    }
  }

  const savedItems = saveHomeInventory(workingItems, specificUid);
  const savedMovements = saveInventoryMovements(
    [...newMovements.reverse(), ...currentMovements],
    specificUid
  );

  return {
    ok: true,
    items: savedItems,
    movements: savedMovements,
    importedCount: updatedBatchCount + createdBatchCount + createdProductCount,
    updatedBatchCount,
    createdBatchCount,
    createdProductCount,
  };
}

