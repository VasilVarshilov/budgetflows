import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  ShoppingCart,
  Plus,
  Check,
  Pencil,
  Trash2,
  X,
  ListChecks,
  ChevronLeft,
  ChevronRight,
  Receipt,
} from "lucide-react";
import { ShoppingChecklist, ShoppingChecklistItem } from "@/types";
import { useI18n } from "@/i18n";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import {
  SHOPPING_CHECKLISTS_UPDATED_EVENT,
  loadShoppingChecklists,
  createShoppingChecklist,
  renameShoppingChecklist,
  deleteShoppingChecklist,
  addShoppingChecklistItem,
  updateShoppingChecklistItem,
  toggleShoppingChecklistItem,
  deleteShoppingChecklistItem,
  getChecklistProgress,
} from "@/utils/shoppingChecklistStorage";

interface ShoppingChecklistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConvertToExpense?: (payload: {
    checklistName: string;
    items: ShoppingChecklistItem[];
  }) => void;
}

export const ShoppingChecklistModal: React.FC<ShoppingChecklistModalProps> = ({
  isOpen,
  onClose,
  onConvertToExpense,
}) => {
  const { t } = useI18n();

  const [checklists, setChecklists] = useState<ShoppingChecklist[]>(() =>
    loadShoppingChecklists()
  );
  const [activeView, setActiveView] = useState<"lists" | "detail">("lists");
  const [activeChecklistId, setActiveChecklistId] = useState<string | null>(
    null
  );

  // Create checklist state
  const [isCreatingList, setIsCreatingList] = useState(false);
  const [newListName, setNewListName] = useState("");

  // Rename checklist state
  const [isRenamingList, setIsRenamingList] = useState(false);
  const [renameListValue, setRenameListValue] = useState("");

  // Delete checklist confirmation
  const [pendingDeleteList, setPendingDeleteList] =
    useState<ShoppingChecklist | null>(null);

  // Single-item add state
  const [singleItemText, setSingleItemText] = useState("");

  // Inline item editing
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemText, setEditingItemText] = useState("");

  // Convert checklist to expense scope selector
  const [isChoosingConvertScope, setIsChoosingConvertScope] = useState(false);
  const [convertScope, setConvertScope] = useState<"all" | "checked">("checked");

  const newListInputRef = useRef<HTMLInputElement>(null);
  const renameListInputRef = useRef<HTMLInputElement>(null);
  const singleItemInputRef = useRef<HTMLInputElement>(null);
  const editItemInputRef = useRef<HTMLInputElement>(null);

  // Reload checklists on open, storage updates, or account switch
  useEffect(() => {
    const refresh = () => {
      const loaded = loadShoppingChecklists();
      setChecklists(loaded);
    };

    if (isOpen) {
      refresh();
    }

    window.addEventListener(SHOPPING_CHECKLISTS_UPDATED_EVENT, refresh);
    window.addEventListener("budgetflows:account-changed", refresh);
    return () => {
      window.removeEventListener(SHOPPING_CHECKLISTS_UPDATED_EVENT, refresh);
      window.removeEventListener("budgetflows:account-changed", refresh);
    };
  }, [isOpen]);

  // Keep activeChecklistId & activeView consistent if checklists are removed or empty
  useEffect(() => {
    if (checklists.length === 0) {
      if (activeChecklistId !== null) setActiveChecklistId(null);
      if (activeView !== "lists") setActiveView("lists");
      return;
    }
    if (
      activeChecklistId &&
      !checklists.some((c) => c.id === activeChecklistId)
    ) {
      setActiveChecklistId(null);
      setActiveView("lists");
    }
  }, [checklists, activeChecklistId, activeView]);

  // Reset transient states when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      setActiveView("lists");
      setIsCreatingList(false);
      setNewListName("");
      setIsRenamingList(false);
      setRenameListValue("");
      setPendingDeleteList(null);
      setSingleItemText("");
      setEditingItemId(null);
      setEditingItemText("");
      setIsChoosingConvertScope(false);
    }
  }, [isOpen]);

  // Focus helpers
  useEffect(() => {
    if (isCreatingList) {
      newListInputRef.current?.focus();
    }
  }, [isCreatingList]);

  useEffect(() => {
    if (isRenamingList) {
      renameListInputRef.current?.focus();
    }
  }, [isRenamingList]);

  useEffect(() => {
    if (editingItemId) {
      editItemInputRef.current?.focus();
    }
  }, [editingItemId]);

  const activeChecklist = useMemo(
    () => checklists.find((c) => c.id === activeChecklistId) || null,
    [checklists, activeChecklistId]
  );

  const progress = useMemo(
    () => getChecklistProgress(activeChecklist),
    [activeChecklist]
  );

  // Keyboard Escape handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pendingDeleteList) return;
      if (editingItemId) {
        setEditingItemId(null);
        setEditingItemText("");
        return;
      }
      if (isRenamingList) {
        setIsRenamingList(false);
        setRenameListValue("");
        return;
      }
      if (isCreatingList) {
        setIsCreatingList(false);
        setNewListName("");
        return;
      }
      if (isChoosingConvertScope) {
        setIsChoosingConvertScope(false);
        return;
      }
      if (activeView === "detail") {
        setActiveView("lists");
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    pendingDeleteList,
    editingItemId,
    isRenamingList,
    isCreatingList,
    isChoosingConvertScope,
    activeView,
    onClose,
  ]);

  if (!isOpen) return null;

  const handleCreateChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newListName.trim();
    if (!trimmed) return;
    const { checklists: next, created } = createShoppingChecklist(trimmed);
    setChecklists(next);
    if (created) {
      setActiveChecklistId(created.id);
      setActiveView("detail");
    }
    setNewListName("");
    setIsCreatingList(false);
    setIsRenamingList(false);
    setEditingItemId(null);
    setTimeout(() => {
      singleItemInputRef.current?.focus();
    }, 40);
  };

  const handleOpenChecklistCard = (id: string) => {
    setActiveChecklistId(id);
    setActiveView("detail");
    setIsCreatingList(false);
    setIsRenamingList(false);
    setEditingItemId(null);
    setIsChoosingConvertScope(false);
  };

  const handleBackToLists = () => {
    setActiveView("lists");
    setIsRenamingList(false);
    setRenameListValue("");
    setEditingItemId(null);
    setEditingItemText("");
    setIsChoosingConvertScope(false);
  };

  const handleStartRename = () => {
    if (!activeChecklist) return;
    setRenameListValue(activeChecklist.name);
    setIsRenamingList(true);
    setIsCreatingList(false);
  };

  const handleSaveRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChecklist) return;
    const trimmed = renameListValue.trim();
    if (!trimmed) return;
    const { checklists: next } = renameShoppingChecklist(
      activeChecklist.id,
      trimmed
    );
    setChecklists(next);
    setIsRenamingList(false);
    setRenameListValue("");
  };

  const handleConfirmDeleteChecklist = () => {
    if (!pendingDeleteList) return;
    const deletedId = pendingDeleteList.id;
    const next = deleteShoppingChecklist(deletedId);
    setChecklists(next);
    if (activeChecklistId === deletedId) {
      setActiveChecklistId(null);
      setActiveView("lists");
    }
    setPendingDeleteList(null);
    setIsRenamingList(false);
    setEditingItemId(null);
  };

  const handleAddSingleItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChecklist) return;
    const trimmed = singleItemText.trim();
    if (!trimmed) return;
    const { checklists: next } = addShoppingChecklistItem(
      activeChecklist.id,
      trimmed
    );
    setChecklists(next);
    setSingleItemText("");
    singleItemInputRef.current?.focus();
  };

  const handleToggleItem = (item: ShoppingChecklistItem) => {
    if (!activeChecklist || editingItemId === item.id) return;
    const { checklists: next } = toggleShoppingChecklistItem(
      activeChecklist.id,
      item.id
    );
    setChecklists(next);
  };

  const handleStartEditItem = (item: ShoppingChecklistItem) => {
    setEditingItemId(item.id);
    setEditingItemText(item.text);
  };

  const handleSaveEditItem = (e: React.FormEvent, itemId: string) => {
    e.preventDefault();
    if (!activeChecklist) return;
    const trimmed = editingItemText.trim();
    if (!trimmed) return;
    const { checklists: next } = updateShoppingChecklistItem(
      activeChecklist.id,
      itemId,
      { text: trimmed }
    );
    setChecklists(next);
    setEditingItemId(null);
    setEditingItemText("");
  };

  const handleDeleteItem = (itemId: string) => {
    if (!activeChecklist) return;
    const next = deleteShoppingChecklistItem(activeChecklist.id, itemId);
    setChecklists(next);
    if (editingItemId === itemId) {
      setEditingItemId(null);
      setEditingItemText("");
    }
  };

  const handleTriggerConvertToExpense = () => {
    if (!activeChecklist || !onConvertToExpense) return;
    if (activeChecklist.items.length === 0) return;

    if (progress.checkedCount > 0) {
      setConvertScope("checked");
      setIsChoosingConvertScope(true);
      return;
    }

    onConvertToExpense({
      checklistName: activeChecklist.name,
      items: activeChecklist.items,
    });
    onClose();
  };

  const handleConfirmConvertToExpense = () => {
    if (!activeChecklist || !onConvertToExpense) return;
    const chosenItems =
      convertScope === "checked"
        ? activeChecklist.items.filter((item) => item.checked)
        : activeChecklist.items;

    if (chosenItems.length === 0) return;

    onConvertToExpense({
      checklistName: activeChecklist.name,
      items: chosenItems,
    });
    setIsChoosingConvertScope(false);
    onClose();
  };

  const isDetailView = activeView === "detail" && Boolean(activeChecklist);

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-xs sheet-backdrop-safe modal-backdrop-safe animate-in fade-in duration-150 overflow-x-hidden"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col sheet-panel-safe sm:max-h-[88dvh]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shopping-checklist-modal-title"
          onClick={(e) => e.stopPropagation()}
        >
          {!isDetailView ? (
            /* =========================================================
             * SCREEN 1: CHECKLIST CARDS OVERVIEW (NO HORIZONTAL TABS)
             * ========================================================= */
            <>
              <div className="px-4 sm:px-5 pt-4 pb-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="shopping-checklist-modal-title"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
                    >
                      {t("expenses.shoppingChecklistModal.title")}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {t("expenses.shoppingChecklistModal.subtitle")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("expenses.shoppingChecklistModal.closeBtn")}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Action bar for creating a new checklist */}
              {checklists.length > 0 && (
                <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t("expenses.shoppingChecklistModal.listsLabel")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCreatingList((prev) => !prev)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t("expenses.shoppingChecklistModal.newListBtn")}</span>
                    </button>
                  </div>

                  {isCreatingList && (
                    <form
                      onSubmit={handleCreateChecklist}
                      className="flex flex-col gap-2 pt-0.5"
                    >
                      <input
                        ref={newListInputRef}
                        type="text"
                        value={newListName}
                        onChange={(e) => setNewListName(e.target.value)}
                        placeholder={t(
                          "expenses.shoppingChecklistModal.newListPlaceholder"
                        )}
                        maxLength={80}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={!newListName.trim()}
                          className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
                        >
                          {t("expenses.shoppingChecklistModal.createListBtn")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreatingList(false);
                            setNewListName("");
                          }}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer"
                        >
                          {t("expenses.shoppingChecklistModal.cancelBtn")}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Vertical Checklist Cards or Empty State (Strictly vertical scroll only) */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4 overscroll-contain">
                {checklists.length === 0 ? (
                  <div className="py-6 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <ListChecks className="w-7 h-7" />
                    </div>
                    <div className="space-y-1.5 max-w-sm">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {t("expenses.shoppingChecklistModal.noListsTitle")}
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                        {t("expenses.shoppingChecklistModal.noListsDesc")}
                      </p>
                    </div>
                    <form
                      onSubmit={handleCreateChecklist}
                      className="w-full max-w-sm flex flex-col gap-2.5 pt-1"
                    >
                      <input
                        type="text"
                        value={newListName}
                        onChange={(e) => setNewListName(e.target.value)}
                        placeholder={t(
                          "expenses.shoppingChecklistModal.newListPlaceholder"
                        )}
                        maxLength={80}
                        className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="submit"
                        disabled={!newListName.trim()}
                        className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {t("expenses.shoppingChecklistModal.createListBtn")}
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {checklists.map((list) => {
                      const stats = getChecklistProgress(list);
                      const pct =
                        stats.total > 0
                          ? Math.round((stats.checkedCount / stats.total) * 100)
                          : 0;
                      const isDone =
                        stats.total > 0 && stats.checkedCount === stats.total;

                      return (
                        <div
                          key={list.id}
                          className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300 dark:hover:border-emerald-700 shadow-xs transition-all flex items-center overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenChecklistCard(list.id)}
                            className="flex-1 min-w-0 min-h-[68px] px-3.5 py-3 flex items-center gap-3 text-left active:bg-slate-50 dark:active:bg-slate-800/60 transition-colors cursor-pointer"
                          >
                            <div
                              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                isDone
                                  ? "bg-emerald-600 text-white"
                                  : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400"
                              }`}
                            >
                              {isDone ? (
                                <Check className="w-5 h-5 stroke-[2.5]" />
                              ) : (
                                <ShoppingCart className="w-5 h-5" />
                              )}
                            </div>

                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                                  {list.name}
                                </span>
                                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                  {stats.checkedCount}/{stats.total}
                                </span>
                              </div>

                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                                  {stats.total === 0
                                    ? t(
                                        "expenses.shoppingChecklistModal.emptyListCount"
                                      )
                                    : t(
                                        "expenses.shoppingChecklistModal.progressSummary",
                                        {
                                          checked: stats.checkedCount,
                                          total: stats.total,
                                        }
                                      )}
                                </span>
                              </div>

                              {stats.total > 0 && (
                                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              )}
                            </div>

                            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* =========================================================
             * SCREEN 2: ACTIVE CHECKLIST (ONE-HANDED CHECKBOX-FIRST VIEW)
             * ========================================================= */
            activeChecklist && (
              <>
                {/* Top Header with Back to Checklist Cards */}
                <div className="px-3 sm:px-5 pt-3 pb-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0">
                  {isRenamingList ? (
                    <form
                      onSubmit={handleSaveRename}
                      className="flex flex-col gap-2"
                    >
                      <input
                        ref={renameListInputRef}
                        type="text"
                        value={renameListValue}
                        onChange={(e) => setRenameListValue(e.target.value)}
                        maxLength={80}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-emerald-400 dark:border-emerald-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={!renameListValue.trim()}
                          className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                        >
                          {t("expenses.shoppingChecklistModal.saveListNameBtn")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsRenamingList(false);
                            setRenameListValue("");
                          }}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium cursor-pointer"
                        >
                          {t("expenses.shoppingChecklistModal.cancelBtn")}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={handleBackToLists}
                          aria-label={t(
                            "expenses.shoppingChecklistModal.backToListsBtn"
                          )}
                          className="min-h-[44px] -ml-1.5 pl-1 pr-2.5 py-2 rounded-xl text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors flex items-center gap-0.5 shrink-0 cursor-pointer"
                        >
                          <ChevronLeft className="w-5 h-5" />
                          <span className="text-sm font-semibold">
                            {t("expenses.shoppingChecklistModal.backToListsBtn")}
                          </span>
                        </button>

                        <div className="flex items-center shrink-0">
                          <button
                            type="button"
                            onClick={handleStartRename}
                            title={t(
                              "expenses.shoppingChecklistModal.renameListTooltip"
                            )}
                            aria-label={t(
                              "expenses.shoppingChecklistModal.renameListTooltip"
                            )}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteList(activeChecklist)}
                            title={t(
                              "expenses.shoppingChecklistModal.deleteListTooltip"
                            )}
                            aria-label={t(
                              "expenses.shoppingChecklistModal.deleteListTooltip"
                            )}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-rose-500 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={onClose}
                            aria-label={t(
                              "expenses.shoppingChecklistModal.closeBtn"
                            )}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between gap-2 min-w-0 px-0.5">
                        <h2
                          id="shopping-checklist-modal-title"
                          className="text-lg font-bold text-slate-900 dark:text-white truncate min-w-0"
                        >
                          {activeChecklist.name}
                        </h2>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {t("expenses.shoppingChecklistModal.progressSummary", {
                            checked: progress.checkedCount,
                            total: progress.total,
                          })}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Single-Item Quick Add Bar */}
                  <form
                    onSubmit={handleAddSingleItem}
                    className="flex items-center gap-2 min-w-0 w-full"
                  >
                    <input
                      ref={singleItemInputRef}
                      type="text"
                      value={singleItemText}
                      onChange={(e) => setSingleItemText(e.target.value)}
                      placeholder={t(
                        "expenses.shoppingChecklistModal.quickAddPlaceholder"
                      )}
                      maxLength={140}
                      className="flex-1 min-w-0 min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="submit"
                      disabled={!singleItemText.trim()}
                      aria-label={t(
                        "expenses.shoppingChecklistModal.addItemBtn"
                      )}
                      className="min-h-[48px] min-w-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-5 h-5" />
                      <span>
                        {t("expenses.shoppingChecklistModal.addItemBtn")}
                      </span>
                    </button>
                  </form>
                </div>

                {/* Vertical-Only Scrollable Checklist Items (Checkbox-First, Checked Stay Visible) */}
                <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3 space-y-2 overscroll-contain">
                  {activeChecklist.items.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                        {t("expenses.shoppingChecklistModal.emptyItemsTitle")}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                        {t("expenses.shoppingChecklistModal.emptyItemsDesc")}
                      </p>
                    </div>
                  ) : (
                    activeChecklist.items.map((item) => {
                      const isEditing = editingItemId === item.id;

                      if (isEditing) {
                        return (
                          <form
                            key={item.id}
                            onSubmit={(e) => handleSaveEditItem(e, item.id)}
                            className="flex items-center gap-2 p-2 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 min-w-0 w-full"
                          >
                            <input
                              ref={editItemInputRef}
                              type="text"
                              value={editingItemText}
                              onChange={(e) =>
                                setEditingItemText(e.target.value)
                              }
                              maxLength={140}
                              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <button
                              type="submit"
                              disabled={!editingItemText.trim()}
                              aria-label={t(
                                "expenses.shoppingChecklistModal.saveItemBtn"
                              )}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white transition-colors shrink-0 cursor-pointer"
                            >
                              <Check className="w-5 h-5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItemId(null);
                                setEditingItemText("");
                              }}
                              aria-label={t(
                                "expenses.shoppingChecklistModal.cancelBtn"
                              )}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors shrink-0 cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </form>
                        );
                      }

                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-1 pl-1.5 pr-1 py-1 rounded-2xl border transition-all min-w-0 w-full ${
                            item.checked
                              ? "bg-slate-50/80 dark:bg-slate-800/35 border-slate-100 dark:border-slate-800/80 opacity-70"
                              : "bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          {/* Checkbox-First Large One-Handed Toggle Row (>= 56px height) */}
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={item.checked}
                            aria-label={
                              item.checked
                                ? t(
                                    "expenses.shoppingChecklistModal.markUncheckedAria",
                                    { name: item.text }
                                  )
                                : t(
                                    "expenses.shoppingChecklistModal.markCheckedAria",
                                    { name: item.text }
                                  )
                            }
                            onClick={() => handleToggleItem(item)}
                            className="flex-1 min-w-0 min-h-[56px] px-2 py-2.5 flex items-center gap-3.5 text-left rounded-xl active:scale-[0.99] transition-transform cursor-pointer"
                          >
                            <span
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                item.checked
                                  ? "bg-emerald-600 border-2 border-emerald-600 text-white"
                                  : "bg-white dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-600"
                              }`}
                            >
                              {item.checked && (
                                <Check className="w-5 h-5 stroke-[3]" />
                              )}
                            </span>
                            <span
                              className={`text-base leading-snug break-words min-w-0 transition-colors ${
                                item.checked
                                  ? "line-through text-slate-400 dark:text-slate-500 font-normal"
                                  : "text-slate-900 dark:text-slate-100 font-medium"
                              }`}
                            >
                              {item.text}
                            </span>
                          </button>

                          {/* Compact Separated Edit & Delete Actions (44x44px hit targets) */}
                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditItem(item)}
                              title={t(
                                "expenses.shoppingChecklistModal.editItemTooltip"
                              )}
                              aria-label={t(
                                "expenses.shoppingChecklistModal.editItemTooltip"
                              )}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item.id)}
                              title={t(
                                "expenses.shoppingChecklistModal.deleteItemTooltip"
                              )}
                              aria-label={t(
                                "expenses.shoppingChecklistModal.deleteItemTooltip"
                              )}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Sticky Bottom Action Bar: Convert Checklist to Expense */}
                {onConvertToExpense && activeChecklist.items.length > 0 && (
                  <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 shrink-0">
                    {isChoosingConvertScope ? (
                      <div className="space-y-3 animate-in fade-in duration-150">
                        <div className="space-y-0.5">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {t("expenses.shoppingChecklistModal.convertScopeTitle")}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t("expenses.shoppingChecklistModal.convertScopeSubtitle")}
                          </p>
                        </div>

                        <div className="space-y-2">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={convertScope === "all"}
                            onClick={() => setConvertScope("all")}
                            className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                              convertScope === "all"
                                ? "bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600 text-indigo-950 dark:text-indigo-100"
                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                convertScope === "all"
                                  ? "border-indigo-600 dark:border-indigo-400"
                                  : "border-slate-300 dark:border-slate-600"
                              }`}
                            >
                              {convertScope === "all" && (
                                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                              )}
                            </span>
                            <span className="text-sm font-semibold">
                              {t("expenses.shoppingChecklistModal.convertAllOption", {
                                count: progress.total,
                              })}
                            </span>
                          </button>

                          <button
                            type="button"
                            role="radio"
                            aria-checked={convertScope === "checked"}
                            onClick={() => setConvertScope("checked")}
                            className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                              convertScope === "checked"
                                ? "bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600 text-indigo-950 dark:text-indigo-100"
                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                convertScope === "checked"
                                  ? "border-indigo-600 dark:border-indigo-400"
                                  : "border-slate-300 dark:border-slate-600"
                              }`}
                            >
                              {convertScope === "checked" && (
                                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                              )}
                            </span>
                            <span className="text-sm font-semibold">
                              {t("expenses.shoppingChecklistModal.convertCheckedOption", {
                                count: progress.checkedCount,
                              })}
                            </span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setIsChoosingConvertScope(false)}
                            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
                          >
                            {t("expenses.shoppingChecklistModal.cancelBtn")}
                          </button>
                          <button
                            type="button"
                            onClick={handleConfirmConvertToExpense}
                            className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                          >
                            <Receipt className="w-4 h-4 shrink-0" />
                            <span>
                              {t("expenses.shoppingChecklistModal.convertConfirmBtn")}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleTriggerConvertToExpense}
                        className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-all shadow-xs active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Receipt className="w-4 h-4 shrink-0" />
                        <span>
                          {t("expenses.shoppingChecklistModal.convertToExpenseBtn")}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>

      <ConfirmDeleteDialog
        isOpen={Boolean(pendingDeleteList)}
        title={t("expenses.shoppingChecklistModal.deleteListTitle")}
        message={t("expenses.shoppingChecklistModal.deleteListConfirmMsg")}
        detailLabel={pendingDeleteList?.name}
        onCancel={() => setPendingDeleteList(null)}
        onConfirm={handleConfirmDeleteChecklist}
      />
    </>
  );
};
