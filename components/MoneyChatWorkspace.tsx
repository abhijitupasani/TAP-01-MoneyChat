"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { redactChatMessage } from "@/lib/protectedMessage";
import { AssistantCard } from "@/components/ChatCards";
import type { ChatMessageDTO, LedgerSummary, ProfileSummary } from "@/lib/types";

const QUICK_PROMPTS = [
  "Tea 20, Auto 80",
  "Dinner 1200 split with Rahul and Priya",
  "Lent 500 to Vikram",
  "Who owes me?",
  "How much did I spend this month?",
  "Insights",
];

function formatCurrency(paise: number, symbol = "₹"): string {
  const abs = Math.abs(paise);
  const val = abs / 100;
  const text =
    abs % 100 === 0
      ? Math.round(val).toLocaleString("en-IN")
      : val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${paise < 0 ? "-" : ""}${symbol}${text}`;
}

interface WorkspaceProps {
  userId: string;
  userEmail: string;
  userName: string;
}

export function MoneyChatWorkspace({ userId, userEmail, userName }: WorkspaceProps) {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [status, setStatus] = useState<"loading" | "onboarding" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);

  // Onboarding state
  const [openingBalanceDraft, setOpeningBalanceDraft] = useState("0");
  const [currencyChoice, setCurrencyChoice] = useState<"INR:₹" | "USD:$" | "EUR:€" | "GBP:£">("INR:₹");
  const [onboardingPin, setOnboardingPin] = useState("");
  const [isSavingOnboarding, setIsSavingOnboarding] = useState(false);

  // Chat state
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // Security PIN & summary state
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [unlockExpiresAt, setUnlockExpiresAt] = useState<number | null>(null);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);
  const [isPinDialogOpen, setIsPinDialogOpen] = useState(false);
  const [pinDialogMode, setPinDialogMode] = useState<"unlock" | "create">("unlock");
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [pendingQuery, setPendingQuery] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isUnlockedRef = useRef(false);
  const detectedTimezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
    [],
  );

  useEffect(() => {
    isUnlockedRef.current = isUnlocked;
  }, [isUnlocked]);

  const refreshHistory = useCallback(async () => {
    const res = await fetch("/api/chat/history", { cache: "no-store" });
    if (res.ok) {
      const hist = (await res.json()) as { messages?: ChatMessageDTO[] };
      setMessages(hist.messages ?? []);
    }
  }, []);

  const refreshSummary = useCallback(async () => {
    const res = await fetch("/api/summary", { cache: "no-store" });
    if (res.status === 423) {
      setIsUnlocked(false);
      setSummary(null);
      return;
    }
    if (res.ok) {
      const data = (await res.json()) as LedgerSummary;
      setSummary(data);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const [profileRes, historyRes, pinRes] = await Promise.all([
        fetch("/api/onboarding", { cache: "no-store" }),
        fetch("/api/chat/history", { cache: "no-store" }),
        fetch("/api/security/pin", { cache: "no-store" }),
      ]);

      if (profileRes.status === 401) {
        router.replace("/login");
        return;
      }

      const profileJson = (await profileRes.json()) as ProfileSummary & { error?: string };
      if (!profileRes.ok) {
        throw new Error(profileJson.error || "Unable to load profile.");
      }

      setProfile(profileJson);
      if (historyRes.ok) {
        const hist = (await historyRes.json()) as { messages?: ChatMessageDTO[] };
        setMessages(hist.messages ?? []);
      }

      if (pinRes.ok) {
        const pinJson = (await pinRes.json()) as {
          unlocked: boolean;
          expiresAt: number | null;
        };
        setIsUnlocked(pinJson.unlocked);
        setUnlockExpiresAt(pinJson.expiresAt);
        if (pinJson.unlocked) {
          void refreshSummary();
        }
      }

      setStatus(profileJson.onboarded ? "ready" : "onboarding");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load MoneyChat.");
      setStatus("error");
    }
  }, [refreshSummary, router]);

  useEffect(() => {
    let active = true;
    async function init() {
      if (!active) return;
      await loadWorkspace();
    }
    void init();
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  // Auto-relock timer synchronized with server unlock cookie expiry
  useEffect(() => {
    if (!isUnlocked || !unlockExpiresAt) return;
    const msRemaining = Math.max(0, unlockExpiresAt * 1000 - Date.now());
    const timer = setTimeout(() => {
      setIsUnlocked(false);
      setSummary(null);
      setUnlockExpiresAt(null);
      setMessages((prev) => prev.map(redactChatMessage));
    }, msRemaining);
    return () => clearTimeout(timer);
  }, [isUnlocked, unlockExpiresAt]);

  // Subscribe to Supabase Realtime updates on chat_messages & splits for live sync
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`moneychat-user-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const raw = payload.new as ChatMessageDTO;
          const row = isUnlockedRef.current ? raw : redactChatMessage(raw);
          setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function handleOnboardingSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSavingOnboarding(true);
    setLoadError(null);
    try {
      const [currency, currencySymbol] = currencyChoice.split(":");
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          openingBalance: openingBalanceDraft || "0",
          currency,
          currencySymbol,
          timezone: detectedTimezone,
          displayName: userName,
          pin: onboardingPin.trim() || undefined,
        }),
      });
      const json = (await res.json()) as ProfileSummary & { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save onboarding.");
      setProfile(json);
      setStatus("ready");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Onboarding failed.");
    } finally {
      setIsSavingOnboarding(false);
    }
  }

  async function sendChatMessage(
    textToSend: string,
    confirmedParsed?: Record<string, unknown>,
    skipUserMessage = false,
  ) {
    const trimmed = textToSend.trim();
    if ((!trimmed && !confirmedParsed) || isSending) return;
    setIsSending(true);
    setSubmissionError(null);

    const clientMessageId = crypto.randomUUID();
    const optimisticId = `optimistic-${clientMessageId}`;

    if (trimmed && !confirmedParsed && !skipUserMessage) {
      setDraft("");
      setMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          sender: "user",
          content: trimmed,
          card_type: null,
          card_payload: {},
          created_at: new Date().toISOString(),
        },
      ]);
    }

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          clientMessageId,
          timezone: profile?.timezone || detectedTimezone,
          confirmedParsed,
          skipUserMessage,
        }),
      });

      const json = (await res.json()) as {
        error?: string;
        userMessage?: ChatMessageDTO | null;
        assistantMessage?: ChatMessageDTO | null;
        requiresPin?: boolean;
        pinMode?: "unlock" | "create";
        pendingQuery?: string;
        summary?: LedgerSummary;
      };

      if (!res.ok) {
        throw new Error(json.error || "Unable to send message.");
      }

      if (!json.userMessage && !json.assistantMessage) {
        throw new Error("No response received from chat service. Please try again.");
      }

      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== optimisticId);
        if (json.userMessage && !next.some((m) => m.id === json.userMessage!.id)) {
          next.push(json.userMessage);
        }
        if (json.assistantMessage && !next.some((m) => m.id === json.assistantMessage!.id)) {
          next.push(json.assistantMessage);
        }
        return next;
      });

      if (json.summary) {
        setSummary(json.summary);
      } else if (isUnlocked) {
        void refreshSummary();
      }

      if (json.requiresPin) {
        setPinDialogMode(json.pinMode || "unlock");
        setPendingQuery(json.pendingQuery || trimmed);
        setPinInput("");
        setPinError(null);
        setIsPinDialogOpen(true);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      if (trimmed && !confirmedParsed) setDraft(trimmed);
      setSubmissionError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setIsSending(false);
    }
  }

  async function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await sendChatMessage(draft);
  }

  async function handleUndo() {
    setIsSending(true);
    setSubmissionError(null);
    try {
      const res = await fetch("/api/chat/undo", { method: "POST" });
      const json = (await res.json()) as { error?: string; message?: ChatMessageDTO };
      if (!res.ok) throw new Error(json.error || "Undo failed.");
      if (json.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === json.message!.id) ? prev : [...prev, json.message!],
        );
      }
      if (isUnlocked) void refreshSummary();
    } catch (err) {
      setSubmissionError(err instanceof Error ? err.message : "Undo failed.");
    } finally {
      setIsSending(false);
    }
  }

  async function handleSettle(counterpartyName: string, amountRupees?: number) {
    setIsSending(true);
    setSubmissionError(null);
    try {
      const res = await fetch("/api/chat/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          counterpartyName,
          amount: amountRupees,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const json = (await res.json()) as { error?: string; message?: ChatMessageDTO };
      if (!res.ok) throw new Error(json.error || "Settlement failed.");
      if (json.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === json.message!.id) ? prev : [...prev, json.message!],
        );
      }
      if (isUnlocked) void refreshSummary();
    } catch (err) {
      setSubmissionError(err instanceof Error ? err.message : "Settlement failed.");
    } finally {
      setIsSending(false);
    }
  }

  async function openBalanceDialog() {
    if (isUnlocked) {
      await fetch("/api/security/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lock" }),
      });
      setIsUnlocked(false);
      setSummary(null);
      setUnlockExpiresAt(null);
      setMessages((prev) => prev.map(redactChatMessage));
      return;
    }

    const res = await fetch("/api/security/pin", { cache: "no-store" });
    const json = (await res.json()) as { hasPin?: boolean };
    setPinDialogMode(json.hasPin ? "unlock" : "create");
    setPinInput("");
    setPinError(null);
    setIsPinDialogOpen(true);
  }

  async function handlePinSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isVerifyingPin) return;
    setPinError(null);
    setIsVerifyingPin(true);
    try {
      const res = await fetch("/api/security/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: pinDialogMode === "create" ? "create" : "verify", pin: pinInput }),
      });
      const json = (await res.json()) as { error?: string; unlocked?: boolean; expiresAt?: number };
      if (!res.ok) {
        setPinError(json.error || "PIN verification failed.");
        return;
      }

      setIsUnlocked(true);
      setUnlockExpiresAt(json.expiresAt ?? null);
      setIsPinDialogOpen(false);
      setPinInput("");
      await Promise.all([refreshSummary(), refreshHistory()]);

      if (pendingQuery) {
        const queryToRun = pendingQuery;
        setPendingQuery(null);
        await sendChatMessage(queryToRun, undefined, true);
      }
    } finally {
      setIsVerifyingPin(false);
    }
  }

  async function handleSignOut() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const sym = profile?.currency_symbol || "₹";
  const latestAssistantId = [...messages].reverse().find((m) => m.sender === "assistant")?.id;

  if (status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080d0c] text-[#f2f6f3]">
        <p className="text-sm text-[#9aa89f]">Loading your MoneyChat ledger...</p>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#080d0c] px-4 text-[#f2f6f3]">
        <p role="alert" className="max-w-md text-center text-sm text-rose-300">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-semibold text-[#082117]"
        >
          Retry
        </button>
      </main>
    );
  }

  if (status === "onboarding") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#080d0c] px-4 text-[#f2f6f3]">
        <form
          onSubmit={handleOnboardingSubmit}
          className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl shadow-black/50 sm:p-8"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">
            Welcome, {userName || userEmail}
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-white">Set up your chat ledger</h1>
          <p className="mt-1.5 text-sm text-[#9aa89f]">
            Choose your currency, starting balance, and an optional privacy PIN.
          </p>

          <label className="mt-5 block text-xs font-medium uppercase tracking-wider text-[#9aa89f]">
            Currency
          </label>
          <select
            value={currencyChoice}
            onChange={(e) => setCurrencyChoice(e.target.value as typeof currencyChoice)}
            className="mt-2 w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
          >
            <option value="INR:₹">INR (₹)</option>
            <option value="USD:$">USD ($)</option>
            <option value="EUR:€">EUR (€)</option>
            <option value="GBP:£">GBP (£)</option>
          </select>

          <label htmlFor="opening-bal" className="mt-4 block text-xs font-medium uppercase tracking-wider text-[#9aa89f]">
            Opening Balance
          </label>
          <input
            id="opening-bal"
            type="number"
            min="0"
            step="0.01"
            required
            value={openingBalanceDraft}
            onChange={(e) => setOpeningBalanceDraft(e.target.value)}
            className="mt-2 w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
          />

          <label htmlFor="setup-pin" className="mt-4 block text-xs font-medium uppercase tracking-wider text-[#9aa89f]">
            Optional 4–6 digit Privacy PIN
          </label>
          <input
            id="setup-pin"
            type="password"
            inputMode="numeric"
            maxLength={6}
            placeholder="Leave blank to set later"
            value={onboardingPin}
            onChange={(e) => setOnboardingPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="mt-2 w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
          />

          {loadError ? (
            <p role="alert" className="mt-3 text-xs text-rose-300">
              {loadError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isSavingOnboarding}
            className="mt-6 w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-[#082117] transition hover:bg-emerald-300 disabled:opacity-50"
          >
            {isSavingOnboarding ? "Setting up..." : "Start Chatting"}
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

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 pt-5 sm:px-8 sm:pt-7">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-gradient-to-br from-emerald-300 to-emerald-600 text-base font-bold text-[#092016] shadow-lg shadow-emerald-950/40">
            M
          </div>
          <div>
            <p className="text-[15px] font-semibold tracking-tight text-white">MoneyChat</p>
            <p className="hidden text-[11px] text-[#7e8d85] sm:block">{userEmail}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void openBalanceDialog()}
            className="rounded-2xl border border-white/[0.08] bg-[#111917]/90 px-3.5 py-2 text-left transition hover:border-emerald-300/35 sm:px-4"
          >
            <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-[#84948b]">
              {isUnlocked ? "Wallet • Tap to lock" : "Financial Data"}
            </p>
            <p className="mt-0.5 text-[15px] font-semibold text-white sm:text-[17px]">
              {isUnlocked
                ? summary
                  ? formatCurrency(summary.cash_balance_paise, sym)
                  : "Loading..."
                : "🔒 Protected"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-xl border border-white/10 bg-[#111917] px-3 py-2.5 text-xs font-medium text-[#b5c2ba] transition hover:border-white/25 hover:text-white"
          >
            Sign out
          </button>
        </div>
      </header>

      <section
        aria-label="MoneyChat conversation"
        className="relative z-10 mx-auto flex w-full max-w-3xl flex-col px-4 pb-56 pt-8 sm:px-8 sm:pt-12"
      >
        <div className="mb-7 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/10 bg-emerald-300/[0.06] px-3 py-1 text-[10px] font-semibold tracking-[0.16em] text-emerald-200/80">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
            PERSONAL + SPLIT CHAT LEDGER
          </span>
          <h1 className="mt-3 text-[24px] font-medium tracking-tight text-white sm:text-[32px]">
            Your money, in one conversation.
          </h1>
          <p className="mt-1.5 text-xs text-[#89978f] sm:text-sm">
            Log expenses, split bills with friends, track IOUs, and query anytime.
          </p>
        </div>

        <div className="space-y-5">
          {messages.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#111816] p-5 text-center text-xs leading-6 text-[#b8c5bd] sm:text-sm">
              Try <strong className="text-white">“Tea 20, Auto 80 yesterday”</strong>,{" "}
              <strong className="text-white">“Dinner 1200 split with Rahul and Priya”</strong>, or{" "}
              <strong className="text-white">“Lent 500 to Vikram”</strong>.
            </div>
          ) : null}

          {messages.map((msg) =>
            msg.sender === "user" ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[84%] rounded-[20px] rounded-br-[6px] border border-emerald-300/10 bg-[#183a2c] px-4 py-3 shadow-lg shadow-black/15 sm:max-w-[72%]">
                  <p className="text-[14px] leading-6 text-[#effbf4]">{msg.content}</p>
                </div>
              </div>
            ) : (
              <div key={msg.id} className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-300/10 bg-[#13241b] text-xs font-bold text-emerald-300">
                  M
                </div>
                <div className="min-w-0 flex-1">
                  <AssistantCard
                    message={msg}
                    currencySymbol={sym}
                    isLatestAssistant={msg.id === latestAssistantId}
                    onUndo={() => void handleUndo()}
                    onSettle={(name, amt) => void handleSettle(name, amt)}
                    onConfirmParsed={(parsed) => void sendChatMessage("", parsed)}
                    onUnlock={() => void openBalanceDialog()}
                    busyAction={isSending}
                  />
                </div>
              </div>
            ),
          )}
          {isSending ? (
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-300/10 bg-[#13241b] text-xs font-bold text-emerald-300">
                M
              </div>
              <p className="rounded-2xl rounded-tl-md border border-white/[0.06] bg-[#111816] px-4 py-3 text-xs text-[#8fa096]">
                Thinking...
              </p>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#080d0c] via-[#080d0c]/95 to-transparent px-3 pb-[max(env(safe-area-inset-bottom),1rem)] pt-6 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <div className="no-scrollbar mb-2.5 flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setDraft(chip)}
                className="shrink-0 rounded-full border border-white/10 bg-[#111917] px-3 py-1 text-[11px] text-[#b4c2ba] transition hover:border-emerald-300/35 hover:text-white"
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2 rounded-[22px] border border-white/[0.1] bg-[#121917] p-2 shadow-[0_18px_70px_rgba(0,0,0,0.45)] focus-within:border-emerald-300/35"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setSubmissionError(null);
              }}
              placeholder="Try “Dinner 1200 split with Rahul” or “Who owes me?”"
              className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm text-white outline-none placeholder:text-[#77847c]"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isSending}
              className="flex h-11 shrink-0 items-center justify-center rounded-[15px] bg-emerald-400 px-5 text-xs font-semibold text-[#082117] transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-[#254436] disabled:text-[#81978b]"
            >
              {isSending ? "Working..." : "Send"}
            </button>
          </form>

          {submissionError ? (
            <p role="alert" className="mt-2 text-center text-xs text-rose-300">
              {submissionError}
            </p>
          ) : null}
        </div>
      </div>

      {isPinDialogOpen ? (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 px-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsPinDialogOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl"
          >
            <h2 className="text-lg font-semibold text-white">
              {pinDialogMode === "create" ? "Create Privacy PIN" : "Unlock Financial Data"}
            </h2>
            <p className="mt-1 text-xs text-[#9aa89f]">
              {pinDialogMode === "create"
                ? "Enter a 4–6 digit PIN hashed securely on the server."
                : "Enter your PIN. Access auto-locks after 2 minutes."}
            </p>
            <form onSubmit={handlePinSubmit} className="mt-4 space-y-4">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6));
                  setPinError(null);
                }}
                placeholder="••••"
                className="w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-center text-xl tracking-[0.45em] text-white outline-none focus:border-emerald-300/50"
              />
              {pinError ? (
                <p role="alert" className="text-xs text-rose-300">
                  {pinError}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={pinInput.length < 4 || isVerifyingPin}
                className="w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-[#082117] hover:bg-emerald-300 disabled:opacity-50"
              >
                {isVerifyingPin ? "Verifying..." : pinDialogMode === "create" ? "Save PIN" : "Unlock"}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
