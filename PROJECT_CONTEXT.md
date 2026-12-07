# TAP-001 MoneyChat

## Project Information

Project Name: MoneyChat
Project Code: TAP-001
Organization: Tech Creations
Category: Tech Creations Attention Project (TAP)

---

## Product Vision

MoneyChat tracks money through conversation.

Users do not fill forms.
Users do not choose categories.
Users do not interact with accounting screens.

Users simply chat.

Examples:

Tea 10
Petrol 500
Salary 30000
School Fees 2000

MoneyChat automatically:

- Extracts amount
- Detects income/expense
- Categorizes transaction
- Saves transaction
- Updates balance

---

## Core Principle

MoneyChat is NOT:

- Expense Manager
- Accounting Software
- Budget Planner
- Banking App
- Finance Dashboard

MoneyChat IS:

- Chat-based money tracking
- Personal money assistant
- WhatsApp-style money ledger

Everything should happen through conversation.

---

## Tech Stack

Frontend:
- Next.js
- TypeScript
- Tailwind CSS

Backend:
- Supabase

Infrastructure:
- GitHub
- Vercel

---

## Current Database

### profile

Stores:

- opening_balance

### settings

Stores:

- pin

### transactions

Stores:

- amount
- type
- category
- description
- created_at

---

## Completed Features

### Onboarding

✅ Opening balance onboarding

First run asks:

"What is your current balance?"

Balance is stored in profile table.

---

### Transaction Entry

✅ Chat transaction entry

Examples:

Tea 10
Petrol 500
Salary 30000

Transactions save successfully to Supabase. 【1-22b60e】【2-e0267d】

---

### Parsing

✅ Amount extraction

✅ Income detection

Keywords:

- salary
- income
- received
- credited

✅ Expense detection

Default transaction type is expense.

✅ Auto categorization

Current categories:

- Food
- Fuel
- Education
- Salary
- Other

---

### Financial Protection

✅ PIN onboarding

✅ PIN creation

✅ PIN verification

✅ Protected mode

Financial data is hidden by default. 【3-39821a】【4-6d42cf】

✅ 30-second auto-lock

After unlocking, access automatically relocks after 30 seconds.

---

### Balance System

✅ Running balance calculation

Formula:

Balance =
Opening Balance
+ Income
- Expenses

✅ Balance display after unlock

Working correctly. 【2-e0267d】【5-1244c7】

---

### Financial Queries

Implemented:

✅ What's my balance?

✅ How much did I spend this month?

✅ How much did I spend on food this month?

✅ Show my biggest expense

✅ Total income this month

All financial queries require PIN protection.

---

## QA Status

End-to-end QA completed.

Passed:

✅ Opening balance onboarding

✅ Income transaction entry

✅ Expense transaction entry

✅ Balance updates

✅ PIN protection

✅ Auto-lock

✅ Balance query

✅ Monthly spending query

✅ Food spending query

✅ Biggest expense query

✅ Monthly income query

Fresh-install PIN onboarding fixed.

Application now works from a clean database.

---

## Current Product Status

MoneyChat MVP is feature complete.

Primary user flow works end-to-end.

Example:

1. Create Opening Balance
2. Create PIN
3. Tea 10
4. Salary 30000
5. What's my balance?
6. Enter PIN
7. Receive financial answer

---

## Development Rules

Do NOT add:

- Budget planning
- Investment tracking
- Bank integrations
- UPI integrations
- OCR receipts
- Family sharing
- Large finance dashboards

Preserve the simplicity of the product.

---

## Current Phase

Launch Preparation

Focus areas:

- Landing page
- GitHub README
- Demo video
- Logo/Icon
- Product positioning
- Social media launch

Avoid major feature development unless required for launch.

---

## Next Potential Improvements (Post Launch)

- Weekly summaries
- Better categorization
- Smarter parser
- Natural language understanding
- Voice transaction entry
- WhatsApp integration