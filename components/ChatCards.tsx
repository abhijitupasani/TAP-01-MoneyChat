"use client";

import { useState } from "react";
import type { ChatMessageDTO } from "@/lib/types";

function formatPaise(paise: unknown, symbol = "₹"): string {
  const num = typeof paise === "number" ? paise : Number(paise ?? 0);
  if (!Number.isFinite(num)) return `${symbol}0`;
  const abs = Math.abs(num);
  const val = abs / 100;
  const formatted =
    abs % 100 === 0
      ? Math.round(val).toLocaleString("en-IN")
      : val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${num < 0 ? "-" : ""}${symbol}${formatted}`;
}

interface ChatCardProps {
  message: ChatMessageDTO;
  currencySymbol: string;
  isLatestAssistant: boolean;
  onUndo: () => void;
  onSettle: (counterpartyName: string, amountRupees?: number) => void;
  onConfirmParsed: (parsed: Record<string, unknown>) => void;
  onUnlock: () => void;
  busyAction: boolean;
}

export function AssistantCard({
  message,
  currencySymbol,
  isLatestAssistant,
  onUndo,
  onSettle,
  onConfirmParsed,
  onUnlock,
  busyAction,
}: ChatCardProps) {
  const [copiedToken, setCopiedToken] = useState(false);
  const payload = message.card_payload ?? {};
  const sym = typeof payload.currency_symbol === "string" ? payload.currency_symbol : currencySymbol;

  if (message.card_type === "protected_locked") {
    return (
      <div className="flex max-w-md items-center justify-between gap-3 rounded-2xl rounded-tl-md border border-white/[0.08] bg-[#111816] px-4 py-3 text-[13px] text-[#9aa89f]">
        <span>{message.content}</span>
        <button
          type="button"
          onClick={onUnlock}
          className="shrink-0 rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20"
        >
          Unlock
        </button>
      </div>
    );
  }

  if (message.card_type === "transactions") {
    const items = Array.isArray(payload.transactions)
      ? (payload.transactions as Array<Record<string, unknown>>)
      : [];

    if (items.length === 0) {
      return (
        <p className="max-w-lg rounded-2xl rounded-tl-md border border-white/[0.06] bg-[#111816] px-4 py-3 text-[13px] leading-6 text-[#b8c5bd] sm:text-sm">
          {message.content}
        </p>
      );
    }

    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-[#dfe8e2] sm:text-sm">
            <span aria-hidden="true">✅ </span>
            {message.content}
          </p>
          {isLatestAssistant ? (
            <button
              type="button"
              disabled={busyAction}
              onClick={onUndo}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-medium text-[#9aa89f] transition hover:border-rose-300/40 hover:text-rose-200 disabled:opacity-40"
            >
              Undo
            </button>
          ) : null}
        </div>
        <div className="mt-3.5 space-y-2.5 border-t border-white/[0.06] pt-3">
          {items.map((tx, idx) => (
            <div key={String(tx.id ?? idx)} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-white">
                  {String(tx.description || tx.category || "Entry")}
                </p>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#86948c]">
                  <span>{String(tx.category || "Other")}</span>
                  {tx.wallet ? <span>• {String(tx.wallet)}</span> : null}
                </div>
              </div>
              <p
                className={`shrink-0 text-[14px] font-semibold ${
                  tx.type === "income" ? "text-emerald-300" : "text-white"
                }`}
              >
                {tx.type === "income" ? "+" : "-"}
                {formatPaise(tx.amount_paise, sym)}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (message.card_type === "split") {
    const participants = Array.isArray(payload.participants)
      ? (payload.participants as Array<Record<string, unknown>>)
      : [];
    const token = typeof payload.share_token === "string" ? payload.share_token : "";

    const copyLink = async () => {
      if (!token) return;
      const url = `${window.location.origin}/split/${token}`;
      await navigator.clipboard.writeText(url);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    };

    return (
      <div className="max-w-md rounded-[18px] border border-emerald-300/15 bg-[#111816] p-4 shadow-xl shadow-black/20 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block rounded-full bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              Smart Split • {String(payload.split_mode ?? "equal")}
            </span>
            <p className="mt-1.5 text-[15px] font-semibold text-white">
              {String(payload.description ?? "Shared expense")}
            </p>
          </div>
          <p className="text-[16px] font-semibold text-emerald-300">
            {formatPaise(payload.total_amount_paise, sym)}
          </p>
        </div>

        <div className="mt-3.5 space-y-2 border-t border-white/[0.06] pt-3">
          {participants.map((p, idx) => {
            const owed = Number(p.owed_paise ?? 0);
            const settled = Number(p.settled_paise ?? 0);
            const remaining = Math.max(0, owed - settled);
            const isPayer = Boolean(p.is_payer);
            const name = String(p.display_name ?? "Friend");

            return (
              <div key={String(p.id ?? idx)} className="flex items-center justify-between gap-2 text-[13px]">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#e4ede7]">{name}</span>
                  {isPayer ? (
                    <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] text-emerald-200">
                      Paid
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[#b8c5bd]">{formatPaise(owed, sym)}</span>
                  {!isPayer && remaining > 0 && name !== "You" ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onSettle(name, remaining / 100)}
                      className="rounded-md border border-emerald-300/25 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-400/15 disabled:opacity-40"
                    >
                      Settle
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          {token ? (
            <button
              type="button"
              onClick={() => void copyLink()}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[#dce6df] transition hover:border-emerald-300/35"
            >
              {copiedToken ? "Copied split link ✓" : "Copy shareable link"}
            </button>
          ) : (
            <span />
          )}
          {isLatestAssistant ? (
            <button
              type="button"
              disabled={busyAction}
              onClick={onUndo}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-[#9aa89f] hover:border-rose-300/40 hover:text-rose-200"
            >
              Undo
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (message.card_type === "iou") {
    const isLent = payload.direction === "lent";
    const name = String(payload.counterparty_name ?? "Friend");
    const amt = Number(payload.amount_paise ?? 0);
    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20">
        <div className="flex items-center justify-between gap-3">
          <div>
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                isLent ? "bg-emerald-400/15 text-emerald-300" : "bg-amber-400/15 text-amber-200"
              }`}
            >
              {isLent ? "Receivable (Lent)" : "Payable (Borrowed)"}
            </span>
            <p className="mt-1.5 text-[14px] font-semibold text-white">
              {isLent ? `${name} owes you` : `You owe ${name}`}
            </p>
            {payload.note ? <p className="mt-0.5 text-xs text-[#89978f]">{String(payload.note)}</p> : null}
          </div>
          <p className={`text-[17px] font-semibold ${isLent ? "text-emerald-300" : "text-amber-200"}`}>
            {formatPaise(amt, sym)}
          </p>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onSettle(name, amt / 100)}
            className="rounded-lg border border-emerald-300/25 px-3 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-400/15"
          >
            Mark settled
          </button>
          {isLatestAssistant ? (
            <button
              type="button"
              disabled={busyAction}
              onClick={onUndo}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-[#9aa89f] hover:border-rose-300/40 hover:text-rose-200"
            >
              Undo
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (message.card_type === "settlement") {
    return (
      <div className="max-w-md rounded-[18px] border border-emerald-300/15 bg-[#111816] p-4">
        <p className="text-[13px] font-medium text-emerald-200">
          🤝 {message.content} ({formatPaise(payload.amount_paise, sym)})
        </p>
        {typeof payload.remaining_net_paise === "number" ? (
          <p className="mt-1 text-xs text-[#8d9b93]">
            Remaining balance with {String(payload.counterparty_name)}:{" "}
            {formatPaise(payload.remaining_net_paise, sym)}
          </p>
        ) : null}
      </div>
    );
  }

  if (message.card_type === "confirm_action") {
    const parsed = (payload.parsed ?? {}) as Record<string, unknown>;
    return (
      <div className="max-w-md rounded-[18px] border border-amber-300/20 bg-[#141a17] p-4">
        <p className="text-[13px] leading-6 text-[#e4ede7]">{message.content}</p>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onConfirmParsed(parsed)}
            className="rounded-xl bg-emerald-400 px-3.5 py-1.5 text-xs font-semibold text-[#082117] hover:bg-emerald-300 disabled:opacity-50"
          >
            Confirm & Save
          </button>
        </div>
      </div>
    );
  }

  if (message.card_type === "summary_balance") {
    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20 sm:p-5">
        <p className="text-[13px] text-[#c5d1ca]">{message.content}</p>
        <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7e8b83]">Wallet Balance</p>
            <p className="mt-1 text-base font-semibold text-white">
              {formatPaise(payload.cash_balance_paise, sym)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7e8b83]">True Net Worth</p>
            <p className="mt-1 text-base font-semibold text-emerald-300">
              {formatPaise(payload.net_worth_paise, sym)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7e8b83]">Owed to You</p>
            <p className="mt-0.5 text-xs font-medium text-emerald-200">
              +{formatPaise(payload.receivable_paise, sym)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7e8b83]">You Owe</p>
            <p className="mt-0.5 text-xs font-medium text-amber-200">
              -{formatPaise(payload.payable_paise, sym)}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (message.card_type === "category_breakdown") {
    const categories = (payload.categories ?? {}) as Record<string, number>;
    const entries = Object.entries(categories);
    const maxVal = Math.max(1, ...entries.map(([, v]) => v));

    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20 sm:p-5">
        <p className="text-[13px] leading-6 text-[#e2ebe5]">{message.content}</p>
        {entries.length > 0 ? (
          <div className="mt-3.5 space-y-2.5 border-t border-white/[0.06] pt-3">
            {entries.slice(0, 6).map(([cat, val]) => {
              const pct = Math.max(4, Math.round((val / maxVal) * 100));
              return (
                <div key={cat}>
                  <div className="flex justify-between text-xs text-[#c2cec7]">
                    <span>{cat}</span>
                    <span className="font-medium text-white">{formatPaise(val, sym)}</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  if (message.card_type === "friend_balances") {
    const friends = Array.isArray(payload.friends)
      ? (payload.friends as Array<{ name: string; net_paise: number }>)
      : [];

    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20 sm:p-5">
        <p className="text-[13px] leading-6 text-[#e2ebe5]">{message.content}</p>
        {friends.length > 0 ? (
          <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3">
            {friends.map((f) => {
              const owesYou = f.net_paise > 0;
              return (
                <div key={f.name} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-white">{f.name}</span>
                  <div className="flex items-center gap-2">
                    <span className={owesYou ? "font-semibold text-emerald-300" : "font-semibold text-amber-200"}>
                      {owesYou ? `owes you ${formatPaise(f.net_paise, sym)}` : `you owe ${formatPaise(-f.net_paise, sym)}`}
                    </span>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => onSettle(f.name)}
                      className="rounded-md border border-white/15 px-2 py-0.5 text-[10px] text-[#dce6df] hover:border-emerald-300/40"
                    >
                      Settle
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  if (message.card_type === "simplify_debts") {
    const transfers = Array.isArray(payload.transfers)
      ? (payload.transfers as Array<{ from: string; to: string; amount_paise: number }>)
      : [];
    return (
      <div className="max-w-md rounded-[18px] border border-white/[0.08] bg-[#111816] p-4 shadow-xl shadow-black/20">
        <p className="text-[13px] text-[#e2ebe5]">{message.content}</p>
        <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5">
          {transfers.map((t, i) => (
            <div key={i} className="flex items-center justify-between text-xs text-[#c7d3cc]">
              <span>
                <strong className="text-white">{t.from}</strong> → <strong className="text-white">{t.to}</strong>
              </span>
              <span className="font-semibold text-emerald-300">{formatPaise(t.amount_paise, sym)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <p className="max-w-lg rounded-2xl rounded-tl-md border border-white/[0.06] bg-[#111816] px-4 py-3 text-[13px] leading-6 text-[#b8c5bd] sm:text-sm">
      {message.content}
    </p>
  );
}
