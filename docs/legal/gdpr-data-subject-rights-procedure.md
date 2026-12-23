# GDPR Data Subject Rights Procedure — Budget Force 365

**Status:** `INTERNAL WORKING PROCEDURE — DRAFT`  
**Activation Scope:** Covers existing application data now and planned OCR Anti-Abuse Ledger records **only once/if activated**.  
**Legal Notice:** This is an internal operational procedure, **not** legal advice, external legal counsel review, regulatory approval, or GDPR certification.

---

## 1. Controller & Contact

- **Data Controller:** Vasil Varshilov (natural person)
- **Location:** Plovdiv, Bulgaria, European Union
- **Privacy Contact:** `vasil.varshilov@yahoo.com`
- **Data Protection Officer (DPO):** None appointed (not statutorily required)
- **Lead Supervisory Authority:** Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), `https://cpdp.bg/`, `kzld@cpdp.bg`, 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria.

---

## 2. Covered GDPR Rights

This procedure governs requests submitted under:
- **Article 12** — Transparent information, communication, and modalities (including identity verification, response deadlines, and refusal notices)
- **Article 15** — Right of access
- **Article 16** — Right to rectification
- **Article 17** — Right to erasure ("right to be forgotten")
- **Article 18** — Right to restriction of processing
- **Article 21** — Right to object (including objections to Art. 6(1)(f) legitimate-interest processing)

---

## 3. Response Deadlines & Extension Rules (Article 12(3)–(4))

- **Standard Deadline:** Respond **without undue delay** and normally **within 1 calendar month** of receipt (after receipt of a valid request; where proportionate identity verification is genuinely needed, document the verification request date clearly).
- **Extension:** May be extended by up to **2 further months** where necessary, taking into account the complexity and number of requests. Notify the data subject **within the first month**, stating the reasons for the delay.
- **No Automatic Decisions:** Neither approval nor refusal is automatic. Every Art. 17 erasure request and Art. 21 objection must be assessed individually on its merits and documented briefly.
- **Refusal Notice (Art. 12(4)):** If a request is refused (in whole or in part), inform the data subject without delay (and at the latest within 1 month) of the reasons for not taking action, their right to lodge a complaint with a supervisory authority (CPDP or local EU/EEA authority), and their right to seek a judicial remedy.

---

## 4. Standard Handling Workflow (Steps 1–10)

1. **Receive & Register:** Log receipt date, channel (normally `vasil.varshilov@yahoo.com`), requester email/identifier, and brief summary in a private, access-restricted request register. Assign an internal tracking reference (no sensitive attachments stored unnecessarily).
2. **Proportionate Identity Verification:** Verify the requester is the relevant account holder using proportionate checks (e.g., confirming email ownership from the registered email address or matching non-sensitive account context). **Do NOT** collect government IDs, selfies, or unrelated documents unless genuinely necessary and proportionate.
3. **Classify the Right(s):** Identify which GDPR article(s) apply (Art. 15, 16, 17, 18, and/or 21 — requests may invoke multiple rights).
4. **Identify Data Categories & Systems:** Map which systems hold data for the requester (e.g., Supabase Auth, per-account usage/app tables, Google Drive user-owned backup outside Controller control, `account_deletion_logs` if deleted, and — **only if activated** — `ocr_identity_credit_ledger` / `ocr_ledger_request_bindings`).
5. **Assess Legal Basis & Exceptions:** Check applicable legal basis, retention needs, and case-by-case exceptions (e.g., Art. 17(3) exceptions, Art. 21(1) compelling legitimate grounds balancing test, or rights/freedoms of others under Art. 15(4)).
6. **Make Decision:** Record whether the request is granted, partially granted, restricted, or refused, along with a concise plain-language rationale. No blanket auto-refusals.
7. **Execute via Authorized Server-Side Procedures:** Perform approved actions strictly via authorized application flows or audited server-side procedures with least-privilege access (never ad-hoc destructive queries on live tables without an approved procedure).
8. **Send Clear Response:** Reply to the requester in plain language (matching their request language where feasible, at least EN/BG) stating what was done, any scope limitations (e.g., Google Drive backups managed directly by the user), applicable retention expiration, and supervisory authority complaint rights.
9. **Keep Minimal Handling Evidence:** Save only the minimum proof required to demonstrate compliance (tracking ref, dates, right category, outcome summary, response sent timestamp). Do not archive unnecessary ID copies, receipt contents, or raw database dumps.
10. **Retain & Delete Handling Record:** Keep request-handling logs only for the proportionate retention period approved by the Controller (to be specified in the Controller Approval Checklist below — no period invented here), then delete them securely.

---

## 5. OCR Anti-Abuse Ledger Rights Handling (`021`–`025`)

> **Current Production State:** Migrations `021`–`025` have **NOT** been executed. `ocr_identity_credit_ledger`, `ocr_ledger_request_bindings`, and `ocr_anti_abuse_config` do **NOT** exist in production yet. Apply this section only after activation.

**Mandatory Security & Privacy Guardrails:**
- **Pseudonymized Personal Data:** HMAC-SHA256 email identifiers are **pseudonymized personal data** under GDPR Art. 4(5) — never treat or describe them as anonymous.
- **No Secret Exposure:** **NEVER** disclose HMAC secret keys, key configuration material, internal salts, or raw database credentials.
- **No Unrelated Data:** **NEVER** export or expose records belonging to other users/identities.
- **Never Trust Client-Supplied Hashes:** Do **NOT** accept HMAC digests sent by a requester as proof of identity or lookup keys.
- **Server-Side Derivation Only:** Only after verifying the requester's identity (Step 2) may an authorized operator derive the relevant identifier strictly server-side using the approved internal mechanism.
- **Restricted Access:** Access is strictly restricted to authorized server-side maintenance personnel (Controller / designated backend maintainer).

**Operational Reality — Missing Dedicated GDPR RPC (Future Requirement):**
- Prepared Migrations `021`–`025` do **NOT** include a dedicated, audited GDPR lookup RPC (Art. 15) or targeted erasure RPC (Art. 17/21) for `ocr_identity_credit_ledger` or `ocr_ledger_request_bindings`.
- **DO NOT** run ad-hoc manual `DELETE` statements against production tables, and **DO NOT** invent an unapproved RPC on the fly.
- **Required Follow-Up Before Relying on Manual Targeted Erasure:** Design, review, and test a dedicated authorized server-side procedure (with audit logging and fail-closed verification) for individual Art. 15 export and Art. 17/21 targeted erasure/restriction.
- Until such an RPC exists, document clearly in any applicable Art. 15/17/21 response the exact data categories stored, the short UTC-month + 24h retention formula, the scheduled daily cleanup time (`02:15 UTC` once active), and the individual balancing decision.

**Binding Lifecycle Quick Reference:**
- `ocr_ledger_request_bindings` rows are created on applicable OCR credit consumption, deleted immediately on a successful refund, **not necessarily removed immediately after a successful OCR scan**, expire at end of UTC month + 24 hours (`expires_at`), and are physically purged by scheduled cleanup (`02:15 UTC` once active). No plaintext email or receipt content is stored.

---

## 6. Open Separate Action — Account Deletion Logs (`public.account_deletion_logs`, Migration `013`)

- **Classification:** Stores `user_hash` (keyed HMAC-SHA256 of `user_id`, prefix `'bf_del_v1:'`), `deleted_at`, `auth_method`, `had_trial`, and `source`. While the key in `public.deletion_audit_config` exists, `user_hash` is **pseudonymized personal data**, not anonymous. *(Note: the SQL comment `"Non-PII Tombstone"` in `013` line 6 is stale.)*
- **Current Technical State:** `service_role` has `GRANT SELECT, INSERT` only (no `DELETE` grant). There is **no** automatic expiration or scheduled purge.
- **Governance Rule:** Keep strictly separate from the OCR Anti-Abuse Ledger (`021`–`025`). Do **NOT** invent a retention period here, do **NOT** modify Migration `013`, and do **NOT** create a new migration under this task.
- **Open Action:** Schedule a separate legal and engineering review to establish a justified retention period and authorized purge/key-rotation policy for `account_deletion_logs`, and explain any applicable retention transparently when responding to Art. 15/17/21 requests from deleted users.

---

## 7. Controller Approval Checklist

- [ ] Confirm **private request-register storage location** and **retention period** for GDPR request-handling evidence (Step 10).
- [ ] Approve **proportionate identity verification standard** (Step 2) avoiding unnecessary ID collection.
- [ ] Review and approve the **paired LIA** (`docs/legal/ocr-anti-abuse-legitimate-interests-assessment.md`) including Art. 6(1)(f) necessity and daily `02:15 UTC` cleanup delay.
- [ ] Approve plan to build a **dedicated audited GDPR lookup/erasure RPC** for OCR anti-abuse tables before or shortly after activation.
- [ ] Schedule separate review for **`public.account_deletion_logs` (`013`)** retention period and purge mechanism.
- [ ] Approve final **Privacy Policy activation date** (separate `PRIVACY_POLICY_LAST_UPDATED_DATE`) before publishing updates.
- [ ] Confirm whether external legal counsel review is desired before production cutover.

**Controller Sign-Off / Date:** ___________________ (Pending)
