# 📊 YERNEX – Smart Pre-Accounting for Startups & SMEs

YERNEX is a full-stack **pre-accounting and business management platform** for Turkish startups and small businesses. It covers invoicing, cash management, tax tracking and reporting, with an AI assistant on top. It runs in the browser and as a Windows desktop app.

## ✨ Features

- **Dashboard** – KPIs, cash flow, burn rate and runway
- **Sales & purchases** – invoices, collections, foreign-currency invoices with live TCMB (Central Bank) exchange rates, recurring invoices
- **Customers & suppliers** – tax ID (VKN/TCKN) validation and account statements
- **Expenses, cash & bank** – categories, non-deductible expenses (KKEG), transfers, bank statement import and matching
- **Reports** – accountant report, VAT position, overdue receivables, cash forecast; XLSX and CSV export
- **Tax calendar** with in-app notifications
- **YERNEX AI** – an assistant with live company context (Claude API), plus a rule-based offline mode; AI receipt scanning
- **Business tools** – CRM quotes (convertible to invoices), project profitability, document & contract vault, team & payroll, OKR goals and a what-if cash-runway simulator
- **Admin panel** for platform-wide management, onboarding wizard, dark/light themes
- **Desktop app** – Electron build (installer + portable) and a separate demo package

## 🧠 Engineering Highlights

- Layered architecture: Server Components and Server Actions → REST API (`/api/v1`) → a single **service layer** that owns business logic, authorization and validation
- Relational data model with **Prisma + PostgreSQL**
- Custom JWT sessions (`jose`) with `bcryptjs` password hashing; input validation with **Zod**
- Precise money arithmetic with `decimal.js`
- Unit tests (Vitest) and end-to-end test scripts

## 🛠 Tech Stack

Next.js · React · TypeScript (strict) · Tailwind CSS · shadcn/ui · Prisma · PostgreSQL (Supabase) · Zod · ExcelJS · Anthropic Claude API · Electron · Vitest

## 🚀 Getting Started

```bash
npm install
cp .env.example .env        # set DATABASE_URL and AUTH_SECRET
npx prisma migrate dev
npm run dev
```

Other scripts: `npm test`, `npm run test:e2e`, `npm run electron:build`, `npm run demo:seed`.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full system outline (in Turkish).

## © License

Copyright © 2026 Necati Mehmet Yerdelen. **All rights reserved.**

This code is published for portfolio and review purposes only. No permission is granted to use, copy, modify or distribute it without the author's prior written consent.
