import type { LocaleLegalBundle } from "./legalTypes";

export const LEGAL_BUNDLES_PRIMARY: Record<"en" | "bg" | "de", LocaleLegalBundle> = {
  en: {
    privacy: {
      title: "Privacy Policy",
      subtitle: "Budget Force 365 — Free Personal Finance, Household Inventory & Cloud Sync",
      effectiveLabel: "Last Updated",
      versionLabel: "Version",
      sections: [
        {
          id: "controller",
          heading: "1. Data Controller & Contact Details",
          paragraphs: [
            "Budget Force 365 is developed and provided by Vasil Varshilov, an individual based in Plovdiv, Bulgaria, European Union, who acts as the Data Controller for personal data processed through the application.",
            "Correspondence & Privacy Contact: Vasil Varshilov, Plovdiv, Bulgaria — Email: vasil.varshilov@yahoo.com. Because the Data Controller is a natural person, a private residential address is not published on this website. This email address serves as the contact channel for privacy inquiries, GDPR requests, account deletion support, feedback, and legal notices. Data Protection Officer (DPO): Not applicable (no statutory DPO is appointed).",
          ],
        },
        {
          id: "scope",
          heading: "2. Scope & Application Architecture",
          paragraphs: [
            "This Privacy Policy explains how Budget Force 365 collects, processes, stores, and protects personal data when you use the free web application hosted on GitHub Pages, authenticate via Supabase Authentication (email/password or Google Login), synchronize data with Supabase PostgreSQL and Supabase Cloud Storage, optionally connect Google Drive for personal backups, scan receipts via our Cloudflare Worker (`budgetflows`) and Google Gemini API, or optionally follow the external Revolut link for voluntary support.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categories of Personal Data Processed",
          paragraphs: [
            "We process only the categories of data required for the application features you actively use:",
          ],
          bullets: [
            "Account & Identity Data: Email address, display name, authentication provider metadata (email/password or Google OAuth), internal account role, accepted Terms of Service version and timestamp, and account consent history.",
            "Financial & Household Records: Monthly budgets, income entries, expenses, savings goals, recurring templates, shopping checklists, electricity calculations, and notifications.",
            "Home Inventory Data: Household inventory items, categories, rooms, purchase details, warranty records, and item photos stored in Supabase Cloud Storage.",
            "Receipt Images, OCR & AI Prompts: Receipt photos uploaded or scanned, extracted merchant/line-item text, AI assistant/analysis prompts, and unique request identifiers (`request_id`) used for technical quota accounting and idempotency.",
            "Local Browser & Technical Security Data: Browser `localStorage` and `sessionStorage` keys for offline continuity, language/currency/theme preferences, and technical usage, rate-limit, security, and audit records in Supabase and Cloudflare Worker.",
            "OCR Anti-Abuse Data (Pseudonymized Personal Data): Limited pseudonymized records are processed upon rollout to prevent quota resets across account deletion and re-registration: a keyed HMAC-SHA256 identifier derived from the normalized email address (pseudonymized personal data under GDPR, not anonymous), key version, UTC accounting month, original eligible earning day, monthly consumed OCR count, expiration and internal update timestamps, and temporary request-to-identity bindings for secure failure refunds. These anti-abuse records do not store plaintext email addresses, names, receipt images or contents, financial transactions, IP addresses, or device fingerprints (which are processed only where separately described above).",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Purposes & GDPR Legal Bases",
          paragraphs: [
            "Under GDPR Article 6(1), personal data is processed on the following legal bases:",
          ],
          bullets: [
            "Contract / Service Delivery (Art. 6(1)(b)): Providing account registration, Google Login, multi-device Supabase Cloud Sync, financial calculations, Home Inventory, AI insights, and user-initiated receipt OCR scanning.",
            "Consent (Art. 6(1)(a)): Explicitly connecting your optional Google Drive account via OAuth (`appDataFolder` scope) and confirming acceptance of the Terms of Service during registration or updates.",
            "Legitimate Interests (Art. 6(1)(f)): Protecting the Cloudflare Worker OCR endpoint against automated abuse, enforcing technical OCR limits and IP/user rate limits, preventing duplicate quota consumption, maintaining security/audit integrity (including pseudonymized deletion audit records), preventing repeated allocation of already consumed monthly OCR credits, protecting shared Free Community service capacity, reducing unfair exhaustion of global OCR limits, and helping control resource-intensive AI processing costs.",
            "Legal Obligation (Art. 6(1)(c)): Complying with mandatory obligations under applicable Bulgarian and European Union law.",
          ],
        },
        {
          id: "processors",
          heading: "5. Infrastructure Subprocessors & External Revolut Link",
          paragraphs: [
            "Budget Force 365 does not sell your personal data. Technical processing relies on the following infrastructure providers:",
          ],
          bullets: [
            "GitHub Pages & GitHub Actions: Serves static web assets and, when manually triggered by the Data Controller, runs encrypted database backup workflows stored as temporary encrypted GitHub Actions artifacts.",
            "Supabase (Authentication, PostgreSQL & Cloud Storage): Hosts user authentication, Row-Level Security (RLS) protected financial/inventory data, technical OCR/AI usage records, administrative audit logs, and uploaded receipt/inventory storage objects.",
            "Cloudflare Worker (`budgetflows`): Verifies Supabase JWT tokens, checks server-side technical OCR credits and global safety caps, applies transient rate limiting, and proxies receipt payloads securely to Google Gemini without exposing API keys in the browser.",
            "Google Gemini API: Processes user-submitted receipt images, AI financial queries, and inventory prompts strictly to return structured results under Google's API terms.",
            "Google Drive API (Optional): When explicitly authorized by you, saves and restores personal backup archives exclusively inside your private hidden `appDataFolder` scope.",
            "Revolut (Optional External Voluntary Support): Voluntary financial support via Revolut (`revolut.me/vasilvarshilov`) is completely optional and independent of app access. When you click the Revolut button or scan the QR code, you leave Budget Force 365 and interact directly with Revolut under Revolut's own privacy policy and terms; Budget Force 365 never collects, views, or stores payment card or banking credentials, and makes no claims regarding what payment-related information Revolut may display to the recipient.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. No Advertising Trackers & Local Browser Storage",
          paragraphs: [
            "Budget Force 365 strictly does not include Google Analytics, Meta Pixel, Mixpanel, third-party advertising SDKs, cross-site behavioral tracking cookies, or data broker integrations.",
            "Browser `localStorage` and `sessionStorage` are used exclusively on your device for offline state caching, UI preferences (language, theme, currency), cross-tab sync coordination, and OAuth/reauthentication continuity until cleared by you, your browser settings, or local sign-out cleanup.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Database Hosting Region & International Data Transfers",
          paragraphs: [
            "The primary database of Budget Force 365 is hosted through Supabase in the West EU (Ireland) region, European Union.",
            "This verified EU hosting location (AWS `eu-west-1`) applies specifically to the primary Supabase PostgreSQL database. Other infrastructure components used by the application — including Cloudflare's global edge network (`budgetflows` Worker), Google APIs (Google Gemini API, Google OAuth, optional Google Drive `appDataFolder`), GitHub (GitHub Pages hosting and optional encrypted GitHub Actions backup artifacts), and Revolut (if you voluntarily open the external support link) — operate globally or may involve processing outside Bulgaria and the European Economic Area (EEA).",
            "Where personal data is processed outside the EEA by those third-party providers, any international transfers are governed by the transfer mechanisms, adequacy decisions, and data processing terms maintained by each respective provider.",
          ],
        },
        {
          id: "retention",
          heading: "8. Data Retention, Technical Logs, Backups & Account Deletion",
          paragraphs: [
            "Budget Force 365 uses technical and diagnostic logs to ensure security, identify errors, and maintain the normal operation of the application. Retention periods depend on the type of information, the provider used, and applicable configuration settings. Data is stored only as long as necessary for the respective purpose or to comply with a legal obligation.",
            "Active account records, financial entries, and home inventory remain stored in Supabase until you delete individual records or permanently delete your account (`Settings → Account & Deletion`).",
          ],
          bullets: [
            "Supabase Platform Logs (Authentication, PostgreSQL, API & Edge Function Logs): Diagnostic and security execution logs are maintained by Supabase according to Supabase platform operational retention settings. Deleting your app account removes your authentication user and app data, while Supabase platform logs remain governed by provider retention.",
            "Cloudflare Worker (`budgetflows`) Logs & Transient Security Controls: Edge execution diagnostics follow Cloudflare operational retention. In-memory Worker security windows enforce short automatic expiration: 60 seconds for per-IP and per-user request limits, and 5 minutes for authentication-failure throttling and `request_id` replay protection (cleared automatically on expiry or isolate eviction).",
            "OCR & AI Usage Records: Per-user technical usage rows (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) remain stored while your account is active to enforce accumulating daily UTC OCR credits, monthly calendar limits, and idempotency; unused daily OCR credits expire at the end of each UTC calendar month without carryover. All per-user usage rows are permanently deleted upon self-service account deletion, while aggregate non-PII `ocr_global_usage_counters` remain for service-wide daily and monthly limits.",
            "OCR Anti-Abuse Records & Account Deletion Continuity: A minimal pseudonymized record (keyed HMAC-SHA256 email identifier — pseudonymized personal data, not anonymous) and temporary refund binding are retained only until the end of the current UTC calendar month plus a 24-hour technical buffer for legitimate failed-scan refunds. For example, a record from December remains relevant until December 31 at 23:59:59 UTC, becomes inactive for credit calculations on January 1 at 00:00 UTC, and reaches technical expiration on January 2 at 00:00 UTC. Once the automated cleanup scheduler is enabled and verified in production (required before enforcement activates), physical deletion is scheduled to run daily at 02:15 UTC (meaning deletion occurs approximately 2 hours and 15 minutes after technical expiration rather than exactly at 00:00 UTC), with expired cryptographic key finalization running separately at 02:25 UTC. Refund bindings are removed immediately upon a successful refund, while bindings for non-refunded/successful OCR scans may remain temporarily until monthly expiration and scheduled cleanup (without storing plaintext email addresses or receipt contents). When you delete your account, your Auth account, financial data, inventory, and normal per-account OCR usage records are deleted under the existing process, while a minimal pseudonymized anti-abuse record may remain temporarily until scheduled deletion after expiration. Re-registering with the same email during the same UTC month does not reset already consumed OCR credits; users are not permanently banned and continue earning new legitimate credits on subsequent UTC days. Google Drive backups are unaffected.",
            "Administrative & Account Deletion Audit Records: `admin_audit_logs` has no automatic time expiration; upon account deletion, user-identifying fields (`target_email`, `previous_value`, `new_value`, `details`, `admin_email`) are anonymized while retaining an audit entry. Transient deletion workflow state in `account_deletion_requests` (including its 15-minute brute-force reauthentication lockout) is erased upon completion, and `account_deletion_logs` retains a one-way keyed HMAC-SHA256 cryptographic tombstone (pseudonymized personal data while the key exists, together with auth method, trial indicator, and timestamp) with no automatic expiration currently configured, for security and audit integrity.",
            "GitHub Actions Encrypted Backups & Downloaded Backups: Manually triggered AES-256-GCM encrypted database dumps uploaded as GitHub Actions backup artifacts (`budget-force-365-supabase-backup`) are configured with automatic expiration after 7 days (`retention-days: 7`). Existing backup copies are not immediately erased when an individual account is deleted; GitHub Actions artifacts expire automatically after 7 days, whereas any encrypted backup or JSON/CSV export downloaded locally by the user or Data Controller remains until manually removed.",
            "Google Drive (`appDataFolder`) & Local Browser Storage: Optional personal backups saved inside your private Google Drive `appDataFolder` remain under your exclusive control and are not automatically deleted when you delete your Budget Force 365 account. Browser `localStorage` and `sessionStorage` data remains on your device until cleared on sign-out/deletion or via your browser controls.",
            "Account Deletion Flow & Legal Exceptions: Self-service deletion permanently erases your Supabase Auth account, profile, financial records, inventory items, storage objects, and per-user usage logs after mandatory reauthentication, subject only to the anonymized administrative audit entries, pseudonymized deletion audit records, the temporary pseudonymized anti-abuse record until scheduled deletion after monthly expiration (once active), temporary encrypted backup retention windows, and any mandatory legal retention obligations.",
          ],
        },
        {
          id: "rights",
          heading: "9. Your Rights & Supervisory Authority (GDPR / EEA / UK)",
          paragraphs: [
            "Subject to applicable law, you have the right to access, rectify, export (via JSON/CSV backup tools), restrict processing, object to legitimate-interest processing under GDPR Article 21, withdraw optional consent (such as disconnecting Google Drive), and request erasure or permanently delete your account (`Settings → Account & Deletion`). Each objection or erasure request is assessed individually against applicable legal grounds; an objection does not automatically override compelling legitimate grounds, and anti-abuse retention does not automatically justify refusing every erasure request. To exercise your rights, contact Vasil Varshilov at vasil.varshilov@yahoo.com.",
            "You also have the right to lodge a complaint with your local EU/EEA supervisory authority or with the Bulgarian supervisory authority: Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), website: https://cpdp.bg/, email: kzld@cpdp.bg, address: 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria. Note: This is the official address of the Bulgarian supervisory authority, not the developer's address.",
          ],
        },
        {
          id: "children",
          heading: "10. Children's Privacy",
          paragraphs: [
            "Budget Force 365 is intended for individuals aged 18 or older (or the minimum digital consent age in your jurisdiction, at least 16 under GDPR). We do not knowingly collect personal data from children.",
          ],
        },
        {
          id: "security",
          heading: "11. Security Measures",
          paragraphs: [
            "We implement HTTPS transport encryption, PostgreSQL Row-Level Security (RLS), server-side JWT verification on every OCR request, technical rate limits, password or recent-Google reauthentication before account deletion, AES-256-GCM encryption for GitHub Actions database backup artifacts, and zero client-side exposure of Gemini API keys.",
          ],
        },
        {
          id: "changes",
          heading: "12. Changes to This Privacy Policy",
          paragraphs: [
            "We may update this Privacy Policy to reflect operational, technical, or legal updates. This approved revision is dated December 23, 2026 (`2026-12-23`). Material future updates will update the effective revision date inside the application.",
          ],
        },
      ],
    },
    terms: {
      title: "Terms of Service",
      subtitle: "Budget Force 365 — Free Service Terms & Voluntary Support",
      effectiveLabel: "Last Updated",
      versionLabel: "Version",
      sections: [
        {
          id: "acceptance",
          heading: "1. Acceptance of Terms & Developer and Service Provider Details",
          paragraphs: [
            "By creating an account, checking the consent box during registration, or continuing to use Budget Force 365, you agree to these Terms of Service (Version 2.0-community) and acknowledge our Privacy Policy.",
            "Developer and Service Provider: Vasil Varshilov. Budget Force 365 is developed and provided by Vasil Varshilov, an individual based in Plovdiv, Bulgaria, European Union. Contact email: vasil.varshilov@yahoo.com. Because the Developer and Service Provider is an individual, no private residential postal address is published on this website.",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Eligibility & Capacity",
          paragraphs: [
            "You must be at least 18 years old (or the age of legal majority in your jurisdiction) and legally able to enter into these Terms.",
          ],
        },
        {
          id: "no-advice",
          heading: "3. Financial, Tax & Legal Disclaimer (No Advice)",
          paragraphs: [
            "Budget Force 365 is a personal organization tool only. Calculations, savings projections, electricity estimates, parsed receipt totals, and AI-generated insights do NOT constitute financial, investment, accounting, tax, or legal advice.",
            "You remain solely responsible for verifying amounts, tax obligations, and financial decisions.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Account Registration & Security",
          paragraphs: [
            "You are responsible for keeping your login password and Google OAuth account secure. Report suspected unauthorized access promptly to vasil.varshilov@yahoo.com.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Free Service & Unlocked Functionality",
          paragraphs: [
            "Budget Force 365 is provided free of charge.",
            "All existing application features are available without mandatory payment, subject to reasonable technical resource limits. This includes personal budgeting, expenses, income, savings goals, financial calendar and analytics, multi-device Supabase Cloud Sync, Home Inventory and Inventory AI, AI Chat and Financial Reviews, Archive Import/Export, optional Google Drive (`appDataFolder`) Backup & Restore, and Gemini-powered Receipt OCR scanning.",
          ],
          bullets: [
            "No mandatory payments, paid subscriptions, automatic renewals, or paid feature unlocks apply.",
            "If any optional commercial offerings are ever introduced in the future, they will only apply prospectively after clear advance notice and updated Terms; past free usage will never be billed retroactively.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Voluntary Financial Support (Revolut)",
          paragraphs: [
            "Budget Force 365 provides an optional \"Support me!\" modal linking to Revolut (`https://revolut.me/vasilvarshilov`, handle `@vasilvarshilov`) so users who find the app useful may contribute voluntary financial support toward ongoing development and hosting costs.",
          ],
          bullets: [
            "Support is completely optional and is NOT required to access or use any part of Budget Force 365.",
            "Support is independent of application access, non-recurring by default, does not create a subscription, and creates no automatic billing obligation.",
            "Support is NOT a purchase of additional features, does NOT increase OCR or AI technical limits, and does NOT grant priority access.",
            "Support is voluntary financial support — it is not a tax-deductible charitable donation.",
            "Support does not guarantee the delivery of specific future features or uninterrupted service availability.",
            "Following the external Revolut link or QR code takes you outside Budget Force 365 to Revolut's platform under Revolut's own terms and policies.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Technical Resource & OCR Usage Limits",
          paragraphs: [
            "Gemini-powered receipt scanning (including accumulating daily UTC scan credits with monthly calendar-month caps and global daily/monthly API safeguards) and AI features are subject to technical resource limits and emergency service protections.",
            "These limits protect service availability and prevent excessive third-party API consumption. They are technical safeguards rather than commercial subscription restrictions.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Receipt OCR & AI Output Accuracy",
          paragraphs: [
            "Automated receipt extraction (Tesseract / Google Gemini) and AI-generated summaries may occasionally misread crumpled, faded, or complex receipts. Always review and confirm extracted totals before saving.",
          ],
        },
        {
          id: "user-data",
          heading: "9. Ownership of Your Data",
          paragraphs: [
            "You retain full ownership of all financial entries, receipt photos, backups, and inventory data you store in Budget Force 365. You grant the Developer and Service Provider only the limited technical permission needed to host, sync, back up, and process OCR/AI requests initiated by you.",
          ],
        },
        {
          id: "acceptable-use",
          heading: "10. Acceptable Use & Anti-Abuse Rules",
          paragraphs: [
            "You agree not to bypass JWT authentication, forge or replay request identifiers (`request_id`), scrape or flood the Cloudflare Worker OCR endpoint, upload unlawful content, or use automated tools to exhaust shared API capacity.",
          ],
        },
        {
          id: "google-drive",
          heading: "11. Optional Google Drive Backup Terms",
          paragraphs: [
            "Optional Google Drive backup writes solely to your private `appDataFolder` scope and remains governed by Google's Terms of Service and your personal Google storage quota.",
          ],
        },
        {
          id: "termination-user",
          heading: "12. Account Deletion by You",
          paragraphs: [
            "You may permanently delete your account at any time in `Settings → Account & Deletion` after mandatory reauthentication and confirmation. Account deletion permanently erases your Supabase Auth identity, profile, financial records, inventory, storage files, and per-user usage logs, while any external backups you created in Google Drive (`appDataFolder`) or downloaded locally remain under your own control and existing encrypted backup artifacts expire per workflow retention (`7 days` on GitHub Actions). Historical Terms consent records remain preserved while your account is active and are removed on account deletion.",
          ],
        },
        {
          id: "termination-operator",
          heading: "13. Suspension or Restriction for Abuse",
          paragraphs: [
            "We may temporarily suspend or terminate access (or activate emergency OCR technical stops) if an account conducts security attacks, automated quota abuse, or material violations of these Terms.",
          ],
        },
        {
          id: "availability",
          heading: "14. Service Availability & Maintenance",
          paragraphs: [
            "Budget Force 365 relies on third-party infrastructure (GitHub Pages, Supabase, Cloudflare, Google APIs) and is provided free of charge without a guaranteed uptime SLA.",
          ],
        },
        {
          id: "warranty",
          heading: "15. Disclaimer of Warranties",
          paragraphs: [
            "To the maximum extent permitted by law, the application is provided \"AS IS\" and \"AS AVAILABLE\" without express or implied warranties of uninterrupted operation, merchantability, fitness for a particular purpose, or error-free OCR extraction.",
          ],
        },
        {
          id: "liability",
          heading: "16. Limitation of Liability",
          paragraphs: [
            "To the fullest extent permitted by applicable law, the Developer and Service Provider shall not be liable for indirect, incidental, or consequential financial losses arising from budgeting errors, OCR inaccuracies, or third-party cloud outages, without limiting mandatory consumer rights under Bulgarian and EU law.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Governing Law & Dispute Resolution",
          paragraphs: [
            "These Terms of Service are governed by the laws of the Republic of Bulgaria.",
            "The Developer and Service Provider of Budget Force 365 is based in Plovdiv, Bulgaria.",
            "Any disputes shall be resolved by the competent courts in accordance with applicable law, without limiting any mandatory consumer rights.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Updates to These Terms",
          paragraphs: [
            "We may update these Terms periodically with a new Version identifier (`2.0-community` or newer). This revision is dated December 20, 2026 (`2026-12-20`). Existing prior Terms acceptance timestamps remain preserved in audit/profile history unless you explicitly accept an updated version.",
          ],
        },
        {
          id: "contact",
          heading: "19. Contact & Legal Notices",
          paragraphs: [
            "Legal notices, privacy inquiries, account deletion support, feedback, and Terms of Service inquiries may be sent to: Vasil Varshilov, Plovdiv, Bulgaria, Email: vasil.varshilov@yahoo.com.",
          ],
        },
      ],
    },
  },
  bg: {
    privacy: {
      title: "Политика за поверителност",
      subtitle: "Budget Force 365 — Безплатни лични финанси, домашен инвентар и облачна синхронизация",
      effectiveLabel: "Последна актуализация",
      versionLabel: "Версия",
      sections: [
        {
          id: "controller",
          heading: "1. Администратор на лични данни и контакти",
          paragraphs: [
            "Budget Force 365 се разработва и предоставя от Васил Вършилов, физическо лице, установено в Пловдив, България, Европейски съюз, който действа като Администратор на лични данни за личните данни, обработвани чрез приложението.",
            "Контакт за кореспонденция и поверителност: Васил Вършилов, Пловдив, България — имейл: vasil.varshilov@yahoo.com. Тъй като Администраторът на лични данни е физическо лице, частен домашен адрес не се публикува на уебсайта. Посоченият имейл адрес служи за въпроси относно поверителността, искания по GDPR, съдействие при изтриване на акаунт, обратна връзка и правни уведомления. Длъжностно лице по защита на данните (ДЛЗД): Неприложимо (няма назначено ДЛЗД).",
          ],
        },
        {
          id: "scope",
          heading: "2. Обхват и архитектура на услугата",
          paragraphs: [
            "Тази Политика за поверителност обяснява как Budget Force 365 събира, обработва, съхранява и защитава лични данни при използване на безплатното уеб приложение в GitHub Pages, вход чрез Supabase Authentication (имейл/парола или Google Login), синхронизация със Supabase PostgreSQL и Storage, опционално архивиране в Google Drive, OCR сканиране чрез Cloudflare Worker (`budgetflows`) и Google Gemini API, както и опционалното пренасочване към външния линк в Revolut за доброволна подкрепа.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Категории обработвани лични данни",
          paragraphs: [
            "Обработваме само данните, необходими за функциите, които активно използвате:",
          ],
          bullets: [
            "Данни за профила и идентификацията: Имейл адрес, име за показване, метод на вход (имейл/парола или Google OAuth метаданни), вътрешна роля, както и приетата версия и дата на Условията за ползване и история на съгласията.",
            "Финансови и домакински записи: Месечни бюджети, приходи, разходи, спестявания, спестовни цели, повтарящи се шаблони, списъци за пазаруване, сметки за ток и известия.",
            "Домашен инвентар: Артикули, категории, помещения, данни за покупки, гаранции и снимки, съхранявани в Supabase Cloud Storage.",
            "Снимки на бележки, OCR и AI заявки: Качени снимки на касови бележки, извлечен текст/артикули, AI въпроси и уникални идентификатори на заявки (`request_id`) за технически отчет на квотите и идемпотентност.",
            "Локално съхранение и технически данни за сигурност: Ключове в `localStorage` и `sessionStorage` за офлайн работа и предпочитания, както и записи за употреба, ограничители на заявките, сигурност и одит в Supabase и Cloudflare Worker.",
            "Данни за защита срещу злоупотреби с OCR квоти (Псевдонимизирани лични данни): При пускане на механизма се обработват ограничени псевдонимизирани данни с цел предотвратяване на нулирането на изразходваните OCR кредити при изтриване и повторна регистрация: HMAC-SHA256 идентификатор с ключ, извлечен от нормализирания имейл адрес (това са псевдонимизирани лични данни по GDPR, а не анонимни), версия на ключа, UTC календарен месец, първоначален допустим ден за натрупване, месечен брой изразходвани OCR кредити, срокове за изтичане и вътрешно обновяване, както и временно обвързване на заявката за сигурно възстановяване при неуспех. В тези записи не се съхраняват имейл адреси в чист вид, имена, снимки или съдържание на бележки, финансови транзакции, IP адреси или отпечатъци на устройства.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Цели и правни основания по GDPR",
          paragraphs: [
            "Съгласно чл. 6, пар. 1 от GDPR личните данни се обработват на следните правни основания:",
          ],
          bullets: [
            "Изпълнение на услугата (чл. 6, пар. 1, б. „б“): Регистрация, Google Login, многоустройствена облачна синхронизация в Supabase, финансови изчисления, Домашен инвентар, AI анализи и OCR сканиране по ваше искане.",
            "Съгласие (чл. 6, пар. 1, б. „а“): Опционално свързване на Google Drive (`appDataFolder`) и потвърждаване на Условията за ползване при регистрация или актуализация.",
            "Легитимен интерес (чл. 6, пар. 1, б. „е“): Защита на Cloudflare Worker от автоматизирани злоупотреби, прилагане на технически OCR лимити и IP/потребителско ограничаване, предотвратяване на дублирани заявки, поддържане на одитната цялост (включително псевдонимизирани записи за изтриване), предотвратяване на повторното предоставяне на вече изразходвани месечни OCR кредити, защита на споделения капацитет на безплатната услуга, ограничаване на нелоялното изчерпване на глобалните лимити и подпомагане на контрола върху разходите за ресурсоемка AI обработка.",
            "Законово задължение (чл. 6, пар. 1, б. „в“): Спазване на приложимото българско и европейско законодателство.",
          ],
        },
        {
          id: "processors",
          heading: "5. Технически доставчици и външен линк към Revolut",
          paragraphs: [
            "Budget Force 365 не продава лични данни. Техническата обработка разчита на следните доставчици:",
          ],
          bullets: [
            "GitHub Pages и GitHub Actions: Хостинг на статичното уеб приложение и, при ръчно стартиране от Администратора на лични данни, изготвяне на криптирани архиви на базата данни като временни артефакти в GitHub Actions.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Потребителски акаунти, защитени с Row-Level Security финансови и инвентарни данни, технически отчети за OCR/AI употреба, административни одит логове и съхранени файлове.",
            "Cloudflare Worker (`budgetflows`): Проверява Supabase JWT токени, следи сървърните технически OCR кредити и глобални защити, прилага краткосрочни ограничители на честотата и препраща сигурно заявките към Google Gemini без да разкрива API ключове в браузъра.",
            "Google Gemini API: Обработва изпратени от вас снимки на касови бележки и AI заявки единствено за връщане на структуриран отговор съгласно условията на Google API.",
            "Google Drive API (Опционално): При изрично разрешение от ваша страна записва и възстановява лични резервни копия единствено в скритата папка `appDataFolder` на вашия личен Google Drive.",
            "Revolut (Опционална доброволна подкрепа): Доброволната финансова подкрепа чрез Revolut (`revolut.me/vasilvarshilov`) е напълно опционална и независима от достъпа до приложението. Когато отворите външния Revolut линк или сканирате QR кода, вие напускате Budget Force 365 и преминавате директно към платформата на Revolut при нейните собствени политики и условия; Budget Force 365 не събира, не вижда и не съхранява данни за платежни карти или банкови сметки и не прави необосновани твърдения каква информация Revolut може да показва на получателя.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Без рекламни тракери и локално съхранение",
          paragraphs: [
            "Budget Force 365 категорично не включва Google Analytics, Meta Pixel, Mixpanel, рекламни SDK или проследяващи бисквитки между сайтове.",
            "`localStorage` и `sessionStorage` в браузъра се използват само локално на вашето устройство за офлайн кеш, езикови/валутни/темови настройки, координация между раздели и непрекъснатост при вход/повторно удостоверяване, докато не ги изчистите чрез настройките на браузъра или при изход/изтриване.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Местоположение на базата данни и международен трансфер",
          paragraphs: [
            "Основната база данни на Budget Force 365 се хоства чрез Supabase в региона West EU (Ирландия), Европейски съюз.",
            "Това потвърдено местоположение в ЕС (AWS `eu-west-1`) се отнася конкретно за основната база данни в Supabase. Други инфраструктурни компоненти — включително глобалната мрежа на Cloudflare (`budgetflows` Worker), услугите на Google APIs (Google Gemini API, Google OAuth, опционалният Google Drive `appDataFolder`), GitHub (GitHub Pages и опционалните криптирани артефакти в GitHub Actions), както и Revolut (при доброволно отваряне на външния линк) — работят глобално или могат да включват обработка извън България и Европейското икономическо пространство (ЕИП).",
            "Когато лични данни се обработват извън ЕИП от тези външни доставчици, съответните трансфери се уреждат от механизмите за защита, решенията за адекватност и условията за обработка на данни, поддържани от съответния доставчик.",
          ],
        },
        {
          id: "retention",
          heading: "8. Срок на съхранение, технически логове и изтриване на акаунт",
          paragraphs: [
            "Budget Force 365 използва технически и диагностични логове за осигуряване на сигурността, установяване на грешки и поддържане на нормалната работа на приложението.",
            "Сроковете за съхранение зависят от вида на информацията, използвания доставчик и приложимите настройки.",
            "Данните се съхраняват само доколкото е необходимо за съответната цел или за изпълнение на законово задължение.",
            "Активните записи в профила, финансовите данни и домашният инвентар се съхраняват в Supabase, докато не ги изтриете поотделно или не изтриете профила си трайно чрез `Настройки → Профил и изтриване`.",
          ],
          bullets: [
            "Платформени логове в Supabase (Auth, PostgreSQL, API и Edge Function логове): Системните диагностични логове и логовете за сигурност се управляват от платформата Supabase според оперативните настройки на доставчика. При изтриване на профила ви се премахват потребителският запис в Supabase Auth и данните на приложението, докато платформените логове на Supabase остават подчинени на сроковете на доставчика.",
            "Логове и защити в Cloudflare Worker (`budgetflows`): Стандартната диагностика на Worker се управлява от Cloudflare според неговите оперативни политики. Вградените защити в паметта на Worker имат кратко автоматично изтичане: 60 секунди за ограничителите на заявки по IP и потребител и 5 минути за защитата при неуспешно удостоверяване и кеша за идемпотентност на `request_id` (изчистват се автоматично при изтичане или освобождаване на работния процес).",
            "Записи за OCR и AI употреба: Индивидуалните технически записи (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) се съхраняват, докато профилът е активен, за отчитане на натрупващите се дневни UTC кредити за OCR, месечните календарни лимити и идемпотентността; неизползваните дневни OCR кредити изтичат в края на съответния UTC календарен месец без прехвърляне. При изтриване на акаунта всички индивидуални записи за употреба се изтриват окончателно, докато обобщените неперсонализирани броячи `ocr_global_usage_counters` остават за глобалните защити на услугата.",
            "Записи за защита срещу злоупотреби с OCR кредити и изтриване на акаунт: Минимален псевдонимизиран запис (HMAC-SHA256 идентификатор — псевдонимизирани лични данни, а не анонимни) и временно обвързване за възстановяване при неуспешно сканиране се съхраняват само до края на текущия UTC календарен месец плюс 24-часов технически буфер. Например запис от декември остава относим до 31 декември 23:59:59 UTC, става неактивен за изчисления на 1 януари 00:00 UTC и достига технически срок на изтичане на 2 януари 00:00 UTC. След като автоматичната задача за почистване бъде активирана и потвърдена в продукционна среда (задължително преди пускане на механизма), физическото изтриване е планирано да се извършва ежедневно в 02:15 UTC (което означава приблизително 2 часа и 15 минути след техническото изтичане, а не точно в 00:00 UTC), а отделната финализация на изтеклите криптографски ключове се изпълнява в 02:25 UTC. Обвързванията се премахват незабавно при успешно възстановяване на кредит, докато обвързванията за невъзстановени/успешни OCR сканирания може да останат временно до месечното изтичане и планираното физическо изтриване (без съхраняване на имейл в чист вид или съдържание на бележки). При изтриване на акаунт вашият профил в Supabase Auth, финансовите данни, инвентарът и стандартните индивидуални записи за OCR употреба се изтриват по съществуващия ред, като минимален псевдонимизиран запис може временно да остане до планираното му изтриване след изтичане. Повторната регистрация със същия имейл през същия UTC месец не нулира вече изразходваните OCR кредити, без потребителят да бъде трайно блокиран, като новите законни кредити продължават да се натрупват в следващите UTC дни. Архивирането в Google Drive не се засяга.",
            "Административни одит логове и записи за изтриване на акаунт: Таблицата `admin_audit_logs` няма автоматичен срок за изтриване по време; при изтриване на акаунт личните данни в нея (`target_email`, `previous_value`, `new_value`, `details`, `admin_email`) се анонимизират, като остава анонимизиран запис за одитна цялост. Работното състояние в `account_deletion_requests` (включително 15-минутното блокиране при неуспешни опити за парола) се изтрива при приключване на процеса, а `account_deletion_logs` пази еднопосочен HMAC-SHA256 криптографски маркер (псевдонимизирани лични данни, докато съществува ключът, заедно с метод на вход, индикатор за пробен период и времеви печат), за който понастоящем няма конфигурирано автоматично изтичане, с цел сигурност и одитна цялост.",
            "Криптирани архиви в GitHub Actions и изтеглени резервни копия: Ръчно задействаните AES-256-GCM криптирани архиви на базата данни в GitHub Actions (`budget-force-365-supabase-backup`) имат конфигуриран автоматичен срок за съхранение от 7 дни (`retention-days: 7`). Съществуващите архивни копия не се изтриват незабавно при изтриване на отделен акаунт; артефактите в GitHub Actions изтичат автоматично след 7 дни, а изтеглени локално от потребителя или Администратора на лични данни файлове (JSON/CSV/криптирани архиви) остават до ръчното им изтриване.",
            "Google Drive (`appDataFolder`) и локално съхранение в браузъра: Опционалните резервни копия в личния ви Google Drive (`appDataFolder`) остават под ваш изключителен контрол и не се изтриват автоматично при изтриване на акаунта в Budget Force 365. Данните в `localStorage` и `sessionStorage` остават на вашето устройство до изчистване при изход/изтриване или от настройките на браузъра.",
            "Ефект от изтриването на акаунта: Самообслужващото изтриване премахва окончателно профила в Supabase Auth, потребителския профил, финансовите записи, инвентара, файловете в Cloud Storage и индивидуалните записи за употреба след задължително повторно удостоверяване, при спазване на горепосочените анонимизирани административни одит записи, псевдонимизираните одит маркери за изтриване, временния псевдонимизиран запис срещу злоупотреби до планираното му изтриване след месечното изтичане (след активиране), сроковете за временни криптирани архиви и приложими законови изисквания.",
          ],
        },
        {
          id: "rights",
          heading: "9. Вашите права по GDPR и надзорен орган",
          paragraphs: [
            "Съгласно приложимото право имате право на достъп, корекция, експорт (JSON/CSV), ограничаване, право на възражение срещу обработване на основание легитимен интерес по чл. 21 от GDPR, оттегляне на опционално съгласие и искане за изтриване или трайно изтриване на акаунта чрез `Настройки → Профил и изтриване`. Всяко възражение или искане за изтриване се преценява индивидуално спрямо приложимите правни основания — възражението не отменя автоматично убедителни законови основания, а защитата срещу злоупотреби не означава автоматичен отказ на всяко искане за изтриване. За упражняване на правата си пишете на Васил Вършилов на vasil.varshilov@yahoo.com.",
            "Имате право да подадете жалба до местен надзорен орган в ЕС/ЕИП или до българския надзорен орган: Комисия за защита на личните данни (КЗЛД), уебсайт: https://cpdp.bg/, имейл: kzld@cpdp.bg, адрес: София 1592, бул. „Проф. Цветан Лазаров“ № 2, България. Забележка: Това е адресът на българския надзорен орган, а не адрес на разработчика.",
          ],
        },
        {
          id: "children",
          heading: "10. Защита на деца",
          paragraphs: [
            "Приложението е предназначено за лица над 18 години (или минималната възраст за цифрово съгласие, не по-малка от 16 години по GDPR). Не събираме съзнателно лични данни от деца.",
          ],
        },
        {
          id: "security",
          heading: "11. Мерки за сигурност",
          paragraphs: [
            "Прилагаме HTTPS криптиране, PostgreSQL Row-Level Security (RLS) политики, сървърна проверка на JWT токени за всяка OCR заявка, технически ограничители на честотата, повторно удостоверяване преди изтриване на акаунт, AES-256-GCM криптиране за архивните артефакти в GitHub Actions и пълна липса на Gemini API ключове в браузъра.",
          ],
        },
        {
          id: "changes",
          heading: "12. Промени в Политиката за поверителност",
          paragraphs: [
            "Можем да актуализираме тази Политика за поверителност при технически, оперативни или правни промени. Настоящата одобрена редакция е от 23 декември 2026 г. (`2026-12-23`). При последващи промени актуализираме датата на ревизия в приложението.",
          ],
        },
      ],
    },
    terms: {
      title: "Условия за ползване",
      subtitle: "Budget Force 365 — Условия за безплатната услуга и доброволна подкрепа",
      effectiveLabel: "Последна актуализация",
      versionLabel: "Версия",
      sections: [
        {
          id: "acceptance",
          heading: "1. Приемане на условията и данни за разработчика и доставчика на услугата",
          paragraphs: [
            "С регистрацията си, отметката за съгласие или продължаващото използване на Budget Force 365 приемате тези Условия за ползване (версия 2.0-community) и се запознавате с Политиката за поверителност.",
            "Разработчик и доставчик на услугата: Васил Вършилов. Budget Force 365 се разработва и предоставя от Васил Вършилов, физическо лице, установено в Пловдив, България, Европейски съюз. Имейл за кореспонденция, запитвания и правни уведомления: vasil.varshilov@yahoo.com. Поради статута на физическо лице на уебсайта не се публикува частен домашен адрес.",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Допустимост",
          paragraphs: [
            "Трябва да сте навършили 18 години (или пълнолетие според приложимото законодателство), за да използвате услугата.",
          ],
        },
        {
          id: "no-advice",
          heading: "3. Отказ от финансов, данъчен и правен съвет",
          paragraphs: [
            "Budget Force 365 е софтуерен инструмент за лична организация. Изчисленията, прогнозите, сметките за ток, OCR разпознаването и AI отговорите НЕ представляват финансов, счетоводен, данъчен или правен съвет.",
            "Вие оставате изцяло отговорни за проверката на сумите, данъчните задължения и финансовите си решения.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Регистрация и сигурност на профила",
          paragraphs: [
            "Вие носите отговорност за защитата на своята парола и Google сесия. Уведомете ни незабавно на vasil.varshilov@yahoo.com при съмнение за неоторизиран достъп.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Безплатна услуга и достъпни функционалности",
          paragraphs: [
            "Budget Force 365 се предоставя безплатно.",
            "Всички налични функционалности на приложението са достъпни без задължително плащане, при спазване на разумни технически ограничения на ресурсите. Това включва бюджетиране, разходи, приходи, спестявания, финансов календар и анализи, облачна синхронизация в Supabase, Домашен инвентар и Инвентар AI, AI чат и финансови анализи, импорт/експорт на архиви, опционално архивиране в Google Drive (`appDataFolder`) и Gemini OCR сканиране на касови бележки.",
          ],
          bullets: [
            "Няма задължителни плащания, платени абонаменти, автоматично подновяване или платено отключване на функции.",
            "Ако някога в бъдеще бъдат въведени платени услуги, те ще важат само занапред след предварително уведомление и нови Условия, без ретроактивно таксуване.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Доброволна финансова подкрепа (Revolut)",
          paragraphs: [
            "Budget Force 365 включва опционален прозорец „Подкрепи ме!“ с линк и QR код към Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`), за да могат желаещите потребители да направят доброволна финансова подкрепа за развитието и поддръжката на проекта.",
          ],
          bullets: [
            "Подкрепата е напълно доброволна и не е необходима за използване на приложението.",
            "Тя е независима от достъпа до приложението, не е абонаментна по подразбиране и не създава автоматични или периодични задължения за плащане.",
            "Подкрепата НЕ представлява покупка на допълнителни функции, не увеличава OCR или AI квотите и не предоставя приоритетен достъп.",
            "Подкрепата представлява доброволна финансова подкрепа, а не данъчно признато благотворително дарение.",
            "Подкрепата не гарантира разработването на конкретни бъдещи функции или непрекъсната наличност на услугата.",
            "Последването на Revolut линка или QR кода ви извежда извън Budget Force 365 към платформата на Revolut и нейните условия.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Технически ресурсни и OCR ограничения",
          paragraphs: [
            "Сканирането на касови бележки чрез Gemini (включително натрупващите се дневни UTC кредити за сканиране с календарен месечен максимум и глобалните дневни/месечни защити) и AI функционалностите подлежат на технически ресурсни ограничения и аварийни защити.",
            "Тези ограничения защитават наличността на услугата и предотвратяват прекомерното потребление на външни API ресурси. Те са технически предпазни мерки, а не търговски абонаментни ограничения.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Ограничения на OCR и AI точността",
          paragraphs: [
            "Автоматичното разпознаване на касови бележки (Tesseract / Google Gemini) може да допусне грешки при неясни снимки. Винаги проверявайте извлечените суми преди запис.",
          ],
        },
        {
          id: "user-data",
          heading: "9. Собственост върху вашите данни",
          paragraphs: [
            "Вие запазвате пълната собственост върху всички свои финансови записи, бележки, архиви и инвентар.",
          ],
        },
        {
          id: "acceptable-use",
          heading: "10. Допустима употреба и защита от злоупотреби",
          paragraphs: [
            "Забранява се заобикалянето на JWT защитата, манипулирането на `request_id`, автоматизираното натоварване на Cloudflare Worker и злоупотребата със споделените API ресурси.",
          ],
        },
        {
          id: "google-drive",
          heading: "11. Условия за Google Drive архивиране",
          paragraphs: [
            "Резервните копия използват единствено скритата папка `appDataFolder` и се подчиняват на условията и пространството във вашия Google акаунт.",
          ],
        },
        {
          id: "termination-user",
          heading: "12. Изтриване на акаунт от потребителя",
          paragraphs: [
            "Можете да изтриете профила си по всяко време в `Настройки → Профил и изтриване` след задължително повторно удостоверяване и изрично потвърждение. Действието изтрива трайно потребителския запис в Supabase Auth, профила, финансовите данни, инвентара, файловете и индивидуалните логове за употреба; външните копия във вашия Google Drive (`appDataFolder`) или локално изтеглените архиви остават под ваш контрол, а временните криптирани архивни артефакти в GitHub Actions изтичат след 7 дни. Историята на приетите Условия се запазва без презаписване на стари записи до изтриването на профила.",
          ],
        },
        {
          id: "termination-operator",
          heading: "13. Спиране на достъпа при злоупотреба",
          paragraphs: [
            "Можем да ограничим достъпа или да активираме техническо спиране на OCR при атаки по сигурността, злоупотреба с квоти или нарушение на тези Условия.",
          ],
        },
        {
          id: "availability",
          heading: "14. Наличност на услугата",
          paragraphs: [
            "Услугата зависи от GitHub Pages, Supabase, Cloudflare и Google APIs и се предоставя като безплатна услуга без гарантиран SLA.",
          ],
        },
        {
          id: "warranty",
          heading: "15. Отказ от гаранции",
          paragraphs: [
            "Доколкото законът позволява, приложението се предоставя „КАКТО Е“ и „КАКТО Е НАЛИЧНО“ без изрични или подразбиращи се гаранции.",
          ],
        },
        {
          id: "liability",
          heading: "16. Ограничение на отговорността",
          paragraphs: [
            "Разработчикът и доставчикът на услугата не носи отговорност за косвени финансови щети от грешки при бюджетиране или OCR разпознаване, при запазване на задължителните права на потребителите по българското и европейското право.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Приложимо право и спорове",
          paragraphs: [
            "Настоящите Условия за ползване се уреждат от законодателството на Република България.",
            "Разработчикът и доставчикът на услугата на Budget Force 365 е установен в Пловдив, България.",
            "Възникналите спорове се разрешават от компетентните съдилища съгласно приложимото законодателство, като се запазват всички задължителни права на потребителите.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Промени в условията",
          paragraphs: [
            "Можем да актуализираме тези Условия с нова версия (`2.0-community` или по-нова), без да презаписваме предходната история на дадено съгласие. Настоящата редакция е от 20 декември 2026 г. (`2026-12-20`).",
          ],
        },
        {
          id: "contact",
          heading: "19. Контакти за правни уведомления",
          paragraphs: [
            "За правни уведомления, въпроси за Условията за ползване, поддръжка и обратна връзка: Васил Вършилов, Пловдив, България, имейл: vasil.varshilov@yahoo.com.",
          ],
        },
      ],
    },
  },
  de: {
    privacy: {
      title: "Datenschutzerklärung",
      subtitle: "Budget Force 365 — Kostenlose Privatfinanzen, Hausinventar & Cloud-Sync",
      effectiveLabel: "Zuletzt aktualisiert",
      versionLabel: "Version",
      sections: [
        {
          id: "controller",
          heading: "1. Verantwortlicher und Kontaktdaten",
          paragraphs: [
            "Budget Force 365 wird von Vasil Varshilov, einer natürlichen Person mit Sitz in Plovdiv, Bulgarien, Europäische Union, entwickelt und bereitgestellt; er handelt als Verantwortlicher für die über die Anwendung verarbeiteten personenbezogenen Daten.",
            "Korrespondenz- und Datenschutzkontakt: Vasil Varshilov, Plovdiv, Bulgarien — E-Mail: vasil.varshilov@yahoo.com. Da der Verantwortliche eine natürliche Person ist, wird auf dieser Website keine private Wohnanschrift veröffentlicht. Diese E-Mail-Adresse dient für Datenschutzanfragen, DSGVO-Ersuchen, Kontolöschungs-Support, Feedback und rechtliche Mitteilungen. Datenschutzbeauftragter (DSB): Nicht anwendbar (kein gesetzlich bestellter DSB).",
          ],
        },
        {
          id: "scope",
          heading: "2. Geltungsbereich und Systemarchitektur",
          paragraphs: [
            "Diese Datenschutzerklärung erläutert die Verarbeitung personenbezogener Daten bei Nutzung der kostenlosen Web-App auf GitHub Pages, Anmeldung über Supabase Authentication (E-Mail/Passwort oder Google-Login), Synchronisation mit Supabase PostgreSQL und Cloud Storage, optionaler Google-Drive-Sicherung, Beleg-OCR über Cloudflare Worker (`budgetflows`) und Google Gemini API sowie dem optionalen externen Revolut-Unterstützungslink.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Verarbeitete Datenkategorien",
          paragraphs: [
            "Wir verarbeiten nur Daten, die für Ihre aktiv genutzten Funktionen erforderlich sind:",
          ],
          bullets: [
            "Kontodaten: E-Mail-Adresse, Anzeigename, Anmeldeanbieter (E-Mail/Passwort oder Google OAuth), interne Rolle sowie akzeptierte Version, Zeitpunkt Ihrer Zustimmung und Einwilligungshistorie.",
            "Finanzdaten: Budgets, Einnahmen, Ausgaben, Sparziele, wiederkehrende Regeln, Einkaufslisten, Stromberechnungen und Benachrichtigungen.",
            "Hausinventar: Inventarartikel, Räume, Kategorien, Kaufdaten, Garantien und Fotos in Supabase Cloud Storage.",
            "Belegbilder, OCR & KI-Anfragen: Hochgeladene Belege, erkannte Texte/Positionen, KI-Anfragen und eindeutige Anfrage-IDs (`request_id`) für technische Quoten- und Idempotenzprüfungen.",
            "Lokaler Speicher & Sicherheitsdaten: `localStorage` und `sessionStorage` für Offline-Betrieb und Präferenzen sowie Nutzungszähler, Rate-Limit-, Sicherheits- und Prüfprotokolle in Supabase und Cloudflare Worker.",
            "OCR-Missbrauchsschutzdaten (Pseudonymisierte personenbezogene Daten): Bei Aktivierung des Mechanismus werden begrenzte pseudonymisierte Daten verarbeitet, um ein Zurücksetzen verbrauchter OCR-Guthaben durch Kontolöschung und Neuregistrierung zu verhindern: eine schlüsselbasierte HMAC-SHA256-Kennung aus der normalisierten E-Mail-Adresse (gemäß DSGVO pseudonymisierte, nicht anonyme Daten), Schlüsselversion, UTC-Abrechnungsmonat, ursprünglicher Starttag der Guthabenansammlung, monatlich verbrauchte OCR-Anzahl, Ablauf- und Aktualisierungszeitstempel sowie vorübergehende Anfrage-Zuordnungen für sichere Erstattungen bei Fehlern. Klartext-E-Mail-Adressen, Namen, Belegbilder oder -inhalte, Finanztransaktionen, IP-Adressen oder Geräte-Fingerabdrücke werden in diesen Schutzdatensätzen nicht gespeichert.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Zwecke und Rechtsgrundlagen nach DSGVO",
          paragraphs: [
            "Gemäß Art. 6 Abs. 1 DSGVO stützt sich die Verarbeitung auf folgende Grundlagen:",
          ],
          bullets: [
            "Vertrag / Dienstbereitstellung (Art. 6 Abs. 1 lit. b): Login, Google-Anmeldung, Cloud-Sync, Finanzberechnungen, Hausinventar, KI-Analysen und vom Nutzer ausgelöste OCR-Scans.",
            "Einwilligung (Art. 6 Abs. 1 lit. a): Optionale Verknüpfung von Google Drive (`appDataFolder`) und Bestätigung der Nutzungsbedingungen.",
            "Berechtigtes Interesse (Art. 6 Abs. 1 lit. f): Schutz des OCR-Workers vor Missbrauch, technische Nutzungslimits, IP-/Nutzer-Rate-Limiting, Sicherheits-/Löschprotokolle (einschließlich pseudonymisierter Löschprotokolle), Verhinderung der erneuten Zuweisung bereits verbrauchter monatlicher OCR-Guthaben, Schutz gemeinsamer Kapazitäten der kostenlosen Community-Nutzung, Begrenzung einer unfairen Erschöpfung globaler OCR-Limits und Kostenkontrolle für ressourcenintensive KI-Verarbeitung.",
            "Rechtliche Verpflichtung (Art. 6 Abs. 1 lit. c): Einhaltung zwingender Vorschriften nach bulgarischem und EU-Recht.",
          ],
        },
        {
          id: "processors",
          heading: "5. Technische Dienstleister & externer Revolut-Link",
          paragraphs: [
            "Budget Force 365 verkauft keine Daten. Zum Einsatz kommen folgende Dienstleister:",
          ],
          bullets: [
            "GitHub Pages & GitHub Actions: Statisches Web-Hosting sowie manuell durch den Verantwortlichen gestartete, verschlüsselte Datenbank-Backup-Workflows mit zeitlich begrenzten verschlüsselten Artefakten.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Konten, RLS-geschützte Finanz-/Inventardaten, technische Nutzungszähler, Admin-Prüfprotokolle und Anhänge.",
            "Cloudflare Worker (`budgetflows`): Prüft Supabase-JWTs, technische OCR-Guthaben/Limits und Rate-Limits und leitet Anfragen geschützt an Google Gemini weiter, ohne API-Schlüssel im Browser preiszugeben.",
            "Google Gemini API: Verarbeitet übermittelte Belegbilder und KI-Anfragen ausschließlich zur strukturierten Ausgabe gemäß den API-Bedingungen von Google.",
            "Google Drive API (Optional): Speichert Backups auf Ihren Wunsch ausschließlich im verborgenen `appDataFolder` Ihres Google Drive.",
            "Revolut (Optionale freiwillige Unterstützung): Freiwillige finanzielle Unterstützung über Revolut (`revolut.me/vasilvarshilov`) ist völlig optional und unabhängig vom App-Zugang. Beim Klick auf den Revolut-Link oder Scannen des QR-Codes verlassen Sie Budget Force 365. Revolut verarbeitet Zahlungsdaten nach eigenen Richtlinien; Budget Force 365 erhebt oder speichert keine Karten- oder Bankdaten und macht keine Angaben zu internen Revolut-Anzeigen beim Empfänger.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Keine Werbe-Tracker & Browser-Speicher",
          paragraphs: [
            "Budget Force 365 bindet ausdrücklich kein Google Analytics, kein Meta Pixel, kein Mixpanel und keine Werbe-SDKs oder Tracking-Cookies ein.",
            "`localStorage` und `sessionStorage` dienen ausschließlich lokal auf Ihrem Gerät dem Offline-Cache, Sprache/Währung/Design und der Anmelde-/Reauth-Kontinuität, bis sie durch Sie, den Browser oder bei Abmeldung/Kontolöschung geleert werden.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Datenbankregion & Internationale Datenübermittlungen",
          paragraphs: [
            "Die primäre Datenbank von Budget Force 365 wird über Supabase in der Region West EU (Irland), Europäische Union (AWS `eu-west-1`), gehostet.",
            "Dieser bestätigte EU-Standort gilt ausschließlich für die primäre Supabase-Datenbank. Andere genutzte Dienste — darunter das globale Cloudflare-Netzwerk (`budgetflows` Worker), Google APIs (Google Gemini API, Google OAuth, optional Google Drive `appDataFolder`), GitHub (GitHub Pages und optionale verschlüsselte GitHub-Actions-Backups) sowie Revolut (bei freiwilligem Öffnen des externen Links) — betreiben globale Infrastruktur oder verarbeiten Daten möglicherweise außerhalb Bulgariens und des EWR.",
            "Soweit personenbezogene Daten von diesen Drittanbietern außerhalb des EWR verarbeitet werden, unterliegen etwaige Übermittlungen den vom jeweiligen Anbieter bereitgestellten Schutzmechanismen, Angemessenheitsbeschlüssen und Datenverarbeitungsbedingungen.",
          ],
        },
        {
          id: "retention",
          heading: "8. Speicherdauer, technische Protokolle, Backups & Kontolöschung",
          paragraphs: [
            "Budget Force 365 verwendet technische und diagnostische Protokolle zur Gewährleistung der Sicherheit, zur Fehlererkennung und zur Aufrechterhaltung des ordnungsgemäßen Betriebs. Die Aufbewahrungsfristen richten sich nach der Art der Information, dem jeweiligen Anbieter und den geltenden Konfigurationseinstellungen. Daten werden nur so lange gespeichert, wie es für den jeweiligen Zweck oder zur Erfüllung gesetzlicher Pflichten erforderlich ist.",
            "Aktive Kontodaten, Finanzbuchungen und das Hausinventar bleiben in Supabase gespeichert, bis Sie einzelne Einträge oder Ihr Konto unter `Einstellungen → Konto & Löschung` endgültig löschen.",
          ],
          bullets: [
            "Supabase-Plattformprotokolle (Auth-, PostgreSQL-, API- & Edge-Function-Logs): Plattformseitige Diagnose- und Sicherheitsprotokolle unterliegen den betrieblichen Aufbewahrungsvorgaben von Supabase. Bei einer Kontolöschung werden Ihr Auth-Benutzer und Ihre App-Daten entfernt; Plattformprotokolle unterliegen weiterhin den Anbieterfristen.",
            "Cloudflare Worker (`budgetflows`) & flüchtige Schutzspeicher: Ausführungsdiagnosen folgen den Cloudflare-Betriebsfristen. In-Memory-Schutzfenster laufen automatisch kurzfristig ab: 60 Sekunden für IP-/Nutzer-Limits sowie 5 Minuten für Auth-Fehler-Drosselung und `request_id`-Idempotenzcache.",
            "OCR- & KI-Nutzungsdaten: Nutzerbezogene Nutzungsdatensätze (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) dienen der Berechnung täglicher UTC-OCR-Guthaben, Monatslimits und Idempotenz (ungenutzte Guthaben verfallen zum Monatsende ohne Übertrag). Bei Kontolöschung werden alle nutzerbezogenen Datensätze gelöscht; aggregierte Zähler ohne Personenbezug (`ocr_global_usage_counters`) bleiben für globale Limits erhalten.",
            "OCR-Missbrauchsschutz-Datensätze & Kontolöschung: Ein minimaler pseudonymisierter Datensatz (HMAC-SHA256-E-Mail-Kennung — pseudonymisierte personenbezogene Daten, nicht anonym) sowie eine vorübergehende Erstattungszuordnung werden nur bis zum Ende des laufenden UTC-Kalendermonats zuzüglich 24 Stunden technischer Pufferzeit für berechtigte Fehlererstattungen gespeichert. Beispiel: Ein Eintrag aus Dezember bleibt bis 31. Dezember 23:59:59 UTC relevant, wird am 1. Januar 00:00 UTC inaktiv und erreicht am 2. Januar 00:00 UTC sein technisches Ablaufdatum. Sobald der automatische Bereinigungslauf in der Produktion aktiviert und verifiziert ist (zwingend vor Einschaltung der Durchsetzung), erfolgt die physische Löschung täglich geplant um 02:15 UTC (etwa 2 Stunden und 15 Minuten nach dem technischen Ablaufdatum und nicht exakt um 00:00 UTC); die getrennte Finalisierung abgelaufener kryptografischer Schlüssel läuft um 02:25 UTC. Erstattungszuordnungen werden bei erfolgreicher Erstattung sofort gelöscht; Zuordnungen für nicht erstattete/erfolgreiche OCR-Scans können vorübergehend bis zum monatlichen Ablauf und der geplanten physischen Löschung verbleiben (ohne Klartext-E-Mail oder Beleginhalte). Bei einer Kontolöschung werden Konto, Finanzdaten, Inventar und reguläre nutzerbezogene OCR-Nutzungsdaten wie bisher entfernt; ein minimaler pseudonymisierter Schutzdatensatz kann vorübergehend bis zur geplanten Löschung nach Ablauf verbleiben. Eine Neuregistrierung mit derselben E-Mail im selben UTC-Monat setzt bereits verbrauchte OCR-Guthaben nicht zurück; Nutzer werden nicht dauerhaft gesperrt und erhalten an den folgenden UTC-Tagen regulär neue Guthaben. Google-Drive-Backups bleiben unberührt.",
            "Admin- & Lösch-Auditprotokolle: `admin_audit_logs` hat keine zeitliche Ablaufautomatik; bei Kontolöschung werden personenbezogene Felder anonymisiert. Flüchtige Statusdaten in `account_deletion_requests` (inkl. 15-minütiger Reauth-Sperre) werden nach Abschluss gelöscht, während `account_deletion_logs` einen einseitigen, schlüsselbasierten HMAC-SHA256-Tombstone (pseudonymisierte personenbezogene Daten, solange der Schlüssel besteht, samt Anmeldemethode, Test-Indikator und Zeitstempel) ohne derzeit konfigurierte automatische Löschfrist zur Sicherheitsintegrität speichert.",
            "GitHub-Actions-Backups & heruntergeladene Sicherungen: Manuell ausgelöste AES-256-GCM-verschlüsselte Datenbank-Backups als GitHub-Actions-Artefakt (`budget-force-365-supabase-backup`) sind mit automatischer Löschung nach 7 Tagen (`retention-days: 7`) konfiguriert. Bestehende Backups werden bei Kontolöschung nicht sofort gelöscht; GitHub-Artefakte verfallen nach 7 Tagen, während lokal von Nutzer oder Verantwortlichem heruntergeladene Exporte/Backups bis zur manuellen Entfernung bestehen bleiben.",
            "Google Drive (`appDataFolder`) & Browser-Speicher: Backups in Ihrem Google Drive (`appDataFolder`) bleiben unter Ihrer Kontrolle und werden bei Kontolöschung nicht automatisch gelöscht. Lokale Browserdaten bleiben bis zur Bereinigung erhalten.",
          ],
        },
        {
          id: "rights",
          heading: "9. Ihre Rechte nach DSGVO & Aufsichtsbehörde",
          paragraphs: [
            "Sie haben das Recht auf Auskunft, Berichtigung, Export (JSON/CSV), Einschränkung, Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen gemäß Art. 21 DSGVO, Widerruf von Einwilligungen sowie Löschung bzw. dauerhafte Kontolöschung unter `Einstellungen → Konto & Löschung`. Jeder Widerspruch und jedes Löschersuchen wird im Einzelfall anhand der geltenden Rechtsgrundlagen geprüft; ein Widerspruch setzt zwingende schutzwürdige Gründe nicht automatisch außer Kraft, und Missbrauchsschutz rechtfertigt nicht pauschal die Ablehnung jedes Löschersuchens. Kontakt: Vasil Varshilov, vasil.varshilov@yahoo.com.",
            "Beschwerderecht bei Ihrer lokalen EU-/EWR-Aufsichtsbehörde oder bei der bulgarischen Aufsichtsbehörde: Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), Website: https://cpdp.bg/, E-Mail: kzld@cpdp.bg, Anschrift: 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgarien. Hinweis: Dies ist die offizielle Anschrift der bulgarischen Aufsichtsbehörde, nicht die Anschrift des Entwicklers.",
          ],
        },
        {
          id: "children",
          heading: "10. Minderjährige",
          paragraphs: [
            "Das Angebot richtet sich an Personen ab 18 Jahren (mindestens 16 Jahre gemäß DSGVO).",
          ],
        },
        {
          id: "security",
          heading: "11. Sicherheitsmaßnahmen",
          paragraphs: [
            "Wir setzen HTTPS, PostgreSQL Row-Level Security (RLS), JWT-Prüfung bei jedem OCR-Aufruf, technische Ratenbegrenzungen, erneute Authentifizierung vor der Kontolöschung, AES-256-GCM-Verschlüsselung für Backup-Artefakte und serverseitigen Schutz aller API-Schlüssel ein.",
          ],
        },
        {
          id: "changes",
          heading: "12. Änderungen dieser Datenschutzerklärung",
          paragraphs: [
            "Diese geprüfte Fassung trägt das Datum 23. Dezember 2026 (`2026-12-23`). Künftige Änderungen aktualisieren die Versionskennung und das Revisionsdatum in der App.",
          ],
        },
      ],
    },
    terms: {
      title: "Nutzungsbedingungen",
      subtitle: "Budget Force 365 — Kostenlose Nutzung & freiwillige Unterstützung",
      effectiveLabel: "Zuletzt aktualisiert",
      versionLabel: "Version",
      sections: [
        {
          id: "acceptance",
          heading: "1. Zustimmung zu den Bedingungen & Angaben zum Entwickler und Dienstanbieter",
          paragraphs: [
            "Mit Registrierung, Aktivierung der Zustimmungs-Checkbox oder weiterer Nutzung akzeptieren Sie diese Nutzungsbedingungen (Version 2.0-community) und nehmen die Datenschutzerklärung zur Kenntnis.",
            "Entwickler und Dienstanbieter: Vasil Varshilov. Budget Force 365 wird von Vasil Varshilov, einer natürlichen Person mit Sitz in Plovdiv, Bulgarien, Europäische Union, entwickelt und bereitgestellt. Kontakt: vasil.varshilov@yahoo.com. Da der Entwickler und Dienstanbieter eine natürliche Person ist, wird keine private Wohnanschrift veröffentlicht.",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Nutzungsberechtigung",
          paragraphs: [
            "Sie müssen mindestens 18 Jahre alt bzw. voll geschäftsfähig sein.",
          ],
        },
        {
          id: "no-advice",
          heading: "3. Keine Finanz-, Steuer- oder Rechtsberatung",
          paragraphs: [
            "Budget Force 365 ist ein reines Organisationswerkzeug. Berechnungen, Sparprognosen, Beleg-OCR und KI-Antworten stellen keine Finanz-, Anlage-, Steuer- oder Rechtsberatung dar.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Kontoregistrierung und Sicherheit",
          paragraphs: [
            "Schützen Sie Ihre Zugangsdaten und Google-Anmeldung vertraulich. Melden Sie unbefugte Zugriffe bitte an vasil.varshilov@yahoo.com.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Kostenlose Nutzung & Funktionsumfang",
          paragraphs: [
            "Budget Force 365 wird kostenlos zur Verfügung gestellt.",
            "Alle bestehenden Funktionen stehen ohne verpflichtende Zahlung im Rahmen angemessener technischer Ressourcenlimits zur Verfügung: Budgets, Ausgaben, Einnahmen, Sparziele, Finanzkalender/Analysen, Supabase-Cloud-Sync, Hausinventar und Inventar-KI, KI-Chat/Auswertungen, Archiv-Import/-Export, optionales Google-Drive-Backup (`appDataFolder`) sowie Gemini-Beleg-OCR.",
          ],
          bullets: [
            "Es bestehen keine Pflichtzahlungen, kostenpflichtigen Abonnements, automatischen Verlängerungen oder bezahlten Freischaltungen.",
            "Sollten künftig optionale kostenpflichtige Angebote eingeführt werden, gelten diese ausschließlich nach vorheriger Ankündigung und ohne rückwirkende Berechnung.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Freiwillige finanzielle Unterstützung (Revolut)",
          paragraphs: [
            "Über das optionale Fenster „Unterstützen Sie mich!“ verlinkt Budget Force 365 auf Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`), damit zufriedene Nutzer die Weiterentwicklung freiwillig finanziell unterstützen können.",
          ],
          bullets: [
            "Die Unterstützung ist freiwillig, unabhängig vom App-Zugang und für die Nutzung nicht erforderlich.",
            "Sie ist standardmäßig nicht wiederkehrend und begründet kein Abonnement und keine automatische Zahlungspflicht.",
            "Sie kauft keine zusätzlichen Funktionen, erhöht keine OCR- oder KI-Limits und gewährt keinen Vorrangzugang.",
            "Es handelt sich um freiwillige finanzielle Unterstützung und nicht um eine steuerlich absetzbare Spende.",
            "Sie begründet keinen Anspruch auf bestimmte künftige Funktionen oder unterbrechungsfreien Betrieb.",
            "Der Revolut-Link führt zu einer externen Plattform unter den Bedingungen von Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Technische Ressourcen- und OCR-Limits",
          paragraphs: [
            "Das Gemini-gestützte Beleg-Scanning (einschließlich täglich anwachsender UTC-Scan-Guthaben mit kalendermonatlichem Höchstlimit sowie globaler Tages-/Monatsschwellen) unterliegt technischen Nutzungslimits und Notfallschutzmechanismen.",
            "Diese Limits sichern die Verfügbarkeit und verhindern übermäßigen API-Verbrauch. Sie sind rein technische Schutzmaßnahmen und keine kommerziellen Abonnementbeschränkungen.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Grenzen der Beleg-OCR und KI",
          paragraphs: [
            "Automatisierte Texterkennung kann bei unscharfen Belegen Fehler enthalten. Prüfen Sie erkannte Beträge stets vor dem Speichern.",
          ],
        },
        {
          id: "user-data",
          heading: "9. Eigentum an Ihren Daten",
          paragraphs: [
            "Alle eingegebenen Finanz-, Beleg- und Inventardaten bleiben Ihr Eigentum.",
          ],
        },
        {
          id: "acceptable-use",
          heading: "10. Zulässige Nutzung",
          paragraphs: [
            "Das Umgehen von JWT-Prüfungen, das Wiederverwenden von `request_id` sowie automatisierte Angriffe auf den Cloudflare Worker sind untersagt.",
          ],
        },
        {
          id: "google-drive",
          heading: "11. Google-Drive-Backup",
          paragraphs: [
            "Backups nutzen ausschließlich den geschützten `appDataFolder`-Bereich Ihres Google Drive gemäß den Google-Nutzungsbedingungen.",
          ],
        },
        {
          id: "termination-user",
          heading: "12. Kontolöschung durch den Nutzer",
          paragraphs: [
            "Sie können Ihr Konto jederzeit unter `Einstellungen → Konto & Löschung` nach erneuter Authentifizierung unwiderruflich löschen. Dabei werden Ihre Supabase-Auth-Identität, Ihr Profil, Finanzdaten, Inventar, Speicherobjekte und Nutzungsprotokolle gelöscht; externe Google-Drive-Backups (`appDataFolder`) und lokale Exporte bleiben unter Ihrer Kontrolle, und verschlüsselte GitHub-Actions-Backups verfallen nach 7 Tagen.",
          ],
        },
        {
          id: "termination-operator",
          heading: "13. Sperrung bei Missbrauch",
          paragraphs: [
            "Bei Sicherheitsverstößen oder technischem API-Missbrauch behalten wir uns eine Kontosperrung vor.",
          ],
        },
        {
          id: "availability",
          heading: "14. Verfügbarkeit",
          paragraphs: [
            "Die Verfügbarkeit hängt von GitHub Pages, Supabase, Cloudflare und Google APIs ab und erfolgt ohne garantiertes SLA.",
          ],
        },
        {
          id: "warranty",
          heading: "15. Gewährleistungsausschluss",
          paragraphs: [
            "Soweit gesetzlich zulässig, erfolgt die Bereitstellung „wie besehen“ ohne weitergehende Garantien.",
          ],
        },
        {
          id: "liability",
          heading: "16. Haftungsbeschränkung",
          paragraphs: [
            "Keine Haftung des Entwicklers und Dienstanbieters für mittelbare finanzielle Schäden aus Budgetierungs- oder OCR-Abweichungen, vorbehaltlich zwingender Verbraucherschutzrechte nach bulgarischem und EU-Recht.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Anwendbares Recht & Streitbeilegung",
          paragraphs: [
            "Diese Nutzungsbedingungen unterliegen den Gesetzen der Republik Bulgarien.",
            "Der Entwickler und Dienstanbieter von Budget Force 365 hat seinen Sitz in Plovdiv, Bulgarien.",
            "Etwaige Streitigkeiten werden von den zuständigen Gerichten nach dem anwendbaren Recht entschieden, ohne zwingende Verbraucherrechte einzuschränken.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Änderungen der Bedingungen",
          paragraphs: [
            "Aktualisierungen erfolgen über eine neue Versionskennung (`2.0-community` oder neuer), ohne frühere Einwilligungsdaten zu überschreiben. Stand dieser Fassung: 20. Dezember 2026 (`2026-12-20`).",
          ],
        },
        {
          id: "contact",
          heading: "19. Rechtlicher Kontakt",
          paragraphs: [
            "Für rechtliche Mitteilungen, Datenschutzanfragen, Support und Rückfragen zu den Nutzungsbedingungen: Vasil Varshilov, Plovdiv, Bulgarien, E-Mail: vasil.varshilov@yahoo.com.",
          ],
        },
      ],
    },
  },
};
