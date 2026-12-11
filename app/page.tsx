import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MoneyChatWorkspace } from "@/components/MoneyChatWorkspace";

async function AuthenticatedHome() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const displayName =
    (user.user_metadata?.full_name as string | undefined) ||
    (user.user_metadata?.name as string | undefined) ||
    user.email?.split("@")[0] ||
    "MoneyChat User";

  return (
    <MoneyChatWorkspace
      userId={user.id}
      userEmail={user.email ?? ""}
      userName={displayName}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#080d0c] text-sm text-[#9aa89f]">
          Loading MoneyChat...
        </main>
      }
    >
      <AuthenticatedHome />
    </Suspense>
  );
}
