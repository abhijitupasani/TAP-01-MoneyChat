# TAP-001 MoneyChat

## Vision
MoneyChat tracks money through conversation.

Examples:

Tea 10
Petrol 500
Salary 30000

No forms.
No accounting screens.
No categories selected manually.

Transactions are entered through chat.

## Current Stack

- Next.js
- TypeScript
- Tailwind CSS
- Supabase
- GitHub

## Current Progress

✅ Chat interface built
✅ Transaction parser built
✅ Transactions saved to Supabase
✅ PIN protection implemented
✅ Financial data lock/unlock implemented
✅ Opening balance onboarding implemented
✅ Balance calculation implemented

## Current Balance Logic

Balance =
Opening Balance
+ Income
- Expenses

## Privacy Rules

Transactions can always be added.

Financial information requires PIN:

- Balance
- Monthly summaries
- Total spending
- Category spending
- Reports

Unlock duration:
30 seconds

## Current Status

Header shows protected financial data.

Opening balance exists and is included.

Balance currently updates correctly.

## Next Development Task

Implement conversational financial queries.

Queries to support:

- What's my balance?
- How much did I spend this month?
- How much did I spend on food this month?
- Show my biggest expense.
- Total income this month.

Use data directly from Supabase.

If locked:
Ask for PIN.

If unlocked:
Return actual calculations.

## Do Not Change

- PIN system
- Supabase schema unless required
- Transaction parser
- Transaction storage

Focus only on financial query answering.