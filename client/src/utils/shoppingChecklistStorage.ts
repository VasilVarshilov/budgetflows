import { ShoppingChecklist, ShoppingChecklistItem } from "@/types";
import { STORAGE_BASE_SHOPPING_CHECKLISTS, userStorage } from "./userStorage";

export const SHOPPING_CHECKLISTS_UPDATED_EVENT =
  "homebudget:shopping-checklists-updated";

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeShoppingChecklistItem(
  raw: any
): ShoppingChecklistItem | null {
  if (!raw || typeof raw !== "object") return null;

  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (!id || !text) return null;

  const nowIso = new Date().toISOString();
  const checked = Boolean(raw.checked);

  const normalized: ShoppingChecklistItem = {
    id,
    text,
    checked,
    createdAt:
      typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt:
      typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : nowIso,
  };

  if (checked && typeof raw.checkedAt === "string" && raw.checkedAt) {
    normalized.checkedAt = raw.checkedAt;
  }

  if (
    typeof raw.estimatedAmount === "number" &&
    Number.isFinite(raw.estimatedAmount) &&
    raw.estimatedAmount >= 0
  ) {
    normalized.estimatedAmount =
      Math.round((raw.estimatedAmount + Number.EPSILON) * 100) / 100;
  }
  if (typeof raw.categoryId === "string" && raw.categoryId.trim()) {
    normalized.categoryId = raw.categoryId.trim();
  }
  if (typeof raw.linkedExpenseId === "string" && raw.linkedExpenseId.trim()) {
    normalized.linkedExpenseId = raw.linkedExpenseId.trim();
  }
  if (typeof raw.note === "string" && raw.note.trim()) {
    normalized.note = raw.note.trim();
  }

  return normalized;
}

export function normalizeShoppingChecklist(raw: any): ShoppingChecklist | null {
  if (!raw || typeof raw !== "object") return null;

  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!id || !name) return null;

  const nowIso = new Date().toISOString();
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const seenItemIds = new Set<string>();
  const items: ShoppingChecklistItem[] = [];

  for (const entry of rawItems) {
    const normalizedItem = normalizeShoppingChecklistItem(entry);
    if (!normalizedItem || seenItemIds.has(normalizedItem.id)) continue;
    seenItemIds.add(normalizedItem.id);
    items.push(normalizedItem);
  }

  const normalized: ShoppingChecklist = {
    id,
    name,
    items,
    createdAt:
      typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt:
      typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : nowIso,
  };

  if (typeof raw.shareToken === "string" && raw.shareToken.trim()) {
    normalized.shareToken = raw.shareToken.trim();
  }

  return normalized;
}

export function loadShoppingChecklists(uid?: string): ShoppingChecklist[] {
  const rawList = userStorage.getJSON<unknown[]>(
    STORAGE_BASE_SHOPPING_CHECKLISTS,
    [],
    uid
  );
  if (!Array.isArray(rawList)) return [];

  const seenIds = new Set<string>();
  const checklists: ShoppingChecklist[] = [];

  for (const entry of rawList) {
    const normalized = normalizeShoppingChecklist(entry);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    checklists.push(normalized);
  }

  return checklists;
}

export function saveShoppingChecklists(
  checklists: ShoppingChecklist[],
  uid?: string
): ShoppingChecklist[] {
  const sanitized: ShoppingChecklist[] = [];
  const seenIds = new Set<string>();

  for (const list of checklists) {
    const normalized = normalizeShoppingChecklist(list);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    sanitized.push(normalized);
  }

  userStorage.setJSON(STORAGE_BASE_SHOPPING_CHECKLISTS, sanitized, uid);
  userStorage.markLocalModified(uid);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SHOPPING_CHECKLISTS_UPDATED_EVENT));
  }

  return sanitized;
}

export function createShoppingChecklist(
  name: string,
  uid?: string
): { checklists: ShoppingChecklist[]; created: ShoppingChecklist | null } {
  const trimmedName = name.trim();
  const existing = loadShoppingChecklists(uid);
  if (!trimmedName) {
    return { checklists: existing, created: null };
  }

  const nowIso = new Date().toISOString();
  const created: ShoppingChecklist = {
    id: generateId("chk"),
    name: trimmedName,
    items: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = saveShoppingChecklists([created, ...existing], uid);
  const persisted = saved.find((c) => c.id === created.id) || created;
  return { checklists: saved, created: persisted };
}

export function renameShoppingChecklist(
  checklistId: string,
  name: string,
  uid?: string
): { checklists: ShoppingChecklist[]; updated: ShoppingChecklist | null } {
  const trimmedName = name.trim();
  const existing = loadShoppingChecklists(uid);
  if (!trimmedName) {
    return { checklists: existing, updated: null };
  }

  const nowIso = new Date().toISOString();
  let updated: ShoppingChecklist | null = null;

  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    updated = {
      ...list,
      name: trimmedName,
      updatedAt: nowIso,
    };
    return updated;
  });

  if (!updated) {
    return { checklists: existing, updated: null };
  }

  const saved = saveShoppingChecklists(next, uid);
  return {
    checklists: saved,
    updated: saved.find((c) => c.id === checklistId) || updated,
  };
}

export function deleteShoppingChecklist(
  checklistId: string,
  uid?: string
): ShoppingChecklist[] {
  const existing = loadShoppingChecklists(uid);
  const next = existing.filter((list) => list.id !== checklistId);
  if (next.length === existing.length) return existing;
  return saveShoppingChecklists(next, uid);
}

/**
 * Parses multi-line quick-add input into clean item labels.
 * Strips optional bullet/checkbox prefixes like "- ", "* ", "• ", "[ ] " while preserving content.
 */
export function parseBulkChecklistLines(rawText: string): string[] {
  if (!rawText || typeof rawText !== "string") return [];
  return rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[-*•]\s+|\[\s?[xX]?\s?\]\s+|\d+[.)]\s+)/, "")
        .trim()
    )
    .filter((line) => line.length > 0);
}

export function addShoppingChecklistItem(
  checklistId: string,
  text: string,
  uid?: string
): { checklists: ShoppingChecklist[]; added: ShoppingChecklistItem | null } {
  const trimmedText = text.trim();
  const existing = loadShoppingChecklists(uid);
  if (!trimmedText) {
    return { checklists: existing, added: null };
  }

  const nowIso = new Date().toISOString();
  const newItem: ShoppingChecklistItem = {
    id: generateId("chk_item"),
    text: trimmedText,
    checked: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let found = false;
  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    found = true;
    return {
      ...list,
      items: [...list.items, newItem],
      updatedAt: nowIso,
    };
  });

  if (!found) {
    return { checklists: existing, added: null };
  }

  const saved = saveShoppingChecklists(next, uid);
  const targetList = saved.find((c) => c.id === checklistId);
  const persistedItem =
    targetList?.items.find((i) => i.id === newItem.id) || newItem;
  return { checklists: saved, added: persistedItem };
}

export function addMultipleShoppingChecklistItems(
  checklistId: string,
  rawTextOrLines: string | string[],
  uid?: string
): { checklists: ShoppingChecklist[]; addedItems: ShoppingChecklistItem[] } {
  const lines = Array.isArray(rawTextOrLines)
    ? rawTextOrLines.map((l) => String(l).trim()).filter(Boolean)
    : parseBulkChecklistLines(rawTextOrLines);

  const existing = loadShoppingChecklists(uid);
  if (lines.length === 0) {
    return { checklists: existing, addedItems: [] };
  }

  const nowIso = new Date().toISOString();
  const newItems: ShoppingChecklistItem[] = lines.map((lineText) => ({
    id: generateId("chk_item"),
    text: lineText,
    checked: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  let found = false;
  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    found = true;
    return {
      ...list,
      items: [...list.items, ...newItems],
      updatedAt: nowIso,
    };
  });

  if (!found) {
    return { checklists: existing, addedItems: [] };
  }

  const saved = saveShoppingChecklists(next, uid);
  const addedIds = new Set(newItems.map((i) => i.id));
  const targetList = saved.find((c) => c.id === checklistId);
  const persistedItems =
    targetList?.items.filter((i) => addedIds.has(i.id)) || newItems;

  return { checklists: saved, addedItems: persistedItems };
}

export function updateShoppingChecklistItem(
  checklistId: string,
  itemId: string,
  updates: {
    text?: string;
    note?: string;
    estimatedAmount?: number;
    categoryId?: string;
    linkedExpenseId?: string;
  },
  uid?: string
): { checklists: ShoppingChecklist[]; updated: ShoppingChecklistItem | null } {
  const existing = loadShoppingChecklists(uid);
  const nowIso = new Date().toISOString();
  let updatedItem: ShoppingChecklistItem | null = null;

  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    let listChanged = false;
    const nextItems = list.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextText =
        typeof updates.text === "string" ? updates.text.trim() : item.text;
      if (!nextText) return item;

      listChanged = true;
      updatedItem = {
        ...item,
        text: nextText,
        ...(updates.note !== undefined
          ? { note: updates.note.trim() || undefined }
          : {}),
        ...(updates.estimatedAmount !== undefined
          ? { estimatedAmount: updates.estimatedAmount }
          : {}),
        ...(updates.categoryId !== undefined
          ? { categoryId: updates.categoryId || undefined }
          : {}),
        ...(updates.linkedExpenseId !== undefined
          ? { linkedExpenseId: updates.linkedExpenseId || undefined }
          : {}),
        updatedAt: nowIso,
      };
      return updatedItem;
    });

    if (!listChanged) return list;
    return {
      ...list,
      items: nextItems,
      updatedAt: nowIso,
    };
  });

  if (!updatedItem) {
    return { checklists: existing, updated: null };
  }

  const saved = saveShoppingChecklists(next, uid);
  const targetList = saved.find((c) => c.id === checklistId);
  const persistedItem =
    targetList?.items.find((i) => i.id === itemId) || updatedItem;

  return { checklists: saved, updated: persistedItem };
}

export function toggleShoppingChecklistItem(
  checklistId: string,
  itemId: string,
  checkedOverride?: boolean,
  uid?: string
): { checklists: ShoppingChecklist[]; updated: ShoppingChecklistItem | null } {
  const existing = loadShoppingChecklists(uid);
  const nowIso = new Date().toISOString();
  let updatedItem: ShoppingChecklistItem | null = null;

  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    let listChanged = false;
    const nextItems = list.items.map((item) => {
      if (item.id !== itemId) return item;
      listChanged = true;
      const nextChecked =
        typeof checkedOverride === "boolean" ? checkedOverride : !item.checked;
      updatedItem = {
        ...item,
        checked: nextChecked,
        checkedAt: nextChecked ? nowIso : undefined,
        updatedAt: nowIso,
      };
      return updatedItem;
    });

    if (!listChanged) return list;
    return {
      ...list,
      items: nextItems,
      updatedAt: nowIso,
    };
  });

  if (!updatedItem) {
    return { checklists: existing, updated: null };
  }

  const saved = saveShoppingChecklists(next, uid);
  const targetList = saved.find((c) => c.id === checklistId);
  const persistedItem =
    targetList?.items.find((i) => i.id === itemId) || updatedItem;

  return { checklists: saved, updated: persistedItem };
}

export function deleteShoppingChecklistItem(
  checklistId: string,
  itemId: string,
  uid?: string
): ShoppingChecklist[] {
  const existing = loadShoppingChecklists(uid);
  const nowIso = new Date().toISOString();
  let changed = false;

  const next = existing.map((list) => {
    if (list.id !== checklistId) return list;
    const nextItems = list.items.filter((item) => item.id !== itemId);
    if (nextItems.length === list.items.length) return list;
    changed = true;
    return {
      ...list,
      items: nextItems,
      updatedAt: nowIso,
    };
  });

  if (!changed) return existing;
  return saveShoppingChecklists(next, uid);
}

export function getChecklistProgress(checklist: ShoppingChecklist | null | undefined): {
  total: number;
  checkedCount: number;
  remainingCount: number;
} {
  if (!checklist || !Array.isArray(checklist.items)) {
    return { total: 0, checkedCount: 0, remainingCount: 0 };
  }
  const total = checklist.items.length;
  const checkedCount = checklist.items.filter((item) => item.checked).length;
  return {
    total,
    checkedCount,
    remainingCount: Math.max(0, total - checkedCount),
  };
}
