export type AppFeatureCategoryId =
  | "planning"
  | "ai"
  | "inventory"
  | "sync"
  | "alerts";

export type AppFeatureIconId =
  | "wallet"
  | "target"
  | "piggyBank"
  | "shieldAlert"
  | "calendar"
  | "barChart"
  | "scanLine"
  | "messageSquare"
  | "sparkles"
  | "fileBarChart"
  | "package"
  | "lineChart"
  | "packagePlus"
  | "checkSquare"
  | "hardDrive"
  | "arrowUpDown"
  | "cloud"
  | "smartphone"
  | "bell";

export interface AppFeatureDefinition {
  id: string;
  category: AppFeatureCategoryId;
  icon: AppFeatureIconId;
  titleKey: string;
  descriptionKey: string;
}

/**
 * Centralized registry of implemented user-facing capabilities displayed in About the App.
 * To introduce a new feature in the future, add an entry here and add matching i18n keys.
 */
export const APP_FEATURES_CONFIG: readonly AppFeatureDefinition[] = [
  {
    id: "incomeExpenses",
    category: "planning",
    icon: "wallet",
    titleKey: "brand.featuresList.items.incomeExpenses.title",
    descriptionKey: "brand.featuresList.items.incomeExpenses.description",
  },
  {
    id: "budgets",
    category: "planning",
    icon: "target",
    titleKey: "brand.featuresList.items.budgets.title",
    descriptionKey: "brand.featuresList.items.budgets.description",
  },
  {
    id: "savingsGoals",
    category: "planning",
    icon: "piggyBank",
    titleKey: "brand.featuresList.items.savingsGoals.title",
    descriptionKey: "brand.featuresList.items.savingsGoals.description",
  },
  {
    id: "emergencyFund",
    category: "planning",
    icon: "shieldAlert",
    titleKey: "brand.featuresList.items.emergencyFund.title",
    descriptionKey: "brand.featuresList.items.emergencyFund.description",
  },
  {
    id: "financialCalendar",
    category: "planning",
    icon: "calendar",
    titleKey: "brand.featuresList.items.financialCalendar.title",
    descriptionKey: "brand.featuresList.items.financialCalendar.description",
  },
  {
    id: "reportsStatistics",
    category: "planning",
    icon: "barChart",
    titleKey: "brand.featuresList.items.reportsStatistics.title",
    descriptionKey: "brand.featuresList.items.reportsStatistics.description",
  },
  {
    id: "receiptOcr",
    category: "ai",
    icon: "scanLine",
    titleKey: "brand.featuresList.items.receiptOcr.title",
    descriptionKey: "brand.featuresList.items.receiptOcr.description",
  },
  {
    id: "aiChat",
    category: "ai",
    icon: "messageSquare",
    titleKey: "brand.featuresList.items.aiChat.title",
    descriptionKey: "brand.featuresList.items.aiChat.description",
  },
  {
    id: "aiAnalysis",
    category: "ai",
    icon: "sparkles",
    titleKey: "brand.featuresList.items.aiAnalysis.title",
    descriptionKey: "brand.featuresList.items.aiAnalysis.description",
  },
  {
    id: "monthlyAiReview",
    category: "ai",
    icon: "fileBarChart",
    titleKey: "brand.featuresList.items.monthlyAiReview.title",
    descriptionKey: "brand.featuresList.items.monthlyAiReview.description",
  },
  {
    id: "homeInventory",
    category: "inventory",
    icon: "package",
    titleKey: "brand.featuresList.items.homeInventory.title",
    descriptionKey: "brand.featuresList.items.homeInventory.description",
  },
  {
    id: "inventoryAnalytics",
    category: "inventory",
    icon: "lineChart",
    titleKey: "brand.featuresList.items.inventoryAnalytics.title",
    descriptionKey: "brand.featuresList.items.inventoryAnalytics.description",
  },
  {
    id: "addInventoryFromExpenses",
    category: "inventory",
    icon: "packagePlus",
    titleKey: "brand.featuresList.items.addInventoryFromExpenses.title",
    descriptionKey: "brand.featuresList.items.addInventoryFromExpenses.description",
  },
  {
    id: "shoppingChecklist",
    category: "inventory",
    icon: "checkSquare",
    titleKey: "brand.featuresList.items.shoppingChecklist.title",
    descriptionKey: "brand.featuresList.items.shoppingChecklist.description",
  },
  {
    id: "googleDriveBackup",
    category: "sync",
    icon: "hardDrive",
    titleKey: "brand.featuresList.items.googleDriveBackup.title",
    descriptionKey: "brand.featuresList.items.googleDriveBackup.description",
  },
  {
    id: "dataImportExport",
    category: "sync",
    icon: "arrowUpDown",
    titleKey: "brand.featuresList.items.dataImportExport.title",
    descriptionKey: "brand.featuresList.items.dataImportExport.description",
  },
  {
    id: "supabaseCloudSync",
    category: "sync",
    icon: "cloud",
    titleKey: "brand.featuresList.items.supabaseCloudSync.title",
    descriptionKey: "brand.featuresList.items.supabaseCloudSync.description",
  },
  {
    id: "multiDeviceAccess",
    category: "sync",
    icon: "smartphone",
    titleKey: "brand.featuresList.items.multiDeviceAccess.title",
    descriptionKey: "brand.featuresList.items.multiDeviceAccess.description",
  },
  {
    id: "notifications",
    category: "alerts",
    icon: "bell",
    titleKey: "brand.featuresList.items.notifications.title",
    descriptionKey: "brand.featuresList.items.notifications.description",
  },
];
