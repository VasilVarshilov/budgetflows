# Security Summary

During the production-readiness implementation for Budget Force 365, the following security and privacy controls were established and verified:

1. **Trusted Server-Side Account Deletion**:
   - Client requests to delete an account are handled exclusively by the authenticated Supabase Edge Function (`supabase/functions/delete-account/index.ts`), never by client-side deletes or user-invokable SQL.
   - The Edge Function enforces strict origin allowlisting, validates the caller's Supabase session JWT (`adminClient.auth.getUser(accessToken)`), requires explicit acknowledgement plus uppercase `"DELETE"` confirmation, and blocks self-deletion of protected administrator accounts (`role === "ADMIN"` or `vasil.varshilov13@gmail.com`) with HTTP `403 ADMIN_ACCOUNT_PROTECTED`.
   - Recent identity reauthentication is verified server-side prior to erasure: email/password accounts must verify their current password via `signInWithPassword`, while Google OAuth accounts must hold a sign-in timestamp / token issued within the last 10 minutes (`600` seconds).
   - Data erasure runs atomically through `public.service_delete_user_account_data(uuid, text)` (`supabase/migrations/013_legal_terms_and_account_deletion.sql`), which rejects any caller lacking `auth.role() = 'service_role'`, revokes all execute permissions from `PUBLIC`, `anon`, and `authenticated`, erases all user-owned database rows, anonymizes personal fields in `admin_audit_logs`, records a non-personal SHA-256 hash tombstone in `public.account_deletion_logs`, and precedes Storage cleanup and `auth.admin.deleteUser(uid)`.
2. **Enforced Terms & Privacy Consent Capture**:
   - The email registration flow in `AuthModal.tsx` starts with an unchecked consent checkbox and blocks account creation until the user explicitly accepts the Terms of Service and acknowledges the Privacy Policy.
   - `terms_version` (`"2026-04-01"`) and `terms_accepted_at` are persisted to `public.profiles` via `accept_current_user_terms` / profile hydration and server ensure-profile fallback.
3. **Privacy-Preserving Telemetry & External Backup Transparency**:
   - No third-party ad networks or behavioral trackers (Google Analytics, Meta Pixel, Mixpanel) exist in the application, and the Privacy Policy explicitly disavows them while documenting all actual subprocessors (GitHub Pages, Supabase, Cloudflare Worker `budgetflows`, Google Gemini OCR, optional Google Drive `appDataFolder`).
   - Account deletion UI explicitly warns that personal backups inside Google Drive `appDataFolder` remain under user control and are not automatically removed.
4. **CI & Dependency Hardening**:
   - Pinned `supabase/setup-cli@v1` in `.github/workflows/supabase-backup.yml` to `"3.6.0"` instead of `latest`.
   - Added `.github/dependabot.yml` for weekly dependency monitoring across `/`, `/cloudflare-worker`, and `.github/workflows`.
   - Applied safe non-breaking security updates (`npm audit fix`) clearing all Cloudflare Worker advisories (`0` remaining) and resolving fixable production dependency advisories without introducing breaking upgrades.

## PoC Verification

- **Production Readiness Automated Suite (`npx tsx script/verify-production-readiness.ts`)**: Verifies 7-language Privacy Policy (12 sections) and Terms of Service (19 sections) completeness, `[PLACEHOLDER: ...]` tags, subprocessor disclosures, Google Drive `appDataFolder` notes, explicit tracker disavowals, 7-language i18n leaf-key parity, default-unchecked signup consent, Migration `013` privilege boundaries, Edge Function execution order (`DB RPC -> Storage -> Auth deleteUser`), recent reauthentication guards, UI component wiring, CI version pinning, Dependabot configuration, and preserved Cloudflare Worker name `budgetflows`.
- **Worker Security Suite (`npx tsx script/verify-worker-security.ts`)**: Re-verified all existing Cloudflare Worker security guarantees remain intact.
- **Typecheck & Production Builds**: Verified `npm --prefix cloudflare-worker run typecheck`, `npm --prefix cloudflare-worker run build` (dry-run output cleaned afterward), root `npm run build`, and project TypeScript compilation (`tsc --noEmit`).
