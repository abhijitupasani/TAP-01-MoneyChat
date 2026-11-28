import { parseTransaction } from "@/src/lib/parser";

export default function ParserTestPage() {
  const parsedTransaction = parseTransaction("Tea 10");

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080d0c] px-5 py-12 text-[#f2f6f3]">
      <section className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#111816] p-6 shadow-2xl shadow-black/30 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">
          Parser test
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
          Input: Tea 10
        </h1>
        <pre className="mt-6 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0b100e] p-5 text-sm leading-7 text-emerald-100">
          {JSON.stringify(parsedTransaction, null, 2)}
        </pre>
      </section>
    </main>
  );
}
