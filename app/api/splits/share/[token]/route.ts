import { NextResponse } from "next/server";
import { BackendServiceError, callLedger } from "@/lib/server/backend";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  try {
    const split = await callLedger<Record<string, unknown>>(
      `/ledger/splits/share/${encodeURIComponent(token)}`,
    );
    return NextResponse.json(split);
  } catch (err) {
    const status = err instanceof BackendServiceError ? err.status : 404;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Split not found." },
      { status },
    );
  }
}
