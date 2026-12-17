import type { LocaleLegalBundle } from "./legalTypes";

export const LEGAL_BUNDLES_PRIMARY: Record<"en" | "bg" | "de", LocaleLegalBundle> = {
  en: {
    privacy: {
      title: "Privacy Policy",
      subtitle: "Budget Force 365 — Free Personal Finance, Household Inventory & Cloud Sync",
      effectiveLabel: "Review / Publication Date",
      versionLabel: "Version",
      placeholderBanner:
        "Operator & Configuration Notice: Budget Force 365 is operated by an individual (Vasil Varshilov, Bulgaria, EU; no registered company exists). Bracketed [PLACEHOLDER: ...] fields below mark remaining operational details (such as exact Supabase database region, formal correspondence address if required, and log retention specifics) to be finalized before formal legal approval.",
      sections: [
        {
          id: "controller",
          heading: "1. Data Controller & Contact Details",
          paragraphs: [
            "Budget Force 365 is operated by Vasil Varshilov, acting as an Individual / Natural Person based in Bulgaria, European Union. No registered commercial company, registration number, or VAT entity currently exists.",
            "For privacy inquiries, GDPR requests, or data access/erasure questions, contact vasil.varshilov13@gmail.com. Formal postal correspondence address (if required): [PLACEHOLDER: Formal Correspondence Address, Bulgaria, European Union]. Data Protection Officer (DPO): Not applicable (no statutory DPO appointed; direct contact at vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Scope & Application Architecture",
          paragraphs: [
            "This Privacy Policy explains how Budget Force 365 collects, processes, stores, and protects personal data when you use our free web application hosted on GitHub Pages, authenticate via Supabase Authentication (email/password or Google Login), synchronize data with Supabase PostgreSQL and Supabase Cloud Storage, optionally connect Google Drive for personal backups, scan receipts via our Cloudflare Worker (`budgetflows`) and Google Gemini API, or optionally follow the external Revolut link for voluntary support.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categories of Personal Data Processed",
          paragraphs: [
            "We process only the categories of data required for the application features you actively use:",
          ],
          bullets: [
            "Account & Identity Data: Email address, display name, authentication method (email/password or Google OAuth metadata), internal account role, accepted Terms of Service version and timestamp, and existing account history fields.",
            "Financial & Household Records: Monthly budgets, income entries, expenses, savings goals, recurring templates, shopping checklists, electricity calculations, and notifications.",
            "Home Inventory Data: Household inventory items, categories, rooms, purchase details, warranty information, and item photos stored in Supabase Cloud Storage.",
            "Receipt Images, OCR & AI Prompts: Receipt photos uploaded or scanned, extracted merchant/line-item text, AI assistant/analysis prompts, and unique request identifiers used for technical quota checks and idempotency.",
            "Local Browser & Technical Security Data: `localStorage` and `sessionStorage` keys for offline continuity, language/currency preferences, and transient IP/rate-limit/audit logs in Supabase and Cloudflare Worker security middleware.",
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
            "Consent (Art. 6(1)(a)): Explicitly connecting your optional Google Drive account via OAuth (`appDataFolder` scope) and confirming your Terms acceptance during registration or document updates.",
            "Legitimate Interests (Art. 6(1)(f)): Protecting the Cloudflare Worker OCR endpoint against automated abuse, enforcing technical usage limits and IP/user rate limits, preventing duplicate quota consumption, and maintaining security/audit integrity.",
            "Legal Obligation (Art. 6(1)(c)): Complying with mandatory obligations under applicable European Union and Bulgarian law.",
          ],
        },
        {
          id: "processors",
          heading: "5. Infrastructure Subprocessors & External Revolut Link",
          paragraphs: [
            "Budget Force 365 does not sell your personal data. Technical processing relies on the following infrastructure providers:",
          ],
          bullets: [
            "GitHub Pages (Static Web Hosting): Delivers static application assets; GitHub may record standard HTTP connection metadata.",
            "Supabase (Authentication, PostgreSQL & Cloud Storage): Hosts user authentication, Row-Level Security (RLS) protected financial/inventory data, usage counters, security logs, and uploaded receipt/inventory storage objects.",
            "Cloudflare Worker (`budgetflows`): Verifies Supabase JWT tokens, checks server-side technical OCR limits and global safety counters, applies rate limiting, and proxies receipt payloads securely to Google Gemini without exposing API keys in the browser.",
            "Google Gemini API: Processes user-submitted receipt images, AI financial queries, and inventory prompts strictly to return structured results under Google's API terms.",
            "Google Drive API (Optional): When explicitly authorized by you, saves and restores personal backup archives exclusively inside your private hidden `appDataFolder` scope.",
            "Revolut (Optional External Voluntary Support): Voluntary financial support via Revolut (`revolut.me/vasilvarshilov`) is completely optional. When you click the Revolut button or scan the QR code, you leave Budget Force 365 and interact directly with Revolut. Revolut processes payment information strictly according to its own privacy policy and terms; Budget Force 365 never collects, views, or stores payment card or banking credentials, and makes no claims regarding what payment-related information Revolut may display to the recipient.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. No Advertising Trackers & Local Browser Storage",
          paragraphs: [
            "Budget Force 365 strictly does not include Google Analytics, Meta Pixel, Mixpanel, third-party advertising SDKs, cross-site behavioral tracking cookies, or data broker integrations.",
            "Browser `localStorage` and `sessionStorage` are used exclusively for offline state caching, UI preferences (language, theme, currency), cross-tab sync coordination, and OAuth/reauthentication continuity.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. International Data Transfers",
          paragraphs: [
            "Your data may be processed in Supabase database region [PLACEHOLDER: Primary Supabase Database Region], across Cloudflare's global edge network, and by Google APIs. Where personal data is transferred outside the EEA/UK, transfers rely on EU Standard Contractual Clauses (SCCs) or recognized adequacy mechanisms maintained by those providers.",
          ],
        },
        {
          id: "retention",
          heading: "8. Data Retention, Security Logs & Account Deletion",
          paragraphs: [
            "Active account records, financial data, and inventory entries remain stored until you delete individual items or permanently delete your account (`Settings → Account & Deletion`).",
            "Upon self-service account deletion, your Supabase Auth identity, profile, financial records, home inventory, storage objects, and usage logs are permanently erased. Only anonymized system audit entries and a one-way SHA-256 cryptographic deletion tombstone (non-PII hash + timestamp) are retained to preserve security integrity and audit continuity.",
            "Technical security/rate-limit logs in Cloudflare and Supabase follow provider operational retention schedules ([PLACEHOLDER: Exact Server Log Retention Window if Fixed by Operator]).",
            "Personal backups stored in your own Google Drive (`appDataFolder`) remain under your exclusive control and are not automatically deleted when you delete your Budget Force 365 account; you may remove app data at any time through your Google Account permissions.",
          ],
        },
        {
          id: "rights",
          heading: "9. Your Rights (GDPR / EEA / UK)",
          paragraphs: [
            "Subject to applicable law, you have the right to access, rectify, export (via JSON/CSV backup tools), restrict processing, object to legitimate-interest processing, withdraw optional consent (such as disconnecting Google Drive), and permanently erase your account (`Settings → Account & Deletion`).",
            "To exercise your rights, contact vasil.varshilov13@gmail.com. You also have the right to lodge a complaint with the Bulgarian Commission for Personal Data Protection (CPDP) or your local EU/EEA Data Protection Supervisory Authority ([PLACEHOLDER: Supervisory Authority Contact URL]).",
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
            "We implement HTTPS transport encryption, PostgreSQL Row-Level Security (RLS), server-side JWT verification on every OCR request, technical rate limits, password/recent-Google reauthentication before account deletion, and zero client-side exposure of Gemini API keys.",
          ],
        },
        {
          id: "changes",
          heading: "12. Changes to This Privacy Policy",
          paragraphs: [
            "We may update this Privacy Policy to reflect operational, technical, or legal updates. Material changes update the effective version identifier and review date inside the application ([PLACEHOLDER: Formal Approval / Publication Date if Republished]).",
          ],
        },
      ],
    },
    terms: {
      title: "Terms of Service",
      subtitle: "Budget Force 365 — Free Community Service Terms & Voluntary Support",
      effectiveLabel: "Review / Publication Date",
      versionLabel: "Version",
      placeholderBanner:
        "Operator & Release Notice: Budget Force 365 is currently offered free of charge by individual operator Vasil Varshilov (Bulgaria, EU). Bracketed [PLACEHOLDER: ...] markers denote remaining optional legal details (such as correspondence address and specific court city) to be confirmed upon formal publication.",
      sections: [
        {
          id: "acceptance",
          heading: "1. Acceptance of Terms",
          paragraphs: [
            "By creating an account, checking the consent box during registration, or continuing to use Budget Force 365, you agree to these Terms of Service (Version 2.0-community) and acknowledge our Privacy Policy.",
            "Operator: Vasil Varshilov (Individual / Natural Person), Bulgaria, European Union. Contact email: vasil.varshilov13@gmail.com. No registered company currently exists. Formal correspondence address (if applicable): [PLACEHOLDER: Correspondence Address, Bulgaria, EU].",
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
            "You are responsible for keeping your login password and Google OAuth account secure. Report suspected unauthorized access promptly to vasil.varshilov13@gmail.com.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Free Service & Unlocked Functionality",
          paragraphs: [
            "Budget Force 365 is currently provided free of charge.",
            "All application functionality is available without mandatory payment, subject to reasonable technical resource limits. This includes personal budgeting, expenses, income, savings goals, financial calendar and analytics, multi-device Supabase Cloud Sync, Home Inventory and Inventory AI, AI Chat and Financial Reviews, Archive Import/Export, optional Google Drive (`appDataFolder`) Backup & Restore, and Gemini-powered Receipt OCR scanning.",
          ],
          bullets: [
            "No mandatory payments, subscription purchases, automatic renewals, or paid feature unlocks apply.",
            "If any optional commercial offerings are ever introduced in the future, they will only apply prospectively after clear advance notice and updated Terms; past free usage will never be billed retroactively.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Voluntary Financial Support (Revolut)",
          paragraphs: [
            "Budget Force 365 provides an optional \"Support me!\" modal linking to Revolut (`revolut.me/vasilvarshilov`) so users who find the app useful may contribute voluntary financial support toward ongoing development and hosting costs.",
          ],
          bullets: [
            "Support is completely optional and is NOT required to access or use any part of Budget Force 365.",
            "Support is non-recurring by default, does not create a subscription, and does not create any automatic billing obligation.",
            "Support does NOT purchase features, unlock functionality, increase OCR or AI technical limits, or grant priority access.",
            "Support is voluntary financial support — it is not a tax-deductible charitable donation.",
            "Support does not guarantee the delivery of specific future features or uninterrupted service availability.",
            "Following the external Revolut link or QR code takes you outside Budget Force 365 to Revolut's platform under Revolut's own terms and policies.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Technical Resource & OCR Usage Limits",
          paragraphs: [
            "Gemini-powered receipt scanning (and global daily/monthly API safeguards) may be subject to technical usage limits, such as per-account monthly technical caps and service-wide emergency protections.",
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
            "You retain full ownership of all financial entries, receipt photos, backups, and inventory data you store in Budget Force 365. You grant the operator only the limited technical permission needed to host, sync, back up, and process OCR/AI requests initiated by you.",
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
            "You may permanently delete your account at any time in `Settings → Account & Deletion` after reauthentication and confirmation. Account deletion permanently erases your Supabase data (excluding Google Drive backups under your own control). Historical consent records remain preserved unless your account is deleted.",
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
            "Budget Force 365 relies on third-party infrastructure (GitHub Pages, Supabase, Cloudflare, Google APIs) and is provided as a free community service without a guaranteed uptime SLA.",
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
            "To the fullest extent permitted by applicable law, the individual operator shall not be liable for indirect, incidental, or consequential financial losses arising from budgeting errors, OCR inaccuracies, or third-party cloud outages, without limiting mandatory consumer rights under Bulgarian and EU law.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Governing Law & Dispute Resolution",
          paragraphs: [
            "These Terms are governed by the laws of the Republic of Bulgaria and applicable European Union law, without prejudice to mandatory consumer protections of your country of residence. Competent courts: [PLACEHOLDER: Competent City / Court in Bulgaria].",
          ],
        },
        {
          id: "modifications",
          heading: "18. Updates to These Terms",
          paragraphs: [
            "We may update these Terms periodically with a new Version identifier (`2.0-community` or newer). Existing prior Terms acceptance timestamps remain preserved in audit/profile history unless you explicitly accept an updated version.",
          ],
        },
        {
          id: "contact",
          heading: "19. Contact & Legal Notices",
          paragraphs: [
            "Legal notices and support inquiries may be sent to Vasil Varshilov at vasil.varshilov13@gmail.com (Bulgaria, European Union; postal notice details: [PLACEHOLDER: Formal Correspondence Address if Applicable]).",
          ],
        },
      ],
    },
  },
  bg: {
    privacy: {
      title: "Политика за поверителност",
      subtitle: "Budget Force 365 — Безплатни лични финанси, домашен инвентар и облачна синхронизация",
      effectiveLabel: "Дата на преглед / публикация",
      versionLabel: "Версия",
      placeholderBanner:
        "Бележка за администратора: Budget Force 365 се управлява от физическо лице (Васил Вършилов, България, ЕС; няма регистрирано търговско дружество). Полетата в скоби [PLACEHOLDER: ...] отбелязват оставащи технически/правни уточнения (като точен Supabase регион и адрес за кореспонденция при нужда) преди официално правно одобрение.",
      sections: [
        {
          id: "controller",
          heading: "1. Администратор на лични данни и контакти",
          paragraphs: [
            "Budget Force 365 се управлява от Васил Вършилов като Физическо лице (индивидуален оператор) с местонахождение в България, Европейски съюз. Към момента няма регистрирано търговско дружество, ЕИК или ДДС регистрация.",
            "За въпроси относно поверителността, GDPR права или изтриване на данни пишете на vasil.varshilov13@gmail.com. Адрес за писмена кореспонденция (ако е приложим): [PLACEHOLDER: Адрес за кореспонденция, България, ЕС]. Длъжностно лице по защита на данните (ДЛЗД): Неприложимо (няма назначено ДЛЗД за индивидуален оператор; директен контакт: vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Обхват и архитектура на услугата",
          paragraphs: [
            "Тази Политика обяснява как Budget Force 365 обработва лични данни при използване на безплатното уеб приложение в GitHub Pages, вход чрез Supabase Auth (имейл/парола или Google Login), синхронизация със Supabase PostgreSQL и Storage, опционално архивиране в Google Drive, OCR сканиране чрез Cloudflare Worker (`budgetflows`) и Google Gemini API, както и опционалното пренасочване към Revolut за доброволна подкрепа.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Категории обработвани лични данни",
          paragraphs: [
            "Обработваме само данните, необходими за функциите, които активно използвате:",
          ],
          bullets: [
            "Данни за профила: Имейл адрес, име за показване, метод на вход (имейл/парола или Google OAuth), вътрешна роля, както и версия и дата на приетите Условия за ползване.",
            "Финансови записи: Месечни бюджети, приходи, разходи, спестявания, цели, повтарящи се шаблони, списъци за пазаруване, сметки за ток и известия.",
            "Домашен инвентар: Артикули, категории, помещения, данни за покупки, гаранции и снимки, съхранявани в Supabase Cloud Storage.",
            "Снимки на бележки, OCR и AI заявки: Качени снимки на касови бележки, извлечен текст/артикули, AI въпроси и уникални идентификатори на заявки (`request_id`) за технически контрол и идемпотентност.",
            "Локално съхранение и технически логове за сигурност: `localStorage` и `sessionStorage` за офлайн работа и предпочитания, както и броячи за ползване и временни логове за сигурност/ограничаване на честотата в Supabase и Cloudflare Worker.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Цели и правни основания по GDPR",
          paragraphs: [
            "Съгласно чл. 6, пар. 1 от GDPR обработването се основава на:",
          ],
          bullets: [
            "Изпълнение на услугата (чл. 6(1)(б)): Регистрация, Google Login, облачна синхронизация в Supabase, финансови изчисления, Домашен инвентар, AI анализи и OCR сканиране по ваше искане.",
            "Съгласие (чл. 6(1)(а)): Опционално свързване на Google Drive (`appDataFolder`) и потвърждаване на Условията при регистрация или обновяване на документа.",
            "Легитимен интерес (чл. 6(1)(е)): Защита на Cloudflare Worker от автоматизирани злоупотреби, прилагане на технически лимити за OCR и IP/потребителско ограничаване, предотвратяване на дублирани заявки и поддържане на логове за сигурност.",
            "Законово задължение (чл. 6(1)(в)): Спазване на приложимото българско и европейско законодателство.",
          ],
        },
        {
          id: "processors",
          heading: "5. Технически доставчици и външен линк към Revolut",
          paragraphs: [
            "Budget Force 365 не продава лични данни и използва единствено следните доставчици:",
          ],
          bullets: [
            "GitHub Pages: Хостинг на статичното уеб приложение.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Акаунти, защитени с Row-Level Security финансови и инвентарни данни, броячи на употребата, логове за сигурност и файлове.",
            "Cloudflare Worker (`budgetflows`): Проверява Supabase JWT токени, следи техническите OCR лимити и защити, и препраща сигурно заявките към Google Gemini без да разкрива API ключове в браузъра.",
            "Google Gemini API: Обработва изпратени от вас снимки на касови бележки и AI заявки единствено за връщане на структуриран отговор.",
            "Google Drive API (Опционално): При изрично разрешение записва и възстановява лични архиви единствено в скритата папка `appDataFolder` на вашия Google Drive.",
            "Revolut (Опционална доброволна подкрепа): Доброволната финансова подкрепа чрез Revolut (`revolut.me/vasilvarshilov`) е напълно опционална. Когато отворите външния Revolut линк или сканирате QR кода, вие напускате Budget Force 365 и преминавате към платформата на Revolut. Revolut обработва платежната информация съгласно собствените си политики и условия; Budget Force 365 не събира директно данни за платежни карти или банкови сметки и не прави необосновани твърдения каква информация Revolut може да предоставя при превод.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Без рекламни тракери и локално съхранение",
          paragraphs: [
            "Budget Force 365 категорично не включва Google Analytics, Meta Pixel, Mixpanel, рекламни SDK или проследяващи бисквитки между сайтове.",
            "`localStorage` и `sessionStorage` се използват само за офлайн кеш, езикови/валутни/темови настройки, координация между раздели и сигурност при вход.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Международен трансфер на данни",
          paragraphs: [
            "Данните се обработват в регион на Supabase [PLACEHOLDER: Основен регион на базата данни], през глобалната мрежа на Cloudflare и от Google APIs при спазване на Стандартните договорни клаузи (SCC) на ЕС или приложими механизми за адекватност.",
          ],
        },
        {
          id: "retention",
          heading: "8. Срок на съхранение, логове и изтриване на акаунт",
          paragraphs: [
            "Активните записи се съхраняват, докато не ги изтриете поотделно или не изтриете профила си трайно чрез `Настройки → Профил и изтриване`.",
            "При изтриване на акаунта вашият Supabase Auth профил, финансовите данни, домашният инвентар, снимките и броячите на употреба се изтриват окончателно. Запазват се само анонимизирани системни одит записи и еднопосочен SHA-256 криптографски маркер (без лични данни) в дневника за сигурност.",
            "Временните технически и защитни логове в Cloudflare и Supabase се пазят според оперативните настройки на доставчиците ([PLACEHOLDER: Точен срок на системните логове при задаване]).",
            "Архивите във вашия личен Google Drive (`appDataFolder`) остават под ваш контрол и не се изтриват автоматично при изтриване на профила в Budget Force 365.",
          ],
        },
        {
          id: "rights",
          heading: "9. Вашите права по GDPR",
          paragraphs: [
            "Имате право на достъп, корекция, експорт (JSON/CSV), ограничаване, възражение, оттегляне на съгласие и трайно изтриване чрез `Настройки → Профил и изтриване`.",
            "За упражняване на правата пишете на vasil.varshilov13@gmail.com. Имате право на жалба до Комисията за защита на личните данни (КЗЛД) в България или вашия местен надзорен орган ([PLACEHOLDER: Линк към надзорния орган]).",
          ],
        },
        {
          id: "children",
          heading: "10. Защита на деца",
          paragraphs: [
            "Приложението е предназначено за лица над 18 години (или минималната възраст за цифрово съгласие, не по-малка от 16 години по GDPR).",
          ],
        },
        {
          id: "security",
          heading: "11. Мерки за сигурност",
          paragraphs: [
            "Прилагаме HTTPS криптиране, PostgreSQL Row-Level Security (RLS) политики, проверка на JWT токени за всяка OCR заявка, сървърно отчитане на технически лимити, повторно удостоверяване преди изтриване на акаунт и пълна липса на Gemini API ключове в браузъра.",
          ],
        },
        {
          id: "changes",
          heading: "12. Промени в Политиката за поверителност",
          paragraphs: [
            "При актуализации променяме версията и датата на преглед/публикация в приложението ([PLACEHOLDER: Официална дата на одобрение при последваща редакция]).",
          ],
        },
      ],
    },
    terms: {
      title: "Условия за ползване",
      subtitle: "Budget Force 365 — Условия за безплатната общностна версия и доброволна подкрепа",
      effectiveLabel: "Дата на преглед / публикация",
      versionLabel: "Версия",
      placeholderBanner:
        "Бележка за оператора: Budget Force 365 се предоставя безплатно от индивидуалния оператор Васил Вършилов (България, ЕС). Маркерите [PLACEHOLDER: ...] отбелязват оставащи незадължителни уточнения (адрес за кореспонденция и конкретен съд в България) за финално потвърждение при официално публикуване.",
      sections: [
        {
          id: "acceptance",
          heading: "1. Приемане на условията",
          paragraphs: [
            "С регистрацията си, отметката за съгласие или продължаващото използване на Budget Force 365 приемате тези Условия за ползване (версия 2.0-community) и се запознавате с Политиката за поверителност.",
            "Оператор: Васил Вършилов (Физическо лице / Индивидуален оператор), България, Европейски съюз. Имейл за контакт: vasil.varshilov13@gmail.com. Няма регистрирано търговско дружество. Адрес за официална кореспонденция (при нужда): [PLACEHOLDER: Адрес за кореспонденция, България, ЕС].",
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
          ],
        },
        {
          id: "accounts",
          heading: "4. Регистрация и сигурност на профила",
          paragraphs: [
            "Вие носите отговорност за защитата на своята парола и Google сесия. Уведомете ни незабавно на vasil.varshilov13@gmail.com при съмнение за неоторизиран достъп.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Безплатна услуга и достъпни функционалности",
          paragraphs: [
            "В момента Budget Force 365 се предоставя напълно безплатно.",
            "Всички функционалности на приложението са достъпни без задължително плащане, при спазване на разумни технически ограничения на ресурсите. Това включва бюджетиране, разходи, приходи, спестявания, финансов календар и анализи, облачна синхронизация в Supabase, Домашен инвентар и Инвентар AI, AI чат и финансови анализи, импорт/експорт на архиви, опционално архивиране в Google Drive (`appDataFolder`) и Gemini OCR сканиране на касови бележки.",
          ],
          bullets: [
            "Няма задължителни плащания, покупки на абонаменти, автоматично подновяване или платено отключване на функции.",
            "Ако някога в бъдеще бъдат въведени платени услуги, те ще важат само занапред след предварително уведомление и нови Условия, без ретроактивно таксуване.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Доброволна финансова подкрепа (Revolut)",
          paragraphs: [
            "Budget Force 365 включва опционален прозорец „Подкрепи ме!“ с линк и QR код към Revolut (`revolut.me/vasilvarshilov`), за да могат желаещите потребители да направят доброволна финансова подкрепа за развитието и поддръжката на проекта.",
          ],
          bullets: [
            "Подкрепата е напълно доброволна и не е необходима за използване на приложението.",
            "По подразбиране тя не е абонаментна и не създава автоматични или периодични задължения за плащане.",
            "Подкрепата не закупува функции, не увеличава OCR или AI квотите и не предоставя приоритетен достъп.",
            "Подкрепата представлява доброволна финансова подкрепа, а не данъчно признато благотворително дарение.",
            "Подкрепата не гарантира разработването на конкретни бъдещи функции или непрекъсната наличност на услугата.",
            "Последването на Revolut линка или QR кода ви извежда извън Budget Force 365 към платформата на Revolut и нейните условия.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Технически ресурсни и OCR ограничения",
          paragraphs: [
            "Сканирането на касови бележки чрез Gemini (както и глобалните дневни/месечни защити) може да подлежи на технически ограничения за употреба, като месечен технически таван на акаунт и общи защити срещу претоварване.",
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
            "Можете да изтриете профила си по всяко време в `Настройки → Профил и изтриване` след повторно удостоверяване и изрично потвърждение. Действието е необратимо. Историята на приетите Условия се запазва без презаписване на стари записи, освен при изтриване на профила.",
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
            "Индивидуалният оператор не носи отговорност за косвени финансови щети от грешки при бюджетиране или OCR разпознаване, при запазване на задължителните права на потребителите по българското и европейското право.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Приложимо право и спорове",
          paragraphs: [
            "Прилага се правото на Република България и приложимото право на Европейския съюз, при запазване на задължителните потребителски права във вашата държава. Компетентен съд: [PLACEHOLDER: Град / Съд в България].",
          ],
        },
        {
          id: "modifications",
          heading: "18. Промени в условията",
          paragraphs: [
            "Можем да актуализираме тези Условия с нова версия (`2.0-community` или по-нова), без да презаписваме предходната история на дадено съгласие.",
          ],
        },
        {
          id: "contact",
          heading: "19. Контакти за правни уведомления",
          paragraphs: [
            "Свържете се с Васил Вършилов на vasil.varshilov13@gmail.com (България, ЕС; адрес за официална кореспонденция при нужда: [PLACEHOLDER: Адрес за кореспонденция]).",
          ],
        },
      ],
    },
  },
  de: {
    privacy: {
      title: "Datenschutzerklärung",
      subtitle: "Budget Force 365 — Kostenlose Privatfinanzen, Hausinventar & Cloud-Sync",
      effectiveLabel: "Prüf- / Veröffentlichungsdatum",
      versionLabel: "Version",
      placeholderBanner:
        "Hinweis zu Betreiber und Konfiguration: Budget Force 365 wird von einer Einzelperson (Vasil Varshilov, Bulgarien, EU; kein eingetragenes Unternehmen) betrieben. Felder mit [PLACEHOLDER: ...] kennzeichnen verbleibende Angaben (z. B. Supabase-Datenbankregion, optionale Postanschrift und Protokoll-Aufbewahrung) zur finalen Prüfung vor Freigabe.",
      sections: [
        {
          id: "controller",
          heading: "1. Verantwortlicher und Kontaktdaten",
          paragraphs: [
            "Budget Force 365 wird betrieben von Vasil Varshilov als Einzelperson / natürliche Person mit Sitz in Bulgarien, Europäische Union. Derzeit besteht kein eingetragenes Unternehmen, keine Handelsregister- und keine USt-IdNr.",
            "Datenschutzanfragen und DSGVO-Ersuchen richten Sie bitte an vasil.varshilov13@gmail.com. Postanschrift für förmliche Mitteilungen (falls erforderlich): [PLACEHOLDER: Korrespondenzadresse, Bulgarien, EU]. Datenschutzbeauftragter (DSB): Nicht anwendbar (kein gesetzlich bestellter DSB; direkter Kontakt unter vasil.varshilov13@gmail.com).",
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
            "Kontodaten: E-Mail-Adresse, Anzeigename, Anmeldeanbieter (E-Mail/Passwort oder Google OAuth), interne Rolle sowie akzeptierte Version und Zeitpunkt Ihrer Zustimmung zu den Nutzungsbedingungen.",
            "Finanzdaten: Budgets, Einnahmen, Ausgaben, Sparziele, wiederkehrende Regeln, Einkaufslisten, Stromberechnungen und Benachrichtigungen.",
            "Hausinventar: Inventarartikel, Räume, Kategorien, Kaufdaten, Garantien und Fotos in Supabase Cloud Storage.",
            "Belegbilder, OCR & KI-Anfragen: Hochgeladene Belege, erkannte Texte/Positionen, KI-Anfragen und eindeutige Anfrage-IDs für technische Quoten- und Idempotenzprüfungen.",
            "Lokaler Speicher & Sicherheitsdaten: `localStorage` und `sessionStorage` für Offline-Betrieb/Präferenzen sowie Nutzungszähler und flüchtige Sicherheits-/Rate-Limit-Protokolle in Supabase und Cloudflare Worker.",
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
            "Berechtigtes Interesse (Art. 6 Abs. 1 lit. f): Schutz des OCR-Workers vor Missbrauch, technische Nutzungslimits, IP-/Nutzer-Rate-Limiting und Sicherheits-/Löschprotokolle.",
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
            "GitHub Pages: Statisches Web-Hosting.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Konten, RLS-geschützte Finanz-/Inventardaten, Nutzungszähler, Sicherheitsprotokolle und Anhänge.",
            "Cloudflare Worker (`budgetflows`): Prüft Supabase-JWTs, technische OCR-Limits und Rate-Limits und leitet Anfragen geschützt an Google Gemini weiter, ohne API-Schlüssel im Browser preiszugeben.",
            "Google Gemini API: Verarbeitet übermittelte Belegbilder und KI-Anfragen ausschließlich zur strukturierten Ausgabe.",
            "Google Drive API (Optional): Speichert Backups auf Ihren Wunsch ausschließlich im verborgenen `appDataFolder` Ihres Google Drive.",
            "Revolut (Optionale freiwillige Unterstützung): Freiwillige finanzielle Unterstützung über Revolut (`revolut.me/vasilvarshilov`) ist völlig optional. Beim Klick auf den Revolut-Link oder Scannen des QR-Codes verlassen Sie Budget Force 365. Revolut verarbeitet Zahlungsdaten nach eigenen Richtlinien; Budget Force 365 erhebt oder speichert keine Karten- oder Bankdaten und macht keine Angaben zu etwaigen internen Revolut-Anzeigen beim Empfänger.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Keine Werbe-Tracker & Browser-Speicher",
          paragraphs: [
            "Budget Force 365 bindet ausdrücklich kein Google Analytics, kein Meta Pixel, kein Mixpanel und keine Werbe-SDKs oder Tracking-Cookies ein.",
            "`localStorage` und `sessionStorage` dienen ausschließlich dem Offline-Cache, Sprache/Währung/Design und der Anmeldekontinuität.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Internationale Datenübermittlungen",
          paragraphs: [
            "Die Verarbeitung erfolgt in der Supabase-Region [PLACEHOLDER: Primäre Supabase-Datenbankregion], über das globale Cloudflare-Netzwerk sowie Google APIs auf Basis von EU-Standardvertragsklauseln (SCC) oder anerkannten Angemessenheitsbeschlüssen.",
          ],
        },
        {
          id: "retention",
          heading: "8. Speicherdauer, Sicherheitsprotokolle & Kontolöschung",
          paragraphs: [
            "Aktive Kontodaten bleiben gespeichert, bis Sie einzelne Einträge oder Ihr Konto endgültig unter `Einstellungen → Konto & Löschung` löschen.",
            "Bei der Kontolöschung werden Supabase-Auth-Konto, Profil, Finanzdaten, Hausinventar, Speicherobjekte und Nutzungszähler dauerhaft entfernt. Erhalten bleiben nur anonymisierte Prüfprotokolle und ein nicht umkehrbarer SHA-256-Hash ohne Personenbezug als Lösch-Tombstone.",
            "Technische Sicherheits-/Rate-Limit-Protokolle unterliegen den jeweiligen Betriebsvorgaben der Infrastruktur ([PLACEHOLDER: Genaue Log-Aufbewahrungsfrist falls festgelegt]).",
            "Backups in Ihrem persönlichen Google Drive (`appDataFolder`) werden nicht automatisch gelöscht und bleiben unter Ihrer eigenen Kontrolle.",
          ],
        },
        {
          id: "rights",
          heading: "9. Ihre Rechte nach DSGVO",
          paragraphs: [
            "Sie haben das Recht auf Auskunft, Berichtigung, Export (JSON/CSV), Einschränkung, Widerspruch, Widerruf von Einwilligungen sowie dauerhafte Löschung unter `Einstellungen → Konto & Löschung`.",
            "Kontakt: vasil.varshilov13@gmail.com. Beschwerderecht bei der bulgarischen Datenschutzkommission (CPDP) oder Ihrer zuständigen EU-Aufsichtsbehörde ([PLACEHOLDER: Link zur Aufsichtsbehörde]).",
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
            "Wir setzen HTTPS, PostgreSQL Row-Level Security (RLS), JWT-Prüfung bei jedem OCR-Aufruf, technische Ratenbegrenzungen, erneute Authentifizierung vor der Kontolöschung und serverseitigen Schutz aller API-Schlüssel ein.",
          ],
        },
        {
          id: "changes",
          heading: "12. Änderungen dieser Datenschutzerklärung",
          paragraphs: [
            "Wesentliche Änderungen aktualisieren die Versionskennung und das Prüf-/Veröffentlichungsdatum in der App ([PLACEHOLDER: Endgültiges Freigabedatum bei Neuauflage]).",
          ],
        },
      ],
    },
    terms: {
      title: "Nutzungsbedingungen",
      subtitle: "Budget Force 365 — Kostenlose Community-Version & freiwillige Unterstützung",
      effectiveLabel: "Prüf- / Veröffentlichungsdatum",
      versionLabel: "Version",
      placeholderBanner:
        "Betreiberhinweis: Budget Force 365 wird kostenlos von der Einzelperson Vasil Varshilov (Bulgarien, EU) bereitgestellt. [PLACEHOLDER: ...] kennzeichnet optionale formelle Angaben (Korrespondenzadresse und Gerichtsstandort in Bulgarien) zur finalen Bestätigung.",
      sections: [
        {
          id: "acceptance",
          heading: "1. Zustimmung zu den Bedingungen",
          paragraphs: [
            "Mit Registrierung, Aktivierung der Zustimmungs-Checkbox oder weiterer Nutzung akzeptieren Sie diese Nutzungsbedingungen (Version 2.0-community) und nehmen die Datenschutzerklärung zur Kenntnis.",
            "Betreiber: Vasil Varshilov (Einzelperson / natürliche Person), Bulgarien, Europäische Union. Kontakt: vasil.varshilov13@gmail.com. Kein eingetragenes Unternehmen. Postanschrift (falls erforderlich): [PLACEHOLDER: Korrespondenzadresse, Bulgarien, EU].",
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
            "Schützen Sie Ihre Zugangsdaten und Google-Anmeldung vertraulich. Melden Sie unbefugte Zugriffe bitte an vasil.varshilov13@gmail.com.",
          ],
        },
        {
          id: "free-service",
          heading: "5. Kostenlose Nutzung & freigeschalteter Funktionsumfang",
          paragraphs: [
            "Budget Force 365 wird derzeit kostenlos zur Verfügung gestellt.",
            "Alle Funktionen stehen ohne verpflichtende Zahlung im Rahmen angemessener technischer Ressourcenlimits zur Verfügung: Budgets, Ausgaben, Einnahmen, Sparziele, Finanzkalender/Analysen, Supabase-Cloud-Sync, Hausinventar und Inventar-KI, KI-Chat/Auswertungen, Archiv-Import/-Export, optionales Google-Drive-Backup (`appDataFolder`) sowie Gemini-Beleg-OCR.",
          ],
          bullets: [
            "Es bestehen keine Pflichtzahlungen, kostenpflichtigen Tarife, automatischen Verlängerungen oder bezahlten Freischaltungen.",
            "Sollten künftig optionale kostenpflichtige Angebote eingeführt werden, gelten diese ausschließlich nach vorheriger Ankündigung und ohne rückwirkende Berechnung.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Freiwillige finanzielle Unterstützung (Revolut)",
          paragraphs: [
            "Über das optionale Fenster „Unterstützen Sie mich!“ verlinkt Budget Force 365 auf Revolut (`revolut.me/vasilvarshilov`), damit zufriedene Nutzer die Weiterentwicklung freiwillig finanziell unterstützen können.",
          ],
          bullets: [
            "Die Unterstützung ist freiwillig und für die Nutzung der App nicht erforderlich.",
            "Sie ist standardmäßig nicht wiederkehrend und begründet kein Abonnement und keine automatische Zahlungspflicht.",
            "Sie schaltet keine Funktionen frei, erhöht keine OCR- oder KI-Limits und gewährt keinen Vorrangzugang.",
            "Es handelt sich um freiwillige finanzielle Unterstützung und nicht um eine steuerlich absetzbare Spende.",
            "Sie begründet keinen Anspruch auf bestimmte künftige Funktionen oder unterbrechungsfreien Betrieb.",
            "Der Revolut-Link führt zu einer externen Plattform unter den Bedingungen von Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Technische Ressourcen- und OCR-Limits",
          paragraphs: [
            "Das Gemini-gestützte Beleg-Scanning (sowie globale Tages-/Monatsschwellen) kann technischen Nutzungslimits unterliegen, wie monatlichen Kontolimits pro Nutzer und globalen Schutzmechanismen.",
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
            "Sie können Ihr Konto jederzeit unter `Einstellungen → Konto & Löschung` nach erneuter Authentifizierung unwiderruflich löschen. Bestehende Zustimmungsdaten bleiben bis zu einer Kontolöschung unverändert erhalten.",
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
            "Keine Haftung des Einzelbetreibers für mittelbare finanzielle Schäden aus Budgetierungs- oder OCR-Abweichungen, vorbehaltlich zwingender Verbraucherschutzrechte nach bulgarischem und EU-Recht.",
          ],
        },
        {
          id: "governing-law",
          heading: "17. Anwendbares Recht",
          paragraphs: [
            "Es gilt das Recht der Republik Bulgarien und das anwendbare EU-Recht, unbeschadet zwingender Verbraucherschutzvorschriften Ihres Wohnsitzes. Gerichtsstand: [PLACEHOLDER: Gerichtsort in Bulgarien].",
          ],
        },
        {
          id: "modifications",
          heading: "18. Änderungen der Bedingungen",
          paragraphs: [
            "Aktualisierungen erfolgen über eine neue Versionskennung (`2.0-community` oder neuer), ohne frühere Einwilligungsdaten zu überschreiben.",
          ],
        },
        {
          id: "contact",
          heading: "19. Rechtlicher Kontakt",
          paragraphs: [
            "Rechtliche Mitteilungen an Vasil Varshilov: vasil.varshilov13@gmail.com (Bulgarien, EU; Postanschrift falls anwendbar: [PLACEHOLDER: Korrespondenzadresse]).",
          ],
        },
      ],
    },
  },
};
