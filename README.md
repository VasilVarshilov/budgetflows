# Budget Force 365

<p align="left">
  <img src="client/public/assets/budget-force-365-logo.png" alt="Budget Force 365 Logo" width="112" height="112" />
</p>

**Track. Save. Grow.**

---

## Overview

Budget Force 365 is a free personal finance and household management web application designed to help users organize their finances, track daily expenses and income, manage budgets and savings goals, and monitor household information such as inventory and electricity usage.

Live App: [https://vasilvarshilov.github.io/budgetflows/](https://vasilvarshilov.github.io/budgetflows/)

---

## Key Features

- **Expense Tracking & Manual Entry** — Log, categorize, edit, search, and filter daily expenses with itemized manual entry, recurring expense scheduling, and shopping checklists.
- **Income Management** — Record salaries, side income, and recurring inflows to maintain an up-to-date cash-flow balance.
- **Budget Management** — Set monthly spending limits per category with progress indicators and budget tracking cards.
- **Financial Overview, Calendar & Reports** — View net balance, category trends, spending distributions, month-to-month comparisons, upcoming due dates on an interactive financial calendar, and monthly reports with portable data exports.
- **Savings Goals & Emergency Fund** — Create custom savings targets and monitor dedicated emergency reserves.
- **Household Inventory Management** — Track household items, categories, rooms, purchase details, stock operations, warranties, and inventory exports.
- **Electricity Tracking** — Record and review electricity meter readings and usage history.
- **Receipt Scanning & AI Recognition** — Scan paper receipts from your camera or photo library using AI-powered receipt recognition to extract items, quantities, merchants, and totals. Always review extracted figures before saving.
- **Scan without AI** — Local browser-based receipt scanning using Tesseract.js that runs without calling AI services and does not consume OCR credits.
- **AI Financial Analysis & Chat** — Request financial insights, monthly reviews, inventory assistance, and interactive financial analysis summaries.
- **Notifications** — Alerts for upcoming, due, and overdue recurring transactions.
- **Cloud Synchronization & Multi-Device Access** — Sync financial and household data across devices using your account, with optional personal backup and restore via your own Google Drive.
- **Account Management & Deletion** — Manage profile settings, view current usage limits, and permanently delete your account from inside the app.
- **Privacy & Legal Documents** — Access the Privacy Policy and Terms of Service directly inside the application.
- **Multilingual Interface** — Switch between seven supported languages directly in the app.

---

## Free Community Model

Budget Force 365 currently operates in **Free Community Mode**:

- There are **no active subscription plans**.
- There are **no mandatory payments** to use the application.
- Voluntary financial support for ongoing development is available via Revolut.
- Resource-intensive AI-powered and AI-assisted OCR features are subject to daily and monthly usage limits.

These terms reflect the current operating model of the project and are not a guarantee that all features or limits will remain unchanged permanently.

---

## OCR and AI Usage

To keep cloud-backed AI and receipt-recognition features available to the community, Budget Force 365 applies accumulating daily credit limits calculated using UTC calendar days and months.

### AI-Powered Receipt Scanning (OCR)

- **1 OCR credit earned per UTC calendar day** (starting from the user's account registration date in UTC).
- Unused credits **accumulate during the current UTC calendar month**.
- The **maximum earned credits per month** equals the number of days in that UTC month (28, 29, 30, or 31).
- Each AI-powered receipt scan reduces the available balance by 1 credit. Multiple scans are allowed on the same day as long as credits are available.
- Unused credits **do not carry over** into the next month and reset at 00:00 UTC on the 1st of each month.
- **Scan without AI** processes receipts locally in the browser and **does not consume OCR credits**.

### AI Features

- **2 AI credits earned per UTC calendar day** (starting from the user's account registration date in UTC), shared across AI chat, financial analysis, monthly reviews, and inventory AI features.
- Each AI operation consumes **1 AI credit** from the shared pool.
- Unused AI credits **accumulate during the current UTC calendar month**, up to twice the number of days in the month (56, 58, 60, or 62 earned credits).
- Unused credits **do not carry over** into the next month and reset at 00:00 UTC on the 1st of each month.

Current balances are visible inside the app under **Settings**. Additional capacity safeguards may temporarily restrict AI or OCR requests when needed to keep the service available for everyone.

---

## Supported Languages

Budget Force 365 is currently localized in **7 languages**:

- Bulgarian (`bg`)
- English (`en`)
- German (`de`)
- Spanish (`es`)
- French (`fr`)
- Italian (`it`)
- Portuguese (`pt`)

---

## Technology Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **UI & Data Visualization:** Radix UI primitives, Lucide React, Recharts, Framer Motion
- **Forms, Validation & State:** React Hook Form, Zod, TanStack Query
- **Authentication, Database & Storage:** Supabase
- **Serverless API Proxy:** Cloudflare Workers
- **AI & OCR:** Google Gemini (AI analysis and AI-powered receipt scanning), Tesseract.js (local browser OCR)
- **Optional Backup:** Google Drive API (`appDataFolder`)
- **Hosting & Automation:** GitHub Pages, GitHub Actions

---

## Privacy and Security

Budget Force 365 aims to keep user data transparent and under user control:

- **User Authentication:** Accounts are managed through Supabase Authentication (email/password or Google sign-in).
- **Cloud Data Synchronization:** Active account records, financial entries, and household inventory data are stored in Supabase to enable multi-device access, alongside local browser storage for offline state and preferences.
- **Optional Google Drive Backup:** When explicitly enabled, backup archives are stored in your private Google Drive `appDataFolder` scope.
- **No Embedded Ad or Analytics Trackers:** The application does not embed third-party advertising networks or external analytics trackers.
- **Legal Transparency:** Both the **Privacy Policy** and **Terms of Service** are available directly inside the application.
- **Account Deletion:** Users can permanently delete their account and associated application data directly in **Settings → Account & Deletion** after reauthentication.

This project does not claim independent security certification, GDPR certification, or end-to-end encryption. For complete details on data processing, storage, and user rights, please review the in-app **Privacy Policy** and **Terms of Service**.

---

## Support the Project

Budget Force 365 is free to use. If you find it helpful and would like to support its continued development voluntarily, you can do so through Revolut:

- **Revolut:** [https://revolut.me/vasilvarshilov](https://revolut.me/vasilvarshilov)

Voluntary support is completely optional and is **not** a subscription or a payment requirement. You can also access the support link and QR code from the **Support Me** section inside the app.

---

## Development Status

Budget Force 365 is under **active development**. Features, usage limits, and interface elements may continue to evolve. The application is currently offered as a web app and has not been officially released in mobile app stores.

---

## Copyright & License

Copyright © 2026 Vasil Varshilov.
All rights reserved.

Budget Force 365 is a free-to-use personal finance and household management application.

The original source code, design, branding, and other proprietary project materials are protected by applicable intellectual property laws.

The public availability of this GitHub repository does not mean that Budget Force 365 is open source.

Except for permissions provided by applicable law, GitHub's Terms of Service, or an applicable license, no additional permission is granted to copy, modify, redistribute, sublicense, or commercially exploit the proprietary source code without prior written authorization from the copyright holder.

Third-party libraries, frameworks, and other components remain subject to their respective licenses.

For licensing inquiries:

[vasil.varshilov@yahoo.com](mailto:vasil.varshilov@yahoo.com)

---

## Contact

For bug reports, questions, privacy requests, or feedback:

- **Author:** Vasil Varshilov
- **Email:** [vasil.varshilov@yahoo.com](mailto:vasil.varshilov@yahoo.com)
