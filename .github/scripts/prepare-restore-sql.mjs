#!/usr/bin/env node
/**
 * Restore helper for `.github/workflows/supabase-restore-test.yml`.
 *
 * Subcommands:
 *   prepare-roles <input-roles.sql> <existing-roles-list.txt> <output-roles.sql>
 *     Makes CREATE ROLE safe for pre-existing local Supabase roles without
 *     disabling ON_ERROR_STOP=1, and preserves pre-initialized Supabase
 *     container system roles (`supabase_admin`, `postgres`, `anon`, etc.)
 *     while keeping all custom roles and grants strictly enforced.
 *
 *   sanitize-error <phase> <stderr-file>
 *     Emits exact PostgreSQL technical error lines (ERROR/FATAL/DETAIL/HINT/LINE)
 *     while scrubbing emails, password hashes, URIs, and COPY/INSERT row payloads.
 */

import fs from "node:fs";

const SUPABASE_SYSTEM_ROLES = new Set([
  "postgres",
  "supabase_admin",
  "supabase_auth_admin",
  "supabase_storage_admin",
  "supabase_realtime_admin",
  "supabase_read_only_user",
  "supabase_replication_admin",
  "supabase_etl_admin",
  "supabase_functions_admin",
  "authenticator",
  "anon",
  "authenticated",
  "service_role",
  "pgbouncer",
  "dashboard_user",
  "cli_login_postgres",
  "pgsodium_keyholder",
  "pgsodium_keyiduser",
  "pgsodium_keymaker",
]);

function unquoteIdentifier(raw) {
  const trimmed = String(raw || "").trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed;
}

function escapeSqlLiteral(val) {
  return String(val).replace(/'/g, "''");
}

function quoteIdent(ident) {
  return `"${String(ident).replace(/"/g, '""')}"`;
}

function prepareRolesSql(inputPath, existingRolesPath, outputPath) {
  const rolesSql = fs.readFileSync(inputPath, "utf8");
  const existingRolesRaw = fs.readFileSync(existingRolesPath, "utf8");
  const existingRoles = new Set(
    existingRolesRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  );

  const lines = rolesSql.split(/\r?\n/);
  const outLines = [];

  for (const line of lines) {
    const createMatch = line.match(/^\s*CREATE\s+ROLE\s+("(?:[^"]|"")+"|[A-Za-z0-9_$-]+)\s*;\s*$/i);
    if (createMatch) {
      const roleName = unquoteIdentifier(createMatch[1]);
      if (existingRoles.has(roleName)) {
        outLines.push(
          `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = '${escapeSqlLiteral(roleName)}') THEN CREATE ROLE ${quoteIdent(roleName)}; END IF; END $$;`
        );
        continue;
      }
    }

    const alterMatch = line.match(/^\s*ALTER\s+ROLE\s+("(?:[^"]|"")+"|[A-Za-z0-9_$-]+)\b/i);
    if (alterMatch) {
      const roleName = unquoteIdentifier(alterMatch[1]);
      if (
        existingRoles.has(roleName) &&
        (SUPABASE_SYSTEM_ROLES.has(roleName) || roleName.startsWith("pg_"))
      ) {
        outLines.push(`-- [restore-test] Preserved built-in local role definition for ${quoteIdent(roleName)}`);
        continue;
      }
    }

    outLines.push(line);
  }

  fs.writeFileSync(outputPath, outLines.join("\n"), { mode: 0o600 });
}

function scrubSensitiveText(text, phase) {
  let cleaned = String(text || "");
  // Scrub database URLs and credentials
  cleaned = cleaned.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "postgresql://[REDACTED]");
  // Scrub SCRAM/MD5 password hashes
  cleaned = cleaned.replace(/SCRAM-SHA-256\$[^\s'"]+/gi, "[REDACTED_HASH]");
  cleaned = cleaned.replace(/\bmd5[a-f0-9]{32}\b/gi, "[REDACTED_HASH]");
  // Scrub email addresses
  cleaned = cleaned.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
  // Scrub COPY row data from psql CONTEXT lines
  cleaned = cleaned.replace(/(CONTEXT:\s*COPY\s+[^\n,]+,\s*line\s+\d+):.*$/gim, "$1: [REDACTED_ROW_DATA]");

  if (phase === "data") {
    // Strip any literal tuple payloads from data restore errors
    cleaned = cleaned.replace(/Key\s+\([^)]+\)=\([^)]*\)/gi, "Key ([REDACTED])=([REDACTED])");
    cleaned = cleaned.replace(/VALUES\s*\([^)]*\)/gi, "VALUES ([REDACTED])");
  }
  return cleaned;
}

function sanitizeError(phase, stderrPath) {
  if (!fs.existsSync(stderrPath)) {
    console.error(`[restore-test:${phase}] Restore command failed with no stderr output.`);
    return;
  }
  const raw = fs.readFileSync(stderrPath, "utf8");
  const importantLines = raw
    .split(/\r?\n/)
    .filter((line) => /^\s*(psql:|ERROR:|FATAL:|PANIC:|DETAIL:|HINT:|CONTEXT:|LINE\s+\d+:)/i.test(line))
    .slice(0, 25);

  const selected = importantLines.length > 0 ? importantLines.join("\n") : raw.split(/\r?\n/).slice(0, 15).join("\n");
  const safe = scrubSensitiveText(selected, phase).trim();
  console.error(safe || `[restore-test:${phase}] SQL execution failed.`);
}

const [, , cmd, ...args] = process.argv;
if (cmd === "prepare-roles" && args.length === 3) {
  prepareRolesSql(args[0], args[1], args[2]);
} else if (cmd === "sanitize-error" && args.length === 2) {
  sanitizeError(args[0], args[1]);
} else {
  console.error("Usage: prepare-restore-sql.mjs <prepare-roles|sanitize-error> ...");
  process.exit(1);
}
