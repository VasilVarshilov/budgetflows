# Legitimate Interests Assessment (LIA) — OCR Anti-Abuse Ledger

**Status:** `Controller Approved (Pending Production Activation & pg_cron Verification)`  
**Activation State:** NOT active (prepared SQL migrations `021`–`025` have NOT been executed; `pg_cron` is NOT enabled; no enforcement or automated cleanup is running).  
**Production Backup Status:** Production backup completed; restore verification completed.  
**Approval Date:** `2026-12-23` (explicitly approved by Data Controller Vasil Varshilov for a controlled production rollout, subject to remaining operational gates).  
**Legal Certification Notice:** This is an internal Controller-approved working assessment, **not** legal advice, external legal counsel sign-off, regulatory approval, or GDPR certification.

---

## A. Processing Overview

Budget Force 365 operates under a Free Community model in which users earn **1 OCR receipt-scan credit per UTC calendar day**, accumulating up to the number of calendar days in the current UTC month with no carryover between months. Service-wide daily and monthly capacity caps also protect shared third-party AI processing resources.

The planned OCR Anti-Abuse Ledger is designed to prevent users from resetting already-consumed monthly OCR credits by deleting their account and re-registering with the same email address during the same UTC calendar month.

**Scope of what this mechanism does and does NOT do:**
- Preserves only the monthly OCR credit consumption counter and original eligible earning day for the active UTC calendar month.
- Temporarily binds an in-flight OCR request identifier to that pseudonymized identifier so legitimate server-verified failed scans can be refunded safely (including if the user changes their email address between consumption and refund).
- Does **NOT** permanently ban users.
- Does **NOT** block or delay account deletion.
- Does **NOT** modify financial data, home inventory data, or Google Drive backups.
- Does **NOT** store plaintext email addresses, user names, receipt images, receipt contents, financial transactions, IP addresses, or device fingerprints.

**Important Legal Classification:** Identifiers generated via keyed HMAC-SHA256 from normalized email addresses are **pseudonymized personal data** under GDPR Art. 4(5) — **not** anonymous data — as long as the secret key exists and the identifier can be linked to an account holder.

**Prepared Data Categories (Verified Against Prepared Migrations `021`–`024`):**
- **Monthly anti-abuse ledger (`ocr_identity_credit_ledger`):** HMAC-SHA256 pseudonymous identifier, key version reference, UTC accounting month (`YYYY-MM`), original eligible earning day within that month, monthly consumed OCR count, retention expiration timestamp, and internal update timestamp.
- **Request-to-identity refund binding (`ocr_ledger_request_bindings`):** User ID, unique request identifier, HMAC-SHA256 pseudonymous identifier, key version reference, UTC accounting month, retention expiration timestamp, and creation timestamp. **Lifecycle:** Created when applicable OCR credits are consumed; deleted **immediately** upon a successful failure refund; **not necessarily removed immediately after a successful OCR scan**. Any remaining non-refunded bindings expire at end of UTC month + 24 hours (`expires_at`) and are physically deleted by the scheduled cleanup job once enabled. No plaintext email address or receipt content is stored in bindings.
- **Key management configuration (`ocr_anti_abuse_config`):** Key version, status (`active`, `retiring`, `retired`), creation timestamp, scheduled retirement timestamp, and secret key reference (shredded when a key is finalized as retired). Separate from account deletion audit keys.

---

## B. Controller Identification

- **Data Controller:** Vasil Varshilov (natural person)
- **Location:** Plovdiv, Bulgaria, European Union
- **Privacy Contact:** `vasil.varshilov@yahoo.com`
- **Data Protection Officer (DPO):** Not applicable (no statutory DPO appointed)
- **Supervisory Authority (Bulgaria):** Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), `https://cpdp.bg/`, `kzld@cpdp.bg`, 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria.

---

## C. Legitimate Interest Pursued

Under GDPR Article 6(1)(f), the planned processing pursues the following legitimate interests of the Data Controller and the wider user community:

1. **Protecting shared service capacity:** Free Community OCR quotas rely on shared daily and monthly global safety caps. Repeated delete/re-register resets allow a single user to exhaust capacity intended for all users.
2. **Preventing quota abuse:** Preserves the integrity of the accumulating daily UTC credit model so accounts cannot bypass consumed limits.
3. **Maintaining fair access:** Ensures legitimate users are not denied receipt scanning because shared capacity was unfairly depleted.
4. **Controlling operational costs:** Receipt OCR invokes resource-intensive external AI processing (Google Gemini API). Preventing unbounded free resets keeps the free service financially sustainable without introducing mandatory payments or paywalls.

---

## D. Necessity Assessment

To avoid conflating engineering feasibility with statutory compliance, this assessment separates **technical necessity** from **GDPR legal necessity**:

- **(A) Technical Necessity:** Per-account usage tables (`community_ocr_daily_usage`, `community_ocr_monthly_usage`, `feature_usage_logs`) are deleted during normal account deletion. Re-registering with the same email address creates a new account UUID with zero prior per-account usage history, immediately resetting personal monthly OCR credits. While service-wide (global) daily and monthly caps restrict total aggregate consumption across the entire platform, they cannot prevent repeated per-account resets or stop a single user from repeatedly depleting shared capacity.
- **(B) GDPR Legal Necessity:** Under GDPR Art. 6(1)(f), processing must be *necessary* for the stated legitimate interest and not achievable through less intrusive, equally effective means. The proposed processing is considered a proportionate technical measure to prevent repeated same-email monthly OCR credit resets across account deletion and re-registration, strictly limited to a short-lived keyed pseudonymized identifier, monthly consumption counter, eligible earning day, and temporary refund binding. The Data Controller has approved this necessity determination for controlled rollout on `2026-12-23`; however, external legal counsel review has **not** been performed, and the assessment does not constitute legal certification.

No broader usage history, behavioral profiling, cross-month tracking, or permanent retention is considered necessary.

---

## E. Alternatives Considered

| Alternative | Evaluation |
|---|---|
| **Global daily/monthly caps only (no per-identity continuity)** | Does not prevent a single abusive user from consuming the entire shared quota, harming all other free users. |
| **Per-IP or device fingerprinting** | More intrusive, less accurate (shared NAT/VPNs penalize innocent users), and fails when users switch networks or clear browser storage. |
| **Blocking or delaying account deletion** | Unacceptable interference with GDPR Art. 17 erasure rights and user autonomy. |
| **Storing plaintext emails after deletion** | Unnecessarily intrusive and violates data minimization (Art. 5(1)(c)). |
| **Permanent retention / permanent bans** | Disproportionate to a monthly resetting quota. |
| **Requiring payment / paid plans** | Conflicts with the Free Community model and would restrict access for all users. |
| **Short-lived pseudonymized monthly ledger (selected design)** | Least intrusive technical option that preserves monthly quota fairness while keeping deletion unobstructed and data minimized. |

---

## F. Balancing Test

- **Controller / Community Benefit:** High practical value for sustainability of a free, ad-free personal finance application funded personally by an independent developer. Protects fair access for all honest users and limits unplanned third-party AI API costs.
- **Impact on Data Subjects:** Low to moderate.
  - Users can still delete their account and all financial, profile, and inventory data immediately.
  - A user who deletes their account and does **not** re-register in the same UTC month experiences no practical effect; the short-lived pseudonymized record becomes inactive on the 1st of the next UTC month and is targeted for physical deletion after the 24-hour buffer.
  - A user who deletes and re-registers with the same email in the same UTC month simply keeps their already-consumed OCR balance and continues earning 1 new credit each subsequent UTC day.
  - Manual receipt entry and Scan without AI remain unaffected.
- **Intrusion Assessment:** Minimal data footprint, no cross-site tracking, no marketing, no automated permanent exclusion, no special-category data, no financial data.
- **Outcome (Controller Approved):** Provided automated retention purge is actually enabled and verified in production and transparency disclosures (updated Privacy Policy and non-blocking existing-user notice) are published before enforcement and backfill begin, the legitimate interest is assessed by the Data Controller as reasonably balanced against data subjects' rights and freedoms (approved `2026-12-23`; no external legal certification).

---

## G. Data Minimization

- **Included:** Keyed HMAC-SHA256 digest of normalized email, key version, UTC month, eligible start day, consumed count, expiration timestamp, update timestamp; and temporary `(user_id, request_id)` refund bindings.
- **Excluded:** Plaintext email, display name, password hashes, OAuth tokens, receipt images, extracted receipt items/totals, budgets, expenses, savings, home inventory, IP addresses, user agents, and device fingerprints.
- **Key Separation:** Uses a dedicated HMAC key store separate from account deletion audit keys.
- **No Client Exposure:** Neither ledger records nor pseudonymous identifiers are stored in user-readable usage logs or returned in client API responses.
- **Request Binding Lifecycle & Removal:** Request bindings (`ocr_ledger_request_bindings`) store no plaintext email or receipt content. They are created when applicable OCR credits are consumed; successful OCR refunds delete their corresponding binding row **immediately**, whereas bindings for non-refunded/successful OCR scans are **not necessarily removed immediately** and remain temporarily until monthly expiration (`expires_at`) and subsequent scheduled physical cleanup.

---

## H. Retention Justification

- **Formula (verified against prepared SQL `021`):**  
  `expires_at = (first day of next UTC month 00:00:00 UTC) + 24 hours`
- **Concrete Example:** A record created in **December 2026** is active through **December 31, 2026 at 23:59:59 UTC**, becomes inactive for credit calculations on **January 1, 2027 at 00:00:00 UTC**, and reaches technical expiration on **January 2, 2027 at 00:00:00 UTC**.
- **Proposed Automated Cleanup Schedule (Prepared in `025` / Manual `025b` — NOT Yet Active):**
  - **Job A (`bf_ocr_anti_abuse_purge`):** Proposed daily run at **02:15 UTC** (`15 2 * * *`). Bounded catch-up: up to **10 batches × 1,000 rows** (max 10,000 rows per table per run) with a hard **30-second execution budget** and `FOR UPDATE SKIP LOCKED`.
  - **Job B (`bf_ocr_anti_abuse_finalize_keys`):** Proposed daily run at **02:25 UTC** (`25 2 * * *`), in a **separate PostgreSQL transaction**, shredding retiring keys only when `retire_after <= now()` and **zero dependent ledger or binding rows remain**.
- **Operational Deletion Delay, Missed Runs & Catch-Up (Transparency & Storage-Limitation Note):**
  - **Not exact-at-expiry deletion:** Physical deletion runs via daily scheduled maintenance (**02:15 UTC** once activated), **not** continuously at `expires_at` (`00:00 UTC`). Normal month-end delay is approximately **2 hours and 15 minutes** (e.g., **January 2, 2027 at ~02:15 UTC** rather than exactly `00:00 UTC`). **Never claim exact physical deletion at `00:00 UTC`.**
  - **Missed executions & backlog bounds:** If a scheduled run fails, is skipped during maintenance, or hits the bounded cap (`10 × 1,000` rows per table / 30-second budget), expired rows remain physically present until the next daily run or operator catch-up.
  - **Monitoring & manual catch-up:** Operators monitor backlog using the aggregate-only function `bf_ocr_anti_abuse_cleanup_status()` (zero emails, hashes, user IDs, or secrets). Manual catch-up executes `service_purge_expired_ocr_identity_ledger(1000)` (repeated if needed) followed by a **separate** transaction calling `service_finalize_retired_ocr_keys()`.
  - **Storage-limitation review item:** Whether a daily cleanup schedule (~2h15m normal delay plus 24h retry window on a failed run) adequately satisfies GDPR Art. 5(1)(e) storage limitation is flagged for Controller/legal review prior to activation.
- **Request Bindings (`ocr_ledger_request_bindings`):** Created on applicable credit consumption; removed **immediately** upon a successful refund; **not necessarily removed immediately after a successful OCR scan**. Non-refunded bindings expire under the same `expires_at` formula (end of UTC month + 24 hours) and are purged by Job A (`02:15 UTC` once active). No plaintext email or receipt content is stored.
- **Why +24 hours?** Provides a minimal grace window for legitimate in-flight OCR failure refunds occurring across the UTC midnight month boundary without carrying credits forward into the new month.
- **Retired Key Destruction & Dependencies:** Once a rotated key passes its scheduled retirement window (`retire_after <= now()`) **and** zero dependent rows remain in either `ocr_identity_credit_ledger` or `ocr_ledger_request_bindings`, its key material is shredded (set to `NULL`) by Job B (`02:25 UTC`). Any backlog in Job A automatically delays key shredding safely until dependencies reach zero.
- **CRITICAL DEPLOYMENT DEPENDENCY / RELEASE BLOCKER:** Automated scheduling via `pg_cron` (v1.6.4 available, currently NOT installed) is prepared in `supabase/migrations/025_ocr_anti_abuse_purge_scheduler.sql` and manual runbook `supabase/manual/025b_activate_ocr_anti_abuse_pg_cron.sql`, **but is NOT active yet**. Enforcement **MUST NOT** be activated in production until `pg_cron` is enabled, `cron.timezone` and execution role are verified directly on the target environment, and automated daily cleanup is confirmed operational. Do **not** represent automated cleanup as already running until verified.

---

## I. Security Safeguards

- Row-Level Security (RLS) enabled on all three tables with **zero** permissive policies.
- Direct database table privileges revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`.
- Access restricted strictly to controlled internal database functions running with fixed `search_path`.
- No foreign keys linking ledger/binding rows to active user profile tables, preventing accidental deletion blocks or exposure.
- Bounded batch deletion (`FOR UPDATE SKIP LOCKED`, max 10 batches × 1,000 rows / 30s budget) prevents locking disruption during physical cleanup.
- **Decoupled maintenance transactions (B4-A fix):** Expired ledger/binding purge and retired-key finalization run in strictly separate transactions, eliminating the prior AB-BA advisory/row lock inversion.
- **Zero JWT spoofing (`025`):** Prepared cron entry points reject any PostgREST JWT context and API/authenticator login roles at both ACL and runtime guard levels without forging `request.jwt.claims`.
- **Aggregate-only monitoring (`025`):** `bf_ocr_anti_abuse_cleanup_status()` reports aggregate counts only (zero emails, hashes, user IDs, or HMAC secrets).
- Domain-separated HMAC key management supporting planned key rotation and cryptographic shredding of retired keys.
- Existing deletion audit records (`account_deletion_logs`) remain separate and use distinct key material; their lack of automatic expiration is flagged below for separate review.

---

## J. User Expectations

Users signing up for a free app that clearly states daily/monthly OCR scan credits reasonably expect:
- Fair enforcement of free usage quotas.
- That deleting and immediately re-creating an account will not grant unlimited free AI scans.
- That deleting their account permanently removes their financial records, receipts, inventory, and personal profile.
- Clear disclosure before activation if a minimal pseudonymized quota record survives deletion until the end of the UTC month.

To align with reasonable expectations, the Privacy Policy has been prepared with activation wording across all 7 supported languages (effective date `2026-12-23`) alongside a concise, non-blocking existing-user notification banner linking directly to the updated Privacy Policy before OCR Anti-Abuse enforcement or backfill begins. Neither document falsely claims that automated `pg_cron` cleanup is already running.

---

## K. Right to Object (GDPR Article 21)

- Users have the right to object to processing based on legitimate interests under GDPR Art. 21 by contacting `vasil.varshilov@yahoo.com`.
- An objection does **not** automatically override compelling legitimate grounds (Art. 21(1)); each request must be assessed individually taking into account the user's specific situation and whether the Controller can demonstrate compelling legitimate grounds that override the user's interests, rights, and freedoms.
- Likewise, an erasure request under Art. 17 must be evaluated on a case-by-case basis (Art. 17(3)); anti-abuse retention is not an automatic blanket refusal of every erasure request.
- Users always retain the right to lodge a complaint with their local EU/EEA supervisory authority or the Bulgarian CPDP (`https://cpdp.bg/`).

---

## L. Residual Privacy Risks

1. **Missing live PostgreSQL / staging verification (Residual Operational & Compliance Risk):** The Data Controller explicitly chose **not** to create a separate staging Supabase project. As a result, prepared SQL migrations `021`–`025` have been validated via static inspection and offline simulation harnesses only — **no live PostgreSQL integration, lock-order, RLS, or `pg_cron` runtime tests have been executed yet**. Controlled production rollout carries elevated risk and requires strict preflight SQL checks (Q1–Q10), a fresh backup, an atomic cutover drain window, and immediate post-enablement verification of `pg_cron` execution and cleanup status.
2. **Email-based linkage before purge:** While a key is active or retiring, someone with privileged database access who also knows a specific user's email address could compute or verify membership in the monthly ledger.
3. **Unconfigured automated purge (Release Blocker):** Without an active and verified scheduled cleanup job, records past `expires_at` would linger physically longer than disclosed.
4. **Existing `account_deletion_logs` retention gap (Separate Open Action):** Review of Migration `013` shows `public.account_deletion_logs` stores keyed HMAC-SHA256 digests (`user_hash`, prefix `'bf_del_v1:'`) derived from `user_id` — **pseudonymized personal data while the key exists**, not anonymous (note: the SQL comment `"Non-PII Tombstone"` in `013` line 6 is stale). `service_role` has `GRANT SELECT, INSERT` only (no `DELETE`), and no automatic expiration or purge schedule is configured. Keep separate from `021`–`025`; establish a justified retention policy and purge mechanism in a separate legal/engineering review (no retention period is invented here).
5. **No dedicated GDPR ledger-lookup or targeted erasure RPC yet (Operational Gap):** Prepared Migrations `021`–`025` do **not** currently include an approved, audited RPC for individual Art. 15 lookup or Art. 17/21 targeted erasure of `ocr_identity_credit_ledger` / `ocr_ledger_request_bindings`. Before or alongside scaling active use, plan an authorized server-side procedure rather than relying on ad-hoc manual SQL `DELETE` statements.
6. **Backfill transparency:** Running Migration `024`'s current-month backfill imports existing current-month usage counts for active users before new scans occur. Updated Privacy Policy disclosures and the non-blocking existing-user notice must be published before any backfill runs.
7. **Email change + key rotation edge case:** Simultaneous email change and key rotation can prevent linking a delayed refund to the original identity (fails closed safely, does not expose data, minor UX risk).
8. **Public repository visibility:** If this file is committed to a public GitHub repository, it documents processing governance openly; no secrets or exploit thresholds are included here.

---

## M. Mitigation Measures

- **Hard release gate:** Do not execute Migrations `021`–`024` or enable enforcement until:
  1. This LIA is approved by the Data Controller (**completed `2026-12-23`** — not external legal counsel review).
  2. The updated Privacy Policy (`PRIVACY_POLICY_LAST_UPDATED_DATE = "2026-12-23"`) and non-blocking existing-user notice are published in the live app before enforcement and backfill.
  3. Live preflight SQL checks (Q1–Q10) and a fresh production backup are completed, and automated daily execution of the `pg_cron` purge job (`02:15 UTC` / `02:25 UTC`) is enabled and verified on production immediately before activating enforcement.
- **Least-privilege isolation:** Keep HMAC keys strictly separated and rotate periodically with retirement shredding.
- **No unnecessary backfill:** Run the read-only dry-run preview first and run backfill only after legal review and Privacy Policy activation.
- **Accurate terminology:** Refer to all keyed HMAC identifiers strictly as **pseudonymized personal data** (never "anonymous" or "non-PII") in all user-facing and internal documentation.
- **Manual rights-handling procedure:** Internal draft procedure created at `docs/legal/gdpr-data-subject-rights-procedure.md` covering GDPR Articles 12, 15, 16, 17, 18, and 21 for inquiries received at `vasil.varshilov@yahoo.com` (including explicit handling guardrails for OCR ledger records and separate `account_deletion_logs` open review).

---

## N. Review Triggers

This LIA must be re-evaluated if any of the following occur:
- Introduction of paid plans, subscriptions, or commercial processing.
- Any extension of retention beyond the current UTC month + 24 hours.
- Addition of new data categories (e.g., IP addresses, device identifiers, behavioral signals, or cross-month tracking).
- Reuse of the anti-abuse ledger for any purpose other than monthly OCR quota continuity and secure refunds.
- Changes in hosting providers, EEA transfer posture, or third-party AI vendors.
- Material complaint, inquiry, or guidance from CPDP (КЗЛД) or another EU/EEA supervisory authority.
- Scheduled annual review (recommended every 12 months once active).

---

## O. Final Assessment (Technical vs. Legal Distinction)

- **Technical Finding:** Prepared Migrations `021`–`025` implement strong data minimization, strict access isolation, decoupled purge/finalization transactions (deadlock fix applied statically), zero JWT spoofing, domain-separated HMAC key rotation/shredding, short logical expiry (end of UTC month + 24 hours), bounded daily cleanup (`02:15 UTC` purge with ~2h15m operational delay + `02:25 UTC` key finalization), and unobstructed account deletion. However, **automated `pg_cron` cleanup is NOT yet enabled**, and **no live PostgreSQL / staging tests have been run** (user declined a separate staging environment).
- **Legal Assessment Status:** **Controller Approved (`2026-12-23`) — Not Externally Certified.** Data Controller Vasil Varshilov has approved proceeding with controlled production rollout under GDPR Art. 6(1)(f). This approval does **not** constitute external legal advice, legal counsel sign-off, regulatory approval, or GDPR certification. Key residual items remain documented above: (a) lack of live PostgreSQL/staging tests prior to production rollout, (b) `pg_cron` enablement and verification required before enforcement is active, (c) separate indefinite retention of `account_deletion_logs` (`013`), and (d) absence of a dedicated audited GDPR lookup/erasure RPC for OCR ledger records.

---

## P. Approval Status

- **Document Status:** `Controller Approved (Pending Production Activation & pg_cron Verification)`
- **External Legal Counsel Review:** Not performed
- **Regulatory Review / Approval:** None
- **GDPR Certification:** None
- **Controller Approval Signature / Date:** `Vasil Varshilov — 2026-12-23` *(confirmed actual controller approval date; controlled rollout authorized subject to remaining technical gates)*

### Controller Approval Checklist (Before Activating `021`–`025`)
- [x] Approve **GDPR Art. 6(1)(f) legal necessity** determination (Section D) for controlled rollout *(Controller approved `2026-12-23`; external counsel review not performed)*.
- [x] Confirm **daily scheduled cleanup** design (`02:15 UTC` purge / ~2h15m operational delay / `02:25 UTC` key finalization) satisfies Controller's storage-limitation assessment (Section H) *(execution still pending `pg_cron` enablement)*.
- [x] Approve **effective Privacy Policy revision date** (`PRIVACY_POLICY_LAST_UPDATED_DATE = "2026-12-23"`; `CURRENT_TERMS_VERSION = "2.0-community"` and `LEGAL_LAST_UPDATED_DATE = "2026-12-20"` unchanged).
- [x] Approve **existing-user notice approach** (concise, non-blocking dismissible banner in all 7 languages linking to the updated Privacy Policy before enforcement / Migration `024` backfill).
- [ ] Approve **internal GDPR rights-handling procedure** (`docs/legal/gdpr-data-subject-rights-procedure.md`), including request-handling record retention period.
- [ ] Confirm implementation schedule for **dedicated audited GDPR lookup/erasure RPC** for OCR ledger records (future follow-up; do not use ad-hoc manual `DELETE`s).
- [ ] Schedule separate legal/engineering review for **`account_deletion_logs` (`013`)** retention period and purge mechanism (do not alter `013` under `021`–`025`).
- [ ] Complete **live production preflight checks (Q1–Q10)**, fresh backup, **enable & verify `pg_cron` (`02:15 UTC` / `02:25 UTC`)**, and acknowledge **residual risk of no separate staging PostgreSQL run** before activating enforcement.
