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
✅ Conversational financial queries implemented
✅ First-run PIN onboarding UI implemented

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

PIN onboarding and first-row verification support identity-generated IDs. The
end-to-end first-run PIN creation test is blocked because the checked-in
settings migration does not grant the anon role permission to insert PIN rows,
and its `id` column has no generated default.

## Required Database Migration for Fresh Deployments

The checked-in `20261129000000_create_financial_settings.sql` migration:

- Enables row-level security on `public.settings`.
- Revokes all table permissions from `anon` and `authenticated`, then grants
  only `SELECT` to `anon`.
- Creates a `SELECT` policy limited to `id = 1`.
- Defines `id` as an integer primary key with `CHECK (id = 1)`, but does not
  give it an identity or default value.

It does **not** grant `INSERT` to `anon` or define an `INSERT` policy. Therefore
the current migration set does not automatically support first-run PIN
creation through the application's anon Supabase client.

The missing migration must:

1. Grant `INSERT` on `public.settings` to `anon`.
2. Add an `INSERT` RLS policy for `anon` that permits a valid four-digit PIN.
3. Ensure `id` is generated when omitted and remove the `id = 1` restriction,
   so identity-generated IDs (including existing IDs such as `3`) are
   compatible with the app's first-row lookup.
4. Preserve anon `SELECT` access to the first settings row for PIN
   verification.

The opening-balance migration does not change settings-table permissions or
PIN ID generation. No application behavior change is needed for this database
gap.

## Do Not Change

- PIN verification behavior
- Supabase schema unless required
- Transaction parser
- Transaction storage

Conversational financial query answering is implemented.