"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";
  const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";

  const [mode, setMode] = useState<"signin" | "signup" | "magic">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (oauthError) setError(oauthError.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatusMessage(null);
    setLoading(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (mode === "magic") {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
          },
        });
        if (otpError) {
          setError(otpError.message);
        } else {
          setStatusMessage("Check your inbox for your MoneyChat magic sign-in link.");
        }
        return;
      }

      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName.trim() || email.split("@")[0] },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) {
          router.replace(safeNext);
          router.refresh();
        } else {
          setStatusMessage("Account created! Check your email to confirm, then sign in.");
        }
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) {
        setError(signInError.message);
        return;
      }
      router.replace(safeNext);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#080d0c] px-4 text-[#f2f6f3]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-48 left-1/2 h-[30rem] w-[48rem] -translate-x-1/2 rounded-full bg-emerald-500/[0.08] blur-[120px]"
      />
      <section className="relative z-10 w-full max-w-md rounded-3xl border border-white/10 bg-[#111917] p-6 shadow-2xl shadow-black/50 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-300 to-emerald-600 text-base font-bold text-[#092016]">
            M
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">MoneyChat</h1>
            <p className="text-xs text-[#89978f]">Personal + Split Money Ledger in Chat</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGoogleLogin()}
          disabled={loading}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm font-medium text-white transition hover:border-emerald-300/40 hover:bg-white/[0.07] disabled:opacity-50"
        >
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/10" />
          <span className="text-[11px] uppercase tracking-wider text-[#748179]">or</span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-[#080d0c] p-1 text-xs">
          {(["signin", "signup", "magic"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setError(null);
                setStatusMessage(null);
              }}
              className={`rounded-lg py-2 font-medium transition ${
                mode === tab ? "bg-[#183a2c] text-emerald-200" : "text-[#8b9991] hover:text-white"
              }`}
            >
              {tab === "signin" ? "Sign In" : tab === "signup" ? "Sign Up" : "Magic Link"}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" ? (
            <input
              type="text"
              placeholder="Your name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
            />
          ) : null}

          <input
            type="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
          />

          {mode !== "magic" ? (
            <input
              type="password"
              required
              minLength={6}
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#080d0c] px-4 py-3 text-sm text-white outline-none focus:border-emerald-300/50"
            />
          ) : null}

          {error ? (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          ) : null}
          {statusMessage ? (
            <p className="text-xs text-emerald-300">{statusMessage}</p>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-[#082117] transition hover:bg-emerald-300 disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
              : mode === "signin"
                ? "Sign In"
                : mode === "signup"
                  ? "Create Account"
                  : "Send Magic Link"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#080d0c] text-sm text-[#9aa89f]">
          Loading sign-in...
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
