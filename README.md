This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Financial data PIN

Transaction entry does not require a PIN. Financial queries are gated in the chat
and balance header; access expires after 30 seconds.

When a financial query is requested and no PIN row exists, MoneyChat prompts
the user to create a four-digit PIN. It inserts the PIN without specifying an
ID, so identity-generated IDs are supported. Existing PIN rows are read in
ascending ID order.

Apply `supabase/migrations/20261129000000_create_financial_settings.sql` to
your Supabase project. PIN creation uses the public anon client and therefore
requires the existing Supabase settings table permissions to allow inserts.
The checked-in migration grants anon `SELECT` only; deployments using only
that policy must enable an appropriate insert permission for first-run PIN
creation to succeed.

The PIN is stored as plaintext and read using the normal anon Supabase client.
This is a screen-privacy feature only, not an authorization boundary for bank
data. Apply `supabase/migrations/20261129100000_create_profile_opening_balance.sql`
to enable first-run opening-balance setup. The entered amount is stored in the
`profile` table; the header balance is calculated as opening balance plus income
minus expenses. Conversational financial summaries read transaction data from
Supabase and include balance, monthly spending and income, food spending, and
the biggest expense.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
