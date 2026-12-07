"use client";

import { supabase } from "@/lib/supabase";

const unlockDurationMs = 30_000;

let unlockedUntil = 0;
let lockTimeout: ReturnType<typeof setTimeout> | null = null;
const lockListeners = new Set<() => void>();

export function isFinancialQuery(message: string): boolean {
  const text = message.toLowerCase();
  const protectedSubjects =
    /\b(?:balance|account value|net worth|summary|summaries|report|reports|analytics|total|totals|breakdown|income|salary|pay|earnings?|expenses?|spending|spend|cash flow|financial|category|categories|money|cash|savings?)\b/i;
  const queryIntent =
    /\b(?:what(?:'s| is| was| are| were)|show|view|tell me|give me|calculate|how much|summari[sz]e|analy[sz]e|report|total|totals|breakdown)\b/i;

  return (
    /\b(?:balance|account value|net worth|summary|summaries|analytics|report|reports)\b/i.test(
      text,
    ) ||
    /\b(?:my|our)\s+(?:total\s+)?(?:income|salary|pay|earnings?|expenses?|spending|cash flow|finances?|savings?)\b/i.test(
      text,
    ) ||
    /\bhow much\b.*\b(?:have|left|saved|earned|available)\b/i.test(text) ||
    (protectedSubjects.test(text) && queryIntent.test(text))
  );
}

export async function verifyPin(pin: string): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) return false;

  const { data, error } = await supabase
    .from("settings")
    .select("pin")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to verify PIN: ${error.message}`);
  }
  if (!data) {
    throw new Error("PIN is not configured in the settings table.");
  }

  return data.pin === pin;
}

export async function hasConfiguredPin(): Promise<boolean> {
  const { data, error } = await supabase
    .from("settings")
    .select("id")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to check PIN configuration: ${error.message}`);
  }

  return data !== null;
}

export async function createPin(pin: string): Promise<void> {
  if (!/^\d{4}$/.test(pin)) {
    throw new Error("PIN must be exactly 4 digits.");
  }

  if (await hasConfiguredPin()) {
    throw new Error("A PIN is already configured. Enter your existing PIN.");
  }

  const { error } = await supabase.from("settings").insert({ pin });

  if (error) {
    throw new Error(`Unable to save your PIN: ${error.message}`);
  }
}

export function isFinancialDataUnlocked(): boolean {
  return unlockedUntil > Date.now();
}

export function unlockFinancialData(): void {
  if (lockTimeout) clearTimeout(lockTimeout);
  unlockedUntil = Date.now() + unlockDurationMs;
  lockTimeout = setTimeout(lockFinancialData, unlockDurationMs);
  notifyLockListeners();
}

export function lockFinancialData(): void {
  if (lockTimeout) clearTimeout(lockTimeout);
  lockTimeout = null;
  unlockedUntil = 0;
  notifyLockListeners();
}

export function subscribeToFinancialDataLock(listener: () => void): () => void {
  lockListeners.add(listener);
  return () => lockListeners.delete(listener);
}

function notifyLockListeners(): void {
  lockListeners.forEach((listener) => listener());
}
