import React, { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Plus,
  X,
  Pencil,
  Trash2,
  Check,
  Sparkles,
  RotateCcw,
  MoreVertical,
} from "lucide-react";
import { ExpenseCategory } from "@/types";
import {
  AVAILABLE_ICONS_MAP,
  COLOR_OPTIONS,
  DEFAULT_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_INVENTORY_CATEGORIES,
  getAiSuggestedIconAndColor,
  loadStoredCategories,
  addCategoryToStorage,
  updateCategoryInStorage,
  deleteCategoryFromStorage,
  loadStoredIncomeCategories,
  addIncomeCategoryToStorage,
  updateIncomeCategoryInStorage,
  deleteIncomeCategoryFromStorage,
  loadStoredInventoryCategories,
  addInventoryCategoryToStorage,
  updateInventoryCategoryInStorage,
  deleteInventoryCategoryFromStorage,
  getCategoryBadgeClasses,
} from "@/utils/categoryStorage";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { translateCategoryName, translateColorLabel, useI18n } from "@/i18n";

interface CategoryPickerProps {
  categories?: ExpenseCategory[];
  onSelect: (category: ExpenseCategory) => void;
  onClose: () => void;
  onAddNewCategory?: (category: ExpenseCategory) => void;
  onCategoriesChanged?: (updatedCategories: ExpenseCategory[]) => void;
  mode?: "expense" | "income" | "inventory";
  elevated?: boolean;
}

export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  categories: propCategories,
  onSelect,
  onClose,
  onAddNewCategory,
  onCategoriesChanged,
  mode = "expense",
  elevated = false,
}) => {
  const { t, language } = useI18n();
  const isIncomeMode = mode === "income";
  const isInventoryMode = mode === "inventory";

  // Category list loaded from storage
  const [categories, setCategories] = useState<ExpenseCategory[]>(() => {
    if (propCategories && propCategories.length > 0) {
      return propCategories;
    }
    if (isInventoryMode) return loadStoredInventoryCategories();
    return isIncomeMode ? loadStoredIncomeCategories() : loadStoredCategories();
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [openMenu, setOpenMenu] = useState<{
    category: ExpenseCategory;
    top: number;
    left: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // --- Add Category State ---
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [customIcon, setCustomIcon] = useState<string | null>(null);
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [showIconSelector, setShowIconSelector] = useState(false);
  const [iconSearchTerm, setIconSearchTerm] = useState("");

  // AI-suggested icon & color based on current typing
  const aiSuggestion = useMemo(() => {
    if (!newCategoryName.trim()) {
      return {
        iconName: isInventoryMode ? "Package" : isIncomeMode ? "Wallet" : "Tag",
        colorClass: isInventoryMode
          ? "bg-amber-100 text-amber-700"
          : isIncomeMode
          ? "bg-emerald-100 text-emerald-600"
          : "bg-indigo-100 text-indigo-600",
      };
    }
    return getAiSuggestedIconAndColor(newCategoryName);
  }, [newCategoryName, isIncomeMode, isInventoryMode]);

  const activeNewIcon = customIcon || aiSuggestion.iconName;
  const activeNewColor = customColor || aiSuggestion.colorClass;

  // --- Edit Category State ---
  const [editingCategory, setEditingCategory] = useState<ExpenseCategory | null>(null);
  const [editName, setEditName] = useState("");
  const [editIcon, setEditIcon] = useState("");
  const [editColor, setEditColor] = useState("");
  const [showEditIconSelector, setShowEditIconSelector] = useState(false);

  // --- Delete Confirmation State ---
  const [categoryToDelete, setCategoryToDelete] = useState<ExpenseCategory | null>(null);

  const predefinedIds = useMemo(
    () =>
      new Set(
        (isInventoryMode
          ? DEFAULT_INVENTORY_CATEGORIES
          : isIncomeMode
          ? DEFAULT_INCOME_CATEGORIES
          : DEFAULT_CATEGORIES
        ).map((c) => c.id)
      ),
    [isIncomeMode, isInventoryMode]
  );

  const getCategoryDisplayName = (cat: ExpenseCategory): string =>
    !cat.isCustom && predefinedIds.has(cat.id)
      ? translateCategoryName(cat.name, language)
      : cat.name;

  // Filtered categories separated into Custom vs Predefined
  const filteredCategories = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (!c.isCustom && predefinedIds.has(c.id)) {
        return translateCategoryName(c.name, language).toLowerCase().includes(q);
      }
      return false;
    });
  }, [categories, searchTerm, predefinedIds, language]);

  const { customCategories, predefinedCategories } = useMemo(() => {
    const custom: ExpenseCategory[] = [];
    const predefined: ExpenseCategory[] = [];
    filteredCategories.forEach((cat) => {
      if (cat.isCustom || !predefinedIds.has(cat.id)) {
        custom.push(cat);
      } else {
        predefined.push(cat);
      }
    });
    return { customCategories: custom, predefinedCategories: predefined };
  }, [filteredCategories, predefinedIds]);

  const duplicateCategoryMatch = useMemo(() => {
    const trimmed = newCategoryName.trim().toLowerCase();
    if (!trimmed) return null;
    return categories.find((c) => c.name.trim().toLowerCase() === trimmed) || null;
  }, [categories, newCategoryName]);

  // Filtered icons for selector
  const availableIconKeys = useMemo(() => {
    return Object.keys(AVAILABLE_ICONS_MAP).filter((key) =>
      key.toLowerCase().includes(iconSearchTerm.toLowerCase())
    );
  }, [iconSearchTerm]);

  // Helper to notify changes
  const notifyChanges = (updated: ExpenseCategory[]) => {
    setCategories(updated);
    if (onCategoriesChanged) {
      onCategoriesChanged(updated);
    }
  };

  // --- Create Category Handler ---
  const handleCreateNew = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed || duplicateCategoryMatch) return;

    const newCat: ExpenseCategory = {
      id: `${isInventoryMode ? "inv_cat" : isIncomeMode ? "inc_cat" : "custom"}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: trimmed,
      iconName: activeNewIcon,
      colorClass: activeNewColor,
      isCustom: true,
    };

    const updated = isInventoryMode
      ? addInventoryCategoryToStorage(newCat)
      : isIncomeMode
      ? addIncomeCategoryToStorage(newCat)
      : addCategoryToStorage(newCat);
    notifyChanges(updated);

    const savedCat =
      updated.find((c) => c.id === newCat.id) ||
      updated.find((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase()) ||
      newCat;

    if (onAddNewCategory) {
      onAddNewCategory(savedCat);
    }

    // Select the newly created category immediately
    onSelect(savedCat);

    // Reset form
    setIsAddingNew(false);
    setNewCategoryName("");
    setCustomIcon(null);
    setCustomColor(null);
    setShowIconSelector(false);
  };

  // Close overflow menu on outside pointerdown, Escape key, or scroll
  useEffect(() => {
    if (!openMenu) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (menuRef.current && target && menuRef.current.contains(target)) {
        return;
      }
      if (target?.closest("[data-category-menu-trigger='true']")) {
        return;
      }
      setOpenMenu(null);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };

    const handleScroll = () => {
      setOpenMenu(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    const scrollEl = scrollContainerRef.current;
    scrollEl?.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      scrollEl?.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, [openMenu]);

  // --- Toggle 3-Dot Overflow Menu ---
  const handleToggleMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    category: ExpenseCategory
  ) => {
    e.stopPropagation();
    if (openMenu && openMenu.category.id === category.id) {
      setOpenMenu(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 196;
    const menuHeight = 104;
    const viewportPadding = 12;

    const left = Math.min(
      Math.max(viewportPadding, rect.right - menuWidth),
      window.innerWidth - menuWidth - viewportPadding
    );
    const openUpward = rect.bottom + 4 + menuHeight > window.innerHeight - viewportPadding;
    const top = openUpward
      ? Math.max(viewportPadding, rect.top - menuHeight - 4)
      : rect.bottom + 4;

    setOpenMenu({ category, top, left });
  };

  // --- Start Editing Category ---
  const handleStartEdit = (category: ExpenseCategory) => {
    setOpenMenu(null);
    setEditingCategory(category);
    setEditName(category.name);
    setEditIcon(category.iconName);
    setEditColor(category.colorClass);
    setShowEditIconSelector(false);
  };

  // --- Request Delete Confirmation ---
  const handleRequestDelete = (category: ExpenseCategory) => {
    setOpenMenu(null);
    setCategoryToDelete(category);
  };

  // --- Save Edited Category ---
  const handleSaveEdit = () => {
    if (!editingCategory || !editName.trim()) return;

    const updated = isInventoryMode
      ? updateInventoryCategoryInStorage(editingCategory.id, {
          name: editName.trim(),
          iconName: editIcon,
          colorClass: editColor,
        })
      : isIncomeMode
      ? updateIncomeCategoryInStorage(editingCategory.id, {
          name: editName.trim(),
          iconName: editIcon,
          colorClass: editColor,
        })
      : updateCategoryInStorage(editingCategory.id, {
          name: editName.trim(),
          iconName: editIcon,
          colorClass: editColor,
        });

    notifyChanges(updated);
    setEditingCategory(null);
  };

  // --- Delete Category Handler ---
  const handleConfirmDelete = () => {
    if (!categoryToDelete) return;

    const updated = isInventoryMode
      ? deleteInventoryCategoryFromStorage(categoryToDelete.id)
      : isIncomeMode
      ? deleteIncomeCategoryFromStorage(categoryToDelete.id)
      : deleteCategoryFromStorage(categoryToDelete.id);
    notifyChanges(updated);
    setCategoryToDelete(null);
  };

  const backdropZ = elevated ? "z-[135]" : "z-[55]";
  const editModalZ = elevated ? "z-[145]" : "z-[65]";
  const menuZ = elevated ? "z-[150]" : "z-[75]";
  const confirmZ = elevated ? "z-[155]" : "z-[80]";

  const content = (
    <div className={`fixed inset-0 ${backdropZ} flex items-end sm:items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-sm sheet-backdrop-safe modal-backdrop-safe animate-in fade-in duration-200`}>
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col modal-panel-safe sm:max-h-[88dvh] border border-slate-200/80 dark:border-slate-800 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-2 duration-300 transition-colors"
        role="dialog"
        aria-modal="true"
      >
        {/* Top Header */}
        <div className="p-3.5 sm:p-5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 shadow-sm z-10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold shrink-0">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-slate-800 dark:text-white truncate">
                {t("categories.pickerTitle")}
              </h3>
              <p className="text-xs text-slate-400 dark:text-slate-400 truncate">
                {t("categories.activeCount", { count: categories.length })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer shrink-0"
              aria-label={t("common.close")}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search & Actions Bar */}
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-50/80 dark:bg-slate-800/80 border-b border-slate-100 dark:border-slate-800 flex flex-wrap min-[360px]:flex-nowrap items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t("categories.searchPlaceholder")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-w-0 pl-9 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-slate-400 text-slate-800 dark:text-white"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!isAddingNew && (
            <button
              type="button"
              onClick={() => {
                setIsAddingNew(true);
                setNewCategoryName("");
                setCustomIcon(null);
                setCustomColor(null);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-semibold transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t("categories.newCategoryBtn")}</span>
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div
          ref={scrollContainerRef}
          className="overflow-y-auto overflow-x-hidden min-w-0 min-h-0 p-3 sm:p-4 bg-slate-50/40 dark:bg-slate-950/40 space-y-4 flex-1"
        >
          {/* Prominent New Category Trigger Card */}
          {!isAddingNew && (
            <button
              type="button"
              onClick={() => {
                setIsAddingNew(true);
                setNewCategoryName(searchTerm.trim());
                setCustomIcon(null);
                setCustomColor(null);
              }}
              className="w-full p-3 sm:p-3.5 rounded-2xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50 transition-colors flex items-center justify-between gap-2.5 sm:gap-3 text-left cursor-pointer min-w-0"
            >
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Plus className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-bold text-indigo-900 dark:text-indigo-200 block break-words">
                    {t("categories.newCategoryBtn")}
                  </span>
                  <span className="text-xs text-indigo-700/80 dark:text-indigo-300/80 block break-words">
                    {t("categories.newDesc")}
                  </span>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 shrink-0">
                {t("categories.createBtnShort")}
              </span>
            </button>
          )}

          {/* Add New Category Panel */}
          {isAddingNew && (
            <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border-2 border-indigo-200 dark:border-indigo-800 animate-in fade-in slide-in-from-top-3 relative space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-white">
                      {t("categories.newCategoryBtn")}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t("categories.aiAutoHint")}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAddingNew(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Name Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {t("categories.nameLabel")}
                </label>
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder={t("categories.namePlaceholder")}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400"
                  autoFocus
                  onKeyDown={(e) => e.key === "Enter" && handleCreateNew()}
                />
                {duplicateCategoryMatch && (
                  <div className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                    <span className="min-w-0 flex-1 break-words">
                      {t("categories.duplicateExists", {
                        name: getCategoryDisplayName(duplicateCategoryMatch),
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingNew(false);
                        onSelect(duplicateCategoryMatch);
                      }}
                      className="px-2.5 py-1 bg-amber-600 text-white rounded-lg font-semibold hover:bg-amber-700 shrink-0 cursor-pointer"
                    >
                      {t("categories.pickDuplicate")}
                    </button>
                  </div>
                )}
              </div>

              {/* Live AI Icon & Color Preview Box */}
              <div className="p-3 bg-gradient-to-r from-indigo-50/70 via-purple-50/60 to-pink-50/50 dark:from-indigo-950/40 dark:via-purple-950/30 dark:to-pink-950/20 rounded-xl border border-indigo-100 dark:border-indigo-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm transition-transform shrink-0 ${getCategoryBadgeClasses(activeNewColor)}`}
                  >
                    {AVAILABLE_ICONS_MAP[activeNewIcon] ? (
                      React.createElement(AVAILABLE_ICONS_MAP[activeNewIcon], {
                        className: "w-6 h-6 text-current",
                      })
                    ) : (
                      <Sparkles className="w-6 h-6 text-current" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 break-words">
                        {newCategoryName.trim() || t("categories.exampleCategory")}
                      </span>
                      {!customIcon && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-indigo-100/80 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800 max-w-full">
                          <Sparkles className="w-2.5 h-2.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate">{t("categories.aiIconBadge", { icon: activeNewIcon })}</span>
                        </span>
                      )}
                      {customIcon && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                          <Check className="w-2.5 h-2.5 shrink-0" />
                          <span>{t("categories.manualPickedBadge")}</span>
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 break-words">
                      {t("categories.iconReportNote")}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowIconSelector((prev) => !prev)}
                    className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 rounded-lg text-xs font-semibold shadow-sm transition-colors"
                  >
                    {showIconSelector
                      ? t("categories.hideIcons")
                      : t("categories.changeIcon")}
                  </button>
                  {(customIcon || customColor) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomIcon(null);
                        setCustomColor(null);
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-800 rounded-lg transition-colors"
                      title={t("categories.resetAiHint")}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Icon & Color Selector Palette */}
              {showIconSelector && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 animate-in fade-in duration-200">
                  {/* Color Selector */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                      {t("categories.colorSelectLabel")}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_OPTIONS.map((col) => {
                        const isSelected = activeNewColor === col.colorClass;
                        return (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => setCustomColor(col.colorClass)}
                            className={`w-6 h-6 rounded-full ${col.previewBg} flex items-center justify-center transition-all ${
                              isSelected
                                ? "ring-2 ring-offset-2 dark:ring-offset-slate-800 ring-indigo-600 dark:ring-indigo-400 scale-110 shadow-sm"
                                : "hover:scale-105 opacity-85 hover:opacity-100"
                            }`}
                            title={translateColorLabel(col.id, language)}
                          >
                            {isSelected && <Check className="w-3 h-3 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Icon Selector Grid */}
                  <div>
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                      <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider min-w-0">
                        {t("categories.iconSelectLabel", { count: availableIconKeys.length })}
                      </label>
                      <input
                        type="text"
                        placeholder={t("categories.searchIconPlaceholder")}
                        value={iconSearchTerm}
                        onChange={(e) => setIconSearchTerm(e.target.value)}
                        className="px-2 py-0.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white rounded-md w-24 sm:w-28 min-w-0 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="grid grid-cols-7 sm:grid-cols-9 gap-1 sm:gap-1.5 max-h-36 overflow-y-auto overflow-x-hidden p-1 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                      {availableIconKeys.map((iconKey) => {
                        const IconComp = AVAILABLE_ICONS_MAP[iconKey];
                        const isSelected = activeNewIcon === iconKey;
                        return (
                          <button
                            key={iconKey}
                            type="button"
                            onClick={() => setCustomIcon(iconKey)}
                            className={`p-2 rounded-lg flex items-center justify-center transition-all ${
                              isSelected
                                ? "bg-indigo-600 text-white shadow-sm scale-105"
                                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                            title={iconKey}
                          >
                            <IconComp className="w-4 h-4" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddingNew(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={handleCreateNew}
                  disabled={!newCategoryName.trim() || Boolean(duplicateCategoryMatch)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  {t("categories.saveCategory")}
                </button>
              </div>
            </div>
          )}

          {/* Custom Categories Section */}
          {customCategories.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  {t("categories.customSection")} ({customCategories.length})
                </h4>
              </div>
              <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 gap-2.5">
                {customCategories.map((category) => {
                  const IconComp = AVAILABLE_ICONS_MAP[category.iconName] || AVAILABLE_ICONS_MAP.Tag;
                  const isMenuOpen = openMenu?.category.id === category.id;

                  return (
                    <div
                      key={category.id}
                      className={`
                        group relative bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 rounded-2xl flex flex-col
                        border shadow-sm hover:shadow-md transition-all select-none overflow-hidden
                        ${
                          isMenuOpen
                            ? "border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-500/20"
                            : "border-indigo-200/80 dark:border-indigo-800/70 hover:border-indigo-400 dark:hover:border-indigo-500"
                        }
                      `}
                    >
                      <div className="flex items-start justify-between w-full">
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-hidden="true"
                          onClick={() => {
                            setOpenMenu(null);
                            onSelect(category);
                          }}
                          className="flex-1 pt-3 pl-3 pb-1 flex items-center justify-start cursor-pointer focus:outline-none"
                        >
                          <div
                            className={`
                              w-11 h-11 rounded-2xl flex items-center justify-center shadow-xs
                              ${getCategoryBadgeClasses(category.colorClass)}
                              group-hover:scale-105 transition-transform duration-200
                            `}
                          >
                            <IconComp className="w-5 h-5" />
                          </div>
                        </button>

                        <button
                          type="button"
                          data-category-menu-trigger="true"
                          onClick={(e) => handleToggleMenu(e, category)}
                          className={`
                            w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-bl-xl transition-colors cursor-pointer
                            focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500
                            ${
                              isMenuOpen
                                ? "bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-300"
                                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/80"
                            }
                          `}
                          title={t("categories.actionsTooltip")}
                          aria-label={t("categories.optionsAria", { name: category.name })}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onSelect(category);
                        }}
                        aria-label={t("categories.selectAria", { name: category.name })}
                        className="w-full flex-1 px-3 pb-3 pt-1.5 flex flex-col items-start justify-start gap-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 active:scale-[0.98] transition-transform"
                      >
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug line-clamp-2 break-words w-full">
                          {category.name}
                        </span>
                        <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-300 uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/80 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                          {t("categories.customBadge")}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Predefined Categories Section */}
          {predefinedCategories.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {t("categories.defaultSection")} ({predefinedCategories.length})
                </h4>
              </div>
              <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 gap-2.5">
                {predefinedCategories.map((category) => {
                  const IconComp = AVAILABLE_ICONS_MAP[category.iconName] || AVAILABLE_ICONS_MAP.Tag;
                  const isMenuOpen = openMenu?.category.id === category.id;
                  const displayName = translateCategoryName(category.name, language);

                  return (
                    <div
                      key={category.id}
                      className={`
                        group relative bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 rounded-2xl flex flex-col
                        border shadow-sm hover:shadow-md transition-all select-none overflow-hidden
                        ${
                          isMenuOpen
                            ? "border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-500/20"
                            : "border-slate-200/90 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500"
                        }
                      `}
                    >
                      <div className="flex items-start justify-between w-full">
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-hidden="true"
                          onClick={() => {
                            setOpenMenu(null);
                            onSelect(category);
                          }}
                          className="flex-1 pt-3 pl-3 pb-1 flex items-center justify-start cursor-pointer focus:outline-none"
                        >
                          <div
                            className={`
                              w-11 h-11 rounded-2xl flex items-center justify-center shadow-xs
                              ${getCategoryBadgeClasses(category.colorClass)}
                              group-hover:scale-105 transition-transform duration-200
                            `}
                          >
                            <IconComp className="w-5 h-5" />
                          </div>
                        </button>

                        <button
                          type="button"
                          data-category-menu-trigger="true"
                          onClick={(e) => handleToggleMenu(e, category)}
                          className={`
                            w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-bl-xl transition-colors cursor-pointer
                            focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500
                            ${
                              isMenuOpen
                                ? "bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-300"
                                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/80"
                            }
                          `}
                          title={t("categories.actionsTooltip")}
                          aria-label={t("categories.optionsAria", { name: displayName })}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onSelect(category);
                        }}
                        aria-label={t("categories.selectAria", { name: displayName })}
                        className="w-full flex-1 px-3 pb-3 pt-1.5 flex flex-col items-start justify-start gap-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 active:scale-[0.98] transition-transform"
                      >
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug line-clamp-2 break-words w-full">
                          {displayName}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {filteredCategories.length === 0 && !isAddingNew && (
            <div className="text-center py-12 bg-white dark:bg-slate-800/80 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <Search className="w-10 h-10 mx-auto mb-2 opacity-40 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {t("categories.noSearchMatches", { query: searchTerm })}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t("categories.noSearchSub")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setNewCategoryName(searchTerm);
                  setIsAddingNew(true);
                  setSearchTerm("");
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-semibold hover:bg-indigo-700 transition-colors shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                {t("categories.createEmptyCta", { query: searchTerm })}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-4 shrink-0">
          <span>{t("categories.clickToSelectHint")}</span>
          <span className="hidden sm:inline">{t("categories.autoSaveHint")}</span>
        </div>
      </div>

      {/* --- Edit Category Modal --- */}
      {editingCategory && (
        <div className={`fixed inset-0 ${editModalZ} flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-xs modal-backdrop-safe animate-in fade-in duration-150`}>
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col modal-panel-safe animate-in zoom-in-95 duration-200 transition-colors">
            <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Pencil className="w-4 h-4" />
                </div>
                <h4 className="font-bold text-slate-800 dark:text-white text-sm truncate">
                  {t("categories.editTitle")}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                aria-label={t("common.close")}
                className="min-h-[40px] min-w-[40px] shrink-0 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
              {/* Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {t("categories.nameLabel")}
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              {/* Preview & Icon Toggle */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-xs shrink-0 ${getCategoryBadgeClasses(editColor)}`}
                  >
                    {AVAILABLE_ICONS_MAP[editIcon] ? (
                      React.createElement(AVAILABLE_ICONS_MAP[editIcon], {
                        className: "w-6 h-6 text-current",
                      })
                    ) : (
                      <Sparkles className="w-6 h-6 text-current" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-slate-800 dark:text-white block truncate">
                      {editName || t("categories.sampleName")}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                      {t("categories.iconPrefix", { icon: editIcon })}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEditIconSelector((prev) => !prev)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
                >
                  {showEditIconSelector
                    ? t("categories.hideIcons")
                    : t("categories.changeIconColor")}
                </button>
              </div>

              {/* Edit Icon & Color Selector Palette */}
              {showEditIconSelector && (
                <div className="p-3 bg-slate-100/70 dark:bg-slate-800/90 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 max-h-52 overflow-y-auto overflow-x-hidden">
                  {/* Colors */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                      {t("categories.colorLabel")}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_OPTIONS.map((col) => {
                        const isSelected = editColor === col.colorClass;
                        return (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => setEditColor(col.colorClass)}
                            title={translateColorLabel(col.id, language)}
                            className={`w-5 h-5 rounded-full ${col.previewBg} flex items-center justify-center transition-all ${
                              isSelected ? "ring-2 ring-offset-2 ring-indigo-600 scale-110" : "opacity-80"
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Icons */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                      {t("categories.iconLabel")}
                    </label>
                    <div className="grid grid-cols-7 gap-1.5 max-h-28 overflow-y-auto overflow-x-hidden p-1 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                      {Object.keys(AVAILABLE_ICONS_MAP).map((iconKey) => {
                        const IconComp = AVAILABLE_ICONS_MAP[iconKey];
                        const isSelected = editIcon === iconKey;
                        return (
                          <button
                            key={iconKey}
                            type="button"
                            onClick={() => setEditIcon(iconKey)}
                            className={`p-1.5 rounded-md flex items-center justify-center transition-all ${
                              isSelected
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                            title={iconKey}
                          >
                            <IconComp className="w-4 h-4" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="px-4 sm:px-5 py-3 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={!editName.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50 transition-all shadow-sm active:scale-95 cursor-pointer"
              >
                {t("common.saveChanges")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- Unified 3-Dot Overflow Action Menu --- */}
      {openMenu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("categories.actionsFor", {
            name: getCategoryDisplayName(openMenu.category),
          })}
          style={{ top: openMenu.top, left: openMenu.left }}
          className={`fixed ${menuZ} w-48 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 animate-in fade-in zoom-in-95 duration-150`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => handleStartEdit(openMenu.category)}
            className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-indigo-950/70 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>{t("common.edit")}</span>
          </button>
          <div className="my-1 border-t border-slate-100 dark:border-slate-700/80" />
          <button
            type="button"
            role="menuitem"
            onClick={() => handleRequestDelete(openMenu.category)}
            className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>{t("common.delete")}</span>
          </button>
        </div>
      )}

      {/* --- Delete Confirmation Modal --- */}
      <ConfirmDeleteDialog
        isOpen={Boolean(categoryToDelete)}
        onCancel={() => setCategoryToDelete(null)}
        onConfirm={handleConfirmDelete}
        title={t("categories.deleteConfirmTitle")}
        zIndexClass={confirmZ}
        detailLabel={
          categoryToDelete
            ? `${t("categories.deleteDetailPrefix")} ${getCategoryDisplayName(
                categoryToDelete
              )}`
            : undefined
        }
      />
    </div>
  );

  if (elevated && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
};
