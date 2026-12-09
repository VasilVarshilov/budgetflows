import { sql } from "drizzle-orm";
import { integer, jsonb, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const userSubscriptions = pgTable("user_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  user_id: varchar("user_id").notNull().unique(),
  user_plan: text("user_plan").notNull().default("TRIAL"),
  ocr_used: integer("ocr_used").notNull().default(0),
  ai_requests_used: integer("ai_requests_used").notNull().default(0),
  usage_reset_date: timestamp("usage_reset_date", { withTimezone: true }).notNull(),
  trial_start_date: timestamp("trial_start_date", { withTimezone: true }).notNull(),
  trial_end_date: timestamp("trial_end_date", { withTimezone: true }).notNull(),
  billing_provider: text("billing_provider").notNull().default("none"),
  billing_customer_id: text("billing_customer_id"),
  billing_subscription_id: text("billing_subscription_id"),
  billing_product_id: text("billing_product_id"),
  updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const monthlyUsageAnalytics = pgTable(
  "monthly_usage_analytics",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    user_id: varchar("user_id").notNull(),
    month: varchar("month", { length: 7 }).notNull(),
    total_ocr_usage: integer("total_ocr_usage").notNull().default(0),
    total_ai_requests: integer("total_ai_requests").notNull().default(0),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("monthly_usage_analytics_user_month_idx").on(table.user_id, table.month),
  ]
);

export const featureUsageLogs = pgTable("feature_usage_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  user_id: varchar("user_id").notNull(),
  feature_name: text("feature_name").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  metadata: jsonb("metadata"),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type UserSubscriptionRow = typeof userSubscriptions.$inferSelect;
export type MonthlyUsageAnalyticsRow = typeof monthlyUsageAnalytics.$inferSelect;
export type FeatureUsageLogRow = typeof featureUsageLogs.$inferSelect;

