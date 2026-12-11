"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface SharedParticipant {
  id: string;
  display_name: string;
  is_payer: boolean;
  paid_paise: number;
  owed_paise: number;
  settled_paise: number;
  claimed: boolean;
}

interface SharedSplit {
  id: string;
  description: string;
  category: string;
  total_amount_paise: number;
  split_mode: string;
  participants: SharedParticipant[];
}

function fmt(paise: number): string {
  const val = paise / 100;
  return paise % 100 === 0
    ? `₹${Math.round(val).toLocaleString("en-IN")}`
    : `₹${val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function ShareSplitContent() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [split, setSplit] = useState<SharedSplit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimedMsg, setClaimedMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (active) setIsSignedIn(Boolean(user));

      const res = await fetch(`/api/splits/share/${encodeURIComponent(token)}`);
      const json = (await res.json()) as SharedSplit & { error?: string };
      if (!active) return;
      if (!res.ok) {
        setError(json.error || "Split not found.");
      } else {
        setSplit(json);
      }
    }
    if (token) void load();
    return () => {
      active = false;
    };
  }, [token]);

  async function claimParticipant(participantId: string) {
    setClaimingId(participantId);
    setError(null);
    setClaimedMsg(null);
    try {
      const res = await fetch(`/api/splits/claim/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId }),
      });
      const json = (await res.json()) as SharedSplit & { error?: string };
      if (!res.ok) {
        setError(json.error || "Could not claim share.");
      } else {
        setSplit(json);
        setClaimedMsg("Linked to your MoneyChat ledger!");
      }
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080d0c] px-4 py-10 text-[#f2f6f3]">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl shadow-black/50 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">
          MoneyChat Split Receipt
        </p>

        {error ? (
          <p role="alert" className="mt-4 text-sm text-rose-300">
            {error}
          </p>
        ) : null}

        {!split && !error ? (
          <p className="mt-4 text-sm text-[#9aa89f]">Loading split details...</p>
        ) : null}

        {split ? (
          <>
            <div className="mt-3 flex items-baseline justify-between gap-3">
              <h1 className="text-xl font-semibold text-white">{split.description}</h1>
              <span className="text-xl font-semibold text-emerald-300">
                {fmt(split.total_amount_paise)}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#89978f]">
              {split.category} • {split.split_mode} split
            </p>

            <div className="mt-5 space-y-2.5 border-t border-white/10 pt-4">
              {split.participants.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <div>
                    <span className="font-medium text-white">{p.display_name}</span>
                    {p.is_payer ? (
                      <span className="ml-2 rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] text-emerald-200">
                        Paid {fmt(p.paid_paise)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[#c5d1ca]">{fmt(p.owed_paise)}</span>
                    {isSignedIn && !p.claimed && !p.is_payer ? (
                      <button
                        type="button"
                        disabled={claimingId === p.id}
                        onClick={() => void claimParticipant(p.id)}
                        className="rounded-lg bg-emerald-400 px-2.5 py-1 text-xs font-semibold text-[#082117] hover:bg-emerald-300 disabled:opacity-50"
                      >
                        {claimingId === p.id ? "..." : "That's me"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {claimedMsg ? (
              <p className="mt-4 text-xs font-medium text-emerald-300">{claimedMsg}</p>
            ) : null}

            <div className="mt-6 border-t border-white/10 pt-4">
              {isSignedIn ? (
                <Link
                  href="/"
                  className="block w-full rounded-xl bg-emerald-400 px-4 py-3 text-center text-sm font-semibold text-[#082117] hover:bg-emerald-300"
                >
                  Open My MoneyChat
                </Link>
              ) : (
                <Link
                  href={`/login?next=/split/${encodeURIComponent(token)}`}
                  className="block w-full rounded-xl bg-emerald-400 px-4 py-3 text-center text-sm font-semibold text-[#082117] hover:bg-emerald-300"
                >
                  Sign in to claim your share
                </Link>
              )}
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}

export default function ShareSplitPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#080d0c] text-sm text-[#9aa89f]">
          Loading split receipt...
        </main>
      }
    >
      <ShareSplitContent />
    </Suspense>
  );
}
