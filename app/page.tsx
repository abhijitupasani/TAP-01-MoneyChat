"use client";

import { useState, type FormEvent } from "react";
import { parseTransaction } from "@/src/lib/parser";
import { saveTransaction } from "@/src/lib/saveTransaction";

type Message = {
  id: string;
  sender: "user" | "assistant";
  content: string;
  time: string;
  kind?: "expense" | "income";
  amount?: string;
  balance?: string;
  category?: string;
};

const initialMessages: Message[] = [
  {
    id: "tea",
    sender: "user",
    content: "Tea 10",
    time: "9:41 AM",
  },
  {
    id: "tea-reply",
    sender: "assistant",
    content: "Food expense recorded",
    time: "9:41 AM",
    kind: "expense",
    amount: "₹10",
    balance: "₹49,990",
  },
  {
    id: "salary",
    sender: "user",
    content: "Salary 30000",
    time: "9:43 AM",
  },
  {
    id: "salary-reply",
    sender: "assistant",
    content: "Income recorded",
    time: "9:43 AM",
    kind: "income",
    amount: "₹30,000",
    balance: "₹79,990",
  },
];

function SendIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
    >
      <path
        d="M3.5 10h12m0 0-5-5m5 5-5 5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

export default function Home() {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();

    if (!content || isSaving) return;

    setSubmissionError(null);
    setIsSaving(true);
    try {
      const transaction = parseTransaction(content);
      const result = await saveTransaction(transaction);

      if (!result.success) {
        setSubmissionError(result.error);
        return;
      }

      const time = new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date());
      const messageId = Date.now().toString();

      setMessages((currentMessages) => [
        ...currentMessages,
        { id: messageId, sender: "user", content, time },
        {
          id: `${messageId}-reply`,
          sender: "assistant",
          content: `${transaction.type === "income" ? "Income" : "Expense"} recorded`,
          time,
          kind: transaction.type,
          category: transaction.category,
          amount: `₹${transaction.amount.toLocaleString("en-IN", {
            maximumFractionDigits: 2,
          })}`,
        },
      ]);
      setDraft("");
    } catch (error) {
      setSubmissionError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#080d0c] text-[#f2f6f3] selection:bg-emerald-400/30">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-56 left-1/2 h-[34rem] w-[54rem] -translate-x-1/2 rounded-full bg-emerald-500/[0.075] blur-[120px]"
      />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-4 pt-5 sm:px-8 sm:pt-7">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-gradient-to-br from-emerald-300 to-emerald-600 text-[#092016] shadow-lg shadow-emerald-950/40">
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
            >
              <path
                d="M4.5 7.5h14A2.5 2.5 0 0 1 21 10v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18V6a2.5 2.5 0 0 1 2.5-2.5H18"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
              />
              <path
                d="M21 12h-4a2 2 0 0 0 0 4h4m-4-2h.01"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
              />
            </svg>
          </div>
          <div>
            <p className="text-[15px] font-semibold tracking-[-0.03em] text-white sm:text-base">
              MoneyChat
            </p>
            <p className="mt-0.5 hidden text-[11px] font-medium tracking-wide text-[#7e8d85] sm:block">
              YOUR PERSONAL MONEY ASSISTANT
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#111917]/90 px-3.5 py-2.5 shadow-xl shadow-black/10 sm:px-5 sm:py-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#84948b] sm:text-[10px]">
            Balance
          </p>
          <p className="mt-0.5 text-[16px] font-semibold tracking-[-0.035em] text-white sm:text-[19px]">
            ₹50,000
          </p>
        </div>
      </header>

      <section
        aria-label="MoneyChat conversation"
        className="relative z-10 mx-auto flex w-full max-w-3xl flex-col px-4 pb-48 pt-10 sm:px-8 sm:pt-14"
      >
        <div className="mb-8 text-center sm:mb-10">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/10 bg-emerald-300/[0.06] px-3 py-1.5 text-[9px] font-semibold tracking-[0.18em] text-emerald-200/80 sm:text-[10px]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_10px_#6ee7b7]" />
            YOUR DAILY MONEY CHECK-IN
          </span>
          <h1 className="mt-4 text-[26px] font-medium tracking-[-0.055em] text-white sm:text-[34px]">
            Your money, in a conversation.
          </h1>
          <p className="mt-2 text-[13px] leading-5 text-[#89978f] sm:text-sm">
            Keep track of every little thing, one message at a time.
          </p>
        </div>

        <div className="mb-7 flex items-center gap-3" aria-hidden="true">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-white/[0.08]" />
          <span className="text-[9px] font-medium tracking-[0.16em] text-[#75847c]">
            TODAY · 2 TRANSACTIONS
          </span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-white/[0.08]" />
        </div>

        <div className="space-y-5 sm:space-y-6">
          {messages.map((message) =>
            message.sender === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[84%] rounded-[20px] rounded-br-[6px] border border-emerald-300/10 bg-[#183a2c] px-4 py-3 shadow-lg shadow-black/10 sm:max-w-[72%] sm:px-5">
                  <p className="text-[14px] leading-6 text-[#effbf4] sm:text-[15px]">
                    {message.content}
                  </p>
                  <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#a2b9ab]">
                    {message.time}
                    <svg
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-emerald-300"
                      viewBox="0 0 16 16"
                      fill="none"
                    >
                      <path
                        d="m2 8 3 3 6-6m-1 6 6-6"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                </div>
              </div>
            ) : (
              <div key={message.id} className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-300/10 bg-[#13241b] text-emerald-300">
                  <span className="text-[13px] font-bold">M</span>
                </div>
                <div className="min-w-0 flex-1 pt-1">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="text-[12px] font-semibold text-[#dce6df]">
                      MoneyChat
                    </span>
                    <span className="text-[10px] text-[#748179]">
                      {message.time}
                    </span>
                  </div>
                  {message.kind ? (
                    <div className="max-w-md rounded-[18px] border border-white/[0.07] bg-[#111816] p-4 shadow-xl shadow-black/10 sm:p-5">
                      <div>
                        <p className="text-[13px] font-medium text-[#dfe8e2] sm:text-sm">
                          <span aria-hidden="true">✅ </span>
                          {message.content}
                        </p>
                      </div>
                      {message.category ? (
                        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3.5">
                          <div>
                            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#7e8b83]">
                              Category
                            </p>
                            <p className="mt-1 text-[14px] font-medium text-white">
                              {message.category}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#7e8b83]">
                              Amount
                            </p>
                            <p className="mt-1 text-[14px] font-semibold text-emerald-200">
                              {message.amount}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 flex items-end justify-between border-t border-white/[0.06] pt-3.5">
                          <div>
                            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#7e8b83]">
                              {message.kind === "income" ? "Added" : "Spent"}
                            </p>
                            <p className="mt-1 text-[19px] font-semibold tracking-[-0.04em] text-white">
                              {message.amount}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#7e8b83]">
                              New balance
                            </p>
                            <p className="mt-1 text-[13px] font-semibold text-emerald-200">
                              {message.balance}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="max-w-lg rounded-2xl rounded-tl-md border border-white/[0.06] bg-[#111816] px-4 py-3 text-[13px] leading-6 text-[#b8c5bd] sm:text-sm">
                      {message.content}
                    </p>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#080d0c] via-[#080d0c]/95 to-transparent px-3 pb-[max(env(safe-area-inset-bottom),1rem)] pt-10 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <form
            onSubmit={handleSubmit}
            aria-busy={isSaving}
            className="flex items-center gap-2 rounded-[22px] border border-white/[0.1] bg-[#121917] p-2 shadow-[0_18px_70px_rgba(0,0,0,0.42)] transition-colors focus-within:border-emerald-300/30"
          >
            <label htmlFor="message" className="sr-only">
              Message MoneyChat
            </label>
            <input
              id="message"
              type="text"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setSubmissionError(null);
              }}
              placeholder="Try “Coffee 120” or “Salary 30000”"
              className="min-w-0 flex-1 bg-transparent px-3 py-3 text-[13px] text-white outline-none placeholder:text-[#77847c] sm:px-4 sm:text-sm"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isSaving}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-[15px] bg-emerald-400 px-4 text-[13px] font-semibold text-[#082117] shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-[#254436] disabled:text-[#81978b] sm:px-5"
            >
              <span>{isSaving ? "Saving..." : "Send"}</span>
              <SendIcon />
            </button>
          </form>
          {submissionError ? (
            <p role="alert" className="mt-2.5 text-center text-xs text-rose-300">
              {submissionError}
            </p>
          ) : (
            <p className="mt-2.5 text-center text-[10px] text-[#718078]">
            A quick message is all it takes to stay on top of your money.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
