"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { parseTransaction } from "@/src/lib/parser";
import { saveTransaction } from "@/src/lib/saveTransaction";
import { getBalance } from "@/src/lib/getBalance";
import { getOpeningBalance, saveOpeningBalance } from "@/src/lib/profile";
import {
  createPin,
  hasConfiguredPin,
  isFinancialDataUnlocked,
  isFinancialQuery,
  subscribeToFinancialDataLock,
  unlockFinancialData,
  verifyPin,
} from "@/src/lib/financialProtection";
import { answerFinancialQuery } from "@/src/lib/financialQueries";

type Message = {
  id: string;
  sender: "user" | "assistant";
  content: string;
  time: string;
  kind?: "expense" | "income";
  amount?: string;
  category?: string;
};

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
  const [profileStatus, setProfileStatus] = useState<
    "loading" | "onboarding" | "saving" | "ready" | "error"
  >("loading");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [openingBalanceDraft, setOpeningBalanceDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [isCheckingPin, setIsCheckingPin] = useState(false);
  const [pinDialogMode, setPinDialogMode] = useState<"unlock" | "create">(
    "unlock",
  );
  const [isPinDialogOpen, setIsPinDialogOpen] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceUnavailable, setBalanceUnavailable] = useState(false);
  const isUnlocked = useSyncExternalStore(
    subscribeToFinancialDataLock,
    isFinancialDataUnlocked,
    () => false,
  );
  const [pendingFinancialQuery, setPendingFinancialQuery] = useState<
    string | null
  >(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const openingBalance = await getOpeningBalance();
        if (!active) return;

        if (openingBalance === null) {
          setProfileStatus("onboarding");
        } else {
          setProfileStatus("ready");
        }
      } catch (error) {
        if (!active) return;
        setProfileError(
          error instanceof Error ? error.message : String(error),
        );
        setProfileStatus("error");
      }
    }

    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  async function handleOpeningBalanceSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    const openingBalance = Number(openingBalanceDraft);

    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      setProfileError("Enter a valid non-negative balance.");
      return;
    }

    setProfileError(null);
    setProfileStatus("saving");
    try {
      await saveOpeningBalance(openingBalance);
      setProfileStatus("ready");
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : String(error),
      );
      setProfileStatus("onboarding");
    }
  }

  async function refreshBalance() {
    setBalance(null);
    setBalanceUnavailable(false);
    try {
      const currentBalance = await getBalance();
      if (isFinancialDataUnlocked()) setBalance(currentBalance);
    } catch (error) {
      setBalanceUnavailable(true);
      setSubmissionError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async function appendFinancialAnswer(query: string) {
    try {
      const answer = await answerFinancialQuery(query);
      const time = new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date());
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          id: `${Date.now()}-answer`,
          sender: "assistant",
          content: answer,
          time,
        },
      ]);
    } catch (error) {
      setSubmissionError(
        error instanceof Error
          ? error.message
          : "Unable to answer the financial question.",
      );
    }
  }

  async function openFinancialDataDialog(query?: string) {
    setPin("");
    setPinError(null);
    if (query) setPendingFinancialQuery(query);

    setIsCheckingPin(true);
    try {
      const hasPin = await hasConfiguredPin();
      setPinDialogMode(hasPin ? "unlock" : "create");
      setIsPinDialogOpen(true);
    } catch (error) {
      setPendingFinancialQuery(null);
      setSubmissionError(
        error instanceof Error
          ? error.message
          : "Unable to check PIN configuration.",
      );
    } finally {
      setIsCheckingPin(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();

    if (!content || isSaving || isCheckingPin) return;

    setSubmissionError(null);
    if (isFinancialQuery(content)) {
      const time = new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date());
      const messageId = Date.now().toString();
      const unlocked = isFinancialDataUnlocked();

      setMessages((currentMessages) => [
        ...currentMessages,
        { id: messageId, sender: "user", content, time },
        ...(unlocked
          ? []
          : [
              {
                id: `${messageId}-reply`,
                sender: "assistant" as const,
                content:
                  "🔒 Financial summary protected. Create or enter your PIN.",
                time,
              },
            ]),
      ]);
      setDraft("");

      if (!unlocked) {
        await openFinancialDataDialog(content);
      } else {
        void appendFinancialAnswer(content);
      }
      return;
    }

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
      if (isFinancialDataUnlocked()) void refreshBalance();
    } catch (error) {
      setSubmissionError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isVerifyingPin) return;

    setPinError(null);
    setIsVerifyingPin(true);
    try {
      if (pinDialogMode === "create") {
        await createPin(pin);
      } else {
        const verified = await verifyPin(pin);
        if (!verified) {
          setPinError("Incorrect PIN. Please try again.");
          return;
        }
      }

      unlockFinancialData();
      void refreshBalance();
      setPin("");
      setIsPinDialogOpen(false);

      if (pendingFinancialQuery) {
        const query = pendingFinancialQuery;
        setPendingFinancialQuery(null);
        void appendFinancialAnswer(query);
      }
    } catch (error) {
      setPinError(
        error instanceof Error
          ? error.message
          : pinDialogMode === "create"
            ? "PIN creation failed."
            : "PIN verification failed.",
      );
    } finally {
      setIsVerifyingPin(false);
    }
  }

  function closePinDialog() {
    setIsPinDialogOpen(false);
    setPin("");
    setPinError(null);
    setPendingFinancialQuery(null);
  }

  if (profileStatus === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080d0c] text-[#f2f6f3]">
        <p className="text-sm text-[#9aa89f]">Loading your profile...</p>
      </main>
    );
  }

  if (profileStatus === "error") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080d0c] px-4 text-[#f2f6f3]">
        <p role="alert" className="text-sm text-rose-300">
          {profileError}
        </p>
      </main>
    );
  }

  if (profileStatus !== "ready") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080d0c] px-4 text-[#f2f6f3]">
        <form
          onSubmit={handleOpeningBalanceSubmit}
          className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl shadow-black/50"
        >
          <h1 className="text-xl font-semibold text-white">
            What is your current balance?
          </h1>
          <p className="mt-2 text-sm text-[#9aa89f]">
            This will be your opening balance for MoneyChat.
          </p>
          <label
            htmlFor="opening-balance"
            className="mt-5 block text-sm font-medium text-[#dce6df]"
          >
            Current balance
          </label>
          <div className="mt-2 flex items-center rounded-xl border border-white/10 bg-[#080d0c] px-4 focus-within:border-emerald-300/50">
            <span className="text-[#9aa89f]">₹</span>
            <input
              id="opening-balance"
              type="number"
              min="0"
              step="0.01"
              value={openingBalanceDraft}
              onChange={(event) => {
                setOpeningBalanceDraft(event.target.value);
                setProfileError(null);
              }}
              required
              autoFocus
              className="w-full bg-transparent px-3 py-3 text-white outline-none"
            />
          </div>
          {profileError ? (
            <p role="alert" className="mt-3 text-sm text-rose-300">
              {profileError}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={profileStatus === "saving"}
            className="mt-5 w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-[#082117] transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-[#254436] disabled:text-[#81978b]"
          >
            {profileStatus === "saving" ? "Saving..." : "Continue"}
          </button>
        </form>
      </main>
    );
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

        <button
          type="button"
          onClick={() => void openFinancialDataDialog()}
          disabled={isCheckingPin}
          aria-label="Unlock protected balance with PIN"
          className="rounded-2xl border border-white/[0.08] bg-[#111917]/90 px-3.5 py-2.5 text-left shadow-xl shadow-black/10 transition hover:border-emerald-300/30 sm:px-5 sm:py-3"
        >
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#84948b] sm:text-[10px]">
            {isUnlocked ? "Balance" : "Financial data"}
          </p>
          <p className="mt-0.5 text-[16px] font-semibold tracking-[-0.035em] text-white sm:text-[19px]">
            {isUnlocked
              ? balance === null
                ? balanceUnavailable
                  ? "Unavailable"
                  : "Loading..."
                : `₹${balance.toLocaleString("en-IN", {
                    maximumFractionDigits: 2,
                  })}`
              : "🔒 Protected"}
          </p>
        </button>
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
            Add transactions freely. Financial summaries stay protected.
          </p>
        </div>

        <div className="mb-7 flex items-center gap-3" aria-hidden="true">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-white/[0.08]" />
          <span className="text-[9px] font-medium tracking-[0.16em] text-[#75847c]">
            TRANSACTION CAPTURE
          </span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-white/[0.08]" />
        </div>

        <div className="space-y-5 sm:space-y-6">
          {messages.length === 0 ? (
            <p className="rounded-2xl border border-white/[0.06] bg-[#111816] px-4 py-3 text-center text-[13px] leading-6 text-[#b8c5bd] sm:text-sm">
              Try “Tea 10”, “Petrol 500”, or “Salary 30000”.
            </p>
          ) : null}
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

      {isPinDialogOpen ? (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 px-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePinDialog();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="pin-dialog-title"
            className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl shadow-black/50"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="pin-dialog-title"
                  className="text-lg font-semibold text-white"
                >
                  {pinDialogMode === "create"
                    ? "Create your 4-digit PIN"
                    : "Unlock financial data"}
                </h2>
                <p className="mt-1 text-sm text-[#9aa89f]">
                  {pinDialogMode === "create"
                    ? "Choose a 4-digit PIN to protect your financial data."
                    : "Enter your 4-digit PIN. Access locks again after 30 seconds."}
                </p>
              </div>
              <button
                type="button"
                onClick={closePinDialog}
                aria-label="Close PIN dialog"
                className="rounded-lg px-2 py-1 text-[#9aa89f] hover:bg-white/5 hover:text-white"
              >
                ×
              </button>
            </div>
            <form onSubmit={handlePinSubmit} className="space-y-4">
              <label htmlFor="financial-pin" className="sr-only">
                {pinDialogMode === "create" ? "Create 4-digit PIN" : "4-digit PIN"}
              </label>
              <input
                id="financial-pin"
                type="password"
                inputMode="numeric"
                autoComplete={
                  pinDialogMode === "create" ? "new-password" : "one-time-code"
                }
                pattern="[0-9]{4}"
                maxLength={4}
                value={pin}
                onChange={(event) => {
                  setPin(event.target.value.replace(/\D/g, "").slice(0, 4));
                  setPinError(null);
                }}
                placeholder="••••"
                required
                autoFocus
                className="w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-center text-xl tracking-[0.5em] text-white outline-none focus:border-emerald-300/50"
              />
              {pinError ? (
                <p role="alert" className="text-sm text-rose-300">
                  {pinError}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={pin.length !== 4 || isVerifyingPin}
                className="w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-[#082117] transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-[#254436] disabled:text-[#81978b]"
              >
                {isVerifyingPin
                  ? pinDialogMode === "create"
                    ? "Saving..."
                    : "Verifying..."
                  : pinDialogMode === "create"
                    ? "Create PIN"
                    : "Unlock"}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
